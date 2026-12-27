import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampRatio,
  createWorkspaceLayout,
  getDefaultWorkspacePreset,
  getLeafPaneIds,
  getPaneBadgeStyle,
  getSplitRatios,
  hasCustomRatios,
  isMobileViewport,
  resetSplitRatio,
  switchWorkspacePreset,
  updateSplitRatio,
} from '../layout.js';
import { parseStudioUrl, serializeStudioUrl } from '../url-state.js';

describe('url-state', () => {
  it('keeps explicit English in shared and reloaded links', () => {
    const url = serializeStudioUrl(parseStudioUrl('?locale=en&source=demo'));
    expect(new URLSearchParams(url).get('locale')).toBe('en');
  });
  it('round-trips multi-pane URLs including commas in custom plugin manifest URLs', () => {
    const customUrl = 'https://example.org/plugins/a,b/manifest.json';
    const initial = parseStudioUrl(
      `?source=preset:curie&layout=main-side&panes=${encodeURIComponent('topola-oaks')},${encodeURIComponent(customUrl.replace(/,/g, '%2C'))}&ratios=0.62`,
    );
    expect(initial.layout).toBe('main-side');
    expect(initial.panes).toEqual(['topola-oaks', customUrl]);
    expect(initial.ratios).toEqual([0.62]);

    const qs = serializeStudioUrl(initial);
    const reparsed = parseStudioUrl(qs);
    expect(reparsed.panes).toEqual(['topola-oaks', customUrl]);
    expect(reparsed.ratios).toEqual([0.62]);
  });

  it('strips prototype-polluting keys from base64url settings and pluginState', () => {
    const malicious = Buffer.from(
      '{"__proto__":{"polluted":true},"constructor":{"bad":1},"safe":42}',
      'utf8',
    )
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    const parsed = parseStudioUrl(`?source=demo&plugin=topola-oaks&settings=${malicious}`);
    expect(parsed.settings).toEqual({ safe: 42 });
    expect(Object.prototype.hasOwnProperty.call(parsed.settings, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(parsed.settings, 'constructor')).toBe(false);
  });

  it('handles case-insensitive locale and rejects empty source suffixes', () => {
    expect(parseStudioUrl('?locale=PL').locale).toBe('pl');
    expect(parseStudioUrl('?locale=de-DE').locale).toBe('de');
    expect(parseStudioUrl('?locale=pt_BR').locale).toBe('pt');
    expect(parseStudioUrl('?locale=uk').locale).toBe('uk');
    expect(parseStudioUrl('?locale=ja').locale).toBe('en');
    expect(parseStudioUrl('?source=url:').source).toEqual({ kind: 'invalid', raw: 'url:' });
    expect(parseStudioUrl('?source=wikitree:').source).toEqual({
      kind: 'invalid',
      raw: 'wikitree:',
    });
    expect(parseStudioUrl('?source=preset:').source).toEqual({ kind: 'invalid', raw: 'preset:' });
    expect(parseStudioUrl('?source=local:').source).toEqual({ kind: 'invalid', raw: 'local:' });
  });

  it('filters decoded settings entries to finite primitives (boolean | finite number | string)', () => {
    const raw = JSON.stringify({
      okBool: true,
      okNum: 4,
      okStr: 'hourglass',
      badNull: null,
      badObj: { nested: 1 },
      badArr: [1, 2, 3],
    });
    const encoded = Buffer.from(raw, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    const parsed = parseStudioUrl(`?source=demo&plugin=topola-oaks&settings=${encoded}`);
    expect(parsed.settings).toEqual({
      okBool: true,
      okNum: 4,
      okStr: 'hourglass',
    });

    const onlyBad = Buffer.from(JSON.stringify({ a: null, b: {}, c: [] }), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const parsedBad = parseStudioUrl(`?source=demo&plugin=topola-oaks&settings=${onlyBad}`);
    expect(parsedBad.settings).toEqual({});
    expect(parsedBad.paneSettings['pane-1']).toBeUndefined();
  });

  it('enforces UTF-8 byte cap on pluginState serialization', () => {
    const hugeState = { note: 'ż'.repeat(3000) }; // > 6000 UTF-8 bytes
    const state = parseStudioUrl('?source=demo&plugin=topola-oaks');
    state.paneStates['pane-1'] = hugeState;
    state.pluginState = hugeState;
    const qs = serializeStudioUrl(state);
    expect(qs).not.toContain('pluginState=');
  });

  describe('viewport-aware default layout', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('defaults to single pane on mobile viewports while preserving explicit multi-pane URLs', () => {
      vi.stubGlobal('window', {
        innerWidth: 390,
        matchMedia: (query: string) => ({ matches: query.includes('767px') }),
      });

      expect(isMobileViewport()).toBe(true);
      expect(getDefaultWorkspacePreset()).toBe('single');

      const implicit = parseStudioUrl('?source=demo');
      expect(implicit.layout).toBe('single');
      expect(implicit.panes).toEqual(['topola-oaks']);

      const explicitLayout = parseStudioUrl('?source=demo&layout=main-side');
      expect(explicitLayout.layout).toBe('main-side');
      expect(explicitLayout.panes).toEqual(['topola-oaks', 'person-info-oaks']);

      const explicitPanes = parseStudioUrl('?source=demo&panes=topola-oaks,person-list-oaks');
      expect(explicitPanes.layout).toBe('main-side');
      expect(explicitPanes.panes).toEqual(['topola-oaks', 'person-list-oaks']);
    });

    it('defaults to main-side on desktop viewports', () => {
      vi.stubGlobal('window', {
        innerWidth: 1280,
        matchMedia: () => ({ matches: false }),
      });

      expect(isMobileViewport()).toBe(false);
      expect(getDefaultWorkspacePreset()).toBe('main-side');

      const implicit = parseStudioUrl('?source=demo');
      expect(implicit.layout).toBe('main-side');
      expect(implicit.panes).toEqual(['topola-oaks', 'person-info-oaks']);
    });
  });
});

describe('layout', () => {
  it('clamps non-finite ratios and guards getPaneBadgeStyle against NaN/fractional slots', () => {
    expect(clampRatio(Number.NaN)).toBe(0.5);
    expect(clampRatio(Number.POSITIVE_INFINITY)).toBe(0.5);
    expect(clampRatio(0.01)).toBe(0.18);
    expect(clampRatio(0.99)).toBe(0.82);

    expect(getPaneBadgeStyle(Number.NaN).badgeBg).toBe('bg-blue-600');
    expect(getPaneBadgeStyle(2.7).badgeBg).toBe('bg-teal-700');
  });

  it('updates, resets, and switches workspace presets cleanly', () => {
    const layout = createWorkspaceLayout('main-side');
    expect(getLeafPaneIds(layout.root)).toEqual(['pane-1', 'pane-2']);
    expect(hasCustomRatios('main-side', getSplitRatios(layout.root))).toBe(false);

    const resized = updateSplitRatio(layout.root, 'split-root', 0.55);
    expect(getSplitRatios(resized)).toEqual([0.55]);
    expect(hasCustomRatios('main-side', getSplitRatios(resized))).toBe(true);

    const reset = resetSplitRatio(resized, 'main-side', 'split-root');
    expect(getSplitRatios(reset)).toEqual([0.7]);

    const expanded = switchWorkspacePreset(layout, 'main-two-right');
    expect(getLeafPaneIds(expanded.root)).toEqual(['pane-1', 'pane-2', 'pane-3']);
    const shrunk = switchWorkspacePreset({ ...expanded, focusedPaneId: 'pane-3' }, 'single');
    expect(shrunk.focusedPaneId).toBe('pane-1');
  });
});
