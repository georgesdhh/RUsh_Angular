import { Injectable, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { RushApiService } from '../api/rush-api.service';
import { ToastService } from '../ui/toast.service';
import { SessionStore } from './session.store';

const KEY = 'rush.favorites';

function readLocal(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeLocal(ids: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* navigation privée : tant pis, les favoris restent en mémoire */
  }
}

/**
 * Lieux favoris. Sans compte : gardés dans le navigateur.
 * Connecté : enregistrés sur le compte (le back prévient alors l'étudiant en cas de grève / fermeture confirmée),
 * et les favoris ajoutés avant la connexion sont envoyés au compte.
 */
@Injectable({ providedIn: 'root' })
export class FavoritesStore {
  private readonly api = inject(RushApiService);
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly ids = signal<string[]>(this.isBrowser ? readLocal() : []);
  readonly set = computed(() => new Set(this.ids()));
  /** Le compte n'est pas joignable pour les favoris (migration pas encore lancée) : on reste en local. */
  private serverOk = true;

  constructor() {
    if (!this.isBrowser) return;
    effect(() => {
      const uid = this.session.auth.userId();
      if (uid) untracked(() => void this.sync());
    });
  }

  has(id: string): boolean {
    return this.set().has(id);
  }

  private apply(ids: string[]): void {
    this.ids.set(ids);
    writeLocal(ids);
  }

  /** Fusionne les favoris locaux avec ceux du compte. */
  private async sync(): Promise<void> {
    try {
      const remote = (await firstValueFrom(this.api.favorites())).placeIds;
      const missing = this.ids().filter((id) => !remote.includes(id));
      for (const id of missing) await firstValueFrom(this.api.addFavorite(id)).catch(() => null);
      this.serverOk = true;
      this.apply([...missing, ...remote]);
    } catch {
      this.serverOk = false;
    }
  }

  async toggle(id: string, name?: string): Promise<void> {
    const was = this.has(id);
    const next = was ? this.ids().filter((x) => x !== id) : [id, ...this.ids()];
    this.apply(next);
    this.toast.show(was ? 'Retiré de tes favoris' : `${name ?? 'Lieu'} ajouté à tes favoris ⭐`);
    if (!this.session.isLoggedIn() || !this.serverOk) return;
    try {
      const res = await firstValueFrom(was ? this.api.removeFavorite(id) : this.api.addFavorite(id));
      this.apply(res.placeIds);
    } catch {
      // On garde le choix en local ; il sera renvoyé au compte à la prochaine connexion.
    }
  }
}
