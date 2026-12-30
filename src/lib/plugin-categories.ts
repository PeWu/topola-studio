import type { RegistryPluginEntry } from './registry.js';

export type PluginCategory = 'trees' | 'fans' | 'timelines' | 'details' | 'analysis';

export const PLUGIN_CATEGORIES: readonly PluginCategory[] = [
  'trees',
  'fans',
  'timelines',
  'details',
  'analysis',
];

export type PluginQueryHint = 'ancestors' | 'descendants' | 'fullTree';

const KNOWN_PLUGIN_CATEGORIES: Record<string, PluginCategory> = {
  'topola-oaks': 'trees',
  'donatso-family-chart-oaks': 'trees',
  'fancy-tree-oaks': 'trees',
  'contextual-family-tree-oaks': 'trees',
  'x-chromosome-tree-oaks': 'trees',
  'arbre-o-matic-oaks': 'fans',
  'webtrees-fan-chart-oaks': 'fans',
  'descendant-fan-chart-oaks': 'fans',
  'life-line-chart-oaks': 'timelines',
  'ancestor-lives-timeline-oaks': 'timelines',
  'person-info-oaks': 'details',
  'person-list-oaks': 'details',
  'surnames-list-oaks': 'details',
  'generational-stats-oaks': 'analysis',
  'lineage-matrix-oaks': 'analysis',
};

function isPluginCategory(val: unknown): val is PluginCategory {
  return typeof val === 'string' && (PLUGIN_CATEGORIES as readonly string[]).includes(val);
}

/**
 * Classifies a registry or custom plugin into a broad UX discovery category.
 * Honors an explicit manifest `category` field when present, then curated IDs, then keyword heuristics.
 */
export function getPluginCategory(entry: RegistryPluginEntry): PluginCategory {
  const explicit = (entry as { category?: unknown }).category;
  if (isPluginCategory(explicit)) return explicit;

  const known = KNOWN_PLUGIN_CATEGORIES[entry.id];
  if (known) return known;

  const haystack = `${entry.id} ${entry.title}`.toLowerCase();
  if (/\bfan\b|fanchart|fan-chart|radial|sunburst|arbre-o-matic/.test(haystack)) {
    return 'fans';
  }
  if (/timeline|life-line|lifeline|chronolog/.test(haystack)) {
    return 'timelines';
  }
  if (/\bstat|\bmatrix\b|report|analys|histogram|chart-stats/.test(haystack)) {
    return 'analysis';
  }
  if (/person-info|person-list|surnames?|directory|table|index|\blist\b/.test(haystack)) {
    return 'details';
  }
  return 'trees';
}

/**
 * Derives concise, user-facing data-direction hints from a plugin manifest's declared query capabilities.
 */
export function getPluginQueryHints(entry: RegistryPluginEntry): PluginQueryHint[] {
  const queries = entry.capabilities?.queries ?? [];
  const hints: PluginQueryHint[] = [];
  if (queries.includes('getAncestors')) hints.push('ancestors');
  if (queries.includes('getDescendants')) hints.push('descendants');
  if (queries.includes('getAll')) hints.push('fullTree');
  return hints;
}
