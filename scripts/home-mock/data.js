/**
 * @fileoverview Canned Home Assistant data of the Owner's real devices (read 2026-12-06), as
 * Home Assistant devices with their entities, and the rules that turn them plus the Owner's
 * choices into the /api/home/v2/state shape. Used by the mock API (scripts/home-mock-api.js)
 * and by the Home tests, so the screenshots and the tests show the same home.
 * Plain CommonJS so node can run it without a build.
 * @module scripts/home-mock/data
 */

const MEDIA_ACTIONS = [
  'turn_on',
  'turn_off',
  'volume_set',
  'volume_mute',
  'select_source',
  'media_play_pause',
  'media_next_track',
  'media_previous_track',
];

/**
 * Creates an entity as a raw Home Assistant device holds it.
 * @param {string} entityId Home Assistant entity id
 * @param {string} name Display name
 * @param {string} state Home Assistant state
 * @param {object} [extra] attributes, category, picture, lastChangedMinutesAgo, platform, key (a Dreame sensor's or map's key)
 * @returns {object} Raw entity
 */
const entity = (entityId, name, state, extra = {}) => ({
  entityId,
  name,
  domain: entityId.split('.')[0],
  state,
  category: extra.category || null,
  attributes: extra.attributes || {},
  picture: extra.picture || null,
  platform: extra.platform || null,
  key: extra.key || null,
  lastChangedMinutesAgo: extra.ago === undefined ? 60 : extra.ago,
});

/** The vacuum's listed sensors: [key, state, attributes] as the Owner's device reports them when docked */
const VACUUM_SENSORS = [
  ['status', 'sleeping'],
  ['task_status', 'completed'],
  ['error', 'no_error'],
  ['battery_level', '100', { unit_of_measurement: '%', device_class: 'battery' }],
  ['charging_status', 'charging_completed'],
  ['current_room', 'מסדרון'],
  ['cleaning_progress', 'unavailable', { unit_of_measurement: '%' }],
  ['cleaning_time', '0', { unit_of_measurement: 'min' }],
  ['cleaned_area', '0', { unit_of_measurement: 'm²' }],
  ['drying_progress', 'unavailable', { unit_of_measurement: '%' }],
  ['drying_left', 'unavailable', { unit_of_measurement: 'min' }],
  ['clean_water_tank_status', 'installed'],
  ['dirty_water_tank_status', 'installed'],
  ['detergent_status', 'installed'],
  ['dust_bag_status', 'installed'],
  ['auto_empty_status', 'idle'],
  ['mop_pad', 'installed'],
  ['self_wash_base_status', 'idle'],
  ['drainage_status', 'idle'],
  ['station_drainage_status', 'idle'],
  ['hot_water_status', 'enabled'],
  ['charging_state', 'on'],
];

