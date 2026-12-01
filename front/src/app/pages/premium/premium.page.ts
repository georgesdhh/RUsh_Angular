import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { RushApiService } from '../../core/api/rush-api.service';
import type { CheckoutResult, Plan, PlanId, Quote, RewardPurchase } from '../../core/api/rush-api.types';
import { SessionStore } from '../../core/state/session.store';
import { ToastService } from '../../core/ui/toast.service';
import { Icon } from '../../shared/icon';

const FALLBACK_PLANS: Plan[] = [
  { id: 'monthly', label: 'Mensuel', priceCents: 49, period: 'mois', description: 'Sans engagement' },
  { id: 'yearly', label: 'Annuel', priceCents: 199, period: 'an', description: 'Soit 0,17 € par mois' },
];

export const euros = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 });

/** Abonnement Pass Premium : choix de la formule, code promo (WINTER10, codes boutique…) et paiement FICTIF. */
@Component({
  selector: 'rh-premium-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, Icon],
  template: `
    @if (done(); as d) {
      <div class="w-auth" style="max-width: 520px; text-align: center">
        <div class="pm-ok">⚡</div>
        <h1 class="w-h1" style="font-size: 40px">Bienvenue en <em>Premium</em></h1>
        <p class="w-sub" style="margin: 12px auto 24px">
          Paiement de <b>{{ euro(d.amountCents) }}</b> accepté (carte •••• {{ d.cardLast4 }}).
          Ton Pass est actif jusqu’au <b>{{ date(d.premiumUntil) }}</b>.
        </p>
        <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap">
          <a class="w-btn" routerLink="/plans-b">Voir les codes promo</a>
          <a class="w-btn ghost" routerLink="/profil">Mon profil</a>
        </div>
      </div>
    } @else {
      <div class="w-hero">
        <span class="eyebrow-w">Pass Premium</span>
        <h1 class="w-h1">Débloque <em>tous</em> les bons plans</h1>
        @if (session.profile()?.isPremium) {
          <p class="w-ok" style="margin-top: 14px; display: inline-block">
            Tu es déjà Premium jusqu’au {{ date(session.profile()!.premiumUntil!) }}. Un nouveau paiement prolonge ton Pass.
          </p>
        }
      </div>

      <div class="pm">
        <div class="w-stack">
          <ul class="pm-perks">
            <li><span>🏷️</span><div><b>Tous les codes promo des Plans B</b>Les réductions réservées Premium chez les enseignes partenaires.</div></li>
            <li><span>🔔</span><div><b>Alertes « ton RU se vide »</b>Sois prévenu quand la file baisse.</div></li>
            <li><span>💙</span><div><b>Tu soutiens RUsh</b>Un projet étudiant, sans pub.</div></li>
          </ul>

          <div class="rh-card">
            <h3 class="w-card-h">1. Ta formule</h3>
            <div class="pm-plans">
              @for (p of plans(); track p.id) {
                <button type="button" class="pm-plan" [class.on]="plan() === p.id" (click)="choose(p.id)">
                  @if (p.id === 'yearly') { <span class="pm-best">-66 %</span> }
                  <span class="pm-plan-l">{{ p.label }}</span>
                  <b>{{ euro(p.priceCents) }}<small> / {{ p.period }}</small></b>
                  <span class="w-hint">{{ p.description }}</span>
                </button>
              }
            </div>
          </div>

          <div class="rh-card">
            <h3 class="w-card-h">2. Code promo</h3>
            @if (quote()?.promo; as promo) {
              <div class="pm-promo-on">
                <span>🎉 <b>{{ promo.code }}</b> · -{{ promo.percentOff }} %{{ promo.description ? ' — ' + promo.description : '' }}</span>
                <button class="w-linkbtn" type="button" (click)="removePromo()">Retirer</button>
              </div>
            } @else {
              <form class="pm-promo" (ngSubmit)="applyPromo()">
                <input class="w-input" name="promo" placeholder="Ex. WINTER10" autocomplete="off" maxlength="30"
                  [ngModel]="promoInput()" (ngModelChange)="promoInput.set($event.toUpperCase())" />
                <button class="w-btn ghost" type="submit" [disabled]="!promoInput().trim() || checking()">{{ checking() ? '…' : 'Appliquer' }}</button>
              </form>
              @if (promoError(); as e) { <p class="w-error" style="margin-top: 10px">{{ e }}</p> }
            }
            @if (myCodes().length) {
              <p class="w-hint" style="margin: 12px 0 8px">Tes codes achetés avec tes points :</p>
              <div class="rh-chips">
                @for (c of myCodes(); track c.id) {
                  <button class="rh-chip sm" type="button" (click)="useCode(c.code)">{{ c.reward?.emoji }} {{ c.code }} · -{{ c.reward?.percentOff }} %</button>
                }
              </div>
            } @else {
              <p class="w-hint" style="margin-top: 10px">
                Astuce : échange tes points contre un code de réduction dans la <a routerLink="/boutique">boutique</a>.
              </p>
            }
          </div>
        </div>

        <form class="rh-card pm-pay" (ngSubmit)="pay()">
          <h3 class="w-card-h"><rh-icon name="card" [size]="16" /> 3. Paiement</h3>
          <p class="pm-fake">🧪 Paiement fictif : aucune carte n’est débitée. Carte test acceptée <b>4242 4242 4242 4242</b>, refusée <b>4000 0000 0000 0002</b>.</p>
          <label class="w-field">Titulaire de la carte
            <input class="w-input" name="holder" autocomplete="cc-name" required maxlength="80" [ngModel]="holder()" (ngModelChange)="holder.set($event)" />
          </label>
          <label class="w-field">Numéro de carte
            <input class="w-input pm-mono" name="card" inputmode="numeric" autocomplete="cc-number" placeholder="1234 5678 9012 3456"
              [ngModel]="card()" (ngModelChange)="card.set(formatCard($event))" maxlength="23" />
          </label>
          <div style="display: flex; gap: 10px">
            <label class="w-field" style="flex: 1">Expiration
              <input class="w-input pm-mono" name="exp" inputmode="numeric" autocomplete="cc-exp" placeholder="MM/AA"
                [ngModel]="expiry()" (ngModelChange)="expiry.set(formatExp($event))" maxlength="5" />
            </label>
            <label class="w-field" style="flex: 1">CVC
              <input class="w-input pm-mono" name="cvc" inputmode="numeric" autocomplete="cc-csc" placeholder="123"
                [ngModel]="cvc()" (ngModelChange)="cvc.set(formatCvc($event))" maxlength="4" />
            </label>
          </div>

          <div class="pm-sum">
            <div><span>Pass {{ currentPlan().label.toLowerCase() }}</span><span>{{ euro(currentPlan().priceCents) }}</span></div>
            @if (quote()?.promo; as promo) {
              <div class="pm-disc"><span>Code {{ promo.code }} (-{{ promo.percentOff }} %)</span><span>-{{ euro(currentPlan().priceCents - total()) }}</span></div>
            }
            <div class="pm-total"><span>Total</span><span>{{ euro(total()) }}</span></div>
          </div>
          @if (payError(); as e) { <p class="w-error">{{ e }}</p> }
          <button class="w-btn block" type="submit" [disabled]="paying()">
            {{ paying() ? 'Paiement en cours…' : total() === 0 ? 'Activer gratuitement' : 'Payer ' + euro(total()) }}
          </button>
          <p class="w-hint" style="text-align: center">Renouvellement manuel, rien n’est prélevé automatiquement.</p>
        </form>
      </div>
    }
  `,
})
export class PremiumPage {
  private readonly api = inject(RushApiService);
  private readonly toast = inject(ToastService);
  protected readonly session = inject(SessionStore);

