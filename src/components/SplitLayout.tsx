import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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

interface DragState {
  splitId: string;
  direction: 'horizontal' | 'vertical';
  containerRect: DOMRect;
  startX: number;
  startY: number;
  active: boolean;
}

interface Props {
  layout: WorkspaceLayout;
  paneTitles: Record<PaneId, string>;
  renderPane: (paneId: PaneId, slotNumber: number) => ReactNode;
  onFocusPane: (paneId: PaneId) => void;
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
 * Recursive split-tree workspace renderer with iframe-safe draggable resize handles,
 * temporary maximize support, and a mobile tab-bar fallback on narrow viewports.
 */
export function SplitLayout({
  layout,
  paneTitles,
  renderPane,
  onFocusPane,
  onResizeSplit,
  onResetSplit,
}: Props) {
  const { t } = useTranslation();
  const isNarrow = useIsNarrowViewport();
  const [dragState, setDragState] = useState<DragState | null>(null);
  const splitContainerRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const leafIds = useMemo(() => getLeafPaneIds(layout.root), [layout.root]);
  const slotMap = useMemo(() => {
    const map = new Map<PaneId, number>();
    leafIds.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, [leafIds]);

  const handleStartDrag = useCallback(
    (splitId: string, direction: 'horizontal' | 'vertical', e: React.PointerEvent) => {
      if (e.button !== 0) return;
      const containerEl = splitContainerRefs.current.get(splitId);
      if (!containerEl) return;
      setDragState({
        splitId,
        direction,
        containerRect: containerEl.getBoundingClientRect(),
        startX: e.clientX,
        startY: e.clientY,
        active: false,
      });
    },
    [],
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
      const minPx = direction === 'horizontal' ? MIN_PANE_WIDTH_PX : MIN_PANE_HEIGHT_PX;
      const minRatio = Math.min(0.45, minPx / total);
      const maxRatio = 1 - minRatio;
      const rawRatio = offset / total;
      onResizeSplit(
        splitId,
        clampRatio(rawRatio, Math.max(0.15, minRatio), Math.min(0.85, maxRatio)),
      );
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
      : isNarrow && leafIds.length > 1
        ? layout.focusedPaneId
        : null;

  const renderNode = (node: LayoutNode): ReactNode => {
    if (node.type === 'leaf') {
      const slot = slotMap.get(node.paneId) ?? 1;
      return (
        <div key={node.paneId} className="h-full min-h-0 w-full min-w-0">
          {renderPane(node.paneId, slot)}
        </div>
      );
    }

    const isHorizontal = node.direction === 'horizontal';
    const pctA = `${(node.ratio * 100).toFixed(3)}%`;
    const pctB = `${((1 - node.ratio) * 100).toFixed(3)}%`;

    return (
      <div
        key={node.id}
        ref={(el) => {
          if (el) {
            splitContainerRefs.current.set(node.id, el);
          } else {
            splitContainerRefs.current.delete(node.id);
          }
        }}
        className={`flex h-full min-h-0 w-full min-w-0 ${isHorizontal ? 'flex-row' : 'flex-col'}`}
      >
        <div
          className="min-h-0 min-w-0 overflow-hidden"
          style={isHorizontal ? { width: pctA } : { height: pctA }}
        >
          {renderNode(node.a)}
        </div>

        <div
          role="separator"
          aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
          aria-label={t('splitResizeLabel')}
          data-testid={`split-handle-${node.id}`}
          title={t('splitResizeHint')}
          onPointerDown={(e) => handleStartDrag(node.id, node.direction, e)}
          onDoubleClick={() => onResetSplit(node.id)}
          className={`group relative z-10 flex shrink-0 select-none items-center justify-center bg-slate-200 transition-colors hover:bg-blue-400 ${
            isHorizontal ? 'w-1.5 cursor-col-resize' : 'h-1.5 cursor-row-resize'
          } ${dragState?.splitId === node.id ? 'bg-blue-500' : ''}`}
        >
          <span
            aria-hidden="true"
            className={`rounded-full bg-slate-400 transition-colors group-hover:bg-white ${
              isHorizontal ? 'h-7 w-0.5' : 'h-0.5 w-7'
            } ${dragState?.splitId === node.id ? 'bg-white' : ''}`}
          />
        </div>

        <div
          className="min-h-0 min-w-0 flex-1 overflow-hidden"
          style={isHorizontal ? { width: pctB } : { height: pctB }}
        >
          {renderNode(node.b)}
        </div>
      </div>
    );
  };

  return (
    <div className="relative flex h-full min-h-0 w-full min-w-0 flex-col">
      {/* Narrow/mobile viewport pane switcher when >1 pane is open */}
      {isNarrow && leafIds.length > 1 && (
        <div
          role="tablist"
          aria-label={t('paneTabsLabel')}
          data-testid="mobile-pane-tabs"
          className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-slate-50 px-2.5 py-1.5"
        >
          {leafIds.map((paneId) => {
            const slot = slotMap.get(paneId) ?? 1;
            const active = paneId === layout.focusedPaneId;
            const badge = getPaneBadgeStyle(slot);
            return (
              <button
                key={paneId}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`mobile-pane-tab-${paneId}`}
                onClick={() => onFocusPane(paneId)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? 'border-blue-400 bg-white text-blue-800 shadow-2xs'
                    : 'border-slate-200 bg-slate-100/70 text-slate-600 hover:bg-white'
                }`}
              >
                <span
                  className={`inline-flex h-4 min-w-4 items-center justify-center rounded px-1 text-[10px] font-bold ${badge.badgeBg} ${badge.badgeText}`}
                >
                  {slot}
                </span>
                <span className="max-w-[140px] truncate">{paneTitles[paneId] ?? paneId}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="relative min-h-0 min-w-0 flex-1">
        {singleVisiblePaneId ? (
          // Keep every leaf pane mounted in the DOM (hidden if not active) so iframes stay warm
          <div className="relative h-full w-full">
            {leafIds.map((paneId) => {
              const slot = slotMap.get(paneId) ?? 1;
              const visible = paneId === singleVisiblePaneId;
              return (
                <div key={paneId} className={visible ? 'h-full w-full' : 'hidden'}>
                  {renderPane(paneId, slot)}
                </div>
              );
            })}
          </div>
        ) : (
          renderNode(layout.root)
        )}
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
