#!/usr/bin/env node
/**
 * Import des fast-foods, restaurants et boulangeries autour de chaque campus depuis OpenStreetMap
 * (API Overpass, gratuite, sans clé). Données © contributeurs OpenStreetMap, licence ODbL.
 *
 *   npm run import:osm                      → tous les campus, rayon 1000 m
 *   npm run import:osm -- --radius 600      → rayon personnalisé (m)
 *   npm run import:osm -- --campus <uuid>   → un seul campus
 *   npm run import:osm -- --dry-run         → n'écrit rien, affiche ce qui serait importé
 *   npm run import:osm -- --refresh         → refait aussi les campus déjà importés (mise à jour)
 *
 * Chaque campus est enregistré dès qu'il est traité : si l'import est interrompu, relancer la même
 * commande reprend seulement les campus manquants.
 *
 * Relançable sans doublons (clé : places.osm_id). Les lieux déjà partenaires ou modifiés
 * gardent leur statut partenaire, leurs offres et leur photo ; nom / adresse / horaires sont mis à jour.
 * Prérequis : migration supabase/migrations/osm_import.sql appliquée.
 */
import { createClient } from '@supabase/supabase-js';

// Serveurs publics Overpass (on passe au suivant si l'un est surchargé)
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const USER_AGENT = 'RUsh-student-project/1.0 (import OpenStreetMap)';
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

// ------------------------------------------------------------------ arguments
const args = process.argv.slice(2);
const arg = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const RADIUS = Number(arg('radius', 1000));
const ONLY_CAMPUS = arg('campus', null);
const DRY_RUN = args.includes('--dry-run');

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('❌ SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquants (lance via « npm run import:osm » depuis back/).');
  process.exit(1);
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ Overpass
async function overpass(query) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const url = OVERPASS[attempt % OVERPASS.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
        body: new URLSearchParams({ data: query }),
      });
      if (res.status === 429 || res.status === 504 || res.status === 503) throw new Error(`HTTP ${res.status} (serveur occupé)`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()).elements ?? [];
    } catch (e) {
      const wait = Math.min(5000 * (attempt + 1), 30000);
      console.warn(`   ⚠️  ${new URL(url).host} : ${e.message}, essai sur un autre serveur dans ${wait / 1000} s…`);
      await sleep(wait);
    }
  }
  throw new Error('Overpass indisponible après plusieurs essais');
}

const queryFor = (lat, lng) => `[out:json][timeout:90];
(
  nwr["amenity"="fast_food"]["name"](around:${RADIUS},${lat},${lng});
  nwr["amenity"="restaurant"]["name"](around:${RADIUS},${lat},${lng});
  nwr["shop"="bakery"]["name"](around:${RADIUS},${lat},${lng});
);
out tags center;`;

// ------------------------------------------------------------------ conversions
function kindOf(t) {
  if (t.shop === 'bakery') return 'bakery';
  if (t.amenity === 'fast_food') return 'fast_food';
  return 'restaurant';
}

const yes = (v) => v === 'yes' || v === 'only';
function dietsOf(t) {
  const cuisine = (t.cuisine ?? '').toLowerCase();
  const d = new Set();
  if (yes(t['diet:vegan']) || cuisine.includes('vegan')) d.add('vegan').add('vege');
  if (yes(t['diet:vegetarian']) || cuisine.includes('vegetarian')) d.add('vege');
  if (yes(t['diet:halal'])) d.add('halal');
  if (yes(t['diet:kosher'])) d.add('casher');
  if (yes(t['diet:gluten_free'])) d.add('sans_gluten');
  return [...d];
}

function addressOf(t) {
  const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  const full = [street, t['addr:postcode']].filter(Boolean).join(', ');
  return (full || t['addr:place'] || 'Adresse non renseignée').slice(0, 255);
}

const cleanPhone = (p) => {
  const v = (p ?? '').split(';')[0].trim();
  return /^\+?[0-9 .-]{6,20}$/.test(v) ? v : null;
};
const cleanWebsite = (w) => {
  const v = (w ?? '').split(';')[0].trim();
  if (!v) return null;
  const url = /^https?:\/\//.test(v) ? v : `https://${v}`;
  return url.length <= 500 ? url : null;
};

/** Prix : OpenStreetMap n'en a presque jamais ; fast-food et boulangerie = « petit budget ». */
const priceOf = (kind) => (kind === 'restaurant' ? null : 1);

