/**
 * @fileoverview One device tile (AD-59 rule 8): the tile body opens the sheet, the round
 * button does the primary action in one tap. What the tile shows and offers comes from the
 * device's entities and their actions, not from the device's kind alone.
 * @module Contacts/home/Tile
 */

import React, { useRef } from 'react';
import {
  can,
  consumables,
  deviceIsOn,
  deviceUnavailable,
  isTimerSwitch,
  mainEntities,
  numAttr,
  primaryEntity,
  quickAction,
  secondsLeft,
  sensorValue,
  strAttr,
} from './model';
import { Icon, inkColor, Ring } from './parts';
import { hvacLabel, type Translate } from './strings';
import { tileFacts } from './vacuum';
import type { HomeDevice, HomeEntity } from './types';

/**
 * The icon of a device.
 * @param d - The device
 * @returns Icon name
 */
export const deviceIcon = (d: HomeDevice): string => {
  if (isTimerSwitch(d)) {
    return 'drop';
  }
  if (consumables(d).length > 0) {
    return 'printer';
  }
  switch (primaryEntity(d)?.domain) {
    case 'media_player':
    case 'remote':
      return 'tv';
    case 'vacuum':
      return 'vac';
    case 'light':
    case 'switch':
      return 'bolt';
    case 'climate':
    case 'fan':
      return 'sun';
    case 'sensor':
    case 'binary_sensor':
      return mainEntities(d).some((e) => /speed|wan|ping|router/i.test(e.entityId)) ? 'wifi' : 'chip';
    default:
      return 'chip';
  }
};

/**
 * A sensor's reading with its unit.
 * @param e - The entity
 * @returns Text such as "5.2 MB/s"
 */
export const readingText = (e: HomeEntity): string => {
  const unit = typeof e.attributes.unit_of_measurement === 'string' ? e.attributes.unit_of_measurement : '';
  return unit ? `${e.state} ${unit}` : e.state;
};

/**
 * The line under a tile's name.
 * @param t - Translate
 * @param d - The device
 * @param nowMs - Client clock now (ms)
 * @returns Text
 */
export const tileStatus = (t: Translate, d: HomeDevice, nowMs: number): string => {
  const e = primaryEntity(d);
  if (!e || deviceUnavailable(d)) {
    return t('s_unavail');
  }
  const on = deviceIsOn(d);
  switch (e.domain) {
    case 'switch':
    case 'light':
    case 'fan': {
      const left = secondsLeft(d, nowMs);
      return on ? (left !== null ? t('s_left', Math.max(1, Math.ceil(left / 60))) : t('s_on')) : t('s_off');
    }
    case 'media_player': {
      const title = strAttr(e, 'media_title');
      if (e.state === 'playing') {
        return title ? t('s_playing', title) : t('s_playing_plain');
      }
      if (e.state === 'paused') {
        return t('s_paused');
      }
      if (e.state === 'idle') {
        return t('s_idle');
      }
      return on ? t('s_on') : t('s_off');
    }
    case 'climate': {
      const temp = numAttr(e, 'temperature');
      return temp !== undefined ? t('s_hvac', hvacLabel(t, e.state), temp) : hvacLabel(t, e.state);
    }
    case 'vacuum': {
      const facts = tileFacts(d);
      if (facts.kind === 'error') {
        return facts.error ? t('v_t_error', facts.error) : t('v_error');
      }
      if (facts.kind === 'cleaning') {
        if (facts.percent !== undefined) {
          return facts.room ? t('v_t_clean_pr', facts.percent, facts.room) : t('v_t_clean_p', facts.percent);
        }
        if (facts.room) {
          return t('v_t_clean_r', facts.room);
        }
      }
      const battery = Math.round(facts.kind === 'plain' ? (facts.battery ?? numAttr(e, 'battery_level') ?? 0) : (numAttr(e, 'battery_level') ?? 0));
      const key = (
        { docked: 'v_docked', cleaning: 'v_cleaning', returning: 'v_returning', paused: 'v_paused', idle: 'v_idle' } as const
      )[e.state as 'docked'];
      return e.state === 'error' ? t('v_error') : key ? t(key, battery) : e.state;
    }
    case 'remote':
      return on ? t('s_on') : t('s_off');
    default: {
      const first = mainEntities(d).find((x) => sensorValue(x) !== undefined && x.attributes.unit_of_measurement !== '%');
      return first ? readingText(first) : e.state;
    }
  }
};

