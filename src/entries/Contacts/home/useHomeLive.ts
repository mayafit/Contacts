/**
 * @fileoverview The live stream of the Home tab (AD-59 rule 6): one EventSource on
 * /api/home/v2/live. It runs only while the tab is visible and the page is mounted. When it
 * errors, closes, or the browser refuses it (a 429 closes an EventSource), the hook reports
 * "polling" so the caller polls /state every 10 s, and it tries the stream again later.
 * @module Contacts/home/useHomeLive
 */

import { useEffect, useRef, useState } from 'react';
import { logger } from '../../../shared/logger';
import type { LiveEntityEvent } from './types';

/** How the tab is being kept up to date */
export type LiveMode = 'connecting' | 'live' | 'polling';

/** The stream is tried again this long after it failed, growing to the cap */
export const RETRY_MS = [5000, 15000, 30000];

/** What the caller supplies */
export interface LiveHandlers {
  /** Address of the stream */
  url: string;
  /** An `entity` event: patch that entity in place */
  onEntity: (e: LiveEntityEvent) => void;
  /** A `refresh` event, or the stream coming back: fetch /state again */
  onRefresh: () => void;
  /** False keeps the stream closed (Home is not available to this user) */
  enabled?: boolean;
}

/**
 * Parses an event's data.
 * @param raw - The data text
 * @returns The object, or null when it is not a JSON object
 */
const parse = (raw: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(raw);
    return v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * Keeps one live stream open while the document is visible.
 * @param handlers - Address and callbacks (read through a ref, so they may change freely)
 * @returns The mode: live while the stream is open, polling when the caller should poll
 */
export const useHomeLive = (handlers: LiveHandlers): LiveMode => {
  const [mode, setMode] = useState<LiveMode>(() =>
    typeof EventSource === 'undefined' ? 'polling' : 'connecting',
  );
  const ref = useRef(handlers);
  ref.current = handlers;
  const enabled = handlers.enabled !== false;

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    if (typeof EventSource === 'undefined') {
      setMode('polling');
      return undefined;
    }
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    let opened = 0;

    const close = (): void => {
      if (source) {
        source.close();
        source = null;
      }
      if (retry !== null) {
        clearTimeout(retry);
        retry = null;
      }
    };

    const fail = (): void => {
      if (source) {
        source.close();
        source = null;
      }
      setMode('polling');
      const wait = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];
      failures += 1;
      retry = setTimeout(open, wait);
    };

    function open(): void {
      close();
      if (document.visibilityState === 'hidden') {
        return;
      }
      setMode((m) => (m === 'live' || m === 'polling' ? m : 'connecting'));
      let es: EventSource;
      try {
        es = new EventSource(ref.current.url, { withCredentials: true });
      } catch (err) {
        logger.warn({ context: 'Contacts/home', metadata: { err } }, 'Live stream not opened');
        fail();
        return;
      }
      source = es;
      es.addEventListener('hello', () => {
        failures = 0;
        setMode('live');
        opened += 1;
        // The first hello needs nothing (the page is fetching /state anyway); after that
        // something may have been missed
        if (opened > 1) {
          ref.current.onRefresh();
        }
      });
      es.addEventListener('status', () => {
        // The server's own link to Home Assistant may be down; /state says what is known
        ref.current.onRefresh();
      });
      es.addEventListener('entity', (ev) => {
        const data = parse((ev as MessageEvent<string>).data);
        if (data && typeof data.entityId === 'string' && typeof data.state === 'string') {
          ref.current.onEntity(data as unknown as LiveEntityEvent);
        }
      });
      es.addEventListener('refresh', () => ref.current.onRefresh());
      es.onerror = () => {
        // A closed stream is final (a refusal, a 429, a signed-out session); a connecting
        // one would be retried by the browser, but the page polls meanwhile either way
        if (es.readyState === 2) {
          fail();
        } else {
          setMode('polling');
        }
      };
    }

    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        close();
      } else {
        failures = 0;
        open();
        ref.current.onRefresh();
      }
    };

    open();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      close();
    };
  }, [enabled]);

  return mode;
};
