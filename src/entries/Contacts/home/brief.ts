/**
 * @fileoverview HomeBrief and HomeAttention (AD-60 rule 4): the one or two sentences at the
 * top of the Home tab and the list of what needs the Owner. Both are computed from the v2
 * state (and, for the brief, today's activity), without an AI provider. They return
 * structured results; the strings module turns them into Hebrew or English.
 * @module Contacts/home/brief
 */

import { consumables, deviceIsOn, deviceUnavailable, isTimerSwitch, primaryEntity } from './model';
import { NO_ERROR } from './vacuum';
import type { HomeActivityEntry, HomeDevice, HomeStateV2 } from './types';

/** A device unavailable for longer than this needs attention */
export const UNAVAILABLE_MINUTES = 10;
/** A consumable below this percentage needs attention */
export const CONSUMABLE_PERCENT = 15;
/** A Home Assistant backup older than this needs attention */
export const BACKUP_MAX_HOURS = 26;

/** What the brief and the attention list read */
export interface HomeFacts {
  state: HomeStateV2;
  /** The v1 activity feed (today's runs); newest first or in any order */
  activity: HomeActivityEntry[];
  now: Date;
}

/** One sentence of the brief */
export type BriefSentence =
  | { kind: 'allOff' }
  | { kind: 'heaterOn'; device: string; minutesLeft: number | null }
  | { kind: 'playing'; device: string; title: string }
  | { kind: 'deviceOn'; device: string }
  | { kind: 'manyOn'; devices: string[] }
  | { kind: 'heaterRan'; device: string; minutes: number };

/** One thing that needs the Owner */
export type AttentionItem =
  | { id: string; kind: 'unavailable'; device: string; deviceId: string; minutes: number }
  | { id: string; kind: 'heater'; device: string; deviceId: string; minutesLeft: number | null }
  | { id: string; kind: 'consumable'; device: string; deviceId: string; item: string; percent: number }
  | { id: string; kind: 'internet' }
  | { id: string; kind: 'vacuum'; device: string; deviceId: string; error: string }
  | { id: string; kind: 'backup'; hours: number | null };

/**
 * The heater: the switch with a timer or a countdown.
 * @param devices - Visible devices
 * @returns The first such device
 */
const findHeater = (devices: HomeDevice[]): HomeDevice | undefined => devices.find(isTimerSwitch);

/**
 * Whole minutes left on a device's countdown.
 * @param d - The device
 * @returns Minutes (rounded up), or null when it has no countdown
 */
const minutesLeft = (d: HomeDevice): number | null =>
  d.autoOff ? Math.max(1, Math.ceil(d.autoOff.secondsLeft / 60)) : null;

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/**
 * Minutes the heater ran today, from the activity feed: the sum of its on-to-off intervals
 * that began and ended today (a run still going is the "heater on" sentence's business).
 * Entries are matched to the heater by label or catalog id.
 * @param activity - The v1 feed
 * @param heater - The heater device
 * @param now - The current time
 * @returns Whole minutes, 0 when it did not run
 */
export const heaterMinutesToday = (
  activity: HomeActivityEntry[],
  heater: HomeDevice,
  now: Date,
): number => {
  const names = new Set([heater.name.toLowerCase(), slug(heater.name), heater.id.toLowerCase()]);
  const sameDay = (d: Date) =>
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const mine = activity
    .filter((e) => names.has(e.label.toLowerCase()) || names.has(e.deviceId.toLowerCase()))
    .map((e) => ({ at: new Date(e.when), on: e.state === 'on', off: e.state === 'off' }))
    .filter((e) => !Number.isNaN(e.at.getTime()) && sameDay(e.at) && (e.on || e.off))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  let ms = 0;
  let started: Date | null = null;
  for (const e of mine) {
    if (e.on && !started) {
      started = e.at;
    } else if (e.off && started) {
      ms += e.at.getTime() - started.getTime();
      started = null;
    }
  }
  return Math.round(ms / 60000);
};

/**
 * The home brief: one or two sentences. First what is on (or that everything is off), then,
 * if the heater already ran today and is off now, how long it ran.
 * @param facts - State, activity and the time
 * @returns The sentences, at most two; empty when there are no devices
 */
