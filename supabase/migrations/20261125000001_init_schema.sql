-- =============================================================================
-- RUsh (RSG — Restau, Study & Go!) — Schéma initial
-- Cible : Supabase (PostgreSQL 15+). Aucune extension requise (pas de PostGIS :
-- la distance est calculée en haversine, suffisant à l'échelle d'un campus).
--
-- Principe de sécurité :
--   * Le front lit en direct (clé publishable) uniquement les données publiques
--     (lieux, horaires, menus, avis, offres SANS code, affluence agrégée).
--   * Toutes les écritures passent par l'API NestJS (clé service_role côté serveur).
--   * Les fonctions métier ne sont exécutables que par service_role.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Référentiel universités / campus
-- ---------------------------------------------------------------------------
create table public.universities (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(name) between 2 and 160),
  city        text not null,
  created_at  timestamptz not null default now()
);

-- Domaines email qui valident automatiquement le statut étudiant (ex : etu.sorbonne-universite.fr)
create table public.university_email_domains (
  domain        text primary key check (domain = lower(domain) and domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  university_id uuid not null references public.universities(id) on delete cascade
);

create table public.campuses (
  id            uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete cascade,
  name          text not null check (char_length(name) between 2 and 160),
  city          text not null,
  lat           double precision not null check (lat between -90 and 90),
  lng           double precision not null check (lng between -180 and 180),
  created_at    timestamptz not null default now(),
  unique (university_id, name)
);

-- ---------------------------------------------------------------------------
-- Profils (1-1 avec auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  username       text unique check (username ~ '^[A-Za-z0-9_.-]{3,30}$'),
  display_name   text check (char_length(display_name) <= 60),
  campus_id      uuid references public.campuses(id) on delete set null,
  role           text not null default 'student' check (role in ('student', 'partner', 'admin')),
  student_status text not null default 'unverified'
                 check (student_status in ('unverified', 'pending', 'verified', 'rejected')),
  premium_until  timestamptz,
  diets          text[] not null default '{}',
  points         integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index profiles_campus_idx on public.profiles (campus_id);

-- ---------------------------------------------------------------------------
-- Établissements
-- ---------------------------------------------------------------------------
create table public.places (
  id               uuid primary key default gen_random_uuid(),
  campus_id        uuid references public.campuses(id) on delete set null,
  owner_id         uuid references public.profiles(id) on delete set null, -- compte partenaire gestionnaire
  kind             text not null check (kind in ('ru', 'cafet', 'restaurant', 'fast_food', 'coffee_shop', 'bakery')),
  name             text not null check (char_length(name) between 2 and 120),
  description      text check (char_length(description) <= 2000),
  address          text not null check (char_length(address) <= 255),
  city             text not null,
  lat              double precision not null check (lat between -90 and 90),
  lng              double precision not null check (lng between -180 and 180),
  phone            text check (phone ~ '^\+?[0-9 .-]{6,20}$'),
  website          text check (website ~ '^https?://'),
  price_level      smallint check (price_level between 1 and 3),
  diets            text[] not null default '{}',
  is_partner       boolean not null default false,
  is_active        boolean not null default true,
  cover_photo_path text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index places_campus_idx   on public.places (campus_id) where is_active;
create index places_kind_idx     on public.places (kind) where is_active;
create index places_latlng_idx   on public.places (lat, lng);
create index places_name_lower_idx on public.places (lower(name));

-- weekday ISO : 1 = lundi … 7 = dimanche. closes_at < opens_at = fermeture après minuit.
create table public.place_opening_hours (
  id        uuid primary key default gen_random_uuid(),
  place_id  uuid not null references public.places(id) on delete cascade,
  weekday   smallint not null check (weekday between 1 and 7),
  opens_at  time not null,
  closes_at time not null,
  check (opens_at <> closes_at)
);
create index place_opening_hours_place_idx on public.place_opening_hours (place_id, weekday);

create table public.place_photos (
  id           uuid primary key default gen_random_uuid(),
  place_id     uuid not null references public.places(id) on delete cascade,
  storage_path text not null unique,
  caption      text check (char_length(caption) <= 200),
  position     smallint not null default 0,
  uploaded_by  uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index place_photos_place_idx on public.place_photos (place_id, position);

create table public.menus (
  id         uuid primary key default gen_random_uuid(),
  place_id   uuid not null references public.places(id) on delete cascade,
  menu_date  date not null,
  starter    text check (char_length(starter) <= 200),
  main       text check (char_length(main) <= 200),
  dessert    text check (char_length(dessert) <= 200),
  updated_at timestamptz not null default now(),
  unique (place_id, menu_date)
);

-- ---------------------------------------------------------------------------
-- Communauté : affluence + avis
-- ---------------------------------------------------------------------------
-- level : 1 = Tranquille, 2 = Ça se remplit, 3 = Blindé
create table public.crowd_reports (
  id           uuid primary key default gen_random_uuid(),
  place_id     uuid not null references public.places(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  level        smallint not null check (level between 1 and 3),
  occupancy    smallint not null check (occupancy between 0 and 100),
  wait_minutes smallint check (wait_minutes between 0 and 120),
  created_at   timestamptz not null default now()
);
create index crowd_reports_place_time_idx on public.crowd_reports (place_id, created_at desc);
create index crowd_reports_user_time_idx  on public.crowd_reports (user_id, created_at desc);

-- Instantané de l'affluence, maintenu par trigger : c'est la table à écouter
-- avec Supabase Realtime côté front (lecture publique).
create table public.place_crowd_status (
  place_id         uuid primary key references public.places(id) on delete cascade,
  occupancy        smallint,
  level            text check (level in ('green', 'orange', 'red')),
  wait_minutes     smallint,
  report_count     integer not null default 0,
  last_report_at   timestamptz,
  last_reporter    text,
  updated_at       timestamptz not null default now()
);

create table public.reviews (
  id         uuid primary key default gen_random_uuid(),
  place_id   uuid not null references public.places(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  rating     smallint not null check (rating between 1 and 5),
  comment    text check (char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (place_id, user_id)
);
create index reviews_place_idx on public.reviews (place_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Offres / bons plans
-- ---------------------------------------------------------------------------
create table public.offers (
  id                     uuid primary key default gen_random_uuid(),
  place_id               uuid not null references public.places(id) on delete cascade,
  title                  text not null check (char_length(title) between 3 and 120),
  description            text check (char_length(description) <= 1000),
  discount_label         text not null check (char_length(discount_label) between 1 and 30), -- ex : "-30%"
  code                   text not null check (code ~ '^[A-Z0-9_-]{3,30}$'),                   -- jamais exposé en direct
  diets                  text[] not null default '{}',
  premium_only           boolean not null default false,
  starts_at              timestamptz not null default now(),
  ends_at                timestamptz,
  max_redemptions        integer check (max_redemptions > 0),
  redemption_ttl_minutes integer not null default 90 check (redemption_ttl_minutes between 5 and 1440),
  status                 text not null default 'active' check (status in ('draft', 'active', 'archived')),
  created_by             uuid references public.profiles(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index offers_place_idx  on public.offers (place_id);
create index offers_active_idx on public.offers (status, starts_at, ends_at);

create table public.offer_redemptions (
  id          uuid primary key default gen_random_uuid(),
  offer_id    uuid not null references public.offers(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  redeemed_on date not null default (now() at time zone 'Europe/Paris')::date,
  revealed_at timestamptz not null default now(),
  expires_at  timestamptz not null,
  unique (offer_id, user_id, redeemed_on) -- 1 utilisation par offre, par utilisateur et par jour
);
create index offer_redemptions_user_idx on public.offer_redemptions (user_id, revealed_at desc);

-- ---------------------------------------------------------------------------
-- Points (journal = source de vérité, profiles.points = cache)
-- ---------------------------------------------------------------------------
create table public.points_ledger (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  delta      integer not null check (delta <> 0),
  reason     text not null check (reason in ('crowd_report', 'review', 'offer_redeemed', 'admin_adjustment')),
  ref_id     uuid,
  created_at timestamptz not null default now()
);
create unique index points_ledger_once_idx on public.points_ledger (user_id, reason, ref_id) where ref_id is not null;
create index points_ledger_user_time_idx on public.points_ledger (user_id, created_at desc);
create index points_ledger_time_idx on public.points_ledger (created_at desc);

-- ---------------------------------------------------------------------------
-- Vérification étudiante
-- ---------------------------------------------------------------------------
create table public.student_verifications (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  method        text not null check (method in ('email_domain', 'document')),
  document_path text,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewer_id   uuid references public.profiles(id) on delete set null,
  review_note   text check (char_length(review_note) <= 500),
  created_at    timestamptz not null default now(),
  reviewed_at   timestamptz,
  check (method <> 'document' or document_path is not null)
);
create unique index student_verifications_one_pending_idx
  on public.student_verifications (user_id) where status = 'pending';
