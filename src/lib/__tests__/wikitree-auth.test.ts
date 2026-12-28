import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildWikiTreeLoginUrl,
  buildWikiTreeLogoutUrl,
  confirmWikiTreeAuthCode,
  createCredentialedWikiTreeFetch,
  fetchWikiTreeWatchlist,
  watchlistToSearchCandidates,
} from '../wikitree-auth.js';

describe('wikitree-auth', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('strips authcode when building login and logout redirect URLs', () => {
    const login = buildWikiTreeLoginUrl(
      'https://apps.wikitree.com/apps/wiech13/topola-studio/?source=wikitree:Windsor-1&authcode=abc',
    );
    expect(login).toContain('action=clientLogin');
    expect(login).toContain('appId=topola-studio');
    expect(login).not.toContain('authcode');

    const logout = buildWikiTreeLogoutUrl(
      'https://apps.wikitree.com/apps/wiech13/topola-studio/?authcode=abc',
    );
    expect(logout).toContain('doLogout=1');
    expect(logout).toContain('appId=topola-studio');
    expect(logout).not.toContain('authcode');
  });

  it('confirms authcode and parses watchlist responses into search candidates', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        clientLogin: { result: 'Success', username: 'Windsor-1', userid: '12345' },
      }),
    }) as unknown as typeof fetch;

    const user = await confirmWikiTreeAuthCode('code123');
    expect(user).toEqual({ userId: 12345, userName: 'Windsor-1' });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          watchlistCount: 2,
          watchlist: [
            {
              Id: 1,
              Name: 'Skłodowska-2',
              LongName: 'Maria Skłodowska-Curie',
              BirthDate: '1867-11-07',
              DeathDate: '1934-07-04',
              IsLiving: 0,
            },
            {
              Id: 2,
              Name: 'Unknown-1',
              FirstName: 'Jan',
              LastNameAtBirth: 'Kowalski',
              BirthDate: '0000-00-00',
              IsLiving: 1,
            },
          ],
        },
      ],
    }) as unknown as typeof fetch;

    const wl = await fetchWikiTreeWatchlist({ limit: 10 });
    expect(wl.totalCount).toBe(2);
    expect(wl.items).toHaveLength(2);
    expect(wl.items[0]).toMatchObject({
      name: 'Skłodowska-2',
      displayName: 'Maria Skłodowska-Curie',
      birthYear: '1867',
      deathYear: '1934',
    });
    expect(wl.items[1]?.birthYear).toBeUndefined();

    const candidates = watchlistToSearchCandidates(wl.items);
    expect(candidates[0]).toMatchObject({
      id: 'Skłodowska-2',
      name: 'Maria Skłodowska-Curie',
      birthYear: 1867,
      deathYear: 1934,
      source: 'local',
    });
  });

  it('only attaches credentials: include to exact api.wikitree.com endpoint', async () => {
    const spy = vi.fn().mockResolvedValue({ ok: true });
    globalThis.fetch = spy as unknown as typeof fetch;
    const wrapped = createCredentialedWikiTreeFetch();

    await wrapped('https://api.wikitree.com/api.php?action=getPerson');
    expect(spy).toHaveBeenLastCalledWith(
      'https://api.wikitree.com/api.php?action=getPerson',
      expect.objectContaining({ credentials: 'include' }),
    );

    await wrapped('https://evil.example/api.php');
    expect(spy).toHaveBeenLastCalledWith('https://evil.example/api.php', undefined);
  });
});
