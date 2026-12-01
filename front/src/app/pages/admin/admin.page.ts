import { ChangeDetectionStrategy, Component, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { RushApiService } from '../../core/api/rush-api.service';
import type { AdminVerification, IssueCategory, IssueStatus, PlaceIssue, Profile, Role, StudentStatus } from '../../core/api/rush-api.types';
import { DrawerService } from '../../core/state/drawer.service';
import { SessionStore } from '../../core/state/session.store';
import { ToastService } from '../../core/ui/toast.service';

type VStatus = 'pending' | 'approved' | 'rejected';

const ISSUE_LABELS: Record<IssueCategory, string> = {
  menu: '🍽️ Menu',
  hours: '🕒 Horaires',
  closure: '🚫 Fermeture exceptionnelle',
  strike: '✊ Grève',
  other: '💬 Autre',
};
const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  open: 'À traiter',
  confirmed: 'Confirmés',
  resolved: 'Corrigés',
  rejected: 'Rejetés',
};

const STATUS_LABELS: Record<StudentStatus, string> = {
  unverified: 'Non vérifié',
  pending: 'En attente',
  verified: 'Vérifié',
  rejected: 'Refusé',
};

/** Espace admin : validation des certificats de scolarité / cartes étudiantes + gestion des comptes. */
@Component({
  selector: 'rh-admin-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    <div class="w-hero" style="margin-bottom: 24px">
      <h1 class="w-h1">Espace <em>admin</em></h1>
      <p class="w-sub">Valide les justificatifs étudiants (certificat de scolarité, carte étudiante) et gère les comptes.</p>
    </div>

    <div class="rh-card" style="display: flex; justify-content: space-between; align-items: center; gap: 14px; flex-wrap: wrap; margin-bottom: 18px">
      <div>
        <b>Menus des restos U</b>
        <div class="w-hint">Importés automatiquement du CROUS (Paris, Versailles, Créteil) toutes les 6 h, jusqu’à J+14.</div>
        @if (menuImport(); as r) { <div class="w-hint" style="margin-top: 4px">{{ r }}</div> }
      </div>
      <button class="w-btn sm" type="button" [disabled]="importing()" (click)="importMenus()">
        {{ importing() ? 'Import en cours…' : 'Mettre à jour maintenant' }}
      </button>
    </div>

    <div class="w-seg" style="width: fit-content; margin-bottom: 18px">
      <button type="button" [class.on]="tab() === 'verif'" (click)="tab.set('verif')">Justificatifs</button>
      <button type="button" [class.on]="tab() === 'issues'" (click)="loadIssues()">Erreurs signalées</button>
      <button type="button" [class.on]="tab() === 'users'" (click)="openUsers()">Utilisateurs</button>
    </div>

    @if (tab() === 'issues') {
      <div class="w-seg sm" style="width: fit-content; margin-bottom: 14px">
        @for (s of issueStatuses; track s[0]) {
          <button type="button" [class.on]="iStatus() === s[0]" (click)="loadIssues(s[0])">{{ s[1] }}</button>
        }
      </div>
      <p class="w-hint" style="margin: -4px 0 14px">
        Une fermeture ou une grève <b>confirmée</b> s’affiche en rouge sur la fiche du lieu jusqu’à minuit ; tant qu’elle n’est pas traitée, elle s’affiche « à vérifier ».
      </p>
      @if (loading()) {
        <div class="w-skel"></div>
      } @else {
        <div class="w-stack">
          @for (i of issues(); track i.id) {
            <div class="rh-card" style="display: flex; flex-direction: column; gap: 10px">
              <div style="display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap">
                <div>
                  <b style="font-size: 16px">{{ issueLabels[i.category] }}</b>
                  <span class="w-hint"> · </span>
                  <button class="w-linkbtn" type="button" (click)="drawer.open(i.placeId)">{{ i.placeName ?? 'Lieu supprimé' }}</button>
                  <div class="w-hint">par {{ i.author ?? 'compte supprimé' }} · {{ date(i.createdAt) }}</div>
                </div>
              </div>
              @if (i.message) { <p style="margin: 0; font-size: 14.5px; white-space: pre-line">« {{ i.message }} »</p> }
              @if (i.status === 'open') {
                <input class="w-input" placeholder="Note interne (optionnel)" maxlength="500"
                  [ngModel]="notes()[i.id] ?? ''" (ngModelChange)="setNote(i.id, $event)" />
                <div style="display: flex; gap: 10px; flex-wrap: wrap">
                  @if (i.category === 'closure' || i.category === 'strike') {
                    <button class="w-btn sm" type="button" [disabled]="busy() === i.id" (click)="handleIssue(i, 'confirmed')">✓ Confirmer (bandeau sur la fiche)</button>
                  }
                  <button class="w-btn sm" [class.ghost]="i.category === 'closure' || i.category === 'strike'" type="button" [disabled]="busy() === i.id" (click)="handleIssue(i, 'resolved')">✓ Corrigé</button>
                  <button class="w-btn sm ghost" type="button" [disabled]="busy() === i.id" (click)="handleIssue(i, 'rejected')">✕ Rejeter</button>
                </div>
              } @else {
                <div style="display: flex; justify-content: space-between; gap: 10px; align-items: center; flex-wrap: wrap">
                  <p class="w-hint" style="margin: 0">
                    {{ issueStatusLabels[i.status] }}{{ i.handledAt ? ' le ' + date(i.handledAt) : '' }}{{ i.adminNote ? ' · ' + i.adminNote : '' }}
                  </p>
                  <button class="w-btn sm ghost" type="button" [disabled]="busy() === i.id" (click)="handleIssue(i, 'open')">Ré-ouvrir</button>
                </div>
              }
            </div>
          } @empty {
            <div class="w-empty">Aucun signalement {{ issueStatusLabels[iStatus()].toLowerCase() }}.</div>
          }
        </div>
      }
    }

    @else if (tab() === 'verif') {
      <div class="w-seg sm" style="width: fit-content; margin-bottom: 14px">
        <button type="button" [class.on]="vStatus() === 'pending'" (click)="loadVerifs('pending')">À traiter</button>
        <button type="button" [class.on]="vStatus() === 'approved'" (click)="loadVerifs('approved')">Validés</button>
        <button type="button" [class.on]="vStatus() === 'rejected'" (click)="loadVerifs('rejected')">Refusés</button>
      </div>

      @if (loading()) {
        <div class="w-skel"></div>
      } @else {
        <div class="w-stack">
          @for (v of verifs(); track v.id) {
            <div class="rh-card" style="display: flex; flex-direction: column; gap: 10px">
              <div style="display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap">
                <div>
                  <b style="font-size: 16px">{{ v.userName || 'Sans nom' }}</b>
                  <div class="w-hint">{{ v.userEmail }} · envoyé le {{ date(v.createdAt) }}</div>
                </div>
                @if (v.documentUrl) {
                  <a class="w-btn sm ghost" [href]="v.documentUrl" target="_blank" rel="noopener">Voir le justificatif ↗</a>
                } @else if (v.method === 'email_domain') {
                  <span class="w-hint">Validé par email universitaire</span>
                }
              </div>
              @if (v.status === 'pending') {
                <input class="w-input" placeholder="Motif en cas de refus (optionnel, visible par l’étudiant)" maxlength="500"
                  [ngModel]="notes()[v.id] ?? ''" (ngModelChange)="setNote(v.id, $event)" />
                <div style="display: flex; gap: 10px; flex-wrap: wrap">
                  <button class="w-btn sm" type="button" [disabled]="busy() === v.id" (click)="review(v, 'approved')">✓ Valider l’étudiant</button>
                  <button class="w-btn sm ghost" type="button" [disabled]="busy() === v.id" (click)="review(v, 'rejected')">✕ Refuser</button>
                </div>
              } @else {
                <p class="w-hint">
                  {{ v.status === 'approved' ? 'Validé' : 'Refusé' }}{{ v.reviewedAt ? ' le ' + date(v.reviewedAt) : '' }}{{ v.note ? ' · ' + v.note : '' }}
                </p>
              }
            </div>
          } @empty {
            <div class="w-empty">Aucune demande {{ vStatus() === 'pending' ? 'en attente' : vStatus() === 'approved' ? 'validée' : 'refusée' }}.</div>
          }
        </div>
      }
    } @else {
      <form style="display: flex; gap: 10px; margin-bottom: 14px; flex-wrap: wrap" (ngSubmit)="loadUsers()">
        <input class="w-input" style="flex: 1; min-width: 200px" name="q" placeholder="Rechercher par nom ou pseudo"
          [ngModel]="q()" (ngModelChange)="q.set($event)" />
        <button class="w-btn" type="submit">Rechercher</button>
      </form>
      @if (loading()) {
        <div class="w-skel"></div>
      } @else {
        <div class="w-stack">
          @for (u of users(); track u.id) {
            <div class="rh-card" style="display: flex; flex-direction: column; gap: 10px">
              <div>
                <b style="font-size: 16px">{{ u.displayName || u.username || 'Sans nom' }}</b>
                @if (u.id === session.profile()?.id) { <span class="w-hint"> (toi)</span> }
                <div class="w-hint">
                  {{ u.email }} · {{ u.points }} pts
                  @if (u.pointsPending) { (+{{ u.pointsPending }} en attente) }
                  · {{ u.isPremium ? 'Premium' : 'Gratuit' }}
                </div>
              </div>
              <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: end">
                <label class="w-field" style="flex: 1; min-width: 150px">Statut étudiant
                  <select class="w-input" [ngModel]="u.studentStatus" (ngModelChange)="update(u, { studentStatus: $event })" [disabled]="busy() === u.id">
                    @for (s of statuses; track s[0]) { <option [value]="s[0]">{{ s[1] }}</option> }
                  </select>
                </label>
                <label class="w-field" style="flex: 1; min-width: 150px">Rôle
                  <select class="w-input" [ngModel]="u.role" (ngModelChange)="update(u, { role: $event })" [disabled]="busy() === u.id || u.id === session.profile()?.id">
                    <option value="student">Étudiant</option>
                    <option value="partner">Partenaire</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
                <button class="w-btn sm ghost" type="button" [disabled]="busy() === u.id" (click)="togglePremium(u)">
                  {{ u.isPremium ? 'Retirer Premium' : 'Offrir Premium 1 an' }}
                </button>
                @if (u.pointsPending) {
                  <button class="w-btn sm ghost" type="button" [disabled]="busy() === u.id" (click)="cancelPending(u)">
                    Annuler les {{ u.pointsPending }} pts en attente
                  </button>
                }
              </div>
            </div>
          } @empty {
            <div class="w-empty">Aucun utilisateur trouvé.</div>
          }
        </div>
      }
    }
  `,
})
export class AdminPage {
  private readonly api = inject(RushApiService);
  private readonly toast = inject(ToastService);
  protected readonly session = inject(SessionStore);

  protected readonly drawer = inject(DrawerService);
  protected readonly tab = signal<'verif' | 'issues' | 'users'>('verif');
  protected readonly iStatus = signal<IssueStatus>('open');
  protected readonly issues = signal<PlaceIssue[]>([]);
  protected readonly issueLabels = ISSUE_LABELS;
  protected readonly issueStatusLabels = ISSUE_STATUS_LABELS;
  protected readonly issueStatuses = Object.entries(ISSUE_STATUS_LABELS) as [IssueStatus, string][];
  protected readonly vStatus = signal<VStatus>('pending');
  protected readonly verifs = signal<AdminVerification[]>([]);
  protected readonly users = signal<Profile[]>([]);
  protected readonly notes = signal<Record<string, string>>({});
  protected readonly q = signal('');
  protected readonly loading = signal(false);
  protected readonly busy = signal<string | null>(null);
  protected readonly statuses = Object.entries(STATUS_LABELS) as [StudentStatus, string][];

  constructor() {
    if (isPlatformBrowser(inject(PLATFORM_ID))) void this.loadVerifs();
  }

  protected date(iso: string): string {
    return new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  protected setNote(id: string, value: string): void {
    this.notes.update((n) => ({ ...n, [id]: value }));
  }

  async loadIssues(status: IssueStatus = this.iStatus()): Promise<void> {
    this.tab.set('issues');
    this.iStatus.set(status);
    this.loading.set(true);
    try {
      const res = await firstValueFrom(this.api.adminIssues({ status, limit: 50 }));
      this.issues.set(res.data);
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async handleIssue(i: PlaceIssue, status: IssueStatus): Promise<void> {
    this.busy.set(i.id);
    try {
      const note = this.notes()[i.id]?.trim();
      await firstValueFrom(this.api.adminUpdateIssue(i.id, { status, ...(note ? { adminNote: note } : {}) }));
      this.issues.update((list) => list.filter((x) => x.id !== i.id));
      this.toast.show(status === 'open' ? 'Signalement ré-ouvert' : `Signalement : ${ISSUE_STATUS_LABELS[status].toLowerCase()}`);
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.busy.set(null);
    }
  }

  async loadVerifs(status: VStatus = this.vStatus()): Promise<void> {
    this.vStatus.set(status);
    this.loading.set(true);
    try {
      const res = await firstValueFrom(this.api.adminVerifications({ status, limit: 50 }));
      this.verifs.set(res.data);
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async review(v: AdminVerification, status: 'approved' | 'rejected'): Promise<void> {
    this.busy.set(v.id);
    try {
      const note = this.notes()[v.id]?.trim();
      await firstValueFrom(this.api.adminReviewVerification(v.id, { status, note: note || undefined }));
      this.toast.show(status === 'approved' ? `${v.userName ?? 'Étudiant'} est vérifié ✓` : 'Demande refusée');
      this.verifs.update((list) => list.filter((x) => x.id !== v.id));
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.busy.set(null);
    }
  }

  openUsers(): void {
    this.tab.set('users');
    if (!this.users().length) void this.loadUsers();
  }

  async loadUsers(): Promise<void> {
    this.loading.set(true);
    try {
      const res = await firstValueFrom(this.api.adminUsers({ q: this.q().trim() || undefined, limit: 50 }));
      this.users.set(res.data);
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async update(u: Profile, patch: { role?: Role; studentStatus?: StudentStatus; premiumUntil?: string | null }): Promise<void> {
    this.busy.set(u.id);
    try {
      const updated = await firstValueFrom(this.api.adminUpdateUser(u.id, patch));
      this.users.update((list) => list.map((x) => (x.id === u.id ? updated : x)));
      this.toast.show('Compte mis à jour');
      if (u.id === this.session.profile()?.id) void this.session.refresh();
    } catch (e) {
      this.toast.error(errorMessage(e));
      await this.loadUsers();
    } finally {
      this.busy.set(null);
    }
  }

  protected readonly importing = signal(false);
  protected readonly menuImport = signal<string | null>(null);

  async importMenus(): Promise<void> {
    this.importing.set(true);
    try {
      const r = await firstValueFrom(this.api.adminImportCrousMenus());
      const feeds = Object.entries(r.feeds)
        .map(([k, v]) => (v.error ? `${k} : indisponible` : `${k} : ${v.restos} restos`))
        .join(' · ');
      this.menuImport.set(`${r.written} menus importés (${feeds})${r.keptManual ? ` · ${r.keptManual} menus saisis à la main conservés` : ''}`);
      this.toast.show('Menus du CROUS mis à jour');
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.importing.set(false);
    }
  }

  /** Faux signalements : retire les points pas encore dépensables. */
  async cancelPending(u: Profile): Promise<void> {
    if (!confirm(`Annuler les ${u.pointsPending} points en attente de ce compte ?`)) return;
    this.busy.set(u.id);
    try {
      const res = await firstValueFrom(this.api.adminCancelPendingPoints(u.id));
      this.users.update((list) => list.map((x) => (x.id === u.id ? { ...x, points: res.balance, pointsPending: res.pending } : x)));
      this.toast.show(`${res.cancelled} pts annulés`);
    } catch (e) {
      this.toast.error(errorMessage(e));
    } finally {
      this.busy.set(null);
    }
  }

  togglePremium(u: Profile): Promise<void> {
    const inOneYear = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();
    return this.update(u, { premiumUntil: u.isPremium ? null : inOneYear });
  }
}
