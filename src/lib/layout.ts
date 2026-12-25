import type { RegistryPluginEntry } from './registry.js';

/** Unique identifier for a pane slot within a workspace layout tree. */
export type PaneId = string;

/** Supported preset workspace layouts. */
export type PresetLayoutId = 'single' | 'main-side' | 'main-two-right';

/** Recursive binary split-tree node (also serves as the foundation for arbitrary drag-to-dock layouts). */
export type LayoutNode =
  | { type: 'leaf'; paneId: PaneId }
  | {
      type: 'split';
      /** Stable split identifier used when updating or resetting a divider ratio. */
      id: string;
      direction: 'horizontal' | 'vertical';
      /** Fraction (0..1) allocated to branch `a`. */
      ratio: number;
      a: LayoutNode;
      b: LayoutNode;
    };

/** Complete layout state for the Topola Studio workspace. */
export interface WorkspaceLayout {
  preset: PresetLayoutId;
  root: LayoutNode;
  focusedPaneId: PaneId;
  maximizedPaneId: PaneId | null;
}

/** Viewport width (px) below which Topola Studio uses the mobile layout and defaults to a single pane. */
export const MOBILE_VIEWPORT_BREAKPOINT_PX = 768;

export const DEFAULT_WORKSPACE_PRESET: PresetLayoutId = 'main-side';

/** Returns `true` when running in a browser viewport narrower than the mobile breakpoint (`< 768px`). */
export function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(`(max-width: ${MOBILE_VIEWPORT_BREAKPOINT_PX - 1}px)`).matches;
  }
  return typeof window.innerWidth === 'number' && window.innerWidth > 0
    ? window.innerWidth < MOBILE_VIEWPORT_BREAKPOINT_PX
    : false;
}

/** Returns the default workspace preset for the current viewport (`single` on mobile, `main-side` on desktop). */
export function getDefaultWorkspacePreset(mobile = isMobileViewport()): PresetLayoutId {
  return mobile ? 'single' : DEFAULT_WORKSPACE_PRESET;
}

export const PRESET_PANE_IDS: Record<PresetLayoutId, readonly PaneId[]> = {
  single: ['pane-1'],
  'main-side': ['pane-1', 'pane-2'],
  'main-two-right': ['pane-1', 'pane-2', 'pane-3'],
};

const PRESET_DEFAULT_RATIOS: Record<PresetLayoutId, readonly number[]> = {
  single: [],
  'main-side': [0.7],
  'main-two-right': [0.65, 0.5],
};

export const DEFAULT_SLOT_PLUGINS: readonly string[] = [
  'topola-oaks',
  'person-info-oaks',
  'person-list-oaks',
];

interface PaneBadgeStyle {
  badgeBg: string;
  badgeText: string;
  dotBg: string;
  ringColor: string;
  focusBorderTop: string;
  focusHeaderBg: string;
  focusHeaderBorder: string;
  focusCardBorder: string;
  focusCardBg: string;
  focusTabBorder: string;
  focusTabText: string;
}

const BADGE_PALETTE: readonly PaneBadgeStyle[] = [
  {
    badgeBg: 'bg-blue-600',
    badgeText: 'text-white',
    dotBg: 'bg-blue-600',
    ringColor: 'ring-blue-500/20',
    focusBorderTop: 'border-t-blue-600',
    focusHeaderBg: 'bg-blue-50/85 dark:bg-blue-950/50',
    focusHeaderBorder: 'border-blue-200/90 dark:border-blue-800/80',
    focusCardBorder: 'border-blue-500',
    focusCardBg: 'bg-blue-50/70 dark:bg-blue-950/40',
    focusTabBorder: 'border-blue-400 dark:border-blue-600',
    focusTabText: 'text-blue-800 dark:text-blue-300',
  },
  {
    badgeBg: 'bg-teal-700',
    badgeText: 'text-white',
    dotBg: 'bg-teal-700',
    ringColor: 'ring-teal-500/20',
    focusBorderTop: 'border-t-teal-600',
    focusHeaderBg: 'bg-teal-50/85 dark:bg-teal-950/50',
    focusHeaderBorder: 'border-teal-200/90 dark:border-teal-800/80',
    focusCardBorder: 'border-teal-500',
    focusCardBg: 'bg-teal-50/70 dark:bg-teal-950/40',
    focusTabBorder: 'border-teal-400 dark:border-teal-600',
    focusTabText: 'text-teal-800 dark:text-teal-300',
  },
  {
    badgeBg: 'bg-violet-600',
    badgeText: 'text-white',
    dotBg: 'bg-violet-600',
    ringColor: 'ring-violet-500/20',
    focusBorderTop: 'border-t-violet-600',
    focusHeaderBg: 'bg-violet-50/85 dark:bg-violet-950/50',
    focusHeaderBorder: 'border-violet-200/90 dark:border-violet-800/80',
    focusCardBorder: 'border-violet-500',
    focusCardBg: 'bg-violet-50/70 dark:bg-violet-950/40',
    focusTabBorder: 'border-violet-400 dark:border-violet-600',
    focusTabText: 'text-violet-800 dark:text-violet-300',
  },
  {
    badgeBg: 'bg-amber-600',
    badgeText: 'text-white',
    dotBg: 'bg-amber-600',
    ringColor: 'ring-amber-500/20',
    focusBorderTop: 'border-t-amber-600',
    focusHeaderBg: 'bg-amber-50/85 dark:bg-amber-950/50',
    focusHeaderBorder: 'border-amber-200/90 dark:border-amber-800/80',
    focusCardBorder: 'border-amber-500',
    focusCardBg: 'bg-amber-50/70 dark:bg-amber-950/40',
    focusTabBorder: 'border-amber-400 dark:border-amber-600',
    focusTabText: 'text-amber-800 dark:text-amber-300',
  },
];

