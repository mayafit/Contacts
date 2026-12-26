/**
 * @fileoverview The network view: polling stops when hidden and backs off on 503, the
 * formatting helpers, the card's states and the devices table's filters
 * @module Contacts/home/network/__tests__/network.test
 */

import React from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { axe } from 'jest-axe';
import { MemoryRouter } from 'react-router';
import { translator } from '../../strings';
import DevicesTable, { filterDevices } from '../DevicesTable';
import { duration, eventLabel, mbps, millis, percent, presence } from '../format';
import NetworkCard from '../NetworkCard';
import NetworkPage from '../NetworkPage';
import { criticalTargets, layout, MAX_NODES } from '../topology';
import { LIVE_POLL_MS, MAX_SAMPLES, useHomeNetwork } from '../useHomeNetwork';
import type { NetDevice, NetLive } from '../types';

jest.mock('../../../../../services/api/BackendApiClient', () => {
  class ApiRequestError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return {
    ApiRequestError,
    backendApiClient: {
      homeNetworkLive: jest.fn(),
      homeNetworkSummary: jest.fn(),
      homeNetworkDevices: jest.fn(),
      homeNetworkEvents: jest.fn(),
      homeNetworkStability: jest.fn(),
      homeNetworkTimeseries: jest.fn(),
      homeNetworkHistory: jest.fn(),
      homeNetworkDetails: jest.fn(),
      homeNetworkSpeedtests: jest.fn(),
      homeNetworkSaveDevice: jest.fn(),
      homeNetworkClear: jest.fn(),
      homeNetworkRestore: jest.fn(),
    },
  };
});

const api = jest.requireMock('../../../../../services/api/BackendApiClient');
const client = api.backendApiClient as Record<string, jest.Mock>;
const fail = (status: number) => new api.ApiRequestError('x', status);
const t = translator('en');

let tick = 0;
const live = (): NetLive => ({
  generatedAt: new Date(Date.UTC(2026, 11, 25, 10, 0, (tick += 3))).toISOString(),
  internet: {
    up: true,
    rttMs: { gateway: 2, isp: 3, cloudflare: 13.4, google: 14 },
    lossPct: 0,
    jitterMs: 1.8,
  },
  wan: {
    rxBps: 13_000_000,
    txBps: 900_000,
    linkUp: true,
  },
  devicesOnline: 17,
  alertsOpen: 0,
  lastEvent: null,
});

const device = (over: Partial<NetDevice>): NetDevice => ({
  mac: 'aa:bb:cc:dd:ee:01',
  ip: '192.168.68.10',
  vendor: 'Acme',
  name: 'TV – סלון',
  kind: 'tv',
  randomizedMac: false,
  online: true,
  firstSeen: '2026-12-01T00:00:00Z',
  lastSeen: '2026-12-25T09:00:00Z',
  openPorts: [],
  status: 'known',
  ...over,
});
const phone = device({
  mac: 'aa:bb:cc:dd:ee:02',
  ip: '192.168.68.11',
  name: null,
  vendor: null,
  kind: 'phone',
  online: false,
  status: 'new',
  randomizedMac: true,
  lastSeen: '2026-12-25T10:00:00Z',
});

const visibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};
const advance = async (ms: number) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  visibility('visible');
  Object.values(client).forEach((m) => m.mockReset());
  client.homeNetworkLive.mockImplementation(async () => live());
  client.homeNetworkSummary.mockResolvedValue({
    devices: { online: 17, known: 15, total: 20, new24h: 2 },
    alerts: { open: 3, critical: 1, latest: [] },
    internet: { up: true },
  });
  client.homeNetworkDevices.mockResolvedValue([device({}), phone]);
  client.homeNetworkSpeedtests.mockResolvedValue({
    hours: 168,
    tests: [],
    linePeakRxBps: null,
    linePeakTxBps: null,
  });
  client.homeNetworkDetails.mockRejectedValue(fail(503));
});
afterEach(() => jest.useRealTimers());

