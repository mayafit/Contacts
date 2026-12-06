/**
 * @fileoverview Everything the Home tab loads and does: the v2 state kept up to date by the
 * live stream (polling every 10 s when the stream is down), the v1 activity and health
 * feeds, actions with an optimistic result and rollback, and the Owner's choices through
 * PUT /prefs. Nothing runs while the tab is hidden or the page is unmounted.
 * @module Contacts/home/useHomeData
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, backendApiClient } from '../../../services/api/BackendApiClient';
import { logger } from '../../../shared/logger';
import { optimisticDevice, patchEntity, replaceDevice, stampDevice, stampState } from './model';
import type {
  HomeActionBody,
  HomeActivityEntry,
  HomeDevice,
  HomeHealth,
  HomePrefsDoc,
  HomeStateV2,
} from './types';
import { useHomeLive, type LiveMode } from './useHomeLive';
import { usePolling } from './usePolling';

/** State refreshes this often while the stream is down */
export const STATE_POLL_MS = 10000;
/** Activity refreshes this often */
export const ACTIVITY_POLL_MS = 30000;
/** Health refreshes this often */
export const HEALTH_POLL_MS = 60000;

/** Why the devices could not be loaded */
export type LoadProblem = 'unreachable' | 'error' | null;

/** The reason a request failed, in words the toast has texts for */
export type FailureKind = 'not_allowed' | 'unreachable' | 'wait' | 'generic' | 'prefs';

/**
 * Classifies a failed call.
 * @param err - What the call threw
 * @returns 400 is "not allowed", 429 is "wait", 502, 503 and a network failure are
 * "unreachable", anything else is "generic"
 */
export const classifyFailure = (err: unknown): FailureKind => {
  if (!(err instanceof ApiRequestError)) {
    return 'unreachable';
  }
  switch (err.status) {
    case 400:
      return 'not_allowed';
    case 429:
      return 'wait';
    case 0:
    case 502:
    case 503:
    case 504:
      return 'unreachable';
    default:
      return 'generic';
  }
};

/** What the hook returns */
export interface HomeData {
  state: HomeStateV2 | null;
  loading: boolean;
  problem: LoadProblem;
  mode: LiveMode;
  activity: HomeActivityEntry[];
  health: HomeHealth | null;
  /** Entity ids with an action in flight */
  pending: ReadonlySet<string>;
  /** The last failure, for a toast; `seq` changes on every one */
  failure: { kind: FailureKind; seq: number } | null;
  /** Runs an action on an entity; resolves true when it succeeded */
  act: (device: HomeDevice, entityId: string, action: string, body?: HomeActionBody) => Promise<boolean>;
  /** Reads the choices, applies an edit, saves; resolves true when saved */
  savePrefs: (edit: (doc: HomePrefsDoc) => HomePrefsDoc | null) => Promise<boolean>;
  /** Hidden devices (loaded on demand) */
  hidden: HomeDevice[] | null;
  loadHidden: () => Promise<void>;
  reload: () => void;
}

/**
 * Home data for the page.
 * @returns State, feeds, and the action and prefs runners
 */
