/**
 * @fileoverview HomeBrief and HomeAttention (AD-60 rule 4): one test group per rule
 * @module Contacts/home/__tests__/brief.test
 */

import { homeAttention, homeBrief, heaterMinutesToday, type HomeFacts } from '../brief';
import { attentionText, briefText, translator } from '../strings';
import { entry, makeState } from './fixtures';

const NOW = new Date('2026-12-06T12:00:00').getTime();
const facts = (state = makeState({ now: NOW }), activity: HomeFacts['activity'] = []): HomeFacts => ({
  state,
  activity,
  now: new Date(NOW),
});
const rawEntity = (raw: any[], id: string) => raw.flatMap((d) => d.entities).find((e: any) => e.entityId === id);
const kinds = (f: HomeFacts) => homeAttention(f).map((a) => a.kind);

describe('homeBrief', () => {
  it('says everything is off when nothing runs', () => {
    const s = makeState({ now: NOW, edit: (r) => { rawEntity(r, 'media_player.living_room_samsung').state = 'off'; rawEntity(r, 'media_player.partner_tv_1').state = 'off'; } });
    expect(homeBrief(facts(s))).toEqual([{ kind: 'allOff' }]);
  });

  it('names the heater and the minutes left when only the heater is on', () => {
    const s = makeState({
      now: NOW,
      heaterOnMinutes: 25,
      edit: (r) => { rawEntity(r, 'media_player.living_room_samsung').state = 'off'; rawEntity(r, 'media_player.partner_tv_1').state = 'off'; },
    });
    expect(homeBrief(facts(s))).toEqual([{ kind: 'heaterOn', device: 'Water heater', minutesLeft: 25 }]);
  });

  it('says what a lone playing media player plays', () => {
    const s = makeState({ now: NOW, edit: (r) => { rawEntity(r, 'media_player.partner_tv_1').state = 'off'; } });
    expect(homeBrief(facts(s))).toEqual([{ kind: 'playing', device: 'Samsung 7 Series 65"', title: 'Kan 11 news' }]);
  });

  it('says a lone device that is on without a title', () => {
    const s = makeState({ now: NOW, edit: (r) => { rawEntity(r, 'media_player.living_room_samsung').state = 'off'; rawEntity(r, 'media_player.partner_tv_1').state = 'on'; } });
    expect(homeBrief(facts(s))).toEqual([{ kind: 'deviceOn', device: 'Partner TV Box' }]);
  });

  it('lists several devices in one sentence', () => {
    const s = makeState({ now: NOW });
    const brief = homeBrief(facts(s));
    expect(brief).toHaveLength(1);
    expect(brief[0]).toEqual({ kind: 'manyOn', devices: expect.arrayContaining(['Samsung 7 Series 65"', 'Partner TV Box']) });
  });

  it('adds how long the heater ran today when it is off now', () => {
    const s = makeState({ now: NOW, edit: (r) => { rawEntity(r, 'media_player.living_room_samsung').state = 'off'; rawEntity(r, 'media_player.partner_tv_1').state = 'off'; } });
    const activity = [entry(30, 'Water heater', 'off', NOW), entry(65, 'Water heater', 'on', NOW)];
    expect(homeBrief(facts(s, activity))).toEqual([{ kind: 'allOff' }, { kind: 'heaterRan', device: 'Water heater', minutes: 35 }]);
  });

  it('never writes more than two sentences and nothing for an empty home', () => {
    const s = makeState({ now: NOW });
    expect(homeBrief(facts(s, [entry(30, 'Water heater', 'off', NOW), entry(65, 'Water heater', 'on', NOW)])).length).toBeLessThanOrEqual(2);
    expect(homeBrief(facts({ ...s, devices: [] }))).toEqual([]);
  });

  it('renders in Hebrew and English', () => {
    const he = translator('he');
    const en = translator('en');
    expect(briefText(en, 'en', { kind: 'allOff' })).toBe('Everything is off.');
    expect(briefText(he, 'he', { kind: 'allOff' })).toBe('הכול כבוי.');
    expect(briefText(en, 'en', { kind: 'heaterOn', device: 'Water heater', minutesLeft: 12 })).toBe('Water heater is on, 12 min left.');
  });
});

describe('heaterMinutesToday', () => {
  const heater = makeState({ now: NOW }).devices.find((d) => d.id === 'dev-switcher')!;
  it('sums closed runs of today and ignores yesterday and an unfinished run', () => {
    const activity = [
      entry(60 * 30, 'Water heater', 'on', NOW),
      entry(60 * 30 - 20, 'Water heater', 'off', NOW),
      entry(200, 'Water heater', 'on', NOW),
      entry(180, 'Water heater', 'off', NOW),
      entry(10, 'Water heater', 'on', NOW),
    ];
    expect(heaterMinutesToday(activity, heater, new Date(NOW))).toBe(20);
  });
  it('matches by catalog id as well as by label', () => {
    const e = { ...entry(60, 'Something else', 'on', NOW), deviceId: 'water-heater' };
    const off = { ...entry(30, 'Something else', 'off', NOW), deviceId: 'water-heater' };
    expect(heaterMinutesToday([e, off], heater, new Date(NOW))).toBe(30);
  });
});

