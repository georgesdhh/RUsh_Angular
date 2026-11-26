import { RenderMode, ServerRoute } from '@angular/ssr';

/**
 * Toutes les pages dépendent du navigateur (GPS, session Supabase, temps réel) :
 * on les rend côté client. Le serveur SSR ne sert que la coquille HTML.
 */
export const serverRoutes: ServerRoute[] = [
  {
    path: '**',
    renderMode: RenderMode.Client,
  },
];
