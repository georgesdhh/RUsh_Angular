import { Injectable, NgZone, inject } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';

/**
 * Client Supabase côté navigateur (clé publishable).
 * Utilisé pour l'authentification et le temps réel de l'affluence.
 * Les lectures/écritures métier passent par l'API NestJS (RushApiService).
 */
@Injectable({ providedIn: 'root' })
export class SupabaseService {
  readonly client: SupabaseClient;

  constructor() {
    this.client = inject(NgZone).runOutsideAngular(() =>
      createClient(environment.supabaseUrl, environment.supabaseKey),
    );
  }
}
