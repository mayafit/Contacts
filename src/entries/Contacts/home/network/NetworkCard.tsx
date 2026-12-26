/**
 * @fileoverview The network summary on the Home page: a radar of the online devices, the
 * current throughput, the internet line, devices and alerts, and the way to the full view
 * @module Contacts/home/network/NetworkCard
 */

import React, { useMemo } from 'react';
import { GlobalStyles } from '@mui/material';
import { Link, useInRouterContext } from 'react-router';
import type { Translate } from '../strings';
import { mbps, millis, percent } from './format';
import { NET_CSS } from './networkStyles';
import { useHomeNetwork } from './useHomeNetwork';
import type { NetDevice } from './types';

export const NETWORK_PATH = '/home/network';

/** One dot per online device, placed by its position in the list (golden angle) */
const Radar: React.FC<{ devices: NetDevice[] }> = ({ devices }) => {
  const dots = useMemo(
    () =>
      devices
        .filter((d) => d.online)
        .slice(0, 48)
        .map((d, i) => {
          const a = i * 2.39996;
          const r = 14 + ((i * 17) % 40);
          return {
            key: d.mac ?? String(i),
            x: 60 + r * Math.cos(a),
            y: 60 + r * Math.sin(a),
            isNew: d.status === 'new',
          };
        }),
    [devices],
  );
  return (
    <svg className="nradar" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      {[18, 36, 56].map((r) => (
        <circle key={r} className="ring" cx={60} cy={60} r={r} />
      ))}
      <path className="sweep" d="M60 60 L60 4 A56 56 0 0 1 108 32 Z" />
      {dots.map((d) => (
        <circle key={d.key} className={d.isNew ? 'blip new' : 'blip'} cx={d.x} cy={d.y} r={2.6} />
      ))}
    </svg>
  );
};

/** A real link inside the app; a plain one when rendered without a router */
const OpenFull: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  useInRouterContext() ? (
    <Link className="nbtn" to={NETWORK_PATH}>
      {children}
    </Link>
  ) : (
    <a className="nbtn" href={NETWORK_PATH}>
      {children}
    </a>
  );

/**
 * The card. Renders nothing when the network view is not turned on.
 * @returns Section, or null
 */
const NetworkCard: React.FC<{ t: Translate }> = ({ t }) => {
  const net = useHomeNetwork(false);
  const { live, summary, status } = net;

  if (status === 'off') {
    return null;
  }

  // Not live.alertsOpen: the monitor does not know which alerts the Owner cleared
  const open = summary?.alerts.open ?? 0;
  const critical = summary?.alerts.critical ?? 0;
  const up = live?.internet.up;

  return (
    <section className="net-root ncard" aria-labelledby="netH">
      <GlobalStyles styles={NET_CSS} />
      <div className="nrow">
        <h2 id="netH" className="net-h">
          {t('net_title')}
        </h2>
        <OpenFull>{t('net_open')}</OpenFull>
      </div>
      {status === 'offline' && (
        <p className="nbanner" role="status">
          <b>{t('net_offline_t')}</b> {t('net_offline_b')} {live ? t('net_stale') : ''}
        </p>
      )}
      {status === 'expired' && (
        <p className="nbanner" role="status">
          {t('net_expired')}
        </p>
      )}
      {!live ? (
        status === 'loading' && <p role="status">{t('net_loading')}</p>
      ) : (
        <div className="ncard-body">
          <Radar devices={net.devices ?? []} />
          <div className="nrates">
            {(
              [
                ['net_down', live.wan.rxBps, '↓'],
                ['net_up', live.wan.txBps, '↑'],
              ] as const
            ).map(([label, value, arrow]) => (
              <div key={label}>
                <small>
                  <span aria-hidden="true">{arrow} </span>
                  {t(label)}
                </small>
                <b className="num" dir="ltr">
                  {mbps(value)} <em>{t('net_mbps')}</em>
                </b>
              </div>
            ))}
          </div>
          <dl className="nfacts">
            <dt>{t('net_internet')}</dt>
            <dd className={up === false ? 'bad' : 'good'}>
              {up === false ? t('net_offline') : up ? t('net_online') : t('unknown')}
            </dd>
            <dt>{t('net_latency')}</dt>
            <dd className="num">{millis(live.internet.rttMs?.cloudflare)}</dd>
            <dt>{t('net_jitter')}</dt>
            <dd className="num">{millis(live.internet.jitterMs)}</dd>
            <dt>{t('net_loss')}</dt>
            <dd className="num">{percent(live.internet.lossPct)}</dd>
            <dt>{t('net_devices_online')}</dt>
            <dd className="num">{live.devicesOnline}</dd>
            <dt>{t('net_devices_new')}</dt>
            <dd className="num">{summary?.devices.new24h ?? '–'}</dd>
          </dl>
        </div>
      )}
      {live && summary && (
        <p
          className={`nchip${critical > 0 ? ' crit' : open > 0 ? ' warn' : ''}`}
          data-testid="net-alerts"
        >
          {open > 0 ? `${t('net_alerts')}: ${open}` : t('net_alerts_none')}
          {critical > 0 ? ` · ${t('net_critical', critical)}` : ''}
        </p>
      )}
    </section>
  );
};

export default NetworkCard;
