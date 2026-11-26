import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppException } from '../common/errors/app.exception';
import { mapDbError } from '../common/errors/supabase-error.mapper';
import type { EnvironmentVariables } from '../config/env.validation';

export const BUCKETS = {
  placePhotos: 'place-photos',
  studentProofs: 'student-proofs',
} as const;

/**
 * Client Supabase côté serveur (clé service_role : contourne les RLS).
 * Toute autorisation doit donc être vérifiée dans les services Nest
 * (guards + contrôles de propriété) avant d'appeler la base.
 */
@Injectable()
export class SupabaseService {
  readonly admin: SupabaseClient;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.admin = createClient(config.get('SUPABASE_URL'), config.get('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }

  /** Appelle une fonction SQL (RPC) et traduit les erreurs métier. */
  async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.admin.rpc(fn, args);
    if (error) throw mapDbError(error);
    return data as T;
  }

  publicUrl(bucket: string, path: string | null | undefined): string | null {
    if (!path) return null;
    return this.admin.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  }

  async signedUrl(bucket: string, path: string, expiresInSeconds = 600): Promise<string | null> {
    const { data, error } = await this.admin.storage.from(bucket).createSignedUrl(path, expiresInSeconds);
    return error ? null : data.signedUrl;
  }

  async upload(bucket: string, path: string, body: Buffer, contentType: string): Promise<void> {
    const { error } = await this.admin.storage.from(bucket).upload(path, body, { contentType, upsert: false });
    if (error) throw new AppException('INTERNAL_ERROR', 'Échec de l’envoi du fichier.');
  }

  async remove(bucket: string, paths: string[]): Promise<void> {
    if (paths.length) await this.admin.storage.from(bucket).remove(paths);
  }
}