/**
 * Horaires OSM simples → [{weekday 1-7, opens_at, closes_at}].
 * Gère : « Mo-Fr 11:30-14:30,18:30-22:00; Sa 12:00-15:00; Su off », « 24/7 », « Mo-Su 09:00-02:00 ».
 * Formats exotiques (PH, mois, « sunrise »…) → null (horaires inconnus, le lieu reste affiché).
 */
function parseHours(raw) {
  if (!raw) return null;
  const s = raw.trim();
  if (s === '24/7') return DAYS.map((_, i) => ({ weekday: i + 1, opens_at: '00:00', closes_at: '23:59' }));
  const out = new Map();
  for (const rule of s.split(';').map((r) => r.trim()).filter(Boolean)) {
    if (/^PH\b/.test(rule)) continue; // jours fériés : ignorés
    const m = rule.match(/^((?:[A-Z][a-z](?:-[A-Z][a-z])?)(?:,(?:[A-Z][a-z](?:-[A-Z][a-z])?))*)?(?:,PH)?\s*(.*)$/);
    if (!m) return null;
    const dayPart = m[1] ?? 'Mo-Su';
    const timePart = m[2].trim();
    const days = new Set();
    for (const chunk of dayPart.split(',')) {
      const [a, b] = chunk.split('-');
      const ia = DAYS.indexOf(a);
      const ib = b ? DAYS.indexOf(b) : ia;
      if (ia < 0 || ib < 0) return null;
      for (let i = ia; ; i = (i + 1) % 7) {
        days.add(i + 1);
        if (i === ib) break;
      }
    }
    for (const d of days) out.delete(d); // une règle plus loin remplace la précédente (sémantique OSM)
    if (/^(off|closed)$/i.test(timePart)) continue;
    const ranges = [];
    for (const span of timePart.split(',').map((x) => x.trim())) {
      const t = span.match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})\+?$/);
      if (!t) return null;
      const [oh, om, ch, cm] = [t[1], t[2], t[3], t[4]].map(Number);
      if (oh > 23 || om > 59 || ch > 48 || cm > 59) continue; // horaire farfelu : on l'ignore
      const open = `${String(oh).padStart(2, '0')}:${t[2]}`;
      let close;
      if (ch === 24 && cm === 0) close = '23:59';
      else if (ch >= 24) close = `${String(ch - 24).padStart(2, '0')}:${t[4]}`; // 24:30 → 00:30, 26:00 → 02:00
      else close = `${String(ch).padStart(2, '0')}:${t[4]}`;
      if (open !== close) ranges.push({ opens_at: open, closes_at: close });
    }
    for (const d of days) out.set(d, ranges);
  }
  const rows = [];
  for (const [weekday, ranges] of out) for (const r of ranges) rows.push({ weekday, ...r });
  return rows.length ? rows : null;
}

function distanceM(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(h));
}

// ------------------------------------------------------------------ import
const REFRESH = args.includes('--refresh');

/** Tous les osm_id déjà en base (pour reprendre un import interrompu sans tout refaire). */
async function existingOsmIds() {
  const ids = new Map(); // osm_id → campus_id
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('places').select('osm_id, campus_id').not('osm_id', 'is', null).range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data) ids.set(r.osm_id, r.campus_id);
    if (data.length < 1000) return ids;
  }
}

/** Enregistre les lieux d'un campus + leurs horaires (tout de suite, pour ne rien perdre si la suite échoue). */
async function save(list) {
  const idByOsm = new Map();
  for (let i = 0; i < list.length; i += 300) {
    const batch = list.slice(i, i + 300).map((p) => p.row);
    const { data, error } = await db.from('places').upsert(batch, { onConflict: 'osm_id' }).select('id, osm_id');
    if (error) throw new Error(`Enregistrement des lieux : ${error.message}`);
    for (const r of data) idByOsm.set(r.osm_id, r.id);
  }
  const withH = list.filter((p) => p.hours && idByOsm.has(p.row.osm_id));
  for (let i = 0; i < withH.length; i += 100) {
    const chunk = withH.slice(i, i + 100);
    const del = await db.from('place_opening_hours').delete().in('place_id', chunk.map((p) => idByOsm.get(p.row.osm_id)));
    if (del.error) throw new Error(`Horaires (suppression) : ${del.error.message}`);
    const rows = chunk.flatMap((p) => p.hours.map((h) => ({ place_id: idByOsm.get(p.row.osm_id), ...h })));
    const ins = await db.from('place_opening_hours').insert(rows);
    if (ins.error) throw new Error(`Horaires (ajout) : ${ins.error.message}`);
  }
  return { saved: idByOsm.size, withHours: withH.length };
}

