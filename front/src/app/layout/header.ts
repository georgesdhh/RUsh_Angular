import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import type { AppNotification } from '../core/api/rush-api.types';
import { NotificationsStore } from '../core/state/notifications.store';
import { SessionStore } from '../core/state/session.store';
import { ClockService, parisHourMinute } from '../core/ui/clock.service';
import { Icon } from '../shared/icon';

@Component({
  selector: 'rh-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:click)': 'onDocClick($event)', '(document:keydown.escape)': 'open.set(false)' },
  imports: [RouterLink, RouterLinkActive, Icon],
  template: `
    <header class="w-head">
      <div class="w-in w-bar">
        <a class="w-brand" routerLink="/"><img class="w-logo" src="logo-rush-sm.png" alt="RUsh" /></a>
        <nav class="w-nav">
          <a class="w-link" routerLink="/" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }">En direct</a>
          <a class="w-link" routerLink="/plans-b" routerLinkActive="on">Plans B</a>
          <a class="w-link" routerLink="/boutique" routerLinkActive="on">Boutique</a>
          <a class="w-link" routerLink="/profil" routerLinkActive="on">Profil</a>
          @if (session.isAdmin()) {
            <a class="w-link" routerLink="/admin" routerLinkActive="on">Admin</a>
          }
        </nav>
        <span class="w-live">
          <span class="rh-dot ping" style="background: #22b463; color: #22b463"></span>En direct · {{ time() }}
        </span>
        @if (session.isLoggedIn()) {
          <div class="rh-bell-wrap">
            <button class="rh-bell" type="button" [class.on]="open()" (click)="toggle()" aria-label="Notifications">
              <rh-icon name="bell" [size]="18" />
              @if (notifs.unread()) { <span class="rh-bell-n">{{ notifs.unread() > 9 ? '9+' : notifs.unread() }}</span> }
            </button>
            @if (open()) {
              <div class="rh-notifs" role="dialog" aria-label="Notifications">
                <div class="rh-notifs-h"><b>Notifications</b></div>
                @for (n of notifs.items(); track n.id) {
                  <button type="button" class="rh-notif" [class.unread]="!n.read" (click)="go(n)">
                    <b>{{ n.title }}</b>
                    @if (n.body) { <span>{{ n.body }}</span> }
                    <small>{{ ago(n.createdAt) }}</small>
                  </button>
                } @empty {
                  <p class="w-hint" style="padding: 16px">Rien de neuf pour l’instant.</p>
                }
              </div>
            }
          </div>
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
  protected readonly notifs = inject(NotificationsStore);
  private readonly router = inject(Router);
  private readonly host = inject(ElementRef<HTMLElement>);
  protected readonly open = signal(false);

  protected toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next) void this.notifs.markAllRead();
  }

  protected onDocClick(e: MouseEvent): void {
    if (this.open() && !(this.host.nativeElement as HTMLElement).querySelector('.rh-bell-wrap')?.contains(e.target as Node)) {
      this.open.set(false);
    }
  }

  protected go(n: AppNotification): void {
    this.open.set(false);
    if (n.link) void this.router.navigateByUrl(n.link);
  }

  protected ago(iso: string): string {
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 1) return 'à l’instant';
    if (min < 60) return `il y a ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `il y a ${h} h`;
    return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  }
  private readonly clock = inject(ClockService);
  protected readonly time = computed(() => parisHourMinute(this.clock.now()));
}
