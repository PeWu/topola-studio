import type { PluginState, SettingsValues } from '@oaksjs/plugin/types';
import type { StudioLocale } from '../i18n.js';

/** Discriminated union describing where a genealogy dataset is loaded from. */
export type SourceSpec =
  | { kind: 'demo' }
  | { kind: 'preset'; presetId: string }
  | { kind: 'local'; treeId: string }
  | { kind: 'url'; url: string; useCorsProxy?: boolean }
  | { kind: 'wikitree'; wikitreeId: string; useCorsProxy?: boolean }
  | { kind: 'invalid'; raw: string };

/** Complete application state synchronized with the browser URL query string. */
export interface StudioUrlState {
  embed: boolean;
  hasExplicitSource: boolean;
  locale: StudioLocale;
  source: SourceSpec;
  /** Curated plugin id OR full custom manifest URL (`https://...` / `http://...`). */
  plugin: string;
  rootPersonId: string | null;
  selectedPersonId: string | null;
  settings: SettingsValues;
  pluginState: PluginState;
  registryUrl?: string;
}

const MAX_PLUGIN_STATE_CHARS = 4096;

function encodeBase64Url(jsonText: string): string | null {
  if (jsonText.length > MAX_PLUGIN_STATE_CHARS) return null;
  try {
    const bytes = new TextEncoder().encode(jsonText);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  } catch {
    return null;
  }
}

function decodeBase64Url(encoded: string): unknown {
  if (encoded.length > MAX_PLUGIN_STATE_CHARS * 2) return null;
  try {
    const padded =
      encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

const LOCALE_STORAGE_KEY = 'topola-studio:locale:v1';

/** Persists the user's preferred UI locale to `localStorage`. */
export function savePreferredLocale(locale: StudioLocale): void {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore storage errors
  }
}

function loadPreferredLocale(): StudioLocale | null {
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (raw === 'en' || raw === 'pl') return raw;
  } catch {
    // ignore storage errors
  }
  return null;
}

/** Returns `true` when the `plugin` query parameter is an HTTP(S) manifest URL rather than a registry ID. */
export function isCustomManifestUrl(pluginParam: string): boolean {
  return /^https?:\/\//i.test(pluginParam.trim());
}

/** Parses a URL query string into normalized `StudioUrlState`, falling back to stored/browser locale and defaults. */
export function parseStudioUrl(search: string): StudioUrlState {
  const params = new URLSearchParams(search);
  const embed = params.get('embed') === '1' || params.get('embed') === 'true';
  const urlLocale = params.get('locale');
  const storedLocale = loadPreferredLocale();
  const browserLang = typeof navigator !== 'undefined' ? navigator.language : 'en';
  const rawLocale = urlLocale || storedLocale || (browserLang.startsWith('pl') ? 'pl' : 'en');
  const locale: StudioLocale = rawLocale.startsWith('pl') ? 'pl' : 'en';

  const sourceParam = params.get('source');
  const hasExplicitSource = sourceParam !== null && sourceParam.trim() !== '';
  const sourceRaw = (sourceParam ?? '').trim() || 'demo';
  let source: SourceSpec = { kind: 'demo' };
  if (sourceRaw === 'demo') {
    source = { kind: 'demo' };
  } else if (sourceRaw.startsWith('preset:')) {
    source = { kind: 'preset', presetId: sourceRaw.slice('preset:'.length) };
  } else if (sourceRaw.startsWith('local:')) {
    source = { kind: 'local', treeId: sourceRaw.slice('local:'.length) };
  } else if (sourceRaw.startsWith('url:')) {
    source = {
      kind: 'url',
      url: sourceRaw.slice('url:'.length),
      useCorsProxy: params.get('corsProxy') === '1',
    };
  } else if (sourceRaw.startsWith('wikitree:')) {
    source = {
      kind: 'wikitree',
      wikitreeId: sourceRaw.slice('wikitree:'.length),
      useCorsProxy: params.get('corsProxy') === '1',
    };
  } else {
    source = { kind: 'invalid', raw: sourceRaw };
  }

  const plugin = params.get('plugin') || 'topola-oaks';
  const rootPersonId = params.get('root');
  const selectedPersonId = params.get('selected');

  let settings: SettingsValues = {};
  const rawSettings = params.get('settings');
  if (rawSettings) {
    const decoded = decodeBase64Url(rawSettings);
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
      settings = decoded as SettingsValues;
    }
  }

  let pluginState: PluginState = null;
  const rawPs = params.get('pluginState');
  if (rawPs) {
    const decoded = decodeBase64Url(rawPs);
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
      pluginState = decoded as Record<string, unknown>;
    }
  }

  const registryUrl = params.get('registry') || undefined;

  return {
    embed,
    hasExplicitSource,
    locale,
    source,
    plugin,
    rootPersonId,
    selectedPersonId,
    settings,
    pluginState,
    registryUrl,
  };
}

/** Serializes `StudioUrlState` into a query string, omitting default declarative settings to keep URLs compact. */
export function serializeStudioUrl(
  state: StudioUrlState,
  defaultSettings: SettingsValues = {},
): string {
  const params = new URLSearchParams();
  if (state.embed) params.set('embed', '1');
  if (state.locale !== 'en') params.set('locale', state.locale);
  if (state.registryUrl) params.set('registry', state.registryUrl);

  if (state.source.kind === 'preset') {
    params.set('source', `preset:${state.source.presetId}`);
  } else if (state.source.kind === 'local') {
    params.set('source', `local:${state.source.treeId}`);
  } else if (state.source.kind === 'url') {
    params.set('source', `url:${state.source.url}`);
    if (state.source.useCorsProxy) params.set('corsProxy', '1');
  } else if (state.source.kind === 'wikitree') {
    params.set('source', `wikitree:${state.source.wikitreeId}`);
    if (state.source.useCorsProxy) params.set('corsProxy', '1');
  } else if (state.source.kind === 'invalid') {
    params.set('source', state.source.raw);
  } else {
    params.set('source', 'demo');
  }

  if (state.plugin) params.set('plugin', state.plugin);
  if (state.rootPersonId) params.set('root', state.rootPersonId);
  if (state.selectedPersonId && state.selectedPersonId !== state.rootPersonId) {
    params.set('selected', state.selectedPersonId);
  }

  // Only serialize non-default declarative settings
  const nonDefault: SettingsValues = {};
  for (const [k, v] of Object.entries(state.settings)) {
    if (defaultSettings[k] !== v) {
      nonDefault[k] = v;
    }
  }
  if (Object.keys(nonDefault).length > 0) {
    const enc = encodeBase64Url(JSON.stringify(nonDefault));
    if (enc) params.set('settings', enc);
  }

  if (state.pluginState && Object.keys(state.pluginState).length > 0) {
    const enc = encodeBase64Url(JSON.stringify(state.pluginState));
    if (enc) params.set('pluginState', enc);
  }

  const qs = params.toString();
  return qs ? `?${qs}` : window.location.pathname;
}
