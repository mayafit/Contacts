/**
 * @fileoverview The pure helpers of the Home tab: capabilities, optimistic results, live
 * patches, the countdown, and the Owner's choices as prefs documents
 * @module Contacts/home/__tests__/model.test
 */

import {
  consumables,
  deviceIsOn,
  displayName,
  gaugeSensors,
  mmss,
  numberSensors,
  optimisticDevice,
  patchEntity,
  quickAction,
  rollbackEntity,
  secondsLeft,
  sparkValues,
  stampDevice,
  withDisplayNames,
} from '../model';
import {
  cleanText,
  hideDevice,
  mergeDevices,
  moveToRoom,
  renameDevice,
  reorderInRoom,
  restoreDevice,
  setControl,
  unmergeDevice,
} from '../prefsOps';
import { HOME_TEXTS } from '../strings';
import type { HomePrefsDoc } from '../types';
import { device, entityOf, makeState } from './fixtures';

describe('quickAction', () => {
  const s = makeState({ heaterOnMinutes: 30 });
  it('toggles a switch by its state', () => {
    expect(quickAction(device(makeState(), 'dev-switcher'))).toMatchObject({ action: 'turn_on' });
    expect(quickAction(device(s, 'dev-switcher'))).toMatchObject({ action: 'turn_off' });
  });
  it('powers a TV that can be turned on and off, and plays or pauses a cast box that cannot', () => {
    expect(quickAction(device(s, 'dev-samsung-tv'))).toMatchObject({ action: 'turn_off' });
    const cast = makeState({ prefs: { version: 1, devices: { 'dev-partner-2': { controlEnabled: true } } } });
    const e = device(cast, 'dev-partner-2').entities[0];
    const noPower = { ...device(cast, 'dev-partner-2'), entities: [{ ...e, actions: ['media_play_pause'] }] };
    expect(quickAction(noPower)).toMatchObject({ action: 'media_play_pause' });
  });
  it('starts a docked vacuum and pauses a cleaning one', () => {
    expect(quickAction(device(s, 'dev-vacuum'))).toMatchObject({ action: 'start' });
    const cleaning = makeState({ edit: (r) => { r.flatMap((d: any) => d.entities).find((e: any) => e.entityId === 'vacuum.dreame_x50').state = 'cleaning'; } });
    expect(quickAction(device(cleaning, 'dev-vacuum'))).toMatchObject({ action: 'pause' });
  });
  it('has no tap for a read-only device, an unavailable one or a sensor', () => {
    const readOnly = makeState({ prefs: { version: 1, devices: {} } });
    expect(quickAction(device(readOnly, 'dev-switcher'))).toBeNull();
    expect(quickAction(device(readOnly, 'dev-router'))).toBeNull();
    const gone = makeState({ edit: (r) => { r.flatMap((d: any) => d.entities).find((e: any) => e.entityId === 'switch.water_heater').state = 'unavailable'; } });
    expect(quickAction(device(gone, 'dev-switcher'))).toBeNull();
  });
});

describe('sensors', () => {
  const s = makeState();
  it('splits percentages (gauges), consumables and numbers (sparklines)', () => {
    const printer = device(s, 'dev-printer-hp');
    expect(gaugeSensors(printer).map((g) => g.percent)).toEqual(expect.arrayContaining([80, 1, 10]));
    expect(consumables(printer)).toHaveLength(4);
    const router = device(s, 'dev-router');
    expect(numberSensors(router).map((e) => e.name)).toEqual(['Download speed', 'Upload speed']);
    expect(gaugeSensors(router)).toEqual([]);
  });
  it('turns history into numbers', () => {
    expect(sparkValues([{ at: 'a', state: '1' }, { at: 'b', state: 'unavailable' }, { at: 'c', state: '2.5' }])).toEqual([1, 2.5]);
  });
});

describe('deviceIsOn', () => {
  it('counts a paused TV and ignores remotes and sensors', () => {
    const s = makeState();
    expect(deviceIsOn(device(s, 'dev-partner-1'))).toBe(true);
    expect(deviceIsOn(device(s, 'dev-router'))).toBe(false);
    expect(deviceIsOn(device(s, 'dev-tcl-tv'))).toBe(false);
  });
});

