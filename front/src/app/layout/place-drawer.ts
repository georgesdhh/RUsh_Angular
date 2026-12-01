import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorCode, errorMessage } from '../core/api/api-error';
import { RushApiService } from '../core/api/rush-api.service';
import type { CrowdLevel, CrowdReportResult, IssueCategory, MenuService, PlaceAlert, PlaceCrowd, PlaceDetail, Review } from '../core/api/rush-api.types';
import { LocationService } from '../core/geo/location.service';
import { TravelStore, routeLinks } from '../core/geo/travel.store';
import { RealtimeService } from '../core/state/realtime.service';
import { SessionStore } from '../core/state/session.store';
import { ago, ClockService, parisHourMinute } from '../core/ui/clock.service';
import { KIND_LABELS, LEVELS, LEVEL_KEYS, levelColor, levelOf, SIMULATION_REPORTER, WEEKDAYS } from '../core/ui/crowd';
import { ToastService } from '../core/ui/toast.service';
import { approxDuration } from '../core/ui/duration';
import { currentService, groupWeek, isAllDay, rangesLabel, serviceRanges, type Service } from '../core/ui/hours';
import { menuItem, sectionIcon } from '../core/ui/menu';
import { ServiceModeStore } from '../core/state/service-mode.store';
import { FavoritesStore } from '../core/state/favorites.store';
import { CrowdPill } from '../shared/crowd-pill';
import { Icon } from '../shared/icon';
import { VerifyGate } from '../shared/verify-gate';
import { OfferCard } from '../shared/offer-card';

interface Bar {
  slot: string;
  key: string;
  occupancy: number | null;
  now: boolean;
  past: boolean;
}

const toMin = (slot: string) => Number(slot.slice(0, 2)) * 60 + Number(slot.slice(3, 5));
const toSlot = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const slotLabel = (slot: string) => (slot.endsWith(':00') ? `${Number(slot.slice(0, 2))}h` : `${Number(slot.slice(0, 2))}h30`);

/** Message après un signalement : points gagnés (en attente) ou raison anti-triche de l'absence de points. */
function reportToast(res: CrowdReportResult): string {
  if (res.pointsAwarded) {
    return res.pointsPending
      ? `Merci ! +${res.pointsAwarded} pts ⚡ (dépensables dans 24 h)`
      : `Merci ! +${res.pointsAwarded} pts ⚡`;
  }
  switch (res.noPointsReason) {
    case 'already_rewarded_service':
      return 'Merci ! Tu as déjà gagné des points ici pour ce service.';
    case 'daily_report_limit':
      return 'Merci ! Limite de signalements payés atteinte pour aujourd’hui.';
    case 'daily_cap':
      return 'Merci ! Plafond de points du jour atteint.';
    case 'impossible_travel':
      return 'Merci ! Pas de points : ton signalement précédent était trop loin d’ici.';
    default:
      return 'Merci pour le signalement !';
  }
}

const ISSUE_CHOICES: { key: IssueCategory; label: string; placeholder: string }[] = [
  { key: 'menu', label: '🍽️ Menu', placeholder: 'Ex. : le plat affiché n’est pas servi, il manque le menu végé…' },
  { key: 'hours', label: '🕒 Horaires', placeholder: 'Ex. : ferme à 14h et pas 14h30, ouvert le samedi…' },
  { key: 'closure', label: '🚫 Fermé exceptionnellement', placeholder: 'Ex. : travaux, fermé jusqu’à lundi… (facultatif)' },
  { key: 'strike', label: '✊ Grève', placeholder: 'Ex. : service réduit, uniquement le libre-service… (facultatif)' },
  { key: 'other', label: '💬 Autre', placeholder: 'Décris le problème en quelques mots' },
];

/** Fiche établissement (tiroir de la maquette) : affluence, prévision, menu, signalement, avis, bons plans. */
@Component({
  selector: 'rh-place-drawer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, CrowdPill, Icon, OfferCard, VerifyGate],
  host: { '(document:keydown.escape)': 'closed.emit()' },
  templateUrl: './place-drawer.html',
})
export class PlaceDrawer {
  readonly placeId = input.required<string>();
  readonly closed = output<void>();

