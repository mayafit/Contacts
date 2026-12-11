/**
 * @fileoverview The controls of the device sheet, one component per capability. Each shows
 * a control only when the entity's `actions` list the action (AD-59 rule 6), so read-only
 * and unsupported controls never appear.
 * @module Contacts/home/controls
 */

import React, { useEffect, useRef, useState } from 'react';
import { backendApiClient } from '../../../services/api/BackendApiClient';
import {
  can,
  entityIsOn,
  listAttr,
  mmss,
  numAttr,
  sparkValues,
  strAttr,
  TIMER_PICKS,
} from './model';
import { Gauge, Icon, Ring, Sparkline } from './parts';
import { hvacLabel, type Translate } from './strings';
import type { HomeActionBody, HomeDevice, HomeEntity } from './types';

/** What every control receives */
export interface ControlProps {
  device: HomeDevice;
  entity: HomeEntity;
  t: Translate;
  /** An action on this entity is in flight */
  busy: boolean;
  /** Runs an action on this entity */
  run: (action: string, body?: HomeActionBody) => Promise<boolean> | void;
}

/**
 * Loads the last hours of an entity for a sparkline; nothing is requested for entities
 * that are not numeric.
 * @param entityId - Entity, or null to load nothing
 * @param hours - 1 to 48
 * @returns The numbers, or null while loading or when there is no history
 */
export const useHistoryValues = (entityId: string | null, hours = 24): number[] | null => {
  const [values, setValues] = useState<number[] | null>(null);
  useEffect(() => {
    if (!entityId) {
      return undefined;
    }
    let alive = true;
    backendApiClient
      .homeHistory(entityId, hours)
      .then((h) => {
        if (alive) {
          setValues(sparkValues(h.points));
        }
      })
      .catch(() => {
        if (alive) {
          setValues(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [entityId, hours]);
  return values;
};

/** Quiet time after the last key press before a slider sends its value */
export const KEY_COMMIT_MS = 600;
/** Quiet time after the last thermostat tap before the temperature is sent */
export const TEMP_COMMIT_MS = 800;

/**
 * A slider that sends its value once, when the Owner lets go (the server allows one action
 * per entity every 2 seconds, so dragging must not send a stream).
 * @param props.label - Accessible name
 * @param props.value - Current value
 * @param props.min - Lowest
 * @param props.max - Highest
 * @param props.step - Step
 * @param props.format - Text of the value beside the slider
 * @param props.disabled - Turns it off
 * @param props.onCommit - Called with the final value
 * @returns A range input with its value
 */
export const CommitRange: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  disabled?: boolean;
  /** Sends the value; resolving false means it failed, and the slider goes back */
  onCommit: (v: number) => Promise<boolean | void> | void;
}> = ({ label, value, min, max, step, format, disabled, onCommit }) => {
  const [local, setLocal] = useState(value);
  const dragging = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ local, value });
  latest.current = { local, value };
  useEffect(() => {
    if (!dragging.current) {
      setLocal(value);
    }
  }, [value]);
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
    },
    [],
  );
  const commit = (): void => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    dragging.current = false;
    const { local: next, value: now } = latest.current;
    if (disabled || next === now) {
      return;
    }
    void Promise.resolve(onCommit(next)).then((ok) => {
      if (ok === false) {
        setLocal(latest.current.value);
      }
    });
  };
  // Keys move the value one step at a time: wait until the Owner stops, then send once
  const commitSoon = (): void => {
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(commit, KEY_COMMIT_MS);
  };
  return (
    <div className="vol">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={local}
        aria-disabled={disabled || undefined}
        onChange={(e) => {
          if (disabled) {
            return;
          }
          dragging.current = true;
          setLocal(Number(e.target.value));
        }}
        onPointerUp={commit}
        onKeyUp={commitSoon}
        onBlur={commit}
      />
      <output>{format(local)}</output>
    </div>
  );
};

/**
 * On and off buttons.
 * @param props - Control props
 * @returns The buttons the entity's actions allow
 */
const PowerButtons: React.FC<ControlProps> = ({ entity, t, busy, run }) => {
  const on = entityIsOn(entity);
  return (
    <div className="fieldrow">
      {can(entity, 'turn_on') && !on && (
        <button type="button" className="btn pri grow" disabled={busy} onClick={() => run('turn_on')}>
          <Icon name="power" className="sm" />
          {t('t_on')}
        </button>
      )}
      {can(entity, 'turn_off') && on && (
        <button type="button" className="btn grow" disabled={busy} onClick={() => run('turn_off')}>
          <Icon name="power" className="sm" />
          {t('t_off')}
        </button>
      )}
    </div>
  );
};

