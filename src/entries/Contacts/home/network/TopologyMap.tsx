/**
 * @fileoverview The live map: internet, the ISP gateway, the home mesh and the devices
 * @module Contacts/home/network/TopologyMap
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { HomeLang, Translate } from '../strings';
import DeviceBox, { type Anchor } from './DeviceBox';
import { DASH, deviceName, kindLabel } from './format';
import { criticalTargets, GATEWAY, INTERNET, layout, MAP, type MapNode } from './topology';
import type { NetDevice, NetEvent } from './types';

interface Props {
  devices: NetDevice[];
  events: NetEvent[];
  /** Seconds one dash of the uplink takes */
  seconds: string;
  up: boolean;
  /** Opens the full details of a device */
  onOpen: (d: NetDevice) => void;
  t: Translate;
  lang: HomeLang;
}

/** Time to move the pointer from a device into its box */
const CLOSE_MS = 250;

const stateClass = (n: MapNode): string =>
  [
    'nnode',
    n.device.online ? 'on' : 'off',
    n.device.status === 'new' ? 'new' : '',
    n.critical ? 'crit' : '',
    n.mesh ? 'mesh' : '',
  ]
    .filter(Boolean)
    .join(' ');

/**
 * The map. Pointing at a device, tapping it or moving the focus to it shows its box; Enter
 * opens the full details.
 * @returns Figure
 */
const TopologyMap: React.FC<Props> = ({ devices, events, seconds, up, onOpen, t, lang }) => {
  const [chosen, setChosen] = useState<{ mac: string | null; anchor: Anchor } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const keep = (): void => clearTimeout(timer.current);
  const closeSoon = (): void => {
    keep();
    timer.current = setTimeout(() => setChosen(null), CLOSE_MS);
  };
  const show = (device: NetDevice, target: Element): void => {
    keep();
    const dot = target.getBoundingClientRect();
    const box = root.current?.getBoundingClientRect();
    if (box) {
      setChosen({
        mac: device.mac,
        anchor: {
          x: dot.left + dot.width / 2 - box.left,
          y: dot.top + dot.height / 2 - box.top,
          width: box.width,
          height: box.height,
        },
      });
    }
  };
  const { nodes, labels, more } = useMemo(
    () => layout(devices, criticalTargets(events, Date.now())),
    [devices, events],
  );
  const sel = chosen && nodes.find((n) => n.device.mac === chosen.mac)?.device;
  const flow = { animationDuration: `${seconds}s` };

  return (
    <figure className="nmap">
      <div ref={root} className="nmapbox" onKeyDown={(e) => e.key === 'Escape' && setChosen(null)}>
        <svg viewBox={`0 0 ${MAP.width} ${MAP.height}`} role="group" aria-label={t('net_topology')}>
          {nodes.map((n, i) => (
            <line
              key={`l${n.device.mac}-${i}`}
              className={`nlink${n.device.online ? ' on' : ''}`}
              x1={MAP.cx}
              y1={MAP.cy}
              x2={n.x}
              y2={n.y}
            />
          ))}
          <line
            className={`nflow${up ? '' : ' down'}`}
            style={flow}
            x1={INTERNET.x}
            y1={INTERNET.y}
            x2={GATEWAY.x}
            y2={GATEWAY.y}
          />
          <line
            className={`nflow${up ? '' : ' down'}`}
            style={flow}
            x1={GATEWAY.x}
            y1={GATEWAY.y}
            x2={MAP.cx}
            y2={MAP.cy}
          />
          <g className="nfixed">
            <circle cx={INTERNET.x} cy={INTERNET.y} r={28} />
            <text x={INTERNET.x + 40} y={INTERNET.y + 5}>
              {t('net_internet')}
            </text>
            <circle cx={GATEWAY.x} cy={GATEWAY.y} r={20} />
            <text x={GATEWAY.x + 32} y={GATEWAY.y + 5}>
              {t('net_isp')}
            </text>
            <circle className="hub" cx={MAP.cx} cy={MAP.cy} r={34} />
            <text textAnchor="middle" x={MAP.cx} y={MAP.cy + 55}>
              {t('net_hub')}
            </text>
          </g>
          {labels.map((l, i) => (
            <text key={`${l.kind}-${i}`} className="nkind" textAnchor="middle" x={l.x} y={l.y}>
              {kindLabel(t, l.kind)}
            </text>
          ))}
          {nodes.map((n, i) => (
            <g
              key={`${n.device.mac}-${i}`}
              className={stateClass(n)}
              role="button"
              tabIndex={0}
              aria-label={`${deviceName(t, n.device)}, ${n.device.ip ?? DASH}, ${kindLabel(t, n.device.kind)}, ${n.device.online ? t('net_state_on') : t('net_state_off')}`}
              onClick={(e) => show(n.device, e.currentTarget)}
              onFocus={(e) => show(n.device, e.currentTarget)}
              onBlur={closeSoon}
              onMouseEnter={(e) => show(n.device, e.currentTarget)}
              onMouseLeave={closeSoon}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpen(n.device);
                }
              }}
            >
              <circle className="hit" cx={n.x} cy={n.y} r={22} />
              <circle className="dot" cx={n.x} cy={n.y} r={n.mesh ? 14 : 10} />
            </g>
          ))}
        </svg>
        {sel && chosen && (
          <div onMouseEnter={keep} onMouseLeave={closeSoon} onFocus={keep} onBlur={closeSoon}>
            <DeviceBox device={sel} anchor={chosen.anchor} onOpen={onOpen} t={t} lang={lang} />
          </div>
        )}
      </div>
      {more > 0 && <p className="nmuted">{t('net_more', more)}</p>}
      <figcaption className="nmuted">{t('net_map_hint')}</figcaption>
    </figure>
  );
};

export default React.memo(TopologyMap);
