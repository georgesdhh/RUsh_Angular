export type Role = 'student' | 'partner' | 'admin';
export type StudentStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

/** Utilisateur authentifié, attaché à la requête par SupabaseAuthGuard. */
export interface AuthUser {
  id: string;
  email: string | null;
  role: Role;
  studentStatus: StudentStatus;
  isPremium: boolean;
  campusId: string | null;
}

export interface ProfileRow {
  id: string;
  username: string | null;
  display_name: string | null;
  campus_id: string | null;
  role: Role;
  student_status: StudentStatus;
  premium_until: string | null;
  diets: string[];
  points: number;
  /** Points gagnés depuis l'inscription (niveau, classement) ; `points` = solde dépensable. */
  points_earned?: number;
  /** Points en attente (pas encore dépensables). */
  points_pending?: number;
  created_at: string;
  updated_at: string;
}

export const isPremium = (premiumUntil: string | null | undefined): boolean =>
  !!premiumUntil && new Date(premiumUntil).getTime() > Date.now();

declare module 'express' {
  interface Request {
    user?: AuthUser;
  }
}
