/**
 * @fileoverview Everything the Home tab loads and does: the v2 state kept up to date by the
 * live stream (polling every 10 s when the stream is down), the v1 activity and health
 * feeds, actions with an optimistic result and rollback, and the Owner's choices through
 * PUT /prefs. Nothing runs while the tab is hidden or the page is unmounted.
 * @module Contacts/home/useHomeData
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiRequestError, backendApiClient } from '../../../services/api/BackendApiClient';
import { logger } from '../../../shared/logger';
import {
  displayName,
  optimisticDevice,
  patchEntity,
  replaceDevice,
  rollbackEntity,
  stampDevice,
  stampState,
  withDisplayNames,
} from './model';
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
export type LoadProblem = 'unreachable' | 'error' | 'not_available' | null;

/** The reason a request failed, in words the toast has texts for */
export type FailureKind = 'not_allowed' | 'unreachable' | 'wait' | 'generic' | 'prefs';

/**
 * Classifies a failed call.
 * @param err - What the call threw
 * @returns 400 is "not allowed", 429 is "wait", 502, 503 and a network failure are
 * "unreachable", 404 is "not_available" (Home is not turned on for this user), anything else
 * is "generic"
 */
export const classifyFailure = (err: unknown): FailureKind | 'not_available' => {
  if (!(err instanceof ApiRequestError)) {
    return 'unreachable';
  }
  switch (err.status) {
    case 404:
      return 'not_available';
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
 * The Home Assistant device ids the Owner gave a name.
 * @param doc - The choices
 * @returns The ids
 */
const namesOf = (doc: HomePrefsDoc | undefined): ReadonlySet<string> =>
  new Set(
    Object.entries(doc?.devices ?? {})
      .filter(([, p]) => !!p?.name)
      .map(([id]) => id),
  );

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
  // Saves of the Owner's choices run one after the other
  const prefsQueue = useRef<Promise<unknown>>(Promise.resolve());
  const hiddenOpen = useRef(false);
  // Home Assistant device ids the Owner gave a name (they keep it; the rest show entity names)
  const [ownerNamed, setOwnerNamed] = useState<ReadonlySet<string>>(new Set());
  const available = problem !== 'not_available';
  const seq = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const fail = useCallback((err: unknown, saving = false): void => {
    const kind = classifyFailure(err);
    if (kind === 'not_available') {
      setProblem('not_available');
      return;
    }
    seq.current += 1;
    // Saving a choice that is refused or fails says so; a wait or an outage keeps its own words
    setFailure({ kind: saving && (kind === 'generic' || kind === 'not_allowed') ? 'prefs' : kind, seq: seq.current });
  }, []);

  const startLoad = useCallback((): Promise<void> => {
    // eslint-disable-next-line prefer-const
    let run: Promise<void> | undefined;
    run = (async () => {
      try {
        const s = await backendApiClient.homeState();
        if (alive.current) {
          setState(stampState(s));
          setProblem(null);
        }
      } catch (err) {
        if (alive.current) {
          const kind = classifyFailure(err);
          logger.warn({ context: 'Contacts/home', metadata: { kind } }, 'Home state failed');
          setProblem(kind === 'unreachable' ? 'unreachable' : kind === 'not_available' ? 'not_available' : 'error');
        }
      } finally {
        if (inflight.current === run) {
          inflight.current = null;
        }
        if (alive.current) {
          setLoading(false);
        }
      }
    })();
    inflight.current = run;
    return run;
  }, []);

  /**
   * Reads /state. A load already running is shared, unless `force` is set: that waits for it
   * and then reads again, because the running one may have started before a change was saved.
   */
  const loadState = useCallback(
    (force = false): Promise<void> => {
      if (!inflight.current) {
        return startLoad();
      }
      if (!force) {
        return inflight.current;
      }
      const chained = inflight.current.then(() => startLoad());
      inflight.current = chained;
      return chained;
    },
    [startLoad],
  );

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
    enabled: available,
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

  const reload = usePolling(loadState, STATE_POLL_MS, mode === 'polling' && available);
  usePolling(loadActivity, ACTIVITY_POLL_MS, available);
  usePolling(loadHealth, HEALTH_POLL_MS, available);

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
          // Roll back this entity only; live patches of other entities and devices stay
          setState((s) => (s ? rollbackEntity(s, device, entityId) : s));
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
    hiddenOpen.current = true;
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

  // Which devices the Owner named: read once; every save keeps it current
  useEffect(() => {
    void Promise.resolve()
      .then(() => backendApiClient.homeGetPrefs())
      .then((doc) => {
        if (alive.current) {
          setOwnerNamed(namesOf(doc));
        }
      })
      .catch(() => undefined);
  }, []);

  const doSave = useCallback(
    async (edit: (doc: HomePrefsDoc) => HomePrefsDoc | null): Promise<boolean> => {
      try {
        const current = await backendApiClient.homeGetPrefs();
        const next = edit(current);
        if (!next) {
          return false;
        }
        await backendApiClient.homePutPrefs(next);
        if (alive.current) {
          setOwnerNamed(namesOf(next));
          await loadState(true);
          if (hiddenOpen.current) {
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
    [fail, loadHidden, loadState],
  );

  /** Reads the choices, applies the edit and saves, after every earlier save has landed */
  const savePrefs = useCallback(
    (edit: (doc: HomePrefsDoc) => HomePrefsDoc | null): Promise<boolean> => {
      const run = prefsQueue.current.then(() => doSave(edit));
      prefsQueue.current = run.catch(() => undefined);
      return run;
    },
    [doSave],
  );

  const shown = useMemo(() => (state ? withDisplayNames(state, ownerNamed) : null), [state, ownerNamed]);
  const hiddenShown = useMemo(
    () =>
      hidden?.map((d) => {
        const name = displayName(d, d.sourceDeviceIds.some((id) => ownerNamed.has(id)));
        return name === d.name ? d : { ...d, name };
      }) ?? null,
    [hidden, ownerNamed],
  );

  return {
    state: shown,
    loading,
    problem,
    mode,
    activity,
    health,
    pending,
    failure,
    act,
    savePrefs,
    hidden: hiddenShown,
    loadHidden,
    reload,
  };
};
