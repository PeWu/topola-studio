declare global {
  interface Window {
    umami?: {
      track: (eventName: string, eventData?: Record<string, string | number | boolean>) => void;
    };
  }
}

export type SourceAnalyticsType = 'url' | 'local' | 'wikitree' | 'preset' | 'demo';
export type SourceCacheStatus = 'fetched' | 'cached' | 'uploaded' | 'bundled';
export type PluginCacheStatus = 'fetched' | 'cached';

/**
 * Sends a privacy-safe custom event to Umami if the tracker is loaded.
 * Never pass PII (filenames, remote URLs, person names, or WikiTree IDs).
 */
export function trackEvent(
  eventName: string,
  eventData?: Record<string, string | number | boolean>,
): void {
  try {
    window.umami?.track(eventName, eventData);
  } catch {
    // Analytics must never interrupt app execution
  }
}

/** Tracks which dataset source type was loaded and whether it was fetched or cached. */
export function trackSourceLoad(type: SourceAnalyticsType, cache: SourceCacheStatus): void {
  trackEvent('source_load', { type, cache });
}

/** Tracks which visualization plugin was mounted and whether its bundle was fetched or cached. */
export function trackPluginLoad(plugin: string, cache: PluginCacheStatus): void {
  trackEvent('plugin_load', { plugin, cache });
}

/** Tracks explicit UI locale switches (complements Umami's native browser-language tracking). */
export function trackLocaleChange(locale: string): void {
  trackEvent('locale_change', { locale });
}
