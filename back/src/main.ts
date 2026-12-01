import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AppModule, ObserveInstrument, observeEnabled } from './app.module';
import { configureApp } from './app.setup';

/**
 * En production, le back sert aussi le site Angular (dossier FRONT_DIST, ex. ../front/dist/rush-frontend/browser) :
 * un seul service à héberger, un seul lien pour les étudiants, et l'API reste sur /api (même origine, pas de CORS).
 */
function serveFront(app: NestExpressApplication) {
  const dir = process.env.FRONT_DIST ? resolve(process.env.FRONT_DIST) : null;
  if (!dir) return;
  const index = ['index.csr.html', 'index.html'].map((f) => join(dir, f)).find((f) => existsSync(f));
  if (!index) {
    console.warn(`FRONT_DIST=${dir} : aucun index.html trouvé, le site ne sera pas servi.`);
    return;
  }
  // Fichiers avec un hash dans le nom (main-ABC123.js) : cache 1 an ; le reste : revalidé à chaque visite.
  app.use(
    express.static(dir, {
      index: false,
      setHeaders: (res, path) => {
        res.setHeader('Cache-Control', /[\\/](chunk|main|polyfills|styles)-[\w-]{8}\.(js|css)$/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }),
  );
  // Toutes les routes du front (/, /plans-b, /profil…) renvoient l'application Angular.
  // (Middleware enregistré avant les routes Nest : sinon le 404 de Nest répondrait d'abord.)
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path === '/api' || req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
    observeEnabled() ? { instrument: ObserveInstrument } : {},
  );
  app.disable('x-powered-by');
  configureApp(app);
  serveFront(app);
  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
void bootstrap();
