import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { SupabaseService } from '../../supabase/supabase.service';
import { AppException } from '../errors/app.exception';
import { AuthUser, isPremium, ProfileRow } from './auth.types';
import { IS_PUBLIC_KEY } from './decorators';

/**
 * Guard global : vérifie le JWT Supabase envoyé en `Authorization: Bearer <access_token>`
 * puis charge le profil (rôle, statut étudiant, Premium).
 */
@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly supabase: SupabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const req = context.switchToHttp().getRequest<Request>();
    const token = this.extractToken(req);

    if (!token) {
      if (isPublic) return true;
      throw new AppException('AUTH_REQUIRED');
    }

    const { data, error } = await this.supabase.admin.auth.getUser(token);
    if (error || !data?.user) throw new AppException('INVALID_TOKEN');

    type GuardProfile = Pick<ProfileRow, 'id' | 'role' | 'student_status' | 'premium_until' | 'campus_id'>;
    const columns = 'id, role, student_status, premium_until, campus_id';
    let { data: profile } = await this.supabase.admin
      .from('profiles')
      .select(columns)
      .eq('id', data.user.id)
      .maybeSingle<GuardProfile>();
    if (!profile) {
      // Compte créé avant le trigger handle_new_user (ou trigger absent) : on crée le profil à la volée.
      const meta = (data.user.user_metadata ?? {}) as { display_name?: string };
      await this.supabase.admin
        .from('profiles')
        .upsert({ id: data.user.id, display_name: meta.display_name?.slice(0, 60) || null }, { onConflict: 'id', ignoreDuplicates: true });
      ({ data: profile } = await this.supabase.admin
        .from('profiles')
        .select(columns)
        .eq('id', data.user.id)
        .maybeSingle<GuardProfile>());
    }
    if (!profile) throw new AppException('PROFILE_NOT_FOUND');

    const user: AuthUser = {
      id: data.user.id,
      email: data.user.email ?? null,
      role: profile.role,
      studentStatus: profile.student_status,
      isPremium: isPremium(profile.premium_until),
      campusId: profile.campus_id,
    };
    req.user = user;
    return true;
  }

  private extractToken(req: Request): string | null {
    const header = req.headers.authorization;
    if (!header) return null;
    const [scheme, value] = header.split(' ');
    return scheme?.toLowerCase() === 'bearer' && value ? value : null;
  }
}
