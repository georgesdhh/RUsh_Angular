import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { Campus, LatLng } from '../core/api/rush-api.types';
import { LocationService, distanceKm } from '../core/geo/location.service';
import { SessionStore } from '../core/state/session.store';

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/**
 * Fenêtre de choix du campus : recherche (nom, ville, université), « ma position »,
 * raccourcis (mon campus, les plus proches) puis liste groupée par ville.
 */
@Component({
  selector: 'rh-campus-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closed.emit()' },
  template: `
    <div class="w-scrim cp-scrim" (click)="closed.emit()">
      <div class="cp" role="dialog" aria-modal="true" aria-label="Choisir un campus" (click)="$event.stopPropagation()">
        <div class="cp-head">
          <h2 class="cp-title">Choisir un campus</h2>
          <button class="cp-x" type="button" aria-label="Fermer" (click)="closed.emit()">×</button>
        </div>
        <input #search class="w-input cp-search" type="search" placeholder="Rechercher un campus, une ville, une université…"
          [value]="q()" (input)="q.set(search.value)" (keydown.enter)="pickFirst()" />

        <div class="cp-scroll">
          @if (!q()) {
            <button class="cp-gps" type="button" (click)="gps.emit()">
              <span class="cp-ico">📍</span>
              <span><b>Utiliser ma position</b><small>Les restos autour de toi, où que tu sois</small></span>
            </button>
            @if (shortcuts().length) {
              <div class="cp-group">Mon campus</div>
              @for (c of shortcuts(); track c.id) { <ng-container *ngTemplateOutlet="row; context: { $implicit: c }" /> }
            }
          }
          @for (g of groups(); track g.city) {
            <div class="cp-group">{{ g.city }} <span>{{ g.items.length }}</span></div>
            @for (c of g.items; track c.id) { <ng-container *ngTemplateOutlet="row; context: { $implicit: c }" /> }
          } @empty {
            <p class="w-hint" style="padding: 18px 6px">Aucun campus ne correspond à « {{ q() }} ».</p>
          }
        </div>
      </div>
    </div>

    <ng-template #row let-c>
      <button class="cp-item" type="button" [class.on]="c.id === currentId()" (click)="picked.emit(c)">
        <span class="cp-txt">
          <b>{{ c.name }}</b>
          <small>{{ c.university?.name ?? c.city }}@if (c.id === myCampusId()) { · <em>mon campus</em> }</small>
        </span>
        @if (dist(c); as d) { <span class="cp-dist">{{ d }}</span> }
        @if (c.id === currentId()) { <span class="cp-check">✓</span> }
      </button>
    </ng-template>
  `,
  imports: [NgTemplateOutlet],
})
export class CampusPicker {
  readonly currentId = input<string | null>(null);
  readonly picked = output<Campus>();
  readonly gps = output<void>();
  readonly closed = output<void>();

  private readonly location = inject(LocationService);
  private readonly session = inject(SessionStore);
  private readonly searchEl = viewChild<ElementRef<HTMLInputElement>>('search');

  protected readonly q = signal('');
  protected readonly campuses = signal<Campus[]>([]);
  protected readonly myCampusId = computed(() => this.session.profile()?.campusId ?? null);
  /** Point de référence pour les distances : GPS si connu, sinon le campus affiché. */
  protected readonly ref = computed<LatLng | null>(() => this.location.gps() ?? this.location.origin() ?? null);

  private readonly filtered = computed(() => {
    const words = norm(this.q()).split(/\s+/).filter(Boolean);
    const list = this.campuses().filter((c) => {
      const hay = norm(`${c.name} ${c.city} ${c.university?.name ?? ''}`);
      return words.every((w) => hay.includes(w));
    });
    const ref = this.ref();
    // Les campus dont le NOM correspond passent devant (ex. « nanterre » → Campus de Nanterre d'abord).
    const nameHit = (c: Campus) => (words.length && words.every((w) => norm(c.name).includes(w)) ? 0 : 1);
    const byDist = (a: Campus, b: Campus) =>
      ref ? distanceKm(ref, a.location) - distanceKm(ref, b.location) : a.name.localeCompare(b.name, 'fr');
    return list.sort((a, b) => nameHit(a) - nameHit(b) || byDist(a, b));
  });

  protected readonly shortcuts = computed(() => this.campuses().filter((c) => c.id === this.myCampusId()));

  protected readonly groups = computed(() => {
    const list = this.filtered();
    // En recherche : une seule liste triée par pertinence, sans regroupement.
    if (this.q().trim()) return list.length ? [{ city: `${list.length} résultat${list.length > 1 ? 's' : ''}`, items: list }] : [];
    const by = new Map<string, Campus[]>();
    for (const c of list) by.set(c.city, [...(by.get(c.city) ?? []), c]);
    // Villes triées par proximité (ordre du premier campus) si on connaît la position, sinon alphabétique.
    const groups = [...by.entries()].map(([city, items]) => ({ city, items }));
    return this.ref() ? groups : groups.sort((a, b) => a.city.localeCompare(b.city, 'fr'));
  });

  constructor() {
    void this.location.campuses().then((c) => this.campuses.set(c)).catch(() => undefined);
    afterNextRender(() => this.searchEl()?.nativeElement.focus());
  }

  protected dist(c: Campus): string | null {
    const ref = this.ref();
    if (!ref) return null;
    const km = distanceKm(ref, c.location);
    return km < 1 ? `${Math.round(km * 1000)} m` : `${km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km)} km`;
  }

  protected pickFirst(): void {
    const first = this.filtered()[0];
    if (first) this.picked.emit(first);
  }
}
