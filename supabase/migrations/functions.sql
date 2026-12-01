-- =============================================================================
-- RUsh — Fonctions métier, triggers et vues
-- Les erreurs métier sont levées avec un code lisible (ex : 'RATE_LIMITED')
-- que l'API NestJS traduit en code HTTP (voir back/src/common/errors).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Utilitaires
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger places_updated_at before update on public.places
  for each row execute function public.set_updated_at();
create trigger menus_updated_at before update on public.menus
  for each row execute function public.set_updated_at();
create trigger reviews_updated_at before update on public.reviews
  for each row execute function public.set_updated_at();
create trigger offers_updated_at before update on public.offers
  for each row execute function public.set_updated_at();

-- Distance en kilomètres (formule de haversine)
create or replace function public.haversine_km(lat1 double precision, lng1 double precision,
                                                lat2 double precision, lng2 double precision)
returns double precision language sql immutable parallel safe as $$
  select 2 * 6371 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ))
$$;

-- Seuils identiques à la maquette : vert < 40 <= orange < 75 <= rouge
create or replace function public.crowd_level(p_occupancy integer)
returns text language sql immutable parallel safe as $$
  select case
    when p_occupancy is null then null
    when p_occupancy < 40 then 'green'
    when p_occupancy < 75 then 'orange'
    else 'red'
  end
$$;

create or replace function public.level_to_occupancy(p_level smallint)
returns smallint language sql immutable parallel safe as $$
  select (case p_level when 1 then 25 when 2 then 60 when 3 then 90 end)::smallint
$$;

-- Ouvert à un instant donné ? (heure de Paris). NULL si aucun horaire renseigné.
create or replace function public.is_place_open(p_place uuid, p_at timestamptz default now())
returns boolean language sql stable as $$
  with t as (
    select extract(isodow from (p_at at time zone 'Europe/Paris'))::smallint as d,
           (p_at at time zone 'Europe/Paris')::time as tm
  )
  select case
    when not exists (select 1 from public.place_opening_hours h where h.place_id = p_place) then null
    else exists (
      select 1 from public.place_opening_hours h, t
      where h.place_id = p_place and (
        (h.opens_at < h.closes_at and h.weekday = t.d and t.tm >= h.opens_at and t.tm < h.closes_at)
        or (h.opens_at > h.closes_at and h.weekday = t.d and t.tm >= h.opens_at)
        or (h.opens_at > h.closes_at and h.weekday = (case when t.d = 1 then 7 else t.d - 1 end) and t.tm < h.closes_at)
      )
    )
  end
$$;

-- ---------------------------------------------------------------------------
-- Création automatique du profil à l'inscription (Supabase Auth)
-- Statut "verified" si le domaine de l'email est un domaine universitaire connu.
-- (Garder "Confirm email" activé dans Supabase Auth : sinon n'importe qui
--  pourrait s'inscrire avec l'adresse universitaire d'un autre.)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_domain text := lower(split_part(coalesce(new.email, ''), '@', 2));
  v_match  boolean;
begin
  select exists (
    select 1 from public.university_email_domains d
    where v_domain = d.domain or v_domain like '%.' || d.domain
  ) into v_match;

  insert into public.profiles (id, display_name, student_status)
  values (
    new.id,
    nullif(left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 60), ''),
    case when v_match then 'verified' else 'unverified' end
  );

  if v_match then
    insert into public.student_verifications (user_id, method, status, reviewed_at)
    values (new.id, 'email_domain', 'approved', now());
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Points
-- ---------------------------------------------------------------------------
create or replace function public.apply_points_ledger()
returns trigger language plpgsql as $$
begin
  update public.profiles set points = points + new.delta where id = new.user_id;
  return new;
end $$;

create trigger points_ledger_apply after insert on public.points_ledger
  for each row execute function public.apply_points_ledger();