describe('useHomeNetwork', () => {
  it('polls live while visible, keeps a bounded buffer and stops when hidden or unmounted', async () => {
    const { result, unmount } = renderHook(() => useHomeNetwork(false));
    await advance(LIVE_POLL_MS * (MAX_SAMPLES + 5));
    expect(result.current.samples).toHaveLength(MAX_SAMPLES);
    expect(client.homeNetworkEvents).not.toHaveBeenCalled();

    act(() => visibility('hidden'));
    const calls = client.homeNetworkLive.mock.calls.length;
    await advance(120_000);
    expect(client.homeNetworkLive).toHaveBeenCalledTimes(calls);

    await act(async () => visibility('visible'));
    expect(client.homeNetworkLive).toHaveBeenCalledTimes(calls + 1);
    unmount();
    await advance(120_000);
    expect(client.homeNetworkLive).toHaveBeenCalledTimes(calls + 1);
  });

  it('waits longer after each 503 and says the monitor is offline', async () => {
    client.homeNetworkLive.mockRejectedValue(fail(503));
    const { result } = renderHook(() => useHomeNetwork(false));
    await advance(0);
    expect(result.current.status).toBe('offline');
    await advance(5_999);
    expect(client.homeNetworkLive).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(client.homeNetworkLive).toHaveBeenCalledTimes(2);
    await advance(11_999);
    expect(client.homeNetworkLive).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(client.homeNetworkLive).toHaveBeenCalledTimes(3);
  });

  it('asks again only every minute after a 404, and comes back by itself', async () => {
    client.homeNetworkLive.mockRejectedValue(fail(404));
    const { result } = renderHook(() => useHomeNetwork(false));
    await advance(0);
    expect(result.current.status).toBe('off');
    await advance(59_999);
    expect(client.homeNetworkLive).toHaveBeenCalledTimes(1);
    client.homeNetworkLive.mockImplementation(async () => live());
    await advance(1);
    expect(result.current.status).toBe('ok');
  });

  it('says the session expired on 401', async () => {
    client.homeNetworkLive.mockRejectedValue(fail(401));
    const { result } = renderHook(() => useHomeNetwork(false));
    await advance(0);
    expect(result.current.status).toBe('expired');
  });

  it('counts one sample per answer and stamps it with this browser’s clock', async () => {
    const same = live();
    client.homeNetworkLive.mockResolvedValue(same);
    const { result } = renderHook(() => useHomeNetwork(false));
    await advance(LIVE_POLL_MS * 3);
    expect(result.current.samples).toHaveLength(1);
    // An answer stamped earlier than the last one still counts
    client.homeNetworkLive.mockResolvedValue({ ...same, generatedAt: '2000-01-01T00:00:00Z' });
    await advance(LIVE_POLL_MS);
    expect(result.current.samples).toHaveLength(2);
    expect(result.current.samples[1].at).toBeGreaterThan(result.current.samples[0].at);
  });
});

describe('formatting and layout', () => {
  it('writes numbers', () => {
    expect([mbps(13_000_000), mbps(900_000), mbps(940e6), mbps(null)]).toEqual([
      '13.0',
      '0.90',
      '940',
      '–',
    ]);
    expect([
      millis(13.44),
      millis(null),
      percent(99.987, 3),
      duration(45),
      duration(3725),
      duration(90000),
    ]).toEqual(['13.4 ms', '–', '99.987%', '45s', '1h 2m', '1d 1h']);
    expect([eventLabel(t, 'port_scan'), eventLabel(t, 'something_else')]).toEqual([
      'Port scan',
      'something_else',
    ]);
  });

  it('cuts presence to the window', () => {
    const now = Date.parse('2026-12-25T12:00:00Z');
    const { spans, covered } = presence(
      [
        { from: '2026-12-24T00:00:00Z', to: '2026-12-25T00:00:00Z' },
        { from: '2026-12-25T06:00:00Z', to: null },
      ],
      86_400_000,
      now,
    );
    expect(spans).toHaveLength(2);
    expect(covered).toBeCloseTo(0.75);
  });

  it('places the online devices, caps them and marks recent critical ones', () => {
    const hit = criticalTargets(
      [
        {
          id: 1,
          at: '2026-12-25T09:00:00Z',
          severity: 'critical',
          type: 'port_scan',
          mac: null,
          ip: phone.ip,
          message: '',
        },
      ],
      Date.parse('2026-12-25T12:00:00Z'),
    );
    const on = { ...phone, online: true };
    const { nodes, labels } = layout(
      [device({}), on, device({ mac: 'm', kind: 'router/mesh' })],
      hit,
    );
    expect(layout([device({}), phone], hit).nodes).toHaveLength(1);
    const many = Array.from({ length: MAX_NODES + 6 }, (_, i) => device({ mac: `m${i}` }));
    const capped = layout([...many, on], hit);
    expect([capped.nodes.length, capped.more]).toEqual([MAX_NODES, 7]);
    expect(capped.nodes.some((n) => n.device.mac === phone.mac)).toBe(true);
    expect(nodes).toHaveLength(3);
    expect(nodes.filter((n) => n.critical).map((n) => n.device.mac)).toEqual([phone.mac]);
    expect(labels.map((l) => l.kind)).toEqual(['phone', 'tv']);
  });
});