  private readonly api = inject(RushApiService);
  private readonly location = inject(LocationService);
  private readonly travelStore = inject(TravelStore);
  /** Temps de trajet réel depuis la position / le campus choisi. */
  protected readonly travel = computed(() => this.travelStore.times()[this.placeId()] ?? null);
  protected readonly fromLabel = computed(() => (this.location.origin()?.source === 'gps' ? 'depuis ta position' : `depuis ${this.location.origin()?.label ?? 'le campus'}`));
  protected readonly links = computed(() => {
    const p = this.place();
    return p ? routeLinks(this.location.origin(), p.location) : null;
  });
  private readonly realtime = inject(RealtimeService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly clock = inject(ClockService);
  protected readonly session = inject(SessionStore);
  protected readonly favorites = inject(FavoritesStore);

  protected readonly place = signal<PlaceDetail | null>(null);
  protected readonly crowd = signal<PlaceCrowd | null>(null);
  protected readonly reviews = signal<Review[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly reporting = signal<CrowdLevel | null>(null);
  protected readonly myRating = signal(0);
  protected readonly myComment = signal('');
  protected readonly sendingReview = signal(false);

  protected readonly simName = SIMULATION_REPORTER;
  protected readonly levels = LEVELS;
  protected readonly levelKeys = LEVEL_KEYS;
  protected readonly weekdays = WEEKDAYS;
  protected readonly kindLabel = computed(() => (this.place() ? KIND_LABELS[this.place()!.kind] : ''));
  protected readonly current = computed(() => this.crowd()?.current ?? this.place()?.crowd ?? null);
  protected readonly fresh = computed(() => ago(this.current()?.updatedAt, this.clock.now()));
  protected readonly todayWeekday = computed(() => ((new Date(this.clock.now()).getDay() + 6) % 7) + 1);
  protected readonly hasReviewed = computed(() => this.reviews().some((r) => r.isMine));
  protected readonly stars = [1, 2, 3, 4, 5];

  /** Plages d'ouverture du jour (null = horaires inconnus, [] = fermé aujourd'hui). */
  protected readonly todayHours = computed(() => this.crowd()?.hours ?? null);
  protected readonly dur = approxDuration;

  /** Affluence : uniquement pour les restos U et cafèts (pas les Plans B). */
  protected readonly hasCrowd = computed(() => {
    const k = this.place()?.kind;
    return k === 'ru' || k === 'cafet';
  });

  /** Service affiché (midi / soir) : celui choisi dans « Où manger », sinon celui en cours. */
  private readonly serviceMode = inject(ServiceModeStore).mode;
  protected readonly service = signal<Service>('midi');
  /** Plages d'aujourd'hui de chaque service (null = horaires inconnus). */
  protected readonly servicesToday = computed(() => {
    const h = this.todayHours();
    return h === null ? null : { midi: serviceRanges(h, 'midi'), soir: serviceRanges(h, 'soir') };
  });
  /** Ouvert en continu aujourd'hui (cafèt' 8h–18h…) : on raisonne sur la journée, pas sur un service. */
  protected readonly allDay = computed(() => isAllDay(this.todayHours()));
  protected readonly serviceHours = computed(() => (this.allDay() ? this.todayHours() : (this.servicesToday()?.[this.service()] ?? null)));
  protected readonly serviceHoursLabel = computed(() => rangesLabel(this.serviceHours() ?? []));
  protected readonly todayLabel = computed(() => rangesLabel(this.todayHours() ?? []));
  /** Bascule midi / soir proposée seulement si le lieu sert les deux, sur des plages différentes. */
  protected readonly bothServices = computed(() => {
    const s = this.servicesToday();
    if (this.allDay()) return false;
    return !s || (s.midi.length > 0 && s.soir.length > 0 && rangesLabel(s.midi) !== rangesLabel(s.soir));
  });

  /** Menu détaillé : service choisi à la main, sinon celui affiché pour l'affluence, sinon le premier publié. */
  protected readonly serviceLabels: Record<MenuService, string> = { matin: '☕ Matin', midi: '☀️ Midi', soir: '🌙 Soir' };
  protected readonly menuPick = signal<MenuService | null>(null);
  /** Jour de menu choisi (null = le premier publié : aujourd'hui en général). */
  protected readonly menuDay = signal<string | null>(null);
  /** Menus publiés de la semaine (aujourd'hui → J+6), avec un libellé court par onglet. */
  protected readonly menuDays = computed(() => {
    const p = this.place();
    const list = p?.menus?.length ? p.menus : p?.todayMenu ? [p.todayMenu] : [];
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(this.clock.now()));
    const tomorrow = new Date(`${today}T12:00:00Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tom = tomorrow.toISOString().slice(0, 10);
    return list.map((m) => {
      const d = new Date(`${m.date}T12:00:00Z`);
      const label =
        m.date === today
          ? 'Aujourd’hui'
          : m.date === tom
            ? 'Demain'
            : new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(d).replace('.', '');
      return { date: m.date, label, isToday: m.date === today, menu: m };
    });
  });
  protected readonly shownDay = computed(() => {
    const days = this.menuDays();
    return days.find((d) => d.date === this.menuDay()) ?? days[0] ?? null;
  });
  protected readonly shownMenu = computed(() => this.shownDay()?.menu ?? null);
  protected pickDay(date: string): void {
    this.menuDay.set(date);
    this.menuPick.set(null);
    this.expanded.set(new Set());
  }
  protected readonly menuService = computed<MenuService | null>(() => {
    const services = this.shownMenu()?.services ?? [];
    const pick = this.menuPick();
    if (pick && services.some((s) => s.service === pick)) return pick;
    return services.find((s) => s.service === this.service())?.service ?? services[0]?.service ?? null;
  });
  protected readonly menuSections = computed(() => {
    const m = this.shownMenu();
    if (!m) return [];
    const sections = m.services?.length
      ? (m.services.find((s) => s.service === this.menuService())?.sections ?? [])
      : [
          { title: 'Entrées', items: m.starter ? [m.starter] : [] },
          { title: 'Plats', items: m.main ? [m.main] : [] },
          { title: 'Desserts', items: m.dessert ? [m.dessert] : [] },
        ].filter((s) => s.items.length);
    return sections.map((s) => {
      const items = s.items.map(menuItem);
      // Coût en points identique pour toute la section → affiché une fois, à côté du titre.
      const pts = items.length > 1 && items.every((i) => i.points && i.points === items[0].points) ? items[0].points : null;
      return {
        title: s.title,
        icon: sectionIcon(s.title),
        main: s.title === 'Plats',
        points: pts,
        items: pts ? items.map((i) => ({ ...i, points: null })) : items,
      };
    });
  });
  protected readonly menuHasPoints = computed(() => this.menuSections().some((s) => s.points || s.items.some((i) => i.points)));
  protected readonly MENU_PREVIEW = 5;
  protected readonly expanded = signal<Set<string>>(new Set());
  protected toggleSection(title: string): void {
    this.expanded.update((s) => {
      const next = new Set(s);
      if (!next.delete(title)) next.add(title);
      return next;
    });
  }

  /** Horaires de la semaine, une ligne par jour (« 11:30–14:00 · 18:30–20:00 »). */
  protected readonly weekHours = computed(() => {
    const byDay = new Map<number, { opensAt: string; closesAt: string }[]>();
    for (const h of this.place()?.openingHours ?? []) byDay.set(h.weekday, [...(byDay.get(h.weekday) ?? []), h]);
    const labels = new Map([...byDay].map(([d, r]) => [d, rangesLabel([...r].sort((a, b) => a.opensAt.localeCompare(b.opensAt)))]));
    return groupWeek(labels, this.todayWeekday());
  });

  /** Créneaux de 30 min UNIQUEMENT pendant les heures d'ouverture (11h-14h30 si horaires inconnus). */
  protected readonly bars = computed<Bar[]>(() => {
    const curve = this.crowd()?.curve ?? [];
    const hours = this.serviceHours();
    const nowMin = toMin(parisHourMinute(this.clock.now()));
    // Horaires inconnus : créneaux typiques du service (11h–15h le midi, 18h–21h le soir).
    const fallback: [number, number] = this.service() === 'midi' ? [11 * 60, 15 * 60] : [18 * 60, 21 * 60];
    const ranges: [number, number][] =
      hours === null ? [fallback] : hours.map((h) => [toMin(h.opensAt), h.closesAt === '00:00' ? 24 * 60 : toMin(h.closesAt)]);
    const by = new Map(curve.map((c) => [c.slot, c.occupancy]));
    const isOpenNow = this.place()?.isOpen === true;
    const slots: number[] = [];
    for (const [o, c] of ranges) for (let m = o - (o % 30); m < c; m += 30) if (!slots.includes(m)) slots.push(m);
    slots.sort((a, b) => a - b);
    // Journée entière (cafèt' 8h–18h) : une barre par heure (moyenne des deux demi-heures), sinon par 30 min.
    const step = slots.length > 12 ? 60 : 30;
    const cur = nowMin - (nowMin % step);
    const buckets = [...new Set(slots.map((m) => m - (m % step)))];
    return buckets.map((m) => {
      const slot = toSlot(m);
      const isNow = m === cur && isOpenNow;
      const vals = slots.filter((x) => x >= m && x < m + step).map((x) => by.get(toSlot(x))).filter((v): v is number => v !== undefined && v !== null);
      const occ = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
      return { slot: isNow ? 'Now' : slotLabel(slot), key: slot, occupancy: isNow ? (this.current()?.occupancy ?? occ) : occ, now: isNow, past: m + step <= nowMin };
    });
  });
  /** Meilleur créneau à venir dans le service affiché. */
  protected readonly bestSlot = computed(() => {
    const candidates = this.bars().filter((b) => !b.past && b.occupancy !== null);
    if (!candidates.length) return null;
    const b = candidates.reduce((x, y) => ((y.occupancy ?? 101) < (x.occupancy ?? 101) ? y : x));
    return { label: slotLabel(b.key), wait: Math.max(2, Math.round((b.occupancy ?? 0) / 4.5)) };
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
    this.menuPick.set(null);
    this.menuDay.set(null);
    this.expanded.set(new Set());
    this.alert.set(null);
    this.cancelIssue();
    this.issueSent.set(false);
    void this.loadAlert(id);
    try {
      const [place, crowd, reviews] = await Promise.all([
        firstValueFrom(this.api.place(id)),
        firstValueFrom(this.api.crowd(id)).catch(() => null),
        firstValueFrom(this.api.reviews(id, { limit: 5 })).catch(() => null),
      ]);
      this.place.set(place);
      this.crowd.set(crowd);
      const m = this.serviceMode();
      let s: Service = m === 'now' ? currentService(parisHourMinute(this.clock.now())) : m;
      // Lieu sans service du soir (ou du midi) aujourd'hui : on montre l'autre.
      const today = crowd?.hours;
      if (today && !serviceRanges(today, s).length && serviceRanges(today, s === 'midi' ? 'soir' : 'midi').length) {
        s = s === 'midi' ? 'soir' : 'midi';
      }
      this.service.set(s);
      void this.travelStore.load(this.location.origin(), [id]);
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
      // Anti-triche : le back vérifie qu'on est à moins de 200 m du lieu (position fraîche demandée).
      const pos = (await this.location.currentPosition(8000)) ?? this.location.gps();
      const res = await firstValueFrom(this.api.reportCrowd(id, { level, lat: pos?.lat, lng: pos?.lng }));
      if (res.pointsPending) this.session.addPendingPoints(res.pointsAwarded);
      else this.session.addPoints(res.pointsAwarded);
      this.toast.show(reportToast(res));
      this.realtime.bump(id);
      void this.session.refresh();
      this.crowd.set(await firstValueFrom(this.api.crowd(id)).catch(() => this.crowd()));
    } catch (e) {
      const code = errorCode(e);
      if (code === 'LOCATION_REQUIRED') this.toast.error('Active ta localisation : il faut être sur place pour signaler la file.');
      else if (code === 'TOO_FAR') this.toast.error('Tu dois être sur place (à moins de 200 m) pour signaler l’affluence.');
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

  // --- Signaler une erreur -------------------------------------------------
  protected readonly alert = signal<PlaceAlert | null>(null);
  protected readonly issueOpen = signal(false);
  protected readonly issueCategory = signal<IssueCategory | null>(null);
  protected readonly issueMessage = signal('');
  protected readonly sendingIssue = signal(false);
  protected readonly issueSent = signal(false);
  /** Choix proposés : menu et grève seulement pour les restos U / cafèts (CROUS). */
  protected readonly issueChoices = computed(() => {
    const crous = this.hasCrowd();
    return ISSUE_CHOICES.filter((c) => crous || (c.key !== 'menu' && c.key !== 'strike'));
  });
  protected readonly issuePlaceholder = computed(() => ISSUE_CHOICES.find((c) => c.key === this.issueCategory())?.placeholder ?? '');
  protected readonly alertLabel = computed(() => {
    const a = this.alert();
    if (!a) return '';
    const what = a.category === 'strike' ? 'Grève' : 'Fermeture exceptionnelle';
    if (a.confirmed) return `${what} aujourd’hui (confirmée par RUsh)`;
    return `${what} signalée aujourd’hui par ${a.count} étudiant${a.count > 1 ? 's' : ''}, à vérifier`;
  });

  protected openIssue(): void {
    if (!this.session.isLoggedIn()) {
      this.toast.show('Connecte-toi pour signaler une erreur');
      this.closed.emit();
      void this.router.navigate(['/connexion']);
      return;
    }
    this.issueSent.set(false);
    this.issueOpen.set(true);
  }

  protected cancelIssue(): void {
    this.issueOpen.set(false);
    this.issueCategory.set(null);
    this.issueMessage.set('');
  }

  async sendIssue(): Promise<void> {
    const category = this.issueCategory();
    const message = this.issueMessage().trim();
    if (!category || this.sendingIssue()) return;
    if (category === 'other' && !message) {
      this.toast.error('Décris le problème en quelques mots.');
      return;
    }
    this.sendingIssue.set(true);
    try {
      await firstValueFrom(this.api.reportIssue(this.placeId(), { category, message: message || undefined }));
      this.cancelIssue();
      this.issueSent.set(true);
      this.toast.show('Merci ! On vérifie et on corrige au plus vite.');
      if (category === 'closure' || category === 'strike') await this.loadAlert(this.placeId());
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.sendingIssue.set(false);
    }
  }

  private async loadAlert(id: string): Promise<void> {
    const res = await firstValueFrom(this.api.placeAlert(id)).catch(() => null);
    if (this.placeId() === id) this.alert.set(res?.alert ?? null);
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
