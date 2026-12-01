import type { PlaceSummary } from '../api/rush-api.types';

/** « Ouvert · ferme à 14:00 », « Fermé · ouvre à 18:30 », « Fermé aujourd'hui »… (hh:mm = heure de Paris). */
export function openingStatus(p: Pick<PlaceSummary, 'isOpen' | 'hoursToday'>, now: string): { open: boolean; label: string } | null {
  const ranges = p.hoursToday ?? [];
  if (p.isOpen === null || p.isOpen === undefined) return null;
  if (p.isOpen) {
    const cur = ranges.find((r) => r.opensAt <= now && (now < r.closesAt || r.closesAt === '00:00'));
    return { open: true, label: cur ? `Ouvert · ferme à ${cur.closesAt}` : 'Ouvert' };
  }
  const next = ranges.find((r) => r.opensAt > now);
  if (next) return { open: false, label: `Fermé · ouvre à ${next.opensAt}` };
  return { open: false, label: ranges.length ? 'Fermé pour aujourd’hui' : 'Fermé aujourd’hui' };
}

/** Service d'un resto U : le midi ou le soir. */
export type Service = 'midi' | 'soir';
/** Choix d'affichage de « Où manger » : ce qui est ouvert maintenant, ce midi ou ce soir. */
export type ServiceMode = 'now' | Service;

type Range = { opensAt: string; closesAt: string };
const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const span = (r: Range): [number, number] => {
  const o = mins(r.opensAt);
  const c = r.closesAt === '00:00' ? 24 * 60 : mins(r.closesAt);
  return [o, c > o ? c : 24 * 60];
};

/** Plage « du midi » : ouverte sur 11h30–14h. Plage « du soir » : démarre après 17h ou finit après 19h (comme le back). */
export function inService(r: Range, s: Service): boolean {
  const [o, c] = span(r);
  return s === 'midi' ? o < 14 * 60 && c > 11 * 60 + 30 : o >= 17 * 60 || c > 19 * 60;
}

/** Plages du jour qui correspondent à ce service (une cafèt' ouverte 8h–19h30 sert midi ET soir). */
export const serviceRanges = <T extends Range>(ranges: readonly T[] | null | undefined, s: Service): T[] =>
  (ranges ?? []).filter((r) => inService(r, s));

/** Service en cours : le midi jusqu'à 16h, le soir ensuite. */
export const currentService = (nowHHMM: string): Service => (nowHHMM < '16:00' ? 'midi' : 'soir');

export const rangesLabel = (ranges: readonly Range[]) => ranges.map((r) => `${r.opensAt}–${r.closesAt}`).join(' · ');

/**
 * Ouvert en continu (typiquement une cafèt' 8h–18h) : une plage qui couvre le matin ET l'après-midi.
 * Pour ces lieux, parler de « service du midi / du soir » n'a pas de sens : on affiche la journée.
 */
export const isAllDay = (ranges: readonly Range[] | null | undefined): boolean =>
  (ranges ?? []).some((r) => {
    const [o, c] = span(r);
    return o <= 10 * 60 + 30 && c >= 15 * 60 + 30;
  });

const SHORT_DAYS = ['', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

/**
 * Semaine regroupée : « Lun – Ven 08:00–18:00 », « Sam – Dim Fermé ».
 * `days` = weekday (1 = lundi … 7 = dimanche) → libellé des horaires de ce jour.
 */
export function groupWeek(days: ReadonlyMap<number, string>, today: number): { label: string; hours: string; today: boolean; closed: boolean }[] {
  const out: { from: number; to: number; hours: string }[] = [];
  for (let d = 1; d <= 7; d++) {
    const hours = days.get(d) ?? 'Fermé';
    const last = out[out.length - 1];
    if (last && last.hours === hours && last.to === d - 1) last.to = d;
    else out.push({ from: d, to: d, hours });
  }
  return out.map((g) => ({
    label: g.from === g.to ? SHORT_DAYS[g.from] : `${SHORT_DAYS[g.from]} – ${SHORT_DAYS[g.to]}`,
    hours: g.hours,
    today: today >= g.from && today <= g.to,
    closed: g.hours === 'Fermé',
  }));
}
