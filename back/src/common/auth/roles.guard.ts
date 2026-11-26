import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppException } from '../errors/app.exception';
import type { Role } from './auth.types';
import { ROLES_KEY, VERIFIED_STUDENT_KEY } from './decorators';

/** Vérifie @Roles(...) et @VerifiedStudent() après SupabaseAuthGuard. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    const needsVerified = this.reflector.getAllAndOverride<boolean | undefined>(VERIFIED_STUDENT_KEY, targets);
    if (!roles?.length && !needsVerified) return true;

    const user = context.switchToHttp().getRequest<Request>().user;
    if (!user) throw new AppException('AUTH_REQUIRED');

    if (roles?.length && !roles.includes(user.role)) throw new AppException('FORBIDDEN');
    if (needsVerified && user.role !== 'admin' && user.studentStatus !== 'verified') {
      throw new AppException('STUDENT_NOT_VERIFIED');
    }
    return true;
  }
}
