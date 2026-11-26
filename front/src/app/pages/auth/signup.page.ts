import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { authErrorMessage, AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/ui/toast.service';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'rh-signup-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="w-auth">
      <div class="w-hero">
        <h1 class="w-h1">Rejoins <em>RUsh</em></h1>
        <p class="w-sub">Moins d’attente, plus de pause. Gratuit pour tous les étudiants.</p>
      </div>
      @if (done()) {
        <div class="rh-card w-form">
          <p class="w-ok">Compte créé ! Clique sur le lien reçu à <b>{{ email() }}</b> pour l’activer, puis connecte-toi.</p>
          <a class="w-btn block" routerLink="/connexion">Aller à la connexion</a>
        </div>
      } @else {
        <form class="rh-card w-form" (ngSubmit)="submit()">
          <label class="w-field">Prénom
            <input class="w-input" name="displayName" maxlength="60" autocomplete="given-name" required
              [ngModel]="displayName()" (ngModelChange)="displayName.set($event)" />
          </label>
          <label class="w-field">Email universitaire
            <input class="w-input" type="email" name="email" autocomplete="email" required placeholder="prenom.nom@etu.universite.fr"
              [ngModel]="email()" (ngModelChange)="email.set($event)" />
          </label>
          <p class="w-hint">Avec l’email de ta fac, ton statut étudiant est vérifié automatiquement. Sinon, tu pourras envoyer ta carte étudiante depuis ton profil.</p>
          <label class="w-field">Mot de passe
            <input class="w-input" type="password" name="password" autocomplete="new-password" minlength="8" required
              [ngModel]="password()" (ngModelChange)="password.set($event)" />
          </label>
          <p class="w-hint">8 caractères minimum.</p>
          @if (error(); as e) { <p class="w-error">{{ e }}</p> }
          <button class="w-btn block" type="submit" [disabled]="busy()">{{ busy() ? 'Création…' : 'Créer mon compte' }}</button>
        </form>
        <p class="w-switch">Déjà inscrit ? <a routerLink="/connexion">Se connecter</a></p>
      }
    </div>
  `,
})
export class SignupPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly displayName = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly done = signal(false);

  async submit(): Promise<void> {
    this.error.set(null);
    const email = this.email().trim().toLowerCase();
    if (!this.displayName().trim()) return this.error.set('Indique ton prénom.');
    if (!EMAIL_RE.test(email)) return this.error.set('Adresse email invalide.');
    if (this.password().length < 8) return this.error.set('Le mot de passe doit faire au moins 8 caractères.');

    this.busy.set(true);
    const { data, error } = await this.auth.signUp(email, this.password(), this.displayName().trim(), `${location.origin}/connexion`);
    this.busy.set(false);
    if (error) return this.error.set(authErrorMessage(error.message));

    if (data.session) {
      // Confirmation d'email désactivée dans Supabase : on est connecté tout de suite.
      this.toast.show('Bienvenue sur RUsh ! ⚡');
      void this.router.navigate(['/profil']);
    } else {
      this.done.set(true);
    }
  }
}
