/** Durée approximative : « ~12 min », « ~1 h », « ~1 h 05 ». Toujours avec « ~ » : ce sont des estimations. */
export function approxDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '';
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `~${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `~${h} h ${String(r).padStart(2, '0')}` : `~${h} h`;
}
