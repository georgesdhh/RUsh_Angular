// Types du contrat d'API RUsh (voir docs/API_CONTRACT.md). À garder synchronisés avec le back,
// ou à régénérer depuis /api/docs-json (ex : npx openapi-typescript).

export type PlaceKind = 'ru' | 'cafet' | 'restaurant' | 'fast_food' | 'coffee_shop' | 'bakery';
export type Diet = 'vege' | 'vegan' | 'sansporc' | 'halal' | 'casher' | 'sans_gluten';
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
  /** Solde dépensable en boutique */
  points: number;
  /** Points gagnés depuis l'inscription (niveau, classement) */
  pointsEarned: number;
  /** Points gagnés pas encore dépensables (anti-triche : 24 h après un signalement) */
  pointsPending?: number;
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
  /** Plages d'ouverture d'aujourd'hui ([] = fermé aujourd'hui). */
  hoursToday?: OpeningRange[];
  /** Ouvert ce soir (plage après 17h ou jusqu'après 19h). */
  openEvening?: boolean;
}

export type MenuService = 'matin' | 'midi' | 'soir';
export interface MenuServiceDetail {
  service: MenuService;
  sections: { title: string; items: string[] }[];
}

export interface TodayMenu {
  date: string;
  starter: string | null;
  main: string | null;
  dessert: string | null;
  /** crous = importé automatiquement du CROUS ; manual = saisi par un admin / partenaire */
  source?: 'crous' | 'manual' | 'seed';
  /** Menu complet par service (fiche uniquement ; absent pour un menu saisi à la main) */
  services?: MenuServiceDetail[] | null;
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
  /** Heure prévue de la validation automatique (justificatif en attente). */
  autoVerifyAt?: string | null;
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
  /** Menus publiés d'aujourd'hui à J+6 (jours sans menu absents). */
  menus?: TodayMenu[];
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

export interface OpeningRange {
  opensAt: string;
  closesAt: string;
}

export interface TravelTime {
  walkMinutes: number;
  walkMeters: number;
  bikeMinutes: number | null;
  /** valhalla = itinéraire réel dans les rues ; estimate = vol d'oiseau */
  source: 'valhalla' | 'estimate';
}

export interface PlaceCrowd {
  placeId: string;
  /** Plages d'ouverture du jour affiché ([] = fermé, null = horaires inconnus). */
  hours?: OpeningRange[] | null;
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

/** Pourquoi un signalement accepté ne rapporte pas de points (anti-triche). */
export type NoPointsReason = 'impossible_travel' | 'already_rewarded_service' | 'daily_report_limit' | 'daily_cap';

export interface CrowdReportResult {
  reportId: string;
  pointsAwarded: number;
  /** true : points en attente jusqu'à pointsAvailableAt */
  pointsPending: boolean;
  pointsAvailableAt: string | null;
  noPointsReason: NoPointsReason | null;
  crowd: CrowdSnapshot;
}

export interface PointsSummary {
  balance: number;
  earned: number;
  level: Level;
  pending: {
    total: number;
    items: { id: string; delta: number; reason: string; label: string; createdAt: string; availableAt: string }[];
  };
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

export interface AdminVerification {
  id: string;
  method: 'email_domain' | 'document';
  status: 'pending' | 'approved' | 'rejected';
  note: string | null;
  createdAt: string;
  reviewedAt: string | null;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  /** URL signée valable 10 min (bucket privé). */
  documentUrl: string | null;
}

export interface AppNotification {
  id: string;
  kind: 'student_verified' | 'student_rejected' | 'premium_activated' | 'reward_purchased' | 'info';
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface PointsRules {
  dailyCap: number;
  /** Délai (heures) avant que les points d'un signalement soient dépensables */
  pendingHours: number;
  /** Signalements payés par jour */
  reportsPerDay: number;
  actions: { key: string; label: string; points: number; conditions: string[] }[];
  levels: { key: string; name: string; min: number }[];
}

export type PlanId = 'monthly' | 'yearly';
export interface Plan {
  id: PlanId;
  label: string;
  priceCents: number;
  period: string;
  description: string;
}
export interface Quote {
  plan: PlanId;
  originalCents: number;
  amountCents: number;
  promo: { code: string; percentOff: number; description: string | null } | null;
}
export interface CheckoutResult {
  paymentId: string;
  plan: PlanId;
  amountCents: number;
  percentOff: number;
  premiumUntil: string;
  cardLast4: string;
}

export interface Reward {
  id: string;
  kind: 'premium_discount' | 'partner_code';
  title: string;
  description: string | null;
  emoji: string | null;
  pointsCost: number;
  percentOff: number | null;
  partnerName: string | null;
  stock: number | null;
}
export interface RewardPurchase {
  id: string;
  code: string;
  pointsSpent: number;
  used: boolean;
  usedAt: string | null;
  createdAt: string;
  reward: Reward | null;
}

/** « Signaler une erreur » sur un lieu. */
export type IssueCategory = 'menu' | 'hours' | 'closure' | 'strike' | 'other';
export type IssueStatus = 'open' | 'confirmed' | 'resolved' | 'rejected';
export interface PlaceIssue {
  id: string;
  placeId: string;
  placeName: string | null;
  placeKind: PlaceKind | null;
  category: IssueCategory;
  message: string | null;
  status: IssueStatus;
  adminNote: string | null;
  author: string | null;
  createdAt: string;
  handledAt: string | null;
}
/** Fermeture / grève signalée aujourd'hui sur un lieu. */
export interface PlaceAlert {
  category: 'closure' | 'strike';
  count: number;
  confirmed: boolean;
  lastAt: string;
}