/**
 * Switch, light and fan: on and off, the Switcher's timer picks with the countdown ring,
 * brightness, fan speed.
 * @param props - Control props plus the clock and the countdown's full length
 * @returns The controls
 */
export const SwitchControl: React.FC<
  ControlProps & { secondsLeft: number | null; ringTotal: number; power: number[] | null }
> = (props) => {
  const { device, entity, t, busy, run, secondsLeft, ringTotal, power } = props;
  const [pick, setPick] = useState<number>(30);
  const timer = can(entity, 'turn_on_with_timer');
  const on = entityIsOn(entity);
  const brightness = numAttr(entity, 'brightness');
  const percentage = numAttr(entity, 'percentage');
  return (
    <div className="blk">
      {timer && (
        <>
          {secondsLeft !== null && (
            <div className="bigring" role="timer" aria-label={t('off_at', mmss(secondsLeft))}>
              <Ring big fraction={ringTotal ? secondsLeft / ringTotal : 0} />
              <div>
                <b>{mmss(secondsLeft)}</b>
                <span>{device.autoOff ? t('off_at', new Date(device.autoOff.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : ''}</span>
              </div>
            </div>
          )}
          <h4>{t('quick')}</h4>
          <div className="picks" role="group" aria-label={t('quick')}>
            {TIMER_PICKS.map((m) => (
              <button
                type="button"
                key={m}
                className="pick"
                aria-pressed={pick === m}
                disabled={busy}
                onClick={() => setPick(m)}
              >
                {t('min', m)}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn pri wide"
            disabled={busy}
            onClick={() => run('turn_on_with_timer', { minutes: pick })}
          >
            <Icon name="power" className="sm" />
            {t('t_on')} · {t('min', pick)}
          </button>
          {on && (
            <button type="button" className="btn wide" disabled={busy} onClick={() => run('turn_off')}>
              {t('t_off')}
            </button>
          )}
        </>
      )}
      {!timer && <PowerButtons {...props} />}
      {power && power.length > 1 && (
        <>
          <h4 style={{ marginTop: 16 }}>{t('power')}</h4>
          <Sparkline values={power} label={t('last_hours', 24)} />
        </>
      )}
      {entity.domain === 'light' && brightness !== undefined && can(entity, 'turn_on') && (
        <div style={{ marginTop: 12 }}>
          <h4>{t('brightness')}</h4>
          <CommitRange
            label={t('brightness')}
            value={brightness}
            min={1}
            max={255}
            step={1}
            format={(v) => `${Math.round((v / 255) * 100)}%`}
            disabled={busy}
            onCommit={(v) => run('turn_on', { brightness: v })}
          />
        </div>
      )}
      {entity.domain === 'fan' && percentage !== undefined && can(entity, 'set_percentage') && (
        <div style={{ marginTop: 12 }}>
          <h4>{t('speed')}</h4>
          <CommitRange
            label={t('speed')}
            value={percentage}
            min={0}
            max={100}
            step={Math.max(1, numAttr(entity, 'percentage_step') ?? 1)}
            format={(v) => `${Math.round(v)}%`}
            disabled={busy}
            onCommit={(v) => run('set_percentage', { percentage: v })}
          />
        </div>
      )}
    </div>
  );
};

/**
 * A media player: now playing with artwork, play and pause, tracks, volume, mute, source.
 * @param props - Control props plus the artwork address
 * @returns The controls
 */
export const MediaControl: React.FC<ControlProps & { artwork: string | null }> = (props) => {
  const { entity, t, busy, run, artwork } = props;
  const volume = numAttr(entity, 'volume_level');
  const muted = entity.attributes.is_volume_muted === true;
  const sources = listAttr(entity, 'source_list');
  const source = strAttr(entity, 'source');
  const title = strAttr(entity, 'media_title');
  const artist = strAttr(entity, 'media_artist');
  const app = strAttr(entity, 'app_name');
  const playing = entity.state === 'playing';
  return (
    <div className="blk">
      <PowerButtons {...props} />
      <h4 style={{ marginTop: 16 }}>{t('np')}</h4>
      <div className="np">
        {artwork ? (
          <img className="art imgart" src={artwork} alt="" width={68} height={68} loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <div className="art" aria-hidden="true" />
        )}
        <div className="t">
          <b dir="auto">{title ?? t('nothing_playing')}</b>
          <small dir="auto">{[artist, app, source].filter(Boolean).join(' · ')}</small>
        </div>
        {can(entity, 'media_play_pause') && (
          <button
            type="button"
            className="round"
            aria-label={playing ? t('pause') : t('play')}
            disabled={busy}
            onClick={() => run('media_play_pause')}
          >
            <Icon name={playing ? 'pause' : 'play'} />
          </button>
        )}
      </div>
      {(can(entity, 'media_previous_track') || can(entity, 'media_next_track')) && (
        <div className="fieldrow" style={{ marginTop: 8 }}>
          {can(entity, 'media_previous_track') && (
            <button type="button" className="btn grow" disabled={busy} onClick={() => run('media_previous_track')}>
              {t('prev_track')}
            </button>
          )}
          {can(entity, 'media_next_track') && (
            <button type="button" className="btn grow" disabled={busy} onClick={() => run('media_next_track')}>
              {t('next_track')}
            </button>
          )}
        </div>
      )}
      {volume !== undefined && can(entity, 'volume_set') && (
        <div style={{ marginTop: 12 }}>
          <h4>{t('volume')}</h4>
          <CommitRange
            label={t('volume')}
            value={Math.round(volume * 100)}
            min={0}
            max={100}
            step={1}
            format={(v) => `${Math.round(v)}`}
            disabled={busy}
            onCommit={(v) => run('volume_set', { volume: v / 100 })}
          />
        </div>
      )}
      {can(entity, 'volume_mute') && (
        <button
          type="button"
          className="btn wide"
          aria-pressed={muted}
          disabled={busy}
          onClick={() => run('volume_mute', { muted: !muted })}
        >
          <Icon name="vol" className="sm" />
          {muted ? t('unmute') : t('mute')}
        </button>
      )}
      {sources.length > 0 && can(entity, 'select_source') && (
        <div style={{ marginTop: 12 }}>
          <h4>{t('source')}</h4>
          <div className="seg" role="group" aria-label={t('source')}>
            {sources.map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={s === source}
                disabled={busy}
                onClick={() => run('select_source', { source: s })}
              >
                <span dir="auto">{s}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

/** Commands of the remote and the texts that name them */
const REMOTE_KEYS = {
  up: 'c_up',
  down: 'c_down',
  left: 'c_left',
  right: 'c_right',
  select: 'c_select',
  back: 'c_back',
  home: 'c_home',
  menu: 'c_menu',
  volume_up: 'c_volume_up',
  volume_down: 'c_volume_down',
  mute: 'c_mute',
  channel_up: 'c_channel_up',
  channel_down: 'c_channel_down',
} as const;

/** The arrow glyphs of the d-pad; they flip with the page direction through the text itself */
const ARROWS: Record<string, string> = { up: '▲', down: '▼', left: '◀', right: '▶', select: 'OK' };

/**
 * A remote: the d-pad and the fixed buttons (navigation, back, home, menu, volume, channel).
 * @param props - Control props
 * @returns The buttons, or nothing when the entity cannot send commands
 */
export const RemoteControl: React.FC<ControlProps> = ({ entity, t, busy, run }) => {
  if (!can(entity, 'send_command')) {
    return null;
  }
  const key = (cmd: keyof typeof REMOTE_KEYS, content: React.ReactNode, className?: string) => (
    <button
      type="button"
      key={cmd}
      className={className}
      aria-label={t(REMOTE_KEYS[cmd])}
      disabled={busy}
      onClick={() => run('send_command', { command: cmd })}
    >
      {content}
    </button>
  );
  return (
    <div className="blk">
      <h4>{t('remote')}</h4>
      <div className="dpad" dir="ltr">
        <span />
        {key('up', ARROWS.up)}
        <span />
        {key('left', ARROWS.left)}
        {key('select', ARROWS.select, 'ok')}
        {key('right', ARROWS.right)}
        {key('back', <Icon name="back" />)}
        {key('down', ARROWS.down)}
        {key('home', <Icon name="home" />)}
      </div>
      <div className="fieldrow" style={{ marginTop: 8 }}>
        {(['menu', 'volume_down', 'volume_up', 'mute', 'channel_down', 'channel_up'] as const).map((c) =>
          key(c, t(REMOTE_KEYS[c]), 'btn grow'),
        )}
      </div>
    </div>
  );
};

/**
 * A climate entity: mode and a temperature within the entity's limits (and 16-30 degrees).
 * @param props - Control props
 * @returns The controls
 */
export const ClimateControl: React.FC<ControlProps> = ({ entity, t, busy, run }) => {
  const modes = listAttr(entity, 'hvac_modes');
  const mode = strAttr(entity, 'hvac_mode') ?? entity.state;
  const temp = numAttr(entity, 'temperature');
  const current = numAttr(entity, 'current_temperature');
  const step = numAttr(entity, 'target_temp_step') ?? 1;
  const min = Math.max(16, numAttr(entity, 'min_temp') ?? 16);
  const max = Math.min(30, numAttr(entity, 'max_temp') ?? 30);
  // Taps add up here; the temperature is sent once, after a short quiet time
  const [target, setTarget] = useState<number | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (tapTimer.current) {
        clearTimeout(tapTimer.current);
      }
    },
    [],
  );
  const shown = target ?? temp;
  const nudge = (delta: number): void => {
    if (shown === undefined) {
      return;
    }
    const next = Math.min(max, Math.max(min, shown + delta));
    setTarget(next);
    if (tapTimer.current) {
      clearTimeout(tapTimer.current);
    }
    tapTimer.current = setTimeout(() => {
      tapTimer.current = null;
      void Promise.resolve(run('set_temperature', { temperature: next })).then(() => setTarget(null));
    }, TEMP_COMMIT_MS);
  };
  return (
    <div className="blk">
      {modes.length > 0 && can(entity, 'set_hvac_mode') && (
        <>
          <h4>{t('mode')}</h4>
          <div className="seg" role="group" aria-label={t('mode')}>
            {modes.map((m) => (
              <button type="button" key={m} aria-pressed={m === mode} disabled={busy} onClick={() => run('set_hvac_mode', { mode: m })}>
                {hvacLabel(t, m)}
              </button>
            ))}
          </div>
        </>
      )}
      {temp !== undefined && can(entity, 'set_temperature') && (
        <>
          <h4 style={{ marginTop: 16 }}>{t('temperature')}</h4>
          <div className="fieldrow" style={{ alignItems: 'center' }}>
            <button type="button" className="round" aria-label={t('lower')} disabled={busy || (shown ?? temp) <= min} onClick={() => nudge(-step)}>
              −
            </button>
            <output style={{ fontSize: 28, fontWeight: 700, minWidth: 80, textAlign: 'center' }} aria-live="polite">
              {shown}°
            </output>
            <button type="button" className="round" aria-label={t('raise')} disabled={busy || (shown ?? temp) >= max} onClick={() => nudge(step)}>
              +
            </button>
            {current !== undefined && <span style={{ color: 'var(--muted)' }}>{current}°</span>}
          </div>
        </>
      )}
    </div>
  );
};

/**
 * A vacuum, the basic tile's controls: battery, status, start, pause and dock (the full
 * sheet with rooms is story 23.22).
 * @param props - Control props
 * @returns The controls
 */
export const VacuumControl: React.FC<ControlProps> = ({ entity, t, busy, run }) => {
  const battery = numAttr(entity, 'battery_level');
  const status = strAttr(entity, 'status') ?? entity.state;
  return (
    <div className="blk">
      {battery !== undefined && <Gauge label={t('battery')} percent={battery} low={battery < 15} color="var(--green)" />}
      <p style={{ margin: '8px 0' }}>
        <span style={{ color: 'var(--muted)' }}>{t('status')}: </span>
        <b dir="auto">{status}</b>
      </p>
      <div className="vac-row">
        {can(entity, 'start') && (
          <button type="button" className="btn pri" disabled={busy} onClick={() => run('start')}>
            <Icon name="play" className="sm" />
            {t('v_start')}
          </button>
        )}
        {can(entity, 'pause') && (
          <button type="button" className="btn" disabled={busy} onClick={() => run('pause')}>
            <Icon name="pause" className="sm" />
            {t('pause')}
          </button>
        )}
        {can(entity, 'return_to_base') && (
          <button type="button" className="btn" disabled={busy} onClick={() => run('return_to_base')}>
            <Icon name="home" className="sm" />
            {t('v_dock')}
          </button>
        )}
      </div>
    </div>
  );
};
