#!/usr/bin/env node
/**
 * @fileoverview A stand-in for the Echo backend's Home API, so the Home tab can be looked at
 * in a browser without Home Assistant, Vault or Postgres. It answers /api/auth/status as a
 * signed-in admin with the Home module on, and serves /api/home/v2/* (state, actions,
 * history, prefs, image, live Server-Sent Events) and the v1 activity and health feeds from
 * canned data of the Owner's real devices (scripts/home-mock/data.js). Actions change the
 * canned state, the heater's timer counts down and switches itself off, and one action per
 * entity per 2 seconds is enforced (429), as on the real server.
 *
 * Run:   node scripts/home-mock-api.js                (port 5000)
 *        HOME_MOCK_SCENARIO=trouble node scripts/home-mock-api.js   (things needing attention)
 *        HOME_MOCK_SCENARIO=cleaning node scripts/home-mock-api.js  (the vacuum is mid-clean, with a base warning)
 *        (in any scenario, Start or "Clean N rooms" on the vacuum starts a simulated clean)
 * Then:  npm run dev   and open http://localhost:3002/home
 * Not part of any build or image; for review only.
 * @module scripts/home-mock-api
 */

const http = require('http');
const { RAW_DEVICES, buildState, buildActivity, buildHealth } = require('./home-mock/data');

const PORT = Number(process.env.HOME_MOCK_PORT || 5000);
const SCENARIO = process.env.HOME_MOCK_SCENARIO || 'normal';

let raw = RAW_DEVICES();
let prefs = initialPrefs();
let autoOffEnds = {};
const lastAction = new Map();
const clients = new Set();
const flags = { internetDown: false };

/** The Owner's starting choices: control on for the devices already used, two merged */
function initialPrefs() {
  const on = (id) => [id, { controlEnabled: true }];
  return {
    version: 1,
    devices: {
      ...Object.fromEntries(['dev-samsung-tv', 'dev-partner-1', 'dev-switcher', 'dev-vacuum'].map(on)),
      'dev-tcl-tv': { controlEnabled: true, mergeGroup: 'm-bedroom-tv', order: 10 },
      'dev-tcl-cast': { mergeGroup: 'm-bedroom-tv', order: 10 },
    },
  };
}

/** Puts the canned home in the shape of the chosen scenario */
function applyScenario() {
  if (SCENARIO === 'cleaning') {
    beginClean(entityById('vacuum.dreame_x50'), [5, 10], 42, false);
    entityById('sensor.dreame_x50_dirty_water_tank_status').state = 'not_installed';
    return;
  }
  if (SCENARIO !== 'trouble') {
    return;
  }
  const find = (id) => raw.flatMap((d) => d.entities).find((e) => e.entityId === id);
  const heater = find('switch.water_heater');
  heater.state = 'on';
  find('sensor.switcher_power').state = '2400';
  autoOffEnds[heater.entityId] = Date.now() + 42 * 60000;
  const cast = find('media_player.tcl_cast');
  cast.state = 'unavailable';
  cast.lastChangedMinutesAgo = 45;
  const vac = find('vacuum.dreame_x50');
  vac.state = 'error';
  vac.attributes = { battery_level: 41, status: 'Error', error: 'Main brush tangled' };
  flags.internetDown = true;
}

/** Sets a Dreame sensor of the mock vacuum */
const setSensor = (key, value) => {
  const e = entityById(`${key === 'charging_state' ? 'binary_sensor' : 'sensor'}.dreame_x50_${key}`);
  e.state = value;
  e.lastChangedMinutesAgo = 0;
  return e;
};

let cleanTimer = null;

