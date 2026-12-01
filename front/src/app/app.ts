import { ChangeDetectionStrategy, Component, DestroyRef, PLATFORM_ID, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { RushApiService } from './core/api/rush-api.service';
import { DrawerService } from './core/state/drawer.service';
import { SessionStore } from './core/state/session.store';
import { ToastService } from './core/ui/toast.service';
import { Header } from './layout/header';
import { PlaceDrawer } from './layout/place-drawer';
import { Icon } from './shared/icon';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Header, PlaceDrawer, Icon],
  template: `
    @if (demo()) {
      <div class="w-demo" role="note">
        <b>Mode démo</b> · L’affluence affichée est simulée. Les menus et les horaires sont réels.
        <button type="button" (click)="demo.set(false)" aria-label="Masquer">×</button>
      </div>
    }
    <rh-header />
    <main class="w-main w-in">
      <router-outlet />
    </main>
    <footer class="w-foot w-in">
      <span>RUsh · Moins d’attente, plus de pause.</span>
      <span>Affluence signalée par les étudiants · RSG — Restau, Study &amp; Go!</span>
    </footer>

    <!-- Navigation du bas (téléphone) -->
    <nav class="w-tabbar" aria-label="Navigation principale">
      <a routerLink="/" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }"><rh-icon name="home" [size]="22" /><span>En direct</span></a>
      <a routerLink="/plans-b" routerLinkActive="on"><rh-icon name="map" [size]="22" /><span>Plans B</span></a>
      <a routerLink="/boutique" routerLinkActive="on"><rh-icon name="gift" [size]="22" /><span>Boutique</span></a>
      @if (session.isAdmin()) {
        <a routerLink="/admin" routerLinkActive="on"><rh-icon name="lock" [size]="22" /><span>Admin</span></a>
      }
      <a routerLink="/profil" routerLinkActive="on"><rh-icon name="user" [size]="22" /><span>Profil</span></a>
    </nav>

    @if (drawer.placeId(); as id) {
      <rh-place-drawer [placeId]="id" (closed)="drawer.close()" />
    }
    @if (toast.current(); as t) {
      <div class="rh-toast" [class.err]="t.kind === 'err'" role="status">
        @if (t.kind === 'ok') { <rh-icon name="check" [size]="16" /> }
        {{ t.text }}
      </div>
    }
  `,
})
export class App {
  protected readonly drawer = inject(DrawerService);
  protected readonly toast = inject(ToastService);
  protected readonly session = inject(SessionStore);
  /** Bandeau « mode démo » quand le back simule l'affluence (CROWD_SIMULATION=true). */
  protected readonly demo = signal(false);

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    const api = inject(RushApiService);
    const router = inject(Router);
    void firstValueFrom(api.publicConfig())
      .then((c) => this.demo.set(c.crowdSimulation))
      .catch(() => undefined);

    // Lien « /?lieu=<id> » (notifications, partage) : ouvre la fiche puis nettoie l'URL.
    const sub = router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      const tree = router.parseUrl(router.url);
      const id = tree.queryParams['lieu'];
      if (typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)) {
        this.drawer.open(id);
        delete tree.queryParams['lieu'];
        void router.navigateByUrl(tree, { replaceUrl: true });
      }
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());

    // Fiche ouverte sur téléphone : on bloque le défilement de la page derrière.
    effect(() => {
      document.body.classList.toggle('rh-noscroll', !!this.drawer.placeId());
    });
  }
}
