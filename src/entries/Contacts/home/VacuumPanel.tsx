/**
 * @fileoverview The robot vacuum panel of the device sheet (Epic 23, story 23.22): status, error
 * and battery, progress while it cleans, the base station, the rooms of the selected map to clean
 * in the order picked, the controls and the live map. Every action goes through the entity's own
 * `actions` list, so a read-only vacuum shows readings and no buttons.
 * @module Contacts/home/VacuumPanel
 */

import React, { useEffect, useState } from 'react';
import { backendApiClient } from '../../../services/api/BackendApiClient';
import { can, strAttr } from './model';
import { Gauge, Icon } from './parts';
import { vacuumValueLabel, type HomeKey, type Translate } from './strings';
import type { ControlProps } from './controls';
import {
  baseChips,
  batteryOf,
  cleanBody,
  currentRoom,
  errorText,
  mapIsLive,
  mapRefreshMs,
  progressOf,
  pruneSelection,
  roomsOf,
  sensorText,
  toggleRoom,
  vacuumView,
  type VacuumView,
} from './vacuum';

/** A value of Home Assistant in the Owner's language, or as it is (in its own direction) when unknown */
const Value: React.FC<{ t: Translate; value: string }> = ({ t, value }) => (
  <span dir="auto">{vacuumValueLabel(t, value)}</span>
);

/**
 * The live map. It loads once; while `live` it loads again every 15 seconds (the server keeps one
 * render for that long). It exists only while the sheet is open, so nothing refreshes when it is closed.
 * @param props.entity - The map camera
 * @param props.live - Whether the vacuum is cleaning or returning
 * @param props.t - Translate
 * @returns The picture, or a note when it cannot be loaded
 */
