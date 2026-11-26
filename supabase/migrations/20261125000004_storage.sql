-- =============================================================================
-- RUsh — Buckets Supabase Storage
--   place-photos   : public (photos des établissements), upload via l'API
--   student-proofs : privé (justificatifs étudiants), lecture via URL signée par l'API
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('place-photos', 'place-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('student-proofs', 'student-proofs', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do nothing;

-- Pas de policy sur storage.objects pour anon/authenticated : seul le back
-- (service_role) écrit. Les photos restent lisibles via l'URL publique du bucket.
