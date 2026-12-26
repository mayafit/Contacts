/**
 * @fileoverview The full network view (route /home/network): live map, throughput, latency,
 * line state, stability, devices and events. Admin only, like the Home tab.
 * @module Contacts/home/network/NetworkPage
 */

import React, { useCallback, useMemo, useState } from 'react';
import { Box, GlobalStyles } from '@mui/material';
import { Link } from 'react-router';
import { useHomeUi } from '../useHomeUi';
import DeviceDrawer from './DeviceDrawer';
import DevicesTable from './DevicesTable';
import EventsFeed from './EventsFeed';
import { mbps, millis, percent } from './format';
import LineChart from './LineChart';
import { NET_CSS } from './networkStyles';
import QualityPanel from './QualityPanel';
import StabilityPanel from './StabilityPanel';
import TopologyMap from './TopologyMap';
import { useHomeNetwork } from './useHomeNetwork';
import { flowSeconds } from './topology';
import type { NetDevice, NetEvent } from './types';

const CYAN = '#22d3ee';
const TEAL = '#2dd4bf';
const VIOLET = '#a78bfa';
const AMBER = '#fbbf24';

const rate = (v: number): string => mbps(v);

// One empty list each, so the memoized parts are not redrawn while there is no data
const NO_DEVICES: NetDevice[] = [];
const NO_EVENTS: NetEvent[] = [];

/**
 * The page.
 * @returns Page element
 */
const NetworkPage: React.FC = () => {
  const { t, lang, dir } = useHomeUi();
  const net = useHomeNetwork(true);
  const { live, status } = net;
  const [openMac, setOpenMac] = useState<string | null>(null);
  const opened = useMemo(
    () => net.devices?.find((d) => d.mac === openMac) ?? null,
    [net.devices, openMac],
  );
  const up = live?.internet.up;
  const openDevice = useCallback((d: NetDevice) => setOpenMac(d.mac), []);
  const closeDevice = useCallback(() => setOpenMac(null), []);
  // Rounded, so the map is redrawn only when the flow visibly changes speed
  const flow = flowSeconds((live?.wan.rxBps ?? 0) + (live?.wan.txBps ?? 0)).toFixed(1);
  const throughput = (
    label: string,
    times: (string | null)[],
    rx: (number | null | undefined)[],
    tx: (number | null | undefined)[],
    fine = false,
  ) => (
    <LineChart
      title={label}
      t={t}
      lang={lang}
      times={times}
      fine={fine}
      format={(v) => `${rate(v)} ${t('net_mbps')}`}
      series={[
        { label: t('net_down'), color: CYAN, values: rx },
        { label: t('net_up'), color: VIOLET, values: tx },
      ]}
    />
  );
  const latency = net.latency?.points ?? [];
  const day = net.wan?.points ?? [];

  return (
    <Box
      className="net-root npage"
      dir={dir}
      lang={lang}
      sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}
    >
      <GlobalStyles styles={NET_CSS} />
      <div className="nwrap">
        <header className="nrow">
          <h1>{t('net_ops')}</h1>
          <Link className="nbtn" to="/home">
            {t('net_back')}
          </Link>
        </header>
        {status === 'off' ? (
          <p className="nbanner">{t('net_off')}</p>
        ) : (
          <main>
            {status === 'offline' && (
              <p className="nbanner" role="alert">
                <b>{t('net_offline_t')}</b> {t('net_offline_b')} {live ? t('net_stale') : ''}
              </p>
            )}
            {status === 'expired' && (
              <p className="nbanner" role="alert">
                {t('net_expired')}
              </p>
            )}
            {status === 'loading' && <p role="status">{t('net_loading')}</p>}
            {live && (
              <dl className="nkpis">
                {[
                  [t('net_down'), `${mbps(live.wan.rxBps)} ${t('net_mbps')}`],
                  [t('net_up'), `${mbps(live.wan.txBps)} ${t('net_mbps')}`],
                  [
                    t('net_internet'),
                    up === false ? t('net_offline') : up ? t('net_online') : t('unknown'),
                  ],
                  [t('net_latency'), millis(live.internet.rttMs?.cloudflare)],
                  [t('net_jitter'), millis(live.internet.jitterMs)],
                  [t('net_loss'), percent(live.internet.lossPct)],
                  [
                    t('net_link'),
                    live.wan.linkUp === false
                      ? t('net_link_down')
                      : live.wan.linkUp
                        ? t('net_link_up')
                        : t('unknown'),
                  ],
                  [t('net_devices_online'), String(live.devicesOnline)],
                  [
                    t('net_speedtest'),
                    `${mbps((net.summary?.internet.speedtest?.downMbps ?? NaN) * 1e6)} ${t('net_mbps')}`,
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="num">
                      <bdi>{value}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <section className="npanel" aria-label={t('net_topology')}>
              <h2 className="net-h">{t('net_topology')}</h2>
              <TopologyMap
                devices={net.devices ?? NO_DEVICES}
                events={net.events ?? NO_EVENTS}
                seconds={flow}
                up={up !== false}
                onOpen={openDevice}
                t={t}
                lang={lang}
              />
            </section>
            <div className="ncols">
              <section className="npanel">
                {throughput(
                  t('net_throughput_live'),
                  net.samples.map((s) => new Date(s.at).toISOString()),
                  net.samples.map((s) => s.rxBps),
                  net.samples.map((s) => s.txBps),
                  true,
                )}
              </section>
              <section className="npanel">
                {throughput(
                  t('net_throughput_day'),
                  day.map((p) => p.t),
                  day.map((p) => p.rxBps),
                  day.map((p) => p.txBps),
                )}
              </section>
            </div>
            <section className="npanel">
              <LineChart
                title={t('net_latency_day')}
                t={t}
                lang={lang}
                times={latency.map((p) => p.t)}
                format={(v) => millis(v)}
                series={[
                  { label: t('net_t_gateway'), color: TEAL, values: latency.map((p) => p.gateway) },
                  { label: t('net_t_isp'), color: VIOLET, values: latency.map((p) => p.isp) },
                  {
                    label: t('net_t_cloudflare'),
                    color: CYAN,
                    values: latency.map((p) => p.cloudflare),
                  },
                  { label: t('net_t_google'), color: AMBER, values: latency.map((p) => p.google) },
                ]}
              />
            </section>
            <QualityPanel day={net.day} speed={net.speed} t={t} lang={lang} />
            <StabilityPanel day={net.day} week={net.week} t={t} lang={lang} />
            <DevicesTable devices={net.devices} onOpen={openDevice} t={t} lang={lang} />
            <EventsFeed
              events={net.events}
              devices={net.devices ?? NO_DEVICES}
              onClear={net.clearEvents}
              onRestore={net.restoreEvents}
              onOpen={openDevice}
              t={t}
              lang={lang}
            />
          </main>
        )}
      </div>
      <DeviceDrawer
        device={opened}
        onClose={closeDevice}
        onSave={net.saveDevice}
        t={t}
        lang={lang}
        dir={dir}
      />
    </Box>
  );
};

export default NetworkPage;