describe('optimisticDevice', () => {
  const s = makeState();
  const heater = device(s, 'dev-switcher');
  it('predicts on, off and a timer with a countdown', () => {
    expect(optimisticDevice(heater, 'switch.water_heater', 'turn_on').entities[0].state).toBe('on');
    const timer = optimisticDevice(heater, 'switch.water_heater', 'turn_on_with_timer', { minutes: 30 });
    expect(timer.autoOff?.secondsLeft).toBe(1800);
    expect(optimisticDevice(timer, 'switch.water_heater', 'turn_off').autoOff).toBeNull();
  });
  it('caps a timer at 90 minutes and predicts volume, source and temperature', () => {
    expect(optimisticDevice(heater, 'switch.water_heater', 'turn_on_with_timer', { minutes: 500 }).autoOff?.secondsLeft).toBe(5400);
    const tv = device(s, 'dev-samsung-tv');
    expect(optimisticDevice(tv, 'media_player.living_room_samsung', 'volume_set', { volume: 0.5 }).entities[0].attributes.volume_level).toBe(0.5);
    expect(optimisticDevice(tv, 'media_player.living_room_samsung', 'select_source', { source: 'TV' }).entities[0].attributes.source).toBe('TV');
  });
  it('leaves the device as it is for an action it cannot predict', () => {
    expect(optimisticDevice(heater, 'switch.water_heater', 'send_command', { command: 'up' })).toBe(heater);
  });
});

describe('patchEntity', () => {
  const s = makeState({ heaterOnMinutes: 20 });
  it('patches one entity in place and keeps the others', () => {
    const next = patchEntity(s, { deviceId: 'dev-switcher', entityId: 'sensor.switcher_power', state: '2300', available: true });
    expect(entityOf(next, 'sensor.switcher_power').state).toBe('2300');
    expect(entityOf(next, 'switch.water_heater').state).toBe('on');
  });
  it('takes the countdown from the event, and drops it when the heater turns off', () => {
    const on = patchEntity(s, { deviceId: 'dev-switcher', entityId: 'switch.water_heater', state: 'on', available: true, autoOff: { at: 'x', secondsLeft: 600 } });
    expect(on.devices.find((d) => d.id === 'dev-switcher')?.autoOff?.secondsLeft).toBe(600);
    expect(on.devices.find((d) => d.id === 'dev-switcher')?.autoOff?.deadlineMs).toBeGreaterThan(Date.now());
    const off = patchEntity(on, { deviceId: 'dev-switcher', entityId: 'switch.water_heater', state: 'off', available: true });
    expect(off.devices.find((d) => d.id === 'dev-switcher')?.autoOff).toBeNull();
  });
  it('ignores an unknown entity', () => {
    expect(patchEntity(s, { deviceId: 'x', entityId: 'light.nope', state: 'on', available: true })).toBe(s);
  });
});

describe('countdown', () => {
  it('counts down from the moment the answer arrived, whatever the clocks say', () => {
    const d = stampDevice({ ...device(makeState(), 'dev-switcher'), autoOff: { at: 'x', secondsLeft: 100 } }, 1000);
    expect(secondsLeft(d, 1000)).toBe(100);
    expect(secondsLeft(d, 31000)).toBe(70);
    expect(secondsLeft(d, 999999)).toBe(0);
    expect(secondsLeft({ ...d, autoOff: null }, 1000)).toBeNull();
  });
  it('formats mm:ss', () => {
    expect(mmss(309)).toBe('05:09');
    expect(mmss(-4)).toBe('00:00');
  });
});

