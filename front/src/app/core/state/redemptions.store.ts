import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RushApiService } from '../api/rush-api.service';
import { AuthService } from '../auth/auth.service';

export interface RevealedCode {
  code: string;
  expiresAt: string;
}

/** Codes promo déjà révélés aujourd'hui (pour réafficher le code et son compte à rebours). */
@Injectable({ providedIn: 'root' })
export class RedemptionsStore {
  private readonly api = inject(RushApiService);
  private readonly auth = inject(AuthService);
  readonly byOffer = signal<Record<string, RevealedCode>>({});

  constructor() {
    effect(() => {
      const uid = this.auth.userId();
      untracked(() => (uid ? void this.restore() : this.byOffer.set({})));
    });
  }

  async restore(): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.myRedemptions());
      const map: Record<string, RevealedCode> = {};
      for (const r of res.data) {
        if (r.isValid && r.code && r.offer && !map[r.offer.id]) map[r.offer.id] = { code: r.code, expiresAt: r.expiresAt };
      }
      this.byOffer.set(map);
    } catch {
      /* pas bloquant */
    }
  }

  set(offerId: string, value: RevealedCode): void {
    this.byOffer.update((m) => ({ ...m, [offerId]: value }));
  }
}