/** The Home Assistant devices, with the area each one is in (or none) */
const RAW_DEVICES = () => [
  {
    id: 'dev-samsung-tv',
    name: 'Samsung 7 Series 65"',
    area: 'Living Room',
    manufacturer: 'Samsung',
    model: 'UE65RU7090',
    entities: [
      entity('media_player.living_room_samsung', 'Samsung 7 Series 65"', 'playing', {
        platform: 'samsungtv',
        picture: '/api/home/v2/entities/media_player.living_room_samsung/image',
        attributes: {
          volume_level: 0.3,
          is_volume_muted: false,
          source: 'HDMI 1',
          source_list: ['TV', 'HDMI 1', 'HDMI 2'],
          media_title: 'Kan 11 news',
        },
      }),
      entity('remote.living_room_samsung', 'Samsung remote', 'on', { platform: 'samsungtv' }),
    ],
  },
  {
    id: 'dev-partner-1',
    name: 'Partner TV Box',
    area: 'Living Room',
    manufacturer: 'Partner',
    model: 'Cast box',
    entities: [
      entity('media_player.partner_tv_1', 'Partner TV Box', 'paused', {
        platform: 'cast',
        attributes: { volume_level: 0.18, is_volume_muted: false, media_title: 'Fauda S4' },
      }),
    ],
  },
  {
    id: 'dev-router',
    name: 'TP-Link M9Plus',
    area: 'Living Room',
    manufacturer: 'TP-Link',
    model: 'M9Plus',
    entities: [
      entity('sensor.m9plus_download_speed', 'Download speed', '912.4', {
        platform: 'upnp',
        attributes: { unit_of_measurement: 'Mbit/s' },
      }),
      entity('sensor.m9plus_upload_speed', 'Upload speed', '96.1', {
        platform: 'upnp',
        attributes: { unit_of_measurement: 'Mbit/s' },
      }),
      entity('binary_sensor.m9plus_wan_status', 'WAN status', 'on', {
        platform: 'upnp',
        category: 'diagnostic',
      }),
    ],
  },
  {
    id: 'dev-tcl-tv',
    name: 'TCL TV',
    area: 'Bedroom',
    manufacturer: 'TCL',
    model: '55C635',
    entities: [
      entity('media_player.bedroom_tcl', 'TCL TV', 'off', {
        platform: 'androidtv_remote',
        attributes: { volume_level: 0.15, source_list: ['Netflix', 'YouTube'], app_name: 'Netflix' },
      }),
      entity('remote.bedroom_tcl', 'TCL remote', 'on', { platform: 'androidtv_remote' }),
    ],
  },
  {
    id: 'dev-tcl-cast',
    name: 'TCL cast',
    area: 'Bedroom',
    entities: [
      entity('media_player.tcl_cast', 'TCL cast', 'idle', {
        platform: 'cast',
        attributes: { volume_level: 0.5 },
      }),
    ],
  },
  {
    id: 'dev-switcher',
    name: 'Second floor Switcher Touch',
    area: 'second floor',
    manufacturer: 'Switcher',
    model: 'Touch',
    entities: [
      entity('switch.water_heater', 'Water heater', 'off', { platform: 'switcher_kis', ago: 35 }),
      entity('sensor.switcher_power', 'Power', '0', {
        platform: 'switcher_kis',
        attributes: { unit_of_measurement: 'W', device_class: 'power' },
      }),
      entity('sensor.switcher_current', 'Current', '0', {
        platform: 'switcher_kis',
        attributes: { unit_of_measurement: 'A' },
      }),
      entity('sensor.switcher_shutdown_time', 'Shutdown time', 'unknown', {
        platform: 'switcher_kis',
        category: 'diagnostic',
        attributes: { device_class: 'timestamp' },
      }),
    ],
  },
  {
    id: 'dev-printer-hp',
    name: 'HP Color LaserJet',
    area: 'Mamad',
    manufacturer: 'HP',
    model: 'Color LaserJet Pro',
    entities: [
      entity('sensor.hp_black_cartridge', 'Black cartridge', '80', {
        platform: 'ipp',
        attributes: { unit_of_measurement: '%' },
      }),
      entity('sensor.hp_cyan_cartridge', 'Cyan cartridge', '1', {
        platform: 'ipp',
        attributes: { unit_of_measurement: '%' },
      }),
      entity('sensor.hp_magenta_cartridge', 'Magenta cartridge', '10', {
        platform: 'ipp',
        attributes: { unit_of_measurement: '%' },
      }),
      entity('sensor.hp_yellow_cartridge', 'Yellow cartridge', '1', {
        platform: 'ipp',
        attributes: { unit_of_measurement: '%' },
      }),
      entity('sensor.hp_pages', 'Pages printed', '8214', { platform: 'ipp', category: 'diagnostic' }),
    ],
  },
  {
    id: 'dev-partner-2',
    name: 'Partner TV Box 2',
    area: null,
    manufacturer: 'Partner',
    entities: [entity('media_player.partner_tv_2', 'Partner TV Box 2', 'off', { platform: 'cast', attributes: { volume_level: 0.2 } })],
  },
  {
    id: 'dev-vacuum',
    name: 'Dreame X50',
    area: 'Whole home',
    manufacturer: 'Dreame',
    model: 'X50 Ultra',
    // The Owner's Dreame X50 Ultra Complete as the server passes it (read 2026-12-12): the vacuum, the listed
    // read-only sensors and the live map; the other ~240 entities of the device are dropped by the server
    entities: [
      entity('vacuum.dreame_x50', 'Dreame X50', 'docked', {
        platform: 'dreame_vacuum',
        attributes: {
          status: 'sleeping',
          error: 'No error',
          has_error: false,
          current_segment: 4,
          segment_cleaning: false,
          zone_cleaning: false,
          washing: false,
          drying: false,
          returning_to_wash: false,
          low_water_warning: 'No warning',
          cleaning_mode: 'Sweeping and mopping',
          suction_level: 'Strong',
          mop_pad: true,
          mop_pad_humidity: 'Wet',
          cleaning_time: 0,
          cleaned_area: 0,
          cleaning_sequence: [2, 5, 4, 7, 9, 10],
          selected_map: 'קומה 1',
          rooms: [
            { id: 2, name: 'ממד', icon: 'mdi:home-outline' },
            { id: 3, name: 'Room 3' },
            { id: 4, name: 'מסדרון' },
            { id: 5, name: 'Kitchen', icon: 'mdi:chef-hat' },
            { id: 7, name: 'כניסה' },
            { id: 9, name: 'Dining Room' },
            { id: 10, name: 'Living Room', icon: 'mdi:sofa-outline' },
          ],
        },
      }),
      ...VACUUM_SENSORS.map(([key, state, attributes]) =>
        entity(`${key === 'charging_state' ? 'binary_sensor' : 'sensor'}.dreame_x50_${key}`, key, state, {
          platform: 'dreame_vacuum',
          key,
          attributes: attributes || {},
        }),
      ),
      entity('camera.dreame_x50_map', 'Map', 'idle', {
        platform: 'dreame_vacuum',
        key: 'map',
        picture: '/api/home/v2/entities/camera.dreame_x50_map/image',
      }),
    ],
  },
];

