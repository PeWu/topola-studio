import type { PluginState, SettingsValues } from '@oaksjs/plugin/types';
import type { StudioLocale } from '../i18n.js';
import {
  clampRatio,
  DEFAULT_SLOT_PLUGINS,
  getDefaultWorkspacePreset,
  hasCustomRatios,
  isPresetLayoutId,
  PRESET_PANE_IDS,
  type PaneId,
  type PresetLayoutId,
} from './layout.js';

/** Discriminated union describing where a genealogy dataset is loaded from. */
export type SourceSpec =
  | { kind: 'demo' }
  | { kind: 'preset'; presetId: string }
  | { kind: 'local'; treeId: string }
  | { kind: 'url'; url: string; useCorsProxy?: boolean }
  | { kind: 'wikitree'; wikitreeId: string; useCorsProxy?: boolean }
  | { kind: 'gramps'; url: string }
  | { kind: 'invalid'; raw: string };

/** Complete application state synchronized with the browser URL query string. */
export interface StudioUrlState {
  embed: boolean;
  hasExplicitSource: boolean;
  hasExplicitLayoutOrPlugin: boolean;
  locale: StudioLocale;
  source: SourceSpec;
  /** Active preset layout (`single`, `main-side`, `main-two-right`). */
  layout: PresetLayoutId;
  /** Ordered plugin params for the active layout's pane slots. */
  panes: string[];
  /** Optional custom split ratios overriding preset defaults. */
  ratios?: number[];
  /** Primary pane plugin id OR custom manifest URL (alias of `panes[0]`). */
  plugin: string;
  rootPersonId: string | null;
  selectedPersonId: string | null;
  /** Per-pane declarative settings keyed by `PaneId` (`pane-1`, `pane-2`, ...). */
  paneSettings: Record<PaneId, SettingsValues>;
  /** Per-pane ephemeral plugin state keyed by `PaneId`. */
  paneStates: Record<PaneId, PluginState>;
  /** Alias of `paneSettings['pane-1']` for convenience. */
  settings: SettingsValues;
  /** Alias of `paneStates['pane-1']` for convenience. */
  pluginState: PluginState;
  registryUrl?: string;
}

const MAX_PLUGIN_STATE_BYTES = 4096;
const MAX_PLUGIN_STATE_B64_CHARS = Math.ceil((MAX_PLUGIN_STATE_BYTES * 4) / 3) + 4;
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function encodeBase64Url(jsonText: string): string | null {
  try {
    const bytes = new TextEncoder().encode(jsonText);
    if (bytes.length > MAX_PLUGIN_STATE_BYTES) return null;
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  } catch {
    return null;
  }
}

function stripUnsafeKeys(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map(stripUnsafeKeys);
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (UNSAFE_OBJECT_KEYS.has(k)) continue;
    clean[k] = stripUnsafeKeys(v);
  }
  return clean;
}

