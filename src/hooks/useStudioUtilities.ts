import type { HostShortcutEvent, ThemeMode } from '@oaksjs/plugin/types';
import type { DataSource, PaneSession } from '@oaksjs/shell';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { getLeafPaneIds, type PaneId, type WorkspaceLayout } from '../lib/layout.js';
import {
  applyThemeToDocument,
  loadSavedTheme,
  resolveEffectiveTheme,
  saveTheme,
  type StudioTheme,
} from '../lib/theme.js';
import type { WarmPaneEntry } from './usePanePool.js';

/** Manages Studio theme preference (`system` / `light` / `dark`) and propagates changes to mounted panes. */
export function useStudioTheme(
  getAllActivePaneSessions: () => Array<{
    paneId: PaneId;
    session: PaneSession;
    entry?: WarmPaneEntry;
  }>,
) {
  const [theme, setTheme] = useState<StudioTheme>(() => loadSavedTheme());
  const [effectiveTheme, setEffectiveTheme] = useState<ThemeMode>(() =>
    resolveEffectiveTheme(theme),
  );
  const effectiveThemeRef = useRef<ThemeMode>(effectiveTheme);

  useEffect(() => {
    const syncTheme = () => {
      const effective = applyThemeToDocument(theme);
      effectiveThemeRef.current = effective;
      setEffectiveTheme(effective);
      for (const active of getAllActivePaneSessions()) {
        active.session.setTheme(effective);
        if (active.entry) active.entry.theme = effective;
      }
    };
    syncTheme();
    if (theme !== 'system' || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', syncTheme);
    return () => mq.removeEventListener('change', syncTheme);
  }, [getAllActivePaneSessions, theme]);

  const handleThemeChange = useCallback((nextTheme: StudioTheme) => {
    setTheme(nextTheme);
    saveTheme(nextTheme);
  }, []);

  return { theme, effectiveTheme, effectiveThemeRef, handleThemeChange };
}

/** Tracks global window file drag-and-drop and invokes `onDropFile` when a file is dropped anywhere. */
export function useGlobalFileDrop(disabled: boolean, onDropFile: (file: File) => void) {
  const [draggingFile, setDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const handlerRef = useRef(onDropFile);
  handlerRef.current = onDropFile;

  const resetDrag = useCallback(() => {
    dragDepthRef.current = 0;
    setDraggingFile(false);
  }, []);

  useEffect(() => {
    if (disabled) return;
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragDepthRef.current += 1;
        setDraggingFile(true);
      }
    };
    const onDragLeave = () => {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDraggingFile(false);
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDraggingFile(false);
        const file = e.dataTransfer.files[0];
        if (file) handlerRef.current(file);
      }
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [disabled]);

  return { draggingFile, resetDrag };
}

/**
 * Detects clicks inside sandboxed plugin iframes (including direct iframe-to-iframe switches),
 * pausing the fallback check while the browser tab is hidden to avoid background wakeups.
 */
export function useIframeFocusSync(
  visiblePaneCount: number,
  paneContainersRef: MutableRefObject<Map<PaneId, HTMLDivElement>>,
  layoutRef: MutableRefObject<WorkspaceLayout>,
  setLayout: Dispatch<SetStateAction<WorkspaceLayout>>,
) {
  useEffect(() => {
    if (visiblePaneCount <= 1) return;
    const syncFocusFromActiveIframe = () => {
      if (document.hidden) return;
      const activeEl = document.activeElement;
      if (!(activeEl instanceof HTMLIFrameElement)) return;
      for (const [paneId, container] of paneContainersRef.current.entries()) {
        if (container.contains(activeEl)) {
          setLayout((prev) => {
            if (prev.focusedPaneId === paneId) return prev;
            const next = { ...prev, focusedPaneId: paneId };
            layoutRef.current = next;
            return next;
          });
          break;
        }
      }
    };
    let interval: number | null = null;
    const startPolling = () => {
      if (interval === null && !document.hidden) {
        interval = window.setInterval(syncFocusFromActiveIframe, 200);
      }
    };
    const stopPolling = () => {
      if (interval !== null) {
        window.clearInterval(interval);
        interval = null;
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        syncFocusFromActiveIframe();
        startPolling();
      }
    };
    window.addEventListener('blur', syncFocusFromActiveIframe);
    document.addEventListener('visibilitychange', onVisibilityChange);
    startPolling();
    return () => {
      window.removeEventListener('blur', syncFocusFromActiveIframe);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopPolling();
    };
  }, [layoutRef, paneContainersRef, setLayout, visiblePaneCount]);
}

export const FOCUS_SEARCH_EVENT = 'topola-studio:focus-search';

function moveDomFocusToPane(paneId: PaneId): void {
  if (typeof document === 'undefined') return;
  if (document.activeElement instanceof HTMLIFrameElement) {
    document.activeElement.blur();
  }
  const paneEl = document.querySelector<HTMLElement>(`[data-testid="workspace-pane-${paneId}"]`);
  paneEl?.focus({ preventScroll: true });
}

function resolveDigitShortcutIndex(key: string, code?: string): number {
  if (/^[1-9]$/.test(key)) return Number(key) - 1;
  if (code && /^Digit[1-9]$/.test(code)) return Number(code.slice(5)) - 1;
  return -1;
}

/** Handles workspace-level keyboard shortcuts: Escape closes SettingsDrawer (from iframe) or restores a maximized pane; Alt+1/2/3 focuses panes; forwards iframe shortcuts. */
export function useWorkspaceShortcuts(options: {
  layoutRef: MutableRefObject<WorkspaceLayout>;
  setLayout: Dispatch<SetStateAction<WorkspaceLayout>>;
  dataSourceRef: MutableRefObject<DataSource | null>;
  modalOpen: boolean;
  settingsDrawerOpen?: boolean;
  onCloseSettingsDrawer?: () => void;
}) {
  const {
    layoutRef,
    setLayout,
    dataSourceRef,
    modalOpen,
    settingsDrawerOpen = false,
    onCloseSettingsDrawer,
  } = options;
  const modalOpenRef = useRef(modalOpen);
  modalOpenRef.current = modalOpen;
  const settingsDrawerOpenRef = useRef(settingsDrawerOpen);
  settingsDrawerOpenRef.current = settingsDrawerOpen;
  const onCloseSettingsDrawerRef = useRef(onCloseSettingsDrawer);
  onCloseSettingsDrawerRef.current = onCloseSettingsDrawer;

  const pendingFocus = useRef<PaneId | null>(null);
  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    pendingFocus.current = null;
    if (!modalOpen && !settingsDrawerOpen && layoutRef.current.focusedPaneId === id) {
      moveDomFocusToPane(id);
    }
  });

  const triggerHostShortcut = useCallback(
    (shortcut: HostShortcutEvent, fromIframe = false): boolean => {
      if (shortcut.key === 'Escape' && !modalOpenRef.current) {
        if (fromIframe && settingsDrawerOpenRef.current && onCloseSettingsDrawerRef.current) {
          const hasHigherOverlay =
            typeof document !== 'undefined' &&
            Boolean(
              document.querySelector(
                '[role="dialog"]:not([data-testid="settings-drawer"]), [role="menu"]',
              ),
            );
          if (!hasHigherOverlay) {
            onCloseSettingsDrawerRef.current();
            return true;
          }
        }
        if (layoutRef.current.maximizedPaneId && !settingsDrawerOpenRef.current) {
          setLayout((prev) => {
            if (!prev.maximizedPaneId) return prev;
            const next = { ...prev, maximizedPaneId: null };
            layoutRef.current = next;
            return next;
          });
          return true;
        }
      }

      if (
        !modalOpenRef.current &&
        !settingsDrawerOpenRef.current &&
        shortcut.altKey &&
        !shortcut.ctrlKey &&
        !shortcut.metaKey &&
        !shortcut.shiftKey &&
        dataSourceRef.current
      ) {
        const idx = resolveDigitShortcutIndex(shortcut.key, shortcut.code);
        const leafIds = getLeafPaneIds(layoutRef.current.root);
        if (idx >= 0 && idx < leafIds.length) {
          const targetId = leafIds[idx]!;
          pendingFocus.current = targetId;
          setLayout((prev) => {
            const next = {
              ...prev,
              focusedPaneId: targetId,
              maximizedPaneId: prev.maximizedPaneId ? targetId : null,
            };
            layoutRef.current = next;
            return next;
          });

          return true;
        }
      }

      if (
        fromIframe &&
        !modalOpenRef.current &&
        !settingsDrawerOpenRef.current &&
        dataSourceRef.current
      ) {
        const isSearchShortcut =
          ((shortcut.metaKey || shortcut.ctrlKey) && shortcut.key.toLowerCase() === 'k') ||
          (shortcut.key === '/' && !shortcut.metaKey && !shortcut.ctrlKey && !shortcut.altKey);
        if (isSearchShortcut) {
          if (
            typeof document !== 'undefined' &&
            document.activeElement instanceof HTMLIFrameElement
          ) {
            document.activeElement.blur();
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(FOCUS_SEARCH_EVENT));
          }
          return true;
        }
      }

      return false;
    },
    [dataSourceRef, layoutRef, setLayout],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const handled = triggerHostShortcut(
        {
          key: e.key,
          code: e.code,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          shiftKey: e.shiftKey,
        },
        false,
      );
      if (handled) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerHostShortcut]);

  return useCallback(
    (shortcut: HostShortcutEvent) => {
      triggerHostShortcut(shortcut, true);
    },
    [triggerHostShortcut],
  );
}
