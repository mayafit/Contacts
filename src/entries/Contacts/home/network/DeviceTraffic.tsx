/**
 * @fileoverview The ports and protocols of one device: what it receives and what it sends,
 * as far as the monitor can see
 * @module Contacts/home/network/DeviceTraffic
 */

import React from 'react';
import type { HomeKey, HomeLang, Translate } from '../strings';
import { when } from './format';
import type { NetDeviceDetails, NetTraffic } from './types';

const DIRECTIONS: Record<string, HomeKey> = {
  announces: 'net_dir_announces',
  asks: 'net_dir_asks',
  'to-pi': 'net_dir_to_pi',
  'from-pi': 'net_dir_from_pi',
};

/** "_googlecast" reads better without the underscore */
const bare = (service: string): string => service.replace(/^_/, '').replace(/\._(tcp|udp).*$/, '');

const Rows: React.FC<{ rows: NetTraffic[]; t: Translate; lang: HomeLang }> = ({
  rows,
  t,
  lang,
}) => (
  <ul className="nprotos">
    {rows.map((r) => (
      <li key={`${r.direction}-${r.proto}-${r.port}`}>
        <b dir="ltr">{r.proto}</b> <span className="ntag">{t('net_proto_port', r.port)}</span>
        <div>
          {t(DIRECTIONS[r.direction ?? ''] ?? 'net_dir_announces')}
          {(r.details ?? []).length > 0 && (
            <>
              : <bdi>{(r.details ?? []).map(bare).join(', ')}</bdi>
            </>
          )}
        </div>
        <span className="nmuted">{t('net_seen_times', r.count, when(r.lastSeen, lang))}</span>
      </li>
    ))}
  </ul>
);

/**
 * Two groups, "Receives" and "Sends", and what is not visible.
 * @returns Fragment
 */
const DeviceTraffic: React.FC<{ details: NetDeviceDetails; t: Translate; lang: HomeLang }> = ({
  details,
  t,
  lang,
}) => {
  const traffic = details.traffic ?? [];
  const received = traffic.filter((r) => r.direction === 'from-pi');
  const sent = traffic.filter((r) => r.direction !== 'from-pi');
  const ports = details.ports ?? [];
  const services = details.services ?? [];
  return (
    <>
      <h3>{t('net_receives')}</h3>
      <h4>{t('net_ports_accepts')}</h4>
      {ports.length > 0 ? (
        <ul className="nports">
          {ports.map((p) => (
            <li key={p.port} className={p.open ? '' : 'nmuted'}>
              <b className="num">{p.port}</b> <bdi>{p.name}</bdi>
              {p.open ? '' : ` (${t('net_port_closed')})`}
            </li>
          ))}
        </ul>
      ) : (
        <p className="nmuted">
          {t(details.portsChecked ? 'net_ports_none' : 'net_ports_unchecked')}
        </p>
      )}
      {received.length > 0 && <Rows rows={received} t={t} lang={lang} />}
      <h3>{t('net_sends')}</h3>
      {sent.length > 0 ? (
        <Rows rows={sent} t={t} lang={lang} />
      ) : (
        <p className="nmuted">{t('net_traffic_none')}</p>
      )}
      {services.length > 0 && (
        <>
          <h4>{t('net_services')}</h4>
          <p dir="ltr">{services.map(bare).join(', ')}</p>
        </>
      )}
      <p className="nmuted">{t('net_traffic_note')}</p>
    </>
  );
};

export default DeviceTraffic;
