/**
 * @fileoverview Runs a loader on an interval, only while the tab is visible
 * @module Contacts/home/usePolling
 */

import { useCallback, useEffect, useRef } from 'react';

/**
 * Calls `load` now and then every `intervalMs`, but only while the document is
 * visible (Page Visibility API). Hidden: the timer stops; shown again: it loads
 * at once and resumes. Unmounting stops everything. A call never starts while
 * the previous one is still running.
 * @param load - Loader; rejections are the loader's own business
 * @param intervalMs - Milliseconds between calls
 * @param enabled - False pauses everything (the live stream is carrying the updates)
 * @returns A function that loads again now (e.g. for a retry button)
 */
export const usePolling = (
  load: () => Promise<void>,
  intervalMs: number,
  enabled = true,
): (() => void) => {
  const loadRef = useRef(load);
  loadRef.current = load;
  const running = useRef(false);

  const run = useCallback(() => {
    if (running.current) {
      return;
    }
    running.current = true;
    void loadRef.current().finally(() => {
      running.current = false;
    });
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = (): void => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const start = (): void => {
      stop();
      run();
      timer = setInterval(run, intervalMs);
    };
    const onVisibility = (): void => {
      if (!enabled || document.visibilityState === 'hidden') {
        stop();
      } else {
        start();
      }
    };

    if (enabled && document.visibilityState !== 'hidden') {
      start();
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [enabled, intervalMs, run]);

  return run;
};
