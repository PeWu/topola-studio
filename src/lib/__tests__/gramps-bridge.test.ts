import { describe, expect, it, vi } from 'vitest';
import {
  extractGrampsEditPersonId,
  isLoopbackHost,
  isLoopbackUrl,
  loadGrampsDataSource,
  postGrampsAction,
} from '../gramps-bridge.js';
import { loadRecentDatasets, recordRecentDataset } from '../recent-datasets.js';
import { parseStudioUrl, serializeStudioUrl } from '../url-state.js';

describe('gramps-bridge helpers', () => {
  it('detects loopback hosts and URLs', () => {
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('::1')).toBe(true);
    expect(isLoopbackHost('example.org')).toBe(false);

    expect(isLoopbackUrl('http://127.0.0.1:8156/s/tok/tree.ged')).toBe(true);
    expect(isLoopbackUrl('http://localhost:5000/api')).toBe(true);
    expect(isLoopbackUrl('https://tree.example.org/family.ged')).toBe(false);
    expect(isLoopbackUrl('not-a-url')).toBe(false);
  });

  it('extracts personId from local Gramps edit URLs', () => {
    const base = 'http://127.0.0.1:54321/s/tok123';
    expect(extractGrampsEditPersonId(`${base}/edit/I0042`, base)).toBe('I0042');
    expect(extractGrampsEditPersonId(`${base}/edit/I%2042?foo=1`, base)).toBe('I 42');
    expect(extractGrampsEditPersonId('https://example.org/edit/I0042', base)).toBeNull();
  });

  it('posts select and edit actions to Gramps bridge', async () => {
    const mockFetch = vi.fn(async () => new Response('ok', { status: 200 }));
    const ok = await postGrampsAction(
      'http://127.0.0.1:54321/s/tok123/',
      'edit',
      'I0001',
      mockFetch as unknown as typeof fetch,
    );
    expect(ok).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:54321/s/tok123/edit',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ personId: 'I0001' }),
      }),
    );
  });

  it('loads Tier 3 Gramps JSON API when /api/metadata/ responds with JSON', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/metadata/')) {
        return new Response(
          JSON.stringify({ tree_name: 'My Gramps DB', person_count: 12, default_root_id: 'I0001' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const ds = await loadGrampsDataSource('http://127.0.0.1:54321/s/tok123', {
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(ds.nativeFormat).toBe('hub');
    expect(ds.getSourceInfo()).toMatchObject({
      label: 'My Gramps DB',
      personCount: 12,
      nativeFormat: 'hub',
    });
    expect(await ds.getDefaultRootPersonId()).toBe('I0001');
    expect(ds.getPersonUrl('I0001')).toBe('http://127.0.0.1:54321/s/tok123/edit/I0001');
  });

  it('falls back to Tier 2 GEDCOM bridge and wraps getPersonUrl', async () => {
    const ged = [
      '0 HEAD',
      '1 GEDC',
      '2 VERS 5.5.1',
      '0 @I0001@ INDI',
      '1 NAME Jan /Kowalski/',
      '0 TRLR',
    ].join('\n');
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/metadata/')) {
        return new Response('Not Found', { status: 404 });
      }
      if (url.endsWith('/tree.ged')) {
        return new Response(ged, { status: 200, headers: { 'Content-Type': 'text/plain' } });
      }
      return new Response('Not Found', { status: 404 });
    });

    const ds = await loadGrampsDataSource('http://127.0.0.1:54321/s/tok123', {
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(ds.nativeFormat).toBe('gedcom');
    expect(ds.getPersonUrl('I0001')).toBe('http://127.0.0.1:54321/s/tok123/edit/I0001');
  });
});

describe('Gramps URL state & recent datasets hygiene', () => {
  it('round-trips source=gramps:<url> in URL state', () => {
    const parsed = parseStudioUrl(
      '?source=gramps%3Ahttp%3A%2F%2F127.0.0.1%3A54321%2Fs%2Ftok&root=I0001&locale=pl',
    );
    expect(parsed.source).toEqual({ kind: 'gramps', url: 'http://127.0.0.1:54321/s/tok' });
    expect(parsed.rootPersonId).toBe('I0001');
    expect(parsed.locale).toBe('pl');

    const serialized = serializeStudioUrl(parsed);
    const reparsed = parseStudioUrl(serialized);
    expect(reparsed.source).toEqual(parsed.source);
    expect(reparsed.rootPersonId).toBe('I0001');
  });

  it('does not persist ephemeral loopback Gramps URLs in recentDatasets', () => {
    const before = loadRecentDatasets().length;
    recordRecentDataset({ kind: 'url', url: 'http://127.0.0.1:8156/s/tok123/tree.ged' }, 'Local');
    recordRecentDataset({ kind: 'gramps', url: 'http://127.0.0.1:54321/s/tok' }, 'Gramps');
    expect(loadRecentDatasets().length).toBe(before);
  });
});
