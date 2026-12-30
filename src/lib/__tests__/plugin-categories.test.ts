import { describe, expect, it } from 'vitest';
import { getPluginCategory, getPluginQueryHints } from '../plugin-categories.js';
import type { RegistryPluginEntry } from '../registry.js';

function makeEntry(
  overrides: Partial<RegistryPluginEntry> & { category?: string },
): RegistryPluginEntry {
  return {
    id: 'custom-plugin',
    protocolVersion: '1',
    title: 'Custom Plugin',
    description: 'Test plugin',
    version: '1.0.0',
    author: 'Tester',
    license: 'MIT',
    bundleUrl: 'https://example.com/bundle.js',
    sha256: 'a'.repeat(64),
    networkAccess: [],
    supportedFormats: ['simple'],
    capabilities: { queries: ['getAll'] },
    curated: true,
    manifestBaseUrl: 'https://example.com/manifest.json',
    ...overrides,
  } as RegistryPluginEntry;
}

describe('plugin-categories', () => {
  it('classifies all known curated plugins into expected discovery categories', () => {
    expect(getPluginCategory(makeEntry({ id: 'topola-oaks' }))).toBe('trees');
    expect(getPluginCategory(makeEntry({ id: 'donatso-family-chart-oaks' }))).toBe('trees');
    expect(getPluginCategory(makeEntry({ id: 'fancy-tree-oaks' }))).toBe('trees');
    expect(getPluginCategory(makeEntry({ id: 'contextual-family-tree-oaks' }))).toBe('trees');
    expect(getPluginCategory(makeEntry({ id: 'x-chromosome-tree-oaks' }))).toBe('trees');

    expect(getPluginCategory(makeEntry({ id: 'arbre-o-matic-oaks' }))).toBe('fans');
    expect(getPluginCategory(makeEntry({ id: 'webtrees-fan-chart-oaks' }))).toBe('fans');
    expect(getPluginCategory(makeEntry({ id: 'descendant-fan-chart-oaks' }))).toBe('fans');

    expect(getPluginCategory(makeEntry({ id: 'life-line-chart-oaks' }))).toBe('timelines');
    expect(getPluginCategory(makeEntry({ id: 'ancestor-lives-timeline-oaks' }))).toBe('timelines');

    expect(getPluginCategory(makeEntry({ id: 'person-info-oaks' }))).toBe('details');
    expect(getPluginCategory(makeEntry({ id: 'person-list-oaks' }))).toBe('details');
    expect(getPluginCategory(makeEntry({ id: 'surnames-list-oaks' }))).toBe('details');

    expect(getPluginCategory(makeEntry({ id: 'generational-stats-oaks' }))).toBe('analysis');
    expect(getPluginCategory(makeEntry({ id: 'lineage-matrix-oaks' }))).toBe('analysis');
  });

  it('honors an explicit manifest category field when valid and falls back to heuristics', () => {
    expect(getPluginCategory(makeEntry({ id: 'topola-oaks', category: 'analysis' }))).toBe(
      'analysis',
    );
    expect(getPluginCategory(makeEntry({ id: 'my-radial-fan', title: 'Radial Fan' }))).toBe('fans');
    expect(getPluginCategory(makeEntry({ id: 'my-timeline', title: 'Chronology' }))).toBe(
      'timelines',
    );
    expect(getPluginCategory(makeEntry({ id: 'my-stats', title: 'Stats' }))).toBe('analysis');
    expect(getPluginCategory(makeEntry({ id: 'my-directory', title: 'Index' }))).toBe('details');
    expect(getPluginCategory(makeEntry({ id: 'unknown-viz', title: 'Unknown' }))).toBe('trees');
  });

  it('derives query direction hints from capabilities.queries', () => {
    expect(
      getPluginQueryHints(makeEntry({ capabilities: { queries: ['getAncestors', 'getPeople'] } })),
    ).toEqual(['ancestors']);
    expect(
      getPluginQueryHints(
        makeEntry({ capabilities: { queries: ['getAncestors', 'getDescendants', 'getAll'] } }),
      ),
    ).toEqual(['ancestors', 'descendants', 'fullTree']);
    expect(getPluginQueryHints(makeEntry({ capabilities: { queries: ['getPeople'] } }))).toEqual(
      [],
    );
  });
});
