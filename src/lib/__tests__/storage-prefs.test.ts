import type { SettingsSchema } from '@oaksjs/plugin/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPngScale, resetPngScaleCache, setPngScale } from '../export-prefs.js';
import {
  clearSavedPluginSettings,
  loadSavedPluginSettings,
  savePluginSettings,
} from '../plugin-settings-storage.js';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

const sampleSchema: SettingsSchema = {
  sections: [
    {
      id: 'general',
      title: 'General',
      fields: [
        {
          key: 'chartType',
          type: 'select',
          label: 'Chart type',
          default: 'hourglass',
          options: [
            { value: 'hourglass', label: 'Hourglass' },
            { value: 'relatives', label: 'Relatives' },
          ],
        },
        { key: 'generations', type: 'number', label: 'Generations', default: 4 },
        { key: 'showPhotos', type: 'boolean', label: 'Show photos', default: true },
      ],
    },
  ],
};

describe('export-prefs & plugin-settings-storage', () => {
  beforeEach(() => {
    const localStorage = createMemoryStorage();
    vi.stubGlobal('window', { localStorage });
    resetPngScaleCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetPngScaleCache();
  });

  it('defaults PNG scale to 2 and persists valid updates across cache resets', () => {
    expect(loadPngScale()).toBe(2);
    setPngScale(3);
    expect(loadPngScale()).toBe(3);
    resetPngScaleCache();
    expect(loadPngScale()).toBe(3);
    setPngScale(1);
    resetPngScaleCache();
    expect(loadPngScale()).toBe(1);
  });

  it('persists only non-default plugin settings and removes the entry when reset to defaults', () => {
    expect(loadSavedPluginSettings('topola-oaks')).toEqual({});

    savePluginSettings(
      'topola-oaks',
      { chartType: 'relatives', generations: 4, showPhotos: false },
      sampleSchema,
    );
    expect(loadSavedPluginSettings('topola-oaks')).toEqual({
      chartType: 'relatives',
      showPhotos: false,
    });

    // Saving back all defaults clears the stored entry
    savePluginSettings(
      'topola-oaks',
      { chartType: 'hourglass', generations: 4, showPhotos: true },
      sampleSchema,
    );
    expect(loadSavedPluginSettings('topola-oaks')).toEqual({});
  });

  it('clears saved plugin settings explicitly and ignores invalid/non-finite values', () => {
    savePluginSettings(
      'fancy-tree-oaks',
      { generations: 7, broken: Number.NaN, label: 'ok' },
      null,
    );
    expect(loadSavedPluginSettings('fancy-tree-oaks')).toEqual({
      generations: 7,
      label: 'ok',
    });

    clearSavedPluginSettings('fancy-tree-oaks');
    expect(loadSavedPluginSettings('fancy-tree-oaks')).toEqual({});
  });
});
