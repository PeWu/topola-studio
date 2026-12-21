import { loadGedcomFromUrl } from '@oaksjs/datasource';
import type {
  ExternalLink,
  GetAncestorsParams,
  GetDescendantsParams,
  GetPeopleParams,
  HubAttribute,
  HubData,
  HubEvent,
  HubFamily,
  HubMedia,
  HubName,
  HubNote,
  HubPerson,
  HubPlace,
  Sex,
  SimpleDate,
  SimpleDateParts,
  SimpleDateQualifier,
  SourceInfo,
  SubgraphResponse,
} from '@oaksjs/plugin/types';
import {
  parseGedcomDateToSimple,
  type DataSource,
  type DataSourceQueryOptions,
  type MediaAsset,
  type SearchCandidate,
} from '@oaksjs/shell';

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

/**
 * If `url` is a local Gramps bridge edit URL (`<grampsBaseUrl>/edit/<personId>`),
 * returns the decoded `personId`; otherwise returns `null`.
 */
export function extractGrampsEditPersonId(url: string, grampsBaseUrl: string): string | null {
  try {
    const normalizedBase = normalizeGrampsBaseUrl(grampsBaseUrl);
    const prefix = `${normalizedBase}/edit/`;
    if (!url.startsWith(prefix)) return null;
    const rawId = url.slice(prefix.length).split(/[?#]/)[0] ?? '';
    const decoded = decodeURIComponent(rawId).trim();
    return decoded || null;
  } catch {
    return null;
  }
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

// ---------------------------------------------------------------------------
// Gramps Web API / Local Gramps Desktop JSON DataSource (HubData)
// (Matches @oaksjs/datasource's GrampsDataSource; swap to package import once released.)
// ---------------------------------------------------------------------------

type GrampsTypeValue = string | { string?: string; value?: number };

interface GrampsName {
  type?: GrampsTypeValue;
  first_name?: string;
  surname_list?: Array<{ surname?: string; prefix?: string; primary?: boolean }>;
  suffix?: string;
  title?: string;
  nick?: string;
  call?: string;
}

interface GrampsDateObject {
  dateval?: number[];
  modifier?: number;
  quality?: number;
  text?: string;
}

interface GrampsEventRef {
  ref: string;
}

interface GrampsMediaRef {
  ref: string;
  rect?: number[];
}

interface GrampsPlace {
  handle: string;
  gramps_id?: string;
  title?: string;
  name?: string | { value?: string };
  lat?: string | number;
  long?: string | number;
}

interface GrampsNote {
  handle: string;
  gramps_id?: string;
  type?: GrampsTypeValue;
  text?: string | { string?: string };
}

interface GrampsMedia {
  handle: string;
  gramps_id?: string;
  desc?: string;
  mime?: string;
  path?: string;
}

interface GrampsEvent {
  handle: string;
  gramps_id?: string;
  type?: GrampsTypeValue;
  date?: GrampsDateObject | string | null;
  place?: string | null;
  description?: string;
  note_list?: string[];
  media_list?: GrampsMediaRef[];
}

interface GrampsFamily {
  handle: string;
  gramps_id?: string;
  father_handle?: string | null;
  mother_handle?: string | null;
  child_ref_list?: Array<{ ref: string }>;
  event_ref_list?: GrampsEventRef[];
  note_list?: string[];
  media_list?: GrampsMediaRef[];
  extended?: GrampsExtendedPayload;
}

interface GrampsPerson {
  handle: string;
  gramps_id?: string;
  gender?: number | string;
  primary_name?: GrampsName;
  alternate_names?: GrampsName[];
  family_list?: string[];
  parent_family_list?: string[];
  event_ref_list?: GrampsEventRef[];
  media_list?: GrampsMediaRef[];
  note_list?: string[];
  attribute_list?: Array<{ type?: GrampsTypeValue; value?: string }>;
  urls?: Array<{ path?: string; desc?: string }>;
  profile?: {
    name_given?: string;
    name_surname?: string;
    birth?: { date?: string; place?: string };
    death?: { date?: string; place?: string };
  };
  extended?: GrampsExtendedPayload;
}

interface GrampsExtendedPayload {
  people?: GrampsPerson[];
  families?: GrampsFamily[];
  parent_families?: GrampsFamily[];
  events?: GrampsEvent[];
  places?: GrampsPlace[];
  notes?: GrampsNote[];
  media?: GrampsMedia[];
}

interface GrampsMetadataResponse {
  tree_name?: string;
  person_count?: number;
  default_root_id?: string | null;
  database?: { title?: string; counts?: { people?: number } };
}

function extractTypeString(val: GrampsTypeValue | undefined): string {
  if (!val) return '';
  return (typeof val === 'string' ? val : (val.string ?? '')).trim();
}

function parseGrampsSex(gender: number | string | undefined): Sex {
  if (gender === 1 || gender === 'M' || gender === 'male' || gender === 'Male') return 'M';
  if (gender === 0 || gender === 'F' || gender === 'female' || gender === 'Female') return 'F';
  if (gender === 3 || gender === 'X' || gender === 'other' || gender === 'Other') return 'X';
  return 'U';
}

function normalizeEventType(rawType: string): string {
  switch (rawType.trim().toLowerCase()) {
    case 'birth':
      return 'BIRT';
    case 'death':
      return 'DEAT';
    case 'burial':
      return 'BURI';
    case 'baptism':
      return 'BAPM';
    case 'christening':
      return 'CHR';
    case 'marriage':
      return 'MARR';
    case 'divorce':
      return 'DIV';
    case 'occupation':
      return 'OCCU';
    case 'residence':
      return 'RESI';
    default:
      return rawType.trim() || 'EVEN';
  }
}

function dateParts(day?: number, month?: number, year?: number): SimpleDateParts {
  const out: SimpleDateParts = {};
  if (typeof year === 'number' && year !== 0) out.year = year;
  if (typeof month === 'number' && month >= 1 && month <= 12) out.month = month;
  if (typeof day === 'number' && day >= 1 && day <= 31) out.day = day;
  return out;
}

function parseGrampsDate(
  raw: GrampsDateObject | string | null | undefined,
): SimpleDate | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string') {
    const t = raw.trim();
    return t ? parseGedcomDateToSimple(t) : undefined;
  }
  const dv = Array.isArray(raw.dateval) ? raw.dateval : [];
  const mod = raw.modifier ?? 0;
  const qual = raw.quality ?? 0;
  const text = typeof raw.text === 'string' && raw.text.trim() ? raw.text.trim() : undefined;
  if (mod === 6 || dv.length === 0) {
    return text ? (parseGedcomDateToSimple(text) ?? { raw: text }) : undefined;
  }
  const start = dateParts(dv[0], dv[1], dv[2]);
  const hasStart = start.year !== undefined || start.month !== undefined || start.day !== undefined;
  let qualifier: SimpleDateQualifier | undefined;
  if (mod === 1) qualifier = 'before';
  else if (mod === 2) qualifier = 'after';
  else if (mod === 3) qualifier = 'about';
  else if (mod === 4) qualifier = 'between';
  else if (mod === 5) qualifier = 'from_to';
  else if (qual === 1) qualifier = 'estimated';
  else if (qual === 2) qualifier = 'calculated';
  else if (hasStart) qualifier = 'exact';

  let end: SimpleDateParts | undefined;
  if ((mod === 4 || mod === 5) && dv.length >= 7) {
    const ep = dateParts(dv[4], dv[5], dv[6]);
    if (ep.year !== undefined || ep.month !== undefined || ep.day !== undefined) end = ep;
  }
  if (!hasStart && !end && !text) return undefined;
  return {
    ...start,
    ...(qualifier ? { qualifier } : {}),
    ...(end ? { end } : {}),
    ...(text ? { raw: text } : {}),
  };
}

function grampsNameToHub(name: GrampsName | undefined, profile?: GrampsPerson['profile']): HubName {
  if (!name) {
    const given = profile?.name_given?.trim() || undefined;
    const surname = profile?.name_surname?.trim() || undefined;
    return {
      ...(given ? { given } : {}),
      ...(surname ? { surname } : {}),
      full: [given, surname].filter(Boolean).join(' ') || 'Unknown',
    };
  }
  const given = name.first_name?.trim() || undefined;
  const surnames = Array.isArray(name.surname_list) ? name.surname_list : [];
  const surnameParts = surnames
    .map((s) => [s.prefix?.trim(), s.surname?.trim()].filter(Boolean).join(' '))
    .filter(Boolean);
  const surname = surnameParts.length > 0 ? surnameParts.join(' ') : undefined;
  const prefix = name.title?.trim() || undefined;
  const suffix = name.suffix?.trim() || undefined;
  const nickname = name.nick?.trim() || name.call?.trim() || undefined;
  const type = extractTypeString(name.type) || undefined;
  return {
    ...(type ? { type } : {}),
    ...(given ? { given } : {}),
    ...(surname ? { surname } : {}),
    ...(prefix ? { prefix } : {}),
    ...(suffix ? { suffix } : {}),
    ...(nickname ? { nickname } : {}),
    full: [prefix, given, surname, suffix].filter(Boolean).join(' ') || 'Unknown',
  };
}

function encodeMediaRefId(ref: GrampsMediaRef): string {
  const r = ref.rect;
  if (
    Array.isArray(r) &&
    r.length === 4 &&
    r.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    !(r[0] === 0 && r[1] === 0 && r[2] === 100 && r[3] === 100) &&
    !(r[0] === 0 && r[1] === 0 && r[2] === 0 && r[3] === 0)
  ) {
    return `${ref.ref}@${r[0]},${r[1]},${r[2]},${r[3]}`;
  }
  return ref.ref;
}

function parseMediaRefId(mediaId: string): {
  handle: string;
  rect?: [number, number, number, number];
} {
  const idx = mediaId.indexOf('@');
  if (idx <= 0) return { handle: mediaId };
  const handle = mediaId.slice(0, idx);
  const nums = mediaId
    .slice(idx + 1)
    .split(',')
    .map((s) => Number(s.trim()));
  if (nums.length === 4 && nums.every((n) => Number.isFinite(n))) {
    return { handle, rect: [nums[0]!, nums[1]!, nums[2]!, nums[3]!] };
  }
  return { handle: mediaId };
}

function mergeHubData(a: HubData, b: HubData): HubData {
  const dedup = <T extends { id: string }>(xs?: T[], ys?: T[]): T[] | undefined => {
    const map = new Map<string, T>();
    for (const x of xs ?? []) map.set(x.id, x);
    for (const y of ys ?? []) map.set(y.id, y);
    return map.size > 0 ? [...map.values()] : undefined;
  };
  return {
    people: dedup(a.people, b.people) ?? [],
    families: dedup(a.families, b.families) ?? [],
    events: dedup(a.events, b.events),
    places: dedup(a.places, b.places),
    notes: dedup(a.notes, b.notes),
    media: dedup(a.media, b.media),
  };
}

/** Lazy `DataSource<'hub'>` talking to a Gramps Web API or local Gramps Desktop JSON bridge. */
export class GrampsApiDataSource implements DataSource<'hub'> {
  readonly id: string;
  readonly nativeFormat = 'hub' as const;
  readonly isEager = false;

  private readonly baseUrl: string;
  private readonly apiBaseUrl: string;
  private readonly personUrlTemplate: string;
  private readonly fetchImpl: typeof fetch;
  private _label: string;
  private personCount?: number;
  private preferredRootId: string | null;
  private discoveredDefaultRootId: string | null | undefined;
  private metadataLoaded = false;

  private readonly peopleByHandle = new Map<string, GrampsPerson>();
  private readonly handleByPersonId = new Map<string, string>();
  private readonly familiesByHandle = new Map<string, GrampsFamily>();
  private readonly eventsByHandle = new Map<string, GrampsEvent>();
  private readonly placesByHandle = new Map<string, GrampsPlace>();
  private readonly notesByHandle = new Map<string, GrampsNote>();
  private readonly mediaByHandle = new Map<string, GrampsMedia>();

  constructor(options: {
    baseUrl: string;
    rootPersonId?: string | null;
    label?: string;
    fetchImpl?: typeof fetch;
    initialMetadata?: GrampsMetadataResponse;
  }) {
    const normalized = normalizeGrampsBaseUrl(options.baseUrl);
    const parsed = new URL(normalized);
    this.baseUrl = normalized;
    this.apiBaseUrl = /\/api$/i.test(normalized) ? normalized : `${normalized}/api`;
    this.id = `gramps:${normalized}`;
    this._label =
      options.label?.trim() || (isLoopbackHost(parsed.hostname) ? 'Gramps' : parsed.hostname);
    this.preferredRootId = options.rootPersonId?.trim() || null;
    this.personUrlTemplate = isLoopbackHost(parsed.hostname)
      ? `${normalized}/edit/{id}`
      : `${parsed.origin}/person/{id}`;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));

    if (options.initialMetadata) {
      this.applyMetadata(options.initialMetadata);
      this.metadataLoaded = true;
    }
  }

  get label(): string {
    return this._label;
  }

  getSourceInfo(): SourceInfo {
    return {
      id: this.id,
      label: this._label,
      nativeFormat: this.nativeFormat,
      isEager: this.isEager,
      ...(this.personCount !== undefined ? { personCount: this.personCount } : {}),
    };
  }

  private applyMetadata(meta: GrampsMetadataResponse): void {
    const title = meta.tree_name?.trim() || meta.database?.title?.trim();
    if (title) this._label = title;
    const count = meta.person_count ?? meta.database?.counts?.people;
    if (typeof count === 'number' && Number.isFinite(count)) this.personCount = count;
    if (meta.default_root_id && !this.discoveredDefaultRootId) {
      this.discoveredDefaultRootId = meta.default_root_id;
    }
  }

  async getDefaultRootPersonId(options?: DataSourceQueryOptions): Promise<string | null> {
    if (this.preferredRootId) return this.preferredRootId;
    if (!this.metadataLoaded) {
      this.metadataLoaded = true;
      try {
        const meta = await this.fetchJson<GrampsMetadataResponse>('/metadata/', options?.signal);
        if (meta) this.applyMetadata(meta);
      } catch {
        // optional
      }
    }
    if (this.discoveredDefaultRootId !== undefined) return this.discoveredDefaultRootId;
    try {
      const list = await this.fetchJson<GrampsPerson[]>(
        '/people/?pagesize=1&profile=self',
        options?.signal,
      );
      if (Array.isArray(list) && list.length > 0) {
        this.ingestPerson(list[0]!);
        this.discoveredDefaultRootId = this.canonicalPersonId(list[0]!);
        return this.discoveredDefaultRootId;
      }
    } catch {
      // ignore
    }
    this.discoveredDefaultRootId = null;
    return null;
  }

  async getPeople(
    params: GetPeopleParams,
    options?: DataSourceQueryOptions,
  ): Promise<SubgraphResponse<HubData>> {
    const depth = Math.max(0, params.depth ?? 0);
    const visitedPeople = new Set<string>();
    const visitedFamilies = new Set<string>();
    let frontier = new Set<string>();

    for (const rawId of params.ids) {
      const person = await this.resolvePerson(rawId, options?.signal);
      if (person) {
        visitedPeople.add(person.handle);
        frontier.add(person.handle);
      }
    }

    for (let step = 0; step < depth && frontier.size > 0; step++) {
      const famHandles = new Set<string>();
      for (const h of frontier) {
        const p = this.peopleByHandle.get(h);
        if (!p) continue;
        if (params.includeParents || params.includeSiblings) {
          for (const fh of p.parent_family_list ?? []) famHandles.add(fh);
        }
        if (params.includeSpouses || params.includeChildren) {
          for (const fh of p.family_list ?? []) famHandles.add(fh);
        }
      }
      const fams = await this.loadFamilies([...famHandles], options?.signal);
      const nextPersonHandles = new Set<string>();
      for (const fam of fams) {
        visitedFamilies.add(fam.handle);
        const isParent = (fam.child_ref_list ?? []).some((c) => frontier.has(c.ref));
        const isSpouse =
          (fam.father_handle ? frontier.has(fam.father_handle) : false) ||
          (fam.mother_handle ? frontier.has(fam.mother_handle) : false);
        if (isParent) {
          if (params.includeParents) {
            if (fam.father_handle && !visitedPeople.has(fam.father_handle))
              nextPersonHandles.add(fam.father_handle);
            if (fam.mother_handle && !visitedPeople.has(fam.mother_handle))
              nextPersonHandles.add(fam.mother_handle);
          }
          if (params.includeSiblings) {
            for (const c of fam.child_ref_list ?? []) {
              if (!visitedPeople.has(c.ref)) nextPersonHandles.add(c.ref);
            }
          }
        }
        if (isSpouse) {
          if (params.includeSpouses) {
            if (fam.father_handle && !visitedPeople.has(fam.father_handle))
              nextPersonHandles.add(fam.father_handle);
            if (fam.mother_handle && !visitedPeople.has(fam.mother_handle))
              nextPersonHandles.add(fam.mother_handle);
          }
          if (params.includeChildren) {
            for (const c of fam.child_ref_list ?? []) {
              if (!visitedPeople.has(c.ref)) nextPersonHandles.add(c.ref);
            }
          }
        }
      }
      const loaded = await this.loadPeopleByHandles([...nextPersonHandles], options?.signal);
      const nextFrontier = new Set<string>();
      for (const p of loaded) {
        if (!visitedPeople.has(p.handle)) {
          visitedPeople.add(p.handle);
          nextFrontier.add(p.handle);
        }
      }
      frontier = nextFrontier;
    }

    return {
      format: 'hub',
      data: this.buildHubData(visitedPeople, visitedFamilies),
      complete: false,
    };
  }

  async getAncestors(
    params: GetAncestorsParams,
    options?: DataSourceQueryOptions,
  ): Promise<SubgraphResponse<HubData>> {
    const root = await this.resolvePerson(params.personId, options?.signal);
    if (!root) return { format: 'hub', data: { people: [], families: [] }, complete: false };
    const visitedPeople = new Set<string>([root.handle]);
    const visitedFamilies = new Set<string>();
    let frontier = new Set<string>([root.handle]);

    for (let g = 0; g < Math.max(0, params.generations) && frontier.size > 0; g++) {
      const famHandles = new Set<string>();
      for (const h of frontier) {
        for (const fh of this.peopleByHandle.get(h)?.parent_family_list ?? []) famHandles.add(fh);
      }
      const fams = await this.loadFamilies([...famHandles], options?.signal);
      const parentHandles = new Set<string>();
      for (const fam of fams) {
        visitedFamilies.add(fam.handle);
        if (fam.father_handle && !visitedPeople.has(fam.father_handle))
          parentHandles.add(fam.father_handle);
        if (fam.mother_handle && !visitedPeople.has(fam.mother_handle))
          parentHandles.add(fam.mother_handle);
      }
      const parents = await this.loadPeopleByHandles([...parentHandles], options?.signal);
      const next = new Set<string>();
      for (const p of parents) {
        visitedPeople.add(p.handle);
        next.add(p.handle);
      }
      frontier = next;
    }

    return {
      format: 'hub',
      data: this.buildHubData(visitedPeople, visitedFamilies),
      complete: false,
      scope: {
        rootPersonId: this.canonicalPersonId(root),
        ancestorGenerations: params.generations,
      },
    };
  }

  async getDescendants(
    params: GetDescendantsParams,
    options?: DataSourceQueryOptions,
  ): Promise<SubgraphResponse<HubData>> {
    const root = await this.resolvePerson(params.personId, options?.signal);
    if (!root) return { format: 'hub', data: { people: [], families: [] }, complete: false };
    const visitedPeople = new Set<string>([root.handle]);
    const visitedFamilies = new Set<string>();
    let frontier = new Set<string>([root.handle]);

    for (let g = 0; g < Math.max(0, params.generations) && frontier.size > 0; g++) {
      const famHandles = new Set<string>();
      for (const h of frontier) {
        for (const fh of this.peopleByHandle.get(h)?.family_list ?? []) famHandles.add(fh);
      }
      const fams = await this.loadFamilies([...famHandles], options?.signal);
      const spouses = new Set<string>();
      const children = new Set<string>();
      for (const fam of fams) {
        visitedFamilies.add(fam.handle);
        if (fam.father_handle && !visitedPeople.has(fam.father_handle))
          spouses.add(fam.father_handle);
        if (fam.mother_handle && !visitedPeople.has(fam.mother_handle))
          spouses.add(fam.mother_handle);
        for (const c of fam.child_ref_list ?? []) {
          if (!visitedPeople.has(c.ref)) children.add(c.ref);
        }
      }
      for (const s of await this.loadPeopleByHandles([...spouses], options?.signal)) {
        visitedPeople.add(s.handle);
      }
      const next = new Set<string>();
      for (const c of await this.loadPeopleByHandles([...children], options?.signal)) {
        visitedPeople.add(c.handle);
        next.add(c.handle);
      }
      frontier = next;
    }

    return {
      format: 'hub',
      data: this.buildHubData(visitedPeople, visitedFamilies),
      complete: false,
      scope: {
        rootPersonId: this.canonicalPersonId(root),
        descendantGenerations: params.generations,
      },
    };
  }

  async getAll(
    options?: DataSourceQueryOptions & { rootPersonId?: string },
  ): Promise<SubgraphResponse<HubData>> {
    const rootId = options?.rootPersonId ?? (await this.getDefaultRootPersonId(options));
    if (!rootId) return { format: 'hub', data: { people: [], families: [] }, complete: false };
    const [anc, desc] = await Promise.all([
      this.getAncestors({ personId: rootId, generations: 4 }, options),
      this.getDescendants({ personId: rootId, generations: 3 }, options),
    ]);
    return {
      format: 'hub',
      data: mergeHubData(anc.data, desc.data),
      complete: false,
      scope: {
        rootPersonId: anc.scope?.rootPersonId ?? rootId,
        ancestorGenerations: 4,
        descendantGenerations: 3,
        truncated: true,
        reason: 'gramps_bounded_neighborhood',
      },
    };
  }

  async getMedia(mediaId: string, options?: DataSourceQueryOptions): Promise<MediaAsset | null> {
    const { handle, rect } = parseMediaRefId(mediaId);
    const enc = encodeURIComponent(handle);
    const urls = rect
      ? [
          `${this.apiBaseUrl}/media/${enc}/cropped/${rect[0]}/${rect[1]}/${rect[2]}/${rect[3]}`,
          `${this.apiBaseUrl}/media/${enc}/file`,
        ]
      : [`${this.apiBaseUrl}/media/${enc}/file`];

    for (const url of urls) {
      try {
        const resp = await this.fetchImpl(url, { signal: options?.signal });
        if (!resp.ok) continue;
        const mimeType =
          resp.headers.get('content-type')?.split(';')[0]?.trim() ||
          this.mediaByHandle.get(handle)?.mime ||
          'application/octet-stream';
        return { mimeType, data: await resp.arrayBuffer() };
      } catch (err) {
        if (options?.signal?.aborted) throw err;
      }
    }
    return null;
  }

  getPersonUrl(personId: string): string | null {
    const t = personId.trim();
    return t ? this.personUrlTemplate.replace('{id}', encodeURIComponent(t)) : null;
  }

  getPersonWebLinks(personId: string): string[] {
    const h = this.handleByPersonId.get(personId) ?? personId;
    const p = this.peopleByHandle.get(h);
    const links: string[] = [];
    for (const u of p?.urls ?? []) {
      const path = u.path?.trim();
      if (path && /^https?:\/\//i.test(path) && !links.includes(path)) links.push(path);
    }
    return links;
  }

  getSearchablePeople(): SearchCandidate[] {
    return [...this.peopleByHandle.values()].map((p) => this.toSearchCandidate(p, 'local'));
  }

  async searchRemote(query: string, options?: DataSourceQueryOptions): Promise<SearchCandidate[]> {
    const q = query.trim();
    if (!q) return [];
    const params = new URLSearchParams({ query: q, pagesize: '25', profile: 'self' });
    const hits = await this.fetchJson<GrampsPerson[]>(
      `/people/?${params.toString()}`,
      options?.signal,
    );
    if (!Array.isArray(hits)) return [];
    return hits.map((p) => {
      this.ingestPerson(p);
      return this.toSearchCandidate(p, 'remote');
    });
  }

  dispose(): void {
    this.peopleByHandle.clear();
    this.handleByPersonId.clear();
    this.familiesByHandle.clear();
    this.eventsByHandle.clear();
    this.placesByHandle.clear();
    this.notesByHandle.clear();
    this.mediaByHandle.clear();
  }

  private async fetchJson<T>(path: string, signal?: AbortSignal): Promise<T> {
    const url = `${this.apiBaseUrl}${path}`;
    const resp = await this.fetchImpl(url, { headers: { Accept: 'application/json' }, signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} ${resp.statusText} loading ${url}`);
    return (await resp.json()) as T;
  }

  private canonicalPersonId(p: GrampsPerson): string {
    return p.gramps_id?.trim() || p.handle;
  }

  private canonicalFamilyId(f: GrampsFamily): string {
    return f.gramps_id?.trim() || f.handle;
  }

  private ingestExtended(ext: GrampsExtendedPayload | undefined): void {
    if (!ext) return;
    for (const e of ext.events ?? []) if (e.handle) this.eventsByHandle.set(e.handle, e);
    for (const pl of ext.places ?? []) if (pl.handle) this.placesByHandle.set(pl.handle, pl);
    for (const n of ext.notes ?? []) if (n.handle) this.notesByHandle.set(n.handle, n);
    for (const m of ext.media ?? []) if (m.handle) this.mediaByHandle.set(m.handle, m);
    for (const f of [...(ext.families ?? []), ...(ext.parent_families ?? [])]) {
      if (f.handle) this.ingestFamily(f);
    }
    for (const p of ext.people ?? []) if (p.handle) this.ingestPerson(p);
  }

  private ingestPerson(p: GrampsPerson): void {
    if (!p.handle) return;
    const prev = this.peopleByHandle.get(p.handle);
    const merged: GrampsPerson = prev
      ? {
          ...prev,
          ...p,
          family_list: p.family_list ?? prev.family_list,
          parent_family_list: p.parent_family_list ?? prev.parent_family_list,
          event_ref_list: p.event_ref_list ?? prev.event_ref_list,
          media_list: p.media_list ?? prev.media_list,
          note_list: p.note_list ?? prev.note_list,
          attribute_list: p.attribute_list ?? prev.attribute_list,
          urls: p.urls ?? prev.urls,
        }
      : p;
    this.peopleByHandle.set(merged.handle, merged);
    this.handleByPersonId.set(merged.handle, merged.handle);
    if (merged.gramps_id) this.handleByPersonId.set(merged.gramps_id.trim(), merged.handle);
    if (p.extended) this.ingestExtended(p.extended);
  }

  private ingestFamily(f: GrampsFamily): void {
    if (!f.handle) return;
    this.familiesByHandle.set(f.handle, f);
    if (f.extended) this.ingestExtended(f.extended);
  }

  private async resolvePerson(key: string, signal?: AbortSignal): Promise<GrampsPerson | null> {
    const k = key.trim();
    if (!k) return null;
    const cachedH = this.handleByPersonId.get(k);
    if (cachedH) {
      const c = this.peopleByHandle.get(cachedH);
      if (c && c.family_list !== undefined) return c;
    }
    try {
      const byId = await this.fetchJson<GrampsPerson[]>(
        `/people/?gramps_id=${encodeURIComponent(k)}&extend=all&profile=self`,
        signal,
      );
      if (Array.isArray(byId) && byId.length > 0) {
        this.ingestPerson(byId[0]!);
        return this.peopleByHandle.get(byId[0]!.handle) ?? null;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
    try {
      const byH = await this.fetchJson<GrampsPerson>(
        `/people/${encodeURIComponent(k)}?extend=all&profile=self`,
        signal,
      );
      if (byH?.handle) {
        this.ingestPerson(byH);
        return this.peopleByHandle.get(byH.handle) ?? null;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
    return cachedH ? (this.peopleByHandle.get(cachedH) ?? null) : null;
  }

  private async loadPeopleByHandles(
    handles: string[],
    signal?: AbortSignal,
  ): Promise<GrampsPerson[]> {
    const out: GrampsPerson[] = [];
    const missing: string[] = [];
    for (const h of handles) {
      const c = this.peopleByHandle.get(h);
      if (c && c.family_list !== undefined) out.push(c);
      else missing.push(h);
    }
    await Promise.all(
      missing.map(async (h) => {
        try {
          const p = await this.fetchJson<GrampsPerson>(
            `/people/${encodeURIComponent(h)}?extend=all&profile=self`,
            signal,
          );
          if (p?.handle) {
            this.ingestPerson(p);
            const stored = this.peopleByHandle.get(p.handle);
            if (stored) out.push(stored);
          }
        } catch (err) {
          if (signal?.aborted) throw err;
        }
      }),
    );
    return out;
  }

  private async loadFamilies(handles: string[], signal?: AbortSignal): Promise<GrampsFamily[]> {
    const out: GrampsFamily[] = [];
    const missing: string[] = [];
    for (const h of handles) {
      const c = this.familiesByHandle.get(h);
      if (c) out.push(c);
      else missing.push(h);
    }
    await Promise.all(
      missing.map(async (h) => {
        try {
          const f = await this.fetchJson<GrampsFamily>(
            `/families/${encodeURIComponent(h)}?extend=all`,
            signal,
          );
          if (f?.handle) {
            this.ingestFamily(f);
            const stored = this.familiesByHandle.get(f.handle);
            if (stored) out.push(stored);
          }
        } catch (err) {
          if (signal?.aborted) throw err;
        }
      }),
    );
    return out;
  }

  private buildHubData(personHandles: Set<string>, familyHandles: Set<string>): HubData {
    const people: HubPerson[] = [];
    const families: HubFamily[] = [];
    const usedEvents = new Map<string, HubEvent>();
    const usedPlaces = new Map<string, HubPlace>();
    const usedNotes = new Map<string, HubNote>();
    const usedMedia = new Map<string, HubMedia>();

    const collectNote = (nh: string): string | undefined => {
      const raw = this.notesByHandle.get(nh);
      if (!raw) return undefined;
      if (!usedNotes.has(nh)) {
        const text = typeof raw.text === 'string' ? raw.text : (raw.text?.string ?? '');
        const type = extractTypeString(raw.type) || undefined;
        usedNotes.set(nh, { id: raw.gramps_id?.trim() || nh, text, ...(type ? { type } : {}) });
      }
      return usedNotes.get(nh)!.id;
    };

    const collectPlace = (ph: string): HubPlace | undefined => {
      const raw = this.placesByHandle.get(ph);
      if (!raw) return undefined;
      if (!usedPlaces.has(ph)) {
        const name =
          raw.title?.trim() ||
          (typeof raw.name === 'string' ? raw.name : raw.name?.value)?.trim() ||
          ph;
        const lat = raw.lat !== undefined && raw.lat !== '' ? Number(raw.lat) : NaN;
        const lng = raw.long !== undefined && raw.long !== '' ? Number(raw.long) : NaN;
        usedPlaces.set(ph, {
          id: raw.gramps_id?.trim() || ph,
          name,
          ...(raw.title?.trim() ? { title: raw.title.trim() } : {}),
          ...(Number.isFinite(lat) && Number.isFinite(lng) ? { coordinates: { lat, lng } } : {}),
        });
      }
      return usedPlaces.get(ph);
    };

    const collectMedia = (ref: GrampsMediaRef): string => {
      const id = encodeMediaRefId(ref);
      const raw = this.mediaByHandle.get(ref.ref);
      if (!usedMedia.has(id)) {
        usedMedia.set(id, {
          id,
          ...(raw?.desc?.trim() ? { title: raw.desc.trim() } : {}),
          ...(raw?.mime?.trim() ? { mimeType: raw.mime.trim() } : {}),
          ...(raw?.path?.trim() ? { filename: raw.path.trim() } : {}),
        });
      }
      return id;
    };

    const collectEvent = (ref: GrampsEventRef): string | undefined => {
      const raw = this.eventsByHandle.get(ref.ref);
      if (!raw) return undefined;
      const eid = raw.gramps_id?.trim() || raw.handle;
      if (!usedEvents.has(eid)) {
        const rawType = extractTypeString(raw.type);
        const type = normalizeEventType(rawType);
        const date = parseGrampsDate(raw.date);
        const place = raw.place ? collectPlace(raw.place) : undefined;
        const notes = (raw.note_list ?? []).map(collectNote).filter((x): x is string => Boolean(x));
        const mediaIds = (raw.media_list ?? []).map(collectMedia);
        usedEvents.set(eid, {
          id: eid,
          type,
          ...(rawType && rawType !== type ? { label: rawType } : {}),
          ...(date ? { date } : {}),
          ...(place ? { placeId: place.id, place } : {}),
          ...(raw.description?.trim() ? { description: raw.description.trim() } : {}),
          ...(notes.length > 0 ? { notes } : {}),
          ...(mediaIds.length > 0 ? { mediaIds } : {}),
        });
      }
      return eid;
    };

    for (const h of personHandles) {
      const raw = this.peopleByHandle.get(h);
      if (!raw) continue;
      const id = this.canonicalPersonId(raw);
      const events = (raw.event_ref_list ?? [])
        .map(collectEvent)
        .filter((x): x is string => Boolean(x));
      const mediaIds = (raw.media_list ?? []).map(collectMedia);
      const notes = (raw.note_list ?? []).map(collectNote).filter((x): x is string => Boolean(x));
      const attributes: HubAttribute[] = (raw.attribute_list ?? [])
        .map((a) => ({ type: extractTypeString(a.type) || 'ATTR', value: (a.value ?? '').trim() }))
        .filter((a) => a.value.length > 0);
      const externalLinks: ExternalLink[] = [];
      const profileUrl = this.getPersonUrl(id);
      if (profileUrl) externalLinks.push({ label: 'Gramps', url: profileUrl });
      for (const u of raw.urls ?? []) {
        const path = u.path?.trim();
        if (path && /^https?:\/\//i.test(path)) {
          externalLinks.push({ ...(u.desc?.trim() ? { label: u.desc.trim() } : {}), url: path });
        }
      }
      people.push({
        id,
        primaryName: grampsNameToHub(raw.primary_name, raw.profile),
        ...(raw.alternate_names?.length
          ? { alternateNames: raw.alternate_names.map((n) => grampsNameToHub(n)) }
          : {}),
        sex: parseGrampsSex(raw.gender),
        events,
        parentFamilyIds: (raw.parent_family_list ?? []).map((fh) => {
          const f = this.familiesByHandle.get(fh);
          return f ? this.canonicalFamilyId(f) : fh;
        }),
        spouseFamilyIds: (raw.family_list ?? []).map((fh) => {
          const f = this.familiesByHandle.get(fh);
          return f ? this.canonicalFamilyId(f) : fh;
        }),
        mediaIds,
        ...(mediaIds[0] ? { primaryMediaId: mediaIds[0] } : {}),
        ...(notes.length > 0 ? { notes } : {}),
        ...(attributes.length > 0 ? { attributes } : {}),
        ...(externalLinks.length > 0 ? { externalLinks } : {}),
      });
    }

    for (const h of familyHandles) {
      const raw = this.familiesByHandle.get(h);
      if (!raw) continue;
      const pId = (ph: string) => {
        const p = this.peopleByHandle.get(ph);
        return p ? this.canonicalPersonId(p) : ph;
      };
      const events = (raw.event_ref_list ?? [])
        .map(collectEvent)
        .filter((x): x is string => Boolean(x));
      const notes = (raw.note_list ?? []).map(collectNote).filter((x): x is string => Boolean(x));
      const mediaIds = (raw.media_list ?? []).map(collectMedia);
      families.push({
        id: this.canonicalFamilyId(raw),
        ...(raw.father_handle ? { partner1Id: pId(raw.father_handle) } : {}),
        ...(raw.mother_handle ? { partner2Id: pId(raw.mother_handle) } : {}),
        childIds: (raw.child_ref_list ?? []).map((c) => pId(c.ref)),
        events,
        ...(notes.length > 0 ? { notes } : {}),
        ...(mediaIds.length > 0 ? { mediaIds } : {}),
      });
    }

    return {
      people,
      families,
      ...(usedEvents.size > 0 ? { events: [...usedEvents.values()] } : {}),
      ...(usedPlaces.size > 0 ? { places: [...usedPlaces.values()] } : {}),
      ...(usedNotes.size > 0 ? { notes: [...usedNotes.values()] } : {}),
      ...(usedMedia.size > 0 ? { media: [...usedMedia.values()] } : {}),
    };
  }

  private toSearchCandidate(p: GrampsPerson, source: 'local' | 'remote'): SearchCandidate {
    const birthYear = p.profile?.birth?.date
      ? parseGedcomDateToSimple(p.profile.birth.date)?.year
      : undefined;
    const deathYear = p.profile?.death?.date
      ? parseGedcomDateToSimple(p.profile.death.date)?.year
      : undefined;
    return {
      id: this.canonicalPersonId(p),
      name: grampsNameToHub(p.primary_name, p.profile).full,
      ...(birthYear !== undefined ? { birthYear } : {}),
      ...(deathYear !== undefined ? { deathYear } : {}),
      ...(p.profile?.birth?.place ? { birthPlace: p.profile.birth.place } : {}),
      source,
    };
  }
}

/**
 * Loads a Gramps DataSource from `baseUrl`:
 * 1. Probes `<baseUrl>/api/metadata/` (Tier 3 Gramps JSON / Gramps Web API).
 * 2. Falls back to `<baseUrl>/tree.ged` (Tier 2 GEDCOM-backed Gramps Desktop bridge),
 *    attaching `getPersonUrl(id) -> <baseUrl>/edit/<id>` for reverse editing.
 */
export async function loadGrampsDataSource(
  rawBaseUrl: string,
  options?: { rootPersonId?: string | null; fetchImpl?: typeof fetch },
): Promise<DataSource> {
  const baseUrl = normalizeGrampsBaseUrl(rawBaseUrl);
  const fetchImpl = options?.fetchImpl ?? ((...args) => fetch(...args));

  // Probe Tier 3 JSON API first
  const apiBase = /\/api$/i.test(baseUrl) ? baseUrl : `${baseUrl}/api`;
  try {
    const resp = await fetchImpl(`${apiBase}/metadata/`, {
      headers: { Accept: 'application/json' },
    });
    if (resp.ok) {
      const contentType = resp.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const meta = (await resp.json()) as GrampsMetadataResponse;
        return new GrampsApiDataSource({
          baseUrl,
          rootPersonId: options?.rootPersonId,
          fetchImpl,
          initialMetadata: meta,
        });
      }
    }
  } catch {
    // Fall through to GEDCOM bridge fallback below
  }

  // Fallback to Tier 2 GEDCOM bridge (`<baseUrl>/tree.ged`)
  const gedcomUrl = `${baseUrl}/tree.ged`;
  const loaded = await loadGedcomFromUrl({
    url: gedcomUrl,
    useCorsProxy: false,
    allowCorsProxyFallback: false,
    label: 'Gramps',
    fetchImpl,
  });

  const inner = loaded.dataSource;
  if (!isLoopbackUrl(baseUrl)) {
    return inner;
  }

  // Wrap getPersonUrl so plugins can trigger "Edit in Gramps" via Studio's windowOpener interceptor
  return {
    get id() {
      return `gramps:${baseUrl}`;
    },
    get label() {
      return inner.label;
    },
    get nativeFormat() {
      return inner.nativeFormat;
    },
    get isEager() {
      return inner.isEager;
    },
    getSourceInfo: () => ({ ...inner.getSourceInfo(), id: `gramps:${baseUrl}`, label: 'Gramps' }),
    getDefaultRootPersonId: () => inner.getDefaultRootPersonId(),
    getPeople: (p, o) => inner.getPeople(p, o),
    getAncestors: (p, o) => inner.getAncestors(p, o),
    getDescendants: (p, o) => inner.getDescendants(p, o),
    getAll: (o) => inner.getAll(o),
    getMedia: (id, o) => inner.getMedia(id, o),
    getPersonUrl: (personId) =>
      personId.trim() ? `${baseUrl}/edit/${encodeURIComponent(personId.trim())}` : null,
    getPersonWebLinks: (personId) => inner.getPersonWebLinks(personId),
    ...(inner.getSearchablePeople
      ? { getSearchablePeople: () => inner.getSearchablePeople!() }
      : {}),
    dispose: () => inner.dispose(),
  };
}
