import { Controller, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../common/auth/decorators';
import type { EnvironmentVariables } from '../config/env.validation';
import { SupabaseService } from '../supabase/supabase.service';
import { parseMenuFeed, summarize } from './crous-feed';

const FEED_URL = (crous: string) => `http://webservices-v2.crous-mobile.fr:8080/feed/${crous}/externe/menu.xml`;
/** On importe les menus d'aujourd'hui jusqu'à J+14. */
const DAYS_AHEAD = 14;
/** Pas plus d'un import toutes les 6 h (le flux pèse ~3 Mo, on reste discrets avec les serveurs du CROUS). */
const MIN_INTERVAL_MS = 6 * 3600_000;
const CHECK_EVERY_MS = 3600_000;

const parisDate = (offsetDays = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + offsetDays * 86400_000));

export interface CrousImportResult {
  skipped?: 'recent';
  feeds: Record<string, { menus: number; restos: number; error?: string }>;
  written: number;
  keptManual: number;
  unknownRestos: string[];
}

/**
 * Import automatique des menus des restos U depuis le flux public du CROUS.
 * - au démarrage du back puis toutes les heures, mais au plus une fois toutes les 6 h ;
 * - un admin peut forcer l'import (POST /admin/menus/import-crous) ;
 * - un menu saisi à la main (source « manual ») n'est jamais écrasé ;
 * - si le flux est indisponible, on garde simplement les menus déjà importés.
 */
@Injectable()
export class CrousMenusService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('MenusCROUS');
  private timer?: ReturnType<typeof setInterval>;
  private running: Promise<CrousImportResult> | null = null;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  onModuleInit() {
    if (!this.config.get('CROUS_MENUS_IMPORT', { infer: true }) || process.env.NODE_ENV === 'test') return;
    const tick = () => void this.run(false).catch((e: Error) => this.logger.error(`Import impossible : ${e.message}`));
    setTimeout(tick, 10_000).unref?.();
    this.timer = setInterval(tick, CHECK_EVERY_MS);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Lance l'import (une seule exécution à la fois). `force` ignore le délai de 6 h. */
  run(force: boolean): Promise<CrousImportResult> {
    this.running ??= this.doRun(force).finally(() => (this.running = null));
    return this.running;
  }

  private async lastImportAt(): Promise<number> {
    const { data } = await this.supabase.admin
      .from('menus')
      .select('updated_at')
      .eq('source', 'crous')
      .order('updated_at', { ascending: false })
      .limit(1)
      .returns<{ updated_at: string }[]>();
    return data?.[0] ? new Date(data[0].updated_at).getTime() : 0;
  }

  private async doRun(force: boolean): Promise<CrousImportResult> {
    const result: CrousImportResult = { feeds: {}, written: 0, keptManual: 0, unknownRestos: [] };
    if (!force && Date.now() - (await this.lastImportAt()) < MIN_INTERVAL_MS) return { ...result, skipped: 'recent' };

    const db = this.supabase.admin;
    const { data: places, error } = await db
      .from('places')
      .select('id, crous_id')
      .not('crous_id', 'is', null)
      .returns<{ id: string; crous_id: string }[]>();
    if (error) throw new Error(error.message);
    const placeBy = new Map((places ?? []).map((p) => [p.crous_id, p.id]));

    const from = parisDate();
    const to = parisDate(DAYS_AHEAD);
    const rows: { place_id: string; menu_date: string; services: unknown; starter: string | null; main: string | null; dessert: string | null }[] = [];
    const unknown = new Set<string>();

    for (const crous of this.config.get('CROUS_FEEDS', { infer: true }).split(',').map((s) => s.trim()).filter(Boolean)) {
      try {
        const res = await fetch(FEED_URL(crous), { signal: AbortSignal.timeout(60_000), headers: { 'User-Agent': 'RUsh/1.0 (menus RU)' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const menus = parseMenuFeed(await res.text(), from, to);
        let n = 0;
        for (const m of menus) {
          const placeId = placeBy.get(m.crousId);
          if (!placeId) {
            unknown.add(m.crousId);
            continue;
          }
          rows.push({ place_id: placeId, menu_date: m.date, services: m.services, ...summarize(m.services) });
          n++;
        }
        result.feeds[crous] = { menus: n, restos: new Set(menus.map((m) => m.crousId)).size };
      } catch (e) {
        result.feeds[crous] = { menus: 0, restos: 0, error: (e as Error).message };
        this.logger.warn(`Flux CROUS « ${crous} » indisponible : ${(e as Error).message}`);
      }
    }
    result.unknownRestos = [...unknown];

    // Les menus saisis à la main restent prioritaires.
    if (rows.length) {
      const { data: manual } = await db
        .from('menus')
        .select('place_id, menu_date')
        .eq('source', 'manual')
        .gte('menu_date', from)
        .lte('menu_date', to)
        .in('place_id', [...new Set(rows.map((r) => r.place_id))])
        .returns<{ place_id: string; menu_date: string }[]>();
      const keep = new Set((manual ?? []).map((m) => `${m.place_id}|${m.menu_date}`));
      const toWrite = rows.filter((r) => !keep.has(`${r.place_id}|${r.menu_date}`));
      result.keptManual = rows.length - toWrite.length;
      const now = new Date().toISOString();
      for (let i = 0; i < toWrite.length; i += 200) {
        const chunk = toWrite.slice(i, i + 200).map((r) => ({ ...r, source: 'crous', updated_at: now }));
        const { error: upErr } = await db.from('menus').upsert(chunk, { onConflict: 'place_id,menu_date' });
        if (upErr) throw new Error(upErr.message);
        result.written += chunk.length;
      }
    }

    const feeds = Object.entries(result.feeds)
      .map(([k, v]) => `${k} ${v.error ? `✗ (${v.error})` : `${v.menus} menus / ${v.restos} restos`}`)
      .join(', ');
    this.logger.log(`Menus CROUS importés : ${result.written} (${feeds})`);
    return result;
  }
}

@ApiTags('admin')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/menus')
export class CrousMenusController {
  constructor(private readonly menus: CrousMenusService) {}

  /** Force l'import des menus du CROUS (aujourd'hui → J+14), sans attendre le prochain passage automatique. */
  @Post('import-crous')
  importCrous() {
    return this.menus.run(true);
  }
}

@Module({
  controllers: [CrousMenusController],
  providers: [CrousMenusService],
})
export class CrousMenusModule {}
