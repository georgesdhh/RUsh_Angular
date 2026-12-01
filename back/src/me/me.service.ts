import { Injectable } from '@nestjs/common';
import { AuthUser, isPremium, ProfileRow } from '../common/auth/auth.types';
import { unwrapOne } from '../common/errors/supabase-error.mapper';
import { levelFor } from '../points/levels';
import { SupabaseService } from '../supabase/supabase.service';
import { UpdateMeDto } from './dto/update-me.dto';

export function toProfile(row: ProfileRow, email?: string | null) {
  return {
    id: row.id,
    email: email ?? undefined,
    username: row.username,
    displayName: row.display_name,
    campusId: row.campus_id,
    role: row.role,
    studentStatus: row.student_status,
    isPremium: isPremium(row.premium_until),
    premiumUntil: row.premium_until,
    diets: row.diets,
    points: row.points,
    /** Points gagnés mais pas encore dépensables (signalements récents, anti-triche). */
    pointsPending: row.points_pending ?? 0,
    pointsEarned: row.points_earned ?? row.points,
    level: levelFor(row.points_earned ?? row.points),
    createdAt: row.created_at,
  };
}

@Injectable()
export class MeService {
  constructor(private readonly supabase: SupabaseService) {}

  async get(user: AuthUser) {
    await this.supabase.rpc('release_pending_points', { p_user: user.id });
    const row = unwrapOne(
      await this.supabase.admin.from('profiles').select('*').eq('id', user.id).maybeSingle<ProfileRow>(),
      'PROFILE_NOT_FOUND',
    );
    return toProfile(row, user.email);
  }

  async update(user: AuthUser, dto: UpdateMeDto) {
    const patch: Partial<ProfileRow> = {};
    if (dto.username !== undefined) patch.username = dto.username;
    if (dto.displayName !== undefined) patch.display_name = dto.displayName;
    if (dto.campusId !== undefined) patch.campus_id = dto.campusId;
    if (dto.diets !== undefined) patch.diets = [...new Set(dto.diets)];
    if (Object.keys(patch).length === 0) return this.get(user);

    const row = unwrapOne(
      await this.supabase.admin.from('profiles').update(patch).eq('id', user.id).select('*').maybeSingle<ProfileRow>(),
      'PROFILE_NOT_FOUND',
    );
    return toProfile(row, user.email);
  }
}
