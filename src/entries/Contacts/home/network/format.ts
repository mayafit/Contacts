/**
 * @fileoverview Numbers, times and names of the network view as text
 * @module Contacts/home/network/format
 */

import type { HomeKey, HomeLang, Translate } from '../strings';
import type { NetDevice, NetSegment } from './types';

/** What an unknown number shows */
export const DASH = '–';

const known = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/**
 * Bits per second as Mbit/s (the unit is a separate label).
 * @param bps - Bits per second
 * @returns Two decimals under 1, one under 100, none above; a dash when unknown
 */
export const mbps = (bps: number | null | undefined): string => {
  if (!known(bps) || bps < 0) {
    return DASH;
  }
  const m = bps / 1e6;
  return m.toFixed(m < 1 ? 2 : m < 100 ? 1 : 0);
};

/** Milliseconds, one decimal under 100 */
export const millis = (v: number | null | undefined): string =>
  known(v) ? `${v.toFixed(v < 100 ? 1 : 0)} ms` : DASH;

/** A percentage with up to `digits` decimals */
export const percent = (v: number | null | undefined, digits = 1): string =>
  known(v) ? `${Number(v.toFixed(digits))}%` : DASH;

/**
 * A length of time in its two largest units.
 * @param seconds - Seconds
 * @returns e.g. "45s", "3m 5s", "2h 10m", "1d 4h"
 */
export const duration = (seconds: number | null | undefined): string => {
  if (!known(seconds) || seconds < 0) {
    return DASH;
  }
  const s = Math.round(seconds);
  if (s < 60) {
    return `${s}s`;
  }
  if (s < 3600) {
    return `${Math.floor(s / 60)}m ${s % 60}s`;
  }
  if (s < 86400) {
    return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  }
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
};

/** Date and time (with `seconds` too when asked), or a dash */
export const when = (iso: string | null | undefined, lang: HomeLang, seconds = false): string => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms)
    ? DASH
    : new Date(ms).toLocaleString(lang === 'he' ? 'he-IL' : 'en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        ...(seconds ? { second: '2-digit' } : {}),
      });
};

const KINDS: Record<string, HomeKey> = {
  'router/mesh': 'net_kind_router',
  'raspberry-pi': 'net_kind_pi',
  printer: 'net_kind_printer',
  console: 'net_kind_console',
  phone: 'net_kind_phone',
  computer: 'net_kind_computer',
  tv: 'net_kind_tv',
  appliance: 'net_kind_appliance',
  iot: 'net_kind_iot',
  unknown: 'net_kind_unknown',
};

/** The words for a device kind */
export const kindLabel = (t: Translate, kind: string | null): string =>
  t(KINDS[kind ?? ''] ?? 'net_kind_unknown');

/** The types the Owner can choose */
export const DEVICE_KINDS = Object.keys(KINDS).filter((k) => k !== 'unknown');

/**
 * Tags from the text of the form.
 * @param text - Tags separated by commas
 * @returns Trimmed, without empty ones and repeats; the server checks the limits
 */
export const parseTags = (text: string): string[] => [
  ...new Set(
    text
      .split(/[,،]/)
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];

/** The Owner's name, else the device's own, else its vendor, else "Unnamed device" */
export const deviceName = (
  t: Translate,
  d: Pick<NetDevice, 'name' | 'vendor' | 'customName'>,
): string => d.customName || d.name || d.vendor || t('net_unnamed');

const EVENT_TYPES = new Set([
  'new_device',
  'gateway_mac_changed',
  'ip_conflict',
  'decoy_touch',
  'port_scan',
  'internet_down',
  'internet_up',
  'latency_anomaly',
  'wan_spike',
  'wan_reconnect',
  'upnp_mapping_added',
  'upnp_mapping_removed',
  'public_ip_changed',
  'new_open_port',
  'speed_low',
  'sensor_started',
]);

/** The words for an event type; a type this build does not know shows as it is */
export const eventLabel = (t: Translate, type: string | null): string =>
  type && EVENT_TYPES.has(type) ? t(`net_ev_${type}` as HomeKey) : (type ?? DASH);

/** A stretch of a presence bar, as fractions of the window (0 to 1) */
export interface Span {
  start: number;
  width: number;
}

/**
 * Presence segments cut to a window that ends now.
 * @param segments - From the history endpoint
 * @param windowMs - Window length
 * @param nowMs - End of the window
 * @returns Spans inside the window, and the fraction of it they cover
 */
export const presence = (
  segments: NetSegment[],
  windowMs: number,
  nowMs: number,
): { spans: Span[]; covered: number } => {
  const begin = nowMs - windowMs;
  const spans: Span[] = [];
  segments.forEach((s) => {
    const from = s.from ? Date.parse(s.from) : NaN;
    const to = s.to ? Date.parse(s.to) : nowMs;
    const a = Math.max(from, begin);
    const b = Math.min(to, nowMs);
    if (b > a) {
      spans.push({ start: (a - begin) / windowMs, width: (b - a) / windowMs });
    }
  });
  return {
    spans,
    covered: Math.min(
      1,
      spans.reduce((sum, s) => sum + s.width, 0),
    ),
  };
};
