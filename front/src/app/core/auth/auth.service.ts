import { Injectable, computed, inject, signal } from '@angular/core';
import type { Session } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase.service';

/** Inscription / connexion via Supabase Auth. Le token est ensuite ajouté aux appels API par authInterceptor. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly session = signal<Session | null>(null);
  private readonly readyPromise: Promise<void>;

  /** true une fois la session locale relue (évite de rediriger vers /connexion trop tôt). */
  readonly ready = signal(false);
  readonly isLoggedIn = computed(() => !!this.session());
  readonly userId = computed(() => this.session()?.user.id ?? null);
  readonly email = computed(() => this.session()?.user.email ?? null);

  constructor() {
    this.readyPromise = this.supabase.auth
      .getSession()
      .then(({ data }) => this.session.set(data.session))
      .catch(() => this.session.set(null))
      .finally(() => this.ready.set(true));
    this.supabase.auth.onAuthStateChange((_event, session) => this.session.set(session));
  }

  whenReady(): Promise<void> {
    return this.readyPromise;
  }

  /** Token courant (rafraîchi automatiquement par supabase-js). */
  async accessToken(): Promise<string | null> {
    const { data } = await this.supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }

  /** Un email universitaire connu est vérifié automatiquement côté back. */
  signUp(email: string, password: string, displayName?: string, emailRedirectTo?: string) {
    return this.supabase.auth.signUp({
      email,
      password,
      options: { data: displayName ? { display_name: displayName } : undefined, emailRedirectTo },
    });
  }

  signIn(email: string, password: string) {
    return this.supabase.auth.signInWithPassword({ email, password });
  }

  resetPassword(email: string, redirectTo: string) {
    return this.supabase.auth.resetPasswordForEmail(email, { redirectTo });
  }

  signOut() {
    return this.supabase.auth.signOut();
  }
}

/** Traduit les messages Supabase Auth (en anglais) en français. */
export function authErrorMessage(message: string | undefined): string {
  const m = (message ?? '').toLowerCase();
  if (m.includes('invalid login credentials')) return 'Email ou mot de passe incorrect.';
  if (m.includes('email not confirmed')) return 'Confirme d’abord ton email (regarde dans ta boîte mail).';
  if (m.includes('already registered') || m.includes('already been registered')) return 'Un compte existe déjà avec cet email.';
  if (m.includes('password should be') || m.includes('weak password')) return 'Mot de passe trop faible (8 caractères minimum).';
  if (m.includes('rate limit') || m.includes('too many')) return 'Trop de tentatives, réessaie dans quelques minutes.';
  if (m.includes('invalid email') || m.includes('unable to validate email')) return 'Adresse email invalide.';
  if (m.includes('failed to fetch') || m.includes('network')) return 'Connexion à Supabase impossible. Vérifie ta connexion internet.';
  return message || 'Une erreur est survenue.';
}
