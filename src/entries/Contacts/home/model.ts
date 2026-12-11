/**
 * @fileoverview Pure helpers over the v2 state: which entity leads, what is on, which
 * controls an entity's actions allow, the optimistic result of an action, and how a live
 * event patches the state. No React, no network.
 * @module Contacts/home/model
 */

import type {
  HomeActionBody,
  HomeAutoOff,
  HomeDevice,
  HomeEntity,
  HomeStateV2,
  LiveEntityEvent,
} from './types';

/** The most minutes the Switcher timer accepts (AD-58) */
export const MAX_TIMER_MINUTES = 90;
/** The timer picks of the heater's tile and sheet */
export const TIMER_PICKS = [15, 30, 45, 60, 90] as const;

const UNAVAILABLE = new Set(['unavailable', 'unknown']);

/**
 * The entity a tile acts on.
 * @param d - The device
 * @returns The primary entity, else the first that is not a detail, else undefined
 */
export const primaryEntity = (d: HomeDevice): HomeEntity | undefined =>
  d.entities.find((e) => e.entityId === d.primaryEntityId) ?? d.entities.find((e) => !e.category);

/**
 * Entities shown as controls and readings (not configuration or diagnostics).
 * @param d - The device
 * @returns Entities without a category
 */
export const mainEntities = (d: HomeDevice): HomeEntity[] => d.entities.filter((e) => !e.category);

/**
 * Configuration and diagnostic entities, shown only in the sheet's Details.
 * @param d - The device
 * @returns Entities with a category
 */
export const detailEntities = (d: HomeDevice): HomeEntity[] =>
  d.entities.filter((e) => !!e.category);

/**
 * Whether an entity offers an action.
 * @param e - The entity
 * @param name - The action name
 * @returns True when /state lists it
 */
export const can = (e: HomeEntity | undefined, name: string): boolean =>
  !!e && e.actions.includes(name);

/**
 * A number attribute.
 * @param e - The entity
 * @param name - Attribute name
 * @returns The finite number, or undefined
 */
export const numAttr = (e: HomeEntity, name: string): number | undefined => {
  const v = e.attributes[name];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
};

/**
 * A string attribute.
 * @param e - The entity
 * @param name - Attribute name
 * @returns The string, or undefined
 */
export const strAttr = (e: HomeEntity, name: string): string | undefined => {
  const v = e.attributes[name];
  return typeof v === 'string' && v !== '' ? v : undefined;
};

/**
 * A list-of-strings attribute (source_list, hvac_modes).
 * @param e - The entity
 * @param name - Attribute name
 * @returns The strings (empty when absent)
 */
export const listAttr = (e: HomeEntity, name: string): string[] => {
  const v = e.attributes[name];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
};

/**
 * The numeric reading of a sensor.
 * @param e - The entity
 * @returns The number, or undefined when the state is not numeric
 */
