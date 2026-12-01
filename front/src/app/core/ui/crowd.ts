import type { CrowdLevel, Diet, PlaceKind } from '../api/rush-api.types';

/** Niveaux d'affluence, identiques à la maquette et au back (green < 40 % ≤ orange < 75 % ≤ red). */
export const LEVELS: Record<CrowdLevel, { color: string; label: string; short: string; icon: 'smile' | 'meh' | 'frown' }> = {
  green: { color: '#22B463', label: 'Tranquille', short: 'Tranquille', icon: 'smile' },
  orange: { color: '#F5A623', label: 'Ça se remplit', short: 'Ça remplit', icon: 'meh' },
  red: { color: '#FB2C36', label: 'Blindé', short: 'Blindé', icon: 'frown' },
};
export const LEVEL_KEYS: CrowdLevel[] = ['green', 'orange', 'red'];
export const NO_DATA_COLOR = '#5a5a5f';

export const levelColor = (level: CrowdLevel | null | undefined) => (level ? LEVELS[level].color : NO_DATA_COLOR);
export const levelOf = (occ: number | null | undefined): CrowdLevel | null =>
  occ === null || occ === undefined ? null : occ < 40 ? 'green' : occ < 75 ? 'orange' : 'red';

export const KIND_LABELS: Record<PlaceKind, string> = {
  ru: 'Restaurant universitaire',
  cafet: 'Cafétéria',
  restaurant: 'Restaurant',
  fast_food: 'Fast-food',
  coffee_shop: 'Coffee shop',
  bakery: 'Boulangerie',
};

export const DIET_FILTERS: { id: Diet | 'tous'; label: string; emoji: string }[] = [
  { id: 'tous', label: 'Tous', emoji: '' },
  { id: 'vege', label: 'Végé', emoji: '🥬' },
  { id: 'vegan', label: 'Vegan', emoji: '🌱' },
  { id: 'halal', label: 'Halal', emoji: '🥙' },
  { id: 'sansporc', label: 'Sans porc', emoji: '🚫' },
  { id: 'casher', label: 'Casher', emoji: '✡️' },
  { id: 'sans_gluten', label: 'Sans gluten', emoji: '🌾' },
];

export const DIET_LABELS: Record<Diet, string> = {
  vege: 'Végétarien',
  vegan: 'Vegan',
  halal: 'Halal',
  sansporc: 'Sans porc',
  casher: 'Casher',
  sans_gluten: 'Sans gluten',
};

export const WEEKDAYS = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

/** Nom court pour les épingles de la carte (« RU Censier » → « Censier »). */
export const shortName = (name: string) => name.replace(/^RU\s+/i, '').replace(/^Caf[èe]t[’']\s*/i, '');

/** Nom du compte qui envoie l'affluence fictive en mode démo (back : CROWD_SIMULATION=true). */
export const SIMULATION_REPORTER = 'Simulation RUsh';
