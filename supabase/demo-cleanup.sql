-- =============================================================================
-- RUsh — Supprime les données de la SIMULATION d'affluence (compte « Simulation RUsh »).
-- À lancer UNE FOIS, le jour où on ouvre le site aux étudiants, APRÈS avoir mis
-- CROWD_SIMULATION=false et redémarré le back (sinon la simulation recrée tout).
-- Supabase > SQL Editor > coller ce fichier > Run.
-- Ne touche PAS aux vrais signalements des étudiants.
-- =============================================================================

-- 1. Combien de signalements simulés ? (pour vérifier avant / après)
select count(*) as signalements_simules
from public.crowd_reports
where user_id = (select id from auth.users where email = 'simulation@rush.app');

-- 2. Suppression
delete from public.crowd_reports
where user_id = (select id from auth.users where email = 'simulation@rush.app');

-- 3. Affluence « en direct » : on efface ce qui venait de la simulation
--    (elle se recalcule au prochain vrai signalement).
update public.place_crowd_status
set occupancy = null, level = null, wait_minutes = null, last_reporter = null, report_count = 0,
    last_report_at = null, updated_at = now()
where last_reporter = 'Simulation RUsh';
