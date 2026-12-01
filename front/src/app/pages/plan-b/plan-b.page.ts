import { ChangeDetectionStrategy, Component, PLATFORM_ID, WritableSignal, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { RushApiService } from '../../core/api/rush-api.service';
import type { Campus, Diet, PlaceKind, PlaceSummary } from '../../core/api/rush-api.types';
import { LocationService, Origin } from '../../core/geo/location.service';
import { TravelStore } from '../../core/geo/travel.store';
import { approxDuration } from '../../core/ui/duration';
import { DrawerService } from '../../core/state/drawer.service';
import { DIET_FILTERS, KIND_LABELS } from '../../core/ui/crowd';
import { CampusPicker } from '../../shared/campus-picker';
import { Icon } from '../../shared/icon';
import { MiniMap } from '../../shared/mini-map';

type KindFilter = 'tous' | 'fast_food' | 'restaurant' | 'bakery';
type Sort = 'walk' | 'deal';

const PLAN_B_KINDS: PlaceKind[] = ['fast_food', 'restaurant', 'bakery'];

/** Écran « Plans B » : grande carte des fast-foods / restaurants autour du site choisi + liste à droite. */
@Component({
  selector: 'rh-plan-b-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CampusPicker, Icon, MiniMap],
  template: `
    <div class="w-pb-hero">
      <div>
        <h1 class="w-h1">Plans <em>B</em></h1>
        <p class="w-sub">{{ subtitle() }}</p>
      </div>
      @if (origin(); as o) {
        <button class="w-origin w-origin-btn" type="button" (click)="picking.set(true)">
          <rh-icon name="pin" [size]="13" /> {{ o.label }} <span>changer</span>
        </button>
        @if (picking()) {
          <rh-campus-picker [currentId]="o.source === 'campus' ? o.campusId : null"
            (picked)="pickCampus($event)" (gps)="useGps()" (closed)="picking.set(false)" />
        }
      }
    </div>

    <div class="w-pb-filters">
      <div class="w-pb-frow">
        <div class="w-seg sm">
          <button type="button" [class.on]="kind() === 'tous'" (click)="setKind('tous')">Tous</button>
          <button type="button" [class.on]="kind() === 'fast_food'" (click)="setKind('fast_food')">Fast-food</button>
          <button type="button" [class.on]="kind() === 'restaurant'" (click)="setKind('restaurant')">Restaurants</button>
          <button type="button" [class.on]="kind() === 'bakery'" (click)="setKind('bakery')">Boulangeries</button>
        </div>
        <span class="w-pb-sep"></span>
        <button class="rh-chip sm" type="button" [class.on]="studentDeal()" (click)="studentDeal.set(!studentDeal())"
          title="Enseignes partenaires avec un menu ou une réduction étudiante">🎓 Menu / réduc’ étudiante</button>
        <button class="rh-chip sm" type="button" [class.on]="dealsOnly()" (click)="toggle(dealsOnly)"
          title="Un code promo est disponible en ce moment">🏷️ Code promo dispo</button>
        <button class="rh-chip sm" type="button" [class.on]="cheap()" (click)="toggle(cheap)">💸 Petit budget</button>
      </div>
      <div class="w-pb-frow">
        <span class="w-pb-flabel">Régime</span>
        @for (f of filters; track f.id) {
          <button class="rh-chip sm" type="button" [class.on]="diet() === f.id" (click)="setDiet(f.id)">
            @if (f.emoji) { <span>{{ f.emoji }}</span> }{{ f.label }}
          </button>
        }
      </div>
    </div>

    @if (error(); as err) {
      <div class="w-empty">
        <p class="w-error" style="margin-bottom: 14px">{{ err }}</p>
        <button class="w-btn ghost" type="button" (click)="load()">Réessayer</button>
      </div>
    } @else {
      <div class="w-pb">
        <div class="w-pb-map">
          <rh-mini-map [places]="list()" [origin]="origin()" [zone]="origin()?.label ?? ''" variant="offer" size="lg"
            [meLabel]="origin()?.source === 'gps' ? 'Ta position' : 'Campus'" [(hover)]="hover" (open)="drawer.open($event)" />
        </div>
        <aside class="w-pb-list">
          <div class="w-pb-head">
            <span class="eyebrow-w">{{ loading() ? 'Recherche…' : list().length + ' adresse' + (list().length > 1 ? 's' : '') + ' autour' }}</span>
            <div class="w-seg sm">
              <button type="button" [class.on]="sort() === 'walk'" (click)="sort.set('walk')">Distance</button>
              <button type="button" [class.on]="sort() === 'deal'" (click)="sort.set('deal')">Bons plans</button>
            </div>
          </div>
          <div class="w-pb-scroll">
            @if (loading()) {
              <div class="w-skel"></div><div class="w-skel"></div><div class="w-skel"></div>
            } @else {
              @for (p of sorted(); track p.id) {
                <button type="button" class="w-pb-item" [class.hov]="hover() === p.id" [class.closed]="p.isOpen === false" (click)="drawer.open(p.id)"
                  (mouseenter)="hover.set(p.id)" (mouseleave)="hover.set(null)">
                  <span class="rh-partner-logo">{{ p.name.charAt(0) }}</span>
                  <span class="w-pb-txt">
                    <b>{{ p.name }}</b>
                    <span class="w-pb-meta">
                      {{ kindLabel(p.kind) }}
                      @if (travel.times()[p.id]; as t) { · 🚶 {{ dur(t.walkMinutes) }} } @else if (p.walkMinutes !== null) { · {{ dur(p.walkMinutes) }} à pied }
                      @if (p.priceLevel) { · {{ '€'.repeat(p.priceLevel) }} }
                      @if (p.isOpen === false) { · <span class="w-closed-tag">Fermé</span> }
                    </span>
                  </span>
                  @if (p.bestDiscount) { <span class="rh-off">{{ p.bestDiscount }}</span> }
                </button>
              } @empty {
                <div class="w-empty">
                  Aucune adresse ne correspond à ces filtres autour de ce site.
                  @if (hasFilters()) {
                    <br /><button class="w-linkbtn" type="button" style="margin-top: 8px" (click)="resetFilters()">Effacer les filtres</button>
                  }
                </div>
              }
            }
          </div>
        </aside>
      </div>
    }
  `,
})
export class PlanBPage {
  private readonly api = inject(RushApiService);
  private readonly location = inject(LocationService);
  protected readonly drawer = inject(DrawerService);
  protected readonly travel = inject(TravelStore);
  protected readonly dur = approxDuration;

  protected readonly filters = DIET_FILTERS;
  protected readonly diet = signal<Diet | 'tous'>('tous');
  protected readonly kind = signal<KindFilter>('tous');
  protected readonly sort = signal<Sort>('walk');
  protected readonly hover = signal<string | null>(null);
  protected readonly origin = signal<Origin | null>(null);
  protected readonly places = signal<PlaceSummary[]>([]);
  protected readonly fullRus = signal<PlaceSummary[]>([]);
  protected readonly dealsOnly = signal(false);
  protected readonly cheap = signal(false);
  /** Partenaires RUsh (menu étudiant / réduction sur présentation de la carte). Filtré côté client. */
  protected readonly studentDeal = signal(false);
  protected readonly hasFilters = computed(
    () =>
      this.diet() !== 'tous' || this.kind() !== 'tous' || this.dealsOnly() || this.cheap() || this.studentDeal(),
  );
  protected readonly picking = signal(false);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly list = computed(() => {
    const k = this.kind();
    const student = this.studentDeal();
    return this.places().filter((p) => (k === 'tous' || p.kind === k) && (!student || p.isPartner || p.activeOffers > 0));
  });

  protected readonly sorted = computed(() => {
    const big = Number.MAX_SAFE_INTEGER;
    const walk = (a: PlaceSummary, b: PlaceSummary) => (a.walkMinutes ?? big) - (b.walkMinutes ?? big);
    // Les adresses fermées en ce moment restent visibles, mais en fin de liste.
    const closed = (p: PlaceSummary) => (p.isOpen === false ? 1 : 0);
    const list = [...this.list()];
    return this.sort() === 'deal'
      ? list.sort((a, b) => closed(a) - closed(b) || b.activeOffers - a.activeOffers || walk(a, b))
      : list.sort((a, b) => closed(a) - closed(b) || walk(a, b));
  });

  protected readonly subtitle = computed(() => {
    const full = this.fullRus();
    if (!full.length) return 'Les fast-foods, restos et boulangeries à côté, avec les réductions étudiantes. Clique sur une adresse pour voir son bon plan.';
    const names = full.map((p) => p.name).join(', ');
    return `${names} ${full.length > 1 ? 'sont blindés' : 'est blindé'}. Voici les adresses à quelques minutes.`;
  });

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) void this.load();
  }

  protected kindLabel(k: PlaceKind): string {
    return KIND_LABELS[k];
  }

  setKind(k: KindFilter): void {
    this.kind.set(k);
    void this.load(this.origin() ?? undefined);
  }

  setDiet(f: Diet | 'tous'): void {
    this.diet.set(f);
    void this.load(this.origin() ?? undefined);
  }

  async load(origin?: Origin): Promise<void> {
    this.loading.set(true);
    try {
      const o = origin ?? (await this.location.resolve());
      this.origin.set(o);
      const diet = this.diet() === 'tous' ? undefined : (this.diet() as Diet);
      const [places, rus] = await Promise.all([
        firstValueFrom(
          this.api.searchPlaces({
            kind: this.kind() === 'tous' ? PLAN_B_KINDS : [this.kind() as PlaceKind],
            lat: o.lat,
            lng: o.lng,
            radiusKm: 3,
            diet,
            hasOffer: this.dealsOnly() || undefined,
            priceMax: this.cheap() ? 1 : undefined,
            sort: 'distance',
            limit: 50,
          }),
        ),
        firstValueFrom(this.api.searchPlaces({ kind: ['ru'], lat: o.lat, lng: o.lng, radiusKm: 3, limit: 20 })).catch(() => null),
      ]);
      this.places.set(places.data);
      void this.travel.load(o, places.data.map((p) => p.id));
      this.fullRus.set((rus?.data ?? []).filter((p) => p.crowd.level === 'red'));
      this.error.set(null);
    } catch (e) {
      this.error.set(
        e instanceof Error && e.message === 'NO_CAMPUS'
          ? 'Aucun campus en base. Exécute supabase/seed.sql dans Supabase.'
          : errorMessage(e, 'Impossible de charger les adresses.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  toggle(flag: WritableSignal<boolean>): void {
    flag.update((v) => !v);
    void this.load(this.origin() ?? undefined);
  }

  resetFilters(): void {
    this.diet.set('tous');
    this.kind.set('tous');
    this.dealsOnly.set(false);
    this.cheap.set(false);
    this.studentDeal.set(false);
    void this.load(this.origin() ?? undefined);
  }

  pickCampus(c: Campus): void {
    this.picking.set(false);
    void this.load(this.location.useCampus(c));
  }

  async useGps(): Promise<void> {
    this.picking.set(false);
    void this.load(await this.location.resolve(true));
  }
}
