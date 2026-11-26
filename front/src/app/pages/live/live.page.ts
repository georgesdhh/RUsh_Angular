import { ChangeDetectionStrategy, Component, DestroyRef, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { RushApiService } from '../../core/api/rush-api.service';
import type { Campus, PlaceSummary, Suggestions } from '../../core/api/rush-api.types';
import { LocationService, Origin } from '../../core/geo/location.service';
import { DrawerService } from '../../core/state/drawer.service';
import { RealtimeService } from '../../core/state/realtime.service';
import { CrowdPill } from '../../shared/crowd-pill';
import { Icon } from '../../shared/icon';
import { MiniMap } from '../../shared/mini-map';
import { PlaceRow } from '../../shared/place-row';

type Tab = 'ru' | 'cafet';
type Sort = 'occ' | 'walk';

/** Écran « En direct » de la maquette web : meilleur choix, liste des RU / cafèts, carte. */
@Component({
  selector: 'rh-live-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, CrowdPill, Icon, MiniMap, PlaceRow],
  templateUrl: './live.page.html',
})
export class LivePage {
  private readonly api = inject(RushApiService);
  private readonly location = inject(LocationService);
  private readonly realtime = inject(RealtimeService);
  protected readonly drawer = inject(DrawerService);

  protected readonly tab = signal<Tab>('ru');
  protected readonly sort = signal<Sort>('occ');
  protected readonly hover = signal<string | null>(null);
  protected readonly origin = signal<Origin | null>(null);
  protected readonly all = signal<PlaceSummary[]>([]);
  protected readonly suggestions = signal<Suggestions | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly campuses = signal<Campus[]>([]);
  protected readonly picking = signal(false);

  protected readonly list = computed(() => this.all().filter((p) => p.kind === this.tab()));

  protected readonly sorted = computed(() => {
    const big = Number.MAX_SAFE_INTEGER;
    const list = [...this.list()];
    return this.sort() === 'walk'
      ? list.sort((a, b) => (a.walkMinutes ?? big) - (b.walkMinutes ?? big))
      : list.sort((a, b) => (a.crowd.occupancy ?? big) - (b.crowd.occupancy ?? big));
  });

  /** Même règle que la maquette : attente + marche la plus courte, parmi les lieux signalés. */
  protected readonly best = computed(() => {
    const known = this.list().filter((p) => p.crowd.occupancy !== null && p.isOpen !== false);
    const pool = known.length ? known : this.list();
    const cost = (p: PlaceSummary) => (p.crowd.waitMinutes ?? 15) + (p.walkMinutes ?? 0);
    return [...pool].sort((a, b) => cost(a) - cost(b))[0] ?? null;
  });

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

  async togglePicker(): Promise<void> {
    this.picking.update((v) => !v);
    if (!this.campuses().length) this.campuses.set(await this.location.campuses().catch(() => []));
  }

  pickCampus(id: string): void {
    const c = this.campuses().find((x) => x.id === id);
    if (!c) return;
    this.picking.set(false);
    void this.load(true, this.location.useCampus(c));
  }

  async useGps(): Promise<void> {
    this.picking.set(false);
    void this.load(true, await this.location.resolve(true));
  }
}
