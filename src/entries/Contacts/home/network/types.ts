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
  /** The Owner cleared it */
  cleared?: boolean;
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
  /** The Owner's name for it */
  customName?: string | null;
  tags?: string[] | null;
  /** What the monitor detected; `kind` is the Owner's choice when there is one */
  detectedKind?: string | null;
}

/** The Owner's choices for a device; null and empty mean "as detected" */
export interface NetDeviceChoice {
  name: string | null;
  kind: string | null;
  tags: string[];
}

export interface NetTraffic {
  proto: string | null;
  port: number;
  /** announces | asks | to-pi | from-pi */
  direction: string | null;
  details: string[] | null;
  count: number;
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface NetDeviceDetails {
  mac: string | null;
  model: string | null;
  manufacturer: string | null;
  hostname: string | null;
  portsChecked: boolean;
  /** Closed ones were open at an earlier check */
  ports: { port: number; name: string | null; open: boolean }[] | null;
  services: string[] | null;
  traffic: NetTraffic[] | null;
}

/** A test over the sensor's own Wi-Fi */
export interface NetSpeedResult {
  at: string | null;
  downMbps: number | null;
  upMbps: number | null;
  idleMs: number | null;
  loadedMs: number | null;
  /** What else used the line when the test started */
  otherMbps: number | null;
}

export interface NetSpeedtests {
  hours: number;
  tests: NetSpeedResult[] | null;
  /** Fastest rates the router's counters saw, in bits per second */
  linePeakRxBps: number | null;
  linePeakTxBps: number | null;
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
