-- =============================================================================
-- RUsh — Données de démo (reprises de la maquette, Paris 5e/6e)
-- Coordonnées approximatives, à remplacer par les vraies données.
-- =============================================================================

insert into public.universities (id, name, city) values
  ('10000000-0000-4000-8000-000000000001', 'Sorbonne Université', 'Paris'),
  ('10000000-0000-4000-8000-000000000002', 'Université Sorbonne Nouvelle', 'Paris');

insert into public.university_email_domains (domain, university_id) values
  ('etu.sorbonne-universite.fr', '10000000-0000-4000-8000-000000000001'),
  ('sorbonne-universite.fr',     '10000000-0000-4000-8000-000000000001'),
  ('sorbonne-nouvelle.fr',       '10000000-0000-4000-8000-000000000002');

insert into public.campuses (id, university_id, name, city, lat, lng) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Campus Pierre et Marie Curie (Jussieu)', 'Paris', 48.8467, 2.3553),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Campus Nation', 'Paris', 48.8485, 2.3960);

insert into public.places (id, campus_id, kind, name, address, city, lat, lng, price_level, diets, is_partner) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'ru',    'RU Censier',      '31 rue Geoffroy-Saint-Hilaire, 75005', 'Paris', 48.8406, 2.3537, 1, '{vege}', false),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'ru',    'RU Mabillon',     '3 rue Mabillon, 75006',                'Paris', 48.8530, 2.3355, 1, '{vege}', false),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'ru',    'RU Bullier',      '39 avenue Georges-Bernanos, 75005',    'Paris', 48.8390, 2.3380, 1, '{vege}', false),
  ('30000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'ru',    'RU Cuvier',       '8 bis rue Cuvier, 75005',              'Paris', 48.8448, 2.3566, 1, '{vege}', false),
  ('30000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', 'cafet', 'Cafèt'' Jussieu',  '4 place Jussieu, 75005',               'Paris', 48.8466, 2.3546, 1, '{}', false),
  ('30000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', 'cafet', 'Cafèt'' Sorbonne', '17 rue de la Sorbonne, 75005',         'Paris', 48.8488, 2.3431, 1, '{}', false),
  ('30000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000001', 'cafet', 'Cafèt'' Assas',    '92 rue d''Assas, 75006',               'Paris', 48.8440, 2.3335, 1, '{}', false),
  ('30000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'fast_food',   'O''Tacos Censier',      '12 rue Censier, 75005',     'Paris', 48.8408, 2.3510, 2, '{vege}', true),
  ('30000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'restaurant',  'Bagelstein Mouffetard', '48 rue Mouffetard, 75005',  'Paris', 48.8420, 2.3497, 2, '{vege,sansporc}', true),
  ('30000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000001', 'restaurant',  'Sushi Shop Monge',      '60 rue Monge, 75005',       'Paris', 48.8440, 2.3520, 3, '{sansporc}', true),
  ('30000000-0000-4000-8000-000000000014', '20000000-0000-4000-8000-000000000001', 'coffee_shop', 'Coffee Jussieu',        '2 rue des Fossés-Saint-Bernard, 75005', 'Paris', 48.8478, 2.3560, 2, '{vege}', true);

-- Horaires : RU 11h30-14h en semaine, cafèts 8h-17h, partenaires 11h-23h tous les jours
insert into public.place_opening_hours (place_id, weekday, opens_at, closes_at)
select p.id, d, '11:30', '14:00' from public.places p, generate_series(1, 5) d where p.kind = 'ru';
insert into public.place_opening_hours (place_id, weekday, opens_at, closes_at)
select p.id, d, '08:00', '17:00' from public.places p, generate_series(1, 5) d where p.kind = 'cafet';
insert into public.place_opening_hours (place_id, weekday, opens_at, closes_at)
select p.id, d, '11:00', '23:00' from public.places p, generate_series(1, 7) d where p.is_partner;

insert into public.menus (place_id, menu_date, starter, main, dessert) values
  ('30000000-0000-4000-8000-000000000001', current_date, 'Salade de lentilles corail', 'Bœuf bourguignon, purée', 'Tarte fine aux pommes'),
  ('30000000-0000-4000-8000-000000000002', current_date, 'Carottes râpées citronnées', 'Poulet basquaise, riz', 'Yaourt fermier'),
  ('30000000-0000-4000-8000-000000000003', current_date, 'Velouté de courge', 'Lasagnes végétariennes', 'Fruit de saison'),
  ('30000000-0000-4000-8000-000000000004', current_date, 'Taboulé', 'Curry de pois chiches', 'Compote pomme-poire'),
  ('30000000-0000-4000-8000-000000000005', current_date, null, 'Croque-monsieur maison', 'Cookie pépites choco'),
  ('30000000-0000-4000-8000-000000000006', current_date, null, 'Panini chèvre-miel', 'Muffin myrtille'),
  ('30000000-0000-4000-8000-000000000007', current_date, null, 'Wrap poulet-crudités', 'Brownie');

insert into public.offers (place_id, title, description, discount_label, code, diets, premium_only, redemption_ttl_minutes) values
  ('30000000-0000-4000-8000-000000000011', 'Tacos Falafel ou Poulet', 'Sur présentation du code en caisse', '-30%', 'RUSH24',   '{vege}', true, 90),
  ('30000000-0000-4000-8000-000000000012', 'Bagel Avocado-Crudités',  'Valable sur place ou à emporter',      '-20%', 'VEGGIE10', '{vege,sansporc}', true, 120),
  ('30000000-0000-4000-8000-000000000013', 'Poké Saumon Avocat',      'Midi uniquement',                      '-15%', 'POKE15',   '{sansporc}', true, 75),
  ('30000000-0000-4000-8000-000000000014', 'Café + viennoiserie',     'Offre de bienvenue, sans Premium',     '-10%', 'HELLO10',  '{}', false, 60);
