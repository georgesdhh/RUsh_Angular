import { Injectable, PLATFORM_ID, effect, inject, signal, untracked } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { RushApiService } from '../api/rush-api.service';
import type { AppNotification } from '../api/rush-api.types';
import { ToastService } from '../ui/toast.service';
import { SessionStore } from './session.store';

/**
 * Notifications de l'utilisateur (statut étudiant validé, Premium activé, code acheté…).
 * Relève l'API toutes les 20 s (5 s pendant qu'un justificatif est en cours de validation),
 * affiche un toast + une notification système pour chaque nouvelle notification.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsStore {
  private readonly api = inject(RushApiService);
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly items = signal<AppNotification[]>([]);
  readonly unread = signal(0);
  private known = new Set<string>();
  private primed = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    if (!this.isBrowser) return;
    effect(() => {
      const uid = this.session.auth.userId();
      untracked(() => {
        clearTimeout(this.timer);
        this.items.set([]);
        this.unread.set(0);
        this.known.clear();
        this.primed = false;
        if (uid) void this.tick();
      });
    });
  }

  private async tick(): Promise<void> {
    await this.refresh();
    if (this.session.profile()?.studentStatus === 'pending') {
      const p = await this.session.refresh();
      if (p?.studentStatus === 'verified' && !this.items().some((n) => n.kind === 'student_verified' && !n.read)) {
        this.toast.show('Statut étudiant validé 🎓 Tu peux signaler et gagner des points !', 'ok', 5000);
      }
    }
    const pending = this.session.profile()?.studentStatus === 'pending';
    if (this.session.auth.isLoggedIn()) this.timer = setTimeout(() => void this.tick(), pending ? 5_000 : 20_000);
  }

  async refresh(): Promise<void> {
    try {
      const res = await firstValueFrom(this.api.notifications());
      const fresh = res.items.filter((n) => !n.read && !this.known.has(n.id));
      res.items.forEach((n) => this.known.add(n.id));
      this.items.set(res.items);
      this.unread.set(res.unreadCount);
      // Au premier chargement on n'affiche pas de toast pour l'historique, sauf ce qui vient d'arriver (< 2 min).
      const recent = this.primed ? fresh : fresh.filter((n) => Date.now() - new Date(n.createdAt).getTime() < 120_000);
      this.primed = true;
      if (recent.length) this.announce(recent);
    } catch {
      // API indisponible ou migration pas encore appliquée : on réessaiera au prochain tour.
    }
  }

  private announce(list: AppNotification[]): void {
    const latest = list[0];
    this.toast.show(latest.title, 'ok', 5000);
    if (list.some((n) => n.kind === 'student_verified' || n.kind === 'student_rejected' || n.kind === 'premium_activated')) {
      void this.session.refresh();
    }
    if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      for (const n of list.slice(0, 3)) {
        const sys = new Notification(n.title, { body: n.body ?? undefined, icon: '/favicon.ico', tag: n.id });
        sys.onclick = () => {
          window.focus();
          if (n.link) void this.router.navigateByUrl(n.link);
        };
      }
    }
  }

  /** À appeler sur un clic (les navigateurs exigent un geste de l'utilisateur). */
  askPermission(): void {
    if (this.isBrowser && 'Notification' in window && Notification.permission === 'default') {
      void Notification.requestPermission();
    }
  }

  async markAllRead(): Promise<void> {
    if (!this.unread()) return;
    this.unread.set(0);
    this.items.update((list) => list.map((n) => ({ ...n, read: true })));
    await firstValueFrom(this.api.markNotificationsRead()).catch(() => undefined);
  }

  /** Accélère la prochaine relève (ex. juste après l'envoi d'un justificatif). */
  poke(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), 1_000);
  }
}
