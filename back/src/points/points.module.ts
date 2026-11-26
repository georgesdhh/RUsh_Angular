import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Public } from '../common/auth/decorators';
import { paginate, PaginationQueryDto, rangeOf } from '../common/dto/pagination.dto';
import { unwrap, unwrapOne } from '../common/errors/supabase-error.mapper';
import { SupabaseService } from '../supabase/supabase.service';
import { levelFor } from './levels';

export const POINT_REASON_LABELS: Record<string, string> = {
  crowd_report: 'Signalement d’affluence',
  review: 'Avis publié',
  offer_redeemed: 'Bon plan utilisé',
  admin_adjustment: 'Ajustement',
};

export class LeaderboardQueryDto {
  @IsOptional()
  @IsUUID()
  campusId?: string;

  @IsOptional()
  @IsIn(['week', 'month', 'all'])
  period: 'week' | 'month' | 'all' = 'week';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

interface LeaderRow {
  rank: number;
  user_id: string;
  username: string | null;
  display_name: string | null;
  points: number;
}

@Injectable()
export class PointsService {
  constructor(private readonly supabase: SupabaseService) {}

  async mine(user: AuthUser, q: PaginationQueryDto) {
    const db = this.supabase.admin;
    const [from, to] = rangeOf(q.page, q.limit);
    const [profile, history] = await Promise.all([
      db.from('profiles').select('points').eq('id', user.id).maybeSingle<{ points: number }>(),
      db
        .from('points_ledger')
        .select('id, delta, reason, ref_id, created_at', { count: 'exact' })
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .range(from, to),
    ]);
    const balance = unwrapOne(profile, 'PROFILE_NOT_FOUND').points;
    const rows = unwrap(history) as { id: string; delta: number; reason: string; ref_id: string | null; created_at: string }[];
    return {
      balance,
      level: levelFor(balance),
      history: paginate(
        rows.map((r) => ({
          id: r.id,
          delta: r.delta,
          reason: r.reason,
          label: POINT_REASON_LABELS[r.reason] ?? r.reason,
          refId: r.ref_id,
          createdAt: r.created_at,
        })),
        history.count ?? 0,
        q.page,
        q.limit,
      ),
    };
  }

  /**
   * Chiffres de l'écran Profil : signalements, avis, jours actifs (jours avec au moins un point gagné)
   * et rang au classement général du campus (ou global si aucun campus n'est renseigné).
   */
  async stats(user: AuthUser) {
    const db = this.supabase.admin;
    const profile = unwrapOne(
      await db.from('profiles').select('points, campus_id').eq('id', user.id).maybeSingle<{ points: number; campus_id: string | null }>(),
      'PROFILE_NOT_FOUND',
    );
    let higher = db.from('profiles').select('id', { count: 'exact', head: true }).gt('points', profile.points);
    if (profile.campus_id) higher = higher.eq('campus_id', profile.campus_id);

    const [reports, reviews, days, above] = await Promise.all([
      db.from('crowd_reports').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
      db.from('reviews').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
      db.from('points_ledger').select('created_at').eq('user_id', user.id).gt('delta', 0).order('created_at', { ascending: false }).limit(1000),
      higher,
    ]);
    const parisDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' });
    const activeDays = new Set((unwrap(days) as { created_at: string }[]).map((d) => parisDay.format(new Date(d.created_at)))).size;
    return {
      crowdReports: reports.count ?? 0,
      reviews: reviews.count ?? 0,
      activeDays,
      campusRank: (above.count ?? 0) + 1,
      campusId: profile.campus_id,
    };
  }

  async leaderboard(q: LeaderboardQueryDto, me?: AuthUser) {
    const since =
      q.period === 'all' ? null : new Date(Date.now() - (q.period === 'week' ? 7 : 30) * 24 * 3600 * 1000).toISOString();
    const rows = await this.supabase.rpc<LeaderRow[]>('leaderboard', {
      p_campus: q.campusId ?? null,
      p_since: since,
      p_limit: q.limit,
    });
    return {
      period: q.period,
      campusId: q.campusId ?? null,
      entries: rows.map((r) => ({
        rank: Number(r.rank),
        userId: r.user_id,
        name: r.display_name ?? r.username ?? 'Étudiant RUsh',
        points: Number(r.points),
        isMe: !!me && me.id === r.user_id,
      })),
    };
  }
}

@ApiTags('points')
@Controller()
export class PointsController {
  constructor(private readonly points: PointsService) {}

  /** Solde, niveau et historique paginé des points. */
  @ApiBearerAuth()
  @Get('me/points')
  mine(@CurrentUser() user: AuthUser, @Query() q: PaginationQueryDto) {
    return this.points.mine(user, q);
  }

  /** Statistiques de l'écran Profil. */
  @ApiBearerAuth()
  @Get('me/stats')
  stats(@CurrentUser() user: AuthUser) {
    return this.points.stats(user);
  }

  /** Classement (semaine, mois ou total), filtrable par campus. */
  @Public()
  @Get('leaderboard')
  leaderboard(@Query() q: LeaderboardQueryDto, @CurrentUser() me?: AuthUser) {
    return this.points.leaderboard(q, me);
  }
}

@Module({
  controllers: [PointsController],
  providers: [PointsService],
  exports: [PointsService],
})
export class PointsModule {}
