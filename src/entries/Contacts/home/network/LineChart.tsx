/**
 * @fileoverview A small SVG line chart with a shared scale that starts at zero. Unknown
 * values break the line. Time runs left to right in both languages.
 * @module Contacts/home/network/LineChart
 */

import React from 'react';
import type { Translate } from '../strings';

export interface Series {
  label: string;
  /** CSS color */
  color: string;
  values: (number | null | undefined)[];
}

const W = 600;
const H = 140;

/**
 * The top of the scale: the next 1, 2 or 5 times a power of ten.
 * @param max - Largest value
 */
export const niceMax = (max: number): number => {
  if (!(max > 0)) {
    return 1;
  }
  const unit = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 5, 10].find((m) => m * unit >= max) ?? 10) * unit;
};

const path = (values: Series['values'], top: number): string => {
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      pen = false;
      return;
    }
    const x = values.length > 1 ? (i / (values.length - 1)) * W : W;
    const y = H - 2 - (Math.max(0, v) / top) * (H - 8);
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  });
  return d;
};

interface Props {
  title: string;
  series: Series[];
  /** Writes a value of the scale */
  format: (v: number) => string;
  t: Translate;
}

/**
 * Title, legend and lines.
 * @returns Figure
 */
const LineChart: React.FC<Props> = ({ title, series, format, t }) => {
  const all = series.flatMap((s) => s.values).filter((v): v is number => typeof v === 'number');
  const peak = all.reduce((a, b) => Math.max(a, b), 0);
  const top = niceMax(peak);
  return (
    <figure className="nchart">
      <figcaption>
        <h3>{title}</h3>
        <span className="legend">
          {series.map((s) => (
            <span key={s.label}>
              <i style={{ background: s.color }} aria-hidden="true" />
              {s.label}
            </span>
          ))}
        </span>
      </figcaption>
      {all.length === 0 ? (
        <p className="nmuted">{t('net_nodata')}</p>
      ) : (
        <div dir="ltr">
          <span className="num nmuted">{format(top)}</span>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`${title}. ${t('net_peak', format(peak))}`}
          >
            {[0.25, 0.5, 0.75].map((f) => (
              <line key={f} className="grid" x1={0} x2={W} y1={H * f} y2={H * f} />
            ))}
            {series.map((s) => (
              <path key={s.label} d={path(s.values, top)} stroke={s.color} />
            ))}
          </svg>
          <span className="num nmuted">{t('net_peak', format(peak))}</span>
        </div>
      )}
    </figure>
  );
};

export default LineChart;
