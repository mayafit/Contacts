/**
 * @fileoverview The network view's alerts, explanations, names, chart values, map box,
 * ports and protocols, and line quality
 * @module Contacts/home/network/__tests__/insight.test
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'jest-axe';
import { translator } from '../../strings';
import DeviceForm from '../DeviceForm';
import DeviceTraffic from '../DeviceTraffic';
import { EVENT_HELP, eventHelp } from '../eventHelp';
import EventsFeed, { newestEvent } from '../EventsFeed';
import { deviceName, eventLabel, parseTags } from '../format';
import { filterDevices } from '../DevicesTable';
import LineChart, { nearest } from '../LineChart';
import QualityPanel from '../QualityPanel';
import { lineQuality, median } from '../quality';
import { criticalTargets } from '../topology';
import TopologyMap from '../TopologyMap';
import type { NetDevice, NetEvent, NetSpeedResult, NetStability } from '../types';

const t = translator('en');
const MAC = 'aa:bb:cc:dd:ee:01';

const device = (over: Partial<NetDevice> = {}): NetDevice => ({
  mac: MAC,
  ip: '192.168.68.10',
  vendor: 'Acme',
  name: 'ESP-1',
  kind: 'iot',
  detectedKind: 'iot',
  customName: null,
  tags: [],
  randomizedMac: false,
  online: true,
  firstSeen: '2026-12-01T00:00:00Z',
  lastSeen: '2026-12-25T09:00:00Z',
  openPorts: [80],
  status: 'known',
  ...over,
});
const event = (id: number, over: Partial<NetEvent> = {}): NetEvent => ({
  id,
  at: `2026-12-25T09:0${id}:00Z`,
  severity: 'critical',
  type: 'decoy_touch',
  mac: MAC,
  ip: null,
  message: `message ${id}`,
  cleared: false,
  ...over,
});

describe('EventsFeed', () => {
  const feed = (
    events: NetEvent[],
    over: Partial<React.ComponentProps<typeof EventsFeed>> = {},
  ) => {
    const props = {
      events,
      devices: [device({ customName: 'Boiler' })],
      onClear: jest.fn().mockResolvedValue(undefined),
      onRestore: jest.fn().mockResolvedValue(undefined),
      onOpen: jest.fn(),
      t,
      lang: 'en' as const,
      ...over,
    };
    return { ...render(<EventsFeed {...props} />), props };
  };

  it('explains an event, names its device and opens it', async () => {
    const { container, props } = feed([event(1)]);
    const explain = screen.getByRole('button', { name: 'Explain: Decoy was touched' });
    expect(explain).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(explain);
    expect(explain).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Likely causes')).toBeInTheDocument();
    expect(screen.getByText(eventHelp('decoy_touch', 'en').todo)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Boiler' }));
    expect(props.onOpen).toHaveBeenCalledWith(props.devices[0]);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('clears one, or everything up to the newest event shown', async () => {
    const { props } = feed([event(2), event(3), event(1)]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear: Decoy was touched' })[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clear all' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clear all' })).toBeEnabled());
    expect(props.onClear.mock.calls.map(([scope, e]) => [scope, e.id])).toEqual([
      ['event', 2],
      ['through', 3],
    ]);
  });

  it('hides cleared events until asked, and brings them back', async () => {
    const { props } = feed([event(1, { cleared: true })]);
    expect(screen.getByText('Everything is cleared.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear all' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show cleared (1)' }));
    expect(screen.getByText('message 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bring cleared events back' }));
    await waitFor(() => expect(props.onRestore).toHaveBeenCalledTimes(1));
  });

  it('says when clearing failed', async () => {
    feed([event(1)], { onClear: jest.fn().mockRejectedValue(new Error('x')) });
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be changed');
  });

  it('picks the newest by time, then by number', () => {
    const at = '2026-12-25T10:00:00Z';
    expect(newestEvent([event(9), event(1, { at }), event(2, { at })])?.id).toBe(2);
    expect(newestEvent([event(1, { at: null })])).toBeNull();
  });
});

describe('explanations', () => {
  it('has a label and three parts in both languages for every type', () => {
    Object.entries(EVENT_HELP).forEach(([type, both]) => {
      expect(eventLabel(t, type)).not.toBe(type);
      (['en', 'he'] as const).forEach((lang) => {
        Object.values(both[lang]).forEach((text) => expect(text.length).toBeGreaterThan(10));
        expect(/[\u0590-\u05ff]/.test(both[lang].what)).toBe(lang === 'he');
      });
    });
  });

  it('answers for unknown and inherited names', () => {
    expect(eventHelp('constructor', 'en')).toBe(eventHelp(null, 'en'));
  });
});

describe('names and tags', () => {
  it('prefers the Owner’s name, searches it and the tags', () => {
    const named = device({ customName: 'Boiler', tags: ['roof'] });
    const none = { online: false, isNew: false, randomized: false };
    expect(deviceName(t, named)).toBe('Boiler');
    expect(deviceName(t, device())).toBe('ESP-1');
    ['boil', 'ROOF', 'esp'].forEach((search) =>
      expect(filterDevices([named], { ...none, search }, true)).toHaveLength(1),
    );
    expect(parseTags(' a, b ,,a')).toEqual(['a', 'b']);
  });

  it('saves the form and says so', async () => {
    const save = jest.fn().mockResolvedValue(undefined);
    const { container } = render(
      <DeviceForm device={device({ randomizedMac: true })} onSave={save} t={t} />,
    );
    expect(screen.getByText(/uses a private address/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Boiler ' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'appliance' } });
    fireEvent.change(screen.getByLabelText(/^Tags/), { target: { value: 'roof, water' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(save).toHaveBeenCalledWith(MAC, {
      name: 'Boiler',
      kind: 'appliance',
      tags: ['roof', 'water'],
    });
    expect(await axe(container)).toHaveNoViolations();
  });

  it('starts from the saved choice, clears it, and reports a failure', async () => {
    const save = jest.fn().mockRejectedValue(new Error('x'));
    render(
      <DeviceForm
        device={device({ customName: 'Boiler', kind: 'tv', tags: ['a'] })}
        onSave={save}
        t={t}
      />,
    );
    expect(screen.getByLabelText('Type')).toHaveValue('tv');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText(/^Tags/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(save).toHaveBeenCalledWith(MAC, { name: null, kind: null, tags: [] });
  });
});

describe('LineChart', () => {
  const chart = () =>
    render(
      <LineChart
        title="Speed"
        t={t}
        lang="en"
        times={['2026-12-25T09:00:00Z', '2026-12-25T10:00:00Z', '2026-12-25T11:00:00Z']}
        format={(v) => `${v} M`}
        series={[
          { label: 'Down', color: 'red', values: [1, 2, 3] },
          { label: 'Up', color: 'blue', values: [4, null, 6] },
        ]}
      />,
    );

  it('shows the values under the pointer and hides them when it leaves', () => {
    chart();
    const plot = screen.getByRole('slider');
    jest.spyOn(plot, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 200 } as DOMRect);
    expect(screen.queryByTestId('chart-tip')).not.toBeInTheDocument();
    // jsdom has no PointerEvent coordinates, so a mouse event of that name carries them
    fireEvent(plot, new MouseEvent('pointermove', { bubbles: true, clientX: 205 }));
    expect(screen.getByTestId('chart-tip')).toHaveTextContent('Down 2 M');
    expect(screen.getByTestId('chart-tip')).toHaveTextContent('Up –');
    fireEvent(plot, new MouseEvent('pointerout', { bubbles: true }));
    expect(screen.queryByTestId('chart-tip')).not.toBeInTheDocument();
  });

  it('is read with the arrow keys and has no axe violations', async () => {
    const { container } = chart();
    const plot = screen.getByRole('slider');
    act(() => plot.focus());
    expect(plot).toHaveAttribute('aria-valuenow', '2');
    fireEvent.keyDown(plot, { key: 'ArrowRight' });
    expect(plot).toHaveAttribute('aria-valuenow', '2');
    fireEvent.keyDown(plot, { key: 'Home' });
    expect(plot.getAttribute('aria-valuetext')).toContain('Down: 1 M, Up: 4 M');
    fireEvent.keyDown(plot, { key: 'Escape' });
    expect(screen.queryByTestId('chart-tip')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('finds the nearest sample', () => {
    expect([nearest(0.49, 3), nearest(2, 3), nearest(-1, 3), nearest(NaN, 3)]).toEqual([
      1, 2, 0, 0,
    ]);
  });
});

describe('TopologyMap', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const map = () => {
    const onOpen = jest.fn();
    const named = device({ customName: 'Boiler', tags: ['roof'] });
    const view = render(
      <TopologyMap devices={[named]} events={[]} seconds="1" up onOpen={onOpen} t={t} lang="en" />,
    );
    return { ...view, onOpen, named, node: screen.getByRole('button', { name: /^Boiler/ }) };
  };
  const box = () => screen.queryByRole('group', { name: 'Boiler' });

  it('shows a box on hover that stays while the pointer is in it and opens the details', () => {
    const { node, onOpen, named } = map();
    fireEvent.mouseEnter(node);
    expect(box()).toHaveTextContent('192.168.68.10');
    expect(box()).toHaveTextContent('roof');
    fireEvent.mouseLeave(node);
    fireEvent.mouseEnter(box()!.parentElement!);
    act(() => jest.advanceTimersByTime(1000));
    fireEvent.click(within(box()!).getByRole('button', { name: 'Full details' }));
    expect(onOpen).toHaveBeenCalledWith(named);
    fireEvent.mouseLeave(box()!.parentElement!);
    act(() => jest.advanceTimersByTime(1000));
    expect(box()).toBeNull();
  });

  it('works from the keyboard', async () => {
    const { node, onOpen, container } = map();
    act(() => node.focus());
    expect(box()).toBeInTheDocument();
    fireEvent.keyDown(node, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.keyDown(node, { key: 'Escape' });
    expect(box()).toBeNull();
  });

  it('does not mark a device whose alert was cleared', () => {
    const now = Date.parse('2026-12-25T10:00:00Z');
    expect(criticalTargets([event(1)], now).has(MAC)).toBe(true);
    expect(criticalTargets([event(1, { cleared: true })], now).size).toBe(0);
  });
});

describe('DeviceTraffic', () => {
  it('lists what is received and sent, and what cannot be seen', async () => {
    const row = { firstSeen: null, lastSeen: '2026-12-25T10:00:00Z', count: 7 };
    const { container } = render(
      <DeviceTraffic
        t={t}
        lang="en"
        details={{
          mac: MAC,
          model: null,
          manufacturer: null,
          hostname: null,
          portsChecked: true,
          ports: [
            { port: 80, name: 'HTTP', open: true },
            { port: 8009, name: 'Google Cast', open: false },
          ],
          services: ['_hap._tcp'],
          traffic: [
            { ...row, proto: 'mDNS', port: 5353, direction: 'asks', details: ['_airplay'] },
            { ...row, proto: 'HTTP', port: 80, direction: 'from-pi', details: null },
          ],
        }}
      />,
    );
    const text = container.textContent ?? '';
    const [received, sent] = text.split('Sends');
    expect(received).toContain('80 HTTP');
    expect(received).toContain('Google Cast (closed now)');
    expect(received).toContain('Connected to by the Raspberry Pi');
    expect(sent).toContain('Looks for: airplay');
    expect(sent).toContain('hap');
    expect(sent).toContain('passes only through the router');
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('line quality', () => {
  const day: NetStability = {
    hours: 24,
    uptimePct: 100,
    outages: [],
    lossPct: 0,
    jitterMs: 8.7,
    rttP50Ms: 13,
    rttP95Ms: 32,
    wanReconnects: 0,
  };
  const test = (downMbps: number | null, over: Partial<NetSpeedResult> = {}): NetSpeedResult => ({
    at: '2026-12-25T10:00:00Z',
    downMbps,
    upMbps: 50,
    idleMs: 10,
    loadedMs: 50,
    otherMbps: 1,
    ...over,
  });
  const gradeOf = (d: NetStability | null, tests: NetSpeedResult[]) => lineQuality(d, tests).grade;

  it('is good on a healthy day and unknown without data', () => {
    expect(gradeOf(day, Array(10).fill(test(50)))).toBe('good');
    expect(gradeOf(day, [])).toBe('good');
    expect(gradeOf(null, [])).toBe('unknown');
  });

  it('takes the worst measure', () => {
    expect(gradeOf({ ...day, lossPct: 1 }, [])).toBe('fair');
    expect(gradeOf({ ...day, uptimePct: 98 }, [])).toBe('poor');
    expect(gradeOf(day, Array(3).fill(test(50, { loadedMs: 400 })))).toBe('poor');
  });

  it('compares three tests with the usual speed, not one', () => {
    const usual = Array(10).fill(test(50));
    expect(gradeOf(day, [...usual, test(5)])).toBe('good');
    expect(gradeOf(day, [...usual, test(5), test(6), test(null), test(5)])).toBe('poor');
    expect(lineQuality(day, usual.slice(0, 5)).usualMbps).toBeNull();
    expect(median([3, null, 1, 2])).toBe(2);
  });

  it('shows the grade, the reasons and the fastest rate of the line', async () => {
    const speed = {
      hours: 168,
      tests: Array(8).fill(test(50)),
      linePeakRxBps: 9.1e8,
      linePeakTxBps: null,
    };
    const { container } = render(<QualityPanel day={day} speed={speed} t={t} lang="en" />);
    expect(screen.getByTestId('net-grade')).toHaveTextContent('Good');
    expect(screen.getByRole('row', { name: /Packet loss 0% Good/ })).toBeInTheDocument();
    expect(container.textContent).toContain('910 Mbit/s');
    expect(await axe(container)).toHaveNoViolations();
  });
});
