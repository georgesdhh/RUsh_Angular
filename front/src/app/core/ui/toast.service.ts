import { Injectable, signal } from '@angular/core';

export interface Toast {
  text: string;
  kind: 'ok' | 'err';
}

/** Petit message en bas de l'écran (« Merci ! +5 pts »), comme dans la maquette. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly current = signal<Toast | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;

  show(text: string, kind: Toast['kind'] = 'ok', ms = 2600): void {
    this.current.set({ text, kind });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.current.set(null), ms);
  }

  error(text: string): void {
    this.show(text, 'err', 4200);
  }
}
