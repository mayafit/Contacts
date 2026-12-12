/**
 * @fileoverview The robot vacuum panel's logic (Epic 23, story 23.22), kept free of React so it
 * can be tested: which readings a Dreame device offers (the server sends the vacuum, a fixed list
 * of sensors and the live map), whether it is cleaning, the base station's ok or warn chips, the
 * progress to show, the room selection and its order, and when the map refreshes.
 * @module Contacts/home/vacuum
 */

import { numAttr, strAttr } from './model';
import type { HomeActionBody, HomeDevice, HomeEntity } from './types';

/** The sensors the panel reads by key (the server keeps no other Dreame sensor) */
export const READING_KEYS = [
  'status',
  'task_status',
  'error',
  'battery_level',
  'charging_status',
  'current_room',
  'cleaning_progress',
  'cleaning_time',
  'cleaned_area',
  'drying_progress',
  'drying_left',
  'clean_water_tank_status',
  'dirty_water_tank_status',
  'detergent_status',
  'dust_bag_status',
  'auto_empty_status',
  'mop_pad',
  'self_wash_base_status',
  'drainage_status',
  'station_drainage_status',
  'hot_water_status',
  'charging_state',
] as const;

/** The translation key of the live map camera */
export const MAP_KEY = 'map';

/** The map is reloaded this often while the vacuum is cleaning or returning (matches the server's cache) */
export const MAP_REFRESH_MS = 15000;

/** The most rooms the fence accepts in one clean_segment call */
export const MAX_SEGMENTS = 10;

/** A room of the selected map */
export interface VacuumRoom {
  id: number;
  name: string;
  icon?: string;
}

/** Whether a base-station reading is fine or needs the Owner */
export type Tone = 'ok' | 'warn';

/** One chip of the base station block */
export interface BaseChip {
  /** Text key of its label */
  label: string;
  /** Home Assistant's value, or the water warning text */
  value: string;
  tone: Tone;
  /** Extra text after the value (the mop pad's humidity) */
  extra?: string;
}

/** The vacuum entity and the readings found for it */
export interface VacuumView {
  vacuum: HomeEntity;
  /** Sensors by translation key */
  sensors: Readonly<Record<string, HomeEntity>>;
  map: HomeEntity | undefined;
}

export const NO_ERROR = /^(none|no[ _]?error|ok|0)$/i;
const BAD =
  /\b(?:not installed|missing|errors?|faults?|full|empty|low|lack|lacking|blocked|stuck|abnormal|alarm|failed?|warning)\b/i;

/**
 * The vacuum, its listed sensors and its live map camera.
 * @param d - The device
 * @returns The view, or null when the device has no vacuum
 */
export const vacuumView = (d: HomeDevice): VacuumView | null => {
  const vacuum = d.entities.find((e) => e.domain === 'vacuum');
  if (!vacuum) {
    return null;
  }
  const sensors: Record<string, HomeEntity> = {};
  let map: HomeEntity | undefined;
  for (const e of d.entities) {
    if (e.domain === 'camera' && e.key === MAP_KEY) {
      map = e;
    } else if (
      (e.domain === 'sensor' || e.domain === 'binary_sensor') &&
      e.key &&
      (READING_KEYS as readonly string[]).includes(e.key)
    ) {
      sensors[e.key] = e;
    }
  }
  return { vacuum, sensors, map };
};

/**
 * Whether the sheet's generic lists must skip an entity because the vacuum panel shows it.
 * @param d - The device
 * @param e - The entity
 * @returns True for a vacuum device's listed sensors and its map camera
 */
export const isPanelEntity = (d: HomeDevice, e: HomeEntity): boolean => {
  if (!d.entities.some((x) => x.domain === 'vacuum')) {
    return false;
  }
  return (
    (e.domain === 'camera' && e.key === MAP_KEY) ||
    ((e.domain === 'sensor' || e.domain === 'binary_sensor') &&
      !!e.key &&
      (READING_KEYS as readonly string[]).includes(e.key))
  );
};

/**
 * A sensor's state when it has one.
 * @param v - The view
 * @param key - Sensor key
 * @returns The state text, or undefined when the sensor is missing or unavailable
 */
export const sensorText = (v: VacuumView, key: string): string | undefined => {
  const e = v.sensors[key];
  return e && e.available && e.state.trim() !== '' ? e.state : undefined;
};

/**
 * A sensor's number when it has one.
 * @param v - The view
 * @param key - Sensor key
 * @returns The finite number, or undefined
 */
