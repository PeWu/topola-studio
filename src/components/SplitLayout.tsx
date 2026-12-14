import { X } from 'lucide-react';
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
  type LayoutNode,
  type PaneId,
  type WorkspaceLayout,
} from '../lib/layout.js';

const MIN_PANE_WIDTH_PX = 200;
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
  containerBox: PercentBox;
  style: CSSProperties;
}

function clampSplitRatioForCanvas(
  rawRatio: number,
  direction: 'horizontal' | 'vertical',
  containerSpanPx: number,
): number {
  if (containerSpanPx <= 0) return clampRatio(rawRatio);
  const minPx = direction === 'horizontal' ? MIN_PANE_WIDTH_PX : MIN_PANE_HEIGHT_PX;
  const minRatio = Math.min(0.45, minPx / containerSpanPx);
  const maxRatio = 1 - minRatio;
  return clampRatio(rawRatio, Math.max(0.15, minRatio), Math.min(0.85, maxRatio));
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
    const effectiveRatio = clampSplitRatioForCanvas(node.ratio, 'horizontal', containerWidthPx);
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
  const effectiveRatio = clampSplitRatioForCanvas(node.ratio, 'vertical', containerHeightPx);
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
  onResizeSplit: (splitId: string, ratio: number) => void;
  onResetSplit: (splitId: string) => void;
}

function useIsNarrowViewport(): boolean {
  const [narrow, setNarrow] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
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
  onResizeSplit,
  onResetSplit,
}: Props) {
  const { t } = useTranslation();
  const isNarrowViewport = useIsNarrowViewport();
  const [dragState, setDragState] = useState<DragState | null>(null);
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
    (isNarrowViewport || (canvasSize.width > 0 && canvasSize.width < COMPACT_TABS_CANVAS_MIN_PX));

  const { leafRects, handles } = useMemo(() => {
    const rects = new Map<PaneId, LeafBox>();
    const splitHandles: HandleGeometry[] = [];
    computeLayoutGeometry(
      layout.root,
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
  }, [canvasSize, layout.root]);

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
      setDragState({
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
      });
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
    if (!dragState) return;
    const onPointerMove = (e: PointerEvent) => {
      const { containerRect, direction, splitId, startX, startY, active } = dragState;
      if (!active) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 3) return;
        setDragState((prev) => (prev ? { ...prev, active: true } : null));
      }
      const total = direction === 'horizontal' ? containerRect.width : containerRect.height;
      if (total <= 0) return;
      const offset =
        direction === 'horizontal' ? e.clientX - containerRect.left : e.clientY - containerRect.top;
      const rawRatio = offset / total;
      onResizeSplit(splitId, clampSplitRatioForCanvas(rawRatio, direction, total));
    };
    const onPointerUp = () => {
      setDragState(null);
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [dragState, onResizeSplit]);

  const singleVisiblePaneId: PaneId | null =
    layout.maximizedPaneId && leafIds.includes(layout.maximizedPaneId)
      ? layout.maximizedPaneId
      : isCompactTabs
        ? layout.focusedPaneId
        : null;

  return (
    <div className="relative flex h-full min-h-0 w-full min-w-0 flex-col">
      {/* Compact/mobile pane switcher when >1 pane is open and canvas is too narrow for side-by-side splits */}
      {isCompactTabs && (
        <div
          role="tablist"
          aria-label={t('paneTabsLabel')}
          data-testid="mobile-pane-tabs"
          className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-2.5 py-1"
        >
          {leafIds.map((paneId) => {
            const slot = slotMap.get(paneId) ?? 1;
            const active = paneId === layout.focusedPaneId;
            const badge = getPaneBadgeStyle(slot);
            return (
              <div
                key={paneId}
                className={`inline-flex shrink-0 items-center overflow-hidden rounded-lg border transition ${
                  active
                    ? `${badge.focusTabBorder} bg-white ${badge.focusTabText} shadow-2xs`
                    : 'border-slate-200 bg-slate-100/70 text-slate-600 hover:bg-white'
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`mobile-pane-tab-${paneId}`}
                  onClick={() => onFocusPane(paneId)}
                  className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none focus-visible:ring-inset"
                >
                  <span
                    className={`inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[10px] font-bold ${badge.badgeBg} ${badge.badgeText}`}
                  >
                    {slot}
                  </span>
                  <span className="max-w-[130px] truncate">{paneTitles[paneId] ?? paneId}</span>
                </button>
                {onClosePane && leafIds.length > 1 && (
                  <button
                    type="button"
                    data-testid={`mobile-pane-close-${paneId}`}
                    title={t('paneCloseBtn')}
                    aria-label={`${t('paneCloseBtn')}: ${paneTitles[paneId] ?? paneId}`}
                    onClick={() => onClosePane(paneId)}
                    className="inline-flex h-full items-center justify-center px-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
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
              aria-valuemin={15}
              aria-valuemax={85}
              aria-label={t('splitResizeLabel')}
              data-testid={`split-handle-${handle.splitId}`}
              title={t('splitResizeHint')}
              style={handle.style}
              onPointerDown={(e) =>
                handleStartDrag(handle.splitId, handle.direction, handle.containerBox, e)
              }
              onKeyDown={(e) => handleKeyResize(handle, e)}
              onDoubleClick={() => onResetSplit(handle.splitId)}
              className={`group z-10 flex select-none items-center justify-center bg-slate-200 transition-colors hover:bg-blue-400 focus-visible:bg-blue-500 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none before:absolute before:content-[''] ${
                handle.direction === 'horizontal'
                  ? 'cursor-col-resize before:-inset-x-1 before:inset-y-0'
                  : 'cursor-row-resize before:inset-x-0 before:-inset-y-1'
              } ${dragState?.splitId === handle.splitId ? 'bg-blue-500' : ''}`}
            >
              <span
                aria-hidden="true"
                className={`rounded-full bg-slate-400 transition-colors group-hover:bg-white group-focus-visible:bg-white ${
                  handle.direction === 'horizontal' ? 'h-7 w-0.5' : 'h-0.5 w-7'
                } ${dragState?.splitId === handle.splitId ? 'bg-white' : ''}`}
              />
            </div>
          ))}
      </div>

      {/* Full-screen pointer shield while dragging a splitter so iframes never steal pointer events */}
      {dragState?.active && (
        <div
          aria-hidden="true"
          data-testid="split-drag-shield"
          className={`fixed inset-0 z-50 ${
            dragState.direction === 'horizontal' ? 'cursor-col-resize' : 'cursor-row-resize'
          }`}
        />
      )}
    </div>
  );
}
