/**
 * @fileoverview One device: details, open ports and when it was present
 * @module Contacts/home/network/DeviceDrawer
 */

import React, { useEffect, useState } from 'react';
import { Drawer } from '@mui/material';
import { backendApiClient } from '../../../../services/api/BackendApiClient';
import type { HomeLang, Translate } from '../strings';
import { DASH, deviceName, kindLabel, presence, when } from './format';
import type { NetDevice, NetSegment } from './types';

const DAY = 86_400_000;

const Bar: React.FC<{ title: string; segments: NetSegment[]; windowMs: number; t: Translate }> = ({
  title,
  segments,
  windowMs,
  t,
}) => {
  const { spans, covered } = presence(segments, windowMs, Date.now());
  const summary = t('net_presence_pct', Math.round(covered * 100));
  return (
    <div>
      <h4>{title}</h4>
      <svg
        className="nbar"
        viewBox="0 0 1000 24"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${title}. ${summary}`}
      >
        <rect className="bg" x={0} y={0} width={1000} height={24} />
        {spans.map((s, i) => (
          <rect
            key={`${s.start}-${i}`}
            x={s.start * 1000}
            y={0}
            width={Math.max(2, s.width * 1000)}
            height={24}
          />
        ))}
      </svg>
      <span className="nmuted">{summary}</span>
    </div>
  );
};

interface Props {
  device: NetDevice | null;
  onClose: () => void;
  t: Translate;
  lang: HomeLang;
  dir: 'rtl' | 'ltr';
}

/**
 * A side drawer; MUI keeps the focus inside and closes it on Escape.
 * @returns Drawer
 */
const DeviceDrawer: React.FC<Props> = ({ device, onClose, t, lang, dir }) => {
  const mac = device?.mac ?? null;
  const [history, setHistory] = useState<{ mac: string; segments: NetSegment[] | null } | null>(
    null,
  );

  useEffect(() => {
    if (!mac) {
      return undefined;
    }
    let current = true;
    backendApiClient.homeNetworkHistory(mac, 7).then(
      (h) => current && setHistory({ mac, segments: h.segments ?? [] }),
      () => current && setHistory({ mac, segments: null }),
    );
    return () => {
      current = false;
    };
  }, [mac]);

  const loaded = history && history.mac === mac ? history : null;

  return (
    <Drawer
      anchor={dir === 'rtl' ? 'left' : 'right'}
      open={device !== null}
      onClose={onClose}
      PaperProps={
        {
          className: 'net-root ndrawer',
          role: 'dialog',
          'aria-labelledby': 'net-device-h',
          dir,
          lang,
        } as object
      }
    >
      {device && (
        <>
          <div className="nrow">
            <h2 id="net-device-h" dir="auto">
              {deviceName(t, device)}
            </h2>
            <button type="button" className="nbtn" onClick={onClose}>
              {t('net_close')}
            </button>
          </div>
          <dl className="nfacts">
            <dt>{t('net_col_state')}</dt>
            <dd>{device.online ? t('net_state_on') : t('net_state_off')}</dd>
            <dt>{t('net_col_ip')}</dt>
            <dd dir="ltr">{device.ip ?? DASH}</dd>
            <dt>{t('net_mac')}</dt>
            <dd dir="ltr">{device.mac ?? DASH}</dd>
            <dt>{t('net_vendor')}</dt>
            <dd dir="auto">{device.vendor ?? DASH}</dd>
            <dt>{t('net_col_kind')}</dt>
            <dd>{kindLabel(t, device.kind)}</dd>
            <dt>{t('net_first_seen')}</dt>
            <dd>{when(device.firstSeen, lang)}</dd>
            <dt>{t('net_col_seen')}</dt>
            <dd>{when(device.lastSeen, lang)}</dd>
          </dl>
          <h4>{t('net_ports')}</h4>
          <p className="num" dir="ltr">
            {(device.openPorts ?? []).length > 0
              ? device.openPorts?.join(', ')
              : t('net_ports_none')}
          </p>
          {!loaded ? (
            <p role="status">{t('loading')}</p>
          ) : loaded.segments === null ? (
            <p role="alert">{t('net_history_fail')}</p>
          ) : (
            <>
              <Bar title={t('net_presence_24h')} segments={loaded.segments} windowMs={DAY} t={t} />
              <Bar
                title={t('net_presence_7d')}
                segments={loaded.segments}
                windowMs={7 * DAY}
                t={t}
              />
            </>
          )}
        </>
      )}
    </Drawer>
  );
};

export default DeviceDrawer;
