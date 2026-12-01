-- =============================================================================
-- RUsh — Menus importés depuis le flux public du CROUS (appli « Crous Mobile »).
--   * menus.services : menu complet par service (matin / midi / soir) et par section :
--       [{"service":"midi","sections":[{"title":"Entrées","items":["Carottes râpées", …]}, …]}, …]
--   * menus.source   : 'crous' (import auto), 'manual' (saisi par un admin/partenaire, jamais écrasé),
--                      'seed' (données de démo, remplacées par l'import).
--   * places.crous_id : identifiant du resto dans le flux CROUS (ex. 'r178').
-- À exécuter une fois dans Supabase > SQL Editor (idempotent).
-- =============================================================================

alter table public.menus add column if not exists services jsonb;
alter table public.menus add column if not exists source text;
update public.menus set source = 'seed' where source is null;
alter table public.menus alter column source set default 'manual';
alter table public.menus alter column source set not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'menus_source_check') then
    alter table public.menus add constraint menus_source_check check (source in ('crous', 'manual', 'seed'));
  end if;
end $$;

alter table public.places add column if not exists crous_id text;
create unique index if not exists places_crous_id_idx on public.places (crous_id) where crous_id is not null;

-- Les RU / cafèts ont été créés depuis le flux CROUS : leur id se termine par l'identifiant CROUS
-- (31000000-0000-4000-8000-000000000178 → r178).
update public.places
set crous_id = 'r' || (right(id::text, 12))::bigint
where crous_id is null
  and kind in ('ru', 'cafet')
  and id::text like '31000000-0000-4000-8000-%';

notify pgrst, 'reload schema';
