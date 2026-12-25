/**
 * @fileoverview Uptime, outages and line quality of the last day and week
 * @module Contacts/home/network/StabilityPanel
 */

import React from 'react';
import type { HomeLang, Translate } from '../strings';
import { duration, millis, percent, when } from './format';
import type { NetStability } from './types';

const Window: React.FC<{
  title: string;
  data: NetStability | null;
  t: Translate;
  lang: HomeLang;
}> = ({ title, data, t, lang }) => (
  <div>
    <h3>{title}</h3>
    {data === null ? (
      <p className="nmuted">{t('net_nodata')}</p>
    ) : (
      <>
        <dl className="nfacts">
          <dt>{t('net_uptime')}</dt>
          <dd>{percent(data.uptimePct, 3)}</dd>
          <dt>{t('net_rtt_p50')}</dt>
          <dd>{millis(data.rttP50Ms)}</dd>
          <dt>{t('net_rtt_p95')}</dt>
          <dd>{millis(data.rttP95Ms)}</dd>
          <dt>{t('net_jitter')}</dt>
          <dd>{millis(data.jitterMs)}</dd>
          <dt>{t('net_loss')}</dt>
          <dd>{percent(data.lossPct, 2)}</dd>
          <dt>{t('net_reconnects')}</dt>
          <dd>{data.wanReconnects}</dd>
        </dl>
        <h4>{t('net_outages')}</h4>
        {(data.outages ?? []).length === 0 ? (
          <p className="nmuted">{t('net_outages_none')}</p>
        ) : (
          <ul className="nlist">
            {[...(data.outages ?? [])].reverse().map((o, i) => (
              <li key={`${o.from}-${i}`}>
                <span>{when(o.from, lang)}</span>
                <span className="num">
                  {duration(o.seconds)}
                  {o.to === null ? ` · ${t('net_ongoing')}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </>
    )}
  </div>
);

/**
 * The two windows side by side.
 * @returns Section
 */
const StabilityPanel: React.FC<{
  day: NetStability | null;
  week: NetStability | null;
  t: Translate;
  lang: HomeLang;
}> = ({ day, week, t, lang }) => (
  <section className="npanel" aria-label={t('net_stability')}>
    <h2 className="net-h">{t('net_stability')}</h2>
    <div className="ncols">
      <Window title={t('net_last_24h')} data={day} t={t} lang={lang} />
      <Window title={t('net_last_7d')} data={week} t={t} lang={lang} />
    </div>
  </section>
);

export default React.memo(StabilityPanel);
