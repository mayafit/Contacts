/**
 * @fileoverview The live map: internet, the ISP gateway, the home mesh and the devices
 * @module Contacts/home/network/TopologyMap
 */

import React, { useMemo, useState } from 'react';
import type { Translate } from '../strings';
import { DASH, deviceName, kindLabel } from './format';
import { criticalTargets, GATEWAY, INTERNET, layout, MAP, type MapNode } from './topology';
import type { NetDevice, NetEvent } from './types';

interface Props {
  devices: NetDevice[];
  events: NetEvent[];
  /** Seconds one dash of the uplink takes */
  seconds: string;
  up: boolean;
  t: Translate;
}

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
 * The map and the details of the chosen node.
 * @returns Figure
 */
const TopologyMap: React.FC<Props> = ({ devices, events, seconds, up, t }) => {
  const [chosen, setChosen] = useState<string | null>(null);
  const { nodes, labels, more } = useMemo(
    () => layout(devices, criticalTargets(events, Date.now())),
    [devices, events],
  );
  const sel = nodes.find((n) => n.device.mac === chosen)?.device;
  const flow = { animationDuration: `${seconds}s` };

  return (
    <figure className="nmap">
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
            aria-pressed={chosen === n.device.mac}
            onClick={() => setChosen(n.device.mac)}
            onFocus={() => setChosen(n.device.mac)}
            onMouseEnter={() => setChosen(n.device.mac)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setChosen(n.device.mac);
              }
            }}
          >
            <circle className="hit" cx={n.x} cy={n.y} r={22} />
            <circle className="dot" cx={n.x} cy={n.y} r={n.mesh ? 14 : 10} />
          </g>
        ))}
      </svg>
      {more > 0 && <p className="nmuted">{t('net_more', more)}</p>}
      <figcaption aria-live="polite" className="ninfo">
        {sel ? (
          <>
            <b dir="auto">{deviceName(t, sel)}</b>
            <span className="num" dir="ltr">
              {sel.ip ?? DASH} · {sel.mac ?? DASH}
            </span>
            <span>
              <bdi>{sel.vendor ?? DASH}</bdi> · {kindLabel(t, sel.kind)}
            </span>
          </>
        ) : (
          <span>{t('net_node_hint')}</span>
        )}
      </figcaption>
    </figure>
  );
};

export default React.memo(TopologyMap);
