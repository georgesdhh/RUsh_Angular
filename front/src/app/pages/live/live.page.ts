import { ChangeDetectionStrategy, Component, DestroyRef, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { RushApiService } from '../../core/api/rush-api.service';
import type { Campus, PlaceSummary, Suggestions } from '../../core/api/rush-api.types';
import { LocationService, Origin } from '../../core/geo/location.service';
import { TravelStore } from '../../core/geo/travel.store';
import { ServiceModeStore } from '../../core/state/service-mode.store';
import { approxDuration } from '../../core/ui/duration';
import { serviceRanges, type Service } from '../../core/ui/hours';
import { DrawerService } from '../../core/state/drawer.service';
import { RealtimeService } from '../../core/state/realtime.service';
import { CampusPicker } from '../../shared/campus-picker';
import { CrowdPill } from '../../shared/crowd-pill';
import { Icon } from '../../shared/icon';
import { MiniMap } from '../../shared/mini-map';
import { PlaceRow } from '../../shared/place-row';
import { VerifyGate } from '../../shared/verify-gate';
import { SessionStore } from '../../core/state/session.store';
import { FavoritesStore } from '../../core/state/favorites.store';


type Tab = 'ru' | 'cafet';
type Sort = 'occ' | 'walk';

/** Écran « En direct » de la maquette web : meilleur choix, liste des RU / cafèts, carte. */
@Component({
  selector: 'rh-live-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CampusPicker, CrowdPill, Icon, MiniMap, PlaceRow, VerifyGate],
  templateUrl: './live.page.html',
})
export class LivePage {
  private readonly api = inject(RushApiService);
  private readonly location = inject(LocationService);
  private readonly realtime = inject(RealtimeService);
  protected readonly drawer = inject(DrawerService);
  protected readonly session = inject(SessionStore);
  protected readonly travel = inject(TravelStore);

  protected readonly tab = signal<Tab>('ru');
  protected readonly sort = signal<Sort>('occ');
  protected readonly hover = signal<string | null>(null);
  protected readonly origin = signal<Origin | null>(null);
  protected readonly all = signal<PlaceSummary[]>([]);
  protected readonly suggestions = signal<Suggestions | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly picking = signal(false);

  /** « Maintenant » (selon l'heure), « Midi » ou « Soir » (lieux qui servent ce service aujourd'hui, pour anticiper). */
  protected readonly mode = inject(ServiceModeStore).mode;
  protected readonly dur = approxDuration;
  /** « ~12 min », « Aucune » (file vide) ou « ? » (pas de signalement). */
  protected waitLabel(n: number | null): string {
    return n === null ? '?' : n <= 1 ? 'Aucune' : `~${n} min`;
  }
  /** Sert ce service aujourd'hui ? (horaires inconnus : on garde le lieu le midi, l'info « soir » vient du back). */
  private serves(p: PlaceSummary, s: Service): boolean {
    if (!p.hoursToday) return s === 'midi' ? true : !!p.openEvening;
    return serviceRanges(p.hoursToday, s).length > 0;
  }
  protected readonly favorites = inject(FavoritesStore);
  protected readonly list = computed(() => {
    const m = this.mode();
    return this.all().filter((p) => p.kind === this.tab() && (m === 'now' || this.serves(p, m)));
  });
  protected readonly midiCount = computed(() => this.all().filter((p) => p.kind === this.tab() && this.serves(p, 'midi')).length);
  protected readonly soirCount = computed(() => this.all().filter((p) => p.kind === this.tab() && this.serves(p, 'soir')).length);

  protected readonly sorted = computed(() => {
    const big = Number.MAX_SAFE_INTEGER;
    const list = [...this.list()];
    const t = this.travel.times();
    const walk = (p: PlaceSummary) => t[p.id]?.walkMinutes ?? p.walkMinutes ?? big;
    // En mode « maintenant », les lieux ouverts passent devant les lieux fermés.
    const openRank = (p: PlaceSummary) => (this.mode() === 'now' && p.isOpen === false ? 1 : 0);
    return this.sort() === 'walk'
      ? list.sort((a, b) => openRank(a) - openRank(b) || walk(a) - walk(b))
      : list.sort((a, b) => openRank(a) - openRank(b) || (a.crowd.occupancy ?? big) - (b.crowd.occupancy ?? big) || walk(a) - walk(b));
  });

  /** Même règle que la maquette : attente + marche la plus courte, parmi les lieux signalés. */
  /** Top 3 : attente + marche la plus courte (les lieux signalés d'abord, puis les autres). */
  protected readonly top = computed(() => {
    // « Midi » / « Soir » : on propose les lieux les plus proches qui servent ce service (l'affluence prévue est dans la fiche).
    const open = this.mode() !== 'now' ? this.list() : this.list().filter((p) => p.isOpen !== false);
    const t = this.travel.times();
    const cost = (p: PlaceSummary) => (p.crowd.waitMinutes ?? 15) + (t[p.id]?.walkMinutes ?? p.walkMinutes ?? 0);
    const known = open.filter((p) => p.crowd.occupancy !== null).sort((a, b) => cost(a) - cost(b));
    const rest = open.filter((p) => p.crowd.occupancy === null).sort((a, b) => cost(a) - cost(b));
    return [...known, ...rest].slice(0, 3);
  });
  protected readonly best = computed(() => this.top()[0] ?? null);
  protected readonly runnersUp = computed(() => this.top().slice(1));

  /** Carte « Ton RU le plus proche est blindé → Plan B » (si le back le recommande). */
  protected readonly alt = computed(() => {
    const s = this.suggestions();
    if (this.tab() !== 'ru' || !s?.planB.recommended || !s.nearest || s.nearest.crowd.level !== 'red') return null;
    return { nearest: s.nearest, partner: s.planB.partners[0] ?? null };
  });

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    void this.load();
    this.realtime.start();

    // Un signalement (ici ou ailleurs) → on recharge la liste sans clignoter.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    effect(() => {
      this.realtime.version();
      if (first) {
        first = false;
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => untracked(() => void this.load(false)), 800);
    });
    const refresh = setInterval(() => void this.load(false), 60_000);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(timer);
      clearInterval(refresh);
    });
  }

  async load(showSpinner = true, origin?: Origin): Promise<void> {
    if (showSpinner) this.loading.set(true);
    try {
      const o = origin ?? (await this.location.resolve());
      this.origin.set(o);
      const [places, suggestions] = await Promise.all([
        firstValueFrom(this.api.searchPlaces({ kind: ['ru', 'cafet'], lat: o.lat, lng: o.lng, sort: 'distance', limit: 50 })),
        firstValueFrom(this.api.suggestions({ lat: o.lat, lng: o.lng })).catch(() => null),
      ]);
      this.all.set(places.data);
      this.suggestions.set(suggestions);
      void this.travel.load(o, places.data.map((p) => p.id));
      this.error.set(null);
    } catch (e) {
      this.error.set(
        e instanceof Error && e.message === 'NO_CAMPUS'
          ? 'Aucun campus en base. Exécute supabase/seed.sql dans Supabase.'
          : errorMessage(e, 'Impossible de charger l’affluence.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  togglePicker(): void {
    this.picking.set(true);
  }

  pickCampus(c: Campus): void {
    this.picking.set(false);
    void this.load(true, this.location.useCampus(c));
  }

  async useGps(): Promise<void> {
    this.picking.set(false);
    void this.load(true, await this.location.resolve(true));
  }
}
