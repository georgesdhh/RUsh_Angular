-- =============================================================================
-- RUsh — Import des fast-foods / restaurants / boulangeries depuis OpenStreetMap
-- (script back : npm run import:osm). À exécuter une fois dans Supabase > SQL Editor.
-- Données © les contributeurs OpenStreetMap, licence ODbL (attribution obligatoire).
-- =============================================================================

-- Identifiant OpenStreetMap (ex. "node/123456") : permet de relancer l'import sans doublons.
alter table public.places add column if not exists osm_id text unique;

-- Type de cuisine OpenStreetMap (ex. "burger;sandwich", "japanese"), affiché dans la fiche.
alter table public.places add column if not exists cuisine text;
