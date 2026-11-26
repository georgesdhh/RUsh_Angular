import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import type { LatLng, PlaceSummary } from '../core/api/rush-api.types';
import { LEVELS, LEVEL_KEYS, levelColor, shortName } from '../core/ui/crowd';

/**
 * Carte illustrative de la maquette : les vraies coordonnées sont projetées dans le cadre
 * (pas de fond de carte, donc aucune dépendance ni clé d'API).
 */
@Component({
  selector: 'rh-mini-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="w-mapwrap">
      <div class="rh-map w-map">
        <div class="rh-map-grid"></div>
        <span class="w-map-zone">{{ zone() }}</span>
        @for (p of pins(); track p.id) {
          <button class="rh-mappin w-pin" [class.hov]="hover() === p.id" [style.left.%]="p.x" [style.top.%]="p.y"
            [style.color]="p.color" (mouseenter)="hover.set(p.id)" (mouseleave)="hover.set(null)" (click)="open.emit(p.id)"
            [attr.aria-label]="p.name">
            <span class="rh-mappin-lbl">{{ p.label }}</span>
            <span class="rh-mappin-dot" [style.background]="p.color"></span>
          </button>
        }
        @if (me(); as m) {
          <div class="rh-me" [style.left.%]="m.x" [style.top.%]="m.y" [title]="meLabel()"></div>
        }
        <div class="rh-map-note">carte illustrative</div>
      </div>
      <div class="rh-legend">
        @for (k of levelKeys; track k) {
          <span class="rh-leg"><i [style.background]="levels[k].color"></i>{{ levels[k].label }}</span>
        }
      </div>
    </div>
  `,
})
export class MiniMap {
  readonly places = input.required<PlaceSummary[]>();
  readonly origin = input<LatLng | null>(null);
  readonly zone = input('Autour du campus');
  readonly meLabel = input('Toi');
  readonly hover = model<string | null>(null);
  readonly open = output<string>();

  protected readonly levels = LEVELS;
  protected readonly levelKeys = LEVEL_KEYS;

  private readonly frame = computed(() => {
    const pts: LatLng[] = this.places().map((p) => p.location);
    const o = this.origin();
    if (o) pts.push(o);
    if (!pts.length) return null;
    const lats = pts.map((p) => p.lat);
    const lngs = pts.map((p) => p.lng);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
    return { minLat, minLng, dLat: Math.max(maxLat - minLat, 0.002), dLng: Math.max(maxLng - minLng, 0.002) };
  });

  private project(p: LatLng) {
    const f = this.frame()!;
    // marges : 12 % sur les côtés, 18 % en haut (étiquettes), 14 % en bas (note)
    return { x: 12 + ((p.lng - f.minLng) / f.dLng) * 76, y: 18 + (1 - (p.lat - f.minLat) / f.dLat) * 68 };
  }

  protected readonly pins = computed(() =>
    this.frame()
      ? this.places().map((p) => ({
          id: p.id,
          name: p.name,
          label: shortName(p.name),
          color: levelColor(p.crowd.level),
          ...this.project(p.location),
        }))
      : [],
  );

  protected readonly me = computed(() => {
    const o = this.origin();
    return o && this.frame() ? this.project(o) : null;
  });
}
