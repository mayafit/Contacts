/**
 * @fileoverview Texts of the Home area in Hebrew (FR-04) and English. The app has no
 * wider i18n library yet, so Home keeps its own small dictionary; the language
 * follows the browser, Hebrew when it is Hebrew.
 * @module Contacts/home/strings
 */

/** Every text on the Home page */
export interface HomeStrings {
  devices: string;
  activity: string;
  aiAccess: string;
  health: string;
  loading: string;
  noDevices: string;
  noActivity: string;
  noAiActivity: string;
  unreachableTitle: string;
  unreachableBody: string;
  retry: string;
  loadError: string;
  unavailable: string;
  on: string;
  off: string;
  turnOn: string;
  turnOff: string;
  onForMinutes: (m: number) => string;
  autoOffIn: (t: string) => string;
  volume: string;
  source: string;
  mode: string;
  temperature: string;
  lower: string;
  raise: string;
  readOnly: string;
  actionFailed: string;
  actionUnreachable: string;
  actionRejected: string;
  actors: Record<string, string>;
  aiNote: string;
  runbookCut: string;
  runbookRotate: string;
  runbookSetup: string;
  healthReachable: string;
  healthUnreachable: string;
  version: string;
  lastBackup: string;
  unknown: string;
  otherRoom: string;
}

const en: HomeStrings = {
  devices: 'Devices',
  activity: 'Activity, last 24 hours',
  aiAccess: 'AI access',
  health: 'Health',
  loading: 'Loading…',
  noDevices: 'No devices are set up.',
  noActivity: 'Nothing happened in the last 24 hours.',
  noAiActivity: 'The AI assistant did nothing in the last 24 hours.',
  unreachableTitle: 'Home Assistant is not reachable',
  unreachableBody: 'Devices cannot be read or changed right now. The rest of Echo is not affected.',
  retry: 'Try again',
  loadError: 'Could not load the devices.',
  unavailable: 'Unavailable',
  on: 'On',
  off: 'Off',
  turnOn: 'On',
  turnOff: 'Off',
  onForMinutes: (m) => `On for ${m} min`,
  autoOffIn: (t) => `Turns off in ${t}`,
  volume: 'Volume',
  source: 'Source',
  mode: 'Mode',
  temperature: 'Temperature',
  lower: 'Lower',
  raise: 'Raise',
  readOnly: 'Read only',
  actionFailed: 'Home Assistant rejected the action.',
  actionUnreachable: 'Home Assistant is not reachable.',
  actionRejected: 'That action is not allowed for this device.',
  actors: {
    owner: 'Owner',
    ai: 'AI',
    echo: 'Echo',
    automation: 'Automation',
    device: 'Device',
    unknown: 'Unknown',
  },
  aiNote:
    'Cutting AI access needs a Home Assistant admin; follow the runbook. There is no switch here.',
  runbookCut: 'Runbook: cut AI access',
  runbookRotate: 'Runbook: rotate tokens',
  runbookSetup: 'Setup runbook',
  healthReachable: 'Home Assistant is reachable',
  healthUnreachable: 'Home Assistant is not reachable',
  version: 'Version',
  lastBackup: 'Last backup',
  unknown: 'Unknown',
  otherRoom: 'Other',
};

const he: HomeStrings = {
  devices: 'מכשירים',
  activity: 'פעילות ב-24 השעות האחרונות',
  aiAccess: 'גישת AI',
  health: 'בריאות המערכת',
  loading: 'טוען…',
  noDevices: 'לא הוגדרו מכשירים.',
  noActivity: 'לא קרה דבר ב-24 השעות האחרונות.',
  noAiActivity: 'עוזר ה-AI לא עשה דבר ב-24 השעות האחרונות.',
  unreachableTitle: 'Home Assistant אינו זמין',
  unreachableBody: 'כרגע אי אפשר לקרוא או לשנות מכשירים. שאר Echo לא מושפע.',
  retry: 'נסה שוב',
  loadError: 'לא ניתן לטעון את המכשירים.',
  unavailable: 'לא זמין',
  on: 'פועל',
  off: 'כבוי',
  turnOn: 'הדלק',
  turnOff: 'כבה',
  onForMinutes: (m) => `הדלק ל-${m} דק׳`,
  autoOffIn: (t) => `יכבה בעוד ${t}`,
  volume: 'עוצמה',
  source: 'מקור',
  mode: 'מצב',
  temperature: 'טמפרטורה',
  lower: 'הורד',
  raise: 'הגבר',
  readOnly: 'לקריאה בלבד',
  actionFailed: 'Home Assistant דחה את הפעולה.',
  actionUnreachable: 'Home Assistant אינו זמין.',
  actionRejected: 'הפעולה אינה מותרת למכשיר הזה.',
  actors: {
    owner: 'בעלים',
    ai: 'AI',
    echo: 'Echo',
    automation: 'אוטומציה',
    device: 'מכשיר',
    unknown: 'לא ידוע',
  },
  aiNote: 'ניתוק גישת AI דורש מנהל Home Assistant; יש לפעול לפי המדריך. אין כאן מתג.',
  runbookCut: 'מדריך: ניתוק גישת AI',
  runbookRotate: 'מדריך: החלפת אסימונים',
  runbookSetup: 'מדריך התקנה',
  healthReachable: 'Home Assistant זמין',
  healthUnreachable: 'Home Assistant אינו זמין',
  version: 'גרסה',
  lastBackup: 'גיבוי אחרון',
  unknown: 'לא ידוע',
  otherRoom: 'אחר',
};

/**
 * The texts for the browser language.
 * @returns Hebrew when the browser language is Hebrew, English otherwise
 */
export const getHomeStrings = (): HomeStrings => {
  const lang = typeof navigator !== 'undefined' ? (navigator.language ?? '') : '';
  return /^(he|iw)\b/i.test(lang) ? he : en;
};

/**
 * Text direction matching the texts.
 * @returns "rtl" for Hebrew, "ltr" otherwise
 */
export const getHomeDir = (): 'rtl' | 'ltr' => (getHomeStrings() === he ? 'rtl' : 'ltr');

/** Runbook: cutting AI access and rotating tokens (story 23.6, AD-57) */
export const RUNBOOK_AI_URL =
  'https://github.com/mayafit/raspberry_deployment/blob/main/apps/home-assistant/README.md#8-ai-access-mcp-server-and-the-ai-assistant-user-story-236-ad-57';

/** Runbook: Home Assistant setup */
export const RUNBOOK_SETUP_URL =
  'https://github.com/mayafit/raspberry_deployment/blob/main/apps/home-assistant/README.md';
