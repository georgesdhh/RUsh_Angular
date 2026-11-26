import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import type { PlaceSummary } from '../core/api/rush-api.types';
import { ago, ClockService } from '../core/ui/clock.service';
import { levelColor } from '../core/ui/crowd';
import { CrowdPill } from './crowd-pill';
import { Icon } from './icon';

/** Ligne « RU Censier · Blindé · ~20 min · 4 min à pied · signalé par Julie » + plat du jour. */
@Component({
  selector: 'rh-place-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CrowdPill, Icon],
  template: `
    @let p = place();
    <button class="w-row" [class.hov]="hover() === p.id" (click)="open.emit(p.id)"
      (mouseenter)="hover.set(p.id)" (mouseleave)="hover.set(null)">
      <div class="w-row-main">
        <div class="w-row-top">
          <h3 class="rh-ru-name">{{ p.name }}</h3>
          <rh-crowd-pill [level]="p.crowd.level" [pulse]="true" />
        </div>
        <div class="rh-occ"><i [style.width.%]="p.crowd.occupancy ?? 0" [style.background]="color()"></i></div>
        <div class="w-row-meta">
          @if (p.crowd.waitMinutes !== null) { <span><rh-icon name="clock" [size]="13" /> ~{{ p.crowd.waitMinutes }} min</span> }
          @if (p.walkMinutes !== null) { <span><rh-icon name="pin" [size]="13" /> {{ p.walkMinutes }} min à pied</span> }
          @if (p.crowd.updatedAt) {
            <span class="w-row-fresh">Signalé {{ fresh() }}@if (p.crowd.lastReporter) { par <b>{{ p.crowd.lastReporter }}</b>}</span>
          } @else {
            <span class="w-row-fresh">Sois le premier à signaler la file</span>
          }
          @if (p.isOpen === false) { <span>Fermé</span> }
        </div>
      </div>
      <span class="w-row-plat">{{ p.todayMenu?.main ?? 'Menu non publié' }}</span>
    </button>
  `,
})
export class PlaceRow {
  readonly place = input.required<PlaceSummary>();
  readonly hover = model<string | null>(null);
  readonly open = output<string>();
  private readonly clock = inject(ClockService);
  protected readonly color = computed(() => levelColor(this.place().crowd.level));
  protected readonly fresh = computed(() => ago(this.place().crowd.updatedAt, this.clock.now()));
}
