/**
 * @fileoverview The network view's data. Each feed polls only while it is mounted and the
 * document is visible, and waits longer after every failure. The last five minutes of live
 * samples are kept here for the realtime chart.
 * @module Contacts/home/network/useHomeNetwork
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, backendApiClient } from '../../../../services/api/BackendApiClient';
import { logger } from '../../../../shared/logger';
import type {
  NetDevice,
  NetEvent,
  NetLive,
  NetStability,
  NetSummary,
  NetTimeseries,
} from './types';

export const LIVE_POLL_MS = 3000;
export const EVENTS_POLL_MS = 30000;
export const SLOW_POLL_MS = 60000;
/** The longest wait after repeated failures */
export const MAX_BACKOFF_MS = 60000;
/** Five minutes of 3 s samples */
export const MAX_SAMPLES = 100;

/** 'off': the view is not turned on (404); 'offline': the monitor cannot be reached */
export type NetStatus = 'loading' | 'ok' | 'offline' | 'off';

export interface NetSample {
  at: number;
  rxBps: number | null;
  txBps: number | null;
}

/**
 * Runs `load` now and then `intervalMs` after it ends, only while the document is visible.
 * A rejection doubles the wait (up to MAX_BACKOFF_MS, never under the interval).
 * @param load - Loader that rejects on failure
 * @param intervalMs - Wait after a success
 * @param enabled - False stops everything
 */
export const useBackoffPolling = (
  load: () => Promise<void>,
  intervalMs: number,
  enabled: boolean,
): void => {
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    let running = false;
    let stopped = false;
    const clear = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const hidden = (): boolean => document.visibilityState === 'hidden';
    const tick = async (): Promise<void> => {
      clear();
      if (running || stopped || hidden()) {
        return;
      }
      running = true;
      try {
        await loadRef.current();
        failures = 0;
      } catch {
        failures += 1;
      }
      running = false;
      if (!stopped && !hidden()) {
        clear();
        const wait = Math.min(intervalMs * 2 ** failures, Math.max(MAX_BACKOFF_MS, intervalMs));
        timer = setTimeout(() => void tick(), wait);
      }
    };
    const onVisibility = (): void => {
      if (hidden()) {
        clear();
      } else {
        void tick();
      }
    };
    void tick();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      clear();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, intervalMs]);
};

export interface HomeNetwork {
  status: NetStatus;
  live: NetLive | null;
  samples: NetSample[];
  summary: NetSummary | null;
  devices: NetDevice[] | null;
  /** Full view only */
  events: NetEvent[] | null;
  day: NetStability | null;
  week: NetStability | null;
  wan: NetTimeseries | null;
  latency: NetTimeseries | null;
}

/**
 * Network data.
 * @param detail - Also load events, stability and the 24 h series (the full view)
 * @returns The latest of each feed
 */
export const useHomeNetwork = (detail: boolean): HomeNetwork => {
  const [status, setStatus] = useState<NetStatus>('loading');
  const [live, setLive] = useState<NetLive | null>(null);
  const [samples, setSamples] = useState<NetSample[]>([]);
  const [summary, setSummary] = useState<NetSummary | null>(null);
  const [devices, setDevices] = useState<NetDevice[] | null>(null);
  const [events, setEvents] = useState<NetEvent[] | null>(null);
  const [day, setDay] = useState<NetStability | null>(null);
  const [week, setWeek] = useState<NetStability | null>(null);
  const [wan, setWan] = useState<NetTimeseries | null>(null);
  const [latency, setLatency] = useState<NetTimeseries | null>(null);
  const on = status !== 'off';

  const loadLive = useCallback(async (): Promise<void> => {
    try {
      const next = await backendApiClient.homeNetworkLive();
      const at = Date.parse(next.generatedAt ?? '') || Date.now();
      setLive(next);
      setStatus('ok');
      setSamples((all) =>
        all.length > 0 && all[all.length - 1].at >= at
          ? all
          : [...all, { at, rxBps: next.wan.rxBps, txBps: next.wan.txBps }].slice(-MAX_SAMPLES),
      );
    } catch (err) {
      const httpStatus = err instanceof ApiRequestError ? err.status : 0;
      logger.warn(
        { context: 'Contacts/home/network', metadata: { status: httpStatus } },
        'Network live failed',
      );
      setStatus(httpStatus === 404 ? 'off' : 'offline');
      throw err;
    }
  }, []);

  useBackoffPolling(loadLive, LIVE_POLL_MS, on);
  // The other feeds keep their last value on failure; the live feed says the monitor is offline
  useBackoffPolling(
    async () => setSummary(await backendApiClient.homeNetworkSummary()),
    EVENTS_POLL_MS,
    on,
  );
  useBackoffPolling(
    async () => setDevices(await backendApiClient.homeNetworkDevices()),
    SLOW_POLL_MS,
    on,
  );
  useBackoffPolling(
    async () => setEvents(await backendApiClient.homeNetworkEvents(100)),
    EVENTS_POLL_MS,
    on && detail,
  );
  useBackoffPolling(
    async () => {
      const [d, w] = await Promise.all([
        backendApiClient.homeNetworkStability(24),
        backendApiClient.homeNetworkStability(168),
      ]);
      setDay(d);
      setWeek(w);
    },
    SLOW_POLL_MS,
    on && detail,
  );
  useBackoffPolling(
    async () => {
      const [w, l] = await Promise.all([
        backendApiClient.homeNetworkTimeseries('wan', 24),
        backendApiClient.homeNetworkTimeseries('latency', 24),
      ]);
      setWan(w);
      setLatency(l);
    },
    SLOW_POLL_MS,
    on && detail,
  );

  return { status, live, samples, summary, devices, events, day, week, wan, latency };
};
