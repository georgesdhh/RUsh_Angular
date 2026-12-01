import { addDays } from '../places/places.service';
import { IssuesService } from '../issues/issues.module';
import { FavoritesService } from './favorites.module';

/** Faux client Supabase : chaque requête renvoie la réponse prévue pour sa table (dans l'ordre des appels). */
function fakeSupabase(responses: Record<string, unknown[]>) {
  const calls: { table: string; ops: string[] }[] = [];
  const from = (table: string) => {
    const call = { table, ops: [] as string[] };
    calls.push(call);
    const result = () => (responses[table]?.shift() ?? { data: null, error: null }) as object;
    const chain: Record<string, unknown> = {};
    for (const op of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'in', 'gte', 'order', 'returns']) {
      chain[op] = (...args: unknown[]) => {
        call.ops.push(`${op}(${args.map((a) => JSON.stringify(a)).join(',')})`);
        return chain;
      };
    }
    chain.maybeSingle = () => Promise.resolve(result());
    chain.single = () => Promise.resolve(result());
    chain.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, ko);
    return chain;
  };
  return { service: { admin: { from } } as never, calls };
}

describe('menus de la semaine', () => {
  it('addDays passe les fins de mois et le changement d’heure', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26'); // passage à l'heure d'hiver le 25
  });
});

describe('favoris', () => {
  it('prévient chaque étudiant qui suit le lieu, avec un lien vers la fiche', async () => {
    const { service } = fakeSupabase({ place_favorites: [{ data: [{ user_id: 'u1' }, { user_id: 'u2' }], error: null }] });
    const notify = jest.fn().mockResolvedValue(undefined);
    await new FavoritesService(service, { notify } as never).notifyFollowers('p1', 'Grève', 'Confirmé');
    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledWith('u1', 'info', 'Grève', 'Confirmé', '/?lieu=p1');
  });

  it('ne casse rien si la table n’existe pas encore (migration pas lancée)', async () => {
    const { service } = fakeSupabase({ place_favorites: [{ data: null, error: { message: 'relation does not exist' } }] });
    const notify = jest.fn();
    await expect(new FavoritesService(service, { notify } as never).notifyFollowers('p1', 't', 'b')).resolves.toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('signalements confirmés → notification des favoris', () => {
  const row = (category: string, status: string) => ({
    id: 'i1',
    place_id: 'p1',
    user_id: 'u1',
    category,
    status,
    message: null,
    admin_note: null,
    created_at: '2026-12-01T10:00:00Z',
    handled_at: null,
    place: { name: 'RU Mabillon', kind: 'ru' },
    author: null,
  });
  const run = async (category: string, before: string, after: string) => {
    const { service } = fakeSupabase({
      place_issue_reports: [{ data: { status: before }, error: null }, { data: row(category, after), error: null }],
    });
    const notifyFollowers = jest.fn().mockResolvedValue(undefined);
    await new IssuesService(service, { notifyFollowers } as never).update({ id: 'admin' } as never, 'i1', { status: after as never });
    return notifyFollowers;
  };

  it('grève confirmée : les abonnés sont prévenus', async () => {
    const n = await run('strike', 'open', 'confirmed');
    expect(n).toHaveBeenCalledWith('p1', 'Grève aujourd’hui : RU Mabillon', expect.any(String));
  });
  it('déjà confirmée : pas de deuxième notification', async () => {
    expect(await run('strike', 'confirmed', 'confirmed')).not.toHaveBeenCalled();
  });
  it('erreur de menu confirmée : pas de notification', async () => {
    expect(await run('menu', 'open', 'confirmed')).not.toHaveBeenCalled();
  });
  it('fermeture rejetée : pas de notification', async () => {
    expect(await run('closure', 'open', 'rejected')).not.toHaveBeenCalled();
  });
});
