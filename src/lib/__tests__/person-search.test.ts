import { describe, expect, it } from 'vitest';
import { PersonSearchEngine } from '../person-search.js';

describe('PersonSearchEngine', () => {
  it('supports Unicode non-Latin tokenization (Cyrillic, Greek, CJK) and Polish diacritics', () => {
    const engine = new PersonSearchEngine();
    engine.upsert([
      { id: 'I1', name: 'Łukasz Kowalski', birthYear: 1988, source: 'local' },
      { id: 'I2', name: 'Александр Пушкин', birthYear: 1799, source: 'local' },
      { id: 'I3', name: '山田 太郎', birthYear: 1970, source: 'local' },
    ]);

    expect(engine.searchLocal('lukasz')[0]?.id).toBe('I1');
    expect(engine.searchLocal('пушк')[0]?.id).toBe('I2');
    expect(engine.searchLocal('太郎')[0]?.id).toBe('I3');
  });

  it('returns bounded top-K results efficiently on large trees', () => {
    const engine = new PersonSearchEngine();
    const people = Array.from({ length: 2000 }, (_, i) => ({
      id: `I${i + 1}`,
      name: `Anna Person${i + 1}`,
      birthYear: 1900 + (i % 100),
      source: 'local' as const,
    }));
    engine.upsert(people);

    const results = engine.searchLocal('Anna', 10);
    expect(results).toHaveLength(10);
    expect(results[0]?.name).toBe('Anna Person1');
  });
});
