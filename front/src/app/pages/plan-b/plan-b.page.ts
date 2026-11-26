import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { RushApiService } from '../../core/api/rush-api.service';
import type { Diet, Offer, PlaceSummary } from '../../core/api/rush-api.types';
import { LocationService } from '../../core/geo/location.service';
import { DIET_FILTERS } from '../../core/ui/crowd';
import { OfferCard } from '../../shared/offer-card';

/** Écran « Plans B » : bons plans étudiants autour du campus, filtrables par régime. */
@Component({
  selector: 'rh-plan-b-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [OfferCard],
  template: `
    <div class="w-hero">
      <h1 class="w-h1">Plans <em>B</em></h1>
      <p class="w-sub">{{ subtitle() }}</p>
    </div>
    <div class="rh-chips w-chips">
      @for (f of filters; track f.id) {
        <button class="rh-chip" type="button" [class.on]="filter() === f.id" (click)="setFilter(f.id)">
          @if (f.emoji) { <span>{{ f.emoji }}</span> }{{ f.label }}
        </button>
      }
    </div>
    @if (error(); as err) {
      <div class="w-empty">
        <p class="w-error" style="margin-bottom: 14px">{{ err }}</p>
        <button class="w-btn ghost" type="button" (click)="load()">Réessayer</button>
      </div>
    } @else if (loading()) {
      <div class="w-grid"><div class="w-skel" style="height: 190px"></div><div class="w-skel" style="height: 190px"></div></div>
    } @else {
      <div class="w-grid">
        @for (o of offers(); track o.id) {
          <rh-offer-card [offer]="o" [filter]="filter()" />
        } @empty {
          <div class="w-empty">Aucun bon plan pour ce filtre autour de toi. Essaie « Tous ».</div>
        }
      </div>
    }
  `,
})
export class PlanBPage {
  private readonly api = inject(RushApiService);
  private readonly location = inject(LocationService);

  protected readonly filters = DIET_FILTERS;
  protected readonly filter = signal<Diet | 'tous'>('tous');
  protected readonly offers = signal<Offer[]>([]);
  protected readonly fullRus = signal<PlaceSummary[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly subtitle = computed(() => {
    const full = this.fullRus();
    if (!full.length) return 'Tous les RU sont fluides. Les offres restent valables si tu as envie d’autre chose.';
    const names = full.map((p) => p.name).join(', ');
    return `${names} ${full.length > 1 ? 'sont blindés' : 'est blindé'}. Voici les offres étudiantes à quelques minutes.`;
  });

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) void this.load();
  }

  setFilter(f: Diet | 'tous'): void {
    this.filter.set(f);
    void this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const o = await this.location.resolve();
      const diet = this.filter() === 'tous' ? undefined : (this.filter() as Diet);
      const [offers, rus] = await Promise.all([
        firstValueFrom(this.api.offers({ lat: o.lat, lng: o.lng, diet, limit: 50 })),
        firstValueFrom(this.api.searchPlaces({ kind: ['ru'], lat: o.lat, lng: o.lng, radiusKm: 3, limit: 20 })).catch(() => null),
      ]);
      const big = Number.MAX_SAFE_INTEGER;
      this.offers.set([...offers.data].sort((a, b) => (a.distanceM ?? big) - (b.distanceM ?? big)));
      this.fullRus.set((rus?.data ?? []).filter((p) => p.crowd.level === 'red'));
      this.error.set(null);
    } catch (e) {
      this.error.set(errorMessage(e, 'Impossible de charger les bons plans.'));
    } finally {
      this.loading.set(false);
    }
  }
}
