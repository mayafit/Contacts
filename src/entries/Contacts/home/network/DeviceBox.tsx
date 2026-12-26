/**
 * @fileoverview The floating box beside a device on the map, with the way to its full details
 * @module Contacts/home/network/DeviceBox
 */

import React from 'react';
import type { HomeLang, Translate } from '../strings';
import { DASH, deviceName, kindLabel, when } from './format';
import type { NetDevice } from './types';

/** Where the device is inside the map, in pixels */
export interface Anchor {
  x: number;
  y: number;
  /** Size of the map */
  width: number;
  height: number;
}

const BOX_WIDTH = 270;

interface Props {
  device: NetDevice;
  anchor: Anchor;
  onOpen: (d: NetDevice) => void;
  t: Translate;
  lang: HomeLang;
}

/**
 * The box: above a device in the lower half of the map, below one in the upper half.
 * @returns Element
 */
const DeviceBox: React.FC<Props> = ({ device, anchor, onOpen, t, lang }) => {
  const half = BOX_WIDTH / 2;
  const left = Math.max(half, Math.min(anchor.width - half, anchor.x));
  const above = anchor.y > anchor.height / 2;
  return (
    <div
      className="nbox"
      role="group"
      aria-label={deviceName(t, device)}
      style={{
        width: BOX_WIDTH,
        left,
        top: anchor.y,
        transform: above ? 'translate(-50%, calc(-100% - 14px))' : 'translate(-50%, 14px)',
      }}
    >
      <b dir="auto">{deviceName(t, device)}</b>
      <dl className="nfacts">
        <dt>{t('net_col_state')}</dt>
        <dd className={device.online ? 'good' : ''}>
          {device.online ? t('net_state_on') : t('net_state_off')}
        </dd>
        <dt>{t('net_col_ip')}</dt>
        <dd className="num">
          <bdi>{device.ip ?? DASH}</bdi>
        </dd>
        <dt>{t('net_col_kind')}</dt>
        <dd>{kindLabel(t, device.kind)}</dd>
        <dt>{t('net_vendor')}</dt>
        <dd>
          <bdi>{device.vendor ?? DASH}</bdi>
        </dd>
        <dt>{t('net_ports')}</dt>
        <dd className="num">
          <bdi>{(device.openPorts ?? []).join(', ') || DASH}</bdi>
        </dd>
        <dt>{t('net_first_seen')}</dt>
        <dd>{when(device.firstSeen, lang)}</dd>
      </dl>
      {(device.tags ?? []).length > 0 && (
        <p>
          {(device.tags ?? []).map((tag) => (
            <span key={tag} className="ntag" dir="auto">
              {tag}
            </span>
          ))}
        </p>
      )}
      <button type="button" className="nbtn small" onClick={() => onOpen(device)}>
        {t('net_full')}
      </button>
    </div>
  );
};

export default DeviceBox;
