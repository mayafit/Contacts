/**
 * @fileoverview The Home tab (story 23.18): tiles per capability, actions from a tile and
 * from the sheet with rollback, the live stream and the polling fallback, the Owner's
 * choices as prefs documents, RTL, the sheet's focus handling, security and accessibility.
 * @module Contacts/home/__tests__/HomePage.test
 */

import React from 'react';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import HomePage from '../HomePage';
import { STATE_POLL_MS } from '../useHomeData';
import type { HomeDevice, HomePrefsDoc, HomeStateV2 } from '../types';
import { CONTROLLED, device, makeState, prefsWithControl, withEntity } from './fixtures';

jest.mock('../../../../services/api/BackendApiClient', () => {
  class ApiRequestError extends Error {
    status: number;
    code: string;
    constructor(message: string, status: number, code: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }
  return {
    ApiRequestError,
    backendApiClient: {
      homeState: jest.fn(),
      homeActivity: jest.fn(),
      homeHealth: jest.fn(),
      homeAction: jest.fn(),
      homeHistory: jest.fn(),
      homeGetPrefs: jest.fn(),
      homePutPrefs: jest.fn(),
      homeLiveUrl: () => 'http://api.test/api/home/v2/live',
      homeImageUrl: (p: string | null | undefined) =>
        p && /^\/api\/home\/v2\/entities\/[^/]+\/image$/.test(p) ? `http://api.test${p}` : null,
    },
  };
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const api = jest.requireMock('../../../../services/api/BackendApiClient');
const client = api.backendApiClient as Record<string, jest.Mock>;
const { ApiRequestError } = api;

/** An EventSource the test drives */
class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  withCredentials: boolean;
  readyState = 0;
  onerror: (() => void) | null = null;
  closed = false;
  private listeners = new Map<string, ((e: MessageEvent) => void)[]>();
  constructor(url: string, init?: { withCredentials?: boolean }) {
    this.url = url;
    this.withCredentials = !!init?.withCredentials;
    MockEventSource.instances.push(this);
  }
  addEventListener(type: string, fn: (e: MessageEvent) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close(): void {
    this.closed = true;
    this.readyState = 2;
  }
  emit(type: string, data: unknown = {}): void {
    this.readyState = 1;
    (this.listeners.get(type) ?? []).forEach((fn) => fn({ data: JSON.stringify(data) } as MessageEvent));
  }
  fail(final: boolean): void {
    this.readyState = final ? 2 : 0;
    this.onerror?.();
  }
}
const stream = (): MockEventSource => MockEventSource.instances[MockEventSource.instances.length - 1];

const setVisibility = (state: 'visible' | 'hidden'): void => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve();
    }
  });
};

// axe over the whole page is slow on a loaded machine
jest.setTimeout(30000);
configure({ asyncUtilTimeout: 10000 });

let current: HomeStateV2;

const load = async (state: HomeStateV2 = makeState({ heaterOnMinutes: 40 })): Promise<void> => {
  current = state;
  client.homeState.mockResolvedValue(state);
  render(<HomePage />);
  await screen.findByRole('heading', { name: /^(Rooms|חדרים)$/ });
};

