# Multi-Pane Workspace Design (Option 2: Preset Layouts on a Split-Tree Foundation)

> **Status:** Implemented. This document is kept as an architectural reference reflecting the shipped implementation.

## 1. Goals & Scope

Topola Studio supports a **multi-pane workspace** so users can view multiple synchronized OAKS visualization plugins simultaneously — starting with a `topola-viewer`-style default (large chart on the left, person details on the right).

### Key Requirements

- **Preset layouts:**
  1. **Single** (`single`) — 1 full-canvas pane
  2. **70/30 Main + Side** (`main-side`) — large left pane (70%) + right inspector pane (30%)
  3. **1 + 2 Stacked Right** (`main-two-right`) — large left pane (65%) + two vertically stacked right panes (50%/50%)
- **Default layout:** Opening a dataset defaults to **`70/30 Main + Side`** with **Topola Chart (`topola-oaks`)** in Pane 1 and **Person Info (`person-info-oaks`)** in Pane 2.
- **Future-proof for Option 3 (Drag-to-Dock / Arbitrary Splits):** Internally model all layouts as a recursive binary split tree and key all runtime state by `paneId` (not `pluginId`), so adding arbitrary drag-to-dock splits later is purely additive.
- **Backwards compatibility:** Existing single-plugin permalinks (`?source=...&plugin=...`) and `?embed=1` URLs continue to work unchanged.

---

## 2. Architecture & Data Model

### 2.1 Recursive Split-Tree Layout (`src/lib/layout.ts`)

Even though the UI initially exposes three fixed presets, the layout state is stored as a recursive binary tree:

```ts
export type PaneId = string; // e.g. 'pane-1', 'pane-2', 'pane-3'

export type PresetLayoutId = 'single' | 'main-side' | 'main-two-right';

export type LayoutNode =
  | { type: 'leaf'; paneId: PaneId }
  | {
      type: 'split';
      id: string; // stable split identifier for ratio updates
      direction: 'horizontal' | 'vertical';
      /** Fraction (0..1) allocated to branch `a`. */
      ratio: number;
      a: LayoutNode;
      b: LayoutNode;
    };

export interface WorkspaceLayout {
  preset: PresetLayoutId;
  root: LayoutNode;
  focusedPaneId: PaneId;
  /** Optional temporarily maximized pane (null when normal). */
  maximizedPaneId: PaneId | null;
}
```

#### Preset Tree Builders

- **`single`**:
  `leaf('pane-1')`
- **`main-side`**:
  `split('split-root', 'horizontal', 0.70, leaf('pane-1'), leaf('pane-2'))`
- **`main-two-right`**:
  `split('split-root', 'horizontal', 0.65, leaf('pane-1'), split('split-right', 'vertical', 0.50, leaf('pane-2'), leaf('pane-3')))`

#### Default Plugin Assignment per Slot

When a slot needs a default plugin (on first load or when expanding a layout for the first time):

1. `pane-1`: `topola-oaks` (fallback: 1st plugin in registry)
2. `pane-2`: `person-info-oaks` (fallback: 2nd distinct plugin in registry)
3. `pane-3`: `arbre-o-matic-oaks` (fallback: first registry plugin not yet open in `pane-1`/`pane-2`, else 1st plugin)

#### Switching Between Presets

- **Expanding (`1 → 2`, `1 → 3`, `2 → 3`):**
  Existing panes keep their assigned plugins, settings, and live `PaneSession`s without reloading. Newly revealed slots restore their last-used plugin from the current session (if previously opened) or fall back to the slot default above.
- **Shrinking (`3 → 2`, `2 → 1`):**
  Visible slots are reduced to `pane-1..N`. Hidden panes' live sessions are evicted so expanding back boots cleanly while their `PaneRecord` (plugin assignment and settings) is remembered in state. If `focusedPaneId` was hidden, focus moves to `pane-1`.
