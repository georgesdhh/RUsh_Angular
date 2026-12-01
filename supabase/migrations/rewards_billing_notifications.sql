-- =============================================================================
-- RUsh — Notifications, Pass Premium (paiement fictif + codes promo),
--        boutique de points (codes débloquables avec les points gagnés).
-- À exécuter une fois dans Supabase > SQL Editor (idempotent).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Points : on distingue le SOLDE (dépensable) des points GAGNÉS (niveau, classement).
-- Dépenser des points en boutique ne fait donc pas baisser le niveau ni le rang.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists points_earned integer not null default 0;

update public.profiles p
set points_earned = coalesce((
  select sum(l.delta) from public.points_ledger l
  where l.user_id = p.id and l.delta > 0
), 0);

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.points_ledger'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%reason%'
  loop
    execute format('alter table public.points_ledger drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.points_ledger add constraint points_ledger_reason_check
  check (reason in ('crowd_report', 'review', 'offer_redeemed', 'admin_adjustment', 'reward_purchase'));

create or replace function public.apply_points_ledger()
returns trigger language plpgsql as $$
begin
  update public.profiles
  set points = points + new.delta,
      points_earned = points_earned + greatest(new.delta, 0)
  where id = new.user_id;
  return new;
end $$;

-- Classement : basé sur les points GAGNÉS (les achats en boutique ne comptent pas).
create or replace function public.leaderboard(p_campus uuid default null, p_since timestamptz default null,
                                              p_limit integer default 20)
returns table (rank bigint, user_id uuid, username text, display_name text, points bigint)
language sql stable as $$
  with scores as (
    select p.id, p.username, p.display_name,
           case when p_since is null then p.points_earned::bigint
                else coalesce((select sum(l.delta) from public.points_ledger l
                               where l.user_id = p.id and l.delta > 0 and l.created_at >= p_since), 0)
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
-- Notifications (écrites par le back uniquement)
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('student_verified', 'student_rejected', 'premium_activated', 'reward_purchased', 'info')),
  title      text not null check (char_length(title) <= 120),
  body       text check (char_length(body) <= 500),
  link       text check (char_length(link) <= 200),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;

-- ---------------------------------------------------------------------------
-- Codes promo du Pass Premium (WINTER10…) et codes personnels achetés avec des points
-- ---------------------------------------------------------------------------
create table if not exists public.promo_codes (
  code        text primary key check (code ~ '^[A-Z0-9_-]{3,30}$'),
  description text check (char_length(description) <= 200),
  percent_off integer not null check (percent_off between 1 and 100),
  owner_id    uuid references public.profiles(id) on delete cascade, -- null = code public
  max_uses    integer check (max_uses > 0),
  uses        integer not null default 0,
  expires_at  timestamptz,
  active      boolean not null default true,
  source      text not null default 'campaign' check (source in ('campaign', 'reward')),
  created_at  timestamptz not null default now()
);
alter table public.promo_codes enable row level security;

insert into public.promo_codes (code, description, percent_off, max_uses, expires_at) values
  ('WINTER10',    'Offre d’hiver : -10 % sur le Pass Premium',          10, null, '2027-03-21T00:00:00+01'),
  ('RUSH20',      '-20 % sur le Pass Premium',                           20, 500,  null),
  ('BIENVENUE50', 'Bienvenue sur RUsh : -50 % sur ton premier Pass',     50, 200,  '2027-06-30T00:00:00+02')
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Boutique : récompenses achetables avec des points
-- ---------------------------------------------------------------------------
create table if not exists public.rewards (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('premium_discount', 'partner_code')),
  title        text not null check (char_length(title) between 3 and 80),
  description  text check (char_length(description) <= 300),
  emoji        text,
  points_cost  integer not null check (points_cost > 0),
  percent_off  integer check (percent_off between 1 and 100),
  partner_name text,
  stock        integer check (stock >= 0), -- null = illimité
  active       boolean not null default true,
  position     integer not null default 0,
  created_at   timestamptz not null default now(),
  check (kind <> 'premium_discount' or percent_off is not null)
);
alter table public.rewards enable row level security;

