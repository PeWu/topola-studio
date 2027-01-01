import type { SettingsSchema, SettingsValues } from '@oaksjs/plugin/types';

const PLUGIN_SETTINGS_STORAGE_KEY = 'topola-studio:plugin-settings:v1';
const MAX_STORED_PLUGINS = 50;
const MAX_KEYS_PER_PLUGIN = 80;
const MAX_STRING_LEN = 256;

function sanitizeSettingsValues(raw: unknown): SettingsValues {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: SettingsValues = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_KEYS_PER_PLUGIN) break;
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof v === 'boolean') {
      clean[k] = v;
      count++;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      clean[k] = v;
      count++;
    } else if (typeof v === 'string' && v.length <= MAX_STRING_LEN) {
      clean[k] = v;
      count++;
    }
  }
  return clean;
}

function readAllSavedPluginSettings(): Record<string, SettingsValues> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PLUGIN_SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, SettingsValues> = {};
    let pluginCount = 0;
    for (const [pluginKey, values] of Object.entries(parsed as Record<string, unknown>)) {
      if (pluginCount >= MAX_STORED_PLUGINS) break;
      if (pluginKey === '__proto__' || pluginKey === 'constructor' || pluginKey === 'prototype') {
        continue;
      }
      const clean = sanitizeSettingsValues(values);
      if (Object.keys(clean).length > 0) {
        out[pluginKey] = clean;
        pluginCount++;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeAllSavedPluginSettings(map: Record<string, SettingsValues>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map);
    if (entries.length === 0) {
      window.localStorage.removeItem(PLUGIN_SETTINGS_STORAGE_KEY);
      return;
    }
    const trimmed = Object.fromEntries(entries.slice(-MAX_STORED_PLUGINS));
    window.localStorage.setItem(PLUGIN_SETTINGS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

/** Loads previously persisted non-default settings for a plugin ID or custom manifest URL. */
export function loadSavedPluginSettings(pluginParam: string): SettingsValues {
  if (!pluginParam) return {};
  const all = readAllSavedPluginSettings();
  return all[pluginParam] ? { ...all[pluginParam]! } : {};
}

/**
 * Persists only non-default settings for `pluginParam` (when `schema` is available).
 * Removes the stored entry automatically when all values match defaults.
 */
export function savePluginSettings(
  pluginParam: string,
  values: SettingsValues,
  schema: SettingsSchema | null,
): void {
  if (!pluginParam || typeof window === 'undefined') return;
  const clean = sanitizeSettingsValues(values);
  const diff: SettingsValues = {};
  if (schema) {
    const defaults = new Map<string, boolean | number | string>();
    for (const sec of schema.sections) {
      for (const f of sec.fields) {
        defaults.set(f.key, f.default);
      }
    }
    for (const [k, v] of Object.entries(clean)) {
      if (!defaults.has(k) || defaults.get(k) !== v) {
        diff[k] = v;
      }
    }
  } else {
    Object.assign(diff, clean);
  }

  const all = readAllSavedPluginSettings();
  if (Object.keys(diff).length === 0) {
    if (pluginParam in all) {
      delete all[pluginParam];
      writeAllSavedPluginSettings(all);
    }
    return;
  }
  // Move updated key to the end so recently-used plugins stay within MAX_STORED_PLUGINS.
  delete all[pluginParam];
  all[pluginParam] = diff;
  writeAllSavedPluginSettings(all);
}

/** Clears persisted settings for a single plugin. */
export function clearSavedPluginSettings(pluginParam: string): void {
  if (!pluginParam || typeof window === 'undefined') return;
  const all = readAllSavedPluginSettings();
  if (pluginParam in all) {
    delete all[pluginParam];
    writeAllSavedPluginSettings(all);
  }
}
