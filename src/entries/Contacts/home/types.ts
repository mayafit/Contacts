/**
 * @fileoverview Types of the Echo Home API (Epic 23, stories 23.13 / 23.14)
 * @module Contacts/home/types
 */

/** Kind of a catalogued device */
export type HomeDeviceKind = 'switch' | 'media_player' | 'climate' | 'appliance';

/** Countdown to the automatic switch-off (only for devices that have one, and only when on) */
export interface HomeAutoOff {
  /** When the device switches itself off (ISO 8601) */
  at: string;
  /** Seconds left when the server answered */
  secondsLeft: number;
}

/** One device as returned by /state and by an action */
export interface HomeDevice {
  /** Catalog id (slug), never the Home Assistant entity id */
  id: string;
  label: string;
  room: string;
  kind: HomeDeviceKind;
  /** Home Assistant state string: on, off, unavailable, unknown, playing ... */
  state: string;
  available: boolean;
  lastChanged?: string;
  autoOff?: HomeAutoOff | null;
  /** Small allow-listed subset per kind */
  attributes?: Record<string, unknown>;
  /** Action names Echo allows for this kind */
  actions: string[];
}

/** GET /api/home/state */
export interface HomeState {
  fetchedAt: string;
  devices: HomeDevice[];
}

/** Who did something */
export type HomeActorKind = 'owner' | 'ai' | 'echo' | 'automation' | 'device' | 'unknown';

/** One logbook entry */
export interface HomeActivityEntry {
  when: string;
  deviceId: string;
  label: string;
  state: string;
  message: string;
  actor: { kind: HomeActorKind; name: string };
}

/** GET /api/home/activity */
export interface HomeActivity {
  entries: HomeActivityEntry[];
}

/** GET /api/home/health */
export interface HomeHealth {
  reachable: boolean;
  version?: string | null;
  lastBackupAt?: string | null;
  checkedAt?: string;
}

/** Optional parameters of an action */
export interface HomeActionBody {
  minutes?: number;
  volume?: number;
  source?: string;
  mode?: string;
  temperature?: number;
}
