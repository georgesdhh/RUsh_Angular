import { Injectable, signal } from '@angular/core';
import type { ServiceMode } from '../ui/hours';

/** Choix « Maintenant / Midi / Soir » de l'écran Où manger, partagé avec la fiche d'un lieu. */
@Injectable({ providedIn: 'root' })
export class ServiceModeStore {
  readonly mode = signal<ServiceMode>('now');
}