- **Ratio persistence:**
  User-dragged split ratios are persisted in `localStorage` per preset (`topola-studio:layout-ratios:v1`). Double-clicking a splitter resets that split to its preset default ratio.

### 2.2 Per-Pane Runtime State (`PaneRecord`)

Instead of single top-level state variables (`activePluginParam`, `settings`, `settingsSchema`, `supportedExports`, `paneState`, `paneError`), each pane owns an independent record keyed by `paneId`:

```ts
export interface PaneRecord {
  paneId: PaneId;
  pluginParam: string; // registry plugin id or custom manifest URL
  manifest: PluginManifest | null;
  manifestBaseUrl: string;
  devModeUrl: string | null;
  paneState: PaneSessionState;
  paneError: string | null;
  settings: SettingsValues;
  pluginState: PluginState;
  settingsSchema: SettingsSchema | null;
  supportedExports: ExportFormat[];
}
```

Because records are keyed by `paneId` rather than `pluginId`, two panes can safely display the same plugin with independent settings (e.g., `topola-oaks` in Hourglass mode in Pane 1 and Ancestors mode in Pane 2).

---

## 3. UI & Interaction Design

### 3.1 Top Navigation Bar (`header`)

- Add a compact 3-button segmented **Layout Picker** (`<LayoutPicker />`) next to the Export button (visible whenever a dataset is loaded and `!embed`, hidden on `< md` mobile viewports):
  - Icon 1: Single pane
  - Icon 2: 70/30 Main + Side
  - Icon 3: 1 + 2 Stacked Right
- **Export button:** Exports the **focused pane** when it declares export formats. When focusing a non-exportable pane in multi-pane mode, stays sticky on the most recently focused (or first visible) exportable pane so the button stays actionable. When >1 pane is open, the button badge and dropdown header indicate which pane is being exported (e.g. `Pane 1 · Topola Chart`). Each pane header also provides a direct export action when the plugin declares exports.

### 3.2 Left Visualization Rail (`VisualizationRail.tsx`)

- **1-click behavior:**
  - When a dataset is loaded, clicking a plugin in the rail loads it into `focusedPaneId` (no-op if `focusedPaneId` already runs that plugin). Because `PaneRecord`s are keyed by `paneId`, users can open the same visualization in multiple panes with independent settings.
  - Before a dataset is loaded, clicking a plugin already assigned to another visible slot swaps it with `focusedPaneId` so initial slots stay distinct.
  - Hovering an inactive card also exposes an **Open in split pane** (`+ Split`) button when fewer than 3 panes are open.
- **Active slot badges:** Instead of a single blue dot, each active card shows compact numbered badges for every visible pane currently running that plugin:
  - `1` (blue) for `pane-1`
  - `2` (teal/emerald) for `pane-2`
  - `3` (violet) for `pane-3`
  - The card matching `focusedPaneId` gets the active blue border/ring highlight.
- **Collapsed rail (`w-14`):** Shows a small corner badge (`1`/`2`/`3`) on active plugin icons.
- **Pre-dataset launcher (`DataLoaderPanel`):** Clicking a rail card before a dataset is loaded sets `pane-1`'s plugin; once a dataset is selected, the workspace opens in the active preset (default `main-side`: chosen plugin in Pane 1 + `person-info-oaks` in Pane 2, or if the user picked `person-info-oaks` for Pane 1, `topola-oaks` in Pane 2).

### 3.3 Pane Chrome (`<VisualizationPane />`)

