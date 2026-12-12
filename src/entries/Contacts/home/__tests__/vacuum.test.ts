/**
 * @fileoverview Tests of the vacuum panel's logic (story 23.22): room selection and its order,
 * the clean_segment body, the base station's ok and warn chips, the progress to show, the tile's
 * facts, which entities the sheet's generic lists skip, and when the map refreshes.
 * @module Contacts/home/__tests__/vacuum.test
 */

import type { HomeDevice, HomeEntity } from '../types';
import { vacuumValueLabel, translator } from '../strings';
import {
  MAP_REFRESH_MS,
  MAX_SEGMENTS,
  baseChips,
  batteryOf,
  cleanBody,
  currentRoom,
  errorText,
  isPanelEntity,
  isWarnValue,
  mapIsLive,
  mapRefreshMs,
  progressOf,
  pruneSelection,
  roomsOf,
  tileFacts,
  toggleRoom,
  vacuumView,
} from '../vacuum';
import { makeState } from './fixtures';

const device = (
  edit?: (raw: any[]) => void,
  sensors: Record<string, string> = {},
  attrs: Record<string, unknown> = {},
  state = 'docked',
): HomeDevice => {
  const s = makeState({
    edit: (raw) => {
      const d = raw.find((x: any) => x.id === 'dev-vacuum');
      const vac = d.entities.find((e: any) => e.entityId === 'vacuum.dreame_x50');
      vac.state = state;
      vac.attributes = { ...vac.attributes, ...attrs };
      for (const [key, value] of Object.entries(sensors)) {
        d.entities.find((e: any) => e.key === key).state = value;
      }
      edit?.(raw);
    },
  });
  return s.devices.find((d) => d.id === 'dev-vacuum')!;
};

const view = (d: HomeDevice) => vacuumView(d)!;

