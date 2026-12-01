import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorCode, errorMessage } from '../api/api-error';
import { RushApiService } from '../api/rush-api.service';
import type { Profile } from '../api/rush-api.types';
import { AuthService } from '../auth/auth.service';

/** Profil de l'étudiant connecté (points, niveau, statut), partagé par le header et les pages. */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly api = inject(RushApiService);
  readonly auth = inject(AuthService);

  readonly profile = signal<Profile | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  readonly isLoggedIn = this.auth.isLoggedIn;
  readonly displayName = computed(() => {
    const p = this.profile();
    return p?.displayName || p?.username || this.auth.email()?.split('@')[0] || 'Étudiant';
  });
  readonly initial = computed(() => this.displayName().charAt(0).toUpperCase());
  readonly isAdmin = computed(() => this.profile()?.role === 'admin');
  readonly isVerified = computed(() => {
    const p = this.profile();
    return !!p && (p.studentStatus === 'verified' || p.role === 'admin');
  });

  constructor() {
    // Recharge le profil à chaque connexion / déconnexion.
    effect(() => {
      const uid = this.auth.userId();
      untracked(() => {
        if (uid) void this.refresh();
        else this.profile.set(null);
      });
    });
  }

  async refresh(): Promise<Profile | null> {
    if (!this.auth.isLoggedIn()) return null;
    this.loading.set(true);
    try {
      const p = await firstValueFrom(this.api.me());
      this.profile.set(p);
      this.error.set(null);
      return p;
    } catch (e) {
      const code = errorCode(e);
      if (code === 'INVALID_TOKEN' || code === 'AUTH_REQUIRED' || code === 'PROFILE_NOT_FOUND') {
        // Session locale périmée (token révoqué, compte supprimé…) : on la vide pour pouvoir se reconnecter.
        await this.auth.signOut().catch(() => undefined);
        this.error.set('Ta session a expiré, reconnecte-toi.');
      } else {
        this.error.set(errorMessage(e, 'Profil indisponible.'));
      }
      return null;
    } finally {
      this.loading.set(false);
    }
  }

  /** Mise à jour optimiste du solde après un signalement / avis / bon plan. */
  addPoints(n: number): void {
    if (!n) return;
    this.profile.update((p) => (p ? { ...p, points: p.points + n } : p));
  }

  /** Points gagnés mais pas encore dépensables (signalement d'affluence). */
  addPendingPoints(n: number): void {
    if (!n) return;
    this.profile.update((p) => (p ? { ...p, pointsPending: (p.pointsPending ?? 0) + n } : p));
  }
}
