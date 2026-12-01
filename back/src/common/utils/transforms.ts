/** Transforme 'true' / 'false' (query string) en booléen ; laisse le reste tel quel pour que @IsBoolean échoue. */
export const toBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  return value;
};

/** 'ru,cafet' ou ['ru','cafet'] → ['ru','cafet'] */
export const toArray = ({ value }: { value: unknown }): unknown => {
  if (value === undefined || value === null || value === '') return undefined;
  const list: unknown[] = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [value];
  return list.map((v: unknown) => (typeof v === 'string' ? v.trim() : v)).filter(Boolean);
};

export const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export const DIETS = ['vege', 'vegan', 'sansporc', 'halal', 'casher', 'sans_gluten'] as const;
export type Diet = (typeof DIETS)[number];

export const PLACE_KINDS = ['ru', 'cafet', 'restaurant', 'fast_food', 'coffee_shop', 'bakery'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** Vitesse de marche moyenne : 80 m/min (≈ 4,8 km/h) */
export const walkMinutes = (distanceM: number | null | undefined): number | null =>
  distanceM === null || distanceM === undefined ? null : Math.max(1, Math.ceil(distanceM / 80));

/** Estimation d'attente identique à la maquette quand personne ne l'a renseignée. */
export const estimateWait = (occupancy: number | null | undefined): number | null =>
  occupancy === null || occupancy === undefined ? null : Math.max(2, Math.round(occupancy / 4.5));

export type CrowdLevel = 'green' | 'orange' | 'red';
export const crowdLevel = (occupancy: number | null | undefined): CrowdLevel | null =>
  occupancy === null || occupancy === undefined ? null : occupancy < 40 ? 'green' : occupancy < 75 ? 'orange' : 'red';

export const CROWD_LABELS: Record<CrowdLevel, string> = {
  green: 'Tranquille',
  orange: 'Ça se remplit',
  red: 'Blindé',
};
