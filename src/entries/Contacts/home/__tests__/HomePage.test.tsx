/**
 * @fileoverview Home page: devices, actions, unreachable state and visibility-aware polling (story 23.14)
 * @module Contacts/home/__tests__/HomePage.test
 */

import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import HomePage from '../HomePage';
import { formatCountdown } from '../DeviceCard';
import type { HomeActivityEntry, HomeDevice } from '../types';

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
    },
  };
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const api = jest.requireMock('../../../../services/api/BackendApiClient');
const client = api.backendApiClient as Record<string, jest.Mock>;
const { ApiRequestError } = api;

const heater = (d: Partial<HomeDevice> = {}): HomeDevice => ({
  id: 'water-heater',
  label: 'Water heater',
  room: 'Bathroom',
  kind: 'switch',
  state: 'on',
  available: true,
  autoOff: { at: '2026-12-06T11:10:00Z', secondsLeft: 4200 },
  actions: ['turn_on', 'turn_off', 'turn_on_with_timer'],
  ...d,
});

const entry = (kind: HomeActivityEntry['actor']['kind'], message: string): HomeActivityEntry => ({
  when: '2026-12-06T09:40:00Z',
  deviceId: 'water-heater',
  label: 'Water heater',
  state: 'on',
  message,
  actor: { kind, name: kind },
});

const setVisibility = (state: 'visible' | 'hidden'): void => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
  });
};

describe('HomePage', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    setVisibility('visible');
    client.homeState.mockResolvedValue({ fetchedAt: 'x', devices: [heater()] });
    client.homeActivity.mockResolvedValue({ entries: [] });
    client.homeHealth.mockResolvedValue({
      reachable: true,
      version: '2026.12.0',
      lastBackupAt: null,
    });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders devices grouped by room with the auto-off countdown', async () => {
    render(<HomePage />);
    await flush();
    expect(screen.getByRole('heading', { name: 'Bathroom' })).toBeInTheDocument();
    const card = screen.getByRole('region', { name: 'Water heater' });
    expect(within(card).getByText('Turns off in 1:10:00')).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(within(card).getByText('Turns off in 1:09:57')).toBeInTheDocument();
  });

  it('sends On, Off and On for 15 min to the right action', async () => {
    client.homeAction.mockResolvedValue(heater());
    render(<HomePage />);
    await flush();
    const card = screen.getByRole('region', { name: 'Water heater' });

    fireEvent.click(within(card).getByRole('button', { name: 'On' }));
    await flush();
    expect(client.homeAction).toHaveBeenLastCalledWith('water-heater', 'turn_on', {});

    fireEvent.click(within(card).getByRole('button', { name: 'Off' }));
    await flush();
    expect(client.homeAction).toHaveBeenLastCalledWith('water-heater', 'turn_off', {});

    fireEvent.click(within(card).getByRole('button', { name: 'On for 15 min' }));
    await flush();
    expect(client.homeAction).toHaveBeenLastCalledWith('water-heater', 'turn_on_with_timer', {
      minutes: 15,
    });
  });

  it('disables the controls while an action is in flight and shows the error after', async () => {
    let reject: (e: unknown) => void = () => undefined;
    client.homeAction.mockReturnValue(
      new Promise((_, r) => {
        reject = r;
      }),
    );
    render(<HomePage />);
    await flush();
    const card = screen.getByRole('region', { name: 'Water heater' });
    fireEvent.click(within(card).getByRole('button', { name: 'Off' }));
    await flush();
    expect(within(card).getByRole('button', { name: 'Off' })).toBeDisabled();
    expect(within(card).getByRole('button', { name: 'On for 30 min' })).toBeDisabled();

    await act(async () => reject(new ApiRequestError('boom', 502, 'HA_ERROR')));
    expect(within(card).getByRole('alert')).toHaveTextContent(
      'Home Assistant rejected the action.',
    );
    expect(within(card).getByRole('button', { name: 'Off' })).toBeEnabled();
  });

  it('shows the unreachable state on 503', async () => {
    client.homeState.mockRejectedValue(new ApiRequestError('down', 503, 'HOME_UNAVAILABLE'));
    render(<HomePage />);
    await flush();
    expect(screen.getByText('Home Assistant is not reachable')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Water heater' })).not.toBeInTheDocument();
  });

  it('lists the AI entries under AI access and links the runbooks safely', async () => {
    client.homeActivity.mockResolvedValue({
      entries: [entry('ai', 'turned on'), entry('owner', 'turned off')],
    });
    render(<HomePage />);
    await flush();
    const ai = screen.getByRole('list', { name: 'AI access' });
    expect(within(ai).getAllByRole('listitem')).toHaveLength(1);
    expect(within(ai).getByRole('listitem')).toHaveAttribute('data-actor', 'ai');
    expect(screen.getByRole('list', { name: 'Activity, last 24 hours' }).children).toHaveLength(2);
    const links = screen.getAllByRole('link');
    expect(links.length).toBeGreaterThanOrEqual(3);
    links.forEach((l) => expect(l).toHaveAttribute('rel', 'noopener noreferrer'));
  });

  it('polls /state every 5 s while visible and stops when hidden or unmounted', async () => {
    const { unmount } = render(<HomePage />);
    await flush();
    expect(client.homeState).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(client.homeState).toHaveBeenCalledTimes(2);

    act(() => setVisibility('hidden'));
    await act(async () => {
      jest.advanceTimersByTime(30000);
    });
    expect(client.homeState).toHaveBeenCalledTimes(2);

    act(() => setVisibility('visible'));
    await flush();
    expect(client.homeState).toHaveBeenCalledTimes(3);

    unmount();
    await act(async () => {
      jest.advanceTimersByTime(30000);
    });
    expect(client.homeState).toHaveBeenCalledTimes(3);
  });

  it('formats countdowns', () => {
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(3725)).toBe('1:02:05');
    expect(formatCountdown(-3)).toBe('0:00');
  });
});