/** Puts the mock vacuum mid-clean and, when asked, lets the progress run to the end */
function beginClean(vac, segments, percent, simulate = true) {
  const rooms = vac.attributes.rooms;
  const first = rooms.find((r) => r.id === segments[0]);
  vac.state = 'cleaning';
  vac.attributes = { ...vac.attributes, status: 'Cleaning', segment_cleaning: segments.length > 0, current_segment: first ? first.id : vac.attributes.current_segment };
  setSensor('status', 'cleaning');
  setSensor('task_status', 'segment_cleaning');
  setSensor('charging_status', 'not_charging');
  setSensor('charging_state', 'off');
  setSensor('current_room', first ? first.name : 'Kitchen');
  setSensor('cleaning_progress', String(percent));
  setSensor('cleaning_time', String(Math.round(percent / 2.3)));
  setSensor('cleaned_area', String(Math.round(percent * 0.3 * 10) / 10));
  if (cleanTimer) {
    clearInterval(cleanTimer);
    cleanTimer = null;
  }
  if (simulate) {
    cleanTimer = setInterval(() => {
      const next = Math.min(100, Number(entityById('sensor.dreame_x50_cleaning_progress').state) + 8);
      setSensor('cleaning_progress', String(next));
      setSensor('cleaned_area', String(Math.round(next * 0.3 * 10) / 10));
      setSensor('cleaning_time', String(Math.round(next / 2.3)));
      ['cleaning_progress', 'cleaned_area', 'cleaning_time'].forEach((k) => push(`sensor.dreame_x50_${k}`));
      if (next >= 100) {
        clearInterval(cleanTimer);
        cleanTimer = null;
        vac.state = 'docked';
        vac.attributes = { ...vac.attributes, status: 'Charging', segment_cleaning: false };
        setSensor('status', 'sleeping');
        setSensor('task_status', 'completed');
        setSensor('cleaning_progress', 'unavailable');
        setSensor('charging_state', 'on');
        push(vac.entityId);
      }
    }, 3000);
  }
}

const entityById = (id) => raw.flatMap((d) => d.entities).find((e) => e.entityId === id);
const state = (includeHidden = false) => {
  const s = buildState(raw, prefs, Date.now(), includeHidden, autoOffEnds);
  if (flags.internetDown) {
    s.home.internet.online = false;
  }
  return s;
};
const deviceOf = (entityId) => state().devices.find((d) => d.entities.some((e) => e.entityId === entityId));
applyScenario();

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(body));
};
const ok = (res, data) => send(res, 200, { success: true, data });
const fail = (res, status, code, message, headers) =>
  send(res, status, { success: false, error: { code, message, timestamp: new Date().toISOString() } }, headers);

/** Tells every open live stream about an entity */
function push(entityId) {
  const e = entityById(entityId);
  const d = deviceOf(entityId);
  if (!e || !d) {
    return;
  }
  const out = d.entities.find((x) => x.entityId === entityId);
  const data = JSON.stringify({
    deviceId: d.id,
    entityId,
    state: e.state,
    available: out.available,
    lastChanged: out.lastChanged,
    attributes: e.attributes,
    autoOff: d.primaryEntityId === entityId ? d.autoOff : undefined,
  });
  for (const c of clients) {
    c.write(`event: entity\ndata: ${data}\n\n`);
  }
}

/** Switches the heater off when its timer ends */
function scheduleAutoOff(entityId, minutes) {
  autoOffEnds[entityId] = Date.now() + minutes * 60000;
  setTimeout(() => {
    if (autoOffEnds[entityId] && autoOffEnds[entityId] <= Date.now() + 500) {
      const e = entityById(entityId);
      e.state = 'off';
      delete autoOffEnds[entityId];
      const power = entityById('sensor.switcher_power');
      power.state = '0';
      push(entityId);
      push(power.entityId);
    }
  }, minutes * 60000 + 200);
}

