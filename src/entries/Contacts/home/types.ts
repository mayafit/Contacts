/**
 * @fileoverview Types of the Echo Home API v2 (Epic 23, stories 23.16 to 23.18) and of the
 * v1 activity and health endpoints that the tab still reads.
 * @module Contacts/home/types
 */

/** Home Assistant's `entity_category`: configuration and diagnostic entities are details only */
export type HomeEntityCategory = 'config' | 'diagnostic' | null;

/** One entity of a device as /state returns it */
export interface HomeEntity {
  entityId: string;
  name: string;
  /** The part of the entity id before the dot: switch, media_player, sensor ... */
  domain: string;
  /** Home Assistant state string: on, off, unavailable, playing, a number for a sensor ... */
  state: string;
  available: boolean;
  lastChanged?: string | null;
  category: HomeEntityCategory;
  /** True when no action is allowed on it */
  readOnly: boolean;
  /** The authority on which controls to show */
  actions: string[];
  /** Allow-listed attributes of the domain (volume_level, min_temp, battery_level ...) */
  attributes: Record<string, unknown>;
  /** Path under /api/home/v2/ for artwork, never a Home Assistant link */
  picture?: string | null;
  /** A Dreame vacuum's sensors and map camera: the integration's key (cleaning_progress, map); absent elsewhere */
  key?: string | null;
}

/** Countdown to the automatic switch-off of a Switcher device (only while it is on) */
export interface HomeAutoOff {
  /** When the device switches itself off (ISO 8601) */
  at: string;
  /** Seconds left when the server answered */
  secondsLeft: number;
  /** Client clock (ms) at which it ends: set when the answer arrives, so the countdown ignores clock skew */
  deadlineMs?: number;
}

/** One device (possibly several Home Assistant devices merged by the Owner) */
export interface HomeDevice {
  /** Home Assistant device id of the first merged device */
  id: string;
  name: string;
  room: string;
  /** The domain that leads: climate, vacuum, media_player, light, fan, switch, remote, sensor */
  kind: string;
  order: number;
  hidden: boolean;
  controlEnabled: boolean;
  available: boolean;
  manufacturer?: string | null;
  model?: string | null;
  primaryEntityId?: string | null;
  autoOff?: HomeAutoOff | null;
  /** The Home Assistant device ids the Owner's choices are keyed by */
  sourceDeviceIds: string[];
  /** Primary first, details last */
  entities: HomeEntity[];
}

/** A room and its devices in display order */
export interface HomeRoom {
  name: string;
  deviceIds: string[];
}

/** Weather, sun, internet and backup: what belongs to no device */
export interface HomeWhole {
  weather?: {
    entityId: string;
    condition: string;
    temperature?: number | null;
    temperatureUnit?: string | null;
    humidity?: number | null;
  } | null;
  sun?: { state?: string | null; nextRising?: string | null; nextSetting?: string | null } | null;
  internet?: { entityId: string; online: boolean | null } | null;
  backup?: {
    state?: string | null;
    lastSuccessfulAt?: string | null;
    nextScheduledAt?: string | null;
  } | null;
}

/** GET /api/home/v2/state */
export interface HomeStateV2 {
  fetchedAt: string;
  rooms: HomeRoom[];
  devices: HomeDevice[];
  hiddenDevices?: HomeDevice[];
  home: HomeWhole;
}

/** GET /api/home/v2/history/{entityId} */
export interface HomeHistory {
  entityId: string;
  points: { at: string; state: string }[];
}

/** The Owner's choices for one Home Assistant device */
export interface HomeDevicePref {
  name?: string;
  room?: string;
  hidden?: boolean;
  order?: number;
  controlEnabled?: boolean;
  mergeGroup?: string;
}

/** GET and PUT /api/home/v2/prefs (PUT replaces the whole document) */
export interface HomePrefsDoc {
  version: 1;
  devices: Record<string, HomeDevicePref>;
}

/** Body of an action; the fence rejects any other field */
export interface HomeActionBody {
  minutes?: number;
  brightness?: number;
  rgb_color?: number[];
  percentage?: number;
  volume?: number;
  muted?: boolean;
  source?: string;
  command?: string;
  mode?: string;
  temperature?: number;
  segments?: number[];
}

/** Server-Sent Event `entity` of /live */
export interface LiveEntityEvent {
  deviceId: string;
  entityId: string;
  state: string;
  available: boolean;
  lastChanged?: string | null;
  attributes?: Record<string, unknown>;
  picture?: string | null;
  autoOff?: HomeAutoOff | null;
}

/** Who did something (v1 activity feed) */
export type HomeActorKind = 'owner' | 'ai' | 'echo' | 'automation' | 'device' | 'unknown';

/** One logbook entry (v1 feed) */
export interface HomeActivityEntry {
  when: string;
  deviceId: string;
  label: string;
  state: string;
  message: string;
  actor: { kind: HomeActorKind; name: string };
}

/** GET /api/home/activity (v1, unchanged) */
export interface HomeActivity {
  entries: HomeActivityEntry[];
}

/** GET /api/home/health (v1) */
export interface HomeHealth {
  reachable: boolean;
  version?: string | null;
  lastBackupAt?: string | null;
  checkedAt?: string;
  /** "refused" when Home Assistant rejected Echo's token */
  homeAssistantAuth?: 'refused' | null;
}
