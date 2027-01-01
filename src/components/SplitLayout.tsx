import { Plus, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  clampRatio,
  getLeafPaneIds,
  getPaneBadgeStyle,
  isMobileViewport,
  MOBILE_VIEWPORT_BREAKPOINT_PX,
  updateSplitRatio,
  type LayoutNode,
  type PaneId,
  type WorkspaceLayout,
} from '../lib/layout.js';

const MIN_PANE_WIDTH_PX = 280;
const MIN_PANE_HEIGHT_PX = 160;
const COMPACT_TABS_CANVAS_MIN_PX = 560;
const HANDLE_PX = 6;
const HALF_HANDLE_PX = HANDLE_PX / 2;
const KEYBOARD_RESIZE_STEP = 0.05;

interface PercentBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface LeafBox extends PercentBox {
  leftPx: number;
  topPx: number;
  rightPx: number;
  bottomPx: number;
}

interface HandleGeometry {
  splitId: string;
  direction: 'horizontal' | 'vertical';
  ratio: number;
  minRatio: number;
  maxRatio: number;
  containerBox: PercentBox;
  style: CSSProperties;
}

function hasVerticalSplit(node: LayoutNode): boolean {
  return (
    node.type === 'split' &&
    (node.direction === 'vertical' || hasVerticalSplit(node.a) || hasVerticalSplit(node.b))
  );
}

function getSplitRatioBounds(
  direction: 'horizontal' | 'vertical',
  containerSpanPx: number,
): { minRatio: number; maxRatio: number } {
  if (containerSpanPx <= 0) return { minRatio: 0.18, maxRatio: 0.82 };
  const minPx = direction === 'horizontal' ? MIN_PANE_WIDTH_PX : MIN_PANE_HEIGHT_PX;
  const minRatio = Math.max(0.15, Math.min(0.45, minPx / containerSpanPx));
  const maxRatio = Math.min(0.85, 1 - minRatio);
  return { minRatio, maxRatio };
}

function clampSplitRatioForCanvas(
  rawRatio: number,
  direction: 'horizontal' | 'vertical',
  containerSpanPx: number,
): number {
  const { minRatio, maxRatio } = getSplitRatioBounds(direction, containerSpanPx);
  return clampRatio(rawRatio, minRatio, maxRatio);
}

function computeLayoutGeometry(
  node: LayoutNode,
  box: LeafBox,
  canvasSize: { width: number; height: number },
  leafRects: Map<PaneId, LeafBox>,
  handles: HandleGeometry[],
): void {
  if (node.type === 'leaf') {
    leafRects.set(node.paneId, box);
    return;
  }

  if (node.direction === 'horizontal') {
    const containerWidthPx = (box.width / 100) * canvasSize.width;
    const bounds = getSplitRatioBounds('horizontal', containerWidthPx);
    const effectiveRatio = clampRatio(node.ratio, bounds.minRatio, bounds.maxRatio);
    const widthA = box.width * effectiveRatio;
    const widthB = box.width - widthA;
    const splitX = box.left + widthA;

    computeLayoutGeometry(
      node.a,
      { ...box, width: widthA, rightPx: HALF_HANDLE_PX },
      canvasSize,
      leafRects,
      handles,
    );
    computeLayoutGeometry(
      node.b,
      { ...box, left: splitX, width: widthB, leftPx: HALF_HANDLE_PX },
      canvasSize,
      leafRects,
      handles,
    );

    handles.push({
      splitId: node.id,
      direction: 'horizontal',
      ratio: effectiveRatio,
      minRatio: bounds.minRatio,
      maxRatio: bounds.maxRatio,
      containerBox: { left: box.left, top: box.top, width: box.width, height: box.height },
      style: {
        position: 'absolute',
        left: `calc(${splitX.toFixed(4)}% - ${HALF_HANDLE_PX}px)`,
        top: box.topPx ? `calc(${box.top.toFixed(4)}% + ${box.topPx}px)` : `${box.top.toFixed(4)}%`,
        width: `${HANDLE_PX}px`,
        height:
          box.topPx + box.bottomPx
            ? `calc(${box.height.toFixed(4)}% - ${box.topPx + box.bottomPx}px)`
            : `${box.height.toFixed(4)}%`,
      },
    });
    return;
  }

  const containerHeightPx = (box.height / 100) * canvasSize.height;
  const bounds = getSplitRatioBounds('vertical', containerHeightPx);
  const effectiveRatio = clampRatio(node.ratio, bounds.minRatio, bounds.maxRatio);
  const heightA = box.height * effectiveRatio;
  const heightB = box.height - heightA;
  const splitY = box.top + heightA;

  computeLayoutGeometry(
    node.a,
    { ...box, height: heightA, bottomPx: HALF_HANDLE_PX },
    canvasSize,
    leafRects,
    handles,
  );
  computeLayoutGeometry(
    node.b,
    { ...box, top: splitY, height: heightB, topPx: HALF_HANDLE_PX },
    canvasSize,
    leafRects,
    handles,
  );

  handles.push({
    splitId: node.id,
    direction: 'vertical',
    ratio: effectiveRatio,
    minRatio: bounds.minRatio,
    maxRatio: bounds.maxRatio,
    containerBox: { left: box.left, top: box.top, width: box.width, height: box.height },
    style: {
      position: 'absolute',
      left: box.leftPx
        ? `calc(${box.left.toFixed(4)}% + ${box.leftPx}px)`
        : `${box.left.toFixed(4)}%`,
      top: `calc(${splitY.toFixed(4)}% - ${HALF_HANDLE_PX}px)`,
      width:
        box.leftPx + box.rightPx
          ? `calc(${box.width.toFixed(4)}% - ${box.leftPx + box.rightPx}px)`
          : `${box.width.toFixed(4)}%`,
      height: `${HANDLE_PX}px`,
    },
  });
}