describe("the Owner's choices (prefsOps)", () => {
  const empty: HomePrefsDoc = { version: 1, devices: {} };
  const s = makeState({ prefs: empty });
  const tcl = device(s, 'dev-tcl-tv');
  const cast = device(s, 'dev-tcl-cast');
  const samsung = device(s, 'dev-samsung-tv');

  it('renames, trims, restores the default on an empty name and refuses a bad one', () => {
    expect(renameDevice(empty, samsung, '  Salon TV ')?.devices['dev-samsung-tv']).toEqual({ name: 'Salon TV' });
    expect(renameDevice({ version: 1, devices: { 'dev-samsung-tv': { name: 'x', room: 'R' } } }, samsung, '  ')?.devices['dev-samsung-tv']).toEqual({ room: 'R' });
    expect(renameDevice(empty, samsung, 'a'.repeat(81))).toBeNull();
    expect(renameDevice(empty, samsung, 'bad\u0007name')).toBeNull();
    expect(cleanText('ok', 5)).toBe('ok');
  });

  it('moves to a room and refuses an empty or too long one', () => {
    expect(moveToRoom(empty, samsung, 'Kitchen')?.devices['dev-samsung-tv'].room).toBe('Kitchen');
    expect(moveToRoom(empty, samsung, '')).toBeNull();
    expect(moveToRoom(empty, samsung, 'r'.repeat(61))).toBeNull();
  });

  it('hides every Home Assistant device a merged device is made of, and restores its group', () => {
    const merged = mergeDevices(empty, tcl, cast);
    const mergedDevice = { ...tcl, sourceDeviceIds: ['dev-tcl-tv', 'dev-tcl-cast'] };
    const hidden = hideDevice(merged, mergedDevice);
    expect(hidden.devices['dev-tcl-tv'].hidden).toBe(true);
    expect(hidden.devices['dev-tcl-cast'].hidden).toBe(true);
    const back = restoreDevice(hidden, { ...tcl, sourceDeviceIds: ['dev-tcl-tv'] });
    expect(back.devices['dev-tcl-tv'].hidden).toBeUndefined();
    expect(back.devices['dev-tcl-cast'].hidden).toBeUndefined();
  });

  it('turns control on for every id of a merged device', () => {
    const doc = setControl(empty, { ...tcl, sourceDeviceIds: ['dev-tcl-tv', 'dev-tcl-cast'] }, true);
    expect(doc.devices['dev-tcl-tv'].controlEnabled).toBe(true);
    expect(doc.devices['dev-tcl-cast'].controlEnabled).toBe(true);
    expect(setControl(doc, tcl, false).devices['dev-tcl-tv'].controlEnabled).toBe(false);
  });

  it('merges under a group the server accepts, keeping the lead device\'s look', () => {
    const lead = { ...tcl, name: 'Bedroom TV', room: 'Bedroom', controlEnabled: true };
    const doc = mergeDevices({ version: 1, devices: { 'dev-tcl-tv': { name: 'Bedroom TV', order: 30 } } }, lead, cast);
    expect(doc.devices['dev-tcl-tv'].mergeGroup).toMatch(/^[a-z0-9_-]{1,40}$/);
    expect(doc.devices['dev-tcl-cast']).toMatchObject({ mergeGroup: doc.devices['dev-tcl-tv'].mergeGroup, name: 'Bedroom TV', room: 'Bedroom', order: 30 });
  });

  it('splits a merged device', () => {
    const merged = mergeDevices(empty, tcl, cast);
    const doc = unmergeDevice(merged, { ...tcl, sourceDeviceIds: ['dev-tcl-tv', 'dev-tcl-cast'] });
    expect(doc.devices['dev-tcl-tv'].mergeGroup).toBeUndefined();
    expect(doc.devices['dev-tcl-cast'].mergeGroup).toBeUndefined();
  });

  it('writes a whole sequence of order values when a device moves', () => {
    const room = [samsung, device(s, 'dev-partner-1'), device(s, 'dev-router')];
    const doc = reorderInRoom(empty, room, 'dev-router', 0);
    expect(['dev-router', 'dev-samsung-tv', 'dev-partner-1'].map((id) => doc.devices[id].order)).toEqual([10, 20, 30]);
    expect(reorderInRoom(empty, room, 'dev-router', 2)).toBe(empty);
    expect(reorderInRoom(empty, room, 'dev-samsung-tv', 99).devices['dev-samsung-tv'].order).toBe(30);
  });
});

describe('texts', () => {
  const placeholders = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
  it('has Hebrew and English for every key, with the same placeholders', () => {
    for (const [key, [en, he]] of Object.entries(HOME_TEXTS)) {
      expect(en.trim()).not.toBe('');
      expect(he.trim()).not.toBe('');
      expect({ key, p: placeholders(he) }).toEqual({ key, p: placeholders(en) });
    }
  });
  it('does not leave a Hebrew text as a copy of the English, except names and symbols', () => {
    const same = Object.entries(HOME_TEXTS).filter(([, [en, he]]) => en === he && /[A-Za-z]{3}/.test(en));
    expect(same.map(([k]) => k).sort()).toEqual(['actor_echo']);
  });
  it('writes Hebrew in Hebrew letters', () => {
    for (const [key, [en, he]] of Object.entries(HOME_TEXTS)) {
      if (en !== he) {
        expect({ key, hebrew: /[֐-׿]/.test(he) }).toEqual({ key, hebrew: true });
      }
    }
  });
});