  protected readonly plans = signal<Plan[]>(FALLBACK_PLANS);
  protected readonly plan = signal<PlanId>('yearly');
  protected readonly quote = signal<Quote | null>(null);
  protected readonly promoInput = signal('');
  protected readonly promoError = signal<string | null>(null);
  protected readonly checking = signal(false);
  protected readonly myCodes = signal<RewardPurchase[]>([]);

  protected readonly holder = signal('');
  protected readonly card = signal('');
  protected readonly expiry = signal('');
  protected readonly cvc = signal('');
  protected readonly paying = signal(false);
  protected readonly payError = signal<string | null>(null);
  protected readonly done = signal<CheckoutResult | null>(null);

  protected readonly currentPlan = computed(() => this.plans().find((p) => p.id === this.plan()) ?? FALLBACK_PLANS[1]);
  protected readonly total = computed(() => {
    const q = this.quote();
    return q && q.plan === this.plan() ? q.amountCents : this.currentPlan().priceCents;
  });

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    this.holder.set(this.session.displayName());
    void firstValueFrom(this.api.plans()).then((p) => p.length && this.plans.set(p)).catch(() => undefined);
    void firstValueFrom(this.api.myRewards())
      .then((list) => this.myCodes.set(list.filter((c) => !c.used && c.reward?.kind === 'premium_discount')))
      .catch(() => undefined);
  }

  protected euro = euros;
  protected date(iso: string): string {
    return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  protected formatCard(v: string): string {
    return v.replace(/\D/g, '').slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ');
  }

  protected formatCvc(v: string): string {
    return v.replace(/\D/g, '').slice(0, 4);
  }

  protected formatExp(v: string): string {
    const d = v.replace(/\D/g, '').slice(0, 4);
    return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
  }

  async choose(id: PlanId): Promise<void> {
    this.plan.set(id);
    const code = this.quote()?.promo?.code;
    if (code) await this.check(code);
  }

  async applyPromo(): Promise<void> {
    await this.check(this.promoInput().trim());
  }

  async useCode(code: string): Promise<void> {
    this.promoInput.set(code);
    await this.check(code);
  }

  removePromo(): void {
    this.quote.set(null);
    this.promoInput.set('');
  }

  private async check(code: string): Promise<void> {
    if (!code) return;
    this.checking.set(true);
    this.promoError.set(null);
    try {
      this.quote.set(await firstValueFrom(this.api.quote(this.plan(), code)));
      this.toast.show(`Code ${code} appliqué`);
    } catch (e) {
      this.quote.set(null);
      this.promoError.set(errorMessage(e));
    } finally {
      this.checking.set(false);
    }
  }

  async pay(): Promise<void> {
    this.payError.set(null);
    const cardNumber = this.card().replace(/\s/g, '');
    if (!this.holder().trim()) return this.payError.set('Indique le nom du titulaire.');
    if (cardNumber.length < 13) return this.payError.set('Numéro de carte incomplet.');
    if (!/^\d{2}\/\d{2}$/.test(this.expiry())) return this.payError.set('Date d’expiration au format MM/AA.');
    if (this.cvc().length < 3) return this.payError.set('Cryptogramme (CVC) incomplet.');

    this.paying.set(true);
    try {
      // Petite attente pour simuler l'autorisation bancaire.
      await new Promise((r) => setTimeout(r, 900));
      const res = await firstValueFrom(
        this.api.checkout({
          plan: this.plan(),
          promoCode: this.quote()?.promo?.code,
          cardNumber,
          expiry: this.expiry(),
          cvc: this.cvc(),
          holder: this.holder().trim(),
        }),
      );
      this.done.set(res);
      await this.session.refresh();
    } catch (e) {
      this.payError.set(errorMessage(e));
    } finally {
      this.paying.set(false);
    }
  }
}