-- Crédite des points avec un plafond journalier (heure de Paris) et sans doublon
-- (même user + reason + ref_id). Retourne le nombre de points réellement crédités.
create or replace function public.award_points(p_user uuid, p_delta integer, p_reason text,
                                               p_ref uuid default null, p_daily_cap integer default 100)
returns integer language plpgsql as $$
declare
  v_earned  integer;
  v_awarded integer := p_delta;
  v_id      uuid;
begin
  if p_delta is null or p_delta = 0 then return 0; end if;

  -- sérialise les crédits d'un même utilisateur
  perform pg_advisory_xact_lock(hashtextextended('points:' || p_user::text, 0));

  if p_delta > 0 and p_reason <> 'admin_adjustment' and p_daily_cap is not null then
    select coalesce(sum(delta), 0) into v_earned
    from public.points_ledger
    where user_id = p_user and delta > 0 and reason <> 'admin_adjustment'
      and created_at >= (date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris');
    v_awarded := least(p_delta, greatest(p_daily_cap - v_earned, 0));
    if v_awarded = 0 then return 0; end if;
  end if;

  insert into public.points_ledger (user_id, delta, reason, ref_id)
  values (p_user, v_awarded, p_reason, p_ref)
  on conflict do nothing
  returning id into v_id;

  return case when v_id is null then 0 else v_awarded end;
end $$;

-- Classement : total depuis p_since (ou total global si NULL), filtrable par campus
create or replace function public.leaderboard(p_campus uuid default null, p_since timestamptz default null,
                                              p_limit integer default 20)
returns table (rank bigint, user_id uuid, username text, display_name text, points bigint)
language sql stable as $$
  with scores as (
    select p.id, p.username, p.display_name,
           case when p_since is null then p.points::bigint
                else coalesce((select sum(l.delta) from public.points_ledger l
                               where l.user_id = p.id and l.created_at >= p_since), 0)
           end as pts
    from public.profiles p
    where (p_campus is null or p.campus_id = p_campus) and p.role = 'student'
  )
  select rank() over (order by pts desc), id, username, display_name, pts
  from scores
  where pts > 0
  order by pts desc, username nulls last
  limit least(greatest(p_limit, 1), 100)
$$;

-- ---------------------------------------------------------------------------
-- Affluence (crowdsourcing)
-- ---------------------------------------------------------------------------
-- Moyenne pondérée des signalements récents : un signalement perd la moitié
-- de son poids toutes les ~7 minutes (exp(-age/10)).
create or replace function public.compute_place_crowd(p_place uuid, p_window_minutes integer default 30)
returns table (occupancy integer, level text, wait_minutes integer, report_count integer,
               last_report_at timestamptz, last_reporter text)
language sql stable as $$
  with r as (
    select c.occupancy, c.wait_minutes, c.created_at, c.user_id,
           exp(-extract(epoch from (now() - c.created_at)) / 600.0) as w
    from public.crowd_reports c
    where c.place_id = p_place
      and c.created_at >= now() - make_interval(mins => p_window_minutes)
  ), agg as (
    select round(sum(occupancy * w) / nullif(sum(w), 0))::integer as occ,
           round(sum(wait_minutes * w) filter (where wait_minutes is not null)
                 / nullif(sum(w) filter (where wait_minutes is not null), 0))::integer as wait,
           count(*)::integer as n,
           max(created_at) as last_at
    from r
  )
  select agg.occ, public.crowd_level(agg.occ), agg.wait, agg.n, agg.last_at,
         (select coalesce(p.display_name, p.username) from r join public.profiles p on p.id = r.user_id
          order by r.created_at desc limit 1)
  from agg
$$;

create or replace function public.refresh_place_crowd_status()
returns trigger language plpgsql as $$
begin
  insert into public.place_crowd_status as s
    (place_id, occupancy, level, wait_minutes, report_count, last_report_at, last_reporter, updated_at)
  select new.place_id, c.occupancy, c.level, c.wait_minutes, c.report_count, c.last_report_at, c.last_reporter, now()
  from public.compute_place_crowd(new.place_id) c
  on conflict (place_id) do update set
    occupancy = excluded.occupancy, level = excluded.level, wait_minutes = excluded.wait_minutes,
    report_count = excluded.report_count, last_report_at = excluded.last_report_at,
    last_reporter = excluded.last_reporter, updated_at = now();
  return new;
end $$;

create trigger crowd_reports_refresh_status after insert on public.crowd_reports
  for each row execute function public.refresh_place_crowd_status();

-- Courbe d'affluence typique par créneau de 30 min (même jour de semaine, N dernières semaines)
create or replace function public.place_crowd_curve(p_place uuid, p_weekday integer default null,
                                                    p_weeks integer default 4)
returns table (slot time, occupancy integer, samples integer)
language sql stable as $$
  select (date_trunc('hour', local_ts) + case when extract(minute from local_ts) >= 30
                                              then interval '30 min' else interval '0' end)::time as slot,
         round(avg(occupancy))::integer,
         count(*)::integer
  from (
    select c.occupancy, c.created_at at time zone 'Europe/Paris' as local_ts
    from public.crowd_reports c
    where c.place_id = p_place
      and c.created_at >= now() - make_interval(weeks => p_weeks)
  ) x
  where extract(isodow from local_ts) = coalesce(p_weekday, extract(isodow from now() at time zone 'Europe/Paris'))
  group by 1
  order by 1
$$;

-- Signalement atomique : anti-spam + contrôle de distance + crédit de points
create or replace function public.submit_crowd_report(
  p_user uuid, p_place uuid, p_level smallint, p_wait smallint default null,
  p_lat double precision default null, p_lng double precision default null,
  p_require_location boolean default true, p_max_distance_m integer default 500,
  p_cooldown_minutes integer default 10, p_hourly_limit integer default 12, p_points integer default 5
) returns jsonb language plpgsql as $$
declare
  v_place  public.places%rowtype;
  v_id     uuid;
  v_pts    integer;
  v_crowd  record;
  v_dist_m double precision;
begin
  select * into v_place from public.places where id = p_place and is_active;
  if not found then raise exception 'PLACE_NOT_FOUND' using errcode = 'P0001'; end if;

  if p_lat is null or p_lng is null then
    if p_require_location then raise exception 'LOCATION_REQUIRED' using errcode = 'P0001'; end if;
  else
    v_dist_m := public.haversine_km(p_lat, p_lng, v_place.lat, v_place.lng) * 1000;
    if p_max_distance_m is not null and v_dist_m > p_max_distance_m then
      raise exception 'TOO_FAR' using errcode = 'P0001',
        detail = json_build_object('distance_m', round(v_dist_m), 'max_distance_m', p_max_distance_m)::text;
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('crowd:' || p_user::text, 0));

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

  insert into public.crowd_reports (place_id, user_id, level, occupancy, wait_minutes)
  values (p_place, p_user, p_level, public.level_to_occupancy(p_level), p_wait)
  returning id into v_id;

  v_pts := public.award_points(p_user, p_points, 'crowd_report', v_id);

  select * into v_crowd from public.compute_place_crowd(p_place);

  return jsonb_build_object(
    'report_id', v_id,
    'points_awarded', v_pts,
    'crowd', jsonb_build_object(
      'occupancy', v_crowd.occupancy, 'level', v_crowd.level, 'wait_minutes', v_crowd.wait_minutes,
      'report_count', v_crowd.report_count, 'last_report_at', v_crowd.last_report_at,
      'last_reporter', v_crowd.last_reporter)
  );
