/**
 * @fileoverview Test data for the Home tab: the Owner's real devices (the same canned data
 * the mock API serves), as the v2 state the API returns.
 * @module Contacts/home/__tests__/fixtures
 */

import type { HomeActivityEntry, HomeDevice, HomeEntity, HomePrefsDoc, HomeStateV2 } from '../types';
import { stampState } from '../model';

// The canned data is plain CommonJS shared with scripts/home-mock-api.js
// eslint-disable-next-line @typescript-eslint/no-var-requires
const data = require('../../../../../scripts/home-mock/data');

/** Control on for these Home Assistant devices, as the Owner would have turned it on */
export const CONTROLLED = ['dev-samsung-tv', 'dev-partner-1', 'dev-switcher', 'dev-vacuum', 'dev-tcl-tv'];

/**
 * The Owner's choices with control on for the given devices.
 * @param ids - Home Assistant device ids
 * @returns Prefs document
 */
export const prefsWithControl = (ids: string[] = CONTROLLED): HomePrefsDoc => ({
  version: 1,
  devices: {
    ...Object.fromEntries(ids.map((id) => [id, { controlEnabled: true }])),
    // The Owner named the Switcher "Water heater"
    'dev-switcher': { controlEnabled: ids.includes('dev-switcher'), name: 'Water heater' },
  },
});

/**
 * The v2 state of the canned home.
 * @param opts.prefs - The Owner's choices (control on for CONTROLLED by default)
 * @param opts.now - Current time (ms)
 * @param opts.includeHidden - Also list hidden devices
 * @param opts.edit - Changes the raw devices before the state is built
 * @param opts.heaterOnMinutes - The heater is on with this many minutes left
 * @returns State with countdowns stamped
 */
export const makeState = (
  opts: {
    prefs?: HomePrefsDoc;
    now?: number;
    includeHidden?: boolean;
    edit?: (raw: any[]) => void;
    heaterOnMinutes?: number;
  } = {},
): HomeStateV2 => {
  const now = opts.now ?? Date.now();
  const raw = data.RAW_DEVICES();
  if (opts.heaterOnMinutes !== undefined) {
    const heater = raw.flatMap((d: any) => d.entities).find((e: any) => e.entityId === 'switch.water_heater');
    heater.state = 'on';
  }
  opts.edit?.(raw);
  const ends = opts.heaterOnMinutes !== undefined ? { 'switch.water_heater': now + opts.heaterOnMinutes * 60000 } : {};
  return stampState(
    data.buildState(raw, opts.prefs ?? prefsWithControl(), now, opts.includeHidden ?? false, ends) as HomeStateV2,
    now,
  );
};

/**
 * One device of a state.
 * @param s - The state
 * @param id - Device id
 * @returns The device
 */
export const device = (s: HomeStateV2, id: string): HomeDevice => {
  const d = s.devices.find((x) => x.id === id) ?? s.hiddenDevices?.find((x) => x.id === id);
  if (!d) {
    throw new Error(`no device ${id}`);
  }
  return d;
};

/**
 * One entity of a state.
 * @param s - The state
 * @param entityId - Entity id
 * @returns The entity
 */
export const entityOf = (s: HomeStateV2, entityId: string): HomeEntity => {
  const e = s.devices.flatMap((d) => d.entities).find((x) => x.entityId === entityId);
  if (!e) {
    throw new Error(`no entity ${entityId}`);
  }
  return e;
};

/**
 * A state with one entity changed.
 * @param s - The state
 * @param entityId - Entity id
 * @param patch - Fields to change
 * @returns A new state
 */
export const withEntity = (s: HomeStateV2, entityId: string, patch: Partial<HomeEntity>): HomeStateV2 => ({
  ...s,
  devices: s.devices.map((d) => ({
    ...d,
    entities: d.entities.map((e) => (e.entityId === entityId ? { ...e, ...patch } : e)),
  })),
});

/**
 * A v1 activity entry.
 * @param min - Minutes ago
 * @param label - Device label
 * @param state - on or off
 * @param now - Current time (ms)
 * @param kind - Actor kind
 * @returns Entry
 */
export const entry = (
  min: number,
  label: string,
  state: string,
  now: number,
  kind: HomeActivityEntry['actor']['kind'] = 'owner',
): HomeActivityEntry => ({
  when: new Date(now - min * 60000).toISOString(),
  deviceId: label.toLowerCase().replace(/\s+/g, '-'),
  label,
  state,
  message: state === 'on' ? 'turned on' : 'turned off',
  actor: { kind, name: kind },
});
