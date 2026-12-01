import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Codes d'erreur stables, à utiliser côté front (ne pas se baser sur `message`,
 * qui est un texte en français destiné à l'utilisateur).
 */
export const ERROR_CODES = {
  VALIDATION_ERROR: { status: HttpStatus.BAD_REQUEST, message: 'Données invalides.' },
  INVALID_INPUT: { status: HttpStatus.BAD_REQUEST, message: 'Paramètre invalide.' },
  INVALID_REFERENCE: { status: HttpStatus.BAD_REQUEST, message: 'Référence inconnue.' },
  CONSTRAINT_VIOLATION: { status: HttpStatus.BAD_REQUEST, message: 'Valeur non autorisée.' },
  INVALID_FILE: { status: HttpStatus.BAD_REQUEST, message: 'Fichier invalide (JPEG, PNG, WebP ou PDF, 5 Mo max).' },
  LOCATION_REQUIRED: { status: HttpStatus.BAD_REQUEST, message: 'Ta position est nécessaire pour signaler l’affluence.' },
  AUTH_REQUIRED: { status: HttpStatus.UNAUTHORIZED, message: 'Connexion requise.' },
  INVALID_TOKEN: { status: HttpStatus.UNAUTHORIZED, message: 'Session expirée ou invalide.' },
  FORBIDDEN: { status: HttpStatus.FORBIDDEN, message: 'Action non autorisée.' },
  STUDENT_NOT_VERIFIED: { status: HttpStatus.FORBIDDEN, message: 'Ton statut étudiant doit être vérifié.' },
  PREMIUM_REQUIRED: { status: HttpStatus.FORBIDDEN, message: 'Cette offre est réservée aux membres Premium.' },
  NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: 'Ressource introuvable.' },
  PLACE_NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: 'Établissement introuvable.' },
  OFFER_NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: 'Offre introuvable.' },
  PROFILE_NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: 'Profil introuvable.' },
  CONFLICT: { status: HttpStatus.CONFLICT, message: 'Cette ressource existe déjà.' },
  ALREADY_REVIEWED: { status: HttpStatus.CONFLICT, message: 'Tu as déjà laissé un avis sur ce lieu.' },
  ALREADY_VERIFIED: { status: HttpStatus.CONFLICT, message: 'Ton statut étudiant est déjà vérifié.' },
  VERIFICATION_PENDING: { status: HttpStatus.CONFLICT, message: 'Une demande de vérification est déjà en cours.' },
  OFFER_INACTIVE: { status: HttpStatus.CONFLICT, message: 'Cette offre n’est plus disponible.' },
  OFFER_SOLD_OUT: { status: HttpStatus.CONFLICT, message: 'Cette offre a atteint son nombre maximum d’utilisations.' },
  TOO_FAR: { status: HttpStatus.UNPROCESSABLE_ENTITY, message: 'Tu es trop loin de ce lieu pour signaler son affluence.' },
  ISSUE_ALREADY_REPORTED: { status: HttpStatus.CONFLICT, message: 'Tu as déjà signalé ce problème. Merci, on s’en occupe !' },
  CROWD_NOT_AVAILABLE: { status: HttpStatus.UNPROCESSABLE_ENTITY, message: 'L’affluence se signale uniquement pour les restos U et les cafèts.' },
  PLACE_CLOSED: { status: HttpStatus.CONFLICT, message: 'Ce lieu est fermé : tu pourras signaler la file pendant ses heures d’ouverture.' },
  NOT_ENOUGH_POINTS: { status: HttpStatus.UNPROCESSABLE_ENTITY, message: 'Pas assez de points pour cette récompense.' },
  REWARD_NOT_FOUND: { status: HttpStatus.NOT_FOUND, message: 'Récompense introuvable.' },
  REWARD_SOLD_OUT: { status: HttpStatus.CONFLICT, message: 'Cette récompense est épuisée.' },
  INVALID_PROMO_CODE: { status: HttpStatus.BAD_REQUEST, message: 'Code promo invalide, expiré ou déjà utilisé.' },
  PAYMENT_DECLINED: { status: HttpStatus.PAYMENT_REQUIRED, message: 'Paiement refusé par la banque (carte de test refusée).' },
  RATE_LIMITED: { status: HttpStatus.TOO_MANY_REQUESTS, message: 'Doucement ! Réessaie dans quelques minutes.' },
  DATABASE_ERROR: { status: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Erreur interne, réessaie plus tard.' },
  INTERNAL_ERROR: { status: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Erreur interne, réessaie plus tard.' },
} as const satisfies Record<string, { status: HttpStatus; message: string }>;

export type ErrorCode = keyof typeof ERROR_CODES;

export interface ErrorBody {
  statusCode: number;
  error: ErrorCode;
  message: string;
  details?: unknown;
}

export class AppException extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    message?: string,
    public readonly details?: unknown,
  ) {
    const def = ERROR_CODES[code];
    super(
      { statusCode: def.status, error: code, message: message ?? def.message, details } satisfies ErrorBody,
      def.status,
    );
  }
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ERROR_CODES, value);
}
