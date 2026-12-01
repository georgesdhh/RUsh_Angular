/**
 * Lecture du flux XML public du CROUS (celui de l'appli « Crous Mobile ») :
 *   http://webservices-v2.crous-mobile.fr:8080/feed/<crous>/externe/menu.xml
 * Structure : <resto id="r178"><menu date="2026-11-30"><![CDATA[ <h2>midi</h2><h4>Entrées</h4><ul><li>…</li></ul> … ]]></menu></resto>
 * Les menus sont saisis à la main par chaque resto : on nettoie (titres hétérogènes, « menu non communiqué »,
 * notes de bas de liste) et on ne garde que ce qui est réellement informatif.
 */

export type MenuService = 'matin' | 'midi' | 'soir';

export interface MenuSection {
  title: string;
  items: string[];
}

export interface ServiceMenu {
  service: MenuService;
  sections: MenuSection[];
}

export interface CrousDayMenu {
  crousId: string;
  date: string;
  services: ServiceMenu[];
}

const SERVICES: MenuService[] = ['matin', 'midi', 'soir'];

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â', ccedil: 'ç', icirc: 'î', iuml: 'ï',
  ocirc: 'ô', ucirc: 'û', ugrave: 'ù', oelig: 'œ', Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç',
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n] ?? ENTITIES[n.toLowerCase()] ?? m);
}

const clean = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Titres de section normalisés (« ENTREES », « Les entrées », « - ENTRÉES - », « Entrées 1 ou 2 points » → « Entrées »). */
export function normalizeTitle(raw: string): string | null {
  const t = clean(raw).replace(/^[-–\s]+|[-–\s]+$/g, '');
  if (!t || /^info/i.test(t) || /structure ferm/i.test(t)) return null;
  const k = t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/entree/.test(k)) return 'Entrées';
  if (/accompagnement/.test(k)) return 'Accompagnements';
  if (/plat|grillade|diversifi/.test(k)) return 'Plats';
  if (/fromage|laitage/.test(k)) return 'Fromages & laitages';
  if (/dessert/.test(k)) return 'Desserts';
  const s = t.toLowerCase().replace(/\s+/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Plat : on retire les « * » de renvoi et on écarte les mentions non informatives. */
export function cleanItem(raw: string): string | null {
  const t = clean(raw).replace(/^\*+\s*/, '').trim();
  if (t.length < 2) return null;
  if (/menu non communiqu|non disponible|certains produits ne sont pas|^:/i.test(t)) return null;
  return t.length > 200 ? `${t.slice(0, 197)}…` : t;
}

const COURSES = ['Entrées', 'Plats', 'Accompagnements', 'Fromages & laitages', 'Desserts'];
const courseRank = (title: string) => {
  const i = COURSES.indexOf(title);
  return i === -1 ? COURSES.length : i;
};

/** Découpe le HTML d'une journée en services → sections → plats. */
export function parseDayHtml(html: string): ServiceMenu[] {
  const out: ServiceMenu[] = [];
  // Découpage par <h2>service</h2> (un menu sans <h2> est considéré comme celui du midi).
  const parts = html.split(/<h2[^>]*>/i);
  const chunks: { service: string; body: string }[] = [];
  if (parts[0].trim()) chunks.push({ service: 'midi', body: parts[0] });
  for (const p of parts.slice(1)) {
    const [head, ...rest] = p.split(/<\/h2>/i);
    chunks.push({ service: clean(head).toLowerCase(), body: rest.join('') });
  }
  for (const { service, body } of chunks) {
    if (!SERVICES.includes(service as MenuService)) continue;
    const sections: MenuSection[] = [];
    for (const s of body.split(/<h4[^>]*>/i).slice(1)) {
      const [head, ...rest] = s.split(/<\/h4>/i);
      const title = normalizeTitle(head);
      if (!title) continue;
      const items = [...rest.join('').matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
        .map((m) => cleanItem(m[1]))
        .filter((x): x is string => !!x);
      const unique = [...new Set(items)];
      if (!unique.length) continue;
      const existing = sections.find((x) => x.title === title);
      if (existing) existing.items = [...new Set([...existing.items, ...unique])];
      else sections.push({ title, items: unique });
    }
    // Ordre d'un repas ; les autres sections (viennoiseries, formules…) gardent l'ordre du CROUS, après.
    sections.sort((x, y) => courseRank(x.title) - courseRank(y.title));
    if (sections.length) {
      const existing = out.find((x) => x.service === service);
      if (existing) existing.sections.push(...sections);
      else out.push({ service: service as MenuService, sections });
    }
  }
  return out.sort((a, b) => SERVICES.indexOf(a.service) - SERVICES.indexOf(b.service));
}

/** Tous les menus du flux (jours sans contenu utile ignorés), éventuellement limités à une plage de dates. */
export function parseMenuFeed(xml: string, from?: string, to?: string): CrousDayMenu[] {
  const out: CrousDayMenu[] = [];
  for (const resto of xml.matchAll(/<resto id="(r\d+)"[^>]*>([\s\S]*?)<\/resto>/g)) {
    for (const m of resto[2].matchAll(/<menu date="(\d{4}-\d{2}-\d{2})"[^>]*>([\s\S]*?)<\/menu>/g)) {
      const date = m[1];
      if ((from && date < from) || (to && date > to)) continue;
      const html = m[2].replace(/^\s*<!\[CDATA\[/, '').replace(/\]\]>\s*$/, '');
      const services = parseDayHtml(html);
      if (services.length) out.push({ crousId: resto[1], date, services });
    }
  }
  return out;
}

/** Résumé « entrée / plat / dessert » pour les listes (service du midi en priorité). */
export function summarize(services: ServiceMenu[]): { starter: string | null; main: string | null; dessert: string | null } {
  const ordered = [...services].sort((a, b) => (a.service === 'midi' ? -1 : b.service === 'midi' ? 1 : 0));
  const first = (title: string) => {
    for (const s of ordered) {
      const sec = s.sections.find((x) => x.title === title);
      if (sec?.items.length) return sec.items[0];
    }
    return null;
  };
  return { starter: first('Entrées'), main: first('Plats'), dessert: first('Desserts') };
}
