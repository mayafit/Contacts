/**
 * @fileoverview Tests for the Home data hook: serialized prefs saves, a state read after a
 * save, the 404 state, and a rollback of the failed entity only.
 * @module Contacts/home/__tests__/useHomeData.test
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useHomeData } from '../useHomeData';
import type { HomeDevicePref, HomePrefsDoc } from '../types';
import { CONTROLLED, device, entityOf, makeState } from './fixtures';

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
      homeGetPrefs: jest.fn(),
      homePutPrefs: jest.fn(),
      homeLiveUrl: () => 'http://api.test/api/home/v2/live',
    },
  };
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const api = jest.requireMock('../../../../services/api/BackendApiClient');
const client = api.backendApiClient as Record<string, jest.Mock>;
const { ApiRequestError } = api;

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  closed = false;
  onerror: (() => void) | null = null;
  readyState = 0;
  constructor() {
    FakeEventSource.instances.push(this);
  }
  addEventListener(): void {
    // The tests here do not drive the stream
  }
  close(): void {
    this.closed = true;
    this.readyState = 2;
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  FakeEventSource.instances = [];
  (global as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
  client.homeActivity.mockResolvedValue({ entries: [] });
  client.homeHealth.mockResolvedValue({ reachable: true, version: 'x', lastBackupAt: null });
});

afterEach(() => {
  delete (global as unknown as { EventSource?: unknown }).EventSource;
});

/** A prefs store whose PUT takes a moment, so overlapping saves would lose each other's edit */
const slowPrefs = (initial: HomePrefsDoc): { doc: () => HomePrefsDoc; log: string[] } => {
  let stored = initial;
  const log: string[] = [];
  client.homeGetPrefs.mockImplementation(async () => {
    log.push('get');
    return JSON.parse(JSON.stringify(stored)) as HomePrefsDoc;
  });
  client.homePutPrefs.mockImplementation(async (d: HomePrefsDoc) => {
    log.push('put');
    await new Promise((r) => setTimeout(r, 30));
    stored = d;
    return d;
  });
  return { doc: () => stored, log };
};

describe('prefs saves', () => {
  it('runs two quick saves one after the other, so both edits survive', async () => {
    client.homeState.mockResolvedValue(makeState());
    const store = slowPrefs({ version: 1, devices: { 'dev-switcher': { controlEnabled: true } } });
    const { result } = renderHook(() => useHomeData());
    await waitFor(() => expect(result.current.state).not.toBeNull());
    store.log.length = 0;

    let both: boolean[] = [];
    await act(async () => {
      const first = result.current.savePrefs((d) => ({
        ...d,
        devices: { ...d.devices, 'dev-switcher': { ...d.devices['dev-switcher'], controlEnabled: false } },
      }));
      const second = result.current.savePrefs((d) => ({
        ...d,
        devices: { ...d.devices, 'dev-vacuum': { order: 10 } as HomeDevicePref },
      }));
      both = await Promise.all([first, second]);
    });

    expect(both).toEqual([true, true]);
    expect(store.log).toEqual(['get', 'put', 'get', 'put']);
    expect(store.doc().devices['dev-switcher'].controlEnabled).toBe(false);
    expect(store.doc().devices['dev-vacuum']).toEqual({ order: 10 });
  });

  it('keeps the queue going after a save fails', async () => {
    client.homeState.mockResolvedValue(makeState());
    const store = slowPrefs({ version: 1, devices: {} });
    const { result } = renderHook(() => useHomeData());
    await waitFor(() => expect(result.current.state).not.toBeNull());
    client.homePutPrefs.mockRejectedValueOnce(new ApiRequestError('no', 400, 'BAD'));
    let results: boolean[] = [];
    await act(async () => {
      results = await Promise.all([
        result.current.savePrefs((d) => ({ ...d, devices: { a: { name: 'A' } } })),
        result.current.savePrefs((d) => ({ ...d, devices: { b: { name: 'B' } } })),
      ]);
    });
    expect(results).toEqual([false, true]);
    expect(store.doc().devices.b).toEqual({ name: 'B' });
  });

  it('reads /state again after the PUT even when a read started before it was in flight', async () => {
    const stale = makeState();
    const fresh = makeState({ prefs: { version: 1, devices: { 'dev-switcher': { name: 'Boiler' } } } });
    const order: string[] = [];
    let release: (s: typeof stale) => void = () => undefined;
    client.homeState.mockReset();
    client.homeState
      .mockImplementationOnce(async () => {
        order.push('state1');
        return new Promise((r) => {
          release = r;
        });
      })
      .mockImplementation(async () => {
        order.push('state');
        return fresh;
      });
    const store = slowPrefs({ version: 1, devices: {} });
    const { result } = renderHook(() => useHomeData());
    await waitFor(() => expect(order).toContain('state1'));

    let saved: Promise<boolean> | undefined;
    act(() => {
      saved = result.current.savePrefs((d) => ({ ...d, devices: { 'dev-switcher': { name: 'Boiler' } } }));
    });
    await waitFor(() => expect(store.log).toContain('put'));
    await waitFor(() => expect(store.doc().devices['dev-switcher']).toEqual({ name: 'Boiler' }));
    await act(async () => {
      release(stale); // the first read lands after the PUT, with the old data
      await saved;
    });
    expect(order).toEqual(['state1', 'state']);
    await waitFor(() => expect(result.current.state?.devices.some((d) => d.name === 'Boiler')).toBe(true));
  });
});

