import type { PlaceSummary } from './place.mapper';

/** À partir de quelle occupation on propose un "Plan B" */
export const PLAN_B_THRESHOLD = 75;

/**
 * Logique "assistant de décision" (cf. RUsh.md) :
 *  - meilleur choix = RU/cafèt' le moins chargé parmi ceux qui ont des signalements récents,
 *    en pénalisant la distance (1 min de marche ≈ 3 points d'occupation) ;
 *  - si le RU le plus proche est blindé (ou si aucun RU n'est dispo), on recommande les Plan B.
 * canteens et partners doivent être triés par distance croissante.
 */
export function buildSuggestions<T extends PlaceSummary>(canteens: T[], partners: T[]) {
  const nearest = canteens[0] ?? null;
  const withCrowd = canteens.filter((c) => c.crowd.occupancy !== null);
  const score = (c: PlaceSummary) => (c.crowd.occupancy ?? 100) + 3 * (c.walkMinutes ?? 0);
  const best = withCrowd.length ? [...withCrowd].sort((a, b) => score(a) - score(b))[0] : nearest;

  const nearestFull = !!nearest && (nearest.crowd.occupancy ?? 0) >= PLAN_B_THRESHOLD;
  const bestFull = !!best && (best.crowd.occupancy ?? 0) >= PLAN_B_THRESHOLD;
  const planBRecommended = !nearest || nearestFull || bestFull;

  let reason: 'no_canteen_nearby' | 'nearest_is_full' | 'all_full' | 'ok';
  if (!nearest) reason = 'no_canteen_nearby';
  else if (bestFull) reason = 'all_full';
  else if (nearestFull) reason = 'nearest_is_full';
  else reason = 'ok';

  return {
    best,
    nearest,
    canteens,
    planB: { recommended: planBRecommended, reason, partners },
  };
}