/** Props of a tile */
export interface TileProps {
  device: HomeDevice;
  nowMs: number;
  t: Translate;
  /** An action of this device is in flight */
  busy: boolean;
  onOpen: (device: HomeDevice, opener: HTMLElement) => void;
  onQuick: (device: HomeDevice, entity: HomeEntity, action: string) => void;
  /** Reordering by drag (desktop) */
  drag?: {
    onDragStart: () => void;
    onDragEnd: () => void;
    onDrop: () => void;
    over: boolean;
    dragging: boolean;
  };
}

/**
 * A device tile.
 * @param props - See TileProps
 * @returns The tile
 */
const Tile: React.FC<TileProps> = ({ device, nowMs, t, busy, onOpen, onQuick, drag }) => {
  const e = primaryEntity(device);
  const unavailable = deviceUnavailable(device);
  const on = !unavailable && deviceIsOn(device);
  const quick = quickAction(device);
  const timer = isTimerSwitch(device);
  const left = secondsLeft(device, nowMs);
  const total = useRef(0);
  if (left === null) {
    total.current = 0;
  } else if (left > total.current) {
    total.current = left;
  }
  const readOnly = !device.controlEnabled || (!!e && e.readOnly);
  const low = consumables(device);
  const warn = unavailable || low.some((c) => c.percent < 15);
  const tone = timer ? 't-heat' : e?.domain === 'media_player' ? 't-media' : 't-green';
  const quickLabel =
    !quick
      ? ''
      : quick.action === 'media_play_pause'
        ? t('a_playpause', device.name)
        : quick.action === 'start'
          ? t('a_start', device.name)
          : quick.action === 'pause'
            ? t('a_pause', device.name)
            : t('a_toggle', device.name);
  const opener = useRef<HTMLButtonElement>(null);
  const showDock = e?.domain === 'vacuum' && can(e, 'return_to_base') && e.state !== 'docked';

  return (
    <div
      className={`tile ${tone}${on ? ' on' : ''}${warn ? ' warn' : ''}${busy ? ' pending' : ''}${drag?.over ? ' dragover' : ''}${drag?.dragging ? ' dragging' : ''}`}
      data-tile={device.id}
      draggable={!!drag}
      onDragStart={drag ? (ev) => { ev.dataTransfer?.setData('text/plain', device.id); drag.onDragStart(); } : undefined}
      onDragEnd={drag?.onDragEnd}
      onDragOver={drag ? (ev) => ev.preventDefault() : undefined}
      onDrop={drag ? (ev) => { ev.preventDefault(); drag.onDrop(); } : undefined}
    >
      <button
        type="button"
        className="tile-main"
        ref={opener}
        aria-label={t('a_open', device.name)}
        onClick={() => opener.current && onOpen(device, opener.current)}
      >
        <span className="ico">
          <Icon name={deviceIcon(device)} />
          {timer && left !== null && <Ring fraction={total.current ? left / total.current : 0} />}
        </span>
        <span className="tname" dir="auto">{device.name}</span>
        <span className="tstat" aria-live="polite">{busy ? t('s_pending') : tileStatus(t, device, nowMs)}</span>
        {readOnly && !unavailable && <span className="badge">{t('s_readonly')}</span>}
        {low.length > 0 && (
          <span className="mini" aria-hidden="true">
            {low.map(({ entity, percent }) => (
              <i key={entity.entityId}>
                <b style={{ width: `${percent}%`, background: inkColor(entity.name || entity.entityId) }} />
              </i>
            ))}
          </span>
        )}
      </button>
      {quick && (
        <button
          type="button"
          className={`tile-act${on ? ' on' : ''}`}
          aria-label={quickLabel}
          aria-pressed={quick.action === 'turn_on' || quick.action === 'turn_off' ? on : undefined}
          disabled={busy}
          onClick={() => onQuick(device, quick.entity, quick.action)}
        >
          <Icon name={quick.action === 'media_play_pause' ? (e?.state === 'playing' ? 'pause' : 'play') : quick.action === 'start' ? 'play' : quick.action === 'pause' ? 'pause' : 'power'} />
        </button>
      )}
      {showDock && (
        <button
          type="button"
          className="tile-act"
          style={{ top: 64 }}
          aria-label={t('a_dock', device.name)}
          disabled={busy}
          onClick={() => e && onQuick(device, e, 'return_to_base')}
        >
          <Icon name="home" />
        </button>
      )}
    </div>
  );
};

export default React.memo(Tile);