export const useHomeData = (): HomeData => {
  const [state, setState] = useState<HomeStateV2 | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<LoadProblem>(null);
  const [activity, setActivity] = useState<HomeActivityEntry[]>([]);
  const [health, setHealth] = useState<HomeHealth | null>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState<HomeData['failure']>(null);
  const [hidden, setHidden] = useState<HomeDevice[] | null>(null);
  const alive = useRef(true);
  const inflight = useRef<Promise<void> | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const fail = useCallback((err: unknown, saving = false): void => {
    seq.current += 1;
    const kind = classifyFailure(err);
    // Saving a choice that is refused or fails says so; a wait or an outage keeps its own words
    setFailure({ kind: saving && (kind === 'generic' || kind === 'not_allowed') ? 'prefs' : kind, seq: seq.current });
  }, []);

  const loadState = useCallback((): Promise<void> => {
    if (inflight.current) {
      return inflight.current;
    }
    const run = (async () => {
      try {
        const s = await backendApiClient.homeState();
        if (alive.current) {
          setState(stampState(s));
          setProblem(null);
        }
      } catch (err) {
        if (alive.current) {
          const unreachable = classifyFailure(err) === 'unreachable';
          logger.warn({ context: 'Contacts/home', metadata: { unreachable } }, 'Home state failed');
          setProblem(unreachable ? 'unreachable' : 'error');
        }
      } finally {
        inflight.current = null;
        if (alive.current) {
          setLoading(false);
        }
      }
    })();
    inflight.current = run;
    return run;
  }, []);

  const loadActivity = useCallback(async () => {
    try {
      const a = await backendApiClient.homeActivity(24);
      if (alive.current) {
        setActivity(a.entries);
      }
    } catch {
      // Keeps the last list; the devices section shows the reachability problem
    }
  }, []);

  const loadHealth = useCallback(async () => {
    try {
      const h = await backendApiClient.homeHealth();
      if (alive.current) {
        setHealth(h);
      }
    } catch (err) {
      if (alive.current) {
        setHealth({ reachable: false, version: null, lastBackupAt: null });
        logger.warn(
          { context: 'Contacts/home', metadata: { kind: classifyFailure(err) } },
          'Home health failed',
        );
      }
    }
  }, []);

  // The stream is opened first (its effect runs before the load below), then /state is read
  const mode = useHomeLive({
    url: backendApiClient.homeLiveUrl(),
    onEntity: (e) => {
      if (alive.current) {
        setState((s) => (s ? patchEntity(s, e) : s));
      }
    },
    onRefresh: () => {
      void loadState();
    },
  });

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const reload = usePolling(loadState, STATE_POLL_MS, mode === 'polling');
  usePolling(loadActivity, ACTIVITY_POLL_MS);
  usePolling(loadHealth, HEALTH_POLL_MS);

  const act = useCallback(
    async (
      device: HomeDevice,
      entityId: string,
      action: string,
      body: HomeActionBody = {},
    ): Promise<boolean> => {
      setPending((p) => new Set(p).add(entityId));
      // Shown at once; the server's answer, or the rollback, replaces it
      setState((s) => (s ? replaceDevice(s, optimisticDevice(device, entityId, action, body)) : s));
      let ok = false;
      try {
        const updated = await backendApiClient.homeAction(entityId, action, body);
        if (alive.current) {
          setState((s) => (s ? replaceDevice(s, stampDevice(updated)) : s));
          void loadActivity();
        }
        ok = true;
      } catch (err) {
        if (alive.current) {
          // Roll back this device only; live patches of other devices stay
          setState((s) => (s ? replaceDevice(s, device) : s));
          fail(err);
        }
      } finally {
        if (alive.current) {
          setPending((p) => {
            const next = new Set(p);
            next.delete(entityId);
            return next;
          });
        }
      }
      return ok;
    },
    [fail, loadActivity],
  );

  const loadHidden = useCallback(async () => {
    try {
      const s = await backendApiClient.homeState(true);
      if (alive.current) {
        setHidden(s.hiddenDevices ?? []);
      }
    } catch (err) {
      if (alive.current) {
        fail(err);
      }
    }
  }, [fail]);

  const savePrefs = useCallback(
    async (edit: (doc: HomePrefsDoc) => HomePrefsDoc | null): Promise<boolean> => {
      try {
        const current = await backendApiClient.homeGetPrefs();
        const next = edit(current);
        if (!next) {
          return false;
        }
        await backendApiClient.homePutPrefs(next);
        if (alive.current) {
          await loadState();
          if (hidden !== null) {
            await loadHidden();
          }
        }
        return true;
      } catch (err) {
        if (alive.current) {
          fail(err, true);
        }
        return false;
      }
    },
    [fail, hidden, loadHidden, loadState],
  );

  return {
    state,
    loading,
    problem,
    mode,
    activity,
    health,
    pending,
    failure,
    act,
    savePrefs,
    hidden,
    loadHidden,
    reload,
  };
};
