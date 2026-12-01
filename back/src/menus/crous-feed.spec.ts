import { cleanItem, normalizeTitle, parseMenuFeed, summarize } from './crous-feed';

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<root>
<resto id="r173">
</resto>
<resto id="r179">
<menu date="2026-11-30">
<![CDATA[
<h2>midi</h2><h4>ENTREES</h4><ul class="liste-plats"><li>Crudités  variées</li><li>Charcuterie</li></ul><h4>PLATS</h4><ul class="liste-plats"><li>Chou farci sans porc</li><li>Tilapia sauce vierge</li><li></li></ul><h4>DESSERTS</h4><ul class="liste-plats"><li>Fruits bio    1 point</li></ul>]]>
</menu>
<menu date="2026-12-01">
<![CDATA[
<h2>midi</h2><h4>Entrées  1 ou 2 points</h4><ul class="liste-plats"><li>menu non communiqué</li></ul>]]>
</menu>
</resto>
<resto id="r187">
<menu date="2026-11-30">
<![CDATA[
<h2>matin</h2><h4>VIENNOISERIES</h4><ul class="liste-plats"><li>*Croissant</li><li></li><li>* : certains produits ne sont pas disponibles dans ce point de vente</li></ul><h4>INFO</h4><ul><li>Menus sous réserve</li></ul>
<h2>midi</h2><h4>- PLATS -</h4><ul class="liste-plats"><li>Poisson pan&eacute; (4 points)</li><li>Coquelet &amp; moutarde</li></ul>]]>
</menu>
</resto>
</root>`;

describe('flux menus CROUS', () => {
  it('normalise les titres de section', () => {
    expect(normalizeTitle('Les entrées')).toBe('Entrées');
    expect(normalizeTitle('- ENTRÉES -')).toBe('Entrées');
    expect(normalizeTitle('GRILLADES')).toBe('Plats');
    expect(normalizeTitle('FROMAGES ET LAITAGES')).toBe('Fromages & laitages');
    expect(normalizeTitle('VIENNOISERIES')).toBe('Viennoiseries');
    expect(normalizeTitle('INFO')).toBeNull();
  });

  it('écarte les mentions non informatives', () => {
    expect(cleanItem('menu non communiqué')).toBeNull();
    expect(cleanItem('*Croissant')).toBe('Croissant');
    expect(cleanItem('')).toBeNull();
  });

  it('découpe services et sections, ignore les jours vides', () => {
    const menus = parseMenuFeed(FEED);
    expect(menus.map((m) => `${m.crousId}@${m.date}`)).toEqual(['r179@2026-11-30', 'r187@2026-11-30']);
    const [ru, cafet] = menus;
    expect(ru.services).toEqual([
      {
        service: 'midi',
        sections: [
          { title: 'Entrées', items: ['Crudités variées', 'Charcuterie'] },
          { title: 'Plats', items: ['Chou farci sans porc', 'Tilapia sauce vierge'] },
          { title: 'Desserts', items: ['Fruits bio 1 point'] },
        ],
      },
    ]);
    expect(cafet.services.map((s) => s.service)).toEqual(['matin', 'midi']);
    expect(cafet.services[0].sections).toEqual([{ title: 'Viennoiseries', items: ['Croissant'] }]);
    expect(cafet.services[1].sections[0].items).toEqual(['Poisson pané (4 points)', 'Coquelet & moutarde']);
    expect(summarize(ru.services)).toEqual({ starter: 'Crudités variées', main: 'Chou farci sans porc', dessert: 'Fruits bio 1 point' });
  });

  it('filtre par plage de dates', () => {
    expect(parseMenuFeed(FEED, '2026-12-01', '2026-12-31')).toEqual([]);
  });
});
