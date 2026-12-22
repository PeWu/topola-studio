import { expect, it } from 'vitest';
import { PersonSearchEngine } from '../person-search.js';

it.each([0, 1, 20])('bounds supplied and computed hybrid results at %i', async (limit) => {
  const engine = new PersonSearchEngine();
  const locals = Array.from({ length: 21 }, (_, i) => ({
    id: String(i),
    name: `Test ${i}`,
    source: 'local' as const,
  }));
  engine.upsert(locals);
  const remote = [
    { id: '0', name: 'Duplicate' },
    { id: 'new', name: 'New' },
  ];
  for (const hits of [remote, [...remote].reverse()]) {
    const ds = { searchRemote: async () => hits } as unknown as Parameters<
      PersonSearchEngine['searchHybrid']
    >[1];
    for (const size of [limit + 1, limit, Math.max(0, limit - 1)]) {
      const localResults = locals.slice(0, size);
      const { local, remotePromise } = engine.searchHybrid('Test', ds, { limit, localResults });
      const expected = locals.slice(0, Math.min(size, limit));
      expect(local).toEqual(expected);
      const ids = [...new Set([...expected, ...hits].map((p) => p.id))].slice(0, limit);
      expect((await remotePromise)?.map((p) => p.id)).toEqual(ids);
      expect(localResults).toEqual(locals.slice(0, size));
    }
    const computed = engine.searchHybrid('Test', ds, { limit });
    expect(computed.local).toHaveLength(limit);
    expect(await computed.remotePromise).toEqual(computed.local);
  }
});