describe('merging never turns control on', () => {
  const s = makeState({ prefs: { version: 1, devices: { 'dev-tcl-tv': { controlEnabled: true } } } });
  const tv = device(s, 'dev-tcl-tv');
  const cast = device(s, 'dev-tcl-cast');

  it('leaves the merged-in device as it was when the lead has control on and it has not', () => {
    const doc = mergeDevices({ version: 1, devices: { 'dev-tcl-tv': { controlEnabled: true } } }, tv, cast);
    expect(doc.devices['dev-tcl-tv'].controlEnabled).toBe(true);
    expect(doc.devices['dev-tcl-cast'].controlEnabled).toBeUndefined();
  });

  it('keeps an explicit off, and an on, of the merged-in device', () => {
    const off = mergeDevices(
      { version: 1, devices: { 'dev-tcl-tv': { controlEnabled: true }, 'dev-tcl-cast': { controlEnabled: false } } },
      tv,
      cast,
    );
    expect(off.devices['dev-tcl-cast'].controlEnabled).toBe(false);
    const on = mergeDevices({ version: 1, devices: { 'dev-tcl-cast': { controlEnabled: true } } }, tv, cast);
    expect(on.devices['dev-tcl-cast'].controlEnabled).toBe(true);
    expect(on.devices['dev-tcl-tv'].controlEnabled).toBeUndefined();
  });
});

describe('rollbackEntity', () => {
  it('puts back one entity and the countdown, and leaves the rest of the device alone', () => {
    const before = makeState();
    const tv = device(before, 'dev-samsung-tv');
    const now = {
      ...before,
      devices: before.devices.map((d) =>
        d.id !== tv.id
          ? d
          : {
              ...d,
              entities: d.entities.map((e) =>
                e.entityId === 'media_player.living_room_samsung'
                  ? { ...e, attributes: { ...e.attributes, volume_level: 0.9 } }
                  : e.domain === 'remote'
                    ? { ...e, state: 'off' } // a live change that arrived meanwhile
                    : e,
              ),
            },
      ),
    };
    const rolled = rollbackEntity(now, tv, 'media_player.living_room_samsung');
    const after = device(rolled, tv.id);
    expect(after.entities.find((e) => e.entityId === 'media_player.living_room_samsung')).toEqual(
      tv.entities.find((e) => e.entityId === 'media_player.living_room_samsung'),
    );
    expect(after.entities.find((e) => e.domain === 'remote')?.state).toBe('off');
  });

  it('returns the same state when the device is gone', () => {
    const s = makeState();
    const tv = device(s, 'dev-samsung-tv');
    const gone = { ...s, devices: s.devices.filter((d) => d.id !== tv.id) };
    expect(rollbackEntity(gone, tv, 'media_player.living_room_samsung')).toBe(gone);
  });
});

describe('displayName', () => {
  const s = makeState({ prefs: { version: 1, devices: {} } });
  const heater = device(s, 'dev-switcher');

  it('shows the one controllable entity\'s name when the Owner gave no name', () => {
    expect(heater.name).toBe('Second floor Switcher Touch');
    expect(displayName(heater, false)).toBe(entityOf(s, 'switch.water_heater').name);
    expect(displayName(heater, false)).not.toBe(heater.name);
  });

  it('keeps the Owner\'s name', () => {
    expect(displayName(heater, true)).toBe(heater.name);
  });

  it('keeps the device name when it has several controllable entities or none', () => {
    const tcl = device(s, 'dev-tcl-tv');
    expect(displayName(tcl, false)).toBe(tcl.name);
    const router = device(s, 'dev-router');
    expect(displayName(router, false)).toBe(router.name);
  });

  it('renames a whole state except the devices the Owner named', () => {
    const named = withDisplayNames(s, new Set(['dev-switcher']));
    expect(device(named, 'dev-switcher').name).toBe(heater.name);
    const all = withDisplayNames(s, new Set());
    expect(device(all, 'dev-switcher').name).toBe(entityOf(s, 'switch.water_heater').name);
  });
});
