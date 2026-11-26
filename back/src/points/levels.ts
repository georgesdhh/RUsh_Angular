/** Paliers de points (le palier "Éclaireur" reprend la maquette : 120 pts → prochain palier à 200). */
export const LEVELS = [
  { key: 'rookie', name: 'Nouveau', min: 0 },
  { key: 'scout', name: 'Éclaireur', min: 100 },
  { key: 'regular', name: 'Habitué', min: 200 },
  { key: 'expert', name: 'Pro du RU', min: 500 },
  { key: 'legend', name: 'Légende', min: 1000 },
] as const;

export interface LevelInfo {
  key: string;
  name: string;
  min: number;
  nextAt: number | null;
  /** Progression vers le palier suivant, de 0 à 100 */
  progress: number;
}

export function levelFor(points: number): LevelInfo {
  let idx = 0;
  for (let i = 0; i < LEVELS.length; i++) if (points >= LEVELS[i].min) idx = i;
  const current = LEVELS[idx];
  const next = LEVELS[idx + 1];
  const progress = next
    ? Math.min(100, Math.max(0, Math.round(((points - current.min) / (next.min - current.min)) * 100)))
    : 100;
  return { key: current.key, name: current.name, min: current.min, nextAt: next?.min ?? null, progress };
}
