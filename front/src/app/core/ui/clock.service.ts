import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/** Horloge partagée : rafraîchit « il y a X min », l'heure du header et les comptes à rebours. */
@Injectable({ providedIn: 'root' })
export class ClockService {
  readonly now = signal(Date.now());

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      setInterval(() => this.now.set(Date.now()), 1000);
    }
  }
}

const PARIS_TIME = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
export const parisHourMinute = (ms: number) => PARIS_TIME.format(new Date(ms));

/** « à l’instant », « il y a 4 min », « il y a 2 h » */
export function ago(iso: string | null | undefined, now: number): string {
  if (!iso) return '';
  const min = Math.floor((now - Date.parse(iso)) / 60000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `il y a ${h} h` : `il y a ${Math.floor(h / 24)} j`;
}

/** Compte à rebours « 1h29 » ou « 12:04 » jusqu'à une date ISO. */
export function countdown(iso: string, now: number): string {
  const s = Math.max(0, Math.floor((Date.parse(iso) - now) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}
