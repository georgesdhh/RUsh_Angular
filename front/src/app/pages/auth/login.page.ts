import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { authErrorMessage, AuthService } from '../../core/auth/auth.service';
import { ToastService } from '../../core/ui/toast.service';

@Component({
  selector: 'rh-login-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="w-auth">
      <div class="w-hero">
        <h1 class="w-h1">Content de te <em>revoir</em></h1>
        <p class="w-sub">Connecte-toi pour signaler la file, gagner des points et débloquer les bons plans.</p>
      </div>
      <form class="rh-card w-form" (ngSubmit)="submit()">
        <label class="w-field">Email
          <input class="w-input" type="email" name="email" autocomplete="email" required
            [ngModel]="email()" (ngModelChange)="email.set($event)" />
        </label>
        <label class="w-field">Mot de passe
          <input class="w-input" type="password" name="password" autocomplete="current-password" required
            [ngModel]="password()" (ngModelChange)="password.set($event)" />
        </label>
        @if (error(); as e) { <p class="w-error">{{ e }}</p> }
        @if (info(); as i) { <p class="w-ok">{{ i }}</p> }
        <button class="w-btn block" type="submit" [disabled]="busy()">{{ busy() ? 'Connexion…' : 'Se connecter' }}</button>
        <button class="w-linkbtn" type="button" style="align-self: center" (click)="forgot()">Mot de passe oublié ?</button>
      </form>
      <p class="w-switch">Pas encore de compte ? <a routerLink="/inscription">Créer un compte</a></p>
    </div>
  `,
})
export class LoginPage {
  /** Page d'origine (rempli par le guard). */
  readonly redirect = input<string>();

  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly info = signal<string | null>(null);

  async submit(): Promise<void> {
    this.error.set(null);
    this.info.set(null);
    if (!this.email().trim() || !this.password()) {
      this.error.set('Renseigne ton email et ton mot de passe.');
      return;
    }
    this.busy.set(true);
    const { error } = await this.auth.signIn(this.email().trim(), this.password());
    this.busy.set(false);
    if (error) {
      this.error.set(authErrorMessage(error.message));
      return;
    }
    this.toast.show('Connecté ! ⚡');
    const target = this.redirect();
    void this.router.navigateByUrl(target && target.startsWith('/') && !target.startsWith('//') ? target : '/');
  }

  async forgot(): Promise<void> {
    this.error.set(null);
    if (!this.email().trim()) {
      this.error.set('Écris d’abord ton email ci-dessus.');
      return;
    }
    const { error } = await this.auth.resetPassword(this.email().trim(), `${location.origin}/connexion`);
    if (error) this.error.set(authErrorMessage(error.message));
    else this.info.set('Si un compte existe, un email de réinitialisation vient d’être envoyé.');
  }
}
