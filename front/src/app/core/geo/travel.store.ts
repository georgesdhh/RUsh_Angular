import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RushApiService } from '../api/rush-api.service';
import type { LatLng, TravelTime } from '../api/rush-api.types';

/** Temps de trajet réels (à pied / vélo) depuis la position courante, mis en cache par lieu. */
@Injectable({ providedIn: 'root' })
export class TravelStore {
  private readonly api = inject(RushApiService);
  private originKey = '';
  readonly times = signal<Record<string, TravelTime>>({});

  /** Charge les temps manquants pour ces lieux (ne bloque jamais l'affichage). */
  async load(origin: LatLng | null, ids: string[]): Promise<void> {
    if (!origin || !ids.length) return;
    const key = `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}`;
    if (key !== this.originKey) {
      this.originKey = key;
      this.times.set({});
    }
    const missing = ids.filter((id) => !this.times()[id]).slice(0, 50);
    if (!missing.length) return;
    try {
      const res = await firstValueFrom(this.api.travel(origin.lat, origin.lng, missing));
      if (key === this.originKey) this.times.update((t) => ({ ...t, ...res }));
    } catch {
      // On garde l'estimation à vol d'oiseau renvoyée par la recherche.
    }
  }
}

/** Liens d'itinéraire Google Maps (transports en commun en temps réel). */
export function routeLinks(from: LatLng | null, to: LatLng) {
  const dest = `${to.lat},${to.lng}`;
  const orig = from ? `&origin=${from.lat},${from.lng}` : '';
  return {
    transit: `https://www.google.com/maps/dir/?api=1${orig}&destination=${dest}&travelmode=transit`,
    walk: `https://www.google.com/maps/dir/?api=1${orig}&destination=${dest}&travelmode=walking`,
  };
}
