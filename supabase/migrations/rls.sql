-- =============================================================================
-- RUsh — Row Level Security
-- Règle : lecture publique des données de catalogue, tout le reste fermé.
-- Les écritures passent par l'API NestJS, qui utilise la clé service_role
-- (service_role contourne les RLS). Ne jamais mettre cette clé dans le front.
-- =============================================================================

alter table public.universities            enable row level security;
alter table public.university_email_domains enable row level security;
alter table public.campuses                enable row level security;
alter table public.profiles                enable row level security;
alter table public.places                  enable row level security;
alter table public.place_opening_hours     enable row level security;
alter table public.place_photos            enable row level security;
alter table public.menus                   enable row level security;
alter table public.crowd_reports           enable row level security;
alter table public.place_crowd_status      enable row level security;
alter table public.reviews                 enable row level security;
alter table public.offers                  enable row level security;
alter table public.offer_redemptions       enable row level security;
alter table public.points_ledger           enable row level security;
alter table public.student_verifications   enable row level security;

-- Catalogue public (lecture seule)
create policy "public read universities" on public.universities for select to anon, authenticated using (true);
create policy "public read campuses"     on public.campuses     for select to anon, authenticated using (true);
create policy "public read places"       on public.places       for select to anon, authenticated using (is_active);
create policy "public read hours"        on public.place_opening_hours for select to anon, authenticated using (true);
create policy "public read photos"       on public.place_photos for select to anon, authenticated using (true);
create policy "public read menus"        on public.menus        for select to anon, authenticated using (true);
create policy "public read crowd status" on public.place_crowd_status for select to anon, authenticated using (true);
create policy "public read reviews"      on public.reviews      for select to anon, authenticated using (true);
create policy "public read active offers" on public.offers for select to anon, authenticated
  using (status = 'active' and starts_at <= now() and (ends_at is null or ends_at > now()));

-- Le code promo n'est JAMAIS lisible en direct : seulement via POST /api/offers/:id/redeem
revoke select on public.offers from anon, authenticated;
grant select (id, place_id, title, description, discount_label, diets, premium_only, starts_at, ends_at,
              max_redemptions, redemption_ttl_minutes, status, created_at, updated_at)
  on public.offers to anon, authenticated;

-- Données personnelles : chacun ne lit que les siennes
create policy "own profile"        on public.profiles          for select to authenticated using (id = auth.uid());
create policy "own redemptions"    on public.offer_redemptions for select to authenticated using (user_id = auth.uid());
create policy "own points"         on public.points_ledger     for select to authenticated using (user_id = auth.uid());
create policy "own verifications"  on public.student_verifications for select to authenticated using (user_id = auth.uid());
-- crowd_reports et university_email_domains : aucune policy => inaccessibles en direct.

-- Aucune écriture directe depuis le front (pas de policy insert/update/delete).
revoke insert, update, delete on all tables in schema public from anon, authenticated;

-- Les fonctions métier prennent p_user en paramètre : elles ne doivent JAMAIS
-- être appelables via /rest/v1/rpc par anon/authenticated.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.haversine_km(double precision, double precision, double precision, double precision),
                          public.crowd_level(integer),
                          public.is_place_open(uuid, timestamptz)
  to anon, authenticated;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Temps réel : le front peut écouter les changements d'affluence
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.place_crowd_status;
  end if;
end $$;