function decodeBase64Url(encoded: string): unknown {
  if (encoded.length > MAX_PLUGIN_STATE_B64_CHARS) return null;
  try {
    const padded =
      encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
    const bin = atob(padded);
    if (bin.length > MAX_PLUGIN_STATE_BYTES) return null;
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return stripUnsafeKeys(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

function decodeObjectParam(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  const decoded = decodeBase64Url(raw);
  if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
    return decoded as Record<string, unknown>;
  }
  return null;
}

function sanitizeSettingsObject(raw: Record<string, unknown>): SettingsValues {
  const clean: SettingsValues = {};
  for (const [k, v] of Object.entries(raw)) {
    if (
      typeof v === 'boolean' ||
      typeof v === 'string' ||
      (typeof v === 'number' && Number.isFinite(v))
    ) {
      clean[k] = v;
    }
  }
  return clean;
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
export function parseStudioUrl(
  search: string,
  options?: { staticUrl?: string | null; defaultLayout?: PresetLayoutId },
): StudioUrlState {
  const params = new URLSearchParams(search);
  const embed = params.get('embed') === '1' || params.get('embed') === 'true';
  const urlLocale = params.get('locale');
  const storedLocale = loadPreferredLocale();
  const browserLang = typeof navigator !== 'undefined' ? navigator.language : 'en';
  const rawLocale =
    urlLocale || storedLocale || (browserLang.toLowerCase().startsWith('pl') ? 'pl' : 'en');
  const locale: StudioLocale = rawLocale.toLowerCase().startsWith('pl') ? 'pl' : 'en';

  const staticUrl = options?.staticUrl?.trim() || null;
  const sourceParam = params.get('source');
  const hasExplicitSource =
    Boolean(staticUrl) || (sourceParam !== null && sourceParam.trim() !== '');
  let source: SourceSpec = { kind: 'demo' };
  if (staticUrl) {
    source = {
      kind: 'url',
      url: staticUrl,
      useCorsProxy: params.get('corsProxy') === '1',
    };
  } else {
    const sourceRaw = (sourceParam ?? '').trim() || 'demo';
    if (sourceRaw === 'demo') {
      source = { kind: 'demo' };
    } else if (sourceRaw.startsWith('preset:')) {
      const presetId = sourceRaw.slice('preset:'.length).trim();
      source = presetId ? { kind: 'preset', presetId } : { kind: 'invalid', raw: sourceRaw };
    } else if (sourceRaw.startsWith('local:')) {
      const treeId = sourceRaw.slice('local:'.length).trim();
      source = treeId ? { kind: 'local', treeId } : { kind: 'invalid', raw: sourceRaw };
    } else if (sourceRaw.startsWith('url:')) {
      const url = sourceRaw.slice('url:'.length).trim();
      source = url
        ? {
            kind: 'url',
            url,
            useCorsProxy: params.get('corsProxy') === '1',
          }
        : { kind: 'invalid', raw: sourceRaw };
    } else if (sourceRaw.startsWith('wikitree:')) {
      const wikitreeId = sourceRaw.slice('wikitree:'.length).trim();
      source = wikitreeId
        ? {
            kind: 'wikitree',
            wikitreeId,
            useCorsProxy: params.get('corsProxy') === '1',
          }
        : { kind: 'invalid', raw: sourceRaw };
    } else if (sourceRaw.startsWith('gramps:')) {
      const url = sourceRaw.slice('gramps:'.length).trim();
      source = url ? { kind: 'gramps', url } : { kind: 'invalid', raw: sourceRaw };
    } else {
      source = { kind: 'invalid', raw: sourceRaw };
    }
  }

  const rawLayout = params.get('layout');
  const rawPanesParam = params.get('panes');
  const rawPluginParam = params.get('plugin');
  const parsedPanesList = rawPanesParam
    ? rawPanesParam
        .split(',')
        .map((s) => s.trim().replace(/%2C/gi, ','))
        .filter(Boolean)
    : [];

  const hasExplicitLayoutOrPlugin = Boolean(
    isPresetLayoutId(rawLayout) ||
    parsedPanesList.length > 0 ||
    (rawPluginParam !== null && rawPluginParam.trim() !== ''),
  );

  let layout: PresetLayoutId;
  if (isPresetLayoutId(rawLayout)) {
    layout = rawLayout;
  } else if (parsedPanesList.length >= 3) {
    layout = 'main-two-right';
  } else if (parsedPanesList.length === 2) {
    layout = 'main-side';
  } else if (embed || (rawPluginParam !== null && rawPluginParam.trim() !== '')) {
    // Legacy single-plugin permalink or embed mode stays single-pane for backwards compatibility.
    layout = 'single';
  } else {
    layout = options?.defaultLayout ?? getDefaultWorkspacePreset();
  }

  const slotIds = PRESET_PANE_IDS[layout];
  const panes: string[] = slotIds.map((_, idx) => {
    if (parsedPanesList[idx]) return parsedPanesList[idx]!;
    if (idx === 0 && rawPluginParam?.trim()) return rawPluginParam.trim();
    return DEFAULT_SLOT_PLUGINS[idx] ?? 'topola-oaks';
  });

  let ratios: number[] | undefined;
  const rawRatios = params.get('ratios');
  if (rawRatios) {
    const parsed = rawRatios
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    if (parsed.length > 0) {
      ratios = parsed.map((n) => clampRatio(n));
    }
  }

  const plugin = panes[0] ?? 'topola-oaks';
  const rootPersonId = params.get('root');
  const selectedPersonId = params.get('selected');

  const paneSettings: Record<PaneId, SettingsValues> = {};
  const paneStates: Record<PaneId, PluginState> = {};

  slotIds.forEach((paneId, idx) => {
    const n = idx + 1;
    const rawS = params.get(`s${n}`) ?? (idx === 0 ? params.get('settings') : null);
    const decodedS = decodeObjectParam(rawS);
    if (decodedS) {
      const sanitized = sanitizeSettingsObject(decodedS);
      if (Object.keys(sanitized).length > 0) {
        paneSettings[paneId] = sanitized;
      }
    }

    const rawPs = params.get(`ps${n}`) ?? (idx === 0 ? params.get('pluginState') : null);
    const decodedPs = decodeObjectParam(rawPs);
    if (decodedPs) {
      paneStates[paneId] = decodedPs;
    }
  });

  const settings = paneSettings['pane-1'] ?? {};
  const pluginState = paneStates['pane-1'] ?? null;
  const registryUrl = params.get('registry') || undefined;

  return {
    embed,
    hasExplicitSource,
    hasExplicitLayoutOrPlugin,
    locale,
    source,
    layout,
    panes,
    ratios,
    plugin,
    rootPersonId,
    selectedPersonId,
    paneSettings,
    paneStates,
    settings,
    pluginState,
    registryUrl,
  };
}

/** Serializes `StudioUrlState` into a query string, omitting default declarative settings to keep URLs compact. */
export function serializeStudioUrl(
  state: StudioUrlState,
  defaultSettingsByPane: Record<PaneId, SettingsValues> = {},
  options?: { omitSource?: boolean },
): string {
  const params = new URLSearchParams();
  if (state.embed) params.set('embed', '1');
  params.set('locale', state.locale);
  if (state.registryUrl) params.set('registry', state.registryUrl);

  if (options?.omitSource) {
    if (
      (state.source.kind === 'url' || state.source.kind === 'wikitree') &&
      state.source.useCorsProxy
    ) {
      params.set('corsProxy', '1');
    }
  } else if (state.source.kind === 'preset') {
    params.set('source', `preset:${state.source.presetId}`);
  } else if (state.source.kind === 'local') {
    params.set('source', `local:${state.source.treeId}`);
  } else if (state.source.kind === 'url') {
    params.set('source', `url:${state.source.url}`);
    if (state.source.useCorsProxy) params.set('corsProxy', '1');
  } else if (state.source.kind === 'wikitree') {
    params.set('source', `wikitree:${state.source.wikitreeId}`);
    if (state.source.useCorsProxy) params.set('corsProxy', '1');
  } else if (state.source.kind === 'gramps') {
    params.set('source', `gramps:${state.source.url}`);
  } else if (state.source.kind === 'invalid') {
    params.set('source', state.source.raw);
  } else {
    params.set('source', 'demo');
  }

  const slotIds = PRESET_PANE_IDS[state.layout];

  if (state.layout === 'single') {
    const primaryPlugin = state.panes[0] || state.plugin;
    if (primaryPlugin) params.set('plugin', primaryPlugin);
  } else {
    params.set('layout', state.layout);
    const activePanes = slotIds.map((_, idx) =>
      (state.panes[idx] ?? DEFAULT_SLOT_PLUGINS[idx] ?? 'topola-oaks').replace(/,/g, '%2C'),
    );
    params.set('panes', activePanes.join(','));
    if (state.ratios && hasCustomRatios(state.layout, state.ratios)) {
      params.set('ratios', state.ratios.map((r) => Number(r.toFixed(2)).toString()).join(','));
    }
  }

  if (state.rootPersonId) params.set('root', state.rootPersonId);
  if (state.selectedPersonId && state.selectedPersonId !== state.rootPersonId) {
    params.set('selected', state.selectedPersonId);
  }

  slotIds.forEach((paneId, idx) => {
    const rawSettings = state.paneSettings[paneId] ?? (idx === 0 ? state.settings : undefined);
    const defaults = defaultSettingsByPane[paneId] ?? {};
    if (rawSettings) {
      const nonDefault: SettingsValues = {};
      for (const [k, v] of Object.entries(rawSettings)) {
        if (defaults[k] !== v) {
          nonDefault[k] = v;
        }
      }
      if (Object.keys(nonDefault).length > 0) {
        const enc = encodeBase64Url(JSON.stringify(nonDefault));
        if (enc) {
          params.set(state.layout === 'single' ? 'settings' : `s${idx + 1}`, enc);
        }
      }
    }

    const ps = state.paneStates[paneId] ?? (idx === 0 ? state.pluginState : null);
    if (ps && Object.keys(ps).length > 0) {
      const enc = encodeBase64Url(JSON.stringify(ps));
      if (enc) {
        params.set(state.layout === 'single' ? 'pluginState' : `ps${idx + 1}`, enc);
      }
    }
  });

  const qs = params.toString();
  const fallbackPath = typeof window !== 'undefined' ? window.location.pathname : '/';
  return qs ? `?${qs}` : fallbackPath;
}