function toPlace(e, c) {
  const t = e.tags ?? {};
  const lat = e.lat ?? e.center?.lat;
  const lng = e.lon ?? e.center?.lon;
  const name = (t.name ?? '').trim();
  if (lat == null || lng == null || name.length < 2) return null;
  const kind = kindOf(t);
  return {
    hours: parseHours(t.opening_hours),
    row: {
      osm_id: `${e.type}/${e.id}`,
      campus_id: c.id,
      kind,
      name: name.slice(0, 120),
      address: addressOf(t),
      city: (t['addr:city'] ?? c.city ?? 'Paris').slice(0, 120),
      lat,
      lng,
      phone: cleanPhone(t.phone ?? t['contact:phone']),
      website: cleanWebsite(t.website ?? t['contact:website']),
      price_level: priceOf(kind),
      diets: dietsOf(t),
      cuisine: t.cuisine ? t.cuisine.slice(0, 120) : null,
    },
  };
}

async function main() {
  let q = db.from('campuses').select('id, name, city, lat, lng').order('name');
  if (ONLY_CAMPUS) q = q.eq('id', ONLY_CAMPUS);
  const { data: campuses, error } = await q;
  if (error) throw new Error(error.message);
  if (!campuses.length) throw new Error('Aucun campus trouvé.');

  let known = new Map();
  if (!DRY_RUN) {
    const { error: colErr } = await db.from('places').select('osm_id').limit(1);
    if (colErr) throw new Error('La colonne places.osm_id manque : applique d’abord supabase/migrations/osm_import.sql dans Supabase.');
    known = await existingOsmIds();
  }
  const doneCampuses = new Set(known.values());
  const todo = REFRESH || DRY_RUN ? campuses : campuses.filter((c) => !doneCampuses.has(c.id));

  console.log(`🗺️  Import OpenStreetMap : ${todo.length} campus à traiter${todo.length < campuses.length ? ` (${campuses.length - todo.length} déjà importés, ignorés — « --refresh » pour tout refaire)` : ''}, rayon ${RADIUS} m${DRY_RUN ? ' (simulation, rien n’est écrit)' : ''}\n`);

  const seen = new Set(REFRESH ? [] : known.keys());
  const failed = [];
  let total = 0;
  for (const [i, c] of todo.entries()) {
    process.stdout.write(`[${i + 1}/${todo.length}] ${c.name}… `);
    let elements;
    try {
      elements = await overpass(queryFor(c.lat, c.lng));
    } catch (e) {
      console.log(`❌ ignoré pour l’instant (${e.message})`);
      failed.push(c.name);
      continue;
    }
    // Un lieu déjà rattaché à un autre campus (plus tôt dans l'import) garde ce campus.
    const list = elements.map((e) => toPlace(e, c)).filter((p) => p && !seen.has(p.row.osm_id));
    list.forEach((p) => seen.add(p.row.osm_id));
    if (DRY_RUN) {
      console.log(`${elements.length} trouvés, ${list.length} nouveaux`);
      for (const p of list.slice(0, 3)) console.log('    -', p.row.kind, '|', p.row.name, '|', p.row.address, '|', p.hours ? `${p.hours.length} créneaux` : 'horaires ?');
    } else {
      let r;
      try {
        r = list.length ? await save(list) : { saved: 0, withHours: 0 };
      } catch (e) {
        console.log(`❌ ignoré pour l’instant (${e.message})`);
        failed.push(c.name);
        continue;
      }
      total += r.saved;
      console.log(`${elements.length} trouvés, ${r.saved} enregistrés (${r.withHours} avec horaires)`);
    }
    await sleep(1500); // politesse envers les serveurs publics
  }

  console.log(`\n✅ Import terminé : ${total} lieux enregistrés (données © contributeurs OpenStreetMap, ODbL).`);
  if (failed.length) {
    console.log(`⚠️  ${failed.length} campus non importés (serveurs OpenStreetMap indisponibles) : ${failed.join(', ')}`);
    console.log('   → Relance « npm run import:osm » plus tard : seuls ces campus seront repris.');
  }
}

main().catch((e) => {
  console.error(`\n❌ ${e.message}`);
  process.exit(1);
});
