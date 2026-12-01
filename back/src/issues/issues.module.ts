import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Public, Roles } from '../common/auth/decorators';
import { PaginationQueryDto, paginate, rangeOf } from '../common/dto/pagination.dto';
import { AppException } from '../common/errors/app.exception';
import { parisMidnightIso } from '../common/utils/hours';
import { FavoritesModule, FavoritesService } from '../favorites/favorites.module';
import { SupabaseService } from '../supabase/supabase.service';

export const ISSUE_CATEGORIES = ['menu', 'hours', 'closure', 'strike', 'other'] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];
export const ISSUE_STATUSES = ['open', 'confirmed', 'resolved', 'rejected'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

/** Catégories qui signifient « le lieu est fermé aujourd'hui » → bandeau d'alerte sur la fiche. */
const CLOSURE_CATEGORIES: IssueCategory[] = ['closure', 'strike'];
/** Anti-spam : signalements par utilisateur sur 24 h, et délai avant de re-signaler le même problème. */
const MAX_PER_DAY = 10;
const SAME_ISSUE_COOLDOWN_H = 6;

export class CreateIssueDto {
  /** menu = menu faux · hours = horaires faux · closure = fermeture exceptionnelle · strike = grève · other = autre */
  @IsIn(ISSUE_CATEGORIES)
  category: IssueCategory;

  /** Précisions (facultatif sauf pour « autre ») */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  message?: string;
}

export class ListIssuesDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...ISSUE_STATUSES, 'all'])
  status?: IssueStatus | 'all';
}

export class UpdateIssueDto {
  @IsIn(ISSUE_STATUSES)
  status: IssueStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  adminNote?: string;
}

interface IssueRow {
  id: string;
  place_id: string;
  user_id: string | null;
  category: IssueCategory;
  message: string | null;
  status: IssueStatus;
  admin_note: string | null;
  created_at: string;
  handled_at: string | null;
  place?: { name: string; kind: string } | null;
  author?: { display_name: string | null; username: string | null } | null;
}

const toIssue = (r: IssueRow) => ({
  id: r.id,
  placeId: r.place_id,
  placeName: r.place?.name ?? null,
  placeKind: r.place?.kind ?? null,
  category: r.category,
  message: r.message,
  status: r.status,
  adminNote: r.admin_note,
  author: r.author ? (r.author.display_name ?? r.author.username) : null,
  createdAt: r.created_at,
  handledAt: r.handled_at,
});

