import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, NotEquals, ValidateIf } from 'class-validator';
import type { AuthUser, ProfileRow, Role, StudentStatus } from '../common/auth/auth.types';
import { CurrentUser, Roles } from '../common/auth/decorators';
import { paginate, PaginationQueryDto, rangeOf } from '../common/dto/pagination.dto';
import { AppException } from '../common/errors/app.exception';
import { unwrap, unwrapOne } from '../common/errors/supabase-error.mapper';
import { trim } from '../common/utils/transforms';
import { toProfile } from '../me/me.service';
import { SupabaseService } from '../supabase/supabase.service';

export class ListUsersDto extends PaginationQueryDto {
  /** Recherche sur pseudo / nom affiché */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  q?: string;

  @IsOptional()
  @IsIn(['student', 'partner', 'admin'])
  role?: Role;

  @IsOptional()
  @IsIn(['unverified', 'pending', 'verified', 'rejected'])
  studentStatus?: StudentStatus;
}

export class AdminUpdateUserDto {
  @IsOptional()
  @IsIn(['student', 'partner', 'admin'])
  role?: Role;

  @IsOptional()
  @IsIn(['unverified', 'pending', 'verified', 'rejected'])
  studentStatus?: StudentStatus;

  /** Date de fin du Premium (ISO 8601), ou null pour le retirer. En attendant l'intégration du paiement. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  premiumUntil?: string | null;
}

export class AdjustPointsDto {
  @IsInt()
  @Min(-10000)
  @Max(10000)
  @NotEquals(0)
  delta: number;
}

@Injectable()
export class AdminService {
  constructor(private readonly supabase: SupabaseService) {}

  async listUsers(q: ListUsersDto) {
    const [from, to] = rangeOf(q.page, q.limit);
    let query = this.supabase.admin.from('profiles').select('*', { count: 'exact' });
    if (q.role) query = query.eq('role', q.role);
    if (q.studentStatus) query = query.eq('student_status', q.studentStatus);
    if (q.q) {
      const safe = q.q.replace(/[%_,()]/g, ' ');
      query = query.or(`username.ilike.%${safe}%,display_name.ilike.%${safe}%`);
    }
    const { data, error, count } = await query.order('created_at', { ascending: false }).range(from, to).returns<ProfileRow[]>();
    const rows = unwrap({ data, error });
    // L'email vit dans auth.users : on le récupère pour que l'admin sache qui il gère.
    const emails = await Promise.all(
      rows.map(async (r) => (await this.supabase.admin.auth.admin.getUserById(r.id)).data.user?.email ?? null),
    );
    return paginate(rows.map((r, i) => toProfile(r, emails[i])), count ?? 0, q.page, q.limit);
  }

  async updateUser(admin: AuthUser, id: string, dto: AdminUpdateUserDto) {
    if (id === admin.id && dto.role && dto.role !== 'admin') {
      throw new AppException('FORBIDDEN', 'Tu ne peux pas retirer ton propre rôle admin.');
    }
    const patch: Partial<ProfileRow> = {};
    if (dto.role !== undefined) patch.role = dto.role;
    if (dto.studentStatus !== undefined) patch.student_status = dto.studentStatus;
    if (dto.premiumUntil !== undefined) patch.premium_until = dto.premiumUntil;
    const row = Object.keys(patch).length
      ? unwrapOne(
          await this.supabase.admin.from('profiles').update(patch).eq('id', id).select('*').maybeSingle<ProfileRow>(),
          'PROFILE_NOT_FOUND',
        )
      : unwrapOne(await this.supabase.admin.from('profiles').select('*').eq('id', id).maybeSingle<ProfileRow>(), 'PROFILE_NOT_FOUND');
    const email = (await this.supabase.admin.auth.admin.getUserById(id)).data.user?.email ?? null;
    return toProfile(row, email);
  }

  /** Annule les points encore en attente d'un utilisateur (faux signalements). */
  async cancelPendingPoints(id: string) {
    const cancelled = await this.supabase.rpc<number>('cancel_pending_points', { p_user: id });
    const row = unwrapOne(
      await this.supabase.admin.from('profiles').select('points, points_pending').eq('id', id).maybeSingle<{ points: number; points_pending: number }>(),
      'PROFILE_NOT_FOUND',
    );
    return { cancelled, balance: row.points, pending: row.points_pending };
  }

  async adjustPoints(id: string, dto: AdjustPointsDto) {
    const awarded = await this.supabase.rpc<number>('award_points', {
      p_user: id,
      p_delta: dto.delta,
      p_reason: 'admin_adjustment',
      p_ref: null,
      p_daily_cap: null,
    });
    const row = unwrapOne(
      await this.supabase.admin.from('profiles').select('points').eq('id', id).maybeSingle<{ points: number }>(),
      'PROFILE_NOT_FOUND',
    );
    return { applied: awarded, balance: row.points };
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/users')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get()
  list(@Query() q: ListUsersDto) {
    return this.admin.listUsers(q);
  }

  /** Change le rôle (ex : passer un compte en "partner"), le statut étudiant ou le Premium. */
  @Patch(':id')
  update(@CurrentUser() me: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminUpdateUserDto) {
    return this.admin.updateUser(me, id, dto);
  }

  /** Ajustement manuel de points (sans plafond journalier). */
  @Post(':id/points')
  adjust(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdjustPointsDto) {
    return this.admin.adjustPoints(id, dto);
  }

  /** Annule tous les points en attente (signalements des dernières 24 h) d'un utilisateur. */
  @Post(':id/points/cancel-pending')
  cancelPending(@Param('id', ParseUUIDPipe) id: string) {
    return this.admin.cancelPendingPoints(id);
  }
}

@Module({
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