export const homeBrief = (facts: HomeFacts): BriefSentence[] => {
  const devices = facts.state.devices;
  if (devices.length === 0) {
    return [];
  }
  const heater = findHeater(devices);
  const heaterOn = heater ? deviceIsOn(heater) : false;
  const on = devices.filter((d) => deviceIsOn(d));
  const out: BriefSentence[] = [];
  if (on.length === 0) {
    out.push({ kind: 'allOff' });
  } else if (on.length === 1) {
    const d = on[0];
    const e = primaryEntity(d);
    if (heaterOn && d === heater) {
      out.push({ kind: 'heaterOn', device: d.name, minutesLeft: minutesLeft(d) });
    } else if (e?.domain === 'media_player' && e.state === 'playing' && e.attributes.media_title) {
      out.push({ kind: 'playing', device: d.name, title: String(e.attributes.media_title) });
    } else {
      out.push({ kind: 'deviceOn', device: d.name });
    }
  } else {
    out.push({ kind: 'manyOn', devices: on.map((d) => d.name) });
  }
  if (heater && !heaterOn) {
    const minutes = heaterMinutesToday(facts.activity, heater, facts.now);
    if (minutes > 0) {
      out.push({ kind: 'heaterRan', device: heater.name, minutes });
    }
  }
  return out;
};

/**
 * What needs the Owner, in order of urgency: a vacuum error, internet down, the heater on,
 * a device unavailable for more than 10 minutes, a consumable below 15%, a backup older
 * than 26 hours.
 * @param facts - State, activity and the time
 * @returns The items; empty when all is well
 */
export const homeAttention = (facts: HomeFacts): AttentionItem[] => {
  const { state, now } = facts;
  const items: AttentionItem[] = [];

  for (const d of state.devices) {
    for (const e of d.entities) {
      if (e.domain !== 'vacuum' || !e.available) {
        continue;
      }
      const err = typeof e.attributes.error === 'string' ? e.attributes.error.trim() : '';
      const hasError = e.state === 'error' || (err !== '' && !NO_ERROR.test(err.toLowerCase().replace(/[\s-]+/g, '_')));
      if (hasError) {
        items.push({
          id: `vacuum:${e.entityId}`,
          kind: 'vacuum',
          device: d.name,
          deviceId: d.id,
          error: err,
        });
      }
    }
  }

  if (state.home.internet?.online === false) {
    items.push({ id: 'internet', kind: 'internet' });
  }

  const heater = findHeater(state.devices);
  if (heater && deviceIsOn(heater)) {
    items.push({
      id: `heater:${heater.id}`,
      kind: 'heater',
      device: heater.name,
      deviceId: heater.id,
      minutesLeft: minutesLeft(heater),
    });
  }

  for (const d of state.devices) {
    const e = primaryEntity(d);
    if (!e || !deviceUnavailable(d) || !e.lastChanged) {
      continue;
    }
    const since = new Date(e.lastChanged).getTime();
    const minutes = Math.floor((now.getTime() - since) / 60000);
    if (!Number.isNaN(since) && minutes > UNAVAILABLE_MINUTES) {
      items.push({
        id: `unavailable:${d.id}`,
        kind: 'unavailable',
        device: d.name,
        deviceId: d.id,
        minutes,
      });
    }
  }

  for (const d of state.devices) {
    for (const { entity, percent } of consumables(d)) {
      if (percent < CONSUMABLE_PERCENT) {
        items.push({
          id: `consumable:${entity.entityId}`,
          kind: 'consumable',
          device: d.name,
          deviceId: d.id,
          item: entity.name,
          percent: Math.round(percent),
        });
      }
    }
  }

  const last = state.home.backup?.lastSuccessfulAt;
  if (last) {
    const t = new Date(last).getTime();
    const hours = Math.floor((now.getTime() - t) / 3600000);
    if (!Number.isNaN(t) && hours > BACKUP_MAX_HOURS) {
      items.push({ id: 'backup', kind: 'backup', hours });
    }
  }
  return items;
};
