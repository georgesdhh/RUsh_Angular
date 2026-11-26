// Types du contrat d'API RUsh (voir docs/API_CONTRACT.md). À garder synchronisés avec le back,
// ou à régénérer depuis /api/docs-json (ex : npx openapi-typescript).

export type PlaceKind = 'ru' | 'cafet' | 'restaurant' | 'fast_food' | 'coffee_shop' | 'bakery';
export type Diet = 'vege' | 'vegan' | 'sansporc' | 'halal' | 'sans_gluten';
export type CrowdLevel = 'green' | 'orange' | 'red';
export type Role = 'student' | 'partner' | 'admin';
export type StudentStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface ApiError {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Level {
  key: string;
  name: string;
  min: number;
  nextAt: number | null;
  progress: number;
}

export interface Profile {
  id: string;
  email?: string;
  username: string | null;
  displayName: string | null;
  campusId: string | null;
  role: Role;
  studentStatus: StudentStatus;
  isPremium: boolean;
  premiumUntil: string | null;
  diets: Diet[];
  points: number;
  level: Level;
  createdAt: string;
}

export interface Campus {
  id: string;
  name: string;
  city: string;
  location: LatLng;
  university: { id: string; name: string } | null;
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

export interface PlaceSummary {
  id: string;
  campusId: string | null;
  kind: PlaceKind;
  name: string;
  address: string;
  city: string;
  location: LatLng;
  priceLevel: number | null;
  diets: Diet[];
  isPartner: boolean;
  coverPhotoUrl: string | null;
  distanceM: number | null;
  walkMinutes: number | null;
  crowd: CrowdSnapshot;
  rating: { average: number | null; count: number };
  activeOffers: number;
  bestDiscount: string | null;
  isOpen: boolean | null;
  /** Ajouté par le back pour les listes (évite d'ouvrir chaque fiche). */
  todayMenu?: TodayMenu | null;
}

export interface TodayMenu {
  date: string;
  starter: string | null;
  main: string | null;
  dessert: string | null;
}

export interface MeStats {
  crowdReports: number;
  reviews: number;
  activeDays: number;
  campusRank: number;
  campusId: string | null;
}

export interface StudentVerificationStatus {
  studentStatus: StudentStatus;
  lastRequest: { id: string; method: string; status: string; note: string | null; createdAt: string; reviewedAt: string | null } | null;
}

export interface Offer {
  id: string;
  placeId: string;
  title: string;
  description: string | null;
  discountLabel: string;
  diets: Diet[];
  premiumOnly: boolean;
  startsAt: string;
  endsAt: string | null;
  codeValidityMinutes: number;
  locked?: boolean;
  place?: { id: string; name: string; kind: PlaceKind; address: string; location: LatLng; coverPhotoUrl: string | null } | null;
  distanceM?: number | null;
  walkMinutes?: number | null;
}

export interface PlaceDetail extends Omit<PlaceSummary, 'distanceM' | 'walkMinutes' | 'activeOffers' | 'bestDiscount' | 'rating'> {
  description: string | null;
  contact: { phone: string | null; website: string | null };
  openingHours: { weekday: number; opensAt: string; closesAt: string }[];
  photos: { id: string; url: string | null; caption: string | null; position: number }[];
  todayMenu: TodayMenu | null;
  rating: { average: number | null; count: number; distribution: Record<string, number> };
  offers: Offer[];
  updatedAt: string;
}

export interface SearchPlacesQuery {
  q?: string;
  kind?: PlaceKind[];
  campusId?: string;
  priceMax?: 1 | 2 | 3;
  diet?: Diet;
  hasOffer?: boolean;
  openNow?: boolean;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  sort?: 'relevance' | 'distance' | 'crowd' | 'rating';
  page?: number;
  limit?: number;
}

export interface Suggestions {
  origin: LatLng;
  best: PlaceSummary | null;
  nearest: PlaceSummary | null;
  canteens: PlaceSummary[];
  planB: { recommended: boolean; reason: 'ok' | 'nearest_is_full' | 'all_full' | 'no_canteen_nearby'; partners: PlaceSummary[] };
}

export interface PlaceCrowd {
  placeId: string;
  current: CrowdSnapshot;
  curve: { slot: string; occupancy: number; samples: number }[];
  bestSlot: { slot: string; occupancy: number; samples: number } | null;
}

export interface Review {
  id: string;
  placeId: string;
  rating: number;
  comment: string | null;
  author: { name: string; username: string | null };
  isMine: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Redemption {
  redemptionId: string;
  code: string;
  revealedAt: string;
  expiresAt: string;
  alreadyRedeemed: boolean;
  pointsAwarded: number;
}

export interface PointsSummary {
  balance: number;
  level: Level;
  history: Paginated<{ id: string; delta: number; reason: string; label: string; refId: string | null; createdAt: string }>;
}

export interface Leaderboard {
  period: 'week' | 'month' | 'all';
  campusId: string | null;
  entries: { rank: number; userId: string; name: string; points: number; isMe: boolean }[];
}

export interface MyRedemption {
  id: string;
  revealedAt: string;
  expiresAt: string;
  isValid: boolean;
  code: string | null;
  offer: { id: string; title: string; discountLabel: string } | null;
  place: { id: string; name: string } | null;
}