end $$;

-- ---------------------------------------------------------------------------
-- Avis
-- ---------------------------------------------------------------------------
create or replace function public.create_review(p_user uuid, p_place uuid, p_rating smallint,
                                                p_comment text default null, p_points integer default 10)
returns jsonb language plpgsql as $$
declare
  v_review public.reviews%rowtype;
  v_pts    integer;
begin
  if not exists (select 1 from public.places where id = p_place and is_active) then
    raise exception 'PLACE_NOT_FOUND' using errcode = 'P0001';
  end if;

  begin
    insert into public.reviews (place_id, user_id, rating, comment)
    values (p_place, p_user, p_rating, nullif(trim(p_comment), ''))
    returning * into v_review;
  exception when unique_violation then
    raise exception 'ALREADY_REVIEWED' using errcode = 'P0001';
  end;

  -- 1 seul crédit par lieu, même si l'avis est supprimé puis recréé
  v_pts := public.award_points(p_user, p_points, 'review', p_place);

  return jsonb_build_object('review', to_jsonb(v_review), 'points_awarded', v_pts);
end $$;

-- ---------------------------------------------------------------------------
-- Offres : utilisation (révélation du code)
-- ---------------------------------------------------------------------------
create or replace function public.redeem_offer(p_user uuid, p_offer uuid, p_points integer default 2)
returns jsonb language plpgsql as $$
declare
  v_offer   public.offers%rowtype;
  v_profile public.profiles%rowtype;
  v_red     public.offer_redemptions%rowtype;
  v_pts     integer := 0;
