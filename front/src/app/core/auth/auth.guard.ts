import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SessionStore } from '../state/session.store';
import { AuthService } from './auth.service';

/** Redirige vers /connexion (puis revient) si personne n'est connecté. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  return auth.isLoggedIn() ? true : router.createUrlTree(['/connexion'], { queryParams: { redirect: state.url } });
};

/** Empêche d'ouvrir /connexion ou /inscription quand on est déjà connecté (avec une session valide). */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const session = inject(SessionStore);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) return true;
  // Session locale présente : on vérifie qu'elle est encore acceptée par l'API (sinon refresh() la vide).
  const profile = session.profile() ?? (await session.refresh());
  return profile ? router.createUrlTree(['/profil']) : true;
};

/** Réservé aux comptes admin. */
export const adminGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const session = inject(SessionStore);
  const router = inject(Router);
  await auth.whenReady();
  if (!auth.isLoggedIn()) return router.createUrlTree(['/connexion'], { queryParams: { redirect: state.url } });
  const profile = session.profile() ?? (await session.refresh());
  return profile?.role === 'admin' ? true : router.createUrlTree(['/profil']);
};