/** Which actions an entity supports when control is on (the fence's table, simplified) */
const actionsFor = (e) => {
  switch (e.domain) {
    case 'switch':
      return ['turn_on', 'turn_off', ...(e.platform === 'switcher_kis' ? ['turn_on_with_timer'] : [])];
    case 'light':
      return ['turn_on', 'turn_off'];
    case 'media_player':
      return e.platform === 'cast' ? MEDIA_ACTIONS.filter((a) => a !== 'select_source') : MEDIA_ACTIONS;
    case 'remote':
      return ['turn_on', 'turn_off', 'send_command'];
    case 'climate':
      return ['turn_on', 'turn_off', 'set_hvac_mode', 'set_temperature'];
    case 'vacuum':
      return ['start', 'pause', 'stop', 'return_to_base', 'locate', ...(e.platform === 'dreame_vacuum' ? ['clean_segment'] : [])];
    default:
      return [];
  }
};

const RANK = ['climate', 'vacuum', 'media_player', 'light', 'fan', 'switch', 'remote', 'camera', 'sensor', 'binary_sensor'];

/**
 * Builds the /state answer from the raw devices and the Owner's choices.
 * @param {object[]} raw The raw devices (mutable state of the mock)
 * @param {{devices: Object<string, object>}} prefs The Owner's choices
 * @param {number} now Current time (ms)
 * @param {boolean} includeHidden Also list hidden devices
 * @param {Object<string, number>} autoOffEnds Heater switch-off time (ms) per entity id
 * @returns {object} State as the v2 API returns it
 */
