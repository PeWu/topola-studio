import {
  GrampsDataSource,
  loadGedcomFromUrl,
  type GrampsDataSourceOptions,
  type GrampsMetadataResponse,
} from '@oaksjs/datasource';
import type { DataSource } from '@oaksjs/shell';

/** Returns `true` if `hostname` refers to a loopback interface (`localhost`, `127.0.0.1`, `::1`). */
export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
}

/** Returns `true` if `rawUrl` parses as an HTTP(S) URL pointing to a loopback host. */
export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      isLoopbackHost(parsed.hostname)
    );
  } catch {
    return false;
  }
}

/** Validates and normalizes a Gramps bridge or Gramps Web base URL (stripping trailing slashes). */
export function normalizeGrampsBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported Gramps URL protocol: ${parsed.protocol}`);
  }
  return trimmed;
}

/** Actions use a reserved non-routable origin so shell HTTP link validation
 * can run without disclosing the bridge URL. Only the active host resolves it. */
const editBases = new Map<string, string>();
const actionOrigin = 'https://gramps.invalid';
function editUrl(sourceId: string, personId: string): string | null {
  const id = personId.trim();
  return editBases.has(sourceId) && id
    ? `${actionOrigin}/${sourceId}/edit?person=${encodeURIComponent(id)}`
    : null;
}

export function extractGrampsEditPersonId(url: string, grampsBaseUrl: string): string | null {
  try {
    const action = new URL(url);
    const sourceId = action.pathname.split('/')[1];
    if (
      !sourceId ||
      action.origin !== actionOrigin ||
      action.pathname !== `/${sourceId}/edit` ||
      editBases.get(sourceId) !== normalizeGrampsBaseUrl(grampsBaseUrl)
    )
      return null;
    return action.searchParams.get('person')?.trim() || null;
  } catch {
    return null;
  }
}

interface GrampsCapabilities {
  events: boolean;
  select: boolean;
  edit: boolean;
}
const capabilities = new WeakMap<DataSource, GrampsCapabilities>();
export function getGrampsCapabilities(source?: DataSource | null): GrampsCapabilities {
  return (source && capabilities.get(source)) || { events: false, select: false, edit: false };
}

function registerBridge(source: DataSource, base: string, meta?: GrampsMetadataResponse) {
  const bridge = meta?.bridge;
  if (!isLoopbackUrl(base) || bridge?.version !== 1) return;
  capabilities.set(source, {
    events: bridge.events === true,
    select: bridge.select === true,
    edit: bridge.edit === true,
  });
  if (bridge.edit === true) editBases.set(source.id, normalizeGrampsBaseUrl(base));
}

function releaseBridge(source: DataSource) {
  capabilities.delete(source);
  editBases.delete(source.id);
}

/** Sends a reverse action (`select` or `edit`) to a local Gramps Desktop bridge. */
export async function postGrampsAction(
  baseUrl: string,
  action: 'select' | 'edit',
  personId: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<boolean> {
  try {
    const normalized = normalizeGrampsBaseUrl(baseUrl);
    if (!isLoopbackUrl(normalized)) return false;
    const resp = await fetchImpl(`${normalized}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

let nextSourceId = 0;

// Do not pass through browser/network messages, status text, JSON snippets or
// caller-supplied abort reasons: any of them may contain the bridge session URL.
function throwIfCancelled(signal?: AbortSignal, error?: unknown): void {
  if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) {
    throw new DOMException('Gramps request aborted', 'AbortError');
  }
}

export class GrampsApiDataSource extends GrampsDataSource {
  constructor(options: GrampsDataSourceOptions) {
    super(options);
    registerBridge(this, options.baseUrl, options.initialMetadata);
  }
  override getPersonUrl(personId: string): string | null {
    return editUrl(this.id, personId) ?? super.getPersonUrl(personId);
  }
  override dispose(): void {
    releaseBridge(this);
    super.dispose();
  }
}

/** Probe JSON once. A missing endpoint or explicit snapshot declaration
 * supports GEDCOM; do not silently downgrade on outages or permission errors. */
export async function loadGrampsDataSource(
  rawBaseUrl: string,
  options?: { rootPersonId?: string | null; fetchImpl?: typeof fetch },
): Promise<DataSource> {
  const baseUrl = normalizeGrampsBaseUrl(rawBaseUrl);
  const fetchImpl = options?.fetchImpl ?? ((...args) => fetch(...args));
  const apiBaseUrl = /\/api$/i.test(baseUrl) ? baseUrl : `${baseUrl}/api`;
  let resp: Response;
  try {
    resp = await fetchImpl(`${apiBaseUrl}/metadata/`, { headers: { Accept: 'application/json' } });
  } catch (error) {
    throwIfCancelled(undefined, error);
    throw new Error('Gramps metadata request failed');
  }
  let meta: GrampsMetadataResponse | undefined;
  if (resp.ok) {
    if (!resp.headers.get('content-type')?.toLowerCase().includes('application/json'))
      throw new Error('Invalid Gramps metadata');
    meta = (await resp.json().catch((error) => {
      throwIfCancelled(undefined, error);
      throw new Error('Invalid Gramps metadata');
    })) as GrampsMetadataResponse;
    if (!meta || typeof meta !== 'object' || Array.isArray(meta))
      throw new Error('Invalid Gramps metadata');
    if (meta.bridge?.version !== 1 || meta.bridge.format !== 'gedcom') {
      return new GrampsApiDataSource({
        baseUrl,
        rootPersonId: options?.rootPersonId,
        fetchImpl,
        initialMetadata: meta,
      });
    }
  } else if (resp.status !== 404) {
    throw new Error(`Gramps HTTP ${resp.status}`);
  }

  const { dataSource: inner } = await loadGedcomFromUrl({
    url: `${baseUrl}/tree.ged`,
    useCorsProxy: false,
    allowCorsProxyFallback: false,
    label: 'Gramps',
    fetchImpl,
  }).catch((error) => {
    throwIfCancelled(undefined, error);
    throw new Error('Gramps snapshot request failed');
  });
  const id = `gramps:${++nextSourceId}`;
  const snapshot: DataSource = {
    id,
    label: 'Gramps',
    nativeFormat: inner.nativeFormat,
    isEager: inner.isEager,
    getSourceInfo: () => ({ ...inner.getSourceInfo(), id, label: 'Gramps' }),
    getDefaultRootPersonId: () => inner.getDefaultRootPersonId(),
    getPeople: (p, o) => inner.getPeople(p, o),
    getAncestors: (p, o) => inner.getAncestors(p, o),
    getDescendants: (p, o) => inner.getDescendants(p, o),
    getAll: (o) => inner.getAll(o),
    getMedia: (mediaId, o) =>
      inner.getMedia(mediaId, o).catch((error) => {
        throwIfCancelled(o?.signal, error);
        throw new Error('Gramps media request failed');
      }),
    getPersonUrl: (personId) => editUrl(id, personId),
    getPersonWebLinks: async (personId) =>
      (await inner.getPersonWebLinks(personId)).filter((url) => !isLoopbackUrl(url)),
    ...(inner.getSearchablePeople
      ? { getSearchablePeople: () => inner.getSearchablePeople!() }
      : {}),
    dispose: () => {
      releaseBridge(snapshot);
      inner.dispose();
    },
  };
  registerBridge(snapshot, baseUrl, meta);
  return snapshot;
}
