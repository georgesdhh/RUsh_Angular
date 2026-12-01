import { Controller, Get, Injectable, Logger, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsLatitude, IsLongitude, IsUUID } from 'class-validator';
import { Public } from '../common/auth/decorators';
import { unwrap } from '../common/errors/supabase-error.mapper';
import { toArray } from '../common/utils/transforms';
import { SupabaseService } from '../supabase/supabase.service';

/**
 * Temps de trajet RÉELS (calcul d'itinéraire sur le réseau de rues OpenStreetMap) via le serveur public
 * Valhalla de FOSSGIS (gratuit, sans clé, usage raisonnable). Si le service ne répond pas,
 * on renvoie l'estimation à vol d'oiseau. La position de départ est arrondie à ~100 m avant envoi.
 * Les transports en commun ne sont pas calculés ici : le front ouvre Google Maps / Citymapper.
 */
const VALHALLA = 'https://valhalla1.openstreetmap.de/sources_to_targets';
const CACHE_TTL_MS = 15 * 60_000;
const TIMEOUT_MS = 6000;

export class TravelQueryDto {
  @Type(() => Number)
  @IsLatitude()
  lat: number;

  @Type(() => Number)
  @IsLongitude()
  lng: number;

  /** Identifiants des lieux (séparés par des virgules, 50 max) */
  @Transform(toArray)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true })
  ids: string[];
}

export interface TravelTime {
  walkMinutes: number;
  walkMeters: number;
  bikeMinutes: number | null;
  /** valhalla = itinéraire réel ; estimate = vol d'oiseau × 1,3 */
  source: 'valhalla' | 'estimate';
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(h));
}

@Injectable()
export class TravelService {
  private readonly logger = new Logger('Travel');
  private readonly cache = new Map<string, { at: number; value: TravelTime }>();

  constructor(private readonly supabase: SupabaseService) {}

  private async matrix(origin: { lat: number; lng: number }, targets: { lat: number; lng: number }[], costing: string) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(VALHALLA, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'RUsh-student-project/1.0' },
        body: JSON.stringify({
          sources: [{ lat: origin.lat, lon: origin.lng }],
          targets: targets.map((t) => ({ lat: t.lat, lon: t.lng })),
          costing,
        }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { sources_to_targets: { time: number | null; distance: number | null }[][] };
      return json.sources_to_targets[0];
    } finally {
      clearTimeout(timer);
    }
  }

  async times(q: TravelQueryDto): Promise<Record<string, TravelTime>> {
    const origin = { lat: round3(q.lat), lng: round3(q.lng) };
    const key = (id: string) => `${origin.lat},${origin.lng}:${id}`;
    const out: Record<string, TravelTime> = {};
    const missing = q.ids.filter((id) => {
      const hit = this.cache.get(key(id));
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
        out[id] = hit.value;
        return false;
      }
      return true;
    });
    if (!missing.length) return out;

    const { data, error } = await this.supabase.admin.from('places').select('id, lat, lng').in('id', missing);
    const places = unwrap({ data, error }) as { id: string; lat: number; lng: number }[];
    if (!places.length) return out;

    const [walk, bike] = await Promise.all([
      this.matrix(origin, places, 'pedestrian').catch((e: Error) => {
        this.logger.warn(`Itinéraires à pied indisponibles (${e.message}) : estimation à vol d'oiseau`);
        return null;
      }),
      this.matrix(origin, places, 'bicycle').catch(() => null),
    ]);

    places.forEach((p, i) => {
      const w = walk?.[i];
      const b = bike?.[i];
      let value: TravelTime;
      if (w?.time != null && w.distance != null) {
        value = {
          walkMinutes: Math.max(1, Math.round(w.time / 60)),
          walkMeters: Math.round(w.distance * 1000),
          bikeMinutes: b?.time != null ? Math.max(1, Math.round(b.time / 60)) : null,
          source: 'valhalla',
        };
        this.cache.set(key(p.id), { at: Date.now(), value });
      } else {
        // Repli : distance à vol d'oiseau × 1,3 (détours), 4,8 km/h à pied, 15 km/h à vélo
        const m = haversineM(origin, p) * 1.3;
        value = { walkMinutes: Math.max(1, Math.round(m / 80)), walkMeters: Math.round(m), bikeMinutes: Math.max(1, Math.round(m / 250)), source: 'estimate' };
      }
      out[p.id] = value;
    });
    return out;
  }
}

@ApiTags('travel')
@Controller('travel')
export class TravelController {
  constructor(private readonly travel: TravelService) {}

  /** Temps de trajet à pied / à vélo depuis une position vers une liste de lieux (itinéraire réel si disponible). */
  @Public()
  @Get()
  times(@Query() q: TravelQueryDto) {
    return this.travel.times(q);
  }
}

@Module({
  controllers: [TravelController],
  providers: [TravelService],
})
export class TravelModule {}