describe('NetworkCard', () => {
  const card = async () => {
    const view = render(
      <MemoryRouter>
        <NetworkCard t={t} />
      </MemoryRouter>,
    );
    await advance(0);
    return view;
  };

  it('shows throughput, the line and the alerts', async () => {
    const { container } = await card();
    expect(container.textContent).toContain('13.0 Mbit/s');
    expect(container.textContent).toContain('13.4 ms');
    expect(screen.getByTestId('net-alerts')).toHaveTextContent('Open alerts: 3 · 1 critical');
    expect(screen.getByTestId('net-alerts')).toHaveClass('crit');
    expect(screen.getByRole('link', { name: 'Open full view' })).toHaveAttribute(
      'href',
      '/home/network',
    );
    jest.useRealTimers();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says the monitor is offline', async () => {
    client.homeNetworkLive.mockRejectedValue(fail(503));
    await card();
    expect(screen.getByText('Network monitor offline')).toBeInTheDocument();
  });

  it('renders nothing when the view is off', async () => {
    client.homeNetworkLive.mockRejectedValue(fail(404));
    const { container } = await card();
    expect(container).toBeEmptyDOMElement();
  });
});

describe('NetworkPage', () => {
  it('shows the collector’s texts as text, labels the Pi speed test and has no axe violations', async () => {
    client.homeNetworkSummary.mockResolvedValue({
      devices: { online: 1, known: 1, total: 1, new24h: 0 },
      alerts: { open: 0, critical: 0, latest: [] },
      internet: { up: true, speedtest: { downMbps: 180, at: null } },
    });
    client.homeNetworkDevices.mockResolvedValue([device({ name: '<img src=x onerror=alert(1)>' })]);
    client.homeNetworkEvents.mockResolvedValue([
      {
        id: 1,
        at: '2026-12-25T09:00:00Z',
        severity: 'critical',
        type: 'decoy_touch',
        mac: null,
        ip: null,
        message: '<b>boom</b>',
      },
    ]);
    client.homeNetworkStability.mockResolvedValue({
      hours: 24,
      uptimePct: 99.9,
      outages: [],
      wanReconnects: 0,
    });
    client.homeNetworkTimeseries.mockResolvedValue({
      points: [{ t: null, rxBps: 1e6, txBps: 2e5, gateway: 2 }],
    });
    client.homeNetworkHistory.mockResolvedValue({
      segments: [{ from: '2026-12-25T00:00:00Z', to: null }],
    });
    const { container } = render(
      <MemoryRouter>
        <NetworkPage />
      </MemoryRouter>,
    );
    await advance(0);
    expect(screen.getByText('<b>boom</b>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('Pi download speed (Wi-Fi)')).toBeInTheDocument();
    expect(screen.getByText('180 Mbit/s')).toBeInTheDocument();
    jest.useRealTimers();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: '<img src=x onerror=alert(1)>' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Presence, last 7 days');
    expect(dialog).toHaveTextContent('Ports and protocols could not be read.');
    expect(await axe(dialog)).toHaveNoViolations();
    // Two scans of the whole page take longer than the usual limit on a busy machine
  }, 20_000);
});

describe('DevicesTable', () => {
  const none = { search: '', online: false, isNew: false, randomized: false };
  const all = [device({}), phone];

  it('filters and sorts', () => {
    expect(filterDevices(all, none, true).map((d) => d.ip)).toEqual([phone.ip, '192.168.68.10']);
    expect(filterDevices(all, none, false)[0].ip).toBe('192.168.68.10');
    expect(filterDevices(all, { ...none, online: true }, true)).toHaveLength(1);
    expect(filterDevices(all, { ...none, isNew: true, randomized: true }, true)).toEqual([phone]);
    expect(filterDevices(all, { ...none, search: 'סלון' }, true)).toHaveLength(1);
  });

  it('shows 50 rows a page', () => {
    const many = Array.from({ length: 60 }, (_, i) => device({ mac: `m${i}`, name: `d${i}` }));
    render(<DevicesTable devices={many} onOpen={jest.fn()} t={t} lang="en" />);
    expect(screen.getAllByRole('row')).toHaveLength(51);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getAllByRole('row')).toHaveLength(11);
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument();
  });

  it('filters from the controls and opens a device', () => {
    const open = jest.fn();
    render(<DevicesTable devices={all} onOpen={open} t={t} lang="en" />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '68.11' } });
    expect(screen.queryByText('TV – סלון')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Unnamed device' }));
    expect(open).toHaveBeenCalledWith(phone);
    fireEvent.click(screen.getByRole('button', { name: 'Online' }));
    expect(screen.getByText('No devices match.')).toBeInTheDocument();
  });
});
