export const PLUGIN_FETCH_TIMEOUT_MS = 15_000;
export const MAX_PLUGIN_MANIFEST_BYTES = 1 * 1024 * 1024;
export const MAX_PLUGIN_BUNDLE_BYTES = 20 * 1024 * 1024;

/** Error thrown when a fetched plugin manifest or bundle exceeds its maximum allowed byte size. */
export class PluginResponseTooLargeError extends Error {
  readonly url: string;
  readonly maxBytes: number;

  constructor(url: string, maxBytes: number) {
    super(`Plugin response exceeds maximum size (${maxBytes} bytes): ${url}`);
    this.name = 'PluginResponseTooLargeError';
    this.url = url;
    this.maxBytes = maxBytes;
  }
}

/** Returns `true` when `rawUrl` resolves to the exact same origin as the current window. */
export function isSameOriginUrl(rawUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const base = new URL(window.location.href);
    const resolved = new URL(rawUrl, base);
    return resolved.origin === base.origin;
  } catch {
    return false;
  }
}

function requestUrlString(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function combineSignals(
  callerSignal: AbortSignal | null | undefined,
  timeoutMs: number,
): AbortSignal | undefined {
  const timeoutSignal =
    timeoutMs > 0 && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  if (!callerSignal) return timeoutSignal;
  if (!timeoutSignal) return callerSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([callerSignal, timeoutSignal]);
  }
  const controller = new AbortController();
  const abort = (source: AbortSignal) => {
    if (!controller.signal.aborted) {
      controller.abort(source.reason);
    }
  };
  if (callerSignal.aborted) {
    abort(callerSignal);
  } else if (timeoutSignal.aborted) {
    abort(timeoutSignal);
  } else {
    callerSignal.addEventListener('abort', () => abort(callerSignal), { once: true });
    timeoutSignal.addEventListener('abort', () => abort(timeoutSignal), { once: true });
  }
  return controller.signal;
}

async function readBoundedBytes(
  resp: Response,
  url: string,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const contentLengthHeader = resp.headers?.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await resp.body?.cancel?.().catch(() => {});
      throw new PluginResponseTooLargeError(url, maxBytes);
    }
  }

  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new PluginResponseTooLargeError(url, maxBytes);
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    const combined = new Uint8Array(new ArrayBuffer(total));
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return combined;
  }

  const buf = await resp.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    throw new PluginResponseTooLargeError(url, maxBytes);
  }
  const copy = new Uint8Array(new ArrayBuffer(buf.byteLength));
  copy.set(new Uint8Array(buf));
  return copy;
}

function selectMaxBytes(
  url: string,
  contentType: string | null,
  maxManifestBytes: number,
  maxBundleBytes: number,
): number {
  const lowerType = (contentType ?? '').toLowerCase();
  if (lowerType.includes('application/json') || lowerType.includes('+json')) {
    return maxManifestBytes;
  }
  try {
    const base = typeof window !== 'undefined' ? window.location.href : 'https://example.invalid/';
    const pathname = new URL(url, base).pathname.toLowerCase();
    if (pathname.endsWith('.json')) return maxManifestBytes;
  } catch {
    // fall through to bundle limit
  }
  return maxBundleBytes;
}

export interface SafePluginFetchOptions {
  baseFetch?: typeof fetch;
  timeoutMs?: number;
  maxManifestBytes?: number;
  maxBundleBytes?: number;
}

/**
 * Wraps `fetch` for `PluginBundleLoader` with:
 * - `credentials: 'omit'` on cross-origin requests (`'same-origin'` for same-origin),
 * - an automatic request timeout, and
 * - streaming response byte limits (1 MB for JSON manifests, 20 MB for JS bundles).
 */
export function createSafePluginFetch(options?: SafePluginFetchOptions): typeof fetch {
  const baseFetch = options?.baseFetch ?? ((...args) => fetch(...args));
  const timeoutMs = options?.timeoutMs ?? PLUGIN_FETCH_TIMEOUT_MS;
  const maxManifestBytes = options?.maxManifestBytes ?? MAX_PLUGIN_MANIFEST_BYTES;
  const maxBundleBytes = options?.maxBundleBytes ?? MAX_PLUGIN_BUNDLE_BYTES;

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = requestUrlString(input);
    const sameOrigin = isSameOriginUrl(url);
    const signal = combineSignals(init?.signal, timeoutMs);
    const nextInit: RequestInit = {
      ...init,
      credentials: sameOrigin ? 'same-origin' : 'omit',
      ...(signal ? { signal } : {}),
    };

    const resp = await baseFetch(input, nextInit);
    if (!resp.ok) return resp;

    const maxBytes = selectMaxBytes(
      url,
      resp.headers?.get('content-type') ?? null,
      maxManifestBytes,
      maxBundleBytes,
    );
    const bytes = await readBoundedBytes(resp, url, maxBytes);
    const headers = new Headers(resp.headers);
    headers.delete('content-encoding');
    headers.set('content-length', String(bytes.byteLength));
    return new Response(bytes, {
      status: resp.status,
      statusText: resp.statusText,
      headers,
    });
  };
}
