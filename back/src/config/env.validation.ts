import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
  validateSync,
} from 'class-validator';

const toBool = ({ value }: { value: unknown }) =>
  value === undefined ? undefined : value === true || value === 'true' || value === '1';

/** Variables d'environnement du back. Le démarrage échoue si elles sont invalides. */
export class EnvironmentVariables {
  @IsIn(['development', 'production', 'test'])
  NODE_ENV: 'development' | 'production' | 'test' = 'development';

  @Type(() => Number)
  @IsInt()
  PORT = 3000;

  @IsUrl({ require_tld: false })
  SUPABASE_URL: string;

  /** Clé service_role (ou sb_secret_…) : SERVEUR UNIQUEMENT, jamais dans le front. */
  @IsString()
  @IsNotEmpty()
  SUPABASE_SERVICE_ROLE_KEY: string;

  /** Origines autorisées pour CORS, séparées par des virgules. */
  @IsString()
  FRONT_URL = 'http://localhost:4200';

  @IsOptional()
  @Transform(toBool)
  @IsBoolean()
  TRUST_PROXY?: boolean;

  @IsOptional()
  @IsString()
  OBSERVE_APP_KEY?: string;

  @IsOptional()
  @IsString()
  OBSERVE_APP_SECRET?: string;

  // --- Règles métier (valeurs par défaut raisonnables) ---
  @Type(() => Number)
  @IsInt()
  @Min(1)
  RATE_LIMIT_PER_MINUTE = 120;

  @Transform(toBool)
  @IsBoolean()
  CROWD_REQUIRE_LOCATION = true;

  @Type(() => Number)
  @IsInt()
  @Min(50)
  @Max(5000)
  CROWD_MAX_DISTANCE_M = 200;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  CROWD_COOLDOWN_MINUTES = 10;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  POINTS_CROWD_REPORT = 5;

  /** Anti-triche : nombre de signalements qui rapportent des points par jour. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  CROWD_REWARDED_PER_DAY = 5;

  /** Anti-triche : vitesse max crédible entre deux lieux signalés (km/h, transports compris). */
  @Type(() => Number)
  @IsInt()
  @Min(5)
  CROWD_MAX_SPEED_KMH = 40;

  /** Anti-triche : délai avant que les points d'un signalement soient dépensables (0 = immédiat). */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(168)
  POINTS_PENDING_HOURS = 24;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  POINTS_REVIEW = 10;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  POINTS_OFFER_REDEEMED = 2;

  /** Validation automatique des justificatifs étudiants après N secondes (0 = désactivée, validation manuelle). */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  STUDENT_AUTO_VERIFY_SECONDS = 60;

  /** DÉMO : signalements d'affluence fictifs (compte « Simulation RUsh ») toutes les 5 min. Jamais en production. */
  @Transform(toBool)
  @IsBoolean()
  CROWD_SIMULATION = false;

  /** Import automatique des menus depuis le flux public du CROUS (au démarrage puis toutes les 6 h). */
  @Transform(toBool)
  @IsBoolean()
  CROUS_MENUS_IMPORT = true;

  /** CROUS régionaux à importer (séparés par des virgules). */
  @IsString()
  CROUS_FEEDS = 'paris,versailles,creteil';
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, { exposeDefaultValues: true });
  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length > 0) {
    const list = errors.map((e) => `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`);
    throw new Error(`Configuration invalide :\n - ${list.join('\n - ')}`);
  }
  return validated;
}