export const sensorNumber = (v: VacuumView, key: string): number | undefined => {
  const text = sensorText(v, key);
  if (text === undefined) {
    return undefined;
  }
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Home Assistant's snake_case or spaced value as a lookup key.
 * @param value - A state such as "Not installed" or "charging_completed"
 * @returns Lower case with underscores
 */
export const stateKey = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

/** Whether a vacuum state means it is moving about */
const isActiveState = (state: string): boolean => state === 'cleaning' || state === 'returning';

/**
 * The battery in percent: the battery sensor, else the vacuum's own attribute.
 * @param v - The view
 * @returns 0 to 100, or undefined when neither is reported
 */
export const batteryOf = (v: VacuumView): number | undefined =>
  sensorNumber(v, 'battery_level') ?? numAttr(v.vacuum, 'battery_level');

/**
 * The error text, or null when there is none.
 * @param v - The view
 * @returns The error as Home Assistant words it
 */
export const errorText = (v: VacuumView): string | null => {
  const sensor = sensorText(v, 'error');
  const attr = strAttr(v.vacuum, 'error');
  const text =
    (sensor !== undefined && !NO_ERROR.test(stateKey(sensor)) ? sensor : undefined) ??
    (attr !== undefined && !NO_ERROR.test(attr.trim()) ? attr : undefined);
  if (text !== undefined) {
    return text;
  }
  return v.vacuum.state === 'error' || v.vacuum.attributes.has_error === true ? '' : null;
};

/**
 * Whether the vacuum is cleaning (a whole-home clean, a room clean or a zone clean).
 * @param v - The view
 * @returns True while it cleans
 */
export const isCleaning = (v: VacuumView): boolean =>
  v.vacuum.state === 'cleaning' ||
  v.vacuum.attributes.segment_cleaning === true ||
  v.vacuum.attributes.zone_cleaning === true;

/**
 * Whether the vacuum is on its way back to the base.
 * @param v - The view
 * @returns True when returning, or returning to wash
 */
export const isReturning = (v: VacuumView): boolean =>
  v.vacuum.state === 'returning' || v.vacuum.attributes.returning_to_wash === true;

/**
 * Whether the live map should reload every few seconds.
 * @param v - The view
 * @returns True while the vacuum is cleaning or returning
 */
export const mapIsLive = (v: VacuumView): boolean =>
  isActiveState(v.vacuum.state) || isCleaning(v) || isReturning(v);

/**
 * How often to reload the map.
 * @param live - Whether the vacuum is cleaning or returning, and the sheet is open
 * @returns Milliseconds, or null for "load once"
 */
export const mapRefreshMs = (live: boolean): number | null => (live ? MAP_REFRESH_MS : null);

/** What the header and the progress block show */
export interface Progress {
  cleaning: boolean;
  returning: boolean;
  washing: boolean;
  drying: boolean;
  /** Cleaning progress in percent, 0 to 100 */
  percent?: number;
  areaM2?: number;
  minutes?: number;
  dryingPercent?: number;
  dryingMinutesLeft?: number;
}

const clampPercent = (n: number): number => Math.min(100, Math.max(0, Math.round(n)));

/**
 * The progress to show: a progress bar and its numbers only while cleaning, the drying
 * numbers only while washing or drying.
 * @param v - The view
 * @returns The facts; numbers are left out when the vacuum does not report them
 */
export const progressOf = (v: VacuumView): Progress => {
  const cleaning = isCleaning(v);
  const returning = isReturning(v);
  const washing = v.vacuum.attributes.washing === true;
  const drying = v.vacuum.attributes.drying === true;
  const out: Progress = { cleaning, returning, washing, drying };
  const percent = sensorNumber(v, 'cleaning_progress');
  if ((cleaning || returning) && percent !== undefined) {
    out.percent = clampPercent(percent);
  }
  if (cleaning || returning) {
    const area = sensorNumber(v, 'cleaned_area') ?? numAttr(v.vacuum, 'cleaned_area');
    const minutes = sensorNumber(v, 'cleaning_time') ?? numAttr(v.vacuum, 'cleaning_time');
    if (area !== undefined) {
      out.areaM2 = Math.round(area * 10) / 10;
    }
    if (minutes !== undefined) {
      out.minutes = Math.round(minutes);
    }
  }
  if (washing || drying) {
    const dp = sensorNumber(v, 'drying_progress');
    const left = sensorNumber(v, 'drying_left');
    if (dp !== undefined) {
      out.dryingPercent = clampPercent(dp);
    }
    if (left !== undefined) {
      out.dryingMinutesLeft = Math.max(0, Math.round(left));
    }
  }
  return out;
};

/**
 * The rooms of the selected map, as the server passes them.
 * @param e - The vacuum entity
 * @returns Rooms with a whole-number id and a name
 */
export const roomsOf = (e: HomeEntity): VacuumRoom[] => {
  const raw = e.attributes.rooms;
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: VacuumRoom[] = [];
  for (const r of raw) {
    if (r && typeof r === 'object') {
      const { id, name, icon } = r as Record<string, unknown>;
      if (typeof id === 'number' && Number.isInteger(id)) {
        out.push({
          id,
          name: typeof name === 'string' && name !== '' ? name : `#${id}`,
          ...(typeof icon === 'string' ? { icon } : {}),
        });
      }
    }
  }
  return out;
};

/**
 * The room the vacuum is in: the current-room sensor, else the room of its current segment.
 * @param v - The view
 * @returns The name, or undefined
 */
export const currentRoom = (v: VacuumView): string | undefined => {
  const sensor = sensorText(v, 'current_room');
  if (sensor !== undefined) {
    return sensor;
  }
  const seg = numAttr(v.vacuum, 'current_segment');
  return seg === undefined ? undefined : roomsOf(v.vacuum).find((r) => r.id === seg)?.name;
};

/**
 * Selects or unselects a room. A new room goes last, so the order is the order the Owner picked.
 * @param selected - Room ids chosen so far
 * @param id - The room tapped
 * @returns A new list; the room removed when it was in the list; unchanged at the limit
 */
export const toggleRoom = (selected: readonly number[], id: number): number[] => {
  if (selected.includes(id)) {
    return selected.filter((x) => x !== id);
  }
  return selected.length >= MAX_SEGMENTS ? [...selected] : [...selected, id];
};

/**
 * Drops chosen rooms that the vacuum no longer reports (another map was selected).
 * @param selected - Room ids chosen
 * @param rooms - Rooms of the selected map
 * @returns The ids still on the map, in the same order
 */
export const pruneSelection = (
  selected: readonly number[],
  rooms: readonly VacuumRoom[],
): number[] => selected.filter((id) => rooms.some((r) => r.id === id));

/**
 * The body of the clean_segment action.
 * @param selected - Room ids in the order picked
 * @returns The body, or null when no room is chosen
 */
export const cleanBody = (selected: readonly number[]): HomeActionBody | null =>
  selected.length === 0 ? null : { segments: [...selected] };

/**
 * Whether a base-station value needs the Owner.
 * @param value - Home Assistant's value
 * @returns True for not installed, missing, empty, low, full and error-like values
 */
export const isWarnValue = (value: string): boolean => BAD.test(stateKey(value).replace(/_/g, ' '));

/** The base station's sensors in display order: [sensor key, label key] */
const BASE: readonly (readonly [string, string])[] = [
  ['clean_water_tank_status', 'v_clean_tank'],
  ['dirty_water_tank_status', 'v_dirty_tank'],
  ['detergent_status', 'v_detergent'],
  ['dust_bag_status', 'v_dust_bag'],
  ['auto_empty_status', 'v_auto_empty'],
  ['mop_pad', 'v_mop_pad'],
  ['self_wash_base_status', 'v_wash_base'],
  ['drainage_status', 'v_drainage'],
  ['station_drainage_status', 'v_station_drainage'],
  ['hot_water_status', 'v_hot_water'],
];

/**
 * The base station chips. The base station reports tanks as installed or not and gives a
 * water warning; it has no water level, so no level is shown. A chip is warn when the part is
 * not installed, the value is an error-like one, or the vacuum's water warning is set.
 * @param v - The view
 * @returns The chips; sensors that are missing or unavailable are left out
 */
export const baseChips = (v: VacuumView): BaseChip[] => {
  const chips: BaseChip[] = [];
  for (const [key, label] of BASE) {
    const value = sensorText(v, key);
    if (value !== undefined) {
      const chip: BaseChip = { label, value, tone: isWarnValue(value) ? 'warn' : 'ok' };
      if (key === 'mop_pad') {
        const humidity = strAttr(v.vacuum, 'mop_pad_humidity');
        if (humidity !== undefined) {
          chip.extra = humidity;
        }
      }
      chips.push(chip);
    }
  }
  const warning = strAttr(v.vacuum, 'low_water_warning');
  if (warning !== undefined && !/^(no[ _]?warning|none)$/i.test(warning.trim())) {
    chips.push({ label: 'v_water_warning', value: warning, tone: 'warn' });
  }
  return chips;
};

/** What a tile shows for a vacuum beyond the plain state */
export type TileFacts =
  | { kind: 'error'; error: string }
  | { kind: 'cleaning'; percent?: number; room?: string }
  | { kind: 'plain'; battery?: number };

/**
 * What the tile line says: the error, or the progress and room while cleaning. Anything else
 * (docked, paused, idle, returning) keeps the plain state line with the battery.
 * @param d - The device
 * @returns The facts
 */
export const tileFacts = (d: HomeDevice): TileFacts => {
  const v = vacuumView(d);
  if (!v) {
    return { kind: 'plain' };
  }
  const battery = batteryOf(v);
  const error = errorText(v);
  if (error !== null) {
    return { kind: 'error', error };
  }
  if (v.vacuum.state === 'cleaning' || isCleaning(v)) {
    const percent = progressOf(v).percent;
    const room = currentRoom(v);
    return {
      kind: 'cleaning',
      ...(percent !== undefined ? { percent } : {}),
      ...(room !== undefined ? { room } : {}),
    };
  }
  return battery !== undefined ? { kind: 'plain', battery } : { kind: 'plain' };
};
