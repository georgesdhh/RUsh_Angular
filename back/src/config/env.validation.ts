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
  CROWD_MAX_DISTANCE_M = 500;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  CROWD_COOLDOWN_MINUTES = 10;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  POINTS_CROWD_REPORT = 5;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  POINTS_REVIEW = 10;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  POINTS_OFFER_REDEEMED = 2;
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
