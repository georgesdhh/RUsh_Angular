-- =============================================================================
-- RUsh — « Signaler une erreur » sur la fiche d'un lieu.
--   Catégories : menu (menu faux), hours (horaires faux), closure (fermeture exceptionnelle),
--                strike (grève), other (autre).
--   Statuts    : open (à traiter), confirmed (vérifié par un admin, ex. grève confirmée),
--                resolved (corrigé), rejected (signalement infondé).
--   Une fermeture / grève signalée aujourd'hui s'affiche en bandeau sur la fiche du lieu.
-- À exécuter une fois dans Supabase > SQL Editor (idempotent).
-- =============================================================================

create table if not exists public.place_issue_reports (
  id           uuid primary key default gen_random_uuid(),
  place_id     uuid not null references public.places(id) on delete cascade,
  user_id      uuid references public.profiles(id) on delete set null,
  category     text not null check (category in ('menu', 'hours', 'closure', 'strike', 'other')),
  message      text check (char_length(message) <= 500),
  status       text not null default 'open' check (status in ('open', 'confirmed', 'resolved', 'rejected')),
  admin_note   text check (char_length(admin_note) <= 500),
  created_at   timestamptz not null default now(),
  handled_at   timestamptz,
  handled_by   uuid references public.profiles(id) on delete set null
);

create index if not exists place_issue_reports_status_idx on public.place_issue_reports (status, created_at desc);
create index if not exists place_issue_reports_place_idx on public.place_issue_reports (place_id, created_at desc);
create index if not exists place_issue_reports_user_idx on public.place_issue_reports (user_id, created_at desc);

-- Tout passe par le back (service_role) ; un étudiant peut seulement relire ses propres signalements.
alter table public.place_issue_reports enable row level security;
drop policy if exists place_issue_reports_select_own on public.place_issue_reports;
create policy place_issue_reports_select_own on public.place_issue_reports
  for select to authenticated using (user_id = auth.uid());

grant select on public.place_issue_reports to authenticated;
grant all on public.place_issue_reports to service_role;

notify pgrst, 'reload schema';
