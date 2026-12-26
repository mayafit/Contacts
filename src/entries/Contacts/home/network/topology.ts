/**
 * @fileoverview Where each device sits on the map: mesh nodes on the inner ring around the
 * hub, everything else on outer rings, one arc per kind. The top is left free for the uplink.
 * @module Contacts/home/network/topology
 */

import type { NetDevice, NetEvent } from './types';

export const MAP = { width: 1000, height: 720, cx: 500, cy: 450 } as const;
export const INTERNET = { x: 500, y: 50 } as const;
export const GATEWAY = { x: 500, y: 150 } as const;

/** The most devices drawn */
export const MAX_NODES = 64;

/** Degrees clockwise from the top that no device uses, on each side */
const TOP_GAP = 35;

export interface MapNode {
  device: NetDevice;
  x: number;
  y: number;
  mesh: boolean;
  critical: boolean;
}

export interface KindLabel {
  kind: string;
  x: number;
  y: number;
}

const polar = (radius: number, degrees: number): { x: number; y: number } => {
  const a = ((degrees - 90) * Math.PI) / 180;
  return { x: MAP.cx + radius * Math.cos(a), y: MAP.cy + radius * Math.sin(a) };
};

/**
 * MACs and IPs with a critical event in the last 24 hours that the Owner has not cleared.
 * @param events - Recent events
 * @param nowMs - Now
 */
export const criticalTargets = (events: NetEvent[], nowMs: number): Set<string> => {
  const hit = new Set<string>();
  events.forEach((e) => {
    if (!e.cleared && e.severity === 'critical' && e.at && nowMs - Date.parse(e.at) < 86_400_000) {
      if (e.mac) {
        hit.add(e.mac);
      }
      if (e.ip) {
        hit.add(e.ip);
      }
    }
  });
  return hit;
};

/**
 * Places the online devices, at most MAX_NODES; mesh, critical and new ones are kept first.
 * @param devices - All devices
 * @param hit - From criticalTargets
 * @returns Nodes, one label per kind, and how many online devices were left out
 */
export const layout = (
  devices: NetDevice[],
  hit: ReadonlySet<string>,
): { nodes: MapNode[]; labels: KindLabel[]; more: number } => {
  const node = (device: NetDevice, p: { x: number; y: number }, mesh: boolean): MapNode => ({
    device,
    ...p,
    mesh,
    critical: (!!device.mac && hit.has(device.mac)) || (!!device.ip && hit.has(device.ip)),
  });
  const rank = (d: NetDevice): number =>
    d.kind === 'router/mesh'
      ? 0
      : (d.mac && hit.has(d.mac)) || (d.ip && hit.has(d.ip))
        ? 1
        : d.status === 'new'
          ? 2
          : 3;
  const online = devices.filter((d) => d.online).sort((a, b) => rank(a) - rank(b));
  const shown = online.slice(0, MAX_NODES);
  const mesh = shown.filter((d) => d.kind === 'router/mesh');
  const rest = shown
    .filter((d) => d.kind !== 'router/mesh')
    .sort(
      (a, b) =>
        (a.kind ?? '').localeCompare(b.kind ?? '') || (a.ip ?? '').localeCompare(b.ip ?? ''),
    );
  const nodes = mesh.map((d, i) => node(d, polar(95, 90 + (i * 360) / mesh.length), true));
  const sweep = 360 - 2 * TOP_GAP;
  const step = sweep / Math.max(1, rest.length);
  const rings = rest.length > 18 ? [170, 215, 250] : rest.length > 9 ? [175, 240] : [200];
  const angleOf = (i: number): number => TOP_GAP + step * (i + 0.5);
  rest.forEach((d, i) => nodes.push(node(d, polar(rings[i % rings.length], angleOf(i)), false)));
  const labels: KindLabel[] = [];
  let first = 0;
  rest.forEach((d, i) => {
    if (i === rest.length - 1 || rest[i + 1].kind !== d.kind) {
      labels.push({ kind: d.kind ?? 'unknown', ...polar(285, (angleOf(first) + angleOf(i)) / 2) });
      first = i + 1;
    }
  });
  return { nodes, labels, more: online.length - shown.length };
};

/**
 * Seconds one dash takes to travel: faster with more traffic.
 * @param bps - Current WAN rate, down plus up
 */
export const flowSeconds = (bps: number): number =>
  Math.min(4, Math.max(0.35, 4 - Math.log10(1 + Math.max(0, bps) / 1e5)));
