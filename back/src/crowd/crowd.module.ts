import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, Max, Min } from 'class-validator';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Public, VerifiedStudent } from '../common/auth/decorators';
import type { CrowdLevel } from '../common/utils/transforms';
import type { EnvironmentVariables } from '../config/env.validation';
import { crowdSnapshot } from '../places/place.mapper';
import { HoursRow, inRanges, parisNow, rangesFor, toHHMM, toMinutes } from '../common/utils/hours';
import { AppException } from '../common/errors/app.exception';
import { SupabaseService } from '../supabase/supabase.service';

/** Types de lieux dont on suit l'affluence. */
const CROWD_KINDS = ['ru', 'cafet'];

const LEVEL_TO_INT: Record<CrowdLevel, number> = { green: 1, orange: 2, red: 3 };

export class CreateCrowdReportDto {
  /** green = Tranquille, orange = Ça se remplit, red = Blindé */
  @IsIn(['green', 'orange', 'red'])
  level: CrowdLevel;

  /** Attente estimée en minutes (optionnel) */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  waitMinutes?: number;

  /** Position de l'étudiant (anti-triche : doit être proche du lieu) */
  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lng?: number;
}

export class CrowdQueryDto {
  /** Jour de la courbe (1 = lundi … 7 = dimanche). Par défaut : aujourd'hui. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(7)
  weekday?: number;
}

/** Pourquoi un signalement accepté ne rapporte pas de points (anti-triche). */
export type NoPointsReason = 'impossible_travel' | 'already_rewarded_service' | 'daily_report_limit' | 'daily_cap';

interface SubmitResult {
  report_id: string;
  points_awarded: number;
  points_pending: boolean;
  available_at: string | null;
  no_points_reason: NoPointsReason | null;
  crowd: {
    occupancy: number | null;
    level: string | null;
    wait_minutes: number | null;
    report_count: number;
    last_report_at: string | null;
    last_reporter: string | null;
  };
}

@Injectable()
export class CrowdService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async report(user: AuthUser, placeId: string, dto: CreateCrowdReportDto) {
    // Affluence réservée aux restos U et cafèts (pas les Plans B : données trop éparses, triche facile).
    const { data: place } = await this.supabase.admin.from('places').select('kind').eq('id', placeId).maybeSingle<{ kind: string }>();
    if (!place) throw new AppException('PLACE_NOT_FOUND');
    if (!CROWD_KINDS.includes(place.kind)) throw new AppException('CROWD_NOT_AVAILABLE');
    // Pas de signalement sur un lieu fermé (null = horaires inconnus : on laisse passer).
    const open = await this.supabase.rpc<boolean | null>('is_place_open', { p_place: placeId });
    if (open === false) throw new AppException('PLACE_CLOSED');
    const res = await this.supabase.rpc<SubmitResult>('submit_crowd_report', {
      p_user: user.id,
      p_place: placeId,
      p_level: LEVEL_TO_INT[dto.level],
      p_wait: dto.waitMinutes ?? null,
      p_lat: dto.lat ?? null,
      p_lng: dto.lng ?? null,
      p_require_location: this.config.get('CROWD_REQUIRE_LOCATION', { infer: true }),
      p_max_distance_m: this.config.get('CROWD_MAX_DISTANCE_M', { infer: true }),
      p_cooldown_minutes: this.config.get('CROWD_COOLDOWN_MINUTES', { infer: true }),
      p_points: this.config.get('POINTS_CROWD_REPORT', { infer: true }),
      p_rewarded_per_day: this.config.get('CROWD_REWARDED_PER_DAY', { infer: true }),
      p_max_speed_kmh: this.config.get('CROWD_MAX_SPEED_KMH', { infer: true }),
      p_pending_hours: this.config.get('POINTS_PENDING_HOURS', { infer: true }),
      // Compte de confiance (admin) : pas de contrôle de position, pour les démos.
      p_trusted: user.role === 'admin',
    });
    return {
      reportId: res.report_id,
      pointsAwarded: res.points_awarded,
      /** true : les points sont en attente jusqu'à `pointsAvailableAt` (pas encore dépensables). */
      pointsPending: res.points_pending,
      pointsAvailableAt: res.available_at,
      noPointsReason: res.no_points_reason,
      crowd: crowdSnapshot(res.crowd.occupancy, res.crowd.wait_minutes, res.crowd.last_report_at, {
        reportCount: res.crowd.report_count,
        lastReporter: res.crowd.last_reporter,
      }),
    };
  }

