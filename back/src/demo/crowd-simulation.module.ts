import { Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { HoursRow, inRanges, parisNow, rangesFor } from '../common/utils/hours';
import type { EnvironmentVariables } from '../config/env.validation';
import { SupabaseService } from '../supabase/supabase.service';

/**
 * SIMULATION D'AFFLUENCE (démo / tests uniquement, CROWD_SIMULATION=true).
 *
 * Un compte « Simulation RUsh » (rôle partner : absent du classement, ne gagne pas de points)
 * envoie toutes les 5 minutes un signalement fictif pour chaque RU / cafèt' OUVERT, selon une courbe
 * réaliste (rush de midi, etc.). Au premier démarrage, 7 jours d'historique sont générés
 * pour que les courbes « meilleur créneau » aient des données.
 * Les signalements simulés sont signés « Simulation RUsh » : ils ne se font pas passer pour de vrais étudiants.
 */
const BOT_EMAIL = 'simulation@rush.app';
const BOT_NAME = 'Simulation RUsh';
const TICK_MS = 5 * 60_000;
const HISTORY_DAYS = 7; // jours d’historique simulé

interface SimPlace {
  id: string;
  kind: 'ru' | 'cafet';
}

const gauss = (x: number, mu: number, sigma: number) => Math.exp(-((x - mu) ** 2) / (2 * sigma ** 2));

/** Hash stable 0..1 (chaque lieu garde son « caractère » : certains RU sont toujours pleins). */
function seed(id: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

/** Occupation typique (0-100) selon l'heure décimale (heure de Paris) et le type de lieu. */
export function typicalOccupancy(kind: 'ru' | 'cafet', hour: number): number {
  if (kind === 'ru') {
    return 8 + 82 * gauss(hour, 12.4, 0.75) + 40 * gauss(hour, 19.1, 0.6);
  }
  return 10 + 45 * gauss(hour, 10, 0.8) + 65 * gauss(hour, 12.6, 0.9) + 35 * gauss(hour, 16, 1);
}

function parisHour(d: Date): number {
  const parts = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(d)
    .split(':')
    .map(Number);
  return parts[0] + parts[1] / 60;
}

@Injectable()
export class CrowdSimulationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('CrowdSimulation');
  private timer: ReturnType<typeof setInterval> | undefined;
  private botId: string | null = null;
  private places: SimPlace[] = [];
  private hours = new Map<string, HoursRow[]>();

  constructor(
    private readonly supabase: SupabaseService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  onModuleInit() {
    if (!this.config.get('CROWD_SIMULATION', { infer: true }) || process.env.NODE_ENV === 'test') return;
    void this.start();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async start() {
    try {
      this.botId = await this.ensureBot();
      const { data, error } = await this.supabase.admin
        .from('places')
        .select('id, kind')
        .in('kind', ['ru', 'cafet'])
        .eq('is_active', true)
        .limit(2000)
        .returns<SimPlace[]>();
      if (error) throw new Error(error.message);
      this.places = data ?? [];
      const { data: hours } = await this.supabase.admin
        .from('place_opening_hours')
        .select('place_id, weekday, opens_at, closes_at')
        .in('place_id', this.places.map((p) => p.id))
        .limit(10000)
        .returns<HoursRow[]>();
      for (const h of hours ?? []) this.hours.set(h.place_id, [...(this.hours.get(h.place_id) ?? []), h]);
      this.logger.warn(`Simulation d'affluence ACTIVE sur ${this.places.length} RU/cafèts (désactiver : CROWD_SIMULATION=false)`);
      await this.backfillIfNeeded();
      await this.tick();
      this.timer = setInterval(() => void this.tick(), TICK_MS);
      this.timer.unref?.();
    } catch (e) {
      this.logger.error(`Simulation impossible : ${(e as Error).message}`);
    }
  }

  /** Crée (une fois) le compte technique qui signe les signalements simulés. */
  private async ensureBot(): Promise<string> {
    const db = this.supabase.admin;
    const { data: list } = await db.auth.admin.listUsers({ perPage: 1000 });
    let user = list?.users.find((u) => u.email === BOT_EMAIL);
    if (!user) {
      const { data, error } = await db.auth.admin.createUser({
        email: BOT_EMAIL,
        password: randomBytes(24).toString('base64url'), // personne ne s'y connecte
        email_confirm: true,
        user_metadata: { display_name: BOT_NAME },
      });
      if (error || !data.user) throw new Error(error?.message ?? 'création du compte simulation');
      user = data.user;
    }
    await db.from('profiles').upsert({ id: user.id, display_name: BOT_NAME, role: 'partner', student_status: 'verified' });
    return user.id;
  }

  /** Ouvert à cette date ? (horaires réels ; à défaut RU 11h30-14h, cafèt' 8h-17h en semaine) */
  private isOpen(p: SimPlace, at: Date): boolean {
    const { weekday, minutes } = parisNow(at);
    const known = this.hours.get(p.id);
    if (known?.length) return inRanges(rangesFor(known, weekday), minutes);
    if (weekday > 5) return false;
    return p.kind === 'ru' ? minutes >= 690 && minutes < 840 : minutes >= 480 && minutes < 1020;
  }

  /** Occupation simulée : courbe typique × caractère du lieu + bruit. */
  private occupancy(p: SimPlace, at: Date): number {
    const hour = parisHour(at);
    const character = 0.4 + seed(p.id) * 0.9; // 0.4 → 1.3
    const noise = (Math.random() - 0.5) * 18;
    return Math.round(Math.min(98, Math.max(3, typicalOccupancy(p.kind, hour) * character + noise)));
  }

  private row(p: SimPlace, at: Date) {
    const occ = this.occupancy(p, at);
    return {
      place_id: p.id,
      user_id: this.botId,
      occupancy: occ,
      level: occ < 40 ? 1 : occ < 75 ? 2 : 3,
      wait_minutes: Math.round((occ / 100) ** 1.6 * 28),
      created_at: at.toISOString(),
    };
  }

  private async insert(rows: ReturnType<CrowdSimulationService['row']>[]) {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await this.supabase.admin.from('crowd_reports').insert(rows.slice(i, i + 500));
      if (error) throw new Error(error.message);
    }
  }

  /** Un signalement « maintenant » par lieu (le trigger met à jour l'affluence en direct). */
  async tick() {
    if (!this.botId || !this.places.length) return;
    try {
      // Uniquement les lieux ouverts en ce moment : un RU fermé n'a pas d'affluence.
      const now = new Date();
      const open = this.places.filter((p) => this.isOpen(p, now));
      if (open.length) await this.insert(open.map((p) => this.row(p, new Date(now.getTime() - Math.random() * 90_000))));
    } catch (e) {
      this.logger.warn(`Tick de simulation raté : ${(e as Error).message}`);
    }
  }

  /** 7 jours d'historique (7h-21h, toutes les 30 min) pour les courbes « meilleur créneau ». */
  private async backfillIfNeeded() {
    const since = new Date(Date.now() - 2 * 24 * 3600_000).toISOString();
    const { count } = await this.supabase.admin
      .from('crowd_reports')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', this.botId)
      .lt('created_at', since);
    if ((count ?? 0) > 0) return;

    this.logger.log(`Génération de ${HISTORY_DAYS} jours d'historique simulé (heures d'ouverture uniquement)…`);
    const rows: ReturnType<CrowdSimulationService['row']>[] = [];
    const now = Date.now();
    const start = now - HISTORY_DAYS * 24 * 3600_000;
    // Un point toutes les 30 min, seulement quand le lieu est ouvert.
    for (let t = start - (start % (30 * 60_000)); t < now - 3600_000; t += 30 * 60_000) {
      const at = new Date(t + Math.random() * 20 * 60_000);
      for (const p of this.places) if (this.isOpen(p, at)) rows.push(this.row(p, at));
    }
    await this.insert(rows);
    this.logger.log(`${rows.length} signalements historiques simulés ajoutés`);
  }
}

@Module({
  providers: [CrowdSimulationService],
})
export class CrowdSimulationModule {}
