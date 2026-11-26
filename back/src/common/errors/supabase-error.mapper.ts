import { Logger } from '@nestjs/common';
import { AppException, isErrorCode } from './app.exception';

export interface DbError {
  code?: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

const logger = new Logger('Database');

function parseDetails(details?: string | null): unknown {
  if (!details) return undefined;
  try {
    return JSON.parse(details);
  } catch {
    return undefined;
  }
}

/** Traduit une erreur PostgREST / Postgres en AppException (code HTTP + code métier). */
export function mapDbError(error: DbError): AppException {
  // Erreurs métier levées par nos fonctions SQL : RAISE EXCEPTION 'RATE_LIMITED' USING ERRCODE = 'P0001'
  if (error.code === 'P0001' && isErrorCode(error.message)) {
    return new AppException(error.message, undefined, parseDetails(error.details));
  }
  switch (error.code) {
    case 'PGRST116':
      return new AppException('NOT_FOUND');
    case '23505':
      return new AppException('CONFLICT');
    case '23503':
      return new AppException('INVALID_REFERENCE');
    case '23514':
    case '23502':
      return new AppException('CONSTRAINT_VIOLATION');
    case '22P02':
    case '22007':
    case '22008':
      return new AppException('INVALID_INPUT');
    default:
      logger.error(`${error.code ?? 'unknown'} ${error.message} ${error.details ?? ''}`);
      return new AppException('DATABASE_ERROR');
  }
}

/** Renvoie `data` ou lève l'erreur traduite. */
export function unwrap<T>(result: { data: T | null; error: DbError | null }): T {
  if (result.error) throw mapDbError(result.error);
  return result.data as T;
}

/** Comme unwrap, mais 404 (avec le code donné) si aucune ligne. */
export function unwrapOne<T>(
  result: { data: T | null; error: DbError | null },
  notFound: 'NOT_FOUND' | 'PLACE_NOT_FOUND' | 'OFFER_NOT_FOUND' | 'PROFILE_NOT_FOUND' = 'NOT_FOUND',
): T {
  if (result.error && result.error.code !== 'PGRST116') throw mapDbError(result.error);
  if (!result.data) throw new AppException(notFound);
  return result.data;
}