- **Single-pane mode (`preset === 'single'`):** No extra pane header bar is rendered — the canvas looks identical to today's single-view studio.
- **Multi-pane mode (`> 1` visible pane):** Each pane renders a slim `32px` (`h-8`) header bar:
  - **Left:** Colored slot badge (`1` / `2` / `3`) + clickable **plugin switcher dropdown** (allows changing that pane's visualization directly without moving focus first).
  - **Right:** Export icon (if `supportedExports.length > 0`), Maximize/Restore toggle (`⛶`), Close button (`×`), and Reload icon (when in error state).
  - **Focus styling:** `focusedPaneId` gets a `2px` top accent border (`border-t-blue-600`) and subtle `bg-blue-50/70` header tint.
- **Focus detection:**
  - Clicking a pane's header or wrapper sets `focusedPaneId`.
  - Because clicks inside a sandboxed `<iframe>` don't bubble to the parent document, focus also updates when:
    1. A pane fires a user-initiated OAKS selection/root callback (`onSelectPerson`, `onRequestRootPerson`), or
    2. `window` receives `blur` or the visibility-paused `200ms` `document.activeElement` fallback detects that focus moved into another pane's `<iframe>` (including direct iframe-to-iframe clicks).

### 3.4 Contextual Quick Settings & Settings Drawer

- **`QuickSettingsBar`:** Remains a single shared bar above the split workspace, bound to `focusedPaneId` — or, when focusing an info-only pane with no configurable settings (like `person-info-oaks`), stays sticky on `lastConfigurablePaneId` so the workspace avoids vertical layout jumps.
  - In multi-pane mode, prefixes the bar with the target pane's badge and title (e.g. `[1] Topola Chart`) so it is always unambiguous which pane's options are being edited.
- **`SettingsDrawer`:** Opens for the same target pane and displays its plugin title in the drawer header. Switching focus to a different configurable pane updates the drawer smoothly (or closes it if no visible pane has configurable settings).

### 3.5 Resizable Splitters (`<SplitLayout />`)

- Flat absolutely-positioned layout computed from `LayoutNode` geometry so every pane keeps a stable React parent (preventing iframe reloads across preset/maximize transitions), with `6px` interactive separator bars rendered inline between `a` and `b`.
- **Iframe-safe dragging:** On `pointerdown` on a handle, immediately mount a transparent full-screen overlay (`fixed inset-0 z-50` with `cursor-col-resize` / `cursor-row-resize`) until `pointerup`/`pointercancel`, updating visual ratios via `requestAnimationFrame` and committing URL/storage persistence on drag end.
- **Constraints:** Clamp ratios so no pane shrinks below a usable minimum (`minWidth: 200px`, `minHeight: 160px`). Double-clicking a handle resets its ratio to the preset default.

### 3.6 Responsive / Mobile Behavior (`< 768px` or canvas `< 560px`)

- Multi-pane splits are impractical in tight viewports: initial layout defaults to `single` on mobile (`< 768px`) and `main-side` on desktop. Whenever multiple panes are open and viewport width is `< 768px` or the split canvas width is `< 560px`, `<SplitLayout />` hides the per-pane `<VisualizationPane />` header bar and renders a compact **pane tab bar** (`[1 Topola Chart] [2 Person Info]`, with tab switching, close, and add) above a single full-width viewport showing `focusedPaneId`.
- The desktop layout preset and ratios are preserved in state so widening the window restores the split view seamlessly.

---

## 4. Cross-Pane Synchronization & Session Lifecycle

Pane pool and session container lifecycle are managed by `src/hooks/usePanePool.ts` and `src/hooks/usePluginLifecycle.ts`, coordinated with URL state and data sources in `src/hooks/useWorkspaceController.ts` (mounted by `src/App.tsx`).

### 4.1 Shared Selection & Root Sync

All mounted `PaneSession`s share the same `dataSource`, `queryCache`, and `mediaProxy`.

| Event                      | Origin   | Action                                                                                                                                                                                 |
| -------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onSelectPerson(pid)`      | Pane `X` | Update `selectedPersonId`; call `session.setSelectedPerson(pid)` on every other mounted pane (`paneId !== X`). Do **not** echo back to `X`.                                            |
| `onRequestRootPerson(pid)` | Pane `X` | Update `rootPersonId` & `selectedPersonId`; push URL history; call `setRootPerson(pid)` and `setSelectedPerson(pid)` on all mounted panes.                                             |
| `PersonSearch` selection   | Shell    | Same as `onRequestRootPerson` — broadcast to all mounted panes.                                                                                                                        |
| `handleLocaleChange(loc)`  | Shell    | Broadcast `setLocale(loc)` to all mounted panes (and update warm-pool entries lazily on re-activation).                                                                                |
| `handleSwitchSource(ds)`   | Shell    | Create a fresh `QueryCache`, call `switchDataSource(ds, ...)` in parallel (`Promise.all` with per-pane error handling) across all mounted panes, and clear inactive warm-pool entries. |

### 4.2 Warm Session Pool (`panePoolRef`)

- **Pool key:** `${paneId}::${pluginParam}::${manifest.sha256}` (so two panes can independently keep warm sessions, and switching a pane back and forth between plugins is instant).
- **Mounting:** Each `<VisualizationPane />` provides a container ref (`paneContainersRef.current.get(paneId)`). Active entries have their `wrapperEl` attached to their pane's container with `display: block`; inactive warm entries stay hidden (`display: none`).
- **Pool cap:** Increase `MAX_WARM_PANES` from `3` to `6`. Currently mounted/visible panes are **pinned** and never evicted by LRU.

### 4.3 Security Gate, Custom Plugins & Dev Mode

- **Security Gate (`SecurityGateModal`):** Add `targetPaneId: PaneId` to `PendingGateContext`. If a multi-pane URL boots with >1 unapproved plugin, push them into a `pendingGateQueue` and prompt sequentially so each approval mounts into its intended pane.
- **Custom Plugin URL:** Loads into `focusedPaneId`.
- **Developer Mode (`localhost`):** Connects into `focusedPaneId` only (other panes stay mounted — e.g. developing a custom plugin in Pane 1 while `person-info-oaks` runs live in Pane 2).

---

## 5. URL State & Backwards Compatibility (`src/lib/url-state.ts`)

### Query Parameter Schema

| Scenario                          | URL Example                                                                | Parsed Behavior                                                           |
| --------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Fresh studio / no explicit plugin | `?source=preset:curie`                                                     | Default `main-side` (70/30): `topola-oaks` + `person-info-oaks`           |
| Legacy single-plugin link         | `?source=preset:curie&plugin=fancy-tree-oaks`                              | `single` layout with `fancy-tree-oaks` (100% backwards-compatible)        |
| Embed mode (default)              | `?embed=1&source=preset:curie&plugin=topola-oaks`                          | `single` layout                                                           |
| Multi-pane preset                 | `?source=preset:curie&layout=main-side&panes=topola-oaks,person-info-oaks` | `main-side` with specified plugins                                        |
| Custom split ratios               | `...&ratios=0.62` (or `0.65,0.4` for 2 splits)                             | Overrides preset default ratios                                           |
| Per-pane settings / state         | `&s1=<b64>&s2=<b64>&ps1=<b64>`                                             | Non-default settings per pane (`settings` still parsed as alias for `s1`) |

### `popstate` (Browser Back / Forward)

`onPopState` diffs the parsed `WorkspaceLayout` and per-pane `pluginParam`s against current panes, reusing already-mounted sessions where `paneId + pluginParam` didn't change and updating only changed panes/ratios/selection.

---

## 6. File & Component Plan

### New Files

- `src/lib/layout.ts` — `LayoutNode`, `PresetLayoutId`, `WorkspaceLayout`, preset builders, tree traversal/update helpers (`getLeafPaneIds`, `updateSplitRatio`, `getSplitRatios`), ratio clamping, and `localStorage` persistence.
- `src/hooks/usePanePool.ts` — Per-pane `PaneRecord` types, warm `PaneSession` LRU pool, dev session lifecycle, and container registration.
- `src/components/LayoutPicker.tsx` — Top-bar 3-preset layout switcher (`Single`, `70/30`, `1+2`).
- `src/components/SplitLayout.tsx` — Recursive split-tree renderer with inline resizable split handles, full-screen iframe drag shield, and compact tab-bar fallback.
- `src/components/VisualizationPane.tsx` — Individual pane wrapper (optional header with slot badge, plugin dropdown, export, maximize/restore, iframe mount container, delayed booting spinner, error boundary).

### Modified Files

- `src/lib/url-state.ts` — Add `layout`, `panes`, `ratios`, and per-pane settings/state serialization while keeping legacy `?plugin=` URLs compatible.
- `src/components/VisualizationRail.tsx` — Render multi-pane slot badges (`1`/`2`/`3`) and focus ring; clicking loads into `focusedPaneId`.
- `src/components/QuickSettingsBar.tsx` — Optional focused-pane badge/title prefix in multi-pane mode.
- `src/components/SettingsDrawer.tsx` — Display target pane/plugin title in drawer header.
- `src/hooks/useWorkspaceController.ts` & `src/App.tsx` — Wire `usePanePool`, `usePluginLifecycle`, `<LayoutPicker />`, and `<SplitLayout />`; coordinate cross-pane sync, sticky QuickSettings/Export targeting, and URL state.
- `src/locales/*.json` (15 supported locales) — Add i18n keys for layout presets, pane actions (maximize/restore, switch visualization), and focused-pane labels.
- `tests/studio.spec.ts` — Add E2E coverage for multi-pane workflows.

---

## 7. Migration Path to Option 3 (Drag-to-Dock & Arbitrary Splits)

Because Option 2 already uses `LayoutNode`, `paneId`-keyed `PaneRecord`s, and `<VisualizationPane />`, evolving to Option 3 later requires **no architectural rewrite**:

| Layer                                 | Reused from Option 2 as-is                               | Added for Option 3                                                                                                                            |
| ------------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Layout state (`layout.ts`)**        | `LayoutNode` tree, `updateSplitRatio`, `<SplitLayout />` | Tree mutations: `splitLeaf(tree, targetPaneId, newPaneId, side)`, `removeLeaf(tree, paneId)`, `moveLeaf(tree, srcPaneId, targetPaneId, side)` |
| **Pane runtime (`usePanePool.ts`)**   | `PaneRecord`, warm pool, cross-pane sync                 | Dynamic `paneId` allocation (`pane-${nextId++}`)                                                                                              |
| **Pane UI (`VisualizationPane.tsx`)** | Header, focus ring, export, maximize, close, error UI    | Drag handle on header and directional drop-zone overlay (`top` / `right` / `bottom` / `left` / `center`)                                      |
| **Rail (`VisualizationRail.tsx`)**    | Active badges, 1-click focus/replace, hover `+ Split`    | `draggable` cards to dock onto any pane edge                                                                                                  |
| **URL state (`url-state.ts`)**        | Preset URLs remain supported                             | Custom tree serialization (`?layout=custom&tree=<base64url>`)                                                                                 |

---

## 8. Verification & Testing Plan

1. **Unit tests (`layout.ts`, `url-state.ts`):**
   - Preset tree construction, leaf ordering, ratio clamping, and preset switching (expand/shrink preserving existing panes).
   - URL round-trip for legacy single-plugin links, default 70/30 links, custom ratios, and per-pane settings.
2. **Playwright E2E tests (`tests/studio.spec.ts`):**
   - Opening a dataset boots into `70/30` (`topola-oaks` + `person-info-oaks`) by default.
   - Selecting a person in Pane 1 updates `selectedPersonId` in Pane 2 (and setting root updates both).
   - Clicking a plugin in the left rail replaces only the focused pane; clicking Pane 2 moves focus and updates `QuickSettingsBar`.
   - Switching `70/30 → 1+2 → Single → 70/30` preserves pane assignments without errors.
   - Dragging the vertical splitter resizes panes smoothly over live iframes; double-clicking resets to 70/30.
   - Legacy `?source=demo&plugin=topola-oaks` and `?embed=1` URLs still open in `single` mode.
   - Narrow mobile viewport (`< 768px`) renders the pane tab bar cleanly.
