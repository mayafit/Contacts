/**
 * @fileoverview What /api/home/network/* answers; mirrors the backend's records
 * (ContactsApi.Infrastructure/Home/HomeNetworkDtos.cs). Rates are bits per second.
 * @module Contacts/home/network/types
 */

export type NetMetric = 'latency' | 'wan' | 'devices';

export type NetSeverity = 'info' | 'warning' | 'critical';

export interface NetEvent {
  id: number;
  at: string | null;
  severity: NetSeverity | null;
  type: string | null;
  mac: string | null;
  ip: string | null;
  message: string | null;
}

export interface NetLive {
  generatedAt: string | null;
  internet: {
    up: boolean | null;
    rttMs: {
      gateway: number | null;
      isp: number | null;
      cloudflare: number | null;
      google: number | null;
    } | null;
    lossPct: number | null;
    jitterMs: number | null;
  };
  wan: {
    rxBps: number | null;
    txBps: number | null;
    linkUp: boolean | null;
    /** Not shown: this router reports wrong values */
    linkMaxDownBps: number | null;
    /** Not shown: this router reports wrong values */
    linkMaxUpBps: number | null;
    /** Not shown: this router reports wrong values */
    connectionUptimeS: number | null;
  };
  devicesOnline: number;
  alertsOpen: number;
  lastEvent: NetEvent | null;
}

export interface NetSummary {
  generatedAt: string | null;
  devices: { online: number; known: number; total: number; new24h: number };
  alerts: { open: number; critical: number; latest: NetEvent[] | null };
  internet: {
    up: boolean | null;
    publicIp: string | null;
    dnsMs: number | null;
    /** The sensor's own Wi-Fi download, not the line's capacity */
    speedtest: { downMbps: number | null; at: string | null } | null;
  };
}

export interface NetStability {
  hours: number;
  uptimePct: number | null;
  outages: { from: string | null; to: string | null; seconds: number | null }[] | null;
  lossPct: number | null;
  jitterMs: number | null;
  rttP50Ms: number | null;
  rttP95Ms: number | null;
  wanReconnects: number;
}

export interface NetDevice {
  mac: string | null;
  ip: string | null;
  vendor: string | null;
  name: string | null;
  kind: string | null;
  randomizedMac: boolean;
  online: boolean;
  firstSeen: string | null;
  lastSeen: string | null;
  openPorts: number[] | null;
  status: string | null;
}

export interface NetSegment {
  from: string | null;
  /** Null while still present */
  to: string | null;
}

export interface NetHistory {
  mac: string | null;
  segments: NetSegment[] | null;
}

export interface NetPoint {
  t: string | null;
  gateway?: number | null;
  isp?: number | null;
  cloudflare?: number | null;
  google?: number | null;
  rxBps?: number | null;
  txBps?: number | null;
  online?: number | null;
}

export interface NetTimeseries {
  metric: NetMetric | null;
  points: NetPoint[] | null;
}