export const sensorValue = (e: HomeEntity): number | undefined => {
  if (e.domain !== 'sensor' || !e.available || e.state.trim() === '') {
    return undefined;
  }
  const n = Number(e.state);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Whether an entity is on in the sense of "something is running".
 * @param e - The entity
 * @returns True for an available switch, light or fan that is on, a media player that is
 * on, playing or paused, a climate entity that is not off and a vacuum that is cleaning
 */
export const entityIsOn = (e: HomeEntity): boolean => {
  if (!e.available) {
    return false;
  }
  switch (e.domain) {
    case 'switch':
    case 'light':
    case 'fan':
      return e.state === 'on';
    case 'media_player':
      return ['on', 'playing', 'paused', 'buffering'].includes(e.state);
    case 'climate':
      return e.state !== 'off';
    case 'vacuum':
      return ['cleaning', 'returning'].includes(e.state);
    default:
      return false;
  }
};

/**
 * Whether a device is on (any main entity is on). Remotes and sensors never count.
 * @param d - The device
 * @returns True when something of it is running
 */
export const deviceIsOn = (d: HomeDevice): boolean => mainEntities(d).some(entityIsOn);

/**
 * Whether the device is a Switcher-style water heater: it has a timer action or a countdown.
 * @param d - The device
 * @returns True for the heater
 */
export const isTimerSwitch = (d: HomeDevice): boolean =>
  !!d.autoOff || d.entities.some((e) => e.domain === 'switch' && can(e, 'turn_on_with_timer'));

/**
 * The tile's tap action for a device: what one tap does.
 * @param d - The device
 * @returns The entity and action, or null when the tile has no one-tap action (read-only,
 * unavailable, or a sensor)
 */
export const quickAction = (d: HomeDevice): { entity: HomeEntity; action: string } | null => {
  const e = primaryEntity(d);
  if (!e || !e.available || e.readOnly) {
    return null;
  }
  const on = entityIsOn(e);
  switch (e.domain) {
    case 'switch':
    case 'light':
    case 'fan':
    case 'climate':
      return can(e, on ? 'turn_off' : 'turn_on')
        ? { entity: e, action: on ? 'turn_off' : 'turn_on' }
        : null;
    case 'media_player':
      if (can(e, on ? 'turn_off' : 'turn_on')) {
        return { entity: e, action: on ? 'turn_off' : 'turn_on' };
      }
      return can(e, 'media_play_pause') ? { entity: e, action: 'media_play_pause' } : null;
    case 'vacuum': {
      const act = e.state === 'cleaning' ? 'pause' : 'start';
      return can(e, act) ? { entity: e, action: act } : null;
    }
    default:
      return null;
  }
};

/**
 * Whether the device reads as unavailable.
 * @param d - The device
 * @returns True when its primary entity is unavailable
 */
export const deviceUnavailable = (d: HomeDevice): boolean => {
  const e = primaryEntity(d);
  return e ? !e.available || UNAVAILABLE.has(e.state) : !d.available;
};

/**
 * Stamps a countdown with the client clock at which it ends.
 * @param a - The countdown as the server sent it
 * @param now - Client clock now (ms)
 * @returns The countdown with deadlineMs
 */
const stampAutoOff = (a: HomeAutoOff, now: number): HomeAutoOff => ({
  ...a,
  deadlineMs: now + a.secondsLeft * 1000,
});

/**
 * Stamps a device's countdown (if any) when the answer arrives.
 * @param d - Device from the server
 * @param now - Client clock now (ms)
 * @returns The device
 */
export const stampDevice = (d: HomeDevice, now = Date.now()): HomeDevice =>
  d.autoOff && d.autoOff.deadlineMs === undefined ? { ...d, autoOff: stampAutoOff(d.autoOff, now) } : d;

/**
 * Stamps every countdown of a state.
 * @param s - State from the server
 * @param now - Client clock now (ms)
 * @returns The state
 */
export const stampState = (s: HomeStateV2, now = Date.now()): HomeStateV2 => ({
  ...s,
  devices: s.devices.map((d) => stampDevice(d, now)),
});

/**
 * Seconds left on the auto-off countdown now.
 * @param d - The device
 * @param nowMs - Client clock now (ms)
 * @returns Seconds left (0 at least), or null when there is no countdown
 */
export const secondsLeft = (d: HomeDevice, nowMs: number): number | null =>
  d.autoOff
    ? Math.max(0, Math.ceil(((d.autoOff.deadlineMs ?? nowMs + d.autoOff.secondsLeft * 1000) - nowMs) / 1000))
    : null;

/**
 * Replaces one device in the state.
 * @param s - The state
 * @param device - The device as the server returned it
 * @returns A new state
 */
export const replaceDevice = (s: HomeStateV2, device: HomeDevice): HomeStateV2 => ({
  ...s,
  devices: s.devices.map((d) => (d.id === device.id ? device : d)),
});

/**
 * The state an action is expected to produce, shown at once while the call runs. Only the
 * actions whose result is certain are predicted; the server's answer replaces it.
 * @param d - The device
 * @param entityId - The entity acted on
 * @param action - The action name
 * @param body - The action body
 * @returns The predicted device (the same object when nothing is predicted)
 */
export const optimisticDevice = (
  d: HomeDevice,
  entityId: string,
  action: string,
  body: HomeActionBody = {},
): HomeDevice => {
  const set = (
    patch: (e: HomeEntity) => HomeEntity,
    extra: Partial<HomeDevice> = {},
  ): HomeDevice => ({
    ...d,
    ...extra,
    entities: d.entities.map((e) => (e.entityId === entityId ? patch(e) : e)),
  });
  const withState = (state: string) => (e: HomeEntity) => ({ ...e, state });
  switch (action) {
    case 'turn_on':
      return set(withState('on'));
    case 'turn_off':
      return set(withState('off'), { autoOff: null });
    case 'turn_on_with_timer': {
      const minutes = Math.min(MAX_TIMER_MINUTES, Math.max(1, body.minutes ?? 0));
      return set(withState('on'), {
        autoOff: {
          at: new Date(Date.now() + minutes * 60000).toISOString(),
          secondsLeft: minutes * 60,
          deadlineMs: Date.now() + minutes * 60000,
        },
      });
    }
    case 'media_play_pause':
      return set((e) => ({ ...e, state: e.state === 'playing' ? 'paused' : 'playing' }));
    case 'volume_set':
      return set((e) => ({ ...e, attributes: { ...e.attributes, volume_level: body.volume } }));
    case 'volume_mute':
      return set((e) => ({ ...e, attributes: { ...e.attributes, is_volume_muted: body.muted } }));
    case 'select_source':
      return set((e) => ({ ...e, attributes: { ...e.attributes, source: body.source } }));
    case 'set_hvac_mode':
      return set((e) => ({
        ...e,
        state: body.mode ?? e.state,
        attributes: { ...e.attributes, hvac_mode: body.mode ?? e.attributes.hvac_mode },
      }));
    case 'set_temperature':
      return set((e) => ({ ...e, attributes: { ...e.attributes, temperature: body.temperature } }));
    case 'set_percentage':
      return set((e) => ({ ...e, attributes: { ...e.attributes, percentage: body.percentage } }));
    default:
      return d;
  }
};

/**
 * Applies a live `entity` event to the state, in place of a re-fetch.
 * @param s - The state
 * @param ev - The event
 * @returns A new state; the same one when the event names an unknown entity
 */
export const patchEntity = (s: HomeStateV2, ev: LiveEntityEvent): HomeStateV2 => {
  const idx = s.devices.findIndex((d) => d.entities.some((e) => e.entityId === ev.entityId));
  if (idx < 0) {
    return s;
  }
  const d = s.devices[idx];
  const isPrimary = primaryEntity(d)?.entityId === ev.entityId;
  const entities = d.entities.map((e) =>
    e.entityId === ev.entityId
      ? {
          ...e,
          state: ev.state,
          available: ev.available,
          lastChanged: ev.lastChanged ?? e.lastChanged,
          attributes: ev.attributes ?? e.attributes,
          picture: ev.picture === undefined ? e.picture : ev.picture,
        }
      : e,
  );
  let autoOff = d.autoOff;
  if ('autoOff' in ev) {
    autoOff = ev.autoOff ? stampAutoOff(ev.autoOff, Date.now()) : null;
  } else if (isPrimary && ev.state === 'off') {
    autoOff = null;
  }
  const patched: HomeDevice = {
    ...d,
    entities,
    autoOff,
    available: isPrimary ? ev.available : d.available,
  };
  return { ...s, devices: s.devices.map((x, i) => (i === idx ? patched : x)) };
};

/** A percentage sensor with its reading */
export interface PercentSensor {
  entity: HomeEntity;
  percent: number;
}

/**
 * Percentage sensors (shown as gauges).
 * @param d - The device
 * @returns Sensors reporting 0-100 in percent
 */
export const gaugeSensors = (d: HomeDevice): PercentSensor[] =>
  mainEntities(d).flatMap((entity) => {
    const percent = sensorValue(entity);
    return percent !== undefined &&
      entity.attributes.unit_of_measurement === '%' &&
      percent >= 0 &&
      percent <= 100
      ? [{ entity, percent }]
      : [];
  });

/**
 * Cartridge-like sensors: a percentage reading named after a consumable.
 * @param d - The device
 * @returns Percentage sensors whose id or name says toner, cartridge, ink or drum
 */
export const consumables = (d: HomeDevice): PercentSensor[] =>
  gaugeSensors(d).filter(({ entity }) =>
    /cartridge|toner|ink|drum/i.test(`${entity.entityId} ${entity.name}`),
  );

/**
 * Numeric sensors that are not percentages (shown with a sparkline).
 * @param d - The device
 * @returns Sensors with a numeric state and another unit
 */
export const numberSensors = (d: HomeDevice): HomeEntity[] =>
  mainEntities(d).filter(
    (e) => sensorValue(e) !== undefined && e.attributes.unit_of_measurement !== '%',
  );

/**
 * Minutes and seconds as mm:ss.
 * @param seconds - Seconds
 * @returns Text such as 05:09
 */
export const mmss = (seconds: number): string => {
  const s = Math.max(0, Math.ceil(seconds));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};

/**
 * Numbers of a history, for a sparkline.
 * @param points - History points
 * @returns Finite numbers in time order (non-numeric states, such as unavailable, are dropped)
 */
export const sparkValues = (points: { at: string; state: string }[]): number[] =>
  points.map((p) => Number(p.state)).filter((n) => Number.isFinite(n));

/**
 * Puts back one entity, and the countdown, as they were before an action that failed. Other
 * entities of the device, and live changes that arrived meanwhile, stay as they are.
 * @param s - The state
 * @param before - The device as it was before the action
 * @param entityId - The entity the action ran on
 * @returns A new state; the same one when the device is gone
 */
export const rollbackEntity = (s: HomeStateV2, before: HomeDevice, entityId: string): HomeStateV2 => {
  const current = s.devices.find((d) => d.id === before.id);
  const old = before.entities.find((e) => e.entityId === entityId);
  if (!current || !old) {
    return s;
  }
  return replaceDevice(s, {
    ...current,
    autoOff: before.autoOff,
    entities: current.entities.map((e) => (e.entityId === entityId ? old : e)),
  });
};

/** Domains of entities that can be switched or driven (a sensor cannot) */
const CONTROLLABLE_DOMAINS = new Set(['switch', 'light', 'fan', 'media_player', 'climate', 'vacuum', 'remote', 'cover', 'lock']);

/**
 * The name a device is shown under. The Owner's name wins. Without one, a device with exactly
 * one controllable entity is shown under that entity's name (the Home Assistant device name is
 * often a model name such as "Second floor Switcher Touch").
 * @param d - The device
 * @param ownerNamed - Whether the Owner chose the device's name
 * @returns The name to show
 */
export const displayName = (d: HomeDevice, ownerNamed: boolean): string => {
  if (ownerNamed) {
    return d.name;
  }
  // By kind, not by the actions listed: control may be off, and the name should not change with it
  const controllable = mainEntities(d).filter((e) => CONTROLLABLE_DOMAINS.has(e.domain));
  const only = controllable.length === 1 ? controllable[0].name.trim() : '';
  return only || d.name;
};

/**
 * A state whose devices carry their display names.
 * @param s - The state
 * @param ownerNamed - Home Assistant device ids the Owner gave a name
 * @returns A new state
 */
export const withDisplayNames = (s: HomeStateV2, ownerNamed: ReadonlySet<string>): HomeStateV2 => {
  const rename = (d: HomeDevice): HomeDevice => {
    const name = displayName(d, d.sourceDeviceIds.some((id) => ownerNamed.has(id)));
    return name === d.name ? d : { ...d, name };
  };
  return { ...s, devices: s.devices.map(rename), hiddenDevices: s.hiddenDevices?.map(rename) };
};
