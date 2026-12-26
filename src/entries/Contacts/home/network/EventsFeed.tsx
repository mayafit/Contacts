/**
 * @fileoverview What the monitor noticed, newest first. Each event can be explained and
 * cleared; cleared events stay stored and can be shown or brought back.
 * @module Contacts/home/network/EventsFeed
 */

import React, { useId, useMemo, useState } from 'react';
import { Icon } from '../parts';
import type { HomeLang, Translate } from '../strings';
import { eventHelp } from './eventHelp';
import { deviceName, eventLabel, when } from './format';
import type { NetDevice, NetEvent, NetSeverity } from './types';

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

/** What to clear: one event, or it and everything older */
export type ClearScope = 'event' | 'through';

/**
 * The latest event by time, then by number.
 * @param events - Events in any order
 */
export const newestEvent = (events: NetEvent[]): NetEvent | null =>
  events.reduce<NetEvent | null>((best, e) => {
    if (!e.at) {
      return best;
    }
    const diff = best?.at ? Date.parse(e.at) - Date.parse(best.at) : 1;
    return diff > 0 || (diff === 0 && best && e.id > best.id) ? e : best;
  }, null);

interface RowProps {
  event: NetEvent;
  device: NetDevice | undefined;
  busy: boolean;
  onClear: (scope: ClearScope, e: NetEvent) => void;
  onOpen: (d: NetDevice) => void;
  t: Translate;
  lang: HomeLang;
}

const EventRow: React.FC<RowProps> = ({ event: e, device, busy, onClear, onOpen, t, lang }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const severity = e.severity && e.severity in SEVERITY ? e.severity : 'info';
  const critical = severity === 'critical' && HIGHLIGHT.has(e.type ?? '');
  const label = eventLabel(t, e.type);
  const help = eventHelp(e.type, lang);
  return (
    <li
      data-severity={severity}
      className={`${severity}${critical && !e.cleared ? ' hot' : ''}${e.cleared ? ' cleared' : ''}`}
    >
      <Icon name={SEVERITY[severity].icon} className="sm" />
      <div className="nevent">
        <b>{label}</b>
        <span className="nmuted">
          {t(SEVERITY[severity].label)} · {when(e.at, lang)}
          {e.cleared ? ` · ${t('net_cleared')}` : ''}
        </span>
        <p dir="auto">{e.message}</p>
        {device && (
          <p>
            <span className="nmuted">{t('net_event_device')}: </span>
            <button type="button" className="nsort nlinkb" onClick={() => onOpen(device)}>
              <bdi>{deviceName(t, device)}</bdi>
            </button>
          </p>
        )}
        {open && (
          <dl id={id} className="nhelp">
            <dt>{t('net_ex_what')}</dt>
            <dd>{help.what}</dd>
            <dt>{t('net_ex_why')}</dt>
            <dd>{help.why}</dd>
            <dt>{t('net_ex_do')}</dt>
            <dd>{help.todo}</dd>
          </dl>
        )}
      </div>
      <div className="nacts">
        <button
          type="button"
          className="nbtn small"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          aria-label={t('net_explain_one', label)}
          onClick={() => setOpen((v) => !v)}
        >
          {t('net_explain')}
        </button>
        {!e.cleared && e.at && (
          <button
            type="button"
            className="nbtn small"
            disabled={busy}
            aria-label={t('net_clear_one', label)}
            onClick={() => onClear('event', e)}
          >
            {t('net_clear')}
          </button>
        )}
      </div>
    </li>
  );
};

interface Props {
  events: NetEvent[] | null;
  devices: NetDevice[];
  /** Resolves when the list is up to date again; rejects when nothing was changed */
  onClear: (scope: ClearScope, e: NetEvent) => Promise<void>;
  onRestore: () => Promise<void>;
  onOpen: (d: NetDevice) => void;
  t: Translate;
  lang: HomeLang;
}

/**
 * The event list.
 * @returns Section
 */
const EventsFeed: React.FC<Props> = ({ events, devices, onClear, onRestore, onOpen, t, lang }) => {
  const [showCleared, setShowCleared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const byMac = useMemo(() => new Map(devices.map((d) => [d.mac, d])), [devices]);
  const open = (events ?? []).filter((e) => !e.cleared);
  const cleared = (events ?? []).length - open.length;
  const shown = showCleared ? (events ?? []) : open;
  const newest = newestEvent(open);
  const run = (change: () => Promise<void>): void => {
    setBusy(true);
    setFailed(false);
    change()
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };

  return (
    <section className="npanel" aria-label={t('net_events_h')}>
      <div className="nrow">
        <h2 className="net-h">{t('net_events_h')}</h2>
        <div className="nacts">
          {cleared > 0 && (
            <button
              type="button"
              className="nbtn small"
              aria-pressed={showCleared}
              onClick={() => setShowCleared((v) => !v)}
            >
              {t('net_show_cleared', cleared)}
            </button>
          )}
          {cleared > 0 && showCleared && (
            <button
              type="button"
              className="nbtn small"
              disabled={busy}
              onClick={() => run(onRestore)}
            >
              {t('net_restore')}
            </button>
          )}
          {newest && (
            <button
              type="button"
              className="nbtn small"
              disabled={busy}
              onClick={() => run(() => onClear('through', newest))}
            >
              {t('net_clear_all')}
            </button>
          )}
        </div>
      </div>
      {failed && (
        <p className="nbanner" role="alert">
          {t('net_clear_fail')}
        </p>
      )}
      {events === null ? (
        <p role="status">{t('loading')}</p>
      ) : shown.length === 0 ? (
        <p className="nmuted">{t(events.length === 0 ? 'net_events_none' : 'net_all_cleared')}</p>
      ) : (
        <ol className="nevents">
          {shown.map((e) => (
            <EventRow
              key={`${e.id}-${e.at}`}
              event={e}
              device={e.mac ? byMac.get(e.mac) : undefined}
              busy={busy}
              onClear={(scope, x) => run(() => onClear(scope, x))}
              onOpen={onOpen}
              t={t}
              lang={lang}
            />
          ))}
        </ol>
      )}
    </section>
  );
};

export default React.memo(EventsFeed);