const MapImage: React.FC<{ entity: ControlProps['entity']; live: boolean; t: Translate }> = ({
  entity,
  live,
  t,
}) => {
  const [tick, setTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const every = mapRefreshMs(live);
  useEffect(() => {
    if (every === null) {
      return undefined;
    }
    const id = window.setInterval(() => setTick((n) => n + 1), every);
    return () => window.clearInterval(id);
  }, [every]);
  const src = backendApiClient.homeImageUrl(entity.picture, `${entity.lastChanged ?? ''}-${tick}`);
  // A new address (the next refresh) deserves a new try after a failed load
  useEffect(() => {
    setFailed(false);
  }, [src]);
  if (!src) {
    return null;
  }
  return (
    <div className="blk">
      <h4>{t('v_map_h')}</h4>
      {failed ? (
        <p style={{ color: 'var(--muted)' }}>{t('v_map_fail')}</p>
      ) : (
        <img
          className="vac-map"
          src={src}
          alt={t('v_map_alt')}
          data-testid="vacuum-map"
          onLoad={() => setFailed(false)}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
};

/**
 * The header: status, error, battery, charging and the room it is in.
 * @param props.v - The vacuum view
 * @param props.t - Translate
 * @returns The block
 */
const Header: React.FC<{ v: VacuumView; t: Translate }> = ({ v, t }) => {
  const battery = batteryOf(v);
  const status = sensorText(v, 'status') ?? strAttr(v.vacuum, 'status') ?? v.vacuum.state;
  const task = sensorText(v, 'task_status');
  const charging = sensorText(v, 'charging_status');
  const room = currentRoom(v);
  const error = errorText(v);
  const mode = [strAttr(v.vacuum, 'cleaning_mode'), strAttr(v.vacuum, 'suction_level')].filter(
    (x): x is string => !!x,
  );
  return (
    <div className="blk" data-testid="vacuum-header">
      {error !== null && (
        <div className="flag vac-err" role="alert">
          <Icon name="alert" className="sm" />
          <span>
            {t('v_error')}
            {error !== '' && (
              <>
                : <span dir="auto">{vacuumValueLabel(t, error)}</span>
              </>
            )}
          </span>
        </div>
      )}
      {battery !== undefined && (
        <Gauge label={t('battery')} percent={battery} low={battery < 15} color="var(--green)" />
      )}
      <dl className="vac-facts">
        <dt>{t('status')}</dt>
        <dd>
          <Value t={t} value={status} />
          {task !== undefined && task !== status && (
            <>
              {' '}
              · <Value t={t} value={task} />
            </>
          )}
        </dd>
        {charging !== undefined && (
          <>
            <dt>{t('v_charging')}</dt>
            <dd>
              <Value t={t} value={charging} />
            </dd>
          </>
        )}
        {room !== undefined && (
          <>
            <dt>{t('room_label')}</dt>
            <dd dir="auto">{room}</dd>
          </>
        )}
        {mode.length > 0 && (
          <>
            <dt>{t('v_mode')}</dt>
            <dd>
              {mode.map((m, i) => (
                <React.Fragment key={`${i}-${m}`}>
                  {i > 0 && ' · '}
                  <Value t={t} value={m} />
                </React.Fragment>
              ))}
            </dd>
          </>
        )}
      </dl>
    </div>
  );
};

/**
 * Progress while it cleans, and washing or drying.
 * @param props.v - The vacuum view
 * @param props.t - Translate
 * @returns The block, or nothing when the vacuum is idle
 */
const ProgressBlock: React.FC<{ v: VacuumView; t: Translate }> = ({ v, t }) => {
  const p = progressOf(v);
  const running = p.cleaning || p.returning;
  if (!running && !p.washing && !p.drying) {
    return null;
  }
  return (
    <div className="blk" data-testid="vacuum-progress">
      {running && (
        <>
          {p.percent !== undefined && (
            <Gauge label={t('v_progress')} percent={p.percent} color="var(--blue)" />
          )}
          <div className="vac-stats">
            {p.areaM2 !== undefined && (
              <div className="stat">
                <small>{t('v_area')}</small>
                <b>{p.areaM2} m²</b>
              </div>
            )}
            {p.minutes !== undefined && (
              <div className="stat">
                <small>{t('v_time')}</small>
                <b>{t('v_min', p.minutes)}</b>
              </div>
            )}
          </div>
          {p.returning && (
            <p className="vac-note">
              {v.vacuum.attributes.returning_to_wash === true ? t('v_ret_wash') : t('v_ret_dock')}
            </p>
          )}
        </>
      )}
      {(p.washing || p.drying) && (
        <>
          <p className="vac-note">{p.washing ? t('v_washing') : t('v_drying')}</p>
          {p.dryingPercent !== undefined && (
            <Gauge label={t('v_drying')} percent={p.dryingPercent} color="var(--heat)" />
          )}
          {p.dryingMinutesLeft !== undefined && (
            <p className="vac-note">{t('v_dry_left', p.dryingMinutesLeft)}</p>
          )}
        </>
      )}
    </div>
  );
};

/**
 * The base station chips: ok or warn, with the state in words. There is no water level to show.
 * @param props.v - The vacuum view
 * @param props.t - Translate
 * @returns The block, or nothing when the base reports nothing
 */
const BaseBlock: React.FC<{ v: VacuumView; t: Translate }> = ({ v, t }) => {
  const chips = baseChips(v);
  if (chips.length === 0) {
    return null;
  }
  return (
    <div className="blk" data-testid="vacuum-base">
      <h4>{t('v_base_h')}</h4>
      <ul className="vac-chips">
        {chips.map((c) => (
          <li key={c.label} className={`vchip ${c.tone}`} data-tone={c.tone}>
            <span className="vchip-l">{t(c.label as HomeKey)}</span>
            <b>
              <Value t={t} value={c.value} />
              {c.extra !== undefined && (
                <>
                  {' '}
                  · <Value t={t} value={c.extra} />
                </>
              )}
            </b>
            <span className="sr-only">{c.tone === 'warn' ? t('v_tone_warn') : t('v_tone_ok')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/**
 * The rooms of the selected map as toggle chips, and the button that cleans the chosen ones.
 * @param props - Control props of the vacuum
 * @returns The block, or nothing when the vacuum cannot clean rooms
 */
const RoomsBlock: React.FC<ControlProps> = ({ entity, t, busy, run }) => {
  const rooms = roomsOf(entity);
  const [selected, setSelected] = useState<number[]>([]);
  useEffect(() => {
    // Another map was selected: the old choice no longer means anything
    setSelected((s) => {
      const kept = pruneSelection(s, rooms);
      return kept.length === s.length ? s : kept;
    });
  }, [entity.attributes.rooms]);
  if (!can(entity, 'clean_segment')) {
    return null;
  }
  const map = strAttr(entity, 'selected_map');
  const body = cleanBody(selected);
  return (
    <div className="blk" data-testid="vacuum-rooms">
      <h4>{t('v_rooms_h')}</h4>
      {map !== undefined && <p className="vac-note">{t('v_map_name', map)}</p>}
      {rooms.length === 0 ? (
        <p className="vac-note">{t('v_no_rooms')}</p>
      ) : (
        <>
          <div className="vac-rooms" role="group" aria-label={t('v_rooms_h')}>
            {rooms.map((r) => {
              const index = selected.indexOf(r.id);
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`vroom${index >= 0 ? ' on' : ''}`}
                  aria-pressed={index >= 0}
                  disabled={busy}
                  onClick={() => setSelected((s) => toggleRoom(s, r.id))}
                >
                  {index >= 0 && (
                    <i className="vorder" aria-hidden="true">
                      {index + 1}
                    </i>
                  )}
                  <span dir="auto">{r.name}</span>
                  {index >= 0 && <span className="sr-only">{t('v_picked', index + 1)}</span>}
                </button>
              );
            })}
          </div>
          <p className="vac-note">{t('v_order_hint')}</p>
          <button
            type="button"
            className="btn pri"
            disabled={busy || body === null}
            onClick={() => {
              if (body) {
                void Promise.resolve(run('clean_segment', body)).then((ok) => {
                  if (ok !== false) {
                    setSelected([]);
                  }
                });
              }
            }}
          >
            <Icon name="play" className="sm" />
            {selected.length === 1 ? t('v_clean_one') : t('v_clean_n', selected.length)}
          </button>
        </>
      )}
    </div>
  );
};

/**
 * The full vacuum panel.
 * @param props - Control props of the vacuum entity (the device carries its sensors and map)
 * @returns The panel
 */
export const VacuumPanel: React.FC<ControlProps> = (props) => {
  const { device, entity, t, busy, run } = props;
  const v = vacuumView(device) ?? { vacuum: entity, sensors: {}, map: undefined };
  const live = mapIsLive(v);
  return (
    <div data-testid="vacuum-panel">
      <Header v={v} t={t} />
      <ProgressBlock v={v} t={t} />
      <div className="vac-row">
        {can(entity, 'start') && (
          <button type="button" className="btn pri" disabled={busy} onClick={() => run('start')}>
            <Icon name="play" className="sm" />
            {t('v_start_all')}
          </button>
        )}
        {can(entity, 'pause') && (
          <button type="button" className="btn" disabled={busy} onClick={() => run('pause')}>
            <Icon name="pause" className="sm" />
            {t('pause')}
          </button>
        )}
        {can(entity, 'return_to_base') && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => run('return_to_base')}
          >
            <Icon name="home" className="sm" />
            {t('v_dock')}
          </button>
        )}
        {can(entity, 'locate') && (
          <button type="button" className="btn" disabled={busy} onClick={() => run('locate')}>
            <Icon name="speaker" className="sm" />
            {t('v_locate')}
          </button>
        )}
      </div>
      <RoomsBlock {...props} />
      <BaseBlock v={v} t={t} />
      {v.map && <MapImage entity={v.map} live={live} t={t} />}
    </div>
  );
};