begin
  select * into v_offer from public.offers where id = p_offer for update;
  if not found then raise exception 'OFFER_NOT_FOUND' using errcode = 'P0001'; end if;

  if v_offer.status <> 'active' or now() < v_offer.starts_at
     or (v_offer.ends_at is not null and now() >= v_offer.ends_at) then
    raise exception 'OFFER_INACTIVE' using errcode = 'P0001';
  end if;

  select * into v_profile from public.profiles where id = p_user;
  if not found then raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0001'; end if;
  if v_profile.student_status <> 'verified' then
    raise exception 'STUDENT_NOT_VERIFIED' using errcode = 'P0001';
  end if;
  if v_offer.premium_only and (v_profile.premium_until is null or v_profile.premium_until < now()) then
    raise exception 'PREMIUM_REQUIRED' using errcode = 'P0001';
  end if;

  select * into v_red from public.offer_redemptions
  where offer_id = p_offer and user_id = p_user
    and redeemed_on = (now() at time zone 'Europe/Paris')::date;

  if found then
    return jsonb_build_object('redemption_id', v_red.id, 'code', v_offer.code,
      'revealed_at', v_red.revealed_at, 'expires_at', v_red.expires_at,
      'already_redeemed', true, 'points_awarded', 0);
  end if;

  if v_offer.max_redemptions is not null
     and (select count(*) from public.offer_redemptions where offer_id = p_offer) >= v_offer.max_redemptions then
    raise exception 'OFFER_SOLD_OUT' using errcode = 'P0001';
  end if;

  insert into public.offer_redemptions (offer_id, user_id, expires_at)
  values (p_offer, p_user, now() + make_interval(mins => v_offer.redemption_ttl_minutes))
  returning * into v_red;

  -- points crédités une seule fois par offre
  v_pts := public.award_points(p_user, p_points, 'offer_redeemed', p_offer);

  return jsonb_build_object('redemption_id', v_red.id, 'code', v_offer.code,
    'revealed_at', v_red.revealed_at, 'expires_at', v_red.expires_at,
    'already_redeemed', false, 'points_awarded', v_pts);
end $$;