@Injectable()
export class IssuesService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly favorites: FavoritesService,
  ) {}

  async create(user: AuthUser, placeId: string, dto: CreateIssueDto) {
    const db = this.supabase.admin;
    const message = dto.message?.trim() || null;
    if (dto.category === 'other' && !message) throw new AppException('VALIDATION_ERROR', 'Décris le problème en quelques mots.');

    const { data: place } = await db.from('places').select('id').eq('id', placeId).eq('is_active', true).maybeSingle();
    if (!place) throw new AppException('PLACE_NOT_FOUND');

    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { data: recent } = await db
      .from('place_issue_reports')
      .select('place_id, category, created_at')
      .eq('user_id', user.id)
      .gte('created_at', since)
      .returns<{ place_id: string; category: string; created_at: string }[]>();
    if ((recent ?? []).length >= MAX_PER_DAY) throw new AppException('RATE_LIMITED');
    const dupSince = Date.now() - SAME_ISSUE_COOLDOWN_H * 3600_000;
    if ((recent ?? []).some((r) => r.place_id === placeId && r.category === dto.category && new Date(r.created_at).getTime() > dupSince)) {
      throw new AppException('ISSUE_ALREADY_REPORTED');
    }

    const { data, error } = await db
      .from('place_issue_reports')
      .insert({ place_id: placeId, user_id: user.id, category: dto.category, message })
      .select('*')
      .single<IssueRow>();
    if (error) throw error;
    return toIssue(data);
  }

  /** Fermeture / grève signalée aujourd'hui (et pas rejetée) → bandeau sur la fiche. */
  async alert(placeId: string) {
    const { data } = await this.supabase.admin
      .from('place_issue_reports')
      .select('category, status, created_at')
      .eq('place_id', placeId)
      .in('category', CLOSURE_CATEGORIES)
      .in('status', ['open', 'confirmed'])
      .gte('created_at', parisMidnightIso())
      .order('created_at', { ascending: false })
      .returns<{ category: IssueCategory; status: IssueStatus; created_at: string }[]>();
    const rows = data ?? [];
    if (!rows.length) return { alert: null };
    const strike = rows.filter((r) => r.category === 'strike').length;
    return {
      alert: {
        category: strike >= rows.length - strike ? 'strike' : 'closure',
        count: rows.length,
        confirmed: rows.some((r) => r.status === 'confirmed'),
        lastAt: rows[0].created_at,
      },
    };
  }

  async list(q: ListIssuesDto) {
    const [from, to] = rangeOf(q.page, q.limit);
    let query = this.supabase.admin
      .from('place_issue_reports')
      .select('*, place:places(name, kind), author:profiles!place_issue_reports_user_id_fkey(display_name, username)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);
    const status = q.status ?? 'open';
    if (status !== 'all') query = query.eq('status', status);
    const { data, count, error } = await query.returns<IssueRow[]>();
    if (error) throw error;
    return paginate((data ?? []).map(toIssue), count ?? 0, q.page, q.limit);
  }

  async update(admin: AuthUser, id: string, dto: UpdateIssueDto) {
    const { data: before } = await this.supabase.admin
      .from('place_issue_reports')
      .select('status')
      .eq('id', id)
      .maybeSingle<{ status: IssueStatus }>();
    const { data, error } = await this.supabase.admin
      .from('place_issue_reports')
      .update({
        status: dto.status,
        ...(dto.adminNote !== undefined ? { admin_note: dto.adminNote.trim() || null } : {}),
        handled_at: dto.status === 'open' ? null : new Date().toISOString(),
        handled_by: dto.status === 'open' ? null : admin.id,
      })
      .eq('id', id)
      .select('*, place:places(name, kind), author:profiles!place_issue_reports_user_id_fkey(display_name, username)')
      .maybeSingle<IssueRow>();
    if (error) throw error;
    if (!data) throw new AppException('NOT_FOUND');
    // Grève / fermeture confirmée : on prévient les étudiants qui suivent ce lieu (une seule fois).
    if (dto.status === 'confirmed' && before?.status !== 'confirmed' && CLOSURE_CATEGORIES.includes(data.category)) {
      const what = data.category === 'strike' ? 'Grève' : 'Fermeture exceptionnelle';
      void this.favorites.notifyFollowers(
        data.place_id,
        `${what} aujourd’hui : ${data.place?.name ?? 'un de tes favoris'}`.slice(0, 120),
        'Confirmé par RUsh. Regarde les autres restos U et les Plans B autour.',
      );
    }
    return toIssue(data);
  }
}

@ApiTags('places')
@ApiBearerAuth()
@Controller('places/:id/issues')
export class PlaceIssuesController {
  constructor(private readonly issues: IssuesService) {}

  /** Signaler une erreur sur un lieu (menu, horaires, fermeture exceptionnelle, grève, autre). Connexion requise. */
  @Post()
  create(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateIssueDto) {
    return this.issues.create(user, id, dto);
  }

  /** Fermeture ou grève signalée aujourd'hui (bandeau d'alerte de la fiche). */
  @Public()
  @Get('alert')
  alert(@Param('id', ParseUUIDPipe) id: string) {
    return this.issues.alert(id);
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/issues')
export class AdminIssuesController {
  constructor(private readonly issues: IssuesService) {}

  /** Signalements d'erreurs (par défaut : ceux à traiter). */
  @Get()
  list(@Query() q: ListIssuesDto) {
    return this.issues.list(q);
  }

  /** Traiter un signalement : confirmé (ex. grève avérée), corrigé, rejeté, ou ré-ouvert. */
  @Patch(':id')
  update(@CurrentUser() me: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateIssueDto) {
    return this.issues.update(me, id, dto);
  }
}

@Module({
  imports: [FavoritesModule],
  controllers: [PlaceIssuesController, AdminIssuesController],
  providers: [IssuesService],
})
export class IssuesModule {}
