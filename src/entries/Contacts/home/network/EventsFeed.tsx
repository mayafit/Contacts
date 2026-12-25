/**
 * @fileoverview What the monitor noticed, newest first
 * @module Contacts/home/network/EventsFeed
 */

import React from 'react';
import { Icon } from '../parts';
import type { HomeLang, Translate } from '../strings';
import { eventLabel, when } from './format';
import type { NetEvent, NetSeverity } from './types';

/** Types shown highlighted: someone or something is reaching where it should not */
const HIGHLIGHT = new Set([
  'decoy_touch',
  'port_scan',
  'gateway_mac_changed',
  'upnp_mapping_added',
]);

const SEVERITY: Record<
  NetSeverity,
  { icon: string; label: 'net_sev_info' | 'net_sev_warning' | 'net_sev_critical' }
> = {
  info: { icon: 'check', label: 'net_sev_info' },
  warning: { icon: 'alert', label: 'net_sev_warning' },
  critical: { icon: 'shield', label: 'net_sev_critical' },
};

/**
 * The event list.
 * @returns Section
 */
const EventsFeed: React.FC<{ events: NetEvent[] | null; t: Translate; lang: HomeLang }> = ({
  events,
  t,
  lang,
}) => (
  <section className="npanel" aria-label={t('net_events_h')}>
    <h2 className="net-h">{t('net_events_h')}</h2>
    {events === null ? (
      <p role="status">{t('loading')}</p>
    ) : events.length === 0 ? (
      <p className="nmuted">{t('net_events_none')}</p>
    ) : (
      <ol className="nevents">
        {events.map((e, i) => {
          const severity = e.severity && e.severity in SEVERITY ? e.severity : 'info';
          const critical = severity === 'critical' && HIGHLIGHT.has(e.type ?? '');
          return (
            <li
              key={`${e.id}-${i}`}
              data-severity={severity}
              className={`${severity}${critical ? ' hot' : ''}`}
            >
              <Icon name={SEVERITY[severity].icon} className="sm" />
              <div>
                <b>{eventLabel(t, e.type)}</b>
                <span className="nmuted">
                  {t(SEVERITY[severity].label)} · {when(e.at, lang)}
                </span>
                <p dir="auto">{e.message}</p>
              </div>
            </li>
          );
        })}
      </ol>
    )}
  </section>
);

export default React.memo(EventsFeed);