  async get(placeId: string, weekday?: number) {
    const [current, curve] = await Promise.all([
      this.supabase.rpc<SubmitResult['crowd'][]>('compute_place_crowd', { p_place: placeId, p_window_minutes: 30 }),
      this.supabase.rpc<{ slot: string; occupancy: number; samples: number }[]>('place_crowd_curve', {
        p_place: placeId,
        p_weekday: weekday ?? null,
        p_weeks: 4,
      }),
    ]);
    const isOpen = weekday ? null : await this.supabase.rpc<boolean | null>('is_place_open', { p_place: placeId });
    // Lieu fermé : pas d'affluence « en direct » (seulement la courbe des heures d'ouverture).
    const c = isOpen === false ? undefined : current[0];
    const { data: hoursData } = await this.supabase.admin
      .from('place_opening_hours')
      .select('place_id, weekday, opens_at, closes_at')
      .eq('place_id', placeId)
      .returns<HoursRow[]>();
    const now = parisNow();
    const day = weekday ?? now.weekday;
    const ranges = rangesFor(hoursData ?? [], day);
    const known = (hoursData ?? []).length > 0;

    // Seuls les créneaux d'ouverture comptent (pas de « 1h du matin » sur un RU fermé).
    const points = curve
      .map((p) => ({ slot: p.slot.slice(0, 5), occupancy: p.occupancy, samples: p.samples }))
      .filter((p) => (known ? inRanges(ranges, toMinutes(p.slot)) : toMinutes(p.slot) >= 7 * 60 && toMinutes(p.slot) < 22 * 60));

    // Prochain créneau le plus calme (aujourd'hui : uniquement à venir)
    const currentSlot = now.minutes - (now.minutes % 30);
    const upcoming = weekday ? points : points.filter((p) => toMinutes(p.slot) >= currentSlot);
    const bestSlot = upcoming.length ? upcoming.reduce((a, b) => (b.occupancy < a.occupancy ? b : a)) : null;

    return {
      placeId,
      current: crowdSnapshot(c?.occupancy ?? null, c?.wait_minutes ?? null, c?.last_report_at ?? null, {
        reportCount: c?.report_count ?? 0,
        lastReporter: c?.last_reporter ?? null,
      }),
      curve: points,
      bestSlot,
      /** Plages d'ouverture du jour affiché ([] si fermé, null si horaires inconnus). */
      hours: known ? ranges.map(([o, c]) => ({ opensAt: toHHMM(o), closesAt: toHHMM(c) })) : null,
    };
  }
}

@ApiTags('crowd')
@Controller('places/:id/crowd')
export class CrowdController {
  constructor(private readonly crowd: CrowdService) {}

  /** Affluence actuelle + courbe typique du jour (créneaux de 30 min). */
  @Public()
  @Get()
  get(@Param('id', ParseUUIDPipe) id: string, @Query() query: CrowdQueryDto) {
    return this.crowd.get(id, query.weekday);
  }

  /**
   * Signaler l'affluence. Étudiant vérifié, position à moins de 200 m du lieu, 1 signalement / lieu / 10 min.
   * Points (en attente 24 h) : 1 signalement payé par lieu et par service, 5 par jour, pas de déplacement
   * impossible ; sinon le signalement est accepté avec `noPointsReason`.
   * Erreurs : RATE_LIMITED, TOO_FAR, LOCATION_REQUIRED, PLACE_CLOSED.
   */
  @ApiBearerAuth()
  @VerifiedStudent()
  @Post('reports')
  report(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateCrowdReportDto) {
    return this.crowd.report(user, id, dto);
  }
}

@Module({
  controllers: [CrowdController],
  providers: [CrowdService],
})
export class CrowdModule {}
