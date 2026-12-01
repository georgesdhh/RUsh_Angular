import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/api/api-error';
import { RushApiService } from '../core/api/rush-api.service';
import { NotificationsStore } from '../core/state/notifications.store';
import { SessionStore } from '../core/state/session.store';
import { ToastService } from '../core/ui/toast.service';

/**
 * Encart affiché à la place d'une action réservée aux étudiants vérifiés
 * (signaler l'affluence, donner son avis…) : connexion, envoi du certificat ou validation en cours.
 */
@Component({
  selector: 'rh-verify-gate',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <div class="vg" [class.compact]="compact()">
      @if (!session.isLoggedIn()) {
        <span class="vg-ico">🔒</span>
        <div class="vg-txt">
          <b>Connecte-toi pour {{ action() }}</b>
          <span>Et gagne des points à échanger contre des codes promo.</span>
        </div>
        <a class="w-btn sm" routerLink="/connexion" (click)="navigated.emit()">Se connecter</a>
      } @else if (status() === 'pending') {
        <span class="vg-ico">⏳</span>
        <div class="vg-txt">
          <b>Vérification de ton statut étudiant en cours</b>
          <span>C’est l’affaire d’une minute : tu recevras une notification dès que c’est validé.</span>
        </div>
      } @else {
        <span class="vg-ico">🎓</span>
        <div class="vg-txt">
          <b>Vérifie ton statut étudiant pour {{ action() }}</b>
          <span>
            @if (status() === 'rejected') { Ton dernier justificatif a été refusé. }
            Envoie ton certificat de scolarité ou ta carte étudiante (photo ou PDF) : validé en 1 minute.
          </span>
        </div>
        <label class="w-btn sm" [style.opacity]="uploading() ? 0.6 : 1">
          {{ uploading() ? 'Envoi…' : 'Envoyer mon certificat' }}
          <input type="file" accept="image/jpeg,image/png,application/pdf" hidden [disabled]="uploading()" (change)="upload($event)" />
        </label>
      }
    </div>
  `,
})
export class VerifyGate {
  /** Fin de phrase : « pour signaler la file », « pour donner ton avis »… */
  readonly action = input('participer');
  readonly compact = input(false);
  readonly navigated = output<void>();

  protected readonly session = inject(SessionStore);
  private readonly api = inject(RushApiService);
  private readonly toast = inject(ToastService);
  private readonly notifs = inject(NotificationsStore);
  protected readonly uploading = signal(false);

  protected status() {
    return this.session.profile()?.studentStatus ?? 'unverified';
  }

  async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return this.toast.error('Fichier trop lourd (5 Mo maximum).');
    this.notifs.askPermission();
    this.uploading.set(true);
    try {
      await firstValueFrom(this.api.submitStudentProof(file));
      this.toast.show('Certificat envoyé ! Validation automatique dans 1 minute.');
      await this.session.refresh();
      this.notifs.poke();
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.uploading.set(false);
    }
  }
}
