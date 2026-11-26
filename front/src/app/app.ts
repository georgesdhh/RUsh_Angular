import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { DrawerService } from './core/state/drawer.service';
import { ToastService } from './core/ui/toast.service';
import { Header } from './layout/header';
import { PlaceDrawer } from './layout/place-drawer';
import { Icon } from './shared/icon';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, Header, PlaceDrawer, Icon],
  template: `
    <rh-header />
    <main class="w-main w-in">
      <router-outlet />
    </main>
    <footer class="w-foot w-in">
      <span>RUsh · Moins d’attente, plus de pause.</span>
      <span>Affluence signalée par les étudiants · RSG — Restau, Study &amp; Go!</span>
    </footer>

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
}