export function getPaneBadgeStyle(slotNumber: number): PaneBadgeStyle {
  const safeSlot = Number.isFinite(slotNumber) ? Math.max(1, Math.floor(slotNumber)) : 1;
  return BADGE_PALETTE[(safeSlot - 1) % BADGE_PALETTE.length]!;
}

export function presetForPaneCount(count: number): PresetLayoutId {
  if (count <= 1) return 'single';
  if (count === 2) return 'main-side';
  return 'main-two-right';
}

const RATIOS_STORAGE_KEY = 'topola-studio:layout-ratios:v1';

export function isPresetLayoutId(value: string | null | undefined): value is PresetLayoutId {
  return value === 'single' || value === 'main-side' || value === 'main-two-right';
}

export function clampRatio(ratio: number, min = 0.18, max = 0.82): number {
  if (!Number.isFinite(ratio)) return 0.5;
  return Math.round(Math.min(max, Math.max(min, ratio)) * 1000) / 1000;
}

/** Builds a `LayoutNode` split tree for the given preset, applying optional custom split ratios. */
function buildPresetTree(preset: PresetLayoutId, customRatios?: readonly number[]): LayoutNode {
  const defaults = PRESET_DEFAULT_RATIOS[preset];
  const r0 = clampRatio(customRatios?.[0] ?? defaults[0] ?? 0.5);
  const r1 = clampRatio(customRatios?.[1] ?? defaults[1] ?? 0.5);

  if (preset === 'single') {
    return { type: 'leaf', paneId: 'pane-1' };
  }
  if (preset === 'main-side') {
    return {
      type: 'split',
      id: 'split-root',
      direction: 'horizontal',
      ratio: r0,
      a: { type: 'leaf', paneId: 'pane-1' },
      b: { type: 'leaf', paneId: 'pane-2' },
    };
  }
  return {
    type: 'split',
    id: 'split-root',
    direction: 'horizontal',
    ratio: r0,
    a: { type: 'leaf', paneId: 'pane-1' },
    b: {
      type: 'split',
      id: 'split-right',
      direction: 'vertical',
      ratio: r1,
      a: { type: 'leaf', paneId: 'pane-2' },
      b: { type: 'leaf', paneId: 'pane-3' },
    },
  };
}

/** Returns all leaf `PaneId`s in left-to-right, top-to-bottom depth-first order. */
export function getLeafPaneIds(node: LayoutNode): PaneId[] {
  if (node.type === 'leaf') return [node.paneId];
  return [...getLeafPaneIds(node.a), ...getLeafPaneIds(node.b)];
}

/** Returns all split ratios in depth-first pre-order matching `PRESET_DEFAULT_RATIOS`. */
export function getSplitRatios(node: LayoutNode): number[] {
  if (node.type === 'leaf') return [];
  return [node.ratio, ...getSplitRatios(node.a), ...getSplitRatios(node.b)];
}