describe('the vacuum panel logic', () => {
  describe('room selection', () => {
    it('keeps the order the Owner picked and unselects a room that is tapped again', () => {
      let sel: number[] = [];
      sel = toggleRoom(sel, 10);
      sel = toggleRoom(sel, 5);
      sel = toggleRoom(sel, 2);
      expect(sel).toEqual([10, 5, 2]);
      expect(toggleRoom(sel, 5)).toEqual([10, 2]);
      expect(toggleRoom(toggleRoom(sel, 5), 5)).toEqual([10, 2, 5]);
    });

    it('does not change its input and stops at the limit the fence accepts', () => {
      const sel = [1, 2, 3];
      toggleRoom(sel, 4);
      expect(sel).toEqual([1, 2, 3]);
      const full = Array.from({ length: MAX_SEGMENTS }, (_x, i) => i + 1);
      expect(toggleRoom(full, 99)).toEqual(full);
      expect(toggleRoom(full, 3)).toHaveLength(MAX_SEGMENTS - 1);
    });

    it('builds the clean_segment body in that order, and none for an empty choice', () => {
      expect(cleanBody([10, 5, 2])).toEqual({ segments: [10, 5, 2] });
      expect(cleanBody([])).toBeNull();
      const picked = [4];
      expect(cleanBody(picked)!.segments).not.toBe(picked);
    });

    it('drops rooms that another map no longer has, keeping the order', () => {
      const rooms = [
        { id: 1, name: 'A' },
        { id: 5, name: 'B' },
      ];
      expect(pruneSelection([5, 9, 1], rooms)).toEqual([5, 1]);
      expect(pruneSelection([], rooms)).toEqual([]);
    });

    it("reads the selected map's rooms, Hebrew names included, and skips malformed ones", () => {
      const rooms = roomsOf(view(device()).vacuum);
      expect(rooms.map((r) => r.id)).toEqual([2, 3, 4, 5, 7, 9, 10]);
      expect(rooms[0]).toEqual({ id: 2, name: 'ממד', icon: 'mdi:home-outline' });
      const e = {
        attributes: { rooms: [{ id: 1.5, name: 'x' }, { id: 2 }, 'bad', null, { id: 'a' }] },
      } as unknown as HomeEntity;
      expect(roomsOf(e)).toEqual([{ id: 2, name: '#2' }]);
      expect(roomsOf({ attributes: {} } as HomeEntity)).toEqual([]);
    });
  });

  describe('the readings the panel owns', () => {
    it('finds the vacuum, its listed sensors and its live map', () => {
      const v = view(device());
      expect(v.vacuum.entityId).toBe('vacuum.dreame_x50');
      expect(Object.keys(v.sensors)).toContain('cleaning_progress');
      expect(v.map?.entityId).toBe('camera.dreame_x50_map');
      expect(vacuumView(makeState().devices.find((d) => d.id === 'dev-switcher')!)).toBeNull();
    });

    it("keeps the sensors and the map out of the sheet's generic lists, and nothing else", () => {
      const d = device();
      const owned = d.entities.filter((e) => isPanelEntity(d, e));
      expect(owned.length).toBe(d.entities.length - 1);
      expect(isPanelEntity(d, d.entities.find((e) => e.domain === 'vacuum')!)).toBe(false);
      const heater = makeState().devices.find((x) => x.id === 'dev-switcher')!;
      expect(heater.entities.some((e) => isPanelEntity(heater, e))).toBe(false);
    });

    it('takes the battery from the sensor, else from the vacuum', () => {
      expect(batteryOf(view(device()))).toBe(100);
      const only = {
        vacuum: { attributes: { battery_level: 40 } },
        sensors: {},
        map: undefined,
      } as any;
      expect(batteryOf(only)).toBe(40);
    });

    it('names the room from the room sensor, else from the current segment', () => {
      expect(currentRoom(view(device()))).toBe('מסדרון');
      const d = device((raw) => {
        raw.flatMap((x: any) => x.entities).find((e: any) => e.key === 'current_room').state =
          'unavailable';
      });
      expect(currentRoom(view(d))).toBe('מסדרון');
      const d2 = device(
        (raw) => {
          raw.flatMap((x: any) => x.entities).find((e: any) => e.key === 'current_room').state =
            'unavailable';
        },
        {},
        { current_segment: 5 },
      );
      expect(currentRoom(view(d2))).toBe('Kitchen');
    });
  });

  describe('errors', () => {
    it('shows none for "no_error" and "No error", the text for a real one, and an empty text for a bare error state', () => {
      expect(errorText(view(device()))).toBeNull();
      expect(errorText(view(device(undefined, { error: 'main_brush_tangled' })))).toBe(
        'main_brush_tangled',
      );
      expect(errorText(view(device(undefined, {}, { error: 'Wheel stuck' })))).toBe('Wheel stuck');
      expect(errorText(view(device(undefined, {}, {}, 'error')))).toBe('');
      expect(errorText(view(device(undefined, {}, { has_error: true })))).toBe('');
    });
  });

  describe('progress', () => {
    it('shows no progress while docked and idle', () => {
      expect(progressOf(view(device()))).toEqual({
        cleaning: false,
        returning: false,
        washing: false,
        drying: false,
      });
    });

    it('shows the progress, area and time while cleaning, rounded and clamped', () => {
      const p = progressOf(
        view(
          device(
            undefined,
            { cleaning_progress: '42.4', cleaned_area: '12.46', cleaning_time: '17.6' },
            {},
            'cleaning',
          ),
        ),
      );
      expect(p).toMatchObject({ cleaning: true, percent: 42, areaM2: 12.5, minutes: 18 });
      expect(
        progressOf(view(device(undefined, { cleaning_progress: '140' }, {}, 'cleaning'))).percent,
      ).toBe(100);
      expect(
        progressOf(view(device(undefined, { cleaning_progress: '-3' }, {}, 'cleaning'))).percent,
      ).toBe(0);
    });

    it('treats a room clean as cleaning even when the state says otherwise', () => {
      const p = progressOf(
        view(device(undefined, { cleaning_progress: '10' }, { segment_cleaning: true }, 'docked')),
      );
      expect(p.cleaning).toBe(true);
      expect(p.percent).toBe(10);
    });

    it('leaves the percentage out when the sensor is unavailable or not a number', () => {
      expect(progressOf(view(device(undefined, {}, {}, 'cleaning'))).percent).toBeUndefined();
      expect(
        progressOf(view(device(undefined, { cleaning_progress: 'abc' }, {}, 'cleaning'))).percent,
      ).toBeUndefined();
    });

    it('shows the drying numbers only while washing or drying, and says when it returns to wash', () => {
      const idle = progressOf(
        view(device(undefined, { drying_progress: '50', drying_left: '30' })),
      );
      expect(idle.dryingPercent).toBeUndefined();
      const drying = progressOf(
        view(device(undefined, { drying_progress: '50', drying_left: '30' }, { drying: true })),
      );
      expect(drying).toMatchObject({ drying: true, dryingPercent: 50, dryingMinutesLeft: 30 });
      const back = progressOf(view(device(undefined, {}, { returning_to_wash: true })));
      expect(back.returning).toBe(true);
    });
  });

  describe('base station chips', () => {
    it("are all ok for the Owner's docked device, with the mop pad humidity", () => {
      const chips = baseChips(view(device()));
      expect(chips.every((c) => c.tone === 'ok')).toBe(true);
      expect(chips.map((c) => c.label)).toEqual([
        'v_clean_tank',
        'v_dirty_tank',
        'v_detergent',
        'v_dust_bag',
        'v_auto_empty',
        'v_mop_pad',
        'v_wash_base',
        'v_drainage',
        'v_station_drainage',
        'v_hot_water',
      ]);
      expect(chips.find((c) => c.label === 'v_mop_pad')!.extra).toBe('Wet');
    });

    it('warn for a part that is not installed and for an error-like status', () => {
      const chips = baseChips(
        view(
          device(undefined, {
            dirty_water_tank_status: 'not_installed',
            drainage_status: 'drainage_error',
            dust_bag_status: 'full',
          }),
        ),
      );
      expect(chips.filter((c) => c.tone === 'warn').map((c) => c.label)).toEqual([
        'v_dirty_tank',
        'v_dust_bag',
        'v_drainage',
      ]);
    });

    it('warn with the water warning, and not for "No warning"', () => {
      expect(baseChips(view(device())).some((c) => c.label === 'v_water_warning')).toBe(false);
      const chips = baseChips(
        view(device(undefined, {}, { low_water_warning: 'Clean water tank is low' })),
      );
      expect(chips.at(-1)).toEqual({
        label: 'v_water_warning',
        value: 'Clean water tank is low',
        tone: 'warn',
      });
    });

    it('leave out a sensor that is unavailable, and never invent a water level', () => {
      const chips = baseChips(view(device(undefined, { hot_water_status: 'unavailable' })));
      expect(chips.some((c) => c.label === 'v_hot_water')).toBe(false);
      expect(chips.every((c) => !/%|level/i.test(c.value))).toBe(true);
    });

    it('does not call a running state a warning', () => {
      for (const ok of [
        'installed',
        'idle',
        'enabled',
        'emptying',
        'charging_completed',
        'drying',
        'Slightly dry',
      ]) {
        expect(isWarnValue(ok)).toBe(false);
      }
      for (const bad of [
        'not_installed',
        'Not installed',
        'missing',
        'dust_bag_full',
        'empty',
        'low',
        'error',
        'Blocked',
      ]) {
        expect(isWarnValue(bad)).toBe(true);
      }
    });
  });

  describe('texts', () => {
    it('translates known values in both languages and falls back to the raw value', () => {
      const en = translator('en');
      const he = translator('he');
      expect(vacuumValueLabel(en, 'not_installed')).toBe('Not installed');
      expect(vacuumValueLabel(en, 'Not installed')).toBe('Not installed');
      expect(vacuumValueLabel(he, 'charging_completed')).toBe('טעון במלואו');
      expect(vacuumValueLabel(en, 'Sweeping and mopping')).toBe('Sweeping and mopping');
      expect(vacuumValueLabel(he, 'weird_new_value')).toBe('weird_new_value');
    });
  });

  describe('the tile', () => {
    it('shows progress and room while cleaning', () => {
      const d = device(
        undefined,
        { cleaning_progress: '42', current_room: 'Kitchen' },
        {},
        'cleaning',
      );
      expect(tileFacts(d)).toEqual({ kind: 'cleaning', percent: 42, room: 'Kitchen' });
    });

    it('shows the room alone when there is no progress, and the battery when docked', () => {
      expect(tileFacts(device(undefined, {}, {}, 'cleaning'))).toEqual({
        kind: 'cleaning',
        room: 'מסדרון',
      });
      expect(tileFacts(device())).toEqual({ kind: 'plain', battery: 100 });
    });

    it('shows the error before anything else', () => {
      expect(
        tileFacts(
          device(undefined, { error: 'wheel_stuck', cleaning_progress: '5' }, {}, 'cleaning'),
        ),
      ).toEqual({ kind: 'error', error: 'wheel_stuck' });
    });

    it('is plain for a device without a vacuum', () => {
      expect(tileFacts(makeState().devices.find((d) => d.id === 'dev-switcher')!)).toEqual({
        kind: 'plain',
      });
    });
  });

  describe('the map', () => {
    it('reloads every 15 seconds only while cleaning or returning', () => {
      expect(mapRefreshMs(true)).toBe(MAP_REFRESH_MS);
      expect(MAP_REFRESH_MS).toBe(15000);
      expect(mapRefreshMs(false)).toBeNull();
      expect(mapIsLive(view(device()))).toBe(false);
      expect(mapIsLive(view(device(undefined, {}, {}, 'cleaning')))).toBe(true);
      expect(mapIsLive(view(device(undefined, {}, {}, 'returning')))).toBe(true);
      expect(mapIsLive(view(device(undefined, {}, {}, 'paused')))).toBe(false);
      expect(mapIsLive(view(device(undefined, {}, { segment_cleaning: true })))).toBe(true);
    });
  });
});
