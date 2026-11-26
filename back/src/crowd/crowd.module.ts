import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, Max, Min } from 'class-validator';
import type { AuthUser } from '../common/auth/auth.types';
import { CurrentUser, Public, VerifiedStudent } from '../common/auth/decorators';
import type { CrowdLevel } from '../common/utils/transforms';
import type { EnvironmentVariables } from '../config/env.validation';
import { crowdSnapshot } from '../places/place.mapper';
import { SupabaseService } from '../supabase/supabase.service';

const LEVEL_TO_INT: Record<CrowdLevel, number> = { green: 1, orange: 2, red: 3 };

export class CreateCrowdReportDto {
  /** green = Tranquille, orange = Ça se remplit, red = Blindé */
  @IsIn(['green', 'orange', 'red'])
  level: CrowdLevel;

  /** Attente estimée en minutes (optionnel) */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(120)
  waitMinutes?: number;

  /** Position de l'étudiant (anti-triche : doit être proche du lieu) */
  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lng?: number;
}

export class CrowdQueryDto {
  /** Jour de la courbe (1 = lundi … 7 = dimanche). Par défaut : aujourd'hui. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(7)
  weekday?: number;
}

interface SubmitResult {
  report_id: string;
  points_awarded: number;
  crowd: {
    occupancy: number | null;
    level: string | null;
    wait_minutes: number | null;
    report_count: number;
    last_report_at: string | null;
    last_reporter: string | null;
  };
}

@Injectable()
export class CrowdService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async report(user: AuthUser, placeId: string, dto: CreateCrowdReportDto) {
    const res = await this.supabase.rpc<SubmitResult>('submit_crowd_report', {
      p_user: user.id,
      p_place: placeId,
      p_level: LEVEL_TO_INT[dto.level],
      p_wait: dto.waitMinutes ?? null,
      p_lat: dto.lat ?? null,
      p_lng: dto.lng ?? null,
      p_require_location: this.config.get('CROWD_REQUIRE_LOCATION', { infer: true }),
      p_max_distance_m: this.config.get('CROWD_MAX_DISTANCE_M', { infer: true }),
      p_cooldown_minutes: this.config.get('CROWD_COOLDOWN_MINUTES', { infer: true }),
      p_points: this.config.get('POINTS_CROWD_REPORT', { infer: true }),
    });
    return {
      reportId: res.report_id,
      pointsAwarded: res.points_awarded,
      crowd: crowdSnapshot(res.crowd.occupancy, res.crowd.wait_minutes, res.crowd.last_report_at, {
        reportCount: res.crowd.report_count,
        lastReporter: res.crowd.last_reporter,
      }),
    };
  }

  async get(placeId: string, weekday?: number) {
    const [current, curve] = await Promise.all([
      this.supabase.rpc<SubmitResult['crowd'][]>('compute_place_crowd', { p_place: placeId, p_window_minutes: 30 }),
      this.supabase.rpc<{ slot: string; occupancy: number; samples: number }[]>('place_crowd_curve', {
        p_place: placeId,
        p_weekday: weekday ?? null,
        p_weeks: 4,
      }),
    ]);
    const c = current[0];
    const points = curve.map((p) => ({ slot: p.slot.slice(0, 5), occupancy: p.occupancy, samples: p.samples }));

    // Prochain créneau le plus calme (aujourd'hui uniquement)
    const nowSlot = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(
      new Date(),
    );
    const [h, m] = nowSlot.split(':');
    const currentSlot = `${h}:${Number(m) >= 30 ? '30' : '00'}`;
    const upcoming = weekday ? points : points.filter((p) => p.slot >= currentSlot);
    const bestSlot = upcoming.length ? upcoming.reduce((a, b) => (b.occupancy < a.occupancy ? b : a)) : null;

    return {
      placeId,
      current: crowdSnapshot(c?.occupancy ?? null, c?.wait_minutes ?? null, c?.last_report_at ?? null, {
        reportCount: c?.report_count ?? 0,
        lastReporter: c?.last_reporter ?? null,
      }),
      curve: points,
      bestSlot,
    };
  }
}

@ApiTags('crowd')
@Controller('places/:id/crowd')
export class CrowdController {
  constructor(private readonly crowd: CrowdService) {}

  /** Affluence actuelle + courbe typique du jour (créneaux de 30 min). */
  @Public()
  @Get()
  get(@Param('id', ParseUUIDPipe) id: string, @Query() query: CrowdQueryDto) {
    return this.crowd.get(id, query.weekday);
  }

  /**
   * Signaler l'affluence (+5 pts). Étudiant vérifié, 1 signalement / lieu / 10 min,
   * position à moins de 500 m du lieu. Erreurs : RATE_LIMITED, TOO_FAR, LOCATION_REQUIRED.
   */
  @ApiBearerAuth()
  @VerifiedStudent()
  @Post('reports')
  report(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateCrowdReportDto) {
    return this.crowd.report(user, id, dto);
  }
}

@Module({
  controllers: [CrowdController],
  providers: [CrowdService],
})
export class CrowdModule {}
