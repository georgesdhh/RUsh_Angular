import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { SessionStore } from '../core/state/session.store';
import { ClockService, parisHourMinute } from '../core/ui/clock.service';
import { Icon } from '../shared/icon';

@Component({
  selector: 'rh-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, Icon],
  template: `
    <header class="w-head">
      <div class="w-in w-bar">
        <a class="w-brand" routerLink="/"><img class="w-logo" src="logo-rush-ondark.png" alt="RUsh" /></a>
        <nav class="w-nav">
          <a class="w-link" routerLink="/" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }">En direct</a>
          <a class="w-link" routerLink="/plans-b" routerLinkActive="on">Plans B</a>
          <a class="w-link" routerLink="/profil" routerLinkActive="on">Profil</a>
        </nav>
        <span class="w-live">
          <span class="rh-dot ping" style="background: #22b463; color: #22b463"></span>En direct · {{ time() }}
        </span>
        @if (session.isLoggedIn()) {
          <a class="rh-badge" routerLink="/profil" aria-label="Mon profil">
            <span class="rh-ava">{{ session.initial() }}</span>
            <span class="rh-badge-txt">
              <span class="rh-rank">{{ session.profile()?.level?.name ?? '…' }}</span>
              <span class="rh-pts"><rh-icon name="zap" [size]="11" />{{ session.profile()?.points ?? 0 }} pts</span>
            </span>
          </a>
        } @else if (session.auth.ready()) {
          <a class="w-btn sm" routerLink="/connexion">Se connecter</a>
        }
      </div>
    </header>
  `,
})
export class Header {
  protected readonly session = inject(SessionStore);
  private readonly clock = inject(ClockService);
  protected readonly time = computed(() => parisHourMinute(this.clock.now()));
}
