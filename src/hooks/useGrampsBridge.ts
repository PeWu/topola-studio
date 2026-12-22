import { useCallback, useEffect, useRef, useState } from 'react';
import { isLoopbackUrl, normalizeGrampsBaseUrl, postGrampsAction } from '../lib/gramps-bridge.js';
import type { SourceSpec } from '../lib/url-state.js';

export type GrampsBridgeStatus = 'idle' | 'connecting' | 'connected' | 'disconnected';

interface UseGrampsBridgeOptions {
  sourceSpec: SourceSpec;
  capabilities?: { events: boolean; select: boolean; edit: boolean };
  onActivePersonFromGramps: (personId: string) => void;
  onDatabaseChangedFromGramps: () => void;
  onActionFailed?: () => void;
}

const DB_RELOAD_DEBOUNCE_MS = 250;

/**
 * Manages the live bidirectional SSE + HTTP bridge when connected to a local Gramps Desktop addon
 * (`?source=gramps:http://127.0.0.1:<port>/s/<token>`).
 */
export function useGrampsBridge({
  sourceSpec,
  capabilities,
  onActivePersonFromGramps,
  onDatabaseChangedFromGramps,
  onActionFailed,
}: UseGrampsBridgeOptions) {
  const isLocalGramps = sourceSpec.kind === 'gramps' && isLoopbackUrl(sourceSpec.url);
  const grampsBaseUrl = isLocalGramps ? normalizeGrampsBaseUrl(sourceSpec.url) : null;

  const events = isLocalGramps && !!capabilities?.events;
  const canSelect = isLocalGramps && !!capabilities?.select;
  const canEdit = isLocalGramps && !!capabilities?.edit;
  const [status, setStatus] = useState<GrampsBridgeStatus>('idle');
  const [syncEnabled, setSyncEnabled] = useState(true);

  const syncEnabledRef = useRef(syncEnabled);
  syncEnabledRef.current = syncEnabled;
  const suppressOutboundSelectRef = useRef(false);
  const onActivePersonRef = useRef(onActivePersonFromGramps);
  onActivePersonRef.current = onActivePersonFromGramps;
  const onDbChangedRef = useRef(onDatabaseChangedFromGramps);
  onDbChangedRef.current = onDatabaseChangedFromGramps;
  const onActionFailedRef = useRef(onActionFailed);
  onActionFailedRef.current = onActionFailed;

  useEffect(() => {
    if (!events || !grampsBaseUrl || typeof EventSource === 'undefined') {
      setStatus('idle');
      return;
    }

    setStatus('connecting');
    const es = new EventSource(`${grampsBaseUrl}/events`);
    let dbReloadTimer: number | null = null;

    es.onopen = () => {
      setStatus('connected');
    };

    es.onerror = () => {
      setStatus(es.readyState === EventSource.CLOSED ? 'disconnected' : 'connecting');
    };

    const handleActivePerson = (event: MessageEvent<string>) => {
      if (!syncEnabledRef.current) return;
      try {
        const payload = JSON.parse(event.data) as { personId?: string; id?: string };
        const pid = (payload.personId ?? payload.id ?? '').trim();
        if (!pid) return;
        suppressOutboundSelectRef.current = true;
        try {
          onActivePersonRef.current(pid);
        } finally {
          window.setTimeout(() => {
            suppressOutboundSelectRef.current = false;
          }, 0);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    const handleDbChanged = () => {
      if (dbReloadTimer !== null) window.clearTimeout(dbReloadTimer);
      dbReloadTimer = window.setTimeout(() => {
        dbReloadTimer = null;
        onDbChangedRef.current();
      }, DB_RELOAD_DEBOUNCE_MS);
    };

    es.addEventListener('active-person', handleActivePerson as EventListener);
    es.addEventListener('db-changed', handleDbChanged as EventListener);

    return () => {
      if (dbReloadTimer !== null) window.clearTimeout(dbReloadTimer);
      es.removeEventListener('active-person', handleActivePerson as EventListener);
      es.removeEventListener('db-changed', handleDbChanged as EventListener);
      es.close();
    };
  }, [events, grampsBaseUrl]);

  const notifySelectPerson = useCallback(
    (personId: string | null) => {
      if (
        !canSelect ||
        !grampsBaseUrl ||
        !personId ||
        !syncEnabledRef.current ||
        suppressOutboundSelectRef.current
      ) {
        return;
      }
      void postGrampsAction(grampsBaseUrl, 'select', personId);
    },
    [canSelect, grampsBaseUrl],
  );

  const editPersonInGramps = useCallback(
    async (personId: string | null) => {
      if (!canEdit || !grampsBaseUrl || !personId) return false;
      const ok = await postGrampsAction(grampsBaseUrl, 'edit', personId);
      if (!ok) {
        onActionFailedRef.current?.();
      }
      return ok;
    },
    [canEdit, grampsBaseUrl],
  );

  const toggleSync = useCallback(() => {
    setSyncEnabled((v) => !v);
  }, []);

  return {
    isLocalGramps,
    canSync: canSelect || events,
    canEdit,
    grampsBaseUrl,
    status,
    syncEnabled,
    toggleSync,
    notifySelectPerson,
    editPersonInGramps,
  };
}
