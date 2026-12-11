/**
 * @fileoverview Small visual parts of the Home tab: icons, the countdown ring, sparklines
 * and gauges. They draw SVG elements from numbers and never render text as markup.
 * @module Contacts/home/parts
 */

import React from 'react';
import { ICON_SHAPES } from './iconData';

/**
 * A line icon of the mockup.
 * @param props.name - Icon name (see iconData)
 * @param props.className - Extra classes (sm, fill, flip)
 * @returns SVG element, hidden from assistive technology
 */
export const Icon: React.FC<{ name: string; className?: string }> = ({ name, className = '' }) => (
  <svg className={`i ${className}`.trim()} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    {(ICON_SHAPES[name] ?? []).map(({ tag, ...attrs }, i) =>
      React.createElement(tag, { key: i, ...attrs }),
    )}
  </svg>
);

/**
 * The countdown ring around a tile's icon, or the big ring of the sheet.
 * @param props.fraction - Time left as a fraction of the run, 0 to 1
 * @param props.big - Draws the sheet's ring instead of the tile's
 * @returns SVG element
 */
export const Ring: React.FC<{ fraction: number; big?: boolean }> = ({ fraction, big = false }) => {
  const r = big ? 82 : 26;
  const c = 2 * Math.PI * r;
  const f = Math.min(1, Math.max(0, fraction));
  return (
    <svg
      className={big ? undefined : 'ring'}
      viewBox={big ? '0 0 176 176' : '0 0 58 58'}
      aria-hidden="true"
      focusable="false"
    >
      <circle className="rb" cx={big ? 88 : 29} cy={big ? 88 : 29} r={r} />
      <circle
        className="rf"
        cx={big ? 88 : 29}
        cy={big ? 88 : 29}
        r={r}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - f)}
      />
    </svg>
  );
};

/**
 * A line chart of a few numbers.
 * @param props.values - Numbers in time order
 * @param props.label - Accessible description
 * @param props.color - CSS color of the line
 * @returns SVG element, or null when there are fewer than two numbers
 */
export const Sparkline: React.FC<{ values: number[]; label: string; color?: string }> = ({
  values,
  label,
  color = 'var(--heat)',
}) => {
  if (values.length < 2) {
    return null;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * 300;
      const y = 50 - ((v - min) / span) * 44;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg className="spark" viewBox="0 0 300 56" preserveAspectRatio="none" role="img" aria-label={label}>
      <polyline points={points} stroke={color} />
    </svg>
  );
};

/** Colors of the usual cartridges, by name */
const INK_COLORS: [RegExp, string][] = [
  [/black|schwarz|שחור/i, 'var(--text)'],
  [/cyan|תכלת/i, '#0891b2'],
  [/magenta|מגנטה/i, '#c026d3'],
  [/yellow|צהוב/i, '#ca8a04'],
];

/**
 * A color for a consumable's bar.
 * @param name - The sensor's name
 * @returns CSS color
 */
export const inkColor = (name: string): string =>
  INK_COLORS.find(([re]) => re.test(name))?.[1] ?? 'var(--blue)';

/**
 * A labelled gauge for a percentage.
 * @param props.label - Name of the reading
 * @param props.percent - 0 to 100
 * @param props.low - Marks it as low (amber)
 * @param props.color - Bar color
 * @returns A row with the name, the bar and the value
 */
export const Gauge: React.FC<{ label: string; percent: number; low?: boolean; color?: string }> = ({
  label,
  percent,
  low = false,
  color = 'var(--blue)',
}) => (
  <div className={`gauge${low ? ' low' : ''}`}>
    <span dir="auto">{label}</span>
    <div className="bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
      <i style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: low ? 'var(--amber)' : color }} />
    </div>
    <b>{Math.round(percent)}%</b>
  </div>
);
