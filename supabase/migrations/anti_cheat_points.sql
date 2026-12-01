-- =============================================================================
-- RUsh — Anti-triche des points d'affluence.
--   1. Position exigée, plus près du lieu (rayon passé par l'API, 200 m par défaut).
--   2. Déplacements impossibles (2 lieux trop éloignés en trop peu de temps) → 0 point.
--   3. 1 signalement payé par lieu et par service (midi / soir), N payés par jour max,
--      plafond journalier abaissé (30 pts).
--   4. Points des signalements « en attente » 24 h avant d'être dépensables
--      (annulables par un admin pendant ce délai).
-- Le signalement reste toujours enregistré (utile pour l'affluence) même sans points.
-- À exécuter une fois dans Supabase > SQL Editor (idempotent).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Traçabilité des signalements
-- ---------------------------------------------------------------------------
alter table public.crowd_reports add column if not exists points_awarded smallint not null default 0;
alter table public.crowd_reports add column if not exists no_points_reason text;
create index if not exists crowd_reports_user_place_time_idx on public.crowd_reports (user_id, place_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Points en attente : crédités dans points_ledger seulement à available_at.
-- profiles.points reste le solde DÉPENSABLE ; profiles.points_pending = en attente.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists points_pending integer not null default 0;

create table if not exists public.pending_points (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  delta        integer not null check (delta > 0),
  reason       text not null,
  ref_id       uuid,
  created_at   timestamptz not null default now(),
  available_at timestamptz not null,
  released_at  timestamptz,
  cancelled_at timestamptz
);
create index if not exists pending_points_open_idx on public.pending_points (user_id, available_at)
  where released_at is null and cancelled_at is null;
create unique index if not exists pending_points_once_idx on public.pending_points (user_id, reason, ref_id)
  where ref_id is not null;
alter table public.pending_points enable row level security;
drop policy if exists "own pending points" on public.pending_points;
create policy "own pending points" on public.pending_points for select to authenticated using (user_id = auth.uid());

-- Points gagnés aujourd'hui (heure de Paris), en attente compris : sert au plafond journalier.
create or replace function public.points_earned_today(p_user uuid)
returns integer language sql stable as $$
  with since as (select (date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris') as t)
  select (
    coalesce((select sum(delta) from public.points_ledger, since
              where user_id = p_user and delta > 0 and reason <> 'admin_adjustment' and created_at >= since.t), 0)
  + coalesce((select sum(delta) from public.pending_points, since
              where user_id = p_user and released_at is null and cancelled_at is null and created_at >= since.t), 0)
  )::integer
$$;

-- Plafond journalier : 30 pts (au lieu de 100), en comptant aussi les points en attente.
create or replace function public.award_points(p_user uuid, p_delta integer, p_reason text,
                                               p_ref uuid default null, p_daily_cap integer default 30)
returns integer language plpgsql as $$
declare
  v_awarded integer := p_delta;
  v_id      uuid;
begin
  if p_delta is null or p_delta = 0 then return 0; end if;

  perform pg_advisory_xact_lock(hashtextextended('points:' || p_user::text, 0));

  if p_delta > 0 and p_reason <> 'admin_adjustment' and p_daily_cap is not null then
    v_awarded := least(p_delta, greatest(p_daily_cap - public.points_earned_today(p_user), 0));
    if v_awarded = 0 then return 0; end if;
  end if;

  insert into public.points_ledger (user_id, delta, reason, ref_id)
  values (p_user, v_awarded, p_reason, p_ref)
  on conflict do nothing
  returning id into v_id;

  return case when v_id is null then 0 else v_awarded end;
end $$;

-- Comme award_points, mais les points restent en attente jusqu'à now() + p_hold.
create or replace function public.award_pending_points(p_user uuid, p_delta integer, p_reason text, p_ref uuid,
                                                       p_hold interval, p_daily_cap integer default 30)
returns integer language plpgsql as $$
declare
  v_awarded integer := p_delta;
  v_id      uuid;
begin
  if p_delta is null or p_delta <= 0 then return 0; end if;

  perform pg_advisory_xact_lock(hashtextextended('points:' || p_user::text, 0));

  if p_daily_cap is not null then
    v_awarded := least(p_delta, greatest(p_daily_cap - public.points_earned_today(p_user), 0));
    if v_awarded = 0 then return 0; end if;
  end if;

  if p_hold is null or p_hold <= interval '0' then
    insert into public.points_ledger (user_id, delta, reason, ref_id)
    values (p_user, v_awarded, p_reason, p_ref)
    on conflict do nothing returning id into v_id;
  else
    insert into public.pending_points (user_id, delta, reason, ref_id, available_at)
    values (p_user, v_awarded, p_reason, p_ref, now() + p_hold)
    on conflict do nothing returning id into v_id;
    if v_id is not null then
      update public.profiles set points_pending = points_pending + v_awarded where id = p_user;
    end if;
  end if;

  return case when v_id is null then 0 else v_awarded end;
end $$;

-- Crédite les points arrivés à échéance (p_user null = tout le monde). Appelée à la lecture
-- du profil, des points, du classement et avant un achat : pas besoin de tâche planifiée.
-- L'écriture dans le journal garde la date de gain d'origine (historique, jours actifs, plafond).
create or replace function public.release_pending_points(p_user uuid default null)
returns integer language plpgsql as $$
declare
  r       record;
  v_count integer := 0;
begin
  for r in
    select * from public.pending_points
    where released_at is null and cancelled_at is null and available_at <= now()
      and (p_user is null or user_id = p_user)
    order by created_at
    for update skip locked
  loop
    insert into public.points_ledger (user_id, delta, reason, ref_id, created_at)
    values (r.user_id, r.delta, r.reason, r.ref_id, r.created_at)
    on conflict do nothing;
    update public.pending_points set released_at = now() where id = r.id;
    update public.profiles set points_pending = greatest(points_pending - r.delta, 0) where id = r.user_id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- Admin : annule les points encore en attente d'un utilisateur (faux signalements).
create or replace function public.cancel_pending_points(p_user uuid)
returns integer language plpgsql as $$
declare
  v_total integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('points:' || p_user::text, 0));
  with c as (
    update public.pending_points set cancelled_at = now()
    where user_id = p_user and released_at is null and cancelled_at is null
    returning delta
  )
  select coalesce(sum(delta), 0) into v_total from c;
  update public.profiles set points_pending = greatest(points_pending - v_total, 0) where id = p_user;
  return v_total;
end $$;

-- ---------------------------------------------------------------------------
-- Signalement d'affluence
-- ---------------------------------------------------------------------------
drop function if exists public.submit_crowd_report(uuid, uuid, smallint, smallint, double precision, double precision,
                                                   boolean, integer, integer, integer, integer);

create or replace function public.submit_crowd_report(
  p_user uuid, p_place uuid, p_level smallint, p_wait smallint default null,
  p_lat double precision default null, p_lng double precision default null,
  p_require_location boolean default true, p_max_distance_m integer default 200,
  p_cooldown_minutes integer default 10, p_hourly_limit integer default 12, p_points integer default 5,
  p_rewarded_per_day integer default 5, p_max_speed_kmh integer default 40,
  p_pending_hours integer default 24, p_trusted boolean default false
) returns jsonb language plpgsql as $$
declare
  v_place   public.places%rowtype;
  v_id      uuid;
  v_pts     integer := 0;
  v_reason  text;
  v_crowd   record;
  v_dist_m  double precision;
  v_prev    record;
  v_km      double precision;
  v_hours   double precision;
  v_paris   timestamp := now() at time zone 'Europe/Paris';
  v_day     timestamptz := date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris';
  v_evening boolean := extract(hour from now() at time zone 'Europe/Paris') >= 16;
begin
  select * into v_place from public.places where id = p_place and is_active;
  if not found then raise exception 'PLACE_NOT_FOUND' using errcode = 'P0001'; end if;

  -- 1. Être sur place (sauf compte de confiance : admin, démo).
  if not p_trusted then
    if p_lat is null or p_lng is null then
      if p_require_location then raise exception 'LOCATION_REQUIRED' using errcode = 'P0001'; end if;
    else
      v_dist_m := public.haversine_km(p_lat, p_lng, v_place.lat, v_place.lng) * 1000;
      if p_max_distance_m is not null and v_dist_m > p_max_distance_m then
        raise exception 'TOO_FAR' using errcode = 'P0001',
          detail = json_build_object('distance_m', round(v_dist_m), 'max_distance_m', p_max_distance_m)::text;
      end if;
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('crowd:' || p_user::text, 0));

  -- Anti-spam des données (bloquant)
  if exists (select 1 from public.crowd_reports
             where user_id = p_user and place_id = p_place
               and created_at > now() - make_interval(mins => p_cooldown_minutes)) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001',
      detail = json_build_object('retry_after_minutes', p_cooldown_minutes)::text;
  end if;

  if (select count(*) from public.crowd_reports
      where user_id = p_user and created_at > now() - interval '1 hour') >= p_hourly_limit then
    raise exception 'RATE_LIMITED' using errcode = 'P0001',
      detail = json_build_object('retry_after_minutes', 60)::text;
  end if;

  -- 2. Déplacement impossible depuis le signalement précédent (3 dernières heures).
  if not p_trusted and p_max_speed_kmh is not null then
    select cr.created_at, pl.lat, pl.lng into v_prev
    from public.crowd_reports cr join public.places pl on pl.id = cr.place_id
    where cr.user_id = p_user and cr.place_id <> p_place and cr.created_at > now() - interval '3 hours'
    order by cr.created_at desc limit 1;
    if found then
      v_km := public.haversine_km(v_prev.lat, v_prev.lng, v_place.lat, v_place.lng);
      v_hours := greatest(extract(epoch from now() - v_prev.created_at) / 3600.0, 1.0 / 3600);
      -- 300 m de marge (imprécision GPS, lieux voisins)
      if v_km > 0.3 and (v_km - 0.3) / v_hours > p_max_speed_kmh then
        v_reason := 'impossible_travel';
      end if;
    end if;
  end if;

  -- 3a. Un seul signalement payé par lieu et par service (midi < 16 h ≤ soir).
  if v_reason is null and exists (
    select 1 from public.crowd_reports
    where user_id = p_user and place_id = p_place and points_awarded > 0 and created_at >= v_day
      and (extract(hour from created_at at time zone 'Europe/Paris') >= 16) = v_evening
  ) then
    v_reason := 'already_rewarded_service';
  end if;

  -- 3b. Nombre de signalements payés par jour.
  if v_reason is null and p_rewarded_per_day is not null and (
    select count(*) from public.crowd_reports
    where user_id = p_user and points_awarded > 0 and created_at >= v_day
  ) >= p_rewarded_per_day then
    v_reason := 'daily_report_limit';
  end if;

  insert into public.crowd_reports (place_id, user_id, level, occupancy, wait_minutes)
  values (p_place, p_user, p_level, public.level_to_occupancy(p_level), p_wait)
  returning id into v_id;

  -- 4. Points en attente (plafond journalier compris).
  if v_reason is null then
    v_pts := public.award_pending_points(p_user, p_points, 'crowd_report', v_id,
                                         make_interval(hours => coalesce(p_pending_hours, 0)));
    if v_pts = 0 and p_points > 0 then v_reason := 'daily_cap'; end if;
  end if;

  update public.crowd_reports set points_awarded = v_pts, no_points_reason = v_reason where id = v_id;

  select * into v_crowd from public.compute_place_crowd(p_place);

  return jsonb_build_object(
    'report_id', v_id,
    'points_awarded', v_pts,
    'points_pending', v_pts > 0 and coalesce(p_pending_hours, 0) > 0,
    'available_at', case when v_pts > 0 and coalesce(p_pending_hours, 0) > 0
                         then now() + make_interval(hours => p_pending_hours) end,
    'no_points_reason', v_reason,
    'crowd', jsonb_build_object(
      'occupancy', v_crowd.occupancy, 'level', v_crowd.level, 'wait_minutes', v_crowd.wait_minutes,
      'report_count', v_crowd.report_count, 'last_report_at', v_crowd.last_report_at,
      'last_reporter', v_crowd.last_reporter)
  );
end $$;

-- Les fonctions métier ne sont exécutables que par le back (clé service_role).
revoke all on function public.points_earned_today(uuid) from public, anon, authenticated;
revoke all on function public.award_points(uuid, integer, text, uuid, integer) from public, anon, authenticated;
revoke all on function public.award_pending_points(uuid, integer, text, uuid, interval, integer) from public, anon, authenticated;
revoke all on function public.release_pending_points(uuid) from public, anon, authenticated;
revoke all on function public.cancel_pending_points(uuid) from public, anon, authenticated;
revoke all on function public.submit_crowd_report(uuid, uuid, smallint, smallint, double precision, double precision,
  boolean, integer, integer, integer, integer, integer, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.points_earned_today(uuid) to service_role;
grant execute on function public.award_points(uuid, integer, text, uuid, integer) to service_role;
grant execute on function public.award_pending_points(uuid, integer, text, uuid, interval, integer) to service_role;
grant execute on function public.release_pending_points(uuid) to service_role;
grant execute on function public.cancel_pending_points(uuid) to service_role;
grant execute on function public.submit_crowd_report(uuid, uuid, smallint, smallint, double precision, double precision,
  boolean, integer, integer, integer, integer, integer, integer, integer, boolean) to service_role;

notify pgrst, 'reload schema';
