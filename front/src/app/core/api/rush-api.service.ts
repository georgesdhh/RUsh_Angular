import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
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
  Profile,
  Redemption,
  Review,
  SearchPlacesQuery,
  StudentVerificationStatus,
  Suggestions,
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

  // --- Affluence
  crowd(placeId: string, weekday?: number): Observable<PlaceCrowd> {
    return this.http.get<PlaceCrowd>(`${this.base}/places/${placeId}/crowd`, { params: toParams({ weekday }) });
  }
  reportCrowd(placeId: string, body: { level: CrowdLevel; waitMinutes?: number; lat?: number; lng?: number }) {
    return this.http.post<{ reportId: string; pointsAwarded: number; crowd: CrowdSnapshot }>(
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
