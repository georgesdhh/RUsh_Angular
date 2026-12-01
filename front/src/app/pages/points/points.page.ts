import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { RushApiService } from '../../core/api/rush-api.service';
import type { PointsRules, PointsSummary } from '../../core/api/rush-api.types';
import { SessionStore } from '../../core/state/session.store';
import { Icon } from '../../shared/icon';

const ACTION_EMOJI: Record<string, string> = { crowd_report: '📍', review: '⭐', offer_redeemed: '🏷️' };

/** Barème des points : comment en gagner, conditions, paliers, historique. */
@Component({
  selector: 'rh-points-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon],
  template: `
    <div class="w-hero">
      <span class="eyebrow-w">Points RUsh</span>
      <h1 class="w-h1">Comment gagner des <em>points</em></h1>
      <p class="w-sub">Chaque info utile aux autres étudiants te rapporte des points, à dépenser dans la <a routerLink="/boutique">boutique</a>.</p>
    </div>

    @if (session.profile(); as p) {
      <div class="pt-me">
        <div><span class="w-hint">Solde</span><b><rh-icon name="zap" [size]="18" />{{ p.points }} pts</b></div>
        @if (p.pointsPending) {
          <div><span class="w-hint">En attente</span><b>{{ p.pointsPending }} pts</b></div>
        }
        <div><span class="w-hint">Gagnés au total</span><b>{{ p.pointsEarned }} pts</b></div>
        <div><span class="w-hint">Niveau</span><b>{{ p.level.name }}</b></div>
        @if (p.studentStatus !== 'verified' && p.role !== 'admin') {
          <a class="w-btn sm" routerLink="/profil">Vérifier mon statut étudiant</a>
        } @else {
          <a class="w-btn sm" routerLink="/boutique">Dépenser mes points</a>
        }
      </div>
    }

    <div class="w-two" style="align-items: start">
      <div class="w-stack">
        @for (a of rules()?.actions ?? []; track a.key) {
          <div class="rh-card pt-rule">
            <span class="pt-emoji">{{ emoji(a.key) }}</span>
            <div style="flex: 1">
              <b class="pt-label">{{ a.label }}</b>
              <ul class="pt-cond">
                @for (c of a.conditions; track c) { <li>{{ c }}</li> }
              </ul>
            </div>
            <span class="pt-pts">+{{ a.points }}</span>
          </div>
        } @empty {
          <div class="w-skel"></div><div class="w-skel"></div>
        }

        <div class="rh-card">
          <h3 class="w-card-h">Les règles du jeu</h3>
          <ul class="pt-cond" style="margin-top: 8px">
            <li>Il faut un <b>statut étudiant vérifié</b> pour gagner des points (envoie ton certificat de scolarité depuis ton profil, validé en 1 minute).</li>
            <li>Maximum <b>{{ rules()?.dailyCap ?? 30 }} points par jour</b> et <b>{{ rules()?.reportsPerDay ?? 5 }} signalements payés par jour</b> (heure de Paris), pour garder un classement équitable.</li>
            <li>Pour signaler, il faut <b>être sur place</b> avec la localisation activée. Un seul signalement par lieu rapporte des points pour chaque service (midi ou soir).</li>
            @if (rules()?.pendingHours) {
              <li>Les points d’un signalement sont <b>en attente {{ rules()?.pendingHours }} h</b> avant d’être dépensables en boutique.</li>
            }
            <li>Dépenser des points en boutique <b>ne fait pas baisser</b> ton niveau ni ton rang : ils sont calculés sur les points gagnés.</li>
            <li>Les faux signalements répétés peuvent entraîner un retrait de points par un admin.</li>
          </ul>
        </div>
      </div>

      <aside class="w-stack">
        <div class="rh-card">
          <h3 class="w-card-h">Les paliers</h3>
          @for (l of rules()?.levels ?? []; track l.key) {
            <div class="pt-level" [class.on]="l.key === session.profile()?.level?.key">
              <span>{{ l.name }}</span><span class="w-hint">dès {{ l.min }} pts</span>
            </div>
          }
        </div>

        @if (session.isLoggedIn()) {
          <div class="rh-card">
            <h3 class="w-card-h">Mon historique</h3>
            @for (h of history()?.pending?.items ?? []; track h.id) {
              <div class="pt-hist pending">
                <span>{{ h.label }}<small>en attente · dispo {{ date(h.availableAt) }}</small></span>
                <b>+{{ h.delta }}</b>
              </div>
            }
            @for (h of history()?.history?.data ?? []; track h.id) {
              <div class="pt-hist">
                <span>{{ h.label }}<small>{{ date(h.createdAt) }}</small></span>
                <b [class.neg]="h.delta < 0">{{ h.delta > 0 ? '+' : '' }}{{ h.delta }}</b>
              </div>
            } @empty {
              <p class="w-hint">Aucun point pour l’instant.</p>
            }
          </div>
        }
      </aside>
    </div>
  `,
})
export class PointsPage {
  private readonly api = inject(RushApiService);
  protected readonly session = inject(SessionStore);

  protected readonly rules = signal<PointsRules | null>(null);
  protected readonly history = signal<PointsSummary | null>(null);
  protected readonly loggedIn = computed(() => this.session.isLoggedIn());

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    void firstValueFrom(this.api.pointsRules()).then((r) => this.rules.set(r)).catch(() => undefined);
    if (this.session.isLoggedIn()) {
      void firstValueFrom(this.api.myPoints()).then((h) => this.history.set(h)).catch(() => undefined);
    }
  }

  protected emoji(key: string): string {
    return ACTION_EMOJI[key] ?? '✨';
  }

  protected date(iso: string): string {
    return new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
}
