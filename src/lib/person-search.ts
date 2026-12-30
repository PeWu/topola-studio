import type {
  DataFormat,
  FormatPayload,
  GedcomData,
  GedcomRecord,
  SubgraphResponse,
  WikiTreeData,
  WikiTreePerson,
} from '@oaksjs/plugin/types';
import {
  foldDiacritics,
  isGedcom7,
  unescapeGedcomText,
  type DataSource,
  type HybridSearchResult,
  type SearchCandidate,
} from '@oaksjs/shell';

interface IndexedEntry {
  candidate: SearchCandidate;
  foldedName: string;
  foldedId: string;
  tokens: string[];
  years: string[];
  spouseFoldedSurnames: string[];
  spouseSurnameTokens: string[];
}

function pointerToId(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim().replace(/^@|@$/g, '').trim();
  return trimmed && trimmed !== 'VOID' ? trimmed : '';
}

function fullValue(entry: GedcomRecord | undefined, gedcom7 = false): string {
  if (!entry) return '';
  const tree = entry.tree;
  if (!tree || tree.length === 0) {
    return unescapeGedcomText(entry.data ?? '', gedcom7).trim();
  }
  let text = unescapeGedcomText(entry.data ?? '', gedcom7);
  for (const child of tree) {
    if (child.tag === 'CONC') text += unescapeGedcomText(child.data ?? '', gedcom7);
    else if (child.tag === 'CONT') text += `\n${unescapeGedcomText(child.data ?? '', gedcom7)}`;
  }
  return text.trim();
}

