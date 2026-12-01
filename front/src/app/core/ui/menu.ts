/** Mise en forme des plats du flux CROUS (saisis à la main par chaque resto, donc très hétérogènes). */

export interface MenuItemView {
  name: string;
  /** Coût en points du resto (« 1 pt », « 1-2 pts »), quand il est indiqué. */
  points: string | null;
  veggie: boolean;
}

const LETTERS = /\p{L}/u;
const LOWER = /\p{Ll}/u;

/** « SALADE BAR » → « Salade bar », « yaourts simples » → « Yaourts simples ». */
export function sentenceCase(s: string): string {
  const shouting = LETTERS.test(s) && !LOWER.test(s);
  const t = shouting ? s.toLowerCase() : s;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const POINTS = /[\s(–-]*(\d+(?:\s*(?:ou|à|-)\s*\d+)?)\s*(?:points?|pts?)\s*\)?\s*$/i;
const VEGGIE = /^(?:vg|veg|végé)\b\.?\s*:?\s*|\s*\((?:vg|végé)\)|\b(?:végétarien(?:ne)?|vegan|végétalien(?:ne)?)\b/i;

export function menuItem(raw: string): MenuItemView {
  let name = raw.trim();
  let points: string | null = null;
  const p = name.match(POINTS);
  if (p && p.index! > 0) {
    const n = p[1].replace(/\s*(?:ou|à|-)\s*/i, '-');
    points = `${n} ${n === '1' ? 'pt' : 'pts'}`;
    name = name.slice(0, p.index).trim();
  }
  const veggie = VEGGIE.test(name);
  if (/^(?:vg|veg|végé)\b/i.test(name)) name = name.replace(/^(?:vg|veg|végé)\b\.?\s*:?\s*/i, '');
  name = sentenceCase(name.replace(/\s*\((?:vg|végé)\)/i, '').replace(/[\s,;·-]+$/, ''));
  return { name, points, veggie };
}

export const SECTION_ICONS: Record<string, string> = {
  Entrées: '🥗',
  Plats: '🍲',
  Accompagnements: '🥔',
  'Fromages & laitages': '🧀',
  Desserts: '🍰',
  Viennoiseries: '🥐',
  Boissons: '🥤',
  Sandwichs: '🥪',
};

export const sectionIcon = (title: string) =>
  SECTION_ICONS[title] ??
  (/sandwich|panini|wrap/i.test(title) ? '🥪' : /pizza/i.test(title) ? '🍕' : /boisson/i.test(title) ? '🥤' : /viennois|petit/i.test(title) ? '🥐' : '🍽️');
