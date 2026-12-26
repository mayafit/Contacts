/**
 * @fileoverview A small SVG line chart with a shared scale that starts at zero. Unknown
 * values break the line. Time runs left to right in both languages. Pointing at it, touching
 * it or using the arrow keys shows the values at that moment.
 * @module Contacts/home/network/LineChart
 */

import React, { useState } from 'react';
import type { HomeLang, Translate } from '../strings';
import { DASH, when } from './format';

export interface Series {
  label: string;
  /** CSS color */
  color: string;
  values: (number | null | undefined)[];
}

const W = 600;
const H = 140;

const known = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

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

const xOf = (i: number, count: number): number => (count > 1 ? (i / (count - 1)) * W : W);
const yOf = (v: number, top: number): number => H - 2 - (Math.max(0, v) / top) * (H - 8);

/**
 * The sample nearest to a place on the chart.
 * @param fraction - 0 (left edge) to 1 (right edge)
 * @param count - Number of samples
 */
export const nearest = (fraction: number, count: number): number =>
  Math.min(count - 1, Math.max(0, Math.round((fraction || 0) * (count - 1))));

const path = (values: Series['values'], top: number): string => {
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (!known(v)) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${xOf(i, values.length).toFixed(1)} ${yOf(v, top).toFixed(1)}`;
    pen = true;
  });
  return d;
};

interface Props {
  title: string;
  series: Series[];
  /** When each sample was taken; same length as the values */
  times: (string | null)[];
  /** The samples are seconds apart */
  fine?: boolean;
  /** Writes a value of the scale */
  format: (v: number) => string;
  t: Translate;
  lang: HomeLang;
}

/**
 * Title, legend, lines and the values at the chosen moment.
 * @returns Figure
 */
const LineChart: React.FC<Props> = ({ title, series, times, fine = false, format, t, lang }) => {
  const [chosen, setChosen] = useState<number | null>(null);
  const all = series.flatMap((s) => s.values).filter(known);
  const peak = all.reduce((a, b) => Math.max(a, b), 0);
  const top = niceMax(peak);
  const count = times.length;
  const last = count - 1;
  // The live chart grows and slides under the pointer; never point past its end
  const at = chosen === null ? null : Math.min(chosen, last);
  const written = (i: number): string =>
    [
      when(times[i], lang, fine),
      ...series.map((s) => {
        const v = s.values[i];
        return `${s.label}: ${known(v) ? format(v) : DASH}`;
      }),
    ].join(', ');
  const point = (e: React.PointerEvent<HTMLDivElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    setChosen(nearest((e.clientX - box.left) / box.width, count));
  };
  const onKey = (e: React.KeyboardEvent): void => {
    const from = at ?? last;
    const to = {
      ArrowLeft: from - 1,
      ArrowDown: from - 1,
      ArrowRight: from + 1,
      ArrowUp: from + 1,
      PageDown: from - 12,
      PageUp: from + 12,
      Home: 0,
      End: last,
    }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      setChosen(Math.min(last, Math.max(0, to)));
    } else if (e.key === 'Escape') {
      setChosen(null);
    }
  };
  const place = at === null ? 0 : xOf(at, count) / W;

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
          <div
            className="nplot"
            role="slider"
            tabIndex={0}
            aria-label={t('net_chart_cursor', title)}
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={at ?? last}
            aria-valuetext={written(at ?? last)}
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={(e) => e.pointerType !== 'touch' && setChosen(null)}
            onFocus={() => setChosen((c) => c ?? last)}
            onBlur={() => setChosen(null)}
            onKeyDown={onKey}
          >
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
              {at !== null && (
                <line className="cursor" x1={place * W} x2={place * W} y1={0} y2={H} />
              )}
            </svg>
            {at !== null && (
              <>
                {series.map((s) => {
                  const v = s.values[at];
                  return known(v) ? (
                    <i
                      key={s.label}
                      className="ndot"
                      aria-hidden="true"
                      style={{
                        left: `${place * 100}%`,
                        top: `${(yOf(v, top) / H) * 100}%`,
                        background: s.color,
                      }}
                    />
                  ) : null;
                })}
                <div
                  className="ntip"
                  data-testid="chart-tip"
                  aria-hidden="true"
                  dir={lang === 'he' ? 'rtl' : 'ltr'}
                  style={
                    place > 0.5
                      ? { right: `calc(${(1 - place) * 100}% + 10px)` }
                      : { left: `calc(${place * 100}% + 10px)` }
                  }
                >
                  <b>{when(times[at], lang, fine)}</b>
                  {series.map((s) => {
                    const v = s.values[at];
                    return (
                      <span key={s.label}>
                        <i style={{ background: s.color }} />
                        {s.label} <bdi className="num">{known(v) ? format(v) : DASH}</bdi>
                      </span>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <span className="num nmuted">{t('net_peak', format(peak))}</span>
        </div>
      )}
    </figure>
  );
};

export default LineChart;
