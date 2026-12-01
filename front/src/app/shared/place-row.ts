import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import type { PlaceSummary, TravelTime } from '../core/api/rush-api.types';
import { ago, ClockService, parisHourMinute } from '../core/ui/clock.service';
import { approxDuration } from '../core/ui/duration';
import { isAllDay, openingStatus, rangesLabel, serviceRanges, ServiceMode } from '../core/ui/hours';
import { levelColor } from '../core/ui/crowd';
import { menuItem } from '../core/ui/menu';
import { SIMULATION_REPORTER } from '../core/ui/crowd';
import { CrowdPill } from './crowd-pill';
import { Icon } from './icon';

/** Ligne « RU Censier · Blindé · ~20 min · 4 min à pied · signalé par Julie » + plat du jour. */
@Component({
  selector: 'rh-place-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CrowdPill, Icon],
  template: `
    @let p = place();
    <div class="w-row" role="button" tabindex="0" [class.hov]="hover() === p.id" [class.closed]="p.isOpen === false" (click)="open.emit(p.id)"
      (keydown.enter)="open.emit(p.id)" (keydown.space)="$event.preventDefault(); open.emit(p.id)"
      (mouseenter)="hover.set(p.id)" (mouseleave)="hover.set(null)">
      <div class="w-row-main">
        <div class="w-row-top">
          <h3 class="rh-ru-name">{{ p.name }}</h3>
          <button type="button" class="w-fav sm" [class.on]="favorite()" (click)="$event.stopPropagation(); fav.emit()"
            [attr.aria-pressed]="favorite()" [attr.aria-label]="(favorite() ? 'Retirer ' : 'Ajouter ') + p.name + (favorite() ? ' des favoris' : ' aux favoris')">
            <rh-icon [name]="favorite() ? 'star' : 'star-o'" [size]="16" />
          </button>
          <rh-crowd-pill [level]="p.crowd.level" [pulse]="true" />
        </div>
        <div class="rh-occ"><i [style.width.%]="p.crowd.occupancy ?? 0" [style.background]="color()"></i></div>
        <div class="w-row-meta">
          @if (p.crowd.waitMinutes !== null) { <span><rh-icon name="clock" [size]="13" /> ~{{ p.crowd.waitMinutes }} min</span> }
          @if (travel(); as t) {
            <span [title]="t.source === 'valhalla' ? 'Itinéraire réel à pied (' + t.walkMeters + ' m)' : 'Estimation à vol d’oiseau'">🚶 {{ dur(t.walkMinutes) }}</span>
            @if (t.bikeMinutes !== null && t.walkMinutes > 8) { <span title="À vélo">🚲 {{ dur(t.bikeMinutes) }}</span> }
          } @else if (p.walkMinutes !== null) {
            <span><rh-icon name="pin" [size]="13" /> {{ dur(p.walkMinutes) }} à pied</span>
          }
          @if (p.crowd.updatedAt) {
            @if (simulated()) {
              <span class="w-row-fresh" title="Affluence fictive générée pour la démo">Estimée {{ fresh() }} <span class="w-sim">donnée simulée</span></span>
            } @else {
              <span class="w-row-fresh">Signalé {{ fresh() }}@if (p.crowd.lastReporter) { par <b>{{ p.crowd.lastReporter }}</b>}</span>
            }
          } @else if (p.isOpen !== false) {
            <span class="w-row-fresh">Sois le premier à signaler la file</span>
          }
          @if (mode() !== 'now' && serviceHours()) {
            <span class="w-row-eve">{{ allDay() ? '🕗 En continu' : mode() === 'midi' ? '☀️ Ce midi' : '🌙 Ce soir' }} {{ serviceHours() }}</span>
          } @else if (status(); as st) {
            <span [class.w-row-open]="st.open">{{ st.label }}</span>
          }
        </div>
      </div>
      <span class="w-row-plat">{{ dish() }}</span>
    </div>
  `,
})
export class PlaceRow {
  readonly place = input.required<PlaceSummary>();
  readonly travel = input<TravelTime | undefined>(undefined);
  /** now = statut d'ouverture actuel ; midi / soir = horaires de ce service aujourd'hui. */
  readonly mode = input<ServiceMode>('now');
  readonly favorite = input(false);
  readonly fav = output<void>();
  readonly hover = model<string | null>(null);
  readonly open = output<string>();
  private readonly clock = inject(ClockService);
  /** Signalement du compte de démo (CROWD_SIMULATION) : jamais présenté comme un vrai étudiant. */
  protected readonly simulated = computed(() => this.place().crowd.lastReporter === SIMULATION_REPORTER);
  protected readonly color = computed(() => levelColor(this.place().crowd.level));
  protected readonly fresh = computed(() => ago(this.place().crowd.updatedAt, this.clock.now()));
  protected readonly status = computed(() => openingStatus(this.place(), parisHourMinute(this.clock.now())));
  /** Ouvert en continu (cafèt' 8h–18h) : on affiche la journée plutôt qu'un « service du midi ». */
  protected readonly allDay = computed(() => isAllDay(this.place().hoursToday));
  protected readonly serviceHours = computed(() => {
    const m = this.mode();
    if (m === 'now') return '';
    return rangesLabel(this.allDay() ? (this.place().hoursToday ?? []) : serviceRanges(this.place().hoursToday, m));
  });
  protected readonly dur = approxDuration;
  /** Plat principal mis en forme (« CHOU FARCI 2 points » → « Chou farci »). */
  protected readonly dish = computed(() => {
    const m = this.place().todayMenu;
    if (!m) return 'Menu non publié';
    return m.main ? `🍲 ${menuItem(m.main).name}` : '🍽️ Menu du jour publié';
  });
}
