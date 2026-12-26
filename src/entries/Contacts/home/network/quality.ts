/**
 * @fileoverview Rates the internet line from what the monitor measured. Pure, so the limits
 * are tested; the worst measure decides the overall grade.
 * @module Contacts/home/network/quality
 */

import type { HomeKey } from '../strings';
import { millis, percent } from './format';
import type { NetSpeedResult, NetStability } from './types';

export type Grade = 'good' | 'fair' | 'poor' | 'unknown';

export interface Measure {
  label: HomeKey;
  value: string;
  grade: Grade;
}

/** The fewest tests a "usual" speed is taken from */
export const MIN_TESTS = 6;

const known = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/**
 * The middle value.
 * @param values - Values; unknown ones are left out
 * @returns The median, or null when nothing is known
 */
export const median = (values: (number | null | undefined)[]): number | null => {
  const sorted = values.filter(known).sort((a, b) => a - b);
  return sorted.length > 0 ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
};

/** Smaller is better: up to `good`, up to `fair`, else poor */
const atMost = (v: number | null | undefined, good: number, fair: number): Grade =>
  !known(v) ? 'unknown' : v <= good ? 'good' : v <= fair ? 'fair' : 'poor';

const ORDER: Grade[] = ['unknown', 'good', 'fair', 'poor'];

/**
 * The line's quality.
 * @param day - Stability of the last 24 hours
 * @param tests - Speed tests, oldest first
 * @returns The overall grade, each measure, and the usual download speed in Mbit/s
 */
export const lineQuality = (
  day: NetStability | null,
  tests: NetSpeedResult[],
): { grade: Grade; measures: Measure[]; usualMbps: number | null } => {
  const recent = tests.slice(-24);
  // The rise of the delay while the line is busy, over a day of tests
  const added = median(
    recent.map((x) =>
      known(x.loadedMs) && known(x.idleMs) ? Math.max(0, x.loadedMs - x.idleMs) : null,
    ),
  );
  const speeds = tests.map((x) => x.downMbps).filter(known);
  const usualMbps = speeds.length >= MIN_TESTS ? median(speeds) : null;
  // Three tests, so one test that met a busy line does not change the grade
  const latest = median(speeds.slice(-3));
  const ratio = usualMbps && latest !== null ? (latest / usualMbps) * 100 : null;
  const measures: Measure[] = [
    {
      label: 'net_uptime',
      value: percent(day?.uptimePct, 3),
      grade: known(day?.uptimePct) ? atMost(100 - day.uptimePct, 0.1, 1) : 'unknown',
    },
    { label: 'net_loss', value: percent(day?.lossPct, 2), grade: atMost(day?.lossPct, 0.5, 2) },
    { label: 'net_rtt_p95', value: millis(day?.rttP95Ms), grade: atMost(day?.rttP95Ms, 50, 120) },
    { label: 'net_jitter', value: millis(day?.jitterMs), grade: atMost(day?.jitterMs, 15, 30) },
    {
      label: 'net_reconnects',
      value: day ? String(day.wanReconnects) : '–',
      grade: atMost(day?.wanReconnects, 1, 3),
    },
    { label: 'net_q_loaded', value: millis(added), grade: atMost(added, 60, 200) },
    {
      label: 'net_q_speed',
      value: percent(ratio, 0),
      grade: ratio === null ? 'unknown' : atMost(100 - ratio, 25, 50),
    },
  ];
  const grade = measures.reduce<Grade>(
    (worst, m) => (ORDER.indexOf(m.grade) > ORDER.indexOf(worst) ? m.grade : worst),
    'unknown',
  );
  return { grade, measures, usualMbps };
};
