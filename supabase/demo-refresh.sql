-- =============================================================================
-- RUsh — Remet la démo « comme sur la maquette » (à lancer juste avant une présentation)
-- Supabase > SQL Editor > coller ce fichier > Run. Sans danger : n'efface rien.
--   1. recopie le dernier menu connu de chaque RU / cafèt' sur la date du jour ;
--   2. ajoute des signalements d'affluence récents (ils « vieillissent » en ~45 min).
-- Il faut au moins un compte créé dans l'app (les signalements sont attribués au plus ancien).
-- =============================================================================

insert into public.menus (place_id, menu_date, starter, main, dessert)
select distinct on (place_id) place_id, (now() at time zone 'Europe/Paris')::date, starter, main, dessert
from public.menus
order by place_id, menu_date desc
on conflict (place_id, menu_date) do nothing;

do $$
declare
  v_user uuid;
begin
  select id into v_user from public.profiles order by created_at limit 1;
  if v_user is null then
    raise exception 'Aucun compte : crée d''abord un compte dans l''app (page Inscription), puis relance ce script.';
  end if;

  -- (lieu, niveau 1-3, occupation %, attente min, il y a X min) — mêmes valeurs que la maquette
  insert into public.crowd_reports (place_id, user_id, level, occupancy, wait_minutes, created_at)
  select v.place_id::uuid, v_user, v.lvl, v.occ, v.wait, now() - make_interval(mins => v.ago)
  from (values
    ('30000000-0000-4000-8000-000000000001', 3, 92, 20, 2),  -- RU Censier : Blindé
    ('30000000-0000-4000-8000-000000000002', 1, 28,  6, 4),  -- RU Mabillon : Tranquille
    ('30000000-0000-4000-8000-000000000003', 2, 64, 14, 6),  -- RU Bullier : Ça se remplit
    ('30000000-0000-4000-8000-000000000004', 2, 45, 10, 9),  -- RU Cuvier
    ('30000000-0000-4000-8000-000000000005', 2, 58, 13, 3),  -- Cafèt' Jussieu
    ('30000000-0000-4000-8000-000000000006', 1, 22,  5, 7),  -- Cafèt' Sorbonne
    ('30000000-0000-4000-8000-000000000007', 3, 81, 18, 5)   -- Cafèt' Assas
  ) as v(place_id, lvl, occ, wait, ago)
  where exists (select 1 from public.places p where p.id = v.place_id::uuid);
end $$;
