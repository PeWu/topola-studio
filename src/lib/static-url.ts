const STATIC_URL_META_NAME = 'topola-static-url';

function normalizeStaticUrlValue(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Ignore unexpanded Caddy template placeholders (e.g. when served outside Docker/Caddy).
  if (trimmed.includes('{{') || trimmed.includes('}}')) return null;
  return trimmed;
}

/**
 * Reads the configured fixed GEDCOM / GEDZIP URL for single-tree self-hosted deployments.
 *
 * Precedence:
 * 1. Runtime `<meta name="topola-static-url" content="...">` (populated by Caddy's `templates`
 *    directive from `STATIC_URL` in Docker deployments).
 * 2. Build-time `VITE_STATIC_URL` environment variable.
 */
export function getConfiguredStaticUrl(): string | null {
  if (typeof document !== 'undefined') {
    const meta = document.querySelector(`meta[name="${STATIC_URL_META_NAME}"]`);
    const fromMeta = normalizeStaticUrlValue(meta?.getAttribute('content'));
    if (fromMeta) return fromMeta;
  }
  const fromEnv = normalizeStaticUrlValue(import.meta.env.VITE_STATIC_URL as string | undefined);
  return fromEnv;
}

export type GedcomUrlValidationCode = 'PROTOCOL_RELATIVE' | 'INVALID_URL' | 'UNSUPPORTED_PROTOCOL';

/** Coded error thrown when a GEDCOM URL fails protocol or syntax validation. */
export class GedcomUrlValidationError extends Error {
  readonly code: GedcomUrlValidationCode;
  readonly detail: string;

  constructor(code: GedcomUrlValidationCode, detail: string, message: string) {
    super(message);
    this.name = 'GedcomUrlValidationError';
    this.code = code;
    this.detail = detail;
  }
}

/**
 * Resolves a GEDCOM URL that may be relative (e.g. `family.ged` or `./data/family.gdz`)
 * against the current page URL so `@oaksjs/datasource`'s `loadGedcomFromUrl` receives
 * an absolute `http(s)://` URL. Rejects non-HTTP(S) schemes and protocol-relative URLs.
 */
export function resolveGedcomUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return trimmed;
  if (trimmed.startsWith('//')) {
    throw new GedcomUrlValidationError(
      'PROTOCOL_RELATIVE',
      trimmed,
      'Unsupported URL protocol: protocol-relative URLs are not allowed',
    );
  }
  const base = typeof window !== 'undefined' ? window.location.href : 'https://localhost/';
  let parsed: URL;
  try {
    parsed = new URL(trimmed, base);
  } catch {
    throw new GedcomUrlValidationError('INVALID_URL', trimmed, `Invalid GEDCOM URL: ${trimmed}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new GedcomUrlValidationError(
      'UNSUPPORTED_PROTOCOL',
      parsed.protocol,
      `Unsupported URL protocol: ${parsed.protocol}`,
    );
  }
  return parsed.href;
}
