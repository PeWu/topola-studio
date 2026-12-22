import { convertSubgraph, validateAndOpenPersonLink } from '@oaksjs/shell';
import { describe, expect, it, vi } from 'vitest';
import {
  extractGrampsEditPersonId,
  GrampsApiDataSource as GrampsDataSource,
  getGrampsCapabilities,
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

  it('resolves only registered local edit actions and releases them on disposal', async () => {
    const base = 'http://127.0.0.1:54321/s/tok123';
    const ds = await loadGrampsDataSource(base, {
      fetchImpl: async (input) =>
        String(input).endsWith('/metadata/')
          ? jsonResponse({ bridge: { version: 1, edit: true, events: true } })
          : jsonResponse([{ handle: 'person', gramps_id: 'I 42' }]),
    });
    expect(getGrampsCapabilities(ds)).toEqual({ edit: true, events: true, select: false });
    const url = (await ds.getPersonUrl('I 42'))!;
    const opener = vi.fn((href: string) => extractGrampsEditPersonId(href, base));
    expect((await validateAndOpenPersonLink(ds, 'I 42', url, opener)).opened).toBe(true);
    expect(opener).toHaveReturnedWith('I 42');
    expect((await validateAndOpenPersonLink(ds, 'I 99', url, opener)).opened).toBe(false);
    expect(extractGrampsEditPersonId(url, base + 'other')).toBeNull();
    const query = await ds.getPeople({ ids: ['I 42'] });
    expect(JSON.stringify([url, ds.getSourceInfo(), query])).not.toContain('tok123');
    ds.dispose();
    expect(extractGrampsEditPersonId(url, base)).toBeNull();
    expect(extractGrampsEditPersonId('https://example.org/edit/I0042', base)).toBeNull();
  });

  it('does not downgrade failed metadata or mistake the legacy Viewer root for a bridge', async () => {
    for (const status of [403, 503, 404]) {
      const fetchImpl = vi.fn(async () => new Response('secret', { status }));
      await expect(
        loadGrampsDataSource('http://localhost/s/secret', { fetchImpl }),
      ).rejects.toThrow(/^Gramps (HTTP \d+|snapshot request failed)$/);
      expect(fetchImpl).toHaveBeenCalledTimes(status === 404 ? 2 : 1);
    }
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
    expect(ds.getPersonUrl('I0001')).toBeNull();
    expect(getGrampsCapabilities(ds)).toEqual({ edit: false, events: false, select: false });
    expect(JSON.stringify(ds.getSourceInfo())).not.toContain('tok123');
  });

  it.each([false, true])(
    'loads GEDCOM and requires versioned capability for edit (%s)',
    async (live) => {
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
          if (live) return jsonResponse({ bridge: { version: 1, format: 'gedcom', edit: true } });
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
      const link = await ds.getPersonUrl('I0001');
      if (live)
        expect(extractGrampsEditPersonId(link!, 'http://127.0.0.1:54321/s/tok123')).toBe('I0001');
      else expect(link).toBeNull();
      expect(getGrampsCapabilities(ds)).toEqual({ edit: live, events: false, select: false });
      expect(JSON.stringify([link, ds.getSourceInfo(), await ds.getAll()])).not.toContain('tok123');
      ds.dispose();
    },
  );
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Mirrored in Studio and OAKS until Studio consumes the published adapter.
describe('Gramps JSON contract', () => {
  const baseUrl = 'http://localhost:8555/s/sentinel';
  const summary = {
    handle: 'child',
    gramps_id: 'I1',
    family_list: [],
    event_ref_list: [{ ref: 'birth' }],
  };
  const detail = {
    ...summary,
    event_ref_list: [
      { ref: 'other', role: { string: 'Witness' } },
      { ref: 'birth', role: 'Primary' },
      { ref: 'death', role: 'Witness' },
      { ref: 'cremation' },
    ],
    note_list: ['note'],
    attribute_list: [
      { type: 'Occupation', value: 'Engineer' },
      { type: 'Custom', value: 'Present' },
    ],
    urls: [{ path: baseUrl + '/edit/I1' }],
    extended: {
      events: [
        { handle: 'birth', type: 'Birth', date: { dateval: [0, 0, 1910, 0] }, place: 'place' },
        { handle: 'other', type: 'Birth', date: { dateval: [0, 0, 1880, 0] } },
        { handle: 'death', type: 'Death', date: { dateval: [0, 0, 1980, 0] } },
        { handle: 'cremation', type: 'Cremation' },
      ],
      places: [{ handle: 'place', title: 'Warsaw' }],
      notes: [{ handle: 'note', text: 'Biography' }],
    },
  };

  it.each(['search', 'discovery', 'detail'])(
    'hydrates once with %s first, preserving event roles and search parity',
    async (first) => {
      let details = 0;
      const ds = new GrampsDataSource({
        baseUrl,
        fetchImpl: async (input) => {
          const url = new URL(String(input));
          if (url.pathname.endsWith('/metadata/')) return jsonResponse({});
          if (!url.searchParams.has('extend')) return jsonResponse([summary]);
          details++;
          return jsonResponse(url.pathname.endsWith('/people/') ? [detail] : detail);
        },
      });
      if (first === 'search') await ds.searchRemote('child');
      if (first === 'discovery') expect(await ds.getDefaultRootPersonId()).toBe('I1');
      const read = () => ds.getPeople({ ids: ['I1'] });
      const [graph, concurrent] = await Promise.all([read(), read()]);
      expect(concurrent).toEqual(graph);
      expect(graph.data.people[0]).toMatchObject({
        events: ['birth', 'cremation'],
        notes: ['note'],
        attributes: [
          { type: 'OCCU', value: 'Engineer' },
          { type: 'Custom', value: 'Present' },
          { type: 'GRAMPS_ROLE:Witness', value: 'other' },
          { type: 'GRAMPS_ROLE:Witness', value: 'death' },
        ],
      });
      expect(graph.data.events?.find((e) => e.id === 'cremation')?.type).toBe('CREM');
      expect(graph.data.notes?.[0]?.text).toBe('Biography');
      const person = convertSubgraph(graph, 'simple').data.individuals[0]!;
      expect(person.birth?.date?.year).toBe(1910);
      expect(person.death).toBeUndefined();
      expect(person.occupations).toEqual(['Engineer']);
      const remote = await ds.searchRemote('child');
      for (const result of [remote, ds.getSearchablePeople()]) {
        expect(result[0]).toMatchObject({ birthYear: 1910, birthPlace: 'Warsaw' });
        expect(result[0]?.deathYear).toBeUndefined();
      }
      expect(await read()).toEqual(graph);
      expect(details).toBe(1);
      expect(JSON.stringify([ds.getSourceInfo(), graph, ds.getPersonWebLinks('I1')])).not.toContain(
        'sentinel',
      );
      expect(new GrampsDataSource({ baseUrl }).id).not.toBe(ds.id);
    },
  );

  it('does not assign a shared birth to a witness with no primary event', async () => {
    const ds = new GrampsDataSource({
      baseUrl,
      fetchImpl: async (input) =>
        jsonResponse([
          String(input).includes('gramps_id=I1')
            ? detail
            : {
                handle: 'w',
                gramps_id: 'I2',
                event_ref_list: [{ ref: 'birth', role: { value: 2 } }],
              },
        ]),
    });
    const graph = await ds.getPeople({ ids: ['I2', 'I1'] });
    expect(graph.data.people[0]?.events).toEqual([]);
    expect(
      convertSubgraph(graph, 'simple').data.individuals.find((i) => i.id === 'I2')?.birth,
    ).toBeUndefined();
    expect(ds.getSearchablePeople().find((i) => i.id === 'I2')?.birthYear).toBeUndefined();
  });

  it.each(['metadata', 'first'])(
    'retries cancelled %s and failed discovery, caching successful absence only',
    async (stage) => {
      let attempts = 0;
      const ds = new GrampsDataSource({
        baseUrl,
        fetchImpl: async (input) => {
          const metadata = String(input).endsWith('/metadata/');
          if (metadata === (stage === 'metadata')) {
            attempts++;
            if (attempts === 1) throw new DOMException('cancel', 'AbortError');
            if (attempts === 2) return jsonResponse({}, 503);
          }
          return jsonResponse(metadata ? { tree_name: 'Tree', person_count: 1 } : [summary]);
        },
      });
      await expect(ds.getDefaultRootPersonId()).rejects.toMatchObject({ name: 'AbortError' });
      await expect(ds.getDefaultRootPersonId()).rejects.toMatchObject({ status: 503 });
      expect(await ds.getDefaultRootPersonId()).toBe('I1');
      expect(ds.getSourceInfo()).toMatchObject({ label: 'Tree', personCount: 1 });
      expect(attempts).toBe(3);
      const fetchImpl = vi.fn(async () => jsonResponse([]));
      const empty = new GrampsDataSource({ baseUrl, initialMetadata: {}, fetchImpl });
      expect(await empty.getDefaultRootPersonId()).toBeNull();
      expect(await empty.getDefaultRootPersonId()).toBeNull();
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['root', 'family', 'parent'])(
    'rejects failed %s reads, retries unchanged, and joins both family edges',
    async (failure) => {
      let fail = true;
      const ds = new GrampsDataSource({
        baseUrl,
        rootPersonId: 'I1',
        fetchImpl: async (input) => {
          const path = new URL(String(input)).pathname;
          const part = path.endsWith('/people/')
            ? 'root'
            : path.endsWith('/families/up')
              ? 'family'
              : path.endsWith('/people/parent')
                ? 'parent'
                : 'down';
          if (fail && part === failure) {
            fail = false;
            return jsonResponse({}, 503);
          }
          if (part === 'root')
            return jsonResponse([
              { ...summary, parent_family_list: ['up'], family_list: ['down'] },
            ]);
          if (part === 'parent') return jsonResponse({ handle: 'parent', gramps_id: 'I2' });
          if (part === 'family') {
            await Promise.resolve();
            return jsonResponse({
              handle: 'up',
              gramps_id: 'F1',
              father_handle: 'parent',
              child_ref_list: [{ ref: 'child', frel: 'Adopted' }],
            });
          }
          return jsonResponse({
            handle: 'down',
            gramps_id: 'F2',
            father_handle: 'child',
            event_ref_list: [{ ref: 'marriage', role: 'Family' }],
            extended: { events: [{ handle: 'marriage', type: 'Marriage' }] },
          });
        },
      });
      await expect(ds.getAll()).rejects.toThrow('Gramps HTTP 503');
      const graph = await ds.getAll();
      expect(graph.data.people[0]).toMatchObject({
        parentFamilyIds: ['F1'],
        spouseFamilyIds: ['F2'],
        parentFamilyLinks: [{ familyId: 'F1', pedigree: 'adopted' }],
      });
      expect(graph.data.families).toMatchObject([
        { id: 'F1', partner1Id: 'I2' },
        { id: 'F2', events: ['marriage'] },
      ]);
      const simple = convertSubgraph(graph, 'simple');
      expect(simple.data.individuals.find((i) => i.id === 'I1')).toMatchObject({
        famc: ['F1'],
        fams: ['F2'],
      });
      expect(await ds.getAll()).toEqual(graph);
    },
  );

  it('requests cropped media before falling back to the original', async () => {
    const paths: string[] = [];
    const ds = new GrampsDataSource({
      baseUrl,
      fetchImpl: async (input) => {
        paths.push(new URL(String(input)).pathname);
        return paths.length === 1
          ? new Response(null, { status: 404 })
          : new Response('image', { headers: { 'Content-Type': 'image/jpeg' } });
      },
    });
    expect((await ds.getMedia('photo@10,20,80,90'))?.mimeType).toBe('image/jpeg');
    expect(paths).toEqual([
      '/s/sentinel/api/media/photo/cropped/10/20/80/90',
      '/s/sentinel/api/media/photo/file',
    ]);
  });

  it('distinguishes missing records from invalid or failed reads without disclosing session URLs', async () => {
    const read = (fetchImpl: typeof fetch) =>
      new GrampsDataSource({ baseUrl, fetchImpl }).getPeople({ ids: ['x'] });
    expect((await read(async () => jsonResponse({}, 404))).data.people).toEqual([]);
    await expect(read(async () => jsonResponse({}, 403))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(read(async () => new Response(baseUrl))).rejects.toThrow(/^Invalid Gramps JSON$/);
    await expect(
      read(async () => {
        throw new Error(baseUrl);
      }),
    ).rejects.toThrow(/^Gramps request failed$/);
  });
});
