import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type * as MapLibre from 'maplibre-gl';
import type { LatLng, PlaceSummary } from '../core/api/rush-api.types';
import { LEVELS, LEVEL_KEYS, NO_DATA_COLOR, levelColor, shortName } from '../core/ui/crowd';

const ACCENT = '#da0f27';
/** Partenaire RUsh sans code actif : réduction étudiante sur place. */
const PARTNER = '#F5A623';

/**
 * Style de carte maison : uniquement les rues (et l'eau, très discrète) sur le fond noir du site.
 * Tuiles vectorielles OpenFreeMap (données OpenStreetMap) : gratuites, sans clé d'API ni inscription.
 */
const MAP_STYLE: MapLibre.StyleSpecification = {
  version: 8,
  sources: {
    omt: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
      attribution:
        '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#0f0f10' } },
    { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': '#15161a' } },
    {
      id: 'paths',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: 15,
      filter: ['match', ['get', 'class'], ['path', 'track'], true, false],
      paint: { 'line-color': '#1f1f22', 'line-width': 1, 'line-dasharray': [2, 2] },
    },
    {
      id: 'minor',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      filter: ['match', ['get', 'class'], ['minor', 'service', 'pedestrian'], true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#26262a',
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 13, 0.6, 16, 4, 19, 16],
      },
    },
    {
      id: 'major',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], true, false],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#34343a',
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 1, 16, 7, 19, 26],
      },
    },
  ],
};

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Carte interactive aux couleurs du site : zoom, déplacement, point de référence et lieux.
 * - variant « crowd » : pastilles colorées selon l'affluence (RU / cafèts)
 * - variant « offer » : pastilles rouges + réduction pour les lieux avec un bon plan (Plans B)
 * MapLibre n'est chargé que dans le navigateur (WebGL, incompatible avec le SSR).
 */
