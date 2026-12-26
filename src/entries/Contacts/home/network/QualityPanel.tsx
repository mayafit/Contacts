/**
 * @fileoverview The internet line's grade with its reasons, and the hourly speed tests
 * @module Contacts/home/network/QualityPanel
 */

import React, { useMemo } from 'react';
import type { HomeKey, HomeLang, Translate } from '../strings';
import { DASH, mbps, when } from './format';
import LineChart from './LineChart';
import { lineQuality } from './quality';
import type { NetSpeedResult, NetSpeedtests, NetStability } from './types';

interface Props {
  day: NetStability | null;
  speed: NetSpeedtests | null;
  t: Translate;
  lang: HomeLang;
}

const NO_TESTS: NetSpeedResult[] = [];

/**
 * Grade, measures, speed facts and the week's tests.
 * @returns Section
 */
const QualityPanel: React.FC<Props> = ({ day, speed, t, lang }) => {
  const tests = speed?.tests ?? NO_TESTS;
  const { grade, measures, usualMbps } = useMemo(() => lineQuality(day, tests), [day, tests]);
  const last = tests.at(-1);
  const text = (v: number | null | undefined): string =>
    typeof v === 'number' ? `${mbps(v * 1e6)} ${t('net_mbps')}` : DASH;
  const word = (g: string): string => t(`net_q_${g}` as HomeKey);

  return (
    <section className="npanel" aria-label={t('net_quality_h')}>
      <h2 className="net-h">{t('net_quality_h')}</h2>
      <div className="ncols">
        <div>
          <h3>{t('net_q_overall')}</h3>
          <p className={`nchip q-${grade}`} data-testid="net-grade">
            {word(grade)}
          </p>
          <div className="nscroll">
            <table className="nplain">
              <thead>
                <tr>
                  <th scope="col">{t('net_q_measure')}</th>
                  <th scope="col">{t('net_q_value')}</th>
                  <th scope="col">{t('net_q_rating')}</th>
                </tr>
              </thead>
              <tbody>
                {measures.map((m) => (
                  <tr key={m.label}>
                    <th scope="row">{t(m.label)}</th>
                    <td className="num">
                      <bdi>{m.value}</bdi>
                    </td>
                    <td className={`q-${m.grade}`}>
                      {m.grade === 'unknown' ? DASH : word(m.grade)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <LineChart
            title={t('net_speed_h')}
            t={t}
            lang={lang}
            times={tests.map((x) => x.at)}
            format={(v) => text(v)}
            series={[
              { label: t('net_down'), color: '#22d3ee', values: tests.map((x) => x.downMbps) },
              { label: t('net_up'), color: '#a78bfa', values: tests.map((x) => x.upMbps) },
            ]}
          />
          <dl className="nfacts nstack">
            <dt>{t('net_speed_last')}</dt>
            <dd>
              <bdi>↓ {text(last?.downMbps)}</bdi> · <bdi>↑ {text(last?.upMbps)}</bdi>{' '}
              <span className="nmuted">{when(last?.at, lang)}</span>
            </dd>
            <dt>{t('net_speed_usual')}</dt>
            <dd>
              <bdi>{text(usualMbps)}</bdi>
            </dd>
            <dt>{t('net_speed_peak')}</dt>
            <dd>
              <bdi>
                {typeof speed?.linePeakRxBps === 'number' ? text(speed.linePeakRxBps / 1e6) : DASH}
              </bdi>
            </dd>
          </dl>
          <p className="nmuted">{t('net_speed_note')}</p>
        </div>
      </div>
    </section>
  );
};

export default React.memo(QualityPanel);