function buildState(raw, prefs, now, includeHidden, autoOffEnds = {}) {
  const pref = (id) => prefs.devices[id] || {};
  const show = (devs, hidden) => {
    const groups = new Map();
    const singles = [];
    for (const d of devs) {
      const g = pref(d.id).mergeGroup;
      if (g) {
        groups.set(g, [...(groups.get(g) || []), d]);
      } else {
        singles.push([d]);
      }
    }
    const sets = [...singles, ...groups.values()];
    return sets.map((set) => {
      const first = set[0];
      const control = set.some((d) => pref(d.id).controlEnabled === true);
      const entities = set
        .flatMap((d) => d.entities.map((e) => ({ d, e })))
        .sort((a, b) => {
          const ca = a.e.category ? 1 : 0;
          const cb = b.e.category ? 1 : 0;
          return ca - cb || RANK.indexOf(a.e.domain) - RANK.indexOf(b.e.domain);
        })
        .map(({ d, e }) => {
          const enabled = pref(d.id).controlEnabled === true && !hidden;
          const actions = !e.category && enabled ? actionsFor(e) : [];
          return {
            entityId: e.entityId,
            name: e.name,
            domain: e.domain,
            state: e.state,
            available: e.state !== 'unavailable' && e.state !== 'unknown',
            lastChanged: new Date(now - e.lastChangedMinutesAgo * 60000).toISOString(),
            category: e.category,
            readOnly: actions.length === 0,
            actions,
            attributes: e.attributes,
            picture: e.picture,
            ...(e.key ? { key: e.key } : {}),
          };
        });
      const primary = entities.find((x) => !x.category);
      const end = primary && autoOffEnds[primary.entityId];
      return {
        id: first.id,
        name: pref(first.id).name || first.name,
        room: pref(first.id).room || first.area || 'Other',
        kind: (primary || entities[0]).domain,
        order: pref(first.id).order === undefined ? 1000 : pref(first.id).order,
        hidden: hidden,
        controlEnabled: control,
        available: primary ? primary.available : true,
        manufacturer: first.manufacturer || null,
        model: first.model || null,
        primaryEntityId: primary ? primary.entityId : null,
        autoOff:
          end && end > now && primary.state === 'on'
            ? { at: new Date(end).toISOString(), secondsLeft: Math.round((end - now) / 1000) }
            : null,
        sourceDeviceIds: set.map((d) => d.id),
        entities,
      };
    });
  };
  const hiddenIds = new Set(raw.filter((d) => pref(d.id).hidden).map((d) => d.id));
  const visible = show(raw.filter((d) => !hiddenIds.has(d.id)), false).sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name),
  );
  const rooms = [];
  for (const d of visible) {
    let r = rooms.find((x) => x.name === d.room);
    if (!r) {
      r = { name: d.room, deviceIds: [] };
      rooms.push(r);
    }
    r.deviceIds.push(d.id);
  }
  return {
    fetchedAt: new Date(now).toISOString(),
    rooms,
    devices: visible,
    hiddenDevices: includeHidden ? show(raw.filter((d) => hiddenIds.has(d.id)), true) : [],
    home: {
      weather: { entityId: 'weather.home', condition: 'partlycloudy', temperature: 18, temperatureUnit: 'C', humidity: 52 },
      sun: {
        state: 'above_horizon',
        nextRising: new Date(now + 15 * 3600000).toISOString(),
        nextSetting: new Date(now + 4 * 3600000).toISOString(),
      },
      internet: { entityId: 'binary_sensor.m9plus_wan_status', online: true },
      backup: {
        state: 'idle',
        lastSuccessfulAt: new Date(now - 5 * 3600000).toISOString(),
        nextScheduledAt: new Date(now + 19 * 3600000).toISOString(),
      },
    },
  };
}

/**
 * The v1 activity feed, canned.
 * @param {number} now Current time (ms)
 * @returns {{entries: object[]}} Feed
 */
function buildActivity(now) {
  const at = (min) => new Date(now - min * 60000).toISOString();
  const e = (min, label, state, message, kind) => ({
    when: at(min),
    deviceId: label.toLowerCase().replace(/\s+/g, '-'),
    label,
    state,
    message,
    actor: { kind, name: kind },
  });
  return {
    entries: [
      e(40, 'Water heater', 'off', 'turned off', 'ai'),
      e(95, 'Router', 'on', 'came back online', 'device'),
      e(130, 'Water heater', 'off', 'turned off', 'owner'),
      e(165, 'Water heater', 'on', 'turned on', 'owner'),
      e(170, 'Samsung 7 Series 65"', 'playing', 'started playing', 'echo'),
    ],
  };
}

/**
 * The v1 health answer.
 * @param {number} now Current time (ms)
 * @returns {object} Health
 */
const buildHealth = (now) => ({
  reachable: true,
  version: '2026.12.0',
  lastBackupAt: new Date(now - 5 * 3600000).toISOString(),
  checkedAt: new Date(now).toISOString(),
  homeAssistantAuth: null,
});

module.exports = { RAW_DEVICES, buildState, buildActivity, buildHealth, actionsFor };