describe('Home not available (404)', () => {
  it('says so and stops the stream, the polling, the activity and the health', async () => {
    jest.useFakeTimers();
    try {
      client.homeState.mockRejectedValue(new ApiRequestError('no', 404, 'NOT_FOUND'));
      client.homeGetPrefs.mockResolvedValue({ version: 1, devices: {} });
      const { result } = renderHook(() => useHomeData());
      await act(async () => {
        for (let i = 0; i < 8; i++) {
          await Promise.resolve();
        }
      });
      expect(result.current.problem).toBe('not_available');
      expect(FakeEventSource.instances.every((s) => s.closed)).toBe(true);
      const calls = [client.homeState, client.homeActivity, client.homeHealth].map((f) => f.mock.calls.length);
      await act(async () => {
        jest.advanceTimersByTime(120000);
      });
      expect([client.homeState, client.homeActivity, client.homeHealth].map((f) => f.mock.calls.length)).toEqual(calls);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('action rollback', () => {
  it('puts back only the entity whose action failed', async () => {
    const state = makeState();
    client.homeState.mockResolvedValue(state);
    client.homeGetPrefs.mockResolvedValue({ version: 1, devices: {} });
    const { result } = renderHook(() => useHomeData());
    await waitFor(() => expect(result.current.state).not.toBeNull());
    const tv = device(state, 'dev-samsung-tv');
    const media = entityOf(state, 'media_player.living_room_samsung');
    expect(CONTROLLED).toContain('dev-samsung-tv');

    let fail: (e: unknown) => void = () => undefined;
    client.homeAction.mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    let outcome: Promise<boolean> | undefined;
    act(() => {
      outcome = result.current.act(tv, media.entityId, 'volume_set', { volume: 0.9 });
    });
    expect(result.current.state?.devices.find((d) => d.id === tv.id)?.entities.find((e) => e.entityId === media.entityId)?.attributes.volume_level).toBe(0.9);

    await act(async () => {
      fail(new ApiRequestError('busy', 429, 'RATE'));
      expect(await outcome).toBe(false);
    });
    const after = result.current.state!.devices.find((d) => d.id === tv.id)!;
    expect(after.entities.find((e) => e.entityId === media.entityId)?.attributes.volume_level).toBe(media.attributes.volume_level);
    expect(result.current.failure?.kind).toBe('wait');
  });
});
