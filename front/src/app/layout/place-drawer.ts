import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorCode, errorMessage } from '../core/api/api-error';
import { RushApiService } from '../core/api/rush-api.service';
import type { CrowdLevel, PlaceCrowd, PlaceDetail, Review } from '../core/api/rush-api.types';
import { LocationService } from '../core/geo/location.service';
import { RealtimeService } from '../core/state/realtime.service';
import { SessionStore } from '../core/state/session.store';
import { ago, ClockService, parisHourMinute } from '../core/ui/clock.service';
import { KIND_LABELS, LEVELS, LEVEL_KEYS, levelColor, levelOf, WEEKDAYS } from '../core/ui/crowd';
import { ToastService } from '../core/ui/toast.service';
import { CrowdPill } from '../shared/crowd-pill';
import { Icon } from '../shared/icon';
import { OfferCard } from '../shared/offer-card';

interface Bar {
  slot: string;
  occupancy: number | null;
  now: boolean;
  past: boolean;
}

const toMin = (slot: string) => Number(slot.slice(0, 2)) * 60 + Number(slot.slice(3, 5));
const toSlot = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const slotLabel = (slot: string) => (slot.endsWith(':00') ? `${Number(slot.slice(0, 2))}h` : `${Number(slot.slice(0, 2))}h30`);

/** Fiche établissement (tiroir de la maquette) : affluence, prévision, menu, signalement, avis, bons plans. */
@Component({
  selector: 'rh-place-drawer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, CrowdPill, Icon, OfferCard],
  host: { '(document:keydown.escape)': 'closed.emit()' },
  templateUrl: './place-drawer.html',
})
export class PlaceDrawer {
  readonly placeId = input.required<string>();
  readonly closed = output<void>();

  private readonly api = inject(RushApiService);
  private readonly location = inject(LocationService);
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly clock = inject(ClockService);
  protected readonly session = inject(SessionStore);