@Component({
  selector: 'rh-mini-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="w-mapwrap">
      <div class="rh-map w-map" [class.lg]="size() === 'lg'">
        <div #mapEl class="rh-mapgl"></div>
        @if (zone()) { <span class="w-map-zone">{{ zone() }}</span> }
        @if (size() === 'lg') {
          <div class="rh-legend over">
            @if (origin()) { <span class="rh-leg"><span class="rh-leg-panda" aria-hidden="true">🐼</span>{{ meLabel() }}</span> }
            @for (l of legend(); track l.label) {
              <span class="rh-leg"><i [style.background]="l.color"></i>{{ l.label }}</span>
            }
          </div>
        }
        @if (ready()) {
          <div class="rh-map-ctrl">
            <button type="button" (click)="zoom(1)" title="Zoomer" aria-label="Zoomer">+</button>
            <button type="button" (click)="zoom(-1)" title="Dézoomer" aria-label="Dézoomer">−</button>
            <button type="button" class="sep" (click)="recenter()" title="Recentrer" aria-label="Recentrer la carte">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
                <circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
              </svg>
            </button>
          </div>
        }
      </div>
      @if (size() !== 'lg') {
        <div class="rh-legend">
          @for (l of legend(); track l.label) {
            <span class="rh-leg"><i [style.background]="l.color"></i>{{ l.label }}</span>
          }
          @if (origin()) { <span class="rh-leg"><span class="rh-leg-panda" aria-hidden="true">🐼</span>{{ meLabel() }}</span> }
        </div>
      }
    </div>
  `,
})
export class MiniMap {
  readonly places = input.required<PlaceSummary[]>();
  readonly origin = input<LatLng | null>(null);
  readonly zone = input('Autour du campus');
  readonly meLabel = input('Toi');
  readonly variant = input<'crowd' | 'offer'>('crowd');
  readonly size = input<'sm' | 'lg'>('sm');
  readonly hover = model<string | null>(null);
  readonly open = output<string>();

  protected readonly ready = signal(false);
  protected readonly legend = computed(() =>
    this.variant() === 'offer'
      ? [
          { color: ACCENT, label: 'Code promo dispo' },
          { color: PARTNER, label: 'Menu / réduc’ étudiante' },
          { color: NO_DATA_COLOR, label: 'Sans offre' },
        ]
      : LEVEL_KEYS.map((k) => ({ color: LEVELS[k].color, label: LEVELS[k].label })),
  );

  private readonly mapEl = viewChild.required<ElementRef<HTMLDivElement>>('mapEl');
  private gl: typeof MapLibre | null = null;
  private map: MapLibre.Map | null = null;
  private markers = new Map<string, MapLibre.Marker>();
  private me: MapLibre.Marker | null = null;
  /** On ne recadre que si les lieux / l'origine changent, pas à chaque rafraîchissement de l'affluence. */
  private framedKey = '';

  constructor() {
    const destroyRef = inject(DestroyRef);

    afterNextRender(async () => {
      const mod = await import('maplibre-gl');
      if (destroyRef.destroyed) return;
      // MapLibre est publié en UMD : selon le bundler, l'API est à la racine ou sous `default`.
      const gl = ((mod as unknown as { default?: typeof MapLibre }).default ?? mod) as typeof MapLibre;
      this.gl = gl;
      this.map = new gl.Map({
        container: this.mapEl().nativeElement,
        style: MAP_STYLE,
        center: [2.35, 48.85],
        zoom: 14,
        minZoom: 11,
        maxZoom: 19,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      });
      this.map.touchZoomRotate.disableRotation();
      const ro = new ResizeObserver(() => this.map?.resize());
      ro.observe(this.mapEl().nativeElement);
      destroyRef.onDestroy(() => ro.disconnect());
      this.ready.set(true);
    });

    destroyRef.onDestroy(() => {
      this.map?.remove();
      this.map = null;
    });

    effect(() => {
      const places = this.places();
      const origin = this.origin();
      const meLabel = this.meLabel();
      const variant = this.variant();
      if (!this.ready()) return;
      this.draw(places, origin, meLabel, variant);
    });

    // Survol liste ↔ carte.
    effect(() => {
      const h = this.hover();
      if (!this.ready()) return;
      for (const [id, m] of this.markers) m.getElement().classList.toggle('hov', id === h);
    });
  }

  private pin(p: PlaceSummary, variant: 'crowd' | 'offer') {
    if (variant === 'offer') {
      const deal = p.activeOffers > 0;
      const label = deal && p.bestDiscount ? `${shortName(p.name)} · ${p.bestDiscount}` : shortName(p.name);
      return { color: deal ? ACCENT : p.isPartner ? PARTNER : NO_DATA_COLOR, label };
    }
    return { color: levelColor(p.crowd.level), label: shortName(p.name) };
  }

  private draw(places: PlaceSummary[], origin: LatLng | null, meLabel: string, variant: 'crowd' | 'offer') {
    const gl = this.gl!;
    const map = this.map!;
    for (const m of this.markers.values()) m.remove();
    this.markers.clear();
    this.me?.remove();
    this.me = null;

    if (origin) {
      const el = document.createElement('div');
      el.className = 'rh-me';
      el.title = meLabel;
      // Petit easter egg : ta position (ou le campus) est un panda.
      el.textContent = '🐼';
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', meLabel);
      this.me = new gl.Marker({ element: el, anchor: 'center' }).setLngLat([origin.lng, origin.lat]).addTo(map);
    }

    for (const p of places) {
      const { color, label } = this.pin(p, variant);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'rh-mappin w-pin';
      // Carte chargée (> 20 lieux) : seuls les lieux avec bon plan gardent leur nom, les autres au survol.
      if (places.length > 20 && !(variant === 'offer' && (p.activeOffers > 0 || p.isPartner))) el.classList.add('quiet');
      el.style.color = color;
      el.setAttribute('aria-label', p.name);
      el.innerHTML = `<span class="rh-mappin-lbl">${escapeHtml(label)}</span><span class="rh-mappin-dot" style="background:${color}"></span>`;
      el.classList.toggle('hov', this.hover() === p.id);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.open.emit(p.id);
      });
      el.addEventListener('mouseenter', () => this.hover.set(p.id));
      el.addEventListener('mouseleave', () => this.hover.set(null));
      this.markers.set(p.id, new gl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.location.lng, p.location.lat]).addTo(map));
    }

    const key = JSON.stringify([origin, places.map((p) => p.id)]);
    if (key !== this.framedKey) {
      this.framedKey = key;
      this.recenter(false);
    }
  }

  protected zoom(delta: number) {
    if (delta > 0) this.map?.zoomIn();
    else this.map?.zoomOut();
  }

  /** Cadre la carte sur le point de référence + les lieux affichés. */
  protected recenter(animate = true) {
    const gl = this.gl;
    if (!gl || !this.map) return;
    const pts: [number, number][] = this.places().map((p) => [p.location.lng, p.location.lat]);
    const o = this.origin();
    if (o) pts.push([o.lng, o.lat]);
    if (!pts.length) return;
    if (pts.length === 1) {
      this.map.jumpTo({ center: pts[0], zoom: 16 });
      return;
    }
    const bounds = pts.reduce((b, p) => b.extend(p), new gl.LngLatBounds(pts[0], pts[0]));
    this.map.fitBounds(bounds, { padding: 64, maxZoom: 17, animate });
  }
}
