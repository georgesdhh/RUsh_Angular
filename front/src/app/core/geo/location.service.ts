import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { RushApiService } from '../api/rush-api.service';
import type { Campus, LatLng } from '../api/rush-api.types';
import { SessionStore } from '../state/session.store';

export interface Origin extends LatLng {
  /** gps = position réelle de l'étudiant ; campus = centre du campus (GPS refusé ou trop loin) */
  source: 'gps' | 'campus';
  label: string;
  campusId: string | null;
}

/** Au-delà, la position GPS n'est pas « sur le campus » : on centre sur le campus le plus proche. */
const MAX_CAMPUS_DISTANCE_KM = 5;

export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * Décide autour de quel point afficher les restos :
 * GPS si l'étudiant est près d'un campus, sinon son campus (profil), sinon le premier campus.
 */
@Injectable({ providedIn: 'root' })
export class LocationService {
  private readonly api = inject(RushApiService);
  private readonly session = inject(SessionStore);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private campusesCache: Campus[] | null = null;

  readonly origin = signal<Origin | null>(null);
  /** Dernière position GPS connue (envoyée avec les signalements d'affluence). */
  readonly gps = signal<LatLng | null>(null);

  async campuses(): Promise<Campus[]> {
    if (!this.campusesCache) this.campusesCache = await firstValueFrom(this.api.campuses());
    return this.campusesCache;
  }

  /** Position GPS du navigateur (null si refusée, indisponible ou trop lente). */
  currentPosition(timeoutMs = 6000): Promise<LatLng | null> {
    if (!this.isBrowser || !('geolocation' in navigator)) return Promise.resolve(null);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
          this.gps.set(pos);
          resolve(pos);
        },
        () => resolve(null),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
      );
    });
  }

  async resolve(force = false): Promise<Origin> {
    const cached = this.origin();
    if (cached && !force) return cached;

    const [campuses, gps] = await Promise.all([this.campuses().catch(() => [] as Campus[]), this.currentPosition()]);
    const profileCampus = campuses.find((c) => c.id === this.session.profile()?.campusId) ?? null;

    let origin: Origin;
    if (gps) {
      const nearest = [...campuses].sort((a, b) => distanceKm(gps, a.location) - distanceKm(gps, b.location))[0];
      if (!nearest || distanceKm(gps, nearest.location) <= MAX_CAMPUS_DISTANCE_KM) {
        origin = { ...gps, source: 'gps', label: 'Autour de toi', campusId: nearest?.id ?? null };
      } else {
        const c = profileCampus ?? nearest;
        origin = { ...c.location, source: 'campus', label: c.name, campusId: c.id };
      }
    } else {
      const c = profileCampus ?? campuses[0];
      if (!c) throw new Error('NO_CAMPUS');
      origin = { ...c.location, source: 'campus', label: c.name, campusId: c.id };
    }
    this.origin.set(origin);
    return origin;
  }

  /** Choix manuel d'un campus (bouton « changer »). */
  useCampus(c: Campus): Origin {
    const origin: Origin = { ...c.location, source: 'campus', label: c.name, campusId: c.id };
    this.origin.set(origin);
    return origin;
  }
}