-- ---------------------------------------------------------------------------
-- Recherche & suggestions
-- ---------------------------------------------------------------------------
-- Une seule requête pour la barre de recherche : filtres + tri + pagination + total.
-- L'affluence affichée vient de place_crowd_status (ignorée si > 45 min).
create or replace function public.search_places(
  p_q text default null, p_kinds text[] default null, p_campus uuid default null,
  p_price_max smallint default null, p_diet text default null, p_has_offer boolean default null,
  p_open_now boolean default null, p_lat double precision default null, p_lng double precision default null,
  p_radius_km double precision default null, p_sort text default 'relevance',
  p_limit integer default 20, p_offset integer default 0
) returns table (
  id uuid, campus_id uuid, kind text, name text, address text, city text, lat double precision,
  lng double precision, price_level smallint, diets text[], is_partner boolean, cover_photo_path text,
  distance_m integer, occupancy integer, crowd_level text, wait_minutes integer, crowd_updated_at timestamptz,
  rating_avg numeric, rating_count integer, active_offers integer, best_discount text, is_open boolean,
  total_count bigint
) language sql stable as $$
  with base as (
    select p.*,
      case when p_lat is not null and p_lng is not null
           then round(public.haversine_km(p_lat, p_lng, p.lat, p.lng) * 1000)::integer end as dist_m,
      case when s.last_report_at > now() - interval '45 minutes' then s.occupancy::integer end as occ,
      case when s.last_report_at > now() - interval '45 minutes' then s.wait_minutes::integer end as wait,
      s.last_report_at as crowd_at,
      r.avg_rating, coalesce(r.cnt, 0)::integer as cnt,
      coalesce(o.cnt, 0)::integer as offers_cnt, o.best,
      public.is_place_open(p.id) as open_now
    from public.places p
    left join public.place_crowd_status s on s.place_id = p.id
    left join lateral (select round(avg(rating), 1) as avg_rating, count(*) as cnt
                       from public.reviews where place_id = p.id) r on true
    left join lateral (select count(*) as cnt, (array_agg(discount_label order by created_at desc))[1] as best
                       from public.offers
                       where place_id = p.id and status = 'active' and starts_at <= now()
                         and (ends_at is null or ends_at > now())) o on true
    where p.is_active
      and (p_q is null or p.name ilike '%' || p_q || '%' or p.address ilike '%' || p_q || '%'
           or p.description ilike '%' || p_q || '%')
      and (p_kinds is null or p.kind = any(p_kinds))
      and (p_campus is null or p.campus_id = p_campus)
      and (p_price_max is null or p.price_level <= p_price_max)
      and (p_diet is null or p_diet = any(p.diets))
      and (p_lat is null or p_lng is null or p_radius_km is null
           or (p.lat between p_lat - p_radius_km / 111.0 and p_lat + p_radius_km / 111.0
               and public.haversine_km(p_lat, p_lng, p.lat, p.lng) <= p_radius_km))
  ), filtered as (
    select * from base
    where (p_has_offer is null or (p_has_offer = (offers_cnt > 0)))
      and (p_open_now is null or not p_open_now or open_now is true)
  )
  select f.id, f.campus_id, f.kind, f.name, f.address, f.city, f.lat, f.lng, f.price_level, f.diets,
         f.is_partner, f.cover_photo_path, f.dist_m, f.occ, public.crowd_level(f.occ), f.wait, f.crowd_at,
         f.avg_rating, f.cnt, f.offers_cnt, f.best, f.open_now,
         count(*) over ()
  from filtered f
  order by
    case when p_sort = 'distance' then f.dist_m end asc nulls last,
    case when p_sort = 'crowd' then f.occ end asc nulls last,
    case when p_sort = 'rating' then f.avg_rating end desc nulls last,
    case when p_sort = 'relevance' and p_q is not null then (lower(f.name) like lower(p_q) || '%')::int end desc,
    f.dist_m asc nulls last,
    f.name asc
  limit least(greatest(p_limit, 1), 50)
  offset greatest(p_offset, 0)
$$;

-- Note moyenne + répartition des notes d'un lieu
create or replace function public.place_rating_summary(p_place uuid)
returns table (average numeric, count integer, distribution jsonb)
language sql stable as $$
  select round(avg(rating), 1), count(*)::integer,
         jsonb_build_object('1', count(*) filter (where rating = 1), '2', count(*) filter (where rating = 2),
                            '3', count(*) filter (where rating = 3), '4', count(*) filter (where rating = 4),
                            '5', count(*) filter (where rating = 5))
  from public.reviews where place_id = p_place
$$;
