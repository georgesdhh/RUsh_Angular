-- =============================================================================
-- RUsh — Lieux favoris des étudiants.
--   Un favori = un RU / cafèt' / Plan B suivi par un étudiant.
--   Sert à : filtrer « Mes favoris » sur l'accueil, et prévenir l'étudiant
--   (notification) quand une grève / fermeture est confirmée sur un de ses favoris.
-- À exécuter une fois dans Supabase > SQL Editor (idempotent).
-- =============================================================================

create table if not exists public.place_favorites (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  place_id   uuid not null references public.places(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, place_id)
);

create index if not exists place_favorites_place_idx on public.place_favorites (place_id);

-- Tout passe par le back (service_role) ; un étudiant peut relire ses propres favoris.
alter table public.place_favorites enable row level security;
drop policy if exists place_favorites_select_own on public.place_favorites;
create policy place_favorites_select_own on public.place_favorites
  for select to authenticated using (user_id = auth.uid());

grant select on public.place_favorites to authenticated;
grant all on public.place_favorites to service_role;

notify pgrst, 'reload schema';
