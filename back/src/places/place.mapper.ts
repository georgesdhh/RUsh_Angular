import { CROWD_LABELS, crowdLevel, CrowdLevel, estimateWait, walkMinutes } from '../common/utils/transforms';

/** Ligne renvoyée par la fonction SQL search_places */
export interface SearchPlaceRow {
  id: string;
  campus_id: string | null;
  kind: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  price_level: number | null;
  diets: string[];
  is_partner: boolean;
  cover_photo_path: string | null;
  distance_m: number | null;
  occupancy: number | null;
  crowd_level: CrowdLevel | null;
  wait_minutes: number | null;
  crowd_updated_at: string | null;
  rating_avg: number | string | null;
  rating_count: number;
  active_offers: number;
  best_discount: string | null;
  is_open: boolean | null;
  total_count: number | string;
}

export interface CrowdSnapshot {
  occupancy: number | null;
  level: CrowdLevel | null;
  label: string | null;
  waitMinutes: number | null;
  updatedAt: string | null;
  reportCount?: number;
  lastReporter?: string | null;
}

export function crowdSnapshot(
  occupancy: number | null,
  waitMinutes: number | null,
  updatedAt: string | null,
  extra: { reportCount?: number; lastReporter?: string | null } = {},
): CrowdSnapshot {
  const level = crowdLevel(occupancy);
  return {
    occupancy,
    level,
    label: level ? CROWD_LABELS[level] : null,
    waitMinutes: waitMinutes ?? estimateWait(occupancy),
    updatedAt,
    ...extra,
  };
}

export function toPlaceSummary(row: SearchPlaceRow, photoUrl: (p: string | null) => string | null) {
  return {
    id: row.id,
    campusId: row.campus_id,
    kind: row.kind,
    name: row.name,
    address: row.address,
    city: row.city,
    location: { lat: row.lat, lng: row.lng },
    priceLevel: row.price_level,
    diets: row.diets,
    isPartner: row.is_partner,
    coverPhotoUrl: photoUrl(row.cover_photo_path),
    distanceM: row.distance_m,
    walkMinutes: walkMinutes(row.distance_m),
    // Lieu fermé : on n'affiche pas d'affluence (un vieux signalement ne veut rien dire).
    crowd:
      row.is_open === false
        ? crowdSnapshot(null, null, null)
        : crowdSnapshot(row.occupancy, row.wait_minutes, row.occupancy === null ? null : row.crowd_updated_at),
    rating: { average: row.rating_avg === null ? null : Number(row.rating_avg), count: row.rating_count },
    activeOffers: row.active_offers,
    bestDiscount: row.best_discount,
    isOpen: row.is_open,
  };
}

export type PlaceSummary = ReturnType<typeof toPlaceSummary>;
