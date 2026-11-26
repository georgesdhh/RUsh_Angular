import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { CrowdLevel } from '../core/api/rush-api.types';
import { LEVELS } from '../core/ui/crowd';

/** Pastille « Tranquille / Ça se remplit / Blindé » (pulsation quand c'est blindé). */
@Component({
  selector: 'rh-crowd-pill',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (info(); as l) {
      <span class="rh-pill" [style.color]="l.color" [style.background]="l.color + '1f'">
        <span class="rh-dot" [class.ping]="pulse() && level() === 'red'" [style.background]="l.color" [style.color]="l.color"></span>
        {{ l.label }}
      </span>
    } @else {
      <span class="rh-pill none"><span class="rh-dot" style="background: currentColor"></span>Pas de signalement</span>
    }
  `,
})
export class CrowdPill {
  readonly level = input<CrowdLevel | null | undefined>(null);
  readonly pulse = input(false);
  protected readonly info = computed(() => {
    const l = this.level();
    return l ? LEVELS[l] : null;
  });
}
