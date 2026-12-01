import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/api/api-error';
import { RushApiService } from '../core/api/rush-api.service';
import type { Diet, Offer } from '../core/api/rush-api.types';
import { DrawerService } from '../core/state/drawer.service';
import { RedemptionsStore } from '../core/state/redemptions.store';
import { SessionStore } from '../core/state/session.store';
import { ClockService, countdown } from '../core/ui/clock.service';
import { approxDuration } from '../core/ui/duration';
import { DIET_FILTERS } from '../core/ui/crowd';
import { ToastService } from '../core/ui/toast.service';
import { Icon } from './icon';

/** Carte « Plan B » de la maquette : partenaire, réduction, plat à tester et code promo avec compte à rebours. */
@Component({
  selector: 'rh-offer-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @let o = offer();
    <div class="rh-card w-partner">
      @if (!compact()) {
        <div class="rh-partner-top">
          <div class="rh-partner-logo">{{ (o.place?.name ?? o.title).charAt(0) }}</div>
          <div style="flex: 1; min-width: 0">
            <h3 class="rh-ru-name" (click)="openPlace()">{{ o.place?.name ?? o.title }}</h3>
            <div class="rh-fresh">
              <rh-icon name="pin" [size]="12" />
              {{ o.walkMinutes ? 'à ' + dur(o.walkMinutes) + ' à pied' : (o.place?.address ?? '') }}
            </div>
          </div>
          <span class="rh-off">{{ o.discountLabel }}</span>
        </div>
      }
      <div class="rh-dish">
        @if (dietEmoji(); as e) { <span>{{ e }} </span> }
        <span>À tester : <b>{{ o.title }}</b></span>
        @if (compact()) { <span class="rh-off" style="margin-left: 8px">{{ o.discountLabel }}</span> }
      </div>
      @if (revealed(); as r) {
        <button class="rh-promo" type="button" (click)="copy(r.code)">
          <span class="rh-promo-l">Code <b>{{ r.code }}</b></span>
          <span class="rh-promo-r"><rh-icon name="clock" [size]="13" /> {{ left() }}</span>
        </button>
      } @else if (locked()) {
        <button class="rh-promo locked" type="button" (click)="reveal()">
          <span class="rh-promo-l"><rh-icon name="lock" [size]="13" /> Code réservé Premium</span>
          <span class="rh-promo-r">1,99 €/an</span>
        </button>
      } @else {
        <button class="rh-promo" type="button" (click)="reveal()" [disabled]="busy()">
          <span class="rh-promo-l"><rh-icon name="lock" [size]="13" /> {{ busy() ? 'Révélation…' : 'Révéler le code' }}</span>
          <span class="rh-promo-r"><rh-icon name="clock" [size]="13" /> valable {{ o.codeValidityMinutes }} min</span>
        </button>
      }
      @if (o.description && !compact()) { <p class="w-hint" style="margin-top: 10px">{{ o.description }}</p> }
    </div>
  `,
})
export class OfferCard {
  protected readonly dur = approxDuration;
  readonly offer = input.required<Offer>();
  readonly compact = input(false);
  readonly filter = input<Diet | 'tous'>('tous');

  private readonly api = inject(RushApiService);
  private readonly session = inject(SessionStore);
  private readonly store = inject(RedemptionsStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly drawer = inject(DrawerService);
  private readonly clock = inject(ClockService);

  protected readonly busy = signal(false);
  protected readonly revealed = computed(() => {
    const r = this.store.byOffer()[this.offer().id];
    return r && Date.parse(r.expiresAt) > this.clock.now() ? r : null;
  });
  protected readonly left = computed(() => (this.revealed() ? countdown(this.revealed()!.expiresAt, this.clock.now()) : ''));
  protected readonly locked = computed(() => {
    const o = this.offer();
    const premium = this.session.profile()?.isPremium ?? false;
    return o.locked ?? (o.premiumOnly && !premium);
  });
  protected readonly dietEmoji = computed(() => {
    const f = this.filter();
    return f !== 'tous' && this.offer().diets.includes(f) ? (DIET_FILTERS.find((d) => d.id === f)?.emoji ?? '') : '';
  });

  openPlace(): void {
    this.drawer.open(this.offer().placeId);
  }

  async reveal(): Promise<void> {
    if (!this.session.isLoggedIn()) {
      this.toast.show('Connecte-toi pour profiter des bons plans');
      this.drawer.close();
      void this.router.navigate(['/connexion'], { queryParams: { redirect: '/plans-b' } });
      return;
    }
    if (this.locked()) {
      this.toast.error('Ce code est réservé au Pass Premium (1,99 €/an). Voir ton profil.');
      return;
    }
    this.busy.set(true);
    try {
      const r = await firstValueFrom(this.api.redeemOffer(this.offer().id));
      this.store.set(this.offer().id, { code: r.code, expiresAt: r.expiresAt });
      this.session.addPoints(r.pointsAwarded);
      await this.copy(r.code, r.pointsAwarded);
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async copy(code: string, points = 0): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      /* presse-papiers indisponible : le code reste affiché */
    }
    this.toast.show(`Code ${code} copié${points ? ` · +${points} pts` : ''}`);
  }
}
