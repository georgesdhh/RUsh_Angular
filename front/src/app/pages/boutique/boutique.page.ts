import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { RushApiService } from '../../core/api/rush-api.service';
import type { Reward, RewardPurchase } from '../../core/api/rush-api.types';
import { NotificationsStore } from '../../core/state/notifications.store';
import { SessionStore } from '../../core/state/session.store';
import { ToastService } from '../../core/ui/toast.service';
import { Icon } from '../../shared/icon';

/** Boutique : échange des points gagnés (signalements, avis…) contre des codes promo. */
@Component({
  selector: 'rh-boutique-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon],
  template: `
    <div class="bq-hero">
      <div>
        <span class="eyebrow-w">Boutique</span>
        <h1 class="w-h1">Tes points valent <em>de l’or</em></h1>
        <p class="w-sub">Échange les points gagnés en signalant l’affluence contre des codes promo.
          <a routerLink="/points">Comment gagner des points ?</a></p>
      </div>
      @if (session.isLoggedIn()) {
        <div class="bq-wallet">
          <span class="w-hint">Ton solde</span>
          <b><rh-icon name="zap" [size]="22" />{{ balance() }} pts</b>
          @if (session.profile()?.pointsPending; as pending) {
            <span class="w-hint">+{{ pending }} pts en attente</span>
          }
        </div>
      } @else {
        <a class="w-btn" routerLink="/connexion" [queryParams]="{ redirect: '/boutique' }">Se connecter pour acheter</a>
      }
    </div>

    @if (justBought(); as b) {
      <div class="bq-new">
        <div>
          <span class="eyebrow-w">Code débloqué 🎉</span>
          <p class="bq-code">{{ b.code }}</p>
          <p class="w-hint">{{ b.reward?.kind === 'premium_discount' ? 'À saisir au paiement du Pass Premium (valable 90 jours).' : 'À présenter en caisse chez une enseigne partenaire.' }}</p>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <button class="w-btn ghost sm" type="button" (click)="copy(b.code)">Copier</button>
          @if (b.reward?.kind === 'premium_discount') { <a class="w-btn sm" routerLink="/premium">Utiliser maintenant</a> }
        </div>
      </div>
    }

    @for (section of sections; track section.kind) {
      <h2 class="bq-h">{{ section.title }}</h2>
      <p class="w-hint" style="margin: -6px 0 14px">{{ section.sub }}</p>
      <div class="bq-grid">
        @for (r of byKind(section.kind); track r.id) {
          <div class="rh-card bq-item" [class.locked]="session.isLoggedIn() && balance() < r.pointsCost">
            <span class="bq-emoji">{{ r.emoji ?? '🎁' }}</span>
            <b class="bq-title">{{ r.title }}</b>
            <span class="w-hint">{{ r.description }}</span>
            @if (r.stock !== null && r.stock <= 20) { <span class="bq-stock">Plus que {{ r.stock }}</span> }
            <div class="bq-foot">
              <span class="bq-cost"><rh-icon name="zap" [size]="13" />{{ r.pointsCost }} pts</span>
              @if (!session.isLoggedIn()) {
                <a class="w-btn sm ghost" routerLink="/connexion" [queryParams]="{ redirect: '/boutique' }">Connexion</a>
              } @else if (balance() < r.pointsCost) {
                <span class="w-hint">Encore {{ r.pointsCost - balance() }} pts</span>
              } @else {
                <button class="w-btn sm" type="button" [disabled]="busy() === r.id" (click)="buy(r)">{{ busy() === r.id ? '…' : 'Débloquer' }}</button>
              }
            </div>
          </div>
        } @empty {
          <div class="w-skel"></div>
        }
      </div>
    }

    @if (session.isLoggedIn()) {
      <h2 class="bq-h">Mes codes</h2>
      <div class="w-stack">
        @for (c of mine(); track c.id) {
          <div class="rh-card bq-mine" [class.used]="c.used">
            <span class="bq-emoji sm">{{ c.reward?.emoji ?? '🎁' }}</span>
            <div style="flex: 1; min-width: 0">
              <b>{{ c.reward?.title ?? 'Récompense' }}</b>
              <div class="w-hint">Acheté le {{ date(c.createdAt) }} · {{ c.pointsSpent }} pts{{ c.used ? ' · utilisé' : '' }}</div>
            </div>
            <code class="bq-code sm">{{ c.code }}</code>
            @if (!c.used) { <button class="w-btn sm ghost" type="button" (click)="copy(c.code)">Copier</button> }
          </div>
        } @empty {
          <div class="w-empty">Tu n’as encore débloqué aucun code. Signale l’affluence de ton RU pour gagner tes premiers points !</div>
        }
      </div>
    }
  `,
})
export class BoutiquePage {
  private readonly api = inject(RushApiService);
  private readonly toast = inject(ToastService);
  private readonly notifs = inject(NotificationsStore);
  protected readonly session = inject(SessionStore);

  protected readonly rewards = signal<Reward[]>([]);
  protected readonly mine = signal<RewardPurchase[]>([]);
  protected readonly busy = signal<string | null>(null);
  protected readonly justBought = signal<{ code: string; reward: Reward | null } | null>(null);
  protected readonly balance = computed(() => this.session.profile()?.points ?? 0);

  protected readonly sections = [
    { kind: 'premium_discount' as const, title: 'Réductions sur le Pass Premium', sub: 'Un code personnel, à usage unique, à saisir au paiement.' },
    { kind: 'partner_code' as const, title: 'Chez les enseignes partenaires', sub: 'Un code à présenter en caisse.' },
  ];

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    void firstValueFrom(this.api.rewards()).then((r) => this.rewards.set(r)).catch((e) => this.toast.error(errorMessage(e)));
    if (this.session.isLoggedIn()) void this.loadMine();
  }

  protected byKind(kind: Reward['kind']): Reward[] {
    return this.rewards().filter((r) => r.kind === kind);
  }

  protected date(iso: string): string {
    return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  private async loadMine(): Promise<void> {
    this.mine.set(await firstValueFrom(this.api.myRewards()).catch(() => []));
  }

  async buy(r: Reward): Promise<void> {
    if (!confirm(`Dépenser ${r.pointsCost} points pour « ${r.title} » ?`)) return;
    this.busy.set(r.id);
    try {
      const res = await firstValueFrom(this.api.buyReward(r.id));
      this.session.profile.update((p) => (p ? { ...p, points: res.balance } : p));
      this.justBought.set({ code: res.code, reward: res.reward });
      if (r.stock !== null) this.rewards.update((list) => list.map((x) => (x.id === r.id ? { ...x, stock: (x.stock ?? 1) - 1 } : x)));
      await this.loadMine();
      this.notifs.poke();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.busy.set(null);
    }
  }

  async copy(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      this.toast.show('Code copié');
    } catch {
      this.toast.show(code);
    }
  }
}
