import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { SupabaseService } from '../supabase.service';

/**
 * Écoute la table place_crowd_status (Supabase Realtime, lecture publique) :
 * `version` change dès qu'un étudiant signale l'affluence quelque part.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly supabase = inject(SupabaseService).client;
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private started = false;

  readonly version = signal(0);
  readonly lastPlaceId = signal<string | null>(null);

  start(): void {
    if (this.started || !this.isBrowser) return;
    this.started = true;
    this.supabase
      .channel('crowd-status')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'place_crowd_status' }, (payload) => {
        const row = (payload.new ?? payload.old) as { place_id?: string } | null;
        this.lastPlaceId.set(row?.place_id ?? null);
        this.version.update((v) => v + 1);
      })
      .subscribe();
  }

  /** À appeler après une action locale (signalement) pour rafraîchir les listes sans attendre Realtime. */
  bump(placeId: string): void {
    this.lastPlaceId.set(placeId);
    this.version.update((v) => v + 1);
  }
}
