import { HttpErrorResponse } from '@angular/common/http';
import type { ApiError } from './rush-api.types';

/** Code d'erreur stable renvoyé par l'API (`error`), ou NETWORK si le back ne répond pas. */
export function errorCode(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'NETWORK';
    const body = err.error as Partial<ApiError> | null;
    return body?.error ?? `HTTP_${err.status}`;
  }
  return 'UNKNOWN';
}

/** Message français affichable (le back en fournit déjà un dans `message`). */
export function errorMessage(err: unknown, fallback = 'Une erreur est survenue.'): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'Impossible de joindre l’API RUsh. Le back est-il lancé (npm run start:dev) ?';
    const body = err.error as Partial<ApiError> | null;
    if (body?.message) return Array.isArray(body.message) ? body.message.join(' ') : body.message;
  }
  return fallback;
}