/** Returns a new tree with the specified split's ratio updated and clamped. */
export function updateSplitRatio(node: LayoutNode, splitId: string, ratio: number): LayoutNode {
  if (node.type === 'leaf') return node;
  if (node.id === splitId) {
    return { ...node, ratio: clampRatio(ratio) };
  }
  const nextA = updateSplitRatio(node.a, splitId, ratio);
  const nextB = updateSplitRatio(node.b, splitId, ratio);
  if (nextA === node.a && nextB === node.b) return node;
  return { ...node, a: nextA, b: nextB };
}

/** Resets a single split divider back to its preset default ratio. */
export function resetSplitRatio(
  node: LayoutNode,
  preset: PresetLayoutId,
  splitId: string,
): LayoutNode {
  const defaults = PRESET_DEFAULT_RATIOS[preset];
  const defaultRatio = splitId === 'split-right' ? (defaults[1] ?? 0.5) : (defaults[0] ?? 0.7);
  return updateSplitRatio(node, splitId, defaultRatio);
}

/** Returns `true` when the tree's split ratios differ meaningfully from the preset defaults. */
export function hasCustomRatios(preset: PresetLayoutId, ratios: readonly number[]): boolean {
  const defaults = PRESET_DEFAULT_RATIOS[preset];
  if (ratios.length !== defaults.length) return false;
  return defaults.some((def, i) => Math.abs((ratios[i] ?? def) - def) > 0.005);
}

function parseSavedRatiosMap(raw: string | null): Record<string, number[]> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, number[]>;
  } catch {
    return {};
  }
}

function loadSavedPresetRatios(preset: PresetLayoutId): number[] | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const parsed = parseSavedRatiosMap(window.localStorage.getItem(RATIOS_STORAGE_KEY));
    const arr = parsed[preset];
    if (!Array.isArray(arr)) return undefined;
    const nums = arr.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return nums.length > 0 ? nums.map((n) => clampRatio(n)) : undefined;
  } catch {
    return undefined;
  }
}

export function savePresetRatios(preset: PresetLayoutId, ratios: readonly number[]): void {
  if (typeof window === 'undefined') return;
  try {
    const parsed = parseSavedRatiosMap(window.localStorage.getItem(RATIOS_STORAGE_KEY));
    parsed[preset] = ratios.map((r) => clampRatio(r));
    window.localStorage.setItem(RATIOS_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // ignore storage quota / privacy errors
  }
}

/** Creates an initial `WorkspaceLayout` for a preset. */
export function createWorkspaceLayout(
  preset: PresetLayoutId,
  options?: { ratios?: readonly number[]; focusedPaneId?: PaneId },
): WorkspaceLayout {
  const effectiveRatios = options?.ratios ?? loadSavedPresetRatios(preset);
  const root = buildPresetTree(preset, effectiveRatios);
  const leafIds = getLeafPaneIds(root);
  const focusedPaneId =
    options?.focusedPaneId && leafIds.includes(options.focusedPaneId)
      ? options.focusedPaneId
      : leafIds[0]!;
  return {
    preset,
    root,
    focusedPaneId,
    maximizedPaneId: null,
  };
}

/** Switches an existing workspace to a different preset while preserving focus when possible. */
export function switchWorkspacePreset(
  current: WorkspaceLayout,
  nextPreset: PresetLayoutId,
  customRatios?: readonly number[],
): WorkspaceLayout {
  const ratios = customRatios ?? loadSavedPresetRatios(nextPreset);
  const root = buildPresetTree(nextPreset, ratios);
  const leafIds = getLeafPaneIds(root);
  const focusedPaneId = leafIds.includes(current.focusedPaneId)
    ? current.focusedPaneId
    : leafIds[0]!;
  return {
    preset: nextPreset,
    root,
    focusedPaneId,
    maximizedPaneId: null,
  };
}

/** Picks the best default plugin id for a given 0-based pane slot index. */
export function pickDefaultPluginForSlot(
  slotIndex: number,
  plugins: readonly RegistryPluginEntry[],
  alreadyUsed: readonly string[] = [],
): string {
  const preferred = DEFAULT_SLOT_PLUGINS[slotIndex];
  if (preferred) {
    const match = plugins.find((p) => p.id === preferred);
    if (match && !alreadyUsed.includes(match.id)) return match.id;
  }
  const unused = plugins.find((p) => !alreadyUsed.includes(p.customManifestUrl ?? p.id));
  if (unused) return unused.customManifestUrl ?? unused.id;
  if (preferred) return preferred;
  const first = plugins[0];
  return first ? (first.customManifestUrl ?? first.id) : 'topola-oaks';
}
