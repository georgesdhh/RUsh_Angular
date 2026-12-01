import { Routes } from '@angular/router';
import { adminGuard, authGuard, guestGuard } from './core/auth/auth.guard';

export const routes: Routes = [
  { path: '', title: 'RUsh · Où manger maintenant ?', loadComponent: () => import('./pages/live/live.page').then((m) => m.LivePage) },
  { path: 'plans-b', title: 'RUsh · Plans B', loadComponent: () => import('./pages/plan-b/plan-b.page').then((m) => m.PlanBPage) },
  {
    path: 'profil',
    title: 'RUsh · Profil',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/profil/profil.page').then((m) => m.ProfilPage),
  },
  {
    path: 'boutique',
    title: 'RUsh · Boutique',
    loadComponent: () => import('./pages/boutique/boutique.page').then((m) => m.BoutiquePage),
  },
  {
    path: 'points',
    title: 'RUsh · Gagner des points',
    loadComponent: () => import('./pages/points/points.page').then((m) => m.PointsPage),
  },
  {
    path: 'premium',
    title: 'RUsh · Pass Premium',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/premium/premium.page').then((m) => m.PremiumPage),
  },
  {
    path: 'admin',
    title: 'RUsh · Admin',
    canActivate: [adminGuard],
    loadComponent: () => import('./pages/admin/admin.page').then((m) => m.AdminPage),
  },
  {
    path: 'connexion',
    title: 'RUsh · Connexion',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'inscription',
    title: 'RUsh · Inscription',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/auth/signup.page').then((m) => m.SignupPage),
  },
  { path: '**', redirectTo: '' },
];