/** Runs an action on the canned state; returns an error text when it is not allowed */
function act(e, action, body) {
  const allowed = deviceOf(e.entityId).entities.find((x) => x.entityId === e.entityId).actions;
  if (!allowed.includes(action)) {
    return 'not allowed';
  }
  switch (action) {
    case 'turn_on':
      e.state = 'on';
      break;
    case 'turn_off':
      e.state = 'off';
      if (e.platform === 'switcher_kis') {
        delete autoOffEnds[e.entityId];
        entityById('sensor.switcher_power').state = '0';
      }
      break;
    case 'turn_on_with_timer': {
      const minutes = Number(body.minutes);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 90) {
        return 'minutes must be 1 to 90';
      }
      e.state = 'on';
      entityById('sensor.switcher_power').state = '2400';
      scheduleAutoOff(e.entityId, minutes);
      break;
    }
    case 'media_play_pause':
      e.state = e.state === 'playing' ? 'paused' : 'playing';
      break;
    case 'volume_set':
      if (typeof body.volume !== 'number' || body.volume < 0 || body.volume > 1) {
        return 'volume must be 0 to 1';
      }
      e.attributes = { ...e.attributes, volume_level: body.volume };
      break;
    case 'volume_mute':
      e.attributes = { ...e.attributes, is_volume_muted: body.muted === true };
      break;
    case 'select_source':
      if (!(e.attributes.source_list || []).includes(body.source)) {
        return 'unknown source';
      }
      e.attributes = { ...e.attributes, source: body.source };
      break;
    case 'start':
      if (e.platform === 'dreame_vacuum') {
        beginClean(e, [], 1);
      } else {
        e.state = 'cleaning';
        e.attributes = { ...e.attributes, status: 'Cleaning' };
      }
      break;
    case 'clean_segment': {
      const ids = (e.attributes.rooms || []).map((r) => r.id);
      const segments = body.segments;
      if (!Array.isArray(segments) || segments.length < 1 || segments.length > 10 || !segments.every((s) => Number.isInteger(s) && ids.includes(s))) {
        return 'a segment is not one the vacuum reports';
      }
      beginClean(e, segments, 1);
      break;
    }
    case 'locate':
      break;
    case 'pause':
      e.state = 'paused';
      break;
    case 'return_to_base':
      e.state = 'returning';
      setTimeout(() => {
        e.state = 'docked';
        e.attributes = { ...e.attributes, status: 'Charging' };
        push(e.entityId);
      }, 3000);
      break;
    default:
      break;
  }
  e.lastChangedMinutesAgo = 0;
  return null;
}

/** A believable series for a numeric entity */
function history(entityId, hours) {
  const e = entityById(entityId);
  const base = Number(e && e.state) || 0;
  const n = Math.min(60, hours * 4);
  const power = entityId.includes('power');
  const points = Array.from({ length: n }, (_x, i) => ({
    at: new Date(Date.now() - (n - i) * (hours * 3600000) / n).toISOString(),
    state: String(
      power ? (i > n - 8 && base > 0 ? 2400 : 0) : Math.round((base * (0.8 + 0.2 * Math.sin(i / 4)) + Number.EPSILON) * 10) / 10,
    ),
  }));
  return { entityId, points };
}

/** The canned Owner's choices validated the way the server does, roughly */
function validPrefs(doc) {
  return (
    doc && doc.version === 1 && doc.devices && typeof doc.devices === 'object' &&
    Object.entries(doc.devices).every(
      ([id, p]) =>
        raw.some((d) => d.id === id) &&
        Object.keys(p).every((k) => ['name', 'room', 'hidden', 'order', 'controlEnabled', 'mergeGroup'].includes(k)),
    )
  );
}

