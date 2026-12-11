/**
 * @fileoverview The Owner's language and light/dark choice for the Home tab, remembered in
 * this browser, and a clock that ticks only while something counts down.
 * @module Contacts/home/useHomeUi
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { browserLang, dirOf, translator, type HomeLang, type Translate } from './strings';

/** Light or dark */
export type HomeTheme = 'light' | 'dark';

const LANG_KEY = 'echo-home-lang';
const THEME_KEY = 'echo-home-theme';

const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string): void => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not kept in this browser; the choice still holds until the page closes
  }
};

/**
 * The theme the system prefers.
 * @returns "dark" when the system asks for it; the app's own look is dark, so that is the default
 */
const systemTheme = (): HomeTheme =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';

/** What the hook returns */
export interface HomeUi {
  lang: HomeLang;
  dir: 'rtl' | 'ltr';
  theme: HomeTheme;
  t: Translate;
  toggleLang: () => void;
  toggleTheme: () => void;
}

/**
 * Language, direction, theme and the translate function of the tab.
 * @returns The Owner's choices, else the browser's language and the system's theme
 */
export const useHomeUi = (): HomeUi => {
  const [lang, setLang] = useState<HomeLang>(() => (read(LANG_KEY) === 'he' ? 'he' : read(LANG_KEY) === 'en' ? 'en' : browserLang()));
  const [theme, setTheme] = useState<HomeTheme>(() =>
    read(THEME_KEY) === 'light' ? 'light' : read(THEME_KEY) === 'dark' ? 'dark' : systemTheme(),
  );
  const t = useMemo(() => translator(lang), [lang]);
  const toggleLang = useCallback(() => {
    setLang((l) => {
      const next = l === 'he' ? 'en' : 'he';
      write(LANG_KEY, next);
      return next;
    });
  }, []);
  const toggleTheme = useCallback(() => {
    setTheme((m) => {
      const next = m === 'dark' ? 'light' : 'dark';
      write(THEME_KEY, next);
      return next;
    });
  }, []);
  return { lang, dir: dirOf(lang), theme, t, toggleLang, toggleTheme };
};

/**
 * The time now in milliseconds, updated every second while `active`.
 * @param active - False stops the timer (nothing is counting down)
 * @returns Client clock (ms)
 */
export const useNow = (active: boolean): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
};

/**
 * Whether the main pointer is fine (a mouse), so tiles may be dragged to reorder them.
 * @returns True on desktop; false on a phone or when it cannot be told
 */
export const useFinePointer = (): boolean => {
  const query = '(pointer: fine)';
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [fine, setFine] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mq = window.matchMedia(query);
    const on = () => setFine(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return fine;
};