  protected readonly place = signal<PlaceDetail | null>(null);
  protected readonly crowd = signal<PlaceCrowd | null>(null);
  protected readonly reviews = signal<Review[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly reporting = signal<CrowdLevel | null>(null);
  protected readonly myRating = signal(0);
  protected readonly myComment = signal('');
  protected readonly sendingReview = signal(false);

  protected readonly levels = LEVELS;
  protected readonly levelKeys = LEVEL_KEYS;
  protected readonly weekdays = WEEKDAYS;
  protected readonly kindLabel = computed(() => (this.place() ? KIND_LABELS[this.place()!.kind] : ''));
  protected readonly current = computed(() => this.crowd()?.current ?? this.place()?.crowd ?? null);
  protected readonly fresh = computed(() => ago(this.current()?.updatedAt, this.clock.now()));
  protected readonly todayWeekday = computed(() => ((new Date(this.clock.now()).getDay() + 6) % 7) + 1);
  protected readonly hasReviewed = computed(() => this.reviews().some((r) => r.isMine));
  protected readonly stars = [1, 2, 3, 4, 5];

  /** Créneaux de 30 min de 11h à 14h30 (étendus si des signalements existent en dehors). */
  protected readonly bars = computed<Bar[]>(() => {
    const curve = this.crowd()?.curve ?? [];
    const nowMin = toMin(parisHourMinute(this.clock.now()));
    const nowSlot = nowMin - (nowMin % 30);
    const mins = curve.map((c) => toMin(c.slot));
    const start = Math.min(11 * 60, ...mins);
    const end = Math.max(14 * 60 + 30, ...mins);
    const by = new Map(curve.map((c) => [c.slot, c.occupancy]));
    const bars: Bar[] = [];
    for (let m = start; m <= end; m += 30) {
      const slot = toSlot(m);
      const isNow = m === nowSlot;
      bars.push({ slot: isNow ? 'Now' : slotLabel(slot), occupancy: isNow ? (this.current()?.occupancy ?? by.get(slot) ?? null) : (by.get(slot) ?? null), now: isNow, past: m < nowSlot });
    }
    return bars;
  });
  protected readonly bestSlot = computed(() => {
    const b = this.crowd()?.bestSlot;
    return b ? { label: slotLabel(b.slot), wait: Math.max(2, Math.round(b.occupancy / 4.5)) } : null;
  });

  constructor() {
    effect(() => {
      const id = this.placeId();
      untracked(() => void this.load(id));
    });
  }

  protected barColor(occ: number | null): string {
    return levelColor(levelOf(occ));
  }

  async load(id: string): Promise<void> {
    this.error.set(null);
    this.place.set(null);
    try {
      const [place, crowd, reviews] = await Promise.all([
        firstValueFrom(this.api.place(id)),
        firstValueFrom(this.api.crowd(id)).catch(() => null),
        firstValueFrom(this.api.reviews(id, { limit: 5 })).catch(() => null),
      ]);
      this.place.set(place);
      this.crowd.set(crowd);
      this.reviews.set(reviews?.data ?? []);
    } catch (e) {
      this.error.set(errorMessage(e, 'Fiche introuvable.'));
    }
  }

  /** Vrai si l'étudiant doit d'abord se connecter / se faire vérifier (affiche le bon message). */
  private blocked(): boolean {
    if (!this.session.isLoggedIn()) {
      this.toast.show('Connecte-toi pour signaler et gagner des points');
      this.closed.emit();
      void this.router.navigate(['/connexion']);
      return true;
    }
    if (this.session.profile() && !this.session.isVerified()) {
      this.toast.error('Vérifie ton statut étudiant (onglet Profil) pour participer.');
      return true;
    }
    return false;
  }

  async report(level: CrowdLevel): Promise<void> {
    const id = this.placeId();
    if (this.reporting() || this.blocked()) return;
    this.reporting.set(level);
    try {
      // On n'envoie la position que si l'étudiant est vraiment près d'un campus (sinon le back décide :
      // LOCATION_REQUIRED en prod, accepté en démo avec CROWD_REQUIRE_LOCATION=false).
      const pos = this.location.origin()?.source === 'gps' ? (this.location.gps() ?? (await this.location.currentPosition(5000))) : null;
      const res = await firstValueFrom(this.api.reportCrowd(id, { level, lat: pos?.lat, lng: pos?.lng }));
      this.session.addPoints(res.pointsAwarded);
      this.toast.show(res.pointsAwarded ? `Merci ! +${res.pointsAwarded} pts ⚡` : 'Merci pour le signalement !');
      this.realtime.bump(id);
      void this.session.refresh();
      this.crowd.set(await firstValueFrom(this.api.crowd(id)).catch(() => this.crowd()));
    } catch (e) {
      const code = errorCode(e);
      if (code === 'LOCATION_REQUIRED') this.toast.error('Il faut être sur place, localisation activée, pour signaler la file.');
      else this.toast.error(errorMessage(e));
    } finally {
      this.reporting.set(null);
    }
  }

  async sendReview(): Promise<void> {
    if (this.blocked() || !this.myRating() || this.sendingReview()) return;
    this.sendingReview.set(true);
    try {
      const res = await firstValueFrom(
        this.api.createReview(this.placeId(), { rating: this.myRating(), comment: this.myComment().trim() || undefined }),
      );
      this.reviews.update((r) => [res.review, ...r]);
      this.session.addPoints(res.pointsAwarded);
      this.toast.show(res.pointsAwarded ? `Avis publié ! +${res.pointsAwarded} pts` : 'Avis publié !');
      this.myRating.set(0);
      this.myComment.set('');
      const place = await firstValueFrom(this.api.place(this.placeId())).catch(() => null);
      if (place) this.place.set(place);
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.sendingReview.set(false);
    }
  }

  async deleteReview(r: Review): Promise<void> {
    try {
      await firstValueFrom(this.api.deleteReview(r.id));
      this.reviews.update((list) => list.filter((x) => x.id !== r.id));
      this.toast.show('Avis supprimé');
    } catch (e) {
      this.toast.error(errorMessage(e));
    }
  }

  protected starsText(n: number): string {
    const r = Math.round(n);
    return '★'.repeat(r) + '☆'.repeat(5 - r);
  }

  protected reviewDate(iso: string): string {
    return ago(iso, this.clock.now());
  }
}
