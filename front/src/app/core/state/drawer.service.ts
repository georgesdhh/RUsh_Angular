import { Injectable, signal } from '@angular/core';

/** Fiche établissement ouverte dans le tiroir de droite (null = fermé). */
@Injectable({ providedIn: 'root' })
export class DrawerService {
  readonly placeId = signal<string | null>(null);
  open(id: string): void {
    this.placeId.set(id);
  }
  close(): void {
    this.placeId.set(null);
  }
}