function extractGedcomSurnames(indi: GedcomRecord, gedcom7 = false): string[] {
  const surnames: string[] = [];
  const add = (val: string) => {
    const trimmed = val.trim();
    if (trimmed && !surnames.includes(trimmed)) {
      surnames.push(trimmed);
    }
  };
  for (const child of indi.tree ?? []) {
    if (child.tag !== 'NAME') continue;
    const raw = fullValue(child, gedcom7);
    let foundExplicit = false;

    const subTree = child.tree ?? [];
    let spfx = '';
    for (const sub of subTree) {
      if (sub.tag === 'SPFX') {
        spfx = fullValue(sub, gedcom7);
      }
    }
    for (const sub of subTree) {
      if (sub.tag === 'SURN') {
        const surn = fullValue(sub, gedcom7);
        if (surn) {
          add(surn);
          if (spfx) add(`${spfx} ${surn}`);
          foundExplicit = true;
        }
      }
    }

    const firstSlash = raw.indexOf('/');
    if (firstSlash !== -1) {
      const secondSlash = raw.indexOf('/', firstSlash + 1);
      if (secondSlash > firstSlash + 1) {
        add(raw.slice(firstSlash + 1, secondSlash));
        foundExplicit = true;
      }
    }

    if (!foundExplicit && raw) {
      const cleaned = raw.replace(/\//g, '').trim();
      const parts = cleaned.split(/\s+/).filter(Boolean);
      const lastPart = parts.length >= 2 ? parts[parts.length - 1] : undefined;
      if (lastPart) {
        add(lastPart);
      }
    }
  }
  return surnames;
}

function extractWikiTreeSurnames(person: WikiTreePerson): string[] {
  const surnames: string[] = [];
  const add = (val: string | undefined) => {
    const trimmed = val?.trim();
    if (trimmed && !surnames.includes(trimmed)) {
      surnames.push(trimmed);
    }
  };
  add(person.LastNameCurrent);
  add(person.LastNameAtBirth);
  return surnames;
}

function normalizeCollection<T>(col: Record<string, T> | T[] | undefined): T[] {
  if (!col) return [];
  return Array.isArray(col) ? col : Object.values(col);
}

const TOKEN_SPLIT_RE = /[^\p{L}\p{N}]+/u;
const NAME_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base' });

function buildSpouseFields(rawSurnames: Set<string> | undefined): {
  spouseFoldedSurnames: string[];
  spouseSurnameTokens: string[];
} {
  if (!rawSurnames || rawSurnames.size === 0) {
    return { spouseFoldedSurnames: [], spouseSurnameTokens: [] };
  }
  const foldedSet = new Set<string>();
  const tokenSet = new Set<string>();
  for (const raw of rawSurnames) {
    const folded = foldDiacritics(raw.trim());
    if (!folded) continue;
    foldedSet.add(folded);
    for (const token of folded.split(TOKEN_SPLIT_RE)) {
      if (token) tokenSet.add(token);
    }
  }
  return {
    spouseFoldedSurnames: Array.from(foldedSet),
    spouseSurnameTokens: Array.from(tokenSet),
  };
}

/**
 * Local normalized person search index with spouse-surname matching,
 * merged with optional debounced remote search (`DataSource.searchRemote`).
 *
 * Allows finding a person using `"First_name Last_name_of_spouse"` (e.g.
 * searching `"Maria Kowalski"` finds `Maria Żółć` when married to `Jan Kowalski`).
 */
export class PersonSearchEngine {
  private entries: IndexedEntry[] = [];
  private byId = new Map<string, IndexedEntry>();
  private spouseSurnamesById = new Map<string, Set<string>>();
  private adjacency = new Map<string, Set<string>>();
  private rootPersonId: string | null = null;
  private distanceById = new Map<string, number>();
  private distancesDirty = true;
  private generation = 0;
  private version = 0;
  private listeners = new Set<() => void>();

  private notifyChange(): void {
    this.version += 1;
    for (const listener of this.listeners) {
      listener();
    }
  }

  /** Subscribes to local search index updates (clear, upsert, initial dataset indexing). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Monotonic snapshot counter incremented whenever indexed entries change. */
  getVersion(): number {
    return this.version;
  }

  /** Returns the locally indexed candidate for an exact person ID, if known. */
  getPersonById(id: string | null | undefined): SearchCandidate | null {
    if (!id) return null;
    return this.byId.get(id)?.candidate ?? null;
  }

  clear(): void {
    this.generation += 1;
    this.entries = [];
    this.byId.clear();
    this.spouseSurnamesById.clear();
    this.adjacency.clear();
    this.distanceById.clear();
    this.distancesDirty = true;
    this.notifyChange();
  }

  /** Sets the active root person used to prioritize closer relatives in search results. */
  setRootPersonId(rootPersonId: string | null): void {
    if (this.rootPersonId !== rootPersonId) {
      this.rootPersonId = rootPersonId;
      this.distancesDirty = true;
    }
  }

  private addEdge(a: string, b: string): void {
    if (!a || !b || a === b) return;
    let setA = this.adjacency.get(a);
    if (!setA) {
      setA = new Set<string>();
      this.adjacency.set(a, setA);
    }
    let setB = this.adjacency.get(b);
    if (!setB) {
      setB = new Set<string>();
      this.adjacency.set(b, setB);
    }
    if (!setA.has(b)) {
      setA.add(b);
      setB.add(a);
      this.distancesDirty = true;
    }
  }

  private getDistances(): Map<string, number> {
    if (!this.distancesDirty) return this.distanceById;
    this.distancesDirty = false;
    const dist = new Map<string, number>();
    this.distanceById = dist;
    if (!this.rootPersonId) return dist;

    dist.set(this.rootPersonId, 0);
    if (!this.adjacency.has(this.rootPersonId)) return dist;

    const queue: string[] = [this.rootPersonId];
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      if (curr === undefined) break;
      const d = dist.get(curr) ?? 0;
      const neighbors = this.adjacency.get(curr);
      if (!neighbors) continue;
      for (const next of neighbors) {
        if (!dist.has(next)) {
          dist.set(next, d + 1);
          queue.push(next);
        }
      }
    }
    return dist;
  }

  /** Replaces or merges searchable individuals into the local index, preserving spouse surnames. */
  upsert(candidates: readonly SearchCandidate[]): void {
    if (candidates.length === 0) return;
    this.addCandidates(candidates);
    this.entries = Array.from(this.byId.values());
    this.notifyChange();
  }

  private addCandidates(candidates: readonly SearchCandidate[]): void {
    for (const candidate of candidates) {
      const foldedName = foldDiacritics(candidate.name);
      const foldedId = foldDiacritics(candidate.id);
      const tokens = foldedName.split(TOKEN_SPLIT_RE).filter(Boolean);
      const years: string[] = [];
      if (candidate.birthYear !== undefined) years.push(String(candidate.birthYear));
      if (candidate.deathYear !== undefined) years.push(String(candidate.deathYear));
      const { spouseFoldedSurnames, spouseSurnameTokens } = buildSpouseFields(
        this.spouseSurnamesById.get(candidate.id),
      );
      const entry: IndexedEntry = {
        candidate: { ...candidate, source: 'local' },
        foldedName,
        foldedId,
        tokens,
        years,
        spouseFoldedSurnames,
        spouseSurnameTokens,
      };
      this.byId.set(candidate.id, entry);
    }
  }

  private addSpouseSurnames(personId: string, surnames: readonly string[]): void {
    if (!personId || surnames.length === 0) return;
    let set = this.spouseSurnamesById.get(personId);
    if (!set) {
      set = new Set<string>();
      this.spouseSurnamesById.set(personId, set);
    }
    let changed = false;
    for (const s of surnames) {
      const trimmed = s.trim();
      if (trimmed && !set.has(trimmed)) {
        set.add(trimmed);
        changed = true;
      }
    }
    if (changed) {
      const entry = this.byId.get(personId);
      if (entry) {
        const { spouseFoldedSurnames, spouseSurnameTokens } = buildSpouseFields(set);
        entry.spouseFoldedSurnames = spouseFoldedSurnames;
        entry.spouseSurnameTokens = spouseSurnameTokens;
      }
    }
  }

  /** Indexes spouse surname relationships and family graph edges from parsed GEDCOM records. */
  indexGedcomRecords(records: readonly GedcomRecord[], gedcomVersion?: string): void {
    for (const _ of this.indexFamilies(records, gedcomVersion)) {
      // Small scoped updates are synchronous. Initial indexing yields between batches.
    }
  }

  private *indexFamilies(
    records: readonly GedcomRecord[],
    gedcomVersion?: string,
  ): Generator<void> {
    let processed = 0;
    const gedcom7 = isGedcom7({ records: [...records], gedcomVersion });
    const surnamesById = new Map<string, string[]>();
    const families: Array<{ partners: string[]; children: string[] }> = [];

    for (const rec of records) {
      if (++processed % 1024 === 0) yield;
      if (rec.tag === 'INDI') {
        const id = pointerToId(rec.pointer);
        if (id) {
          const surnames = extractGedcomSurnames(rec, gedcom7);
          if (surnames.length > 0) {
            surnamesById.set(id, surnames);
          }
        }
      } else if (rec.tag === 'FAM') {
        const partners: string[] = [];
        const children: string[] = [];
        for (const child of rec.tree ?? []) {
          if (child.tag === 'HUSB' || child.tag === 'WIFE') {
            const pid = pointerToId(child.data);
            if (pid && !partners.includes(pid)) {
              partners.push(pid);
            }
          } else if (child.tag === 'CHIL') {
            const cid = pointerToId(child.data);
            if (cid && !children.includes(cid)) {
              children.push(cid);
            }
          }
        }
        if (partners.length > 0 || children.length >= 2) {
          families.push({ partners, children });
        }
      }
    }

    for (const { partners, children } of families) {
      if (++processed % 1024 === 0) yield;
      for (let a = 0; a < partners.length; a++) {
        const personId = partners[a]!;
        for (let b = 0; b < partners.length; b++) {
          if (a === b) continue;
          const otherId = partners[b]!;
          this.addEdge(personId, otherId);
          const spouseSurnames = surnamesById.get(otherId);
          if (spouseSurnames && spouseSurnames.length > 0) {
            this.addSpouseSurnames(personId, spouseSurnames);
          }
        }
        for (const childId of children) {
          this.addEdge(personId, childId);
        }
      }
      // If a family has children but no listed parents, connect siblings directly
      if (partners.length === 0 && children.length >= 2) {
        const firstChild = children[0]!;
        for (let c = 1; c < children.length; c++) {
          this.addEdge(firstChild, children[c]!);
        }
      }
    }
  }

  /** Indexes spouse surname relationships and family graph edges from WikiTree profile objects. */
  indexWikiTreePeople(people: readonly WikiTreePerson[]): void {
    for (const person of people) {
      if (!person?.Name) continue;
      const ownSurnames = extractWikiTreeSurnames(person);
      const spouses = normalizeCollection(person.Spouses);
      for (const sp of spouses) {
        if (!sp) continue;
        const spouseSurnames = extractWikiTreeSurnames(sp);
        if (spouseSurnames.length > 0) {
          this.addSpouseSurnames(person.Name, spouseSurnames);
        }
        if (sp.Name) {
          this.addEdge(person.Name, sp.Name);
          if (ownSurnames.length > 0) {
            this.addSpouseSurnames(sp.Name, ownSurnames);
          }
        }
      }
      for (const rel of [
        ...normalizeCollection(person.Parents),
        ...normalizeCollection(person.Children),
        ...normalizeCollection(person.Siblings),
      ]) {
        if (rel?.Name) {
          this.addEdge(person.Name, rel.Name);
        }
      }
    }
  }

  private indexSubgraph<F extends DataFormat>(res: SubgraphResponse<FormatPayload<F>>): void {
    if (res.format === 'gedcom') {
      const data = res.data as GedcomData;
      if (Array.isArray(data?.records)) {
        this.indexGedcomRecords(data.records, data.gedcomVersion);
      }
    } else if (res.format === 'wikitree') {
      const data = res.data as WikiTreeData;
      if (Array.isArray(data?.people)) {
        this.indexWikiTreePeople(data.people);
      }
    }
  }

  async indexFromDataSource(
    dataSource: DataSource,
    preloadedPeople?: readonly SearchCandidate[],
    isCurrent: () => boolean = () => true,
  ): Promise<void> {
    this.clear();
    const gen = this.generation;
    const stale = () => gen !== this.generation || !isCurrent();
    // Keep the main thread responsive while constructing a private candidate index.
    // Yield by time rather than a delay per record; materialize entries only once.
    let deadline = performance.now() + 12;
    const yieldToHost = async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      deadline = performance.now() + 12;
    };
    const people = preloadedPeople ?? (await dataSource.getSearchablePeople?.()) ?? [];
    if (stale()) return;
    for (let i = 0; i < people.length; i += 512) {
      this.addCandidates(people.slice(i, i + 512));
      if (performance.now() >= deadline) await yieldToHost();
      if (stale()) return;
    }
    this.entries = Array.from(this.byId.values());
    this.notifyChange();
    if (dataSource.isEager && dataSource.nativeFormat === 'gedcom') {
      const all = await dataSource.getAll();
      if (stale()) return;
      const data = all.data as GedcomData;
      for (const _ of this.indexFamilies(data.records, data.gedcomVersion)) {
        if (performance.now() >= deadline) await yieldToHost();
        if (stale()) return;
      }
    }
  }

  /**
   * Wraps a lazy DataSource so loaded subgraphs automatically enrich the local
   * search index with spouse surnames. Eager sources are returned unchanged.
   */
  observeDataSource<F extends DataFormat>(dataSource: DataSource<F>): DataSource<F> {
    if (dataSource.isEager) return dataSource;
    const expectedGen = this.generation;
    const capture = (res: SubgraphResponse<FormatPayload<F>>) => {
      if (expectedGen === this.generation) {
        this.indexSubgraph(res);
      }
      return res;
    };
    return new Proxy(dataSource, {
      get: (target, prop) => {
        if (
          prop === 'getPeople' ||
          prop === 'getAncestors' ||
          prop === 'getDescendants' ||
          prop === 'getAll'
        ) {
          const fn = Reflect.get(target, prop, target);
          if (typeof fn === 'function') {
            return (...args: unknown[]) =>
              (Reflect.apply(fn, target, args) as Promise<SubgraphResponse<FormatPayload<F>>>).then(
                capture,
              );
          }
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }

  /** Synchronous instant local search (< 50 ms even for 50k individuals). */
  searchLocal(rawQuery: string, limit = 25): SearchCandidate[] {
    if (limit <= 0) return [];
    const distances = this.getDistances();
    const q = foldDiacritics(rawQuery.trim());
    if (!q) {
      if (distances.size === 0) {
        return this.entries.slice(0, limit).map((e) => e.candidate);
      }
      // `distances` is populated in BFS order (non-decreasing distance from root).
      const results: SearchCandidate[] = [];
      const seen = new Set<string>();
      for (const id of distances.keys()) {
        const entry = this.byId.get(id);
        if (entry) {
          results.push(entry.candidate);
          seen.add(id);
          if (results.length >= limit) return results;
        }
      }
      for (const entry of this.entries) {
        if (!seen.has(entry.candidate.id)) {
          results.push(entry.candidate);
          if (results.length >= limit) break;
        }
      }
      return results;
    }
    const queryTokens = q.split(/\s+/).filter(Boolean);
    const scored: Array<{ score: number; distance: number; candidate: SearchCandidate }> = [];

    for (const entry of this.entries) {
      let score = 0;

      if (entry.foldedId === q) {
        score = 1000;
      } else if (entry.foldedId.startsWith(q)) {
        score = 800;
      } else {
        let allMatched = true;
        let tokenScore = 0;
        for (const qt of queryTokens) {
          if (/^\d{4}$/.test(qt)) {
            if (entry.years.includes(qt)) {
              tokenScore += 200;
              continue;
            }
          }
          if (entry.foldedId === qt) {
            tokenScore += 300;
            continue;
          }
          const prefixIdx = entry.tokens.findIndex((t) => t.startsWith(qt));
          if (prefixIdx !== -1) {
            tokenScore += prefixIdx === 0 ? 150 : 120;
          } else if (entry.foldedName.includes(qt)) {
            tokenScore += 60;
          } else if (
            entry.spouseSurnameTokens.length > 0 &&
            (entry.spouseSurnameTokens.some((t) => t.startsWith(qt)) ||
              entry.spouseFoldedSurnames.some((s) => s.startsWith(qt)))
          ) {
            tokenScore += 90;
          } else if (
            entry.spouseFoldedSurnames.length > 0 &&
            entry.spouseFoldedSurnames.some((s) => s.includes(qt))
          ) {
            tokenScore += 40;
          } else {
            allMatched = false;
            break;
          }
        }
        if (allMatched && tokenScore > 0) {
          score = tokenScore;
        }
      }

      if (score > 0) {
        const distance = distances.get(entry.candidate.id) ?? Infinity;
        const proximityBonus = Number.isFinite(distance) ? Math.max(0, 20 - distance * 2) : 0;
        scored.push({
          score: score + proximityBonus,
          distance,
          candidate: entry.candidate,
        });
      }
    }

    const compareScored = (
      a: { score: number; distance: number; candidate: SearchCandidate },
      b: { score: number; distance: number; candidate: SearchCandidate },
    ) =>
      b.score - a.score ||
      a.distance - b.distance ||
      NAME_COLLATOR.compare(a.candidate.name, b.candidate.name);

    if (scored.length <= limit) {
      scored.sort(compareScored);
      return scored.map((s) => s.candidate);
    }

    // Bounded top-K selection avoids O(N log N) full sort on short queries over 50k+ trees
    const topK: Array<{ score: number; distance: number; candidate: SearchCandidate }> = [];
    for (const item of scored) {
      if (topK.length < limit) {
        topK.push(item);
        if (topK.length === limit) {
          topK.sort(compareScored);
        }
      } else if (compareScored(item, topK[limit - 1]!) < 0) {
        let pos = limit - 1;
        while (pos > 0 && compareScored(item, topK[pos - 1]!) < 0) {
          topK[pos] = topK[pos - 1]!;
          pos--;
        }
        topK[pos] = item;
      }
    }
    return topK.map((s) => s.candidate);
  }

  /**
   * Executes instant local search plus optional remote search, merging and
   * deduplicating by person ID (local matches take precedence for ordering).
   */
  searchHybrid(
    rawQuery: string,
    dataSource: DataSource,
    options?: { limit?: number; signal?: AbortSignal; localResults?: SearchCandidate[] },
  ): HybridSearchResult {
    const limit = Math.max(0, Math.floor(options?.limit ?? 25));
    const supplied = options?.localResults;
    const local = supplied
      ? supplied.length > limit
        ? supplied.slice(0, limit)
        : supplied
      : this.searchLocal(rawQuery, limit);
    if (!dataSource.searchRemote || rawQuery.trim().length < 2) {
      return { local };
    }
    const remotePromise = dataSource
      .searchRemote(rawQuery.trim(), { signal: options?.signal })
      .then((remoteHits) => {
        const seen = new Set(local.map((c) => c.id));
        const merged = [...local];
        for (const hit of remoteHits) {
          if (merged.length >= limit) break;
          if (!seen.has(hit.id)) {
            seen.add(hit.id);
            merged.push({ ...hit, source: 'remote' });
          }
        }
        return merged;
      });
    return { local, remotePromise };
  }

  get size(): number {
    return this.entries.length;
  }
}
