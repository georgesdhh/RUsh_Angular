import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  IssueCategory,
  IssueStatus,
  PlaceAlert,
  PlaceIssue,
  AdminVerification,
  AppNotification,
  CheckoutResult,
  Plan,
  PlanId,
  PointsRules,
  Quote,
  Reward,
  RewardPurchase,
  Campus,
  CrowdLevel,
  CrowdSnapshot,
  Diet,
  Leaderboard,
  MeStats,
  MyRedemption,
  Offer,
  Paginated,
  PlaceCrowd,
  PlaceDetail,
  PlaceSummary,
  PointsSummary,
  CrowdReportResult,
  Profile,
  Redemption,
  Review,
  Role,
  SearchPlacesQuery,
  StudentStatus,
  StudentVerificationStatus,
  Suggestions,
  TravelTime,
} from './rush-api.types';

type QueryValue = string | number | boolean | string[] | undefined | null;

function toParams(query: Record<string, QueryValue> = {}): HttpParams {
  let params = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params = params.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  return params;
}

/** Accès typé à l'API NestJS RUsh. Les erreurs HTTP ont un corps `ApiError` (champ `error` = code stable). */
@Injectable({ providedIn: 'root' })
export class RushApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  // --- Compte
  me(): Observable<Profile> {
    return this.http.get<Profile>(`${this.base}/me`);
  }
  updateMe(patch: Partial<Pick<Profile, 'username' | 'displayName' | 'campusId' | 'diets'>>): Observable<Profile> {
    return this.http.patch<Profile>(`${this.base}/me`, patch);
  }
  campuses(q?: string): Observable<Campus[]> {
    return this.http.get<Campus[]>(`${this.base}/campuses`, { params: toParams({ q }) });
  }
  studentVerification() {
    return this.http.get<StudentVerificationStatus>(`${this.base}/me/student-verification`);
  }
  submitStudentProof(file: File) {
    const body = new FormData();
    body.append('document', file);
    return this.http.post(`${this.base}/me/student-verification`, body);
  }

  // --- Établissements
  searchPlaces(query: SearchPlacesQuery = {}): Observable<Paginated<PlaceSummary>> {
    return this.http.get<Paginated<PlaceSummary>>(`${this.base}/places`, {
      params: toParams(query as Record<string, QueryValue>),
    });
  }
  suggestions(query: { lat?: number; lng?: number; campusId?: string; diet?: Diet }): Observable<Suggestions> {
    return this.http.get<Suggestions>(`${this.base}/places/suggestions`, { params: toParams(query) });
  }
  place(id: string): Observable<PlaceDetail> {
    return this.http.get<PlaceDetail>(`${this.base}/places/${id}`);
  }

  // --- Temps de trajet (itinéraire réel à pied / vélo)
  travel(lat: number, lng: number, ids: string[]) {
    return this.http.get<Record<string, TravelTime>>(`${this.base}/travel`, { params: toParams({ lat, lng, ids }) });
  }

  // --- Affluence
  crowd(placeId: string, weekday?: number): Observable<PlaceCrowd> {
    return this.http.get<PlaceCrowd>(`${this.base}/places/${placeId}/crowd`, { params: toParams({ weekday }) });
  }
  reportCrowd(placeId: string, body: { level: CrowdLevel; waitMinutes?: number; lat?: number; lng?: number }) {
    return this.http.post<CrowdReportResult>(
      `${this.base}/places/${placeId}/crowd/reports`,
      body,
    );
  }

  // --- Avis
  reviews(placeId: string, query: { page?: number; limit?: number; sort?: 'recent' | 'rating_desc' | 'rating_asc' } = {}) {
    return this.http.get<Paginated<Review>>(`${this.base}/places/${placeId}/reviews`, { params: toParams(query) });
  }
  createReview(placeId: string, body: { rating: number; comment?: string }) {
    return this.http.post<{ review: Review; pointsAwarded: number }>(`${this.base}/places/${placeId}/reviews`, body);
  }
  updateReview(id: string, body: { rating?: number; comment?: string }) {
    return this.http.patch<Review>(`${this.base}/reviews/${id}`, body);
  }
  deleteReview(id: string) {
    return this.http.delete<void>(`${this.base}/reviews/${id}`);
  }

  // --- Offres
  offers(query: { placeId?: string; campusId?: string; diet?: Diet; premiumOnly?: boolean; lat?: number; lng?: number; page?: number; limit?: number } = {}) {
    return this.http.get<Paginated<Offer>>(`${this.base}/offers`, { params: toParams(query) });
  }
  myRedemptions(page = 1, limit = 50) {
    return this.http.get<Paginated<MyRedemption>>(`${this.base}/me/redemptions`, { params: toParams({ page, limit }) });
  }
  redeemOffer(id: string): Observable<Redemption> {
    return this.http.post<Redemption>(`${this.base}/offers/${id}/redeem`, {});
  }

  // --- Notifications
  /** Réglages publics (bandeau « mode démo » si l'affluence est simulée). */
  publicConfig() {
    return this.http.get<{ crowdSimulation: boolean }>(`${this.base}/config`);
  }

  favorites() {
    return this.http.get<{ placeIds: string[] }>(`${this.base}/me/favorites`);
  }

  addFavorite(placeId: string) {
    return this.http.put<{ placeIds: string[] }>(`${this.base}/me/favorites/${placeId}`, {});
  }

  removeFavorite(placeId: string) {
    return this.http.delete<{ placeIds: string[] }>(`${this.base}/me/favorites/${placeId}`);
  }

  notifications() {
    return this.http.get<{ unreadCount: number; items: AppNotification[] }>(`${this.base}/me/notifications`);
  }
  markNotificationsRead(ids?: string[]) {
    return this.http.post<{ ok: boolean }>(`${this.base}/me/notifications/read`, ids ? { ids } : {});
  }

  // --- Pass Premium (paiement fictif)
  plans() {
    return this.http.get<Plan[]>(`${this.base}/billing/plans`);
  }
  quote(plan: PlanId, promoCode?: string) {
    return this.http.post<Quote>(`${this.base}/billing/quote`, { plan, promoCode: promoCode || undefined });
  }
  checkout(body: { plan: PlanId; promoCode?: string; cardNumber: string; expiry: string; cvc: string; holder: string }) {
    return this.http.post<CheckoutResult>(`${this.base}/billing/checkout`, body);
  }

  // --- Boutique de points
  rewards() {
    return this.http.get<Reward[]>(`${this.base}/rewards`);
  }
  buyReward(id: string) {
    return this.http.post<{ purchaseId: string; code: string; balance: number; reward: Reward | null }>(`${this.base}/rewards/${id}/purchase`, {});
  }
  myRewards() {
    return this.http.get<RewardPurchase[]>(`${this.base}/me/rewards`);
  }
  pointsRules() {
    return this.http.get<PointsRules>(`${this.base}/points/rules`);
  }

  // --- Admin
  adminVerifications(query: { status?: 'pending' | 'approved' | 'rejected'; page?: number; limit?: number } = {}) {
    return this.http.get<Paginated<AdminVerification>>(`${this.base}/admin/student-verifications`, { params: toParams(query) });
  }
  adminReviewVerification(id: string, body: { status: 'approved' | 'rejected'; note?: string }) {
    return this.http.patch(`${this.base}/admin/student-verifications/${id}`, body);
  }
  adminUsers(query: { q?: string; role?: Role; studentStatus?: StudentStatus; page?: number; limit?: number } = {}) {
    return this.http.get<Paginated<Profile>>(`${this.base}/admin/users`, { params: toParams(query) });
  }
  adminUpdateUser(id: string, body: { role?: Role; studentStatus?: StudentStatus; premiumUntil?: string | null }) {
    return this.http.patch<Profile>(`${this.base}/admin/users/${id}`, body);
  }
  /** Force l'import des menus du CROUS (admin). */
  adminImportCrousMenus() {
    return this.http.post<{
      skipped?: 'recent';
      written: number;
      keptManual: number;
      feeds: Record<string, { menus: number; restos: number; error?: string }>;
    }>(`${this.base}/admin/menus/import-crous`, {});
  }
  /** Annule les points encore en attente d'un utilisateur (faux signalements). */
  // --- Signaler une erreur -------------------------------------------------
  reportIssue(placeId: string, body: { category: IssueCategory; message?: string }) {
    return this.http.post<PlaceIssue>(`${this.base}/places/${placeId}/issues`, body);
  }
  placeAlert(placeId: string) {
    return this.http.get<{ alert: PlaceAlert | null }>(`${this.base}/places/${placeId}/issues/alert`);
  }
  adminIssues(query: { status?: IssueStatus | 'all'; page?: number; limit?: number } = {}) {
    return this.http.get<Paginated<PlaceIssue>>(`${this.base}/admin/issues`, { params: toParams(query) });
  }
  adminUpdateIssue(id: string, body: { status: IssueStatus; adminNote?: string }) {
    return this.http.patch<PlaceIssue>(`${this.base}/admin/issues/${id}`, body);
  }

  adminCancelPendingPoints(id: string) {
    return this.http.post<{ cancelled: number; balance: number; pending: number }>(
      `${this.base}/admin/users/${id}/points/cancel-pending`,
      {},
    );
  }

  // --- Points
  myStats(): Observable<MeStats> {
    return this.http.get<MeStats>(`${this.base}/me/stats`);
  }
  myPoints(page = 1): Observable<PointsSummary> {
    return this.http.get<PointsSummary>(`${this.base}/me/points`, { params: toParams({ page }) });
  }
  leaderboard(query: { campusId?: string; period?: 'week' | 'month' | 'all'; limit?: number } = {}): Observable<Leaderboard> {
    return this.http.get<Leaderboard>(`${this.base}/leaderboard`, { params: toParams(query) });
  }
}
