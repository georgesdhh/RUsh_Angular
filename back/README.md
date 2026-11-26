# RUsh — API back-end (NestJS + Supabase)

API métier de RUsh (RSG — Restau, Study & Go!). Contrat complet : [`../docs/API_CONTRACT.md`](../docs/API_CONTRACT.md). Swagger : `http://localhost:3000/api/docs`.

## Architecture

```
Front Angular ──(Supabase Auth : inscription / connexion)──► Supabase Auth
      │  Authorization: Bearer <access_token>
      ▼
NestJS /api ──(clé service_role)──► Supabase Postgres (RLS + fonctions SQL) / Storage
      ▲
Front ──(lecture publique + Realtime place_crowd_status)──► Supabase
```

- `SupabaseAuthGuard` (global) vérifie le JWT et charge le profil ; `@Public()` ouvre une route, `@Roles()` et `@VerifiedStudent()` la restreignent.
- Les règles sensibles (anti-spam, distance, points, codes promo) sont dans des **fonctions SQL atomiques** (`supabase/migrations/…_functions.sql`), appelées en RPC.
- Les RLS ferment toutes les écritures directes depuis le front ; le code promo n'est lisible que via `POST /api/offers/:id/redeem`.

```
src/
  app.module.ts / app.setup.ts / main.ts
  config/            validation des variables d'environnement
  common/            auth (guards, décorateurs), erreurs, pagination, utilitaires
  supabase/          client serveur + helpers Storage
  campuses/ me/ places/ crowd/ reviews/ points/ offers/ verification/ admin/
```

## Installation

Node **24.9+** requis (Nest 12 est publié en ESM ; Jest en a besoin).

```bash
cd back
npm install
cp .env.example .env   # puis remplir SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY
npm run start:dev
```

## Base de données

Dans l'ordre, via le SQL Editor de Supabase (ou `supabase db push` avec la CLI) :

1. `supabase/migrations/20261125000001_init_schema.sql`
2. `supabase/migrations/20261125000002_functions.sql`
3. `supabase/migrations/20261125000003_rls.sql`
4. `supabase/migrations/20261125000004_storage.sql`
5. `supabase/seed.sql` (données de démo, optionnel)

Dans Supabase > Authentication, garder **Confirm email** activé (sinon on pourrait s'inscrire avec l'email universitaire de quelqu'un d'autre et être vérifié automatiquement).

Pour créer le premier admin : `update public.profiles set role = 'admin' where id = '<uuid>';`

## Scripts

| Commande | Rôle |
|---|---|
| `npm run start:dev` | dev avec rechargement |
| `npm run build` / `npm run start:prod` | production |
| `npm test` | tests unitaires |
| `npm run test:e2e` | tests HTTP (Supabase simulé) |
| `npm run lint` | oxlint |
