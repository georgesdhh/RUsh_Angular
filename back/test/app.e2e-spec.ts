import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { mapDbError } from '../src/common/errors/supabase-error.mapper';
import { SupabaseService } from '../src/supabase/supabase.service';

/**
 * Faux client Supabase : suffisant pour tester le câblage HTTP
 * (guards, validation, format d'erreur) sans base de données.
 */
function fakeSupabase() {
  const profiles: Record<string, { id: string; role: string; student_status: string; premium_until: null; campus_id: null }> = {
    'user-verified': { id: 'user-verified', role: 'student', student_status: 'verified', premium_until: null, campus_id: null },
    'user-new': { id: 'user-new', role: 'student', student_status: 'unverified', premium_until: null, campus_id: null },
  };
  const rpc = jest.fn(async (fn: string, _args?: Record<string, unknown>) => {
    if (fn === 'search_places') return { data: [], error: null };
    if (fn === 'submit_crowd_report')
      return { data: null, error: { code: 'P0001', message: 'RATE_LIMITED', details: '{"retry_after_minutes":10}' } };
    return { data: null, error: null };
  });
  const from = jest.fn((table: string) => {
    let id: string | undefined;
    const chain = {
      select: () => chain,
      eq: (_col: string, value: string) => {
        id = value;
        return chain;
      },
      maybeSingle: async () => ({ data: table === 'profiles' && id ? (profiles[id] ?? null) : null, error: null }),
    };
    return chain;
  });
  return {
    admin: {
      auth: {
        getUser: jest.fn(async (token: string) =>
          token.startsWith('valid-')
            ? { data: { user: { id: token.replace('valid-', ''), email: 'x@etu.test.fr' } }, error: null }
            : { data: { user: null }, error: { message: 'invalid' } },
        ),
      },
      from,
      rpc,
      storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: '' } }) }) },
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      const { data, error } = await rpc(fn, args);
      if (error) throw mapDbError(error);
      return data;
    },
    publicUrl: () => null,
  };
}

describe('RUsh API (e2e)', () => {
  let app: INestApplication<App>;
  const PLACE = '30000000-0000-4000-8000-000000000001';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SupabaseService)
      .useValue(fakeSupabase())
      .compile();
    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health', () =>
    request(app.getHttpServer()).get('/api/health').expect(200).expect((r) => expect(r.body.status).toBe('ok')));

  it('GET /api/me sans token → 401 AUTH_REQUIRED', () =>
    request(app.getHttpServer())
      .get('/api/me')
      .expect(401)
      .expect((r) => expect(r.body).toMatchObject({ statusCode: 401, error: 'AUTH_REQUIRED' })));

  it('token invalide → 401 INVALID_TOKEN', () =>
    request(app.getHttpServer()).get('/api/me').set('Authorization', 'Bearer nope').expect(401));

  it('GET /api/places valide les filtres', () =>
    request(app.getHttpServer())
      .get('/api/places?kind=pizza')
      .expect(400)
      .expect((r) => expect(r.body.error).toBe('VALIDATION_ERROR')));

  it('GET /api/places renvoie une page vide', () =>
    request(app.getHttpServer())
      .get('/api/places?kind=ru,cafet&hasOffer=false')
      .expect(200)
      .expect((r) => expect(r.body).toEqual({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1 } })));

  it('signalement : étudiant non vérifié → 403', () =>
    request(app.getHttpServer())
      .post(`/api/places/${PLACE}/crowd/reports`)
      .set('Authorization', 'Bearer valid-user-new')
      .send({ level: 'red', lat: 48.84, lng: 2.35 })
      .expect(403)
      .expect((r) => expect(r.body.error).toBe('STUDENT_NOT_VERIFIED')));

  it('signalement : erreur SQL RATE_LIMITED → 429 avec détails', () =>
    request(app.getHttpServer())
      .post(`/api/places/${PLACE}/crowd/reports`)
      .set('Authorization', 'Bearer valid-user-verified')
      .send({ level: 'red', lat: 48.84, lng: 2.35 })
      .expect(429)
      .expect((r) => expect(r.body).toMatchObject({ error: 'RATE_LIMITED', details: { retry_after_minutes: 10 } })));

  it('route admin refusée à un étudiant → 403', () =>
    request(app.getHttpServer()).get('/api/admin/users').set('Authorization', 'Bearer valid-user-verified').expect(403));
});
