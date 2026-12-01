import { parisMidnightIso } from '../common/utils/hours';

describe('parisMidnightIso', () => {
  it('gère l’heure d’hiver et l’heure d’été', () => {
    expect(parisMidnightIso(new Date('2026-11-30T15:00:00Z'))).toBe('2026-11-29T23:00:00.000Z');
    expect(parisMidnightIso(new Date('2026-07-01T10:00:00Z'))).toBe('2026-06-30T22:00:00.000Z');
    expect(parisMidnightIso(new Date('2026-11-30T23:30:00Z'))).toBe('2026-11-30T23:00:00.000Z');
  });
});