function leafBoxToStyle(rect: LeafBox): CSSProperties {
  const insetX = rect.leftPx + rect.rightPx;
  const insetY = rect.topPx + rect.bottomPx;
  return {
    position: 'absolute',
    left: rect.leftPx
      ? `calc(${rect.left.toFixed(4)}% + ${rect.leftPx}px)`
      : `${rect.left.toFixed(4)}%`,
    top: rect.topPx ? `calc(${rect.top.toFixed(4)}% + ${rect.topPx}px)` : `${rect.top.toFixed(4)}%`,
    width: insetX ? `calc(${rect.width.toFixed(4)}% - ${insetX}px)` : `${rect.width.toFixed(4)}%`,
    height: insetY
      ? `calc(${rect.height.toFixed(4)}% - ${insetY}px)`
      : `${rect.height.toFixed(4)}%`,
  };
}

interface DragState {
  splitId: string;
  direction: 'horizontal' | 'vertical';
  containerRect: { left: number; top: number; width: number; height: number };
  startX: number;
  startY: number;
  active: boolean;
}

interface Props {
  layout: WorkspaceLayout;
  paneTitles: Record<PaneId, string>;
  renderPane: (paneId: PaneId, slotNumber: number, meta: { isCompactTabs: boolean }) => ReactNode;
  onFocusPane: (paneId: PaneId) => void;
  onClosePane?: (paneId: PaneId) => void;
  onAddPane?: () => void;
  onResizeSplit: (splitId: string, ratio: number) => void;
  onResetSplit: (splitId: string) => void;
}

function useIsNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState<boolean>(() => isMobileViewport());

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${MOBILE_VIEWPORT_BREAKPOINT_PX - 1}px)`);
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return narrow;
}

/**
 * Recursive split-tree workspace renderer with iframe-safe draggable & keyboard-accessible
 * resize handles, temporary maximize support, and a compact tab-bar fallback when space is tight.
 */
export function SplitLayout({
  layout,
  paneTitles,
  renderPane,
  onFocusPane,
  onClosePane,
  onAddPane,
  onResizeSplit,
  onResetSplit,
}: Props) {
  const { t } = useTranslation();
  const isNarrowViewport = useIsNarrowViewport();
  const dragRef = useRef<(DragState & { lastRatio: number | null }) | null>(null);
  const rafRef = useRef<number | null>(null);
  const [activeDrag, setActiveDrag] = useState<{
    splitId: string;
    direction: 'horizontal' | 'vertical';
  } | null>(null);
  const [showDragShield, setShowDragShield] = useState(false);
  const [draftSplit, setDraftSplit] = useState<{ splitId: string; ratio: number } | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const canvasRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setCanvasSize((prev) =>
        Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const leafIds = useMemo(() => getLeafPaneIds(layout.root), [layout.root]);
  const slotMap = useMemo(() => {
    const map = new Map<PaneId, number>();
    leafIds.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, [leafIds]);

  const isCompactTabs =
    leafIds.length > 1 &&
    (isNarrowViewport ||
      (canvasSize.width > 0 && canvasSize.width < COMPACT_TABS_CANVAS_MIN_PX) ||
      (canvasSize.height > 0 &&
        hasVerticalSplit(layout.root) &&
        canvasSize.height < MIN_PANE_HEIGHT_PX * 2));

  const effectiveRoot = useMemo(
    () =>
      draftSplit
        ? updateSplitRatio(layout.root, draftSplit.splitId, draftSplit.ratio)
        : layout.root,
    [draftSplit, layout.root],
  );

  const { leafRects, handles } = useMemo(() => {
    const rects = new Map<PaneId, LeafBox>();
    const splitHandles: HandleGeometry[] = [];
    computeLayoutGeometry(
      effectiveRoot,
      {
        left: 0,
        top: 0,
        width: 100,
        height: 100,
        leftPx: 0,
        topPx: 0,
        rightPx: 0,
        bottomPx: 0,
      },
      canvasSize,
      rects,
      splitHandles,
    );
    return { leafRects: rects, handles: splitHandles };
  }, [canvasSize, effectiveRoot]);

  const handleStartDrag = useCallback(
    (
      splitId: string,
      direction: 'horizontal' | 'vertical',
      containerBox: PercentBox,
      e: React.PointerEvent,
    ) => {
      if (e.button !== 0) return;
      const canvasRect = canvasRef.current?.getBoundingClientRect();
      if (!canvasRect) return;
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic pointer events without an active pointerId
      }
      dragRef.current = {
        splitId,
        direction,
        containerRect: {
          left: canvasRect.left + (containerBox.left / 100) * canvasRect.width,
          top: canvasRect.top + (containerBox.top / 100) * canvasRect.height,
          width: (containerBox.width / 100) * canvasRect.width,
          height: (containerBox.height / 100) * canvasRect.height,
        },
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        lastRatio: null,
      };
      setActiveDrag({ splitId, direction });
    },
    [],
  );

  const handleKeyResize = useCallback(
    (handle: HandleGeometry, e: React.KeyboardEvent) => {
      const isHorizontal = handle.direction === 'horizontal';
      const decKey = isHorizontal ? 'ArrowLeft' : 'ArrowUp';
      const incKey = isHorizontal ? 'ArrowRight' : 'ArrowDown';

      if (e.key === 'Enter' || e.key === 'Home') {
        e.preventDefault();
        onResetSplit(handle.splitId);
        return;
      }
      if (e.key !== decKey && e.key !== incKey) return;
      e.preventDefault();
      const delta = e.key === incKey ? KEYBOARD_RESIZE_STEP : -KEYBOARD_RESIZE_STEP;
      const spanPx = isHorizontal
        ? (handle.containerBox.width / 100) * canvasSize.width
        : (handle.containerBox.height / 100) * canvasSize.height;
      onResizeSplit(
        handle.splitId,
        clampSplitRatioForCanvas(handle.ratio + delta, handle.direction, spanPx),
      );
    },
    [canvasSize.height, canvasSize.width, onResetSplit, onResizeSplit],
  );

  useEffect(() => {
    if (!activeDrag) return;
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (!drag.active) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 3) return;
        drag.active = true;
        setShowDragShield(true);
      }
      const total =
        drag.direction === 'horizontal' ? drag.containerRect.width : drag.containerRect.height;
      if (total <= 0) return;
      const offset =
        drag.direction === 'horizontal'
          ? e.clientX - drag.containerRect.left
          : e.clientY - drag.containerRect.top;
      const clamped = clampSplitRatioForCanvas(offset / total, drag.direction, total);
      drag.lastRatio = clamped;
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          const current = dragRef.current;
          if (current && current.lastRatio !== null) {
            setDraftSplit({ splitId: current.splitId, ratio: current.lastRatio });
          }
        });
      }
    };
    const onPointerUp = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const drag = dragRef.current;
      dragRef.current = null;
      setActiveDrag(null);
      setShowDragShield(false);
      setDraftSplit(null);
      if (drag && drag.lastRatio !== null) {
        onResizeSplit(drag.splitId, drag.lastRatio);
      }
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [activeDrag, onResizeSplit]);

  const singleVisiblePaneId: PaneId | null = isCompactTabs
    ? layout.focusedPaneId
    : layout.maximizedPaneId && leafIds.includes(layout.maximizedPaneId)
      ? layout.maximizedPaneId
      : null;

  const closeTab = (id: PaneId) => {
    if (!onClosePane || leafIds.length <= 1) return;
    onClosePane(id);
    requestAnimationFrame(() => {
      const target =
        document.querySelector<HTMLElement>(
          '[data-testid="mobile-pane-tabs"] [aria-selected="true"]',
        ) ??
        document.querySelector<HTMLElement>(
          '[data-testid^="workspace-pane-"][data-focused="true"]',
        );
      target?.focus({ preventScroll: true });
    });
  };

  return (
    <div className="relative flex h-full min-h-0 w-full min-w-0 flex-col">
      {/* Compact/mobile pane switcher when >1 pane is open and canvas is too narrow/short for splits */}
      {isCompactTabs && (
        <div
          data-testid="mobile-pane-tabs"
          className="flex shrink-0 items-center border-b border-slate-200 bg-slate-100/90 pt-1 pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] [@media(max-height:500px)]:pt-0.5 dark:border-slate-800 dark:bg-slate-950/90"
        >
          <div className="no-scrollbar min-w-0 flex-1 overflow-x-auto">
            <div role="tablist" aria-label={t('paneTabsLabel')} className="flex items-end gap-1">
              {leafIds.map((paneId, tabIdx) => {
                const slot = slotMap.get(paneId) ?? 1;
                const active = paneId === layout.focusedPaneId;
                const badge = getPaneBadgeStyle(slot);
                return (
                  <div
                    key={paneId}
                    role="presentation"
                    className={`inline-flex shrink-0 items-center overflow-hidden rounded-t-lg border border-b-0 transition ${
                      active
                        ? `${badge.focusTabBorder} bg-white ${badge.focusTabText} shadow-2xs dark:bg-slate-900`
                        : 'border-slate-200/80 bg-slate-200/50 text-slate-600 hover:bg-white/80 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:bg-slate-900'
                    }`}
                  >
                    <button
                      id={`mobile-pane-tab-${paneId}`}
                      type="button"
                      role="tab"
                      tabIndex={active ? 0 : -1}
                      aria-selected={active}
                      aria-controls={`mobile-pane-panel-${paneId}`}
                      data-testid={`mobile-pane-tab-${paneId}`}
                      onClick={() => onFocusPane(paneId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Delete' && onClosePane) {
                          e.preventDefault();
                          closeTab(paneId);
                          return;
                        }
                        let nextIdx = -1;
                        if (e.key === 'ArrowRight') nextIdx = (tabIdx + 1) % leafIds.length;
                        else if (e.key === 'ArrowLeft')
                          nextIdx = (tabIdx - 1 + leafIds.length) % leafIds.length;
                        else if (e.key === 'Home') nextIdx = 0;
                        else if (e.key === 'End') nextIdx = leafIds.length - 1;
                        if (nextIdx >= 0) {
                          e.preventDefault();
                          const nextId = leafIds[nextIdx]!;
                          onFocusPane(nextId);
                          document.getElementById(`mobile-pane-tab-${nextId}`)?.focus();
                        }
                      }}
                      className="inline-flex h-7 items-center gap-1 px-2 text-[11px] font-semibold focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none focus-visible:ring-inset [@media(max-height:500px)]:h-6"
                    >
                      <span
                        className={`inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[10px] font-bold ${badge.badgeBg} ${badge.badgeText}`}
                      >
                        {slot}
                      </span>
                      <span className="max-w-[130px] truncate">{paneTitles[paneId] ?? paneId}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
          {((onClosePane && leafIds.length > 1) || (onAddPane && leafIds.length < 3)) && (
            <div className="mb-1 ml-1 flex shrink-0 items-center gap-1 border-l border-slate-300/80 pl-1.5 dark:border-slate-700">
              {onClosePane &&
                leafIds.length > 1 &&
                (() => {
                  const focusedSlot = slotMap.get(layout.focusedPaneId) ?? 1;
                  const focusedBadge = getPaneBadgeStyle(focusedSlot);
                  return (
                    <button
                      type="button"
                      data-testid={`mobile-pane-close-${layout.focusedPaneId}`}
                      title={`${t('paneCloseBtn')}: ${paneTitles[layout.focusedPaneId] ?? layout.focusedPaneId}`}
                      aria-label={`${t('paneCloseBtn')}: ${paneTitles[layout.focusedPaneId] ?? layout.focusedPaneId}`}
                      onClick={() => closeTab(layout.focusedPaneId)}
                      className="inline-flex h-7 shrink-0 items-center justify-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 text-slate-500 transition hover:border-red-300 hover:bg-red-50 hover:text-red-600 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none [@media(max-height:500px)]:h-6 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-red-700 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                    >
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-3.5 min-w-3.5 items-center justify-center rounded px-0.5 text-[9px] font-bold ${focusedBadge.badgeBg} ${focusedBadge.badgeText}`}
                      >
                        {focusedSlot}
                      </span>
                      <X className="h-3 w-3" />
                    </button>
                  );
                })()}
              {onAddPane && leafIds.length < 3 && (
                <button
                  type="button"
                  data-testid="mobile-pane-add"
                  title={t('paneAddBtn')}
                  aria-label={t('paneAddBtn')}
                  onClick={onAddPane}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-dashed border-slate-300 bg-white text-slate-500 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none [@media(max-height:500px)]:h-6 [@media(max-height:500px)]:w-6 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Flat pane container: every pane keeps a stable React parent across preset/maximize/viewport changes so iframes never reload */}
      <div ref={canvasRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        {leafIds.map((paneId) => {
          const slot = slotMap.get(paneId) ?? 1;
          const isHidden = singleVisiblePaneId !== null && paneId !== singleVisiblePaneId;
          const style: CSSProperties =
            singleVisiblePaneId !== null
              ? { position: 'absolute', inset: 0 }
              : leafBoxToStyle(
                  leafRects.get(paneId) ?? {
                    left: 0,
                    top: 0,
                    width: 100,
                    height: 100,
                    leftPx: 0,
                    topPx: 0,
                    rightPx: 0,
                    bottomPx: 0,
                  },
                );
          return (
            <div
              key={paneId}
              id={isCompactTabs ? `mobile-pane-panel-${paneId}` : undefined}
              role={isCompactTabs ? 'tabpanel' : undefined}
              aria-labelledby={isCompactTabs ? `mobile-pane-tab-${paneId}` : undefined}
              className={isHidden ? 'hidden' : 'overflow-hidden'}
              style={isHidden ? undefined : style}
            >
              {renderPane(paneId, slot, { isCompactTabs })}
            </div>
          );
        })}

        {singleVisiblePaneId === null &&
          handles.map((handle) => (
            <div
              key={handle.splitId}
              role="separator"
              tabIndex={0}
              aria-orientation={handle.direction === 'horizontal' ? 'vertical' : 'horizontal'}
              aria-valuenow={Math.round(handle.ratio * 100)}
              aria-valuemin={Math.round(handle.minRatio * 100)}
              aria-valuemax={Math.round(handle.maxRatio * 100)}
              aria-label={
                handle.direction === 'horizontal'
                  ? t('splitResizeHorizontalLabel')
                  : t('splitResizeVerticalLabel')
              }
              data-testid={`split-handle-${handle.splitId}`}
              title={t('splitResizeHint')}
              style={handle.style}
              onPointerDown={(e) =>
                handleStartDrag(handle.splitId, handle.direction, handle.containerBox, e)
              }
              onKeyDown={(e) => handleKeyResize(handle, e)}
              onDoubleClick={() => onResetSplit(handle.splitId)}
              className={`group z-10 flex touch-none select-none items-center justify-center bg-slate-200 transition-colors hover:bg-blue-400 focus-visible:bg-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none before:absolute before:content-[''] dark:bg-slate-800 dark:hover:bg-blue-500 ${
                handle.direction === 'horizontal'
                  ? 'cursor-col-resize before:-inset-x-2.5 before:inset-y-0 [@media(pointer:coarse)]:before:-inset-x-4'
                  : 'cursor-row-resize before:inset-x-0 before:-inset-y-2.5 [@media(pointer:coarse)]:before:-inset-y-4'
              } ${activeDrag?.splitId === handle.splitId ? 'bg-blue-500 dark:bg-blue-500' : ''}`}
            >
              <span
                aria-hidden="true"
                className={`rounded-full bg-slate-400 transition-colors group-hover:bg-white group-focus-visible:bg-white dark:bg-slate-600 ${
                  handle.direction === 'horizontal' ? 'h-7 w-0.5' : 'h-0.5 w-7'
                } ${activeDrag?.splitId === handle.splitId ? 'bg-white dark:bg-white' : ''}`}
              />
            </div>
          ))}
      </div>

      {/* Full-screen pointer shield while dragging a splitter so iframes never steal pointer events */}
      {showDragShield && activeDrag && (
        <div
          aria-hidden="true"
          data-testid="split-drag-shield"
          className={`fixed inset-0 z-50 ${
            activeDrag.direction === 'horizontal' ? 'cursor-col-resize' : 'cursor-row-resize'
          }`}
        />
      )}
    </div>
  );
}
