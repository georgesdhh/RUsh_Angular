import { levelFor } from '../points/levels';
import { buildSuggestions } from '../places/suggestions';
import type { PlaceSummary } from '../places/place.mapper';
import { crowdSnapshot } from '../places/place.mapper';
import { AppException } from './errors/app.exception';
import { mapDbError, unwrapOne } from './errors/supabase-error.mapper';
import { sniffMime, validateUpload } from './utils/file-validation';
import { crowdLevel, estimateWait, toArray, toBoolean, walkMinutes } from './utils/transforms';

describe('levels', () => {
  it('reprend la maquette : 120 pts = Éclaireur, prochain palier à 200', () => {
    expect(levelFor(120)).toMatchObject({ name: 'Éclaireur', nextAt: 200, progress: 20 });
  });
  it('gère 0 et le dernier palier', () => {
    expect(levelFor(0)).toMatchObject({ key: 'rookie', progress: 0 });
    expect(levelFor(5000)).toMatchObject({ key: 'legend', nextAt: null, progress: 100 });
  });
});

describe('transforms', () => {
  it('niveaux d’affluence identiques au front', () => {
    expect([crowdLevel(39), crowdLevel(40), crowdLevel(74), crowdLevel(75), crowdLevel(null)]).toEqual([
      'green',
      'orange',
      'orange',
      'red',
      null,
    ]);
  });
  it('estimations', () => {
    expect(estimateWait(92)).toBe(20);
    expect(estimateWait(0)).toBe(2);
    expect(walkMinutes(320)).toBe(4);
    expect(walkMinutes(null)).toBeNull();
  });
  it('query string', () => {
    expect(toBoolean({ value: 'false' })).toBe(false);
    expect(toBoolean({ value: 'yes' })).toBe('yes');
    expect(toArray({ value: 'ru, cafet' })).toEqual(['ru', 'cafet']);
  });
});

describe('mapDbError', () => {
  it('traduit les erreurs métier SQL', () => {
    const e = mapDbError({ code: 'P0001', message: 'TOO_FAR', details: '{"distance_m": 900}' });
    expect(e.getStatus()).toBe(422);
    expect(e.getResponse()).toMatchObject({ error: 'TOO_FAR', details: { distance_m: 900 } });
    expect(mapDbError({ code: 'P0001', message: 'RATE_LIMITED' }).getStatus()).toBe(429);
  });
  it('traduit les erreurs Postgres courantes', () => {
    expect(mapDbError({ code: '23505', message: 'dup' }).getStatus()).toBe(409);
    expect(mapDbError({ code: '22P02', message: 'bad uuid' }).getStatus()).toBe(400);
    expect(mapDbError({ code: 'XX000', message: 'boom' }).getStatus()).toBe(500);
  });
  it('unwrapOne lève 404 si aucune ligne', () => {
    expect(() => unwrapOne({ data: null, error: null }, 'PLACE_NOT_FOUND')).toThrow(AppException);
  });
});

describe('file validation', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  it('détecte le vrai type', () => {
    expect(sniffMime(png)).toBe('image/png');
    expect(sniffMime(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
    expect(sniffMime(Buffer.from('<html>'))).toBeNull();
  });
  it('refuse un type non autorisé', () => {
    expect(() => validateUpload({ buffer: Buffer.from('%PDF-1.7'), size: 8 }, ['image/png'])).toThrow(AppException);
    expect(validateUpload({ buffer: png, size: png.length }, ['image/png']).fileName).toMatch(/\.png$/);
  });
});

describe('buildSuggestions', () => {
  const place = (id: string, occupancy: number | null, walk: number): PlaceSummary =>
    ({ id, walkMinutes: walk, crowd: crowdSnapshot(occupancy, null, null) }) as unknown as PlaceSummary;

  it('recommande un Plan B quand le RU le plus proche est blindé', () => {
    const res = buildSuggestions([place('censier', 92, 2), place('mabillon', 28, 9)], [place('otacos', null, 3)]);
    expect(res.best?.id).toBe('mabillon');
    expect(res.planB).toMatchObject({ recommended: true, reason: 'nearest_is_full' });
  });
  it('pas de Plan B si le RU proche est calme', () => {
    const res = buildSuggestions([place('cuvier', 30, 3), place('bullier', 20, 12)], []);
    expect(res.best?.id).toBe('cuvier'); // 30 + 9 < 20 + 36
    expect(res.planB.recommended).toBe(false);
  });
  it('aucun RU à proximité', () => {
    expect(buildSuggestions([], []).planB.reason).toBe('no_canteen_nearby');
  });
});