create table if not exists public.reward_purchases (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  reward_id    uuid not null references public.rewards(id) on delete restrict,
  code         text not null unique,
  points_spent integer not null,
  used_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists reward_purchases_user_idx on public.reward_purchases (user_id, created_at desc);
alter table public.reward_purchases enable row level security;

insert into public.rewards (id, kind, title, description, emoji, points_cost, percent_off, partner_name, stock, position) values
  ('70000000-0000-4000-8000-000000000001', 'premium_discount', '-10 % sur le Pass Premium', 'Code personnel à utiliser au paiement du Pass.', '🎟️', 50,  10,  null, null, 1),
  ('70000000-0000-4000-8000-000000000002', 'premium_discount', '-25 % sur le Pass Premium', 'Code personnel à utiliser au paiement du Pass.', '🎫', 120, 25,  null, null, 2),
  ('70000000-0000-4000-8000-000000000003', 'premium_discount', '-50 % sur le Pass Premium', 'Code personnel à utiliser au paiement du Pass.', '💎', 250, 50,  null, null, 3),
  ('70000000-0000-4000-8000-000000000004', 'premium_discount', 'Pass Premium offert',       'Un mois ou un an de Premium sans rien payer.',  '👑', 500, 100, null, null, 4),
  ('70000000-0000-4000-8000-000000000011', 'partner_code', 'Boisson offerte',      'À présenter en caisse chez une enseigne partenaire RUsh.', '🥤', 80,  null, 'Enseignes partenaires', 200, 10),
  ('70000000-0000-4000-8000-000000000012', 'partner_code', 'Dessert offert',       'Pour l’achat d’un menu chez une enseigne partenaire.',     '🍩', 100, null, 'Enseignes partenaires', 200, 11),
  ('70000000-0000-4000-8000-000000000013', 'partner_code', '-15 % sur ton menu',   'Réduction sur un menu chez une enseigne partenaire.',     '🍔', 150, null, 'Enseignes partenaires', 100, 12)
on conflict (id) do nothing;

-- Achat atomique : vérifie le solde, débite les points, génère le code personnel.
create or replace function public.purchase_reward(p_user uuid, p_reward uuid)
returns table (purchase_id uuid, code text, balance integer)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  r        public.rewards;
  v_points integer;
  v_code   text;
  v_id     uuid;
begin
  select * into r from public.rewards where id = p_reward and active for update;
  if not found then raise exception 'REWARD_NOT_FOUND' using errcode = 'P0001'; end if;
  if r.stock is not null and r.stock <= 0 then raise exception 'REWARD_SOLD_OUT' using errcode = 'P0001'; end if;

  select points into v_points from public.profiles where id = p_user for update;
  if v_points is null then raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0001'; end if;
  if v_points < r.points_cost then
    raise exception 'NOT_ENOUGH_POINTS' using errcode = 'P0001',
      detail = json_build_object('balance', v_points, 'cost', r.points_cost)::text;
  end if;

  v_code := (case when r.kind = 'premium_discount' then 'PTS-' else 'RUSH-' end)
            || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.reward_purchases (user_id, reward_id, code, points_spent)
  values (p_user, r.id, v_code, r.points_cost)
  returning id into v_id;

  insert into public.points_ledger (user_id, delta, reason, ref_id)
  values (p_user, -r.points_cost, 'reward_purchase', v_id);

  if r.stock is not null then update public.rewards set stock = stock - 1 where id = r.id; end if;

  if r.kind = 'premium_discount' then
    insert into public.promo_codes (code, description, percent_off, owner_id, max_uses, source, expires_at)
    values (v_code, r.title, r.percent_off, p_user, 1, 'reward', now() + interval '90 days');
  end if;

  return query select v_id, v_code, (select p.points from public.profiles p where p.id = p_user);
end $$;

-- ---------------------------------------------------------------------------
-- Paiements du Pass Premium (FICTIFS : aucune carte n'est débitée, on ne stocke que les 4 derniers chiffres)
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles(id) on delete cascade,
  plan           text not null check (plan in ('monthly', 'yearly')),
  original_cents integer not null check (original_cents >= 0),
  amount_cents   integer not null check (amount_cents >= 0),
  promo_code     text references public.promo_codes(code) on delete set null,
  card_last4     text check (card_last4 ~ '^[0-9]{4}$'),
  card_brand     text,
  premium_until  timestamptz not null,
  created_at     timestamptz not null default now()
);
create index if not exists payments_user_idx on public.payments (user_id, created_at desc);
alter table public.payments enable row level security;

-- Consomme le code promo (si fourni), prolonge le Premium et enregistre le paiement, en une transaction.
create or replace function public.activate_premium(p_user uuid, p_plan text, p_original_cents integer,
                                                   p_promo text default null, p_last4 text default null,
                                                   p_brand text default null)
returns table (payment_id uuid, amount_cents integer, percent_off integer, premium_until timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  pc       public.promo_codes;
  v_pct    integer := 0;
  v_amount integer := p_original_cents;
  v_base   timestamptz;
  v_until  timestamptz;
  v_id     uuid;
begin
  if p_plan not in ('monthly', 'yearly') then raise exception 'INVALID_INPUT' using errcode = 'P0001'; end if;

  if p_promo is not null and p_promo <> '' then
    select * into pc from public.promo_codes where code = upper(p_promo) for update;
    if not found or not pc.active
       or (pc.expires_at is not null and pc.expires_at < now())
       or (pc.max_uses is not null and pc.uses >= pc.max_uses)
       or (pc.owner_id is not null and pc.owner_id <> p_user) then
      raise exception 'INVALID_PROMO_CODE' using errcode = 'P0001';
    end if;
    v_pct := pc.percent_off;
    v_amount := round(p_original_cents * (100 - pc.percent_off) / 100.0);
    update public.promo_codes set uses = uses + 1 where code = pc.code;
    update public.reward_purchases set used_at = now() where code = pc.code;
  end if;

  select greatest(coalesce(p.premium_until, now()), now()) into v_base
  from public.profiles p where p.id = p_user for update;
  if v_base is null then raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0001'; end if;
  v_until := v_base + case p_plan when 'monthly' then interval '1 month' else interval '1 year' end;

  update public.profiles set premium_until = v_until where id = p_user;
  insert into public.payments (user_id, plan, original_cents, amount_cents, promo_code, card_last4, card_brand, premium_until)
  values (p_user, p_plan, p_original_cents, v_amount, pc.code, p_last4, p_brand, v_until)
  returning id into v_id;

  return query select v_id, v_amount, v_pct, v_until;
end $$;

revoke execute on function public.purchase_reward(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.activate_premium(uuid, text, integer, text, text, text) from public, anon, authenticated;
-- Seul le back (clé service_role) peut appeler ces fonctions.
grant execute on function public.purchase_reward(uuid, uuid) to service_role;
grant execute on function public.activate_premium(uuid, text, integer, text, text, text) to service_role;
