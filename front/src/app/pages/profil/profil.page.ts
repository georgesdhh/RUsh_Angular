import { ChangeDetectionStrategy, Component, DestroyRef, PLATFORM_ID, computed, effect, inject, signal, untracked } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { RushApiService } from '../../core/api/rush-api.service';
import type { Campus, Diet, Leaderboard, MeStats, StudentVerificationStatus } from '../../core/api/rush-api.types';
import { LocationService } from '../../core/geo/location.service';
import { NotificationsStore } from '../../core/state/notifications.store';
import { SessionStore } from '../../core/state/session.store';
import { DIET_LABELS } from '../../core/ui/crowd';
import { ToastService } from '../../core/ui/toast.service';
import { Icon } from '../../shared/icon';

const NEXT_LEVEL_NAMES: Record<number, string> = { 100: 'Éclaireur', 200: 'Habitué', 500: 'Pro du RU', 1000: 'Légende' };

/** Écran « Profil » : niveau, stats, Pass Premium, classement + réglages et vérification étudiante. */
@Component({
  selector: 'rh-profil-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Icon, RouterLink],
  templateUrl: './profil.page.html',
})
export class ProfilPage {
  private readonly api = inject(RushApiService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly location = inject(LocationService);
  protected readonly session = inject(SessionStore);
  private readonly notifs = inject(NotificationsStore);
  private readonly now = signal(Date.now());

  protected readonly stats = signal<MeStats | null>(null);
  protected readonly board = signal<Leaderboard | null>(null);
  protected readonly period = signal<'week' | 'month' | 'all'>('week');
  protected readonly verification = signal<StudentVerificationStatus | null>(null);
  protected readonly campuses = signal<Campus[]>([]);
  protected readonly uploading = signal(false);
  protected readonly saving = signal(false);

  // Réglages (formulaire)
  protected readonly displayName = signal('');
  protected readonly campusId = signal('');
  protected readonly diets = signal<Diet[]>([]);
  protected readonly dietOptions = Object.entries(DIET_LABELS) as [Diet, string][];

  protected readonly profile = this.session.profile;
  protected readonly nextName = computed(() => {
    const next = this.profile()?.level.nextAt;
    return next ? (NEXT_LEVEL_NAMES[next] ?? `${next} pts`) : null;
  });
  protected readonly campusName = computed(() => this.campuses().find((c) => c.id === this.profile()?.campusId)?.name ?? null);
  /** Secondes restantes avant la validation automatique du justificatif (null si pas de validation auto). */
  protected readonly secondsLeft = computed(() => {
    const at = this.verification()?.autoVerifyAt;
    return at ? Math.max(0, Math.ceil((new Date(at).getTime() - this.now()) / 1000)) : null;
  });
  protected readonly premiumUntil = computed(() => {
    const d = this.profile()?.premiumUntil;
    return d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
  });

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    void this.loadSide();
    const tick = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
    // Quand le statut passe à « vérifié » (notification reçue), on recharge la carte de vérification.
    effect(() => {
      const status = this.profile()?.studentStatus;
      untracked(() => {
        if (status && status !== this.verification()?.studentStatus) {
          void firstValueFrom(this.api.studentVerification()).then((v) => this.verification.set(v)).catch(() => undefined);
        }
      });
    });
    // Pré-remplit le formulaire quand le profil arrive.
    effect(() => {
      const p = this.profile();
      if (!p) return;
      untracked(() => {
        this.displayName.set(p.displayName ?? '');
        this.campusId.set(p.campusId ?? '');
        this.diets.set([...p.diets]);
      });
    });
  }

  private async loadSide(): Promise<void> {
    await this.session.refresh();
    const [stats, verification, campuses] = await Promise.all([
      firstValueFrom(this.api.myStats()).catch(() => null),
      firstValueFrom(this.api.studentVerification()).catch(() => null),
      this.location.campuses().catch(() => [] as Campus[]),
    ]);
    this.stats.set(stats);
    this.verification.set(verification);
    this.campuses.set(campuses);
    await this.loadBoard();
  }

  async loadBoard(period = this.period()): Promise<void> {
    this.period.set(period);
    const campusId = this.profile()?.campusId ?? undefined;
    this.board.set(await firstValueFrom(this.api.leaderboard({ period, campusId, limit: 10 })).catch(() => null));
  }

  toggleDiet(d: Diet): void {
    this.diets.update((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]));
  }

  async save(): Promise<void> {
    this.saving.set(true);
    try {
      const p = await firstValueFrom(
        this.api.updateMe({
          displayName: this.displayName().trim() || undefined,
          campusId: this.campusId() || undefined,
          diets: this.diets(),
        }),
      );
      this.session.profile.set(p);
      this.toast.show('Profil enregistré');
      await this.loadBoard();
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }

  async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      this.toast.error('Fichier trop lourd (5 Mo maximum).');
      return;
    }
    this.notifs.askPermission();
    this.uploading.set(true);
    try {
      await firstValueFrom(this.api.submitStudentProof(file));
      this.toast.show('Justificatif envoyé ! Validation automatique dans 1 minute.');
      this.notifs.poke();
      await this.session.refresh();
      this.verification.set(await firstValueFrom(this.api.studentVerification()).catch(() => null));
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.uploading.set(false);
    }
  }

  async logout(): Promise<void> {
    this.session.error.set(null);
    await this.session.auth.signOut();
    this.toast.show('À bientôt !');
    void this.router.navigate(['/connexion']);
  }
}
