import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser, Role } from './auth.types';

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';
export const VERIFIED_STUDENT_KEY = 'verifiedStudent';

/** Route accessible sans connexion (le token est quand même lu s'il est fourni). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Restreint la route à certains rôles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Exige un statut étudiant vérifié (les admins passent toujours). */
export const VerifiedStudent = () => SetMetadata(VERIFIED_STUDENT_KEY, true);

/** Injecte l'utilisateur connecté (undefined sur une route @Public sans token). */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  return ctx.switchToHttp().getRequest<Request>().user;
});