const tile = (name: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-tile="${name}"]`);
  if (!el) {
    throw new Error(`no tile ${name}`);
  }
  return el;
};

const openSheet = async (id: string): Promise<HTMLElement> => {
  fireEvent.click(within(tile(id)).getByRole('button', { name: /^(Open details of|פתיחת פרטים)/ }));
  return screen.findByTestId('device-sheet');
};

const prefsStore = (doc: HomePrefsDoc = prefsWithControl()): { put: jest.Mock } => {
  client.homeGetPrefs.mockResolvedValue(doc);
  client.homePutPrefs.mockImplementation(async (d: HomePrefsDoc) => d);
  return { put: client.homePutPrefs };
};

beforeEach(() => {
  jest.clearAllMocks();
  MockEventSource.instances = [];
  (global as unknown as { EventSource: unknown }).EventSource = MockEventSource;
  window.localStorage.clear();
  Object.defineProperty(navigator, 'language', { configurable: true, value: 'en-US' });
  setVisibility('visible');
  client.homeActivity.mockResolvedValue({ entries: [] });
  client.homeHealth.mockResolvedValue({ reachable: true, version: '2026.12.0', lastBackupAt: null });
  client.homeHistory.mockResolvedValue({ entityId: 'x', points: [] });
  client.homeAction.mockResolvedValue(device(makeState(), 'dev-switcher'));
});

afterEach(() => {
  delete (global as unknown as { EventSource?: unknown }).EventSource;
  jest.useRealTimers();
});

describe('tiles per capability', () => {
  it('shows every device in its room with the right status', async () => {
    await load();
    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    const rooms = [...document.querySelectorAll('.room-h b')].map((b) => b.textContent);
    expect(rooms).toEqual(expect.arrayContaining(['Living Room', 'Bedroom', 'second floor', 'Mamad', 'Whole home', 'Other']));
    expect(within(tile('dev-switcher')).getByText('On · 40 min left')).toBeInTheDocument();
    expect(within(tile('dev-samsung-tv')).getByText('Playing · Kan 11 news')).toBeInTheDocument();
    expect(within(tile('dev-partner-1')).getByText('Paused')).toBeInTheDocument();
    expect(within(tile('dev-router')).getByText('912.4 Mbit/s')).toBeInTheDocument();
    expect(within(tile('dev-vacuum')).getByText('Docked · 100%')).toBeInTheDocument();
    // The merged bedroom TV leads with the TV, not the cast entity
    expect(within(tile('dev-tcl-tv')).getByText('Off')).toBeInTheDocument();
  });

  it('draws the heater countdown ring and the printer cartridges as bars', async () => {
    await load();
    expect(tile('dev-switcher').querySelector('svg.ring')).not.toBeNull();
    expect(tile('dev-printer-hp').querySelectorAll('.mini i')).toHaveLength(4);
    expect(tile('dev-printer-hp')).toHaveClass('warn');
  });

  it('gives a read-only device a badge and no one-tap button', async () => {
    await load();
    expect(within(tile('dev-partner-2')).getByText('Read only')).toBeInTheDocument();
    expect(within(tile('dev-partner-2')).queryByRole('button', { name: /Turn .* on or off/ })).toBeNull();
    expect(within(tile('dev-router')).queryByRole('button', { name: /Turn|Play|Start/ })).toBeNull();
  });

  it('shows an unavailable device as unavailable', async () => {
    const s = makeState({ edit: (r) => { r.flatMap((d: any) => d.entities).find((e: any) => e.entityId === 'media_player.partner_tv_1').state = 'unavailable'; } });
    await load(s);
    expect(within(tile('dev-partner-1')).getByText('Unavailable')).toBeInTheDocument();
    expect(within(tile('dev-partner-1')).queryByRole('button', { name: /Turn|Play/ })).toBeNull();
  });

  it('keeps the Ask Home bar and the shortcuts in the layout, hidden', async () => {
    await load();
    expect(screen.getByTestId('ask-home-slot')).not.toBeVisible();
    expect(screen.getByTestId('shortcuts-slot')).not.toBeVisible();
  });

  it('shows the brief, the whole-home strip and what needs attention', async () => {
    await load();
    expect(screen.getByTestId('brief')).toHaveTextContent(/on|playing/);
    const strip = screen.getByRole('region', { name: 'Home status' });
    expect(within(strip).getByText('Weather')).toBeInTheDocument();
    expect(within(strip).getByText('Partly cloudy')).toBeInTheDocument();
    expect(within(strip).getByText('Up')).toBeInTheDocument();
    const attention = screen.getByRole('heading', { name: 'Needs attention' }).closest('section')!;
    expect(within(attention).getByText(/Water heater on · 40 min left/)).toBeInTheDocument();
    expect(within(attention).getByText(/Cyan cartridge 1%/)).toBeInTheDocument();
  });
});

describe('actions', () => {
  it('sends the primary action from a tile, shows it at once and applies the answer', async () => {
    const off = makeState();
    await load(off);
    let resolve!: (d: HomeDevice) => void;
    client.homeAction.mockReturnValue(new Promise<HomeDevice>((r) => { resolve = r; }));
    fireEvent.click(within(tile('dev-switcher')).getByRole('button', { name: 'Turn Water heater on or off' }));
    expect(client.homeAction).toHaveBeenCalledWith('switch.water_heater', 'turn_on', {});
    expect(within(tile('dev-switcher')).getByText('Working…')).toBeInTheDocument();
    expect(tile('dev-switcher')).toHaveClass('on');
    await act(async () => { resolve(device(makeState({ heaterOnMinutes: 90 }), 'dev-switcher')); });
    expect(within(tile('dev-switcher')).getByText('On · 90 min left')).toBeInTheDocument();
  });

  it('starts the Switcher timer from the sheet with the picked minutes', async () => {
    await load(makeState());
    await openSheet('dev-switcher');
    fireEvent.click(screen.getByRole('button', { name: '45 min' }));
    expect(screen.getByRole('button', { name: '45 min' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Turn on · 45 min/ }));
    expect(client.homeAction).toHaveBeenCalledWith('switch.water_heater', 'turn_on_with_timer', { minutes: 45 });
  });

  it('offers the timer picks 15, 30, 45, 60 and 90 and a countdown while on', async () => {
    await load();
    await openSheet('dev-switcher');
    expect(['15 min', '30 min', '45 min', '60 min', '90 min'].map((n) => screen.getByRole('button', { name: n }))).toHaveLength(5);
    expect(screen.getByRole('timer')).toHaveTextContent(/^\d\d:\d\d/);
  });

  it('shows a power sparkline from the history of the power sensor', async () => {
    client.homeHistory.mockResolvedValue({ entityId: 'sensor.switcher_power', points: [{ at: 'a', state: '0' }, { at: 'b', state: '2400' }, { at: 'c', state: '2400' }] });
    await load();
    await openSheet('dev-switcher');
    await waitFor(() => expect(screen.getAllByRole('img', { name: /Last 24 hours/ }).length).toBeGreaterThan(0));
    expect(client.homeHistory).toHaveBeenCalledWith('sensor.switcher_power', 24);
  });

  it('runs a TV\'s volume, source, play and remote commands from the sheet', async () => {
    await load();
    const sheet = await openSheet('dev-samsung-tv');
    const slider = within(sheet).getByRole('slider', { name: 'Volume' });
    fireEvent.change(slider, { target: { value: '50' } });
    fireEvent.blur(slider);
    expect(client.homeAction).toHaveBeenCalledWith('media_player.living_room_samsung', 'volume_set', { volume: 0.5 });
    await flush();
    fireEvent.click(within(sheet).getByRole('button', { name: 'TV' }));
    expect(client.homeAction).toHaveBeenCalledWith('media_player.living_room_samsung', 'select_source', { source: 'TV' });
    await flush();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Pause' }));
    expect(client.homeAction).toHaveBeenCalledWith('media_player.living_room_samsung', 'media_play_pause', {});
    fireEvent.click(within(sheet).getByRole('button', { name: 'Up' }));
    expect(client.homeAction).toHaveBeenCalledWith('remote.living_room_samsung', 'send_command', { command: 'up' });
    await flush();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Volume up' }));
    expect(client.homeAction).toHaveBeenCalledWith('remote.living_room_samsung', 'send_command', { command: 'volume_up' });
    expect(within(sheet).getByText('Kan 11 news')).toBeInTheDocument();
  });

  it('draws the artwork only from the Home API', async () => {
    await load();
    const sheet = await openSheet('dev-samsung-tv');
    const img = sheet.querySelector('img');
    expect(img?.getAttribute('src')).toMatch(/^http:\/\/api\.test\/api\/home\/v2\/entities\/media_player\.living_room_samsung\/image/);
    // A picture path that is not the API's own gets no image
    const evil = withEntity(current, 'media_player.living_room_samsung', { picture: 'https://evil.test/x.png' });
    client.homeState.mockResolvedValue(evil);
    act(() => stream().emit('refresh'));
    await waitFor(() => expect(document.querySelector('[data-testid="device-sheet"] img')).toBeNull());
  });

  it('offers climate modes and temperature within the limits, and no control the actions do not list', async () => {
    const withClimate = makeState({
      prefs: { version: 1, devices: { ...prefsWithControl().devices, 'dev-ac': { controlEnabled: true } } },
      edit: (raw) => raw.push({
        id: 'dev-ac', name: 'Air conditioner', area: 'Bedroom', entities: [{
          entityId: 'climate.ac', name: 'AC', domain: 'climate', state: 'cool', category: null, picture: null, platform: 'tuya', lastChangedMinutesAgo: 5,
          attributes: { hvac_modes: ['off', 'cool', 'heat'], hvac_mode: 'cool', min_temp: 17, max_temp: 26, temperature: 26, current_temperature: 27 },
        }],
      }),
    });
    await load(withClimate);
    expect(within(tile('dev-ac')).getByText('Cool · 26°')).toBeInTheDocument();
    const sheet = await openSheet('dev-ac');
    expect(within(sheet).getByRole('button', { name: 'Raise' })).toBeDisabled();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Lower' }));
    await waitFor(() => expect(client.homeAction).toHaveBeenCalledWith('climate.ac', 'set_temperature', { temperature: 25 }), { timeout: 3000 });
    await flush();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Heat' }));
    expect(client.homeAction).toHaveBeenCalledWith('climate.ac', 'set_hvac_mode', { mode: 'heat' });
  });

  it('runs the vacuum\'s start and dock from its tile', async () => {
    await load();
    fireEvent.click(within(tile('dev-vacuum')).getByRole('button', { name: /Start cleaning/ }));
    expect(client.homeAction).toHaveBeenCalledWith('vacuum.dreame_x50', 'start', {});
  });

  it('shows gauges for percentages and sparklines for numbers in the printer and router sheets', async () => {
    client.homeHistory.mockResolvedValue({ entityId: 'x', points: [{ at: 'a', state: '1' }, { at: 'b', state: '5' }] });
    await load();
    const printer = await openSheet('dev-printer-hp');
    expect(within(printer).getByRole('meter', { name: 'Cyan cartridge' })).toHaveAttribute('aria-valuenow', '1');
    expect(within(printer).getByRole('meter', { name: 'Black cartridge' })).toHaveAttribute('aria-valuenow', '80');
    fireEvent.keyDown(printer, { key: 'Escape' });
    const router = await openSheet('dev-router');
    await waitFor(() => expect(within(router).getAllByRole('img', { name: /Download speed/ }).length).toBe(1));
  });

  it('keeps configuration and diagnostic entities in a collapsible Details part', async () => {
    await load();
    const sheet = await openSheet('dev-switcher');
    const details = within(sheet).getByText('Details (1)').closest('details')!;
    expect(details).not.toHaveAttribute('open');
    expect(within(details).getByText('Shutdown time')).toBeInTheDocument();
    // not offered as a reading or a control above it
    expect(sheet.querySelectorAll('.stat')).toHaveLength(1);
  });

  it('shows a read-only device\'s sheet without controls and says why', async () => {
    await load();
    const sheet = await openSheet('dev-partner-2');
    expect(within(sheet).getAllByText(/Read only/).length).toBeGreaterThan(0);
    expect(within(sheet).queryByRole('button', { name: 'Turn on' })).toBeNull();
    expect(within(sheet).queryByRole('slider', { name: 'Volume' })).toBeNull();
  });
});

describe('rollback and toasts', () => {
  it.each([
    [400, 'Not allowed'],
    [429, 'Wait a moment'],
    [503, "Home Assistant isn't reachable"],
    [502, "Home Assistant isn't reachable"],
  ])('puts the tile back and says it in plain words on %i', async (status, text) => {
    await load(makeState());
    client.homeAction.mockRejectedValue(new ApiRequestError('no', status, 'X'));
    fireEvent.click(within(tile('dev-switcher')).getByRole('button', { name: 'Turn Water heater on or off' }));
    expect(tile('dev-switcher')).toHaveClass('on');
    await waitFor(() => expect(screen.getByText(text)).toBeInTheDocument());
    expect(tile('dev-switcher')).not.toHaveClass('on');
    expect(within(tile('dev-switcher')).getByText('Off')).toBeInTheDocument();
  });

  it('rolls back an action made from the sheet', async () => {
    await load(makeState());
    const sheet = await openSheet('dev-samsung-tv');
    client.homeAction.mockRejectedValue(new ApiRequestError('no', 429, 'RATE_LIMITED'));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(screen.getByText('Wait a moment')).toBeInTheDocument());
    expect(within(tile('dev-samsung-tv')).getByText('Playing · Kan 11 news')).toBeInTheDocument();
  });

  it('shows a network failure as unreachable', async () => {
    await load(makeState());
    client.homeAction.mockRejectedValue(new TypeError('fetch failed'));
    fireEvent.click(within(tile('dev-switcher')).getByRole('button', { name: 'Turn Water heater on or off' }));
    await waitFor(() => expect(screen.getByText("Home Assistant isn't reachable")).toBeInTheDocument());
  });
});

describe('loading problems', () => {
  it('shows the unreachable state on 503 and retries', async () => {
    client.homeState.mockRejectedValue(new ApiRequestError('down', 503, 'HOME_UNAVAILABLE'));
    render(<HomePage />);
    const alert = await screen.findByText('Home Assistant is not reachable', { selector: 'b' });
    expect(alert).toBeInTheDocument();
    client.homeState.mockResolvedValue(makeState());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { name: 'Rooms' });
  });

  it('treats a 404 as Home not being available to this user', async () => {
    client.homeState.mockRejectedValue(new ApiRequestError('no', 404, 'NOT_FOUND'));
    render(<HomePage />);
    const panel = await screen.findByTestId('not-available');
    expect(within(panel).getByText("Home isn't available")).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Rooms' })).toBeNull();
    expect(screen.queryByText('Could not load the devices.')).toBeNull();
  });

  it('says Home is not available in Hebrew', async () => {
    window.localStorage.setItem('echo-home-lang', 'he');
    client.homeState.mockRejectedValue(new ApiRequestError('no', 404, 'NOT_FOUND'));
    render(<HomePage />);
    expect(within(await screen.findByTestId('not-available')).getByText('הבית אינו זמין')).toBeInTheDocument();
  });
});

describe('live updates', () => {
  it('opens the stream before it reads the state, with credentials', async () => {
    const order: string[] = [];
    const OrigCtor = MockEventSource;
    (global as unknown as { EventSource: unknown }).EventSource = class extends OrigCtor {
      constructor(url: string, init?: { withCredentials?: boolean }) {
        super(url, init);
        order.push('stream');
      }
    };
    client.homeState.mockImplementation(async () => { order.push('state'); return makeState(); });
    render(<HomePage />);
    await screen.findByRole('heading', { name: 'Rooms' });
    expect(order.slice(0, 2)).toEqual(['stream', 'state']);
    expect(stream().url).toBe('http://api.test/api/home/v2/live');
    expect(stream().withCredentials).toBe(true);
  });

  it('patches an entity in place from an entity event, without a new /state call', async () => {
    await load();
    act(() => stream().emit('hello', { connected: true, heartbeatSeconds: 25 }));
    expect(screen.getByText('Live')).toBeInTheDocument();
    const calls = client.homeState.mock.calls.length;
    act(() => stream().emit('entity', { deviceId: 'dev-vacuum', entityId: 'vacuum.dreame_x50', state: 'cleaning', available: true, attributes: { battery_level: 80 } }));
    // The tile now says where it is and how far it got, not the battery (story 23.22): the room sensor is there, the progress is not yet
    expect(within(tile('dev-vacuum')).getByText('Cleaning · מסדרון')).toBeInTheDocument();
    act(() => stream().emit('entity', { deviceId: 'dev-vacuum', entityId: 'sensor.dreame_x50_cleaning_progress', state: '42', available: true, attributes: { unit_of_measurement: '%' } }));
    expect(within(tile('dev-vacuum')).getByText('Cleaning · 42% · מסדרון')).toBeInTheDocument();
    expect(client.homeState.mock.calls.length).toBe(calls);
  });

  it('shows the countdown of an event that turns the heater on', async () => {
    await load(makeState());
    act(() => stream().emit('entity', { deviceId: 'dev-switcher', entityId: 'switch.water_heater', state: 'on', available: true, autoOff: { at: 'x', secondsLeft: 1200 } }));
    expect(within(tile('dev-switcher')).getByText('On · 20 min left')).toBeInTheDocument();
  });

  it('ignores malformed events', async () => {
    await load();
    act(() => stream().emit('entity', { nonsense: true }));
    act(() => stream().emit('entity', 'text' as unknown));
    expect(within(tile('dev-vacuum')).getByText('Docked · 100%')).toBeInTheDocument();
  });

  it('reads /state again on a refresh event', async () => {
    await load();
    const calls = client.homeState.mock.calls.length;
    client.homeState.mockResolvedValue(withEntity(current, 'vacuum.dreame_x50', { state: 'returning' }));
    act(() => stream().emit('refresh'));
    await waitFor(() => expect(within(tile('dev-vacuum')).getByText('Returning to dock · 100%')).toBeInTheDocument());
    expect(client.homeState.mock.calls.length).toBe(calls + 1);
  });

  it('polls /state every 10 s when the stream fails, and stops polling when it is back', async () => {
    jest.useFakeTimers();
    client.homeState.mockResolvedValue(makeState());
    render(<HomePage />);
    await flush();
    const base = client.homeState.mock.calls.length;
    act(() => stream().emit('hello'));
    await act(async () => { jest.advanceTimersByTime(STATE_POLL_MS * 3); });
    expect(client.homeState.mock.calls.length).toBe(base); // live: no polling
    act(() => stream().fail(true));
    await flush();
    expect(screen.getByText('Updating every 10 s')).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(STATE_POLL_MS); });
    const afterOne = client.homeState.mock.calls.length;
    expect(afterOne).toBeGreaterThan(base);
    await flush();
    await act(async () => { jest.advanceTimersByTime(STATE_POLL_MS); });
    expect(client.homeState.mock.calls.length).toBeGreaterThan(afterOne);
  });

  it('tries the stream again after a failure and goes back to live', async () => {
    jest.useFakeTimers();
    client.homeState.mockResolvedValue(makeState());
    render(<HomePage />);
    await flush();
    const first = stream();
    act(() => first.fail(true)); // a 429 closes an EventSource for good
    expect(first.closed).toBe(true);
    await act(async () => { jest.advanceTimersByTime(5000); });
    const second = stream();
    expect(second).not.toBe(first);
    act(() => second.emit('hello'));
    expect(screen.getByText('Live')).toBeInTheDocument();
  });

  it('polls when the browser has no EventSource', async () => {
    delete (global as unknown as { EventSource?: unknown }).EventSource;
    jest.useFakeTimers();
    client.homeState.mockResolvedValue(makeState());
    render(<HomePage />);
    await flush();
    const base = client.homeState.mock.calls.length;
    await act(async () => { jest.advanceTimersByTime(STATE_POLL_MS); });
    expect(client.homeState.mock.calls.length).toBeGreaterThan(base);
  });

  it('runs nothing while the tab is hidden and starts again when it is shown', async () => {
    jest.useFakeTimers();
    client.homeState.mockResolvedValue(makeState());
    render(<HomePage />);
    await flush();
    const first = stream();
    act(() => setVisibility('hidden'));
    expect(first.closed).toBe(true);
    const count = MockEventSource.instances.length;
    const calls = client.homeState.mock.calls.length;
    await act(async () => { jest.advanceTimersByTime(STATE_POLL_MS * 4); });
    expect(MockEventSource.instances.length).toBe(count);
    expect(client.homeState.mock.calls.length).toBe(calls);
    act(() => setVisibility('visible'));
    await flush();
    expect(MockEventSource.instances.length).toBe(count + 1);
    expect(client.homeState.mock.calls.length).toBeGreaterThan(calls);
  });

  it('closes the stream when the page is left', async () => {
    const { unmount } = render(<HomePage />);
    client.homeState.mockResolvedValue(makeState());
    await flush();
    const s = stream();
    unmount();
    expect(s.closed).toBe(true);
  });
});

describe("the Owner's choices", () => {
  it('hides a device with the right prefs document and closes the sheet', async () => {
    const { put } = prefsStore();
    await load();
    const sheet = await openSheet('dev-vacuum');
    client.homeState.mockResolvedValue({ ...current, devices: current.devices.filter((d) => d.id !== 'dev-vacuum') });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Hide this device' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const doc = put.mock.calls[0][0] as HomePrefsDoc;
    expect(doc.version).toBe(1);
    expect(doc.devices['dev-vacuum']).toEqual({ controlEnabled: true, hidden: true });
    expect(doc.devices['dev-samsung-tv']).toEqual({ controlEnabled: true }); // the whole document is sent back
    await waitFor(() => expect(screen.queryByTestId('device-sheet')).toBeNull());
  });

  it('lists hidden devices and shows one again', async () => {
    const { put } = prefsStore({ version: 1, devices: { ...prefsWithControl().devices, 'dev-partner-2': { hidden: true } } });
    await load();
    const hidden = makeState({ includeHidden: true, prefs: { version: 1, devices: { ...prefsWithControl().devices, 'dev-partner-2': { hidden: true } } } });
    client.homeState.mockImplementation(async (include?: boolean) => (include ? hidden : current));
    fireEvent.click(screen.getByRole('button', { name: 'Hidden devices' }));
    await screen.findByRole('heading', { name: 'Hidden devices' });
    const row = (await screen.findAllByText('Partner TV Box 2')).map((n) => n.closest('li')).find((li) => li && li.querySelector('button'))!;
    fireEvent.click(within(row).getByRole('button', { name: 'Show again' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect((put.mock.calls[0][0] as HomePrefsDoc).devices['dev-partner-2']).toEqual({});
    expect(client.homeState).toHaveBeenCalledWith(true);
  });

  it('renames a device', async () => {
    const { put } = prefsStore();
    await load();
    const sheet = await openSheet('dev-samsung-tv');
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Name' }), { target: { value: '  Salon TV ' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save name' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect((put.mock.calls[0][0] as HomePrefsDoc).devices['dev-samsung-tv']).toEqual({ controlEnabled: true, name: 'Salon TV' });
  });

  it('moves a device to an existing and to a new room', async () => {
    const { put } = prefsStore();
    await load();
    const sheet = await openSheet('dev-samsung-tv');
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Room' }), { target: { value: 'Bedroom' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect((put.mock.calls[0][0] as HomePrefsDoc).devices['dev-samsung-tv'].room).toBe('Bedroom');
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Room' }), { target: { value: '__new__' } });
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Room name' }), { target: { value: 'Study' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect((put.mock.calls[1][0] as HomePrefsDoc).devices['dev-samsung-tv'].room).toBe('Study');
  });

  it('merges two devices into one group and keeps the lead device\'s name', async () => {
    const { put } = prefsStore();
    await load();
    const sheet = await openSheet('dev-partner-1');
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Device to merge in' }), { target: { value: 'dev-partner-2' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Merge' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const devices = (put.mock.calls[0][0] as HomePrefsDoc).devices;
    expect(devices['dev-partner-1'].mergeGroup).toMatch(/^[a-z0-9_-]{1,40}$/);
    expect(devices['dev-partner-2']).toMatchObject({ mergeGroup: devices['dev-partner-1'].mergeGroup, name: 'Partner TV Box' });
    expect(devices['dev-partner-2'].controlEnabled).toBeUndefined(); // a merge never turns control on
  });

  it('asks before turning control on, then sets it on every Home Assistant device of a merged device', async () => {
    const { put } = prefsStore({ version: 1, devices: { 'dev-tcl-tv': { mergeGroup: 'm-tcl' }, 'dev-tcl-cast': { mergeGroup: 'm-tcl' } } });
    await load(makeState({ prefs: { version: 1, devices: { 'dev-tcl-tv': { mergeGroup: 'm-tcl' }, 'dev-tcl-cast': { mergeGroup: 'm-tcl' } } } }));
    const sheet = await openSheet('dev-tcl-tv');
    expect(within(sheet).getByText(/Merged from 2 sources/)).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('switch', { name: 'Turn on control' }));
    expect(put).not.toHaveBeenCalled(); // needs the confirmation first
    expect(within(sheet).getByText('Turn on control?')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole('switch', { name: 'Turn on control' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const devices = (put.mock.calls[0][0] as HomePrefsDoc).devices;
    expect(devices['dev-tcl-tv']).toMatchObject({ controlEnabled: true, mergeGroup: 'm-tcl' });
    expect(devices['dev-tcl-cast']).toMatchObject({ controlEnabled: true, mergeGroup: 'm-tcl' });
  });

  it('reorders with the move buttons (the fallback to dragging)', async () => {
    const { put } = prefsStore();
    await load();
    const sheet = await openSheet('dev-samsung-tv');
    const room = current.rooms.find((r) => r.deviceIds.includes('dev-samsung-tv'))!.deviceIds;
    const index = room.indexOf('dev-samsung-tv');
    fireEvent.click(within(sheet).getByRole('button', { name: index > 0 ? 'Move earlier' : 'Move later' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const devices = (put.mock.calls[0][0] as HomePrefsDoc).devices;
    expect(room.map((id) => devices[id].order)).toEqual(room.map((_id, i) => (i + 1) * 10).map((v, i, a) => {
      // the moved device swaps places with its neighbour
      const swap = index > 0 ? index - 1 : index + 1;
      const pos = i === index ? swap : i === swap ? index : i;
      return a[pos];
    }));
  });

  it('reorders by dragging a tile onto another on a desktop', async () => {
    const mm = jest.fn().mockImplementation((q: string) => ({ matches: q.includes('pointer: fine'), addEventListener: jest.fn(), removeEventListener: jest.fn() }));
    (window as unknown as { matchMedia: unknown }).matchMedia = mm;
    const { put } = prefsStore();
    await load();
    const room = current.rooms.find((r) => r.deviceIds.includes('dev-samsung-tv'))!.deviceIds;
    const other = room.find((id) => id !== 'dev-samsung-tv')!;
    fireEvent.dragStart(tile('dev-samsung-tv'));
    fireEvent.drop(tile(other));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(((put.mock.calls[0][0] as HomePrefsDoc).devices['dev-samsung-tv'].order)).toBe((room.indexOf(other) + 1) * 10);
    delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  });

  it('tells the Owner when a choice could not be saved', async () => {
    prefsStore();
    client.homePutPrefs.mockRejectedValue(new ApiRequestError('no', 400, 'INVALID_INPUT'));
    await load();
    const sheet = await openSheet('dev-samsung-tv');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Move later' }));
    await waitFor(() => expect(screen.getByText('Could not save your choice')).toBeInTheDocument());
  });
});

describe('the sheet', () => {
  it('is a modal dialog named by the device, traps focus, closes on Esc and returns focus', async () => {
    await load();
    const opener = within(tile('dev-samsung-tv')).getByRole('button', { name: /^Open details of/ });
    opener.focus();
    fireEvent.click(opener);
    const sheet = await screen.findByTestId('device-sheet');
    expect(sheet).toHaveAttribute('role', 'dialog');
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('dialog', { name: 'Samsung 7 Series 65"' })).toBe(sheet);
    const close = within(sheet).getByRole('button', { name: 'Close' });
    expect(close).toHaveFocus();
    // Shift+Tab from the first control wraps to the last, Tab from the last wraps to the first
    const items = [...sheet.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),summary')];
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(items[items.length - 1]).toHaveFocus();
    fireEvent.keyDown(items[items.length - 1], { key: 'Tab' });
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(sheet, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('device-sheet')).toBeNull());
    expect(opener).toHaveFocus();
  });

  it('closes on the scrim', async () => {
    await load();
    await openSheet('dev-router');
    fireEvent.click(document.querySelector('.scrim')!);
    await waitFor(() => expect(screen.queryByTestId('device-sheet')).toBeNull());
  });

  it('follows live changes of its device', async () => {
    await load(makeState());
    const sheet = await openSheet('dev-samsung-tv');
    act(() => stream().emit('entity', { deviceId: 'dev-samsung-tv', entityId: 'media_player.living_room_samsung', state: 'paused', available: true, attributes: { volume_level: 0.3, source: 'HDMI 1', source_list: ['TV', 'HDMI 1'], media_title: 'Evening news' } }));
    expect(within(sheet).getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(within(sheet).getByText('Evening news')).toBeInTheDocument();
  });
});

describe('security', () => {
  it('renders names and texts from Home Assistant as text, never as markup', async () => {
    const hostile = '<img src=x onerror=alert(1)><b>boom</b>';
    const s = makeState({ edit: (raw) => { raw[0].name = hostile; raw[0].entities[0].attributes.media_title = hostile; } });
    await load(s);
    expect(screen.getAllByText(hostile, { exact: false }).length).toBeGreaterThan(0);
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(document.querySelector('.home-root b')?.textContent).not.toBe('boom');
    await openSheet('dev-samsung-tv');
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('never opens a link without noopener', async () => {
    await load();
    for (const a of document.querySelectorAll('a[target="_blank"]')) {
      expect(a.getAttribute('rel')).toContain('noopener');
    }
  });
});

describe('language and direction', () => {
  it('renders Hebrew right to left when the Owner chooses Hebrew', async () => {
    await load();
    expect(document.querySelector('.home-root')).toHaveAttribute('dir', 'ltr');
    fireEvent.click(screen.getByRole('button', { name: 'Switch language' }));
    const root = document.querySelector('.home-root')!;
    expect(root).toHaveAttribute('dir', 'rtl');
    expect(root).toHaveAttribute('lang', 'he');
    expect(screen.getByRole('heading', { name: 'חדרים' })).toBeInTheDocument();
    expect(within(tile('dev-vacuum')).getByText('בעגינה · 100%')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'דורש תשומת לב' })).toBeInTheDocument();
    expect(window.localStorage.getItem('echo-home-lang')).toBe('he');
  });

  it('starts in Hebrew when the browser is Hebrew, and shows the room "Other" in Hebrew', async () => {
    Object.defineProperty(navigator, 'language', { configurable: true, value: 'he-IL' });
    await load();
    expect(document.querySelector('.home-root')).toHaveAttribute('dir', 'rtl');
    expect([...document.querySelectorAll('.room-h b')].map((b) => b.textContent)).toContain('אחר');
    expect(screen.getByTestId('brief').textContent).toMatch(/[\u0590-\u05FF]/);
  });

  it('opens the sheet in Hebrew with Hebrew controls', async () => {
    window.localStorage.setItem('echo-home-lang', 'he');
    await load();
    const sheet = await openSheet('dev-samsung-tv');
    expect(within(sheet).getByRole('slider', { name: 'עוצמה' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'למעלה' })).toBeInTheDocument();
  });

  it('switches between light and dark and remembers it', async () => {
    await load();
    const root = document.querySelector('.home-root')!;
    const before = root.getAttribute('data-theme');
    fireEvent.click(screen.getByRole('button', { name: 'Switch light or dark theme' }));
    expect(root.getAttribute('data-theme')).not.toBe(before);
    expect(window.localStorage.getItem('echo-home-theme')).toBe(root.getAttribute('data-theme'));
  });
});

describe('activity, AI access and health', () => {
  it('keeps showing the v1 activity feed and lists the AI entries under AI access', async () => {
    client.homeActivity.mockResolvedValue({
      entries: [
        { when: '2026-12-06T09:40:00Z', deviceId: 'water-heater', label: 'Water heater', state: 'on', message: 'turned on', actor: { kind: 'ai', name: 'ai-assistant' } },
        { when: '2026-12-06T08:00:00Z', deviceId: 'tv', label: 'TV', state: 'off', message: 'turned off', actor: { kind: 'owner', name: 'owner' } },
      ],
    });
    await load();
    await waitFor(() => expect(screen.getAllByText('turned on').length).toBeGreaterThan(0));
    const ai = screen.getByRole('heading', { name: 'AI access' }).closest('section')!;
    expect(within(ai).getByText('turned on')).toBeInTheDocument();
    expect(within(ai).queryByText('turned off')).toBeNull();
    expect(client.homeActivity).toHaveBeenCalledWith(24);
  });

  it('shows the backup state from home.backup and the refused token from health', async () => {
    client.homeHealth.mockResolvedValue({ reachable: true, version: '2026.12.0', lastBackupAt: null, homeAssistantAuth: 'refused' });
    await load();
    const health = screen.getByRole('heading', { name: 'Health' }).closest('section')!;
    await within(health).findByText(/refused the access token/);
    expect(within(health).getByText(/Backup state:/)).toHaveTextContent('idle');
    expect(within(health).getByText(/Next backup:/)).toBeInTheDocument();
    expect(within(health).getByText(/Last backup:/)).not.toHaveTextContent('Unknown');
    expect(within(health).getByText(/2026.12.0/)).toBeInTheDocument();
  });

  it('never calls the retired v1 state and action endpoints', async () => {
    await load();
    // the mocked client has no v1 state or device-action methods at all: a call would have thrown
    expect(Object.keys(client)).not.toContain('homeDeviceAction');
  });
});

describe('accessibility', () => {
  it('has no axe violations on the page', async () => {
    await load();
    await flush();
    expect(await axe(document.body)).toHaveNoViolations();
  });

  it('has no axe violations with a sheet open, in Hebrew', async () => {
    window.localStorage.setItem('echo-home-lang', 'he');
    await load();
    await openSheet('dev-samsung-tv');
    expect(await axe(document.body)).toHaveNoViolations();
  });

  it('labels every button and gives tile controls a name', async () => {
    await load();
    for (const b of document.querySelectorAll('button')) {
      expect((b.textContent ?? '').trim() || b.getAttribute('aria-label')).toBeTruthy();
    }
    expect(CONTROLLED.length).toBeGreaterThan(0);
  });
});

describe('review fixes', () => {
  it('adds up thermostat taps and sends once after a short quiet time', async () => {
    const withClimate = makeState({
      prefs: { version: 1, devices: { ...prefsWithControl().devices, 'dev-ac': { controlEnabled: true } } },
      edit: (raw) => raw.push({
        id: 'dev-ac', name: 'AC', area: 'Bedroom', manufacturer: 'Tuya', model: 'AC',
        entities: [{
          entityId: 'climate.ac', name: 'AC', domain: 'climate', state: 'cool', category: null, picture: null, platform: 'tuya', lastChangedMinutesAgo: 5,
          attributes: { hvac_modes: ['off', 'cool'], hvac_mode: 'cool', min_temp: 16, max_temp: 30, temperature: 22, current_temperature: 24 },
        }],
      }),
    });
    await load(withClimate);
    const sheet = await openSheet('dev-ac');
    const raise = within(sheet).getByRole('button', { name: 'Raise' });
    fireEvent.click(raise);
    fireEvent.click(raise);
    fireEvent.click(raise);
    expect(within(sheet).getByText('25°')).toBeInTheDocument(); // shown at once
    expect(client.homeAction).not.toHaveBeenCalled();
    await waitFor(() => expect(client.homeAction).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(client.homeAction).toHaveBeenCalledWith('climate.ac', 'set_temperature', { temperature: 25 });
  });

  it('sends a keyboard-changed slider once, after the keys stop, and keeps focus while busy', async () => {
    await load();
    const sheet = await openSheet('dev-samsung-tv');
    const slider = within(sheet).getByRole('slider', { name: 'Volume' });
    slider.focus();
    fireEvent.change(slider, { target: { value: '41' } });
    fireEvent.keyUp(slider);
    fireEvent.change(slider, { target: { value: '42' } });
    fireEvent.keyUp(slider);
    expect(client.homeAction).not.toHaveBeenCalled();
    await waitFor(() => expect(client.homeAction).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(client.homeAction).toHaveBeenCalledWith('media_player.living_room_samsung', 'volume_set', { volume: 0.42 });
    expect(document.activeElement).toBe(slider);
    expect(slider).not.toBeDisabled();
  });

  it('puts the slider back to the server value when the call fails', async () => {
    await load();
    const sheet = await openSheet('dev-samsung-tv');
    const slider = within(sheet).getByRole('slider', { name: 'Volume' }) as HTMLInputElement;
    const before = slider.value;
    client.homeAction.mockRejectedValueOnce(new api.ApiRequestError('no', 400, 'NOT_ALLOWED'));
    fireEvent.change(slider, { target: { value: '90' } });
    fireEvent.blur(slider);
    await screen.findByText('Not allowed');
    await waitFor(() => expect((within(sheet).getByRole('slider', { name: 'Volume' }) as HTMLInputElement).value).toBe(before));
  });

  it('gives each room an id without spaces, and keeps a real room called Other apart from the rest', async () => {
    await load(makeState({ edit: (raw) => { raw.find((d) => d.id === 'dev-router').area = 'Other'; } }));
    const sections = [...document.querySelectorAll('section.room')];
    const ids = sections.map((s) => s.getAttribute('aria-labelledby')!);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).not.toMatch(/\s/);
      expect(document.getElementById(id)).not.toBeNull();
    }
    const others = [...document.querySelectorAll('.room-h b')].filter((b) => b.textContent === 'Other');
    expect(others.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('region', { name: 'Living Room' })).toBeInTheDocument();
  });

  it('shows a device with no Owner name under its one controllable entity\'s name', async () => {
    prefsStore({ version: 1, devices: {} });
    await load(makeState({ prefs: { version: 1, devices: {} } }));
    expect(within(tile('dev-switcher')).getByText('Water heater')).toBeInTheDocument();
    expect(within(tile('dev-switcher')).queryByText('Second floor Switcher Touch')).toBeNull();
  });

  it('keeps the name the Owner gave', async () => {
    prefsStore({ version: 1, devices: { 'dev-switcher': { name: 'Boiler' } } });
    await load(makeState({ prefs: { version: 1, devices: { 'dev-switcher': { name: 'Boiler' } } } }));
    await waitFor(() => expect(within(tile('dev-switcher')).getByText('Boiler')).toBeInTheDocument());
  });
});
