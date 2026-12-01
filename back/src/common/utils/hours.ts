/** Outils horaires (heure de Paris) partagés : affluence, recherche, simulation. */

export interface HoursRow {
  place_id: string;
  weekday: number;
  opens_at: string;
  closes_at: string;
}

export const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

export const toHHMM = (min: number): string =>
  `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Jour ISO (1 = lundi) et minutes depuis minuit, heure de Paris. */
export function parisNow(at = new Date()): { weekday: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1;
  return { weekday, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** Plages [ouverture, fermeture[ en minutes pour un jour (une plage qui passe minuit est coupée à 24h). */
export function rangesFor(hours: HoursRow[], weekday: number): [number, number][] {
  return hours
    .filter((h) => h.weekday === weekday)
    .map((h) => {
      const o = toMinutes(h.opens_at);
      const c = toMinutes(h.closes_at);
      return [o, c > o ? c : 24 * 60] as [number, number];
    })
    .sort((a, b) => a[0] - b[0]);
}

export const inRanges = (ranges: [number, number][], minute: number) => ranges.some(([o, c]) => minute >= o && minute < c);

/** « Ouvert le soir » : une plage qui démarre après 17h ou se termine après 19h. */
export const EVENING_FROM = 19 * 60;
export const hasEvening = (ranges: [number, number][]) => ranges.some(([o, c]) => o >= 17 * 60 || c > EVENING_FROM);

/** Minuit (heure de Paris) aujourd'hui, en ISO UTC. */
export function parisMidnightIso(now = new Date()): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(now);
  const off = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' })
    .formatToParts(now)
    .find((p) => p.type === 'timeZoneName')!
    .value.replace('GMT', '');
  return new Date(`${day}T00:00:00${off || '+00:00'}`).toISOString();
}
