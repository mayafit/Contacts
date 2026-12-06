/**
 * @fileoverview Loads the Home page's data and runs device actions
 * @module Contacts/home/useHome
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, backendApiClient } from '../../../services/api/BackendApiClient';
import { logger } from '../../../shared/logger';
import type { HomeActionBody, HomeActivityEntry, HomeDevice, HomeHealth } from './types';
import { usePolling } from './usePolling';

/** Device state refreshes this often while the tab is visible */
export const STATE_POLL_MS = 5000;
/** Activity (and the AI list) refreshes this often */
export const ACTIVITY_POLL_MS = 30000;
/** Health refreshes this often */
export const HEALTH_POLL_MS = 60000;

/** A device with the moment the client received it, for the local countdown */
export interface DeviceView {
  device: HomeDevice;
  /** Client clock (ms) when the server answered */
  receivedAt: number;
}

/** Why the devices could not be loaded */
export type LoadProblem = 'unreachable' | 'error' | null;

/** What useHome returns */
export interface HomeData {
  devices: DeviceView[];
  /** True until the first state answer */
  loading: boolean;
  problem: LoadProblem;
  activity: HomeActivityEntry[];
  health: HomeHealth | null;
  /** Device ids with an action in flight */
  pending: ReadonlySet<string>;
  /** Failure of the last action per device id: the HTTP status */
  actionErrors: Readonly<Record<string, number>>;
  /** Runs an action; resolves when it finished (successfully or not) */
  act: (deviceId: string, action: string, body?: HomeActionBody) => Promise<void>;
  /** Reloads the state now */
  reload: () => void;
}

/**
 * 503 and a failed network call both mean Home Assistant (or the path to it) is down.
 * @param err - What the call threw
 * @returns True when the problem is reachability
 */
const isUnreachable = (err: unknown): boolean =>
  err instanceof ApiRequestError ? err.status === 503 || err.status === 0 : true;

/**
 * Home data for the page. Polls only while mounted and the tab is visible.
 * @returns Devices, activity, health and the action runner
 */
export const useHome = (): HomeData => {
  const [devices, setDevices] = useState<DeviceView[]>([]);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<LoadProblem>(null);
  const [activity, setActivity] = useState<HomeActivityEntry[]>([]);
  const [health, setHealth] = useState<HomeHealth | null>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [actionErrors, setActionErrors] = useState<Record<string, number>>({});
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const loadState = useCallback(async () => {
    try {
      const s = await backendApiClient.homeState();
      if (!alive.current) {
        return;
      }
      const receivedAt = Date.now();
      setDevices(s.devices.map((device) => ({ device, receivedAt })));
      setProblem(null);
    } catch (err) {
      if (!alive.current) {
        return;
      }
      logger.warn(
        { context: 'Contacts/home', metadata: { unreachable: isUnreachable(err) } },
        'Home state failed',
      );
      setProblem(isUnreachable(err) ? 'unreachable' : 'error');
    } finally {
      if (alive.current) {
        setLoading(false);
      }
    }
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
          { context: 'Contacts/home', metadata: { unreachable: isUnreachable(err) } },
          'Home health failed',
        );
      }
    }
  }, []);

  const reload = usePolling(loadState, STATE_POLL_MS);
  usePolling(loadActivity, ACTIVITY_POLL_MS);
  usePolling(loadHealth, HEALTH_POLL_MS);

  const act = useCallback(
    async (deviceId: string, action: string, body: HomeActionBody = {}): Promise<void> => {
      setPending((p) => new Set(p).add(deviceId));
      setActionErrors((e) => {
        const { [deviceId]: _gone, ...rest } = e;
        return rest;
      });
      try {
        const device = await backendApiClient.homeAction(deviceId, action, body);
        if (alive.current) {
          const receivedAt = Date.now();
          setDevices((list) =>
            list.map((v) => (v.device.id === device.id ? { device, receivedAt } : v)),
          );
          // The change is in the logbook now; do not wait for the next poll
          void loadActivity();
        }
      } catch (err) {
        if (alive.current) {
          const status = err instanceof ApiRequestError ? err.status : 0;
          setActionErrors((e) => ({ ...e, [deviceId]: status }));
        }
      } finally {
        if (alive.current) {
          setPending((p) => {
            const next = new Set(p);
            next.delete(deviceId);
            return next;
          });
        }
      }
    },
    [loadActivity],
  );

  return { devices, loading, problem, activity, health, pending, actionErrors, act, reload };
};