const readBody = (req) =>
  new Promise((resolve) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
    });
    req.on('end', () => {
      try {
        resolve(s ? JSON.parse(s) : {});
      } catch {
        resolve(null);
      }
    });
  });

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || '*';
  const cors = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type, X-Echo-Request',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    Vary: 'Origin',
  };
  const orig = res.writeHead.bind(res);
  res.writeHead = (status, headers) => orig(status, { ...cors, ...(headers || {}) });
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  const m = (re) => path.match(re);

  if (path === '/api/auth/status') {
    return ok(res, { isAuthenticated: true, homeEnabled: true, user: { id: 'mock', email: 'owner@example.test', name: 'Mock Owner' } });
  }
  if (path === '/api/home/activity') {
    return ok(res, buildActivity(Date.now()));
  }
  if (path === '/api/home/health') {
    return ok(res, buildHealth(Date.now()));
  }
  if (path === '/api/home/v2/state') {
    return ok(res, state(url.searchParams.get('includeHidden') === 'true'));
  }
  if (path === '/api/home/v2/prefs' && req.method === 'GET') {
    return ok(res, prefs);
  }
  if (path === '/api/home/v2/prefs' && req.method === 'PUT') {
    const doc = await readBody(req);
    if (!validPrefs(doc)) {
      return fail(res, 400, 'INVALID_INPUT', 'The document is outside the schema.');
    }
    prefs = doc;
    for (const c of clients) {
      c.write('event: refresh\ndata: {}\n\n');
    }
    return ok(res, prefs);
  }
  let g;
  if ((g = m(/^\/api\/home\/v2\/history\/([^/]+)$/))) {
    const id = decodeURIComponent(g[1]);
    return entityById(id) ? ok(res, history(id, Number(url.searchParams.get('hours') || 24))) : fail(res, 400, 'INVALID_INPUT', 'Unknown entity.');
  }
  if ((g = m(/^\/api\/home\/v2\/entities\/([^/]+)\/image$/))) {
    if (decodeURIComponent(g[1]).startsWith('camera.')) {
      const v = entityById('vacuum.dreame_x50');
      const pct = entityById('sensor.dreame_x50_cleaning_progress').state;
      const map = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="420" viewBox="0 0 600 420"><rect width="600" height="420" fill="#e7ecf5"/><g fill="#fff" stroke="#9aa7bd" stroke-width="3"><rect x="40" y="40" width="200" height="160"/><rect x="240" y="40" width="160" height="160"/><rect x="400" y="40" width="160" height="340"/><rect x="40" y="200" width="360" height="180"/></g><path d="M80 120 L200 120 L200 300 L330 300" fill="none" stroke="#1d4ed8" stroke-width="4" stroke-dasharray="10 6"/><circle cx="330" cy="300" r="10" fill="#15803d"/><text x="20" y="404" font-family="sans-serif" font-size="16" fill="#586172">mock map · ${v.state} · ${pct}% · ${new Date().toLocaleTimeString()}</text></svg>`;
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=15' });
      return res.end(map);
    }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="136" height="136"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1"/><stop offset=".6" stop-color="#ec4899"/><stop offset="1" stop-color="#f59e0b"/></linearGradient></defs><rect width="136" height="136" rx="20" fill="url(#g)"/></svg>';
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=60' });
    return res.end(svg);
  }
  if (path === '/api/home/v2/live') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 5000\n\nevent: hello\ndata: {"connected":true,"heartbeatSeconds":25}\n\n');
    clients.add(res);
    const beat = setInterval(() => res.write(': keepalive\n\n'), 25000);
    req.on('close', () => {
      clearInterval(beat);
      clients.delete(res);
    });
    return undefined;
  }
  if ((g = m(/^\/api\/home\/v2\/entities\/([^/]+)\/actions\/([^/]+)$/)) && req.method === 'POST') {
    const id = decodeURIComponent(g[1]);
    const action = decodeURIComponent(g[2]);
    const e = entityById(id);
    if (!e || !deviceOf(id)) {
      return fail(res, 400, 'INVALID_INPUT', 'Unknown entity.');
    }
    const body = await readBody(req);
    if (body === null) {
      return fail(res, 400, 'INVALID_INPUT', 'Bad JSON.');
    }
    const last = lastAction.get(id) || 0;
    if (Date.now() - last < 2000) {
      return fail(res, 429, 'RATE_LIMITED', 'Wait a moment.', { 'Retry-After': '2' });
    }
    const err = act(e, action, body);
    if (err) {
      return fail(res, 400, 'INVALID_INPUT', err);
    }
    lastAction.set(id, Date.now());
    push(id);
    return ok(res, deviceOf(id));
  }
  if (path === '/__mock/reset') {
    raw = RAW_DEVICES();
    prefs = initialPrefs();
    autoOffEnds = {};
    flags.internetDown = false;
    applyScenario();
    return ok(res, { reset: true });
  }
  return fail(res, 404, 'NOT_FOUND', 'Not part of the Home mock.');
});

server.listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`Home mock API on http://127.0.0.1:${PORT}/api (scenario: ${SCENARIO})\n`);
});