describe('homeAttention', () => {
  it('flags nothing when all is well', () => {
    const s = makeState({ now: NOW, prefs: { version: 1, devices: {} }, edit: (r) => { for (const e of r.flatMap((d: any) => d.entities)) { if (e.attributes.unit_of_measurement === '%') e.state = '90'; } } });
    expect(homeAttention(facts(s))).toEqual([]);
  });

  describe('unavailable for more than 10 minutes', () => {
    const unavailable = (ago: number | undefined) =>
      makeState({ now: NOW, edit: (r) => { const e = rawEntity(r, 'media_player.partner_tv_2'); e.state = 'unavailable'; e.lastChangedMinutesAgo = ago; } });
    it('flags 11 minutes', () => {
      const a = homeAttention(facts(unavailable(11))).find((x) => x.kind === 'unavailable');
      expect(a).toMatchObject({ kind: 'unavailable', device: 'Partner TV Box 2', minutes: 11 });
    });
    it('does not flag 10 minutes or fewer', () => {
      expect(kinds(facts(unavailable(10)))).not.toContain('unavailable');
      expect(kinds(facts(unavailable(2)))).not.toContain('unavailable');
    });
  });

  describe('the heater on', () => {
    it('flags the heater with its time left', () => {
      const a = homeAttention(facts(makeState({ now: NOW, heaterOnMinutes: 42 }))).find((x) => x.kind === 'heater');
      expect(a).toMatchObject({ device: 'Water heater', minutesLeft: 42 });
    });
    it('does not flag it when it is off', () => {
      expect(kinds(facts())).not.toContain('heater');
    });
  });

  describe('a consumable below 15%', () => {
    it('flags cyan 1%, magenta 10% and yellow 1% but not black 80%', () => {
      const items = homeAttention(facts()).filter((a) => a.kind === 'consumable');
      expect(items.map((a) => (a as any).item).sort()).toEqual(['Cyan cartridge', 'Magenta cartridge', 'Yellow cartridge']);
    });
    it('treats exactly 15% as fine', () => {
      const s = makeState({ now: NOW, edit: (r) => { for (const id of ['sensor.hp_cyan_cartridge', 'sensor.hp_magenta_cartridge', 'sensor.hp_yellow_cartridge']) rawEntity(r, id).state = '15'; } });
      expect(kinds(facts(s))).not.toContain('consumable');
    });
    it('ignores other percentages, such as a battery', () => {
      const s = makeState({ now: NOW, edit: (r) => { rawEntity(r, 'sensor.hp_pages').attributes = { unit_of_measurement: '%' }; rawEntity(r, 'sensor.hp_pages').state = '3'; rawEntity(r, 'sensor.hp_pages').category = null; rawEntity(r, 'sensor.hp_pages').name = 'Battery'; } });
      expect(homeAttention(facts(s)).filter((a) => a.kind === 'consumable' && (a as any).item === 'Battery')).toEqual([]);
    });
  });

  describe('internet down', () => {
    it('flags it when the router says offline', () => {
      const s = makeState({ now: NOW });
      s.home.internet = { entityId: 'x', online: false };
      expect(kinds(facts(s))).toContain('internet');
    });
    it('does not flag unknown or online', () => {
      const s = makeState({ now: NOW });
      s.home.internet = { entityId: 'x', online: null };
      expect(kinds(facts(s))).not.toContain('internet');
      s.home.internet = { entityId: 'x', online: true };
      expect(kinds(facts(s))).not.toContain('internet');
    });
  });

  describe('a vacuum error', () => {
    const vac = (state: string, error?: string) =>
      makeState({ now: NOW, edit: (r) => { const e = rawEntity(r, 'vacuum.dreame_x50'); e.state = state; e.attributes = { battery_level: 50, ...(error ? { error } : {}) }; } });
    it('flags the error state and the error attribute', () => {
      expect(homeAttention(facts(vac('error')))[0]).toMatchObject({ kind: 'vacuum', device: 'Dreame X50' });
      expect(homeAttention(facts(vac('docked', 'Main brush tangled'))).find((a) => a.kind === 'vacuum')).toMatchObject({ error: 'Main brush tangled' });
    });
    it('ignores "no error"', () => {
      expect(kinds(facts(vac('docked', 'No error')))).not.toContain('vacuum');
      expect(kinds(facts(vac('docked', 'no_error')))).not.toContain('vacuum');
      expect(kinds(facts(vac('docked', 'No_Error')))).not.toContain('vacuum');
    });
  });

  describe('a backup older than 26 hours', () => {
    const backup = (hours: number) => {
      const s = makeState({ now: NOW });
      s.home.backup = { lastSuccessfulAt: new Date(NOW - hours * 3600000).toISOString() };
      return s;
    };
    it('flags 27 hours and not 26', () => {
      expect(homeAttention(facts(backup(27))).find((a) => a.kind === 'backup')).toMatchObject({ hours: 27 });
      expect(kinds(facts(backup(26)))).not.toContain('backup');
    });
  });

  it('orders what is most urgent first and renders in both languages', () => {
    const s = makeState({ now: NOW, heaterOnMinutes: 10, edit: (r) => { rawEntity(r, 'vacuum.dreame_x50').state = 'error'; } });
    s.home.internet = { entityId: 'x', online: false };
    const items = homeAttention(facts(s));
    expect(items.map((a) => a.kind).slice(0, 3)).toEqual(['vacuum', 'internet', 'heater']);
    expect(attentionText(translator('en'), items[1])).toBe('Internet is down');
    expect(attentionText(translator('he'), items[1])).toBe('האינטרנט מנותק');
  });
});
