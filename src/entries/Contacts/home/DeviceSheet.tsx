/**
 * @fileoverview The device sheet (AD-59 rule 8): a bottom sheet on a phone and a side panel
 * on a desktop. It traps focus, closes on Esc and on the scrim, and gives focus back to the
 * tile that opened it. Controls come from the entities' actions; the Owner's choices
 * (rename, room, hide, merge, order, control) go through the prefs callback.
 * @module Contacts/home/DeviceSheet
 */

import React, { useEffect, useRef, useState } from 'react';
import { backendApiClient } from '../../../services/api/BackendApiClient';
import {
  ClimateControl,
  MediaControl,
  RemoteControl,
  SwitchControl,
  useHistoryValues,
} from './controls';
import {
  detailEntities,
  gaugeSensors,
  isTimerSwitch,
  mainEntities,
  numberSensors,
  secondsLeft,
} from './model';
import { Gauge, Icon, Sparkline, inkColor } from './parts';
import { readingText } from './Tile';
import { VacuumPanel } from './VacuumPanel';
import { isPanelEntity } from './vacuum';
import {
  hideDevice,
  mergeDevices,
  moveToRoom,
  renameDevice,
  reorderInRoom,
  setControl,
  unmergeDevice,
  MAX_NAME,
  MAX_ROOM,
} from './prefsOps';
import { roomLabel, type Translate } from './strings';
import type { HomeActionBody, HomeDevice, HomeEntity, HomePrefsDoc } from './types';

/** Elements a Tab can reach */
const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';

/** Props of the sheet */
export interface SheetProps {
  device: HomeDevice;
  /** Every shown device (for the merge picker) */
  devices: HomeDevice[];
  /** Room names in use */
  rooms: string[];
  /** The devices of this device's room, in the order shown */
  roomDevices: HomeDevice[];
  nowMs: number;
  t: Translate;
  pending: ReadonlySet<string>;
  /** Element that opened the sheet; it gets focus back on close */
  opener: HTMLElement | null;
  onAct: (device: HomeDevice, entity: HomeEntity, action: string, body?: HomeActionBody) => Promise<boolean> | void;
  onPrefs: (edit: (doc: HomePrefsDoc) => HomePrefsDoc | null) => Promise<boolean>;
  onClose: () => void;
}

/**
 * A history sparkline for one numeric entity.
 * @param props.entity - The sensor
 * @param props.t - Translate
 * @returns The reading, its sparkline and its name
 */
const SensorRow: React.FC<{ entity: HomeEntity; t: Translate }> = ({ entity, t }) => {
  const values = useHistoryValues(entity.entityId);
  return (
    <div className="stat" style={{ marginTop: 8 }}>
      <small dir="auto">{entity.name || entity.entityId}</small>
      <b>{readingText(entity)}</b>
      {values && <Sparkline values={values} label={`${entity.name}: ${t('last_hours', 24)}`} color="var(--blue)" />}
    </div>
  );
};

/**
 * The Owner's choices for the device: control, name, room, hide, merge, order.
 * @param props - Sheet props
 * @returns The block
 */
const OwnerChoices: React.FC<Pick<SheetProps, 'device' | 'devices' | 'rooms' | 'roomDevices' | 't' | 'onPrefs' | 'onClose'>> = ({
  device,
  devices,
  rooms,
  roomDevices,
  t,
  onPrefs,
  onClose,
}) => {
  const [name, setName] = useState(device.name);
  const [room, setRoom] = useState(device.room);
  const [newRoom, setNewRoom] = useState('');
  const [mergeId, setMergeId] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const others = devices.filter((d) => d.id !== device.id);
  const index = roomDevices.findIndex((d) => d.id === device.id);
  const merged = device.sourceDeviceIds.length > 1;
  const NEW = '__new__';

  const save = async (edit: (doc: HomePrefsDoc) => HomePrefsDoc | null): Promise<boolean> => {
    setSaving(true);
    const ok = await onPrefs(edit);
    setSaving(false);
    return ok;
  };

  return (
    <div className="blk">
      <h4>{t('mine_h')}</h4>

      <div className="switch">
        <div>
          <b>{t('control_h')}</b>
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>
            {device.controlEnabled ? t('control_on_note') : t('control_off_note')}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          className="toggle"
          aria-checked={device.controlEnabled}
          aria-label={t('control_switch')}
          disabled={saving}
          onClick={() => {
            if (device.controlEnabled) {
              void save((d) => setControl(d, device, false));
            } else {
              setConfirming(true);
            }
          }}
        />
      </div>
      {confirming && (
        <div className="confirmbox" role="alertdialog" aria-labelledby="ctl-t">
          <p>
            <b id="ctl-t">{t('control_confirm_t')}</b>
            <br />
            {t('control_confirm_b', device.name)}
          </p>
          <div className="fieldrow">
            <button
              type="button"
              className="btn ai grow"
              disabled={saving}
              onClick={() => void save((d) => setControl(d, device, true)).then(() => setConfirming(false))}
            >
              {t('confirm')}
            </button>
            <button type="button" className="btn grow" onClick={() => setConfirming(false)}>
              {t('cancel')}
            </button>
          </div>
        </div>
      )}

      <form
        className="fieldrow"
        style={{ marginTop: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          void save((d) => renameDevice(d, device, name));
        }}
      >
        <input aria-label={t('rename')} value={name} maxLength={MAX_NAME} dir="auto" onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn" disabled={saving}>
          {t('rename_save')}
        </button>
      </form>

      <form
        className="fieldrow"
        style={{ marginTop: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          const target = room === NEW ? newRoom : room;
          void save((d) => moveToRoom(d, device, target));
        }}
      >
        <select aria-label={t('room_label')} value={room} onChange={(e) => setRoom(e.target.value)}>
          {[...new Set([device.room, ...rooms])].map((r) => (
            <option key={r} value={r}>
              {roomLabel(t, r)}
            </option>
          ))}
          <option value={NEW}>{t('room_new')}</option>
        </select>
        {room === NEW && (
          <input aria-label={t('room_new_ph')} placeholder={t('room_new_ph')} value={newRoom} maxLength={MAX_ROOM} dir="auto" onChange={(e) => setNewRoom(e.target.value)} />
        )}
        <button type="submit" className="btn" disabled={saving || (room === NEW && newRoom.trim() === '')}>
          {t('move_save')}
        </button>
      </form>

      <div className="fieldrow" style={{ marginTop: 8 }} role="group" aria-label={t('order_h')}>
        <button
          type="button"
          className="btn grow"
          disabled={saving || index <= 0}
          onClick={() => void save((d) => reorderInRoom(d, roomDevices, device.id, index - 1))}
        >
          {t('move_up')}
        </button>
        <button
          type="button"
          className="btn grow"
          disabled={saving || index < 0 || index >= roomDevices.length - 1}
          onClick={() => void save((d) => reorderInRoom(d, roomDevices, device.id, index + 1))}
        >
          {t('move_down')}
        </button>
      </div>

      {others.length > 0 && (
        <form
          className="fieldrow"
          style={{ marginTop: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            const other = others.find((d) => d.id === mergeId);
            if (other) {
              void save((d) => mergeDevices(d, device, other)).then(onClose);
            }
          }}
        >
          <select aria-label={t('merge_pick')} value={mergeId} onChange={(e) => setMergeId(e.target.value)}>
            <option value="">{t('merge_h')}</option>
            {others.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <button type="submit" className="btn" disabled={saving || mergeId === ''}>
            {t('merge_do')}
          </button>
        </form>
      )}
      {merged && (
        <button type="button" className="btn wide" disabled={saving} onClick={() => void save((d) => unmergeDevice(d, device)).then(onClose)}>
          {t('unmerge')}
        </button>
      )}
      <button
        type="button"
        className="btn wide"
        disabled={saving}
        onClick={() => void save((d) => hideDevice(d, device)).then((ok) => ok && onClose())}
      >
        {t('hide')}
      </button>
    </div>
  );
};

/**
 * The sheet.
 * @param props - See SheetProps
 * @returns Scrim and dialog
 */
const DeviceSheet: React.FC<SheetProps> = (props) => {
  const { device, devices, rooms, roomDevices, nowMs, t, pending, opener, onAct, onPrefs, onClose } = props;
  const dialog = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const ringTotal = useRef(0);
  const left = secondsLeft(device, nowMs);
  if (left === null) {
    ringTotal.current = 0;
  } else if (left > ringTotal.current) {
    ringTotal.current = left;
  }

  // Esc closes the sheet wherever focus is (a re-rendered button can drop focus to the body)
  useEffect(() => {
    const onDocKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', onDocKey);
    return () => document.removeEventListener('keydown', onDocKey);
  }, [onClose]);

  // Focus goes into the sheet, stays in it, and returns to the opener on close
  useEffect(() => {
    closeBtn.current?.focus();
    return () => {
      if (opener && document.contains(opener)) {
        opener.focus();
      }
    };
  }, [opener]);

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key !== 'Tab' || !dialog.current) {
      return;
    }
    const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) {
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !dialog.current.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !dialog.current.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  const main = mainEntities(device);
  const details = detailEntities(device).filter((e) => !isPanelEntity(device, e));
  const power = main.find(
    (e) => e.domain === 'sensor' && (e.attributes.device_class === 'power' || e.attributes.unit_of_measurement === 'W'),
  );
  const powerValues = useHistoryValues(isTimerSwitch(device) && power ? power.entityId : null);
  // A vacuum's listed sensors belong to its panel, not to the generic readings
  const gauges = gaugeSensors(device).filter(({ entity }) => !isPanelEntity(device, entity));
  const numbers = numberSensors(device)
    .filter((e) => !isPanelEntity(device, e))
    .filter((e) => !(isTimerSwitch(device) && e.entityId === power?.entityId))
    .slice(0, 4);
  const busy = (e: HomeEntity): boolean => pending.has(e.entityId);
  const run = (e: HomeEntity) => (action: string, body?: HomeActionBody) => onAct(device, e, action, body);
  const sub = [roomLabel(t, device.room), [device.manufacturer, device.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        ref={dialog}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        data-testid="device-sheet"
      >
        <div className="grab" />
        <div className="sh-h">
          <div>
            <h3 id="sheet-title" dir="auto">{device.name}</h3>
            <p dir="auto">{sub}</p>
            {device.sourceDeviceIds.length > 1 && <span className="merge">{t('merged_n', device.sourceDeviceIds.length)}</span>}
          </div>
          <button type="button" className="ibtn" ref={closeBtn} aria-label={t('close')} onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>

        {!device.controlEnabled && <div className="flag">{t('control_off_note')}</div>}

        {main.map((e) => {
          const common = { device, entity: e, t, busy: busy(e), run: run(e) };
          switch (e.domain) {
            case 'switch':
            case 'light':
            case 'fan':
              return <SwitchControl key={e.entityId} {...common} secondsLeft={left} ringTotal={ringTotal.current} power={powerValues} />;
            case 'media_player':
              return <MediaControl key={e.entityId} {...common} artwork={backendApiClient.homeImageUrl(e.picture, e.lastChanged)} />;
            case 'remote':
              return <RemoteControl key={e.entityId} {...common} />;
            case 'climate':
              return <ClimateControl key={e.entityId} {...common} />;
            case 'vacuum':
              return <VacuumPanel key={e.entityId} {...common} />;
            default:
              return null;
          }
        })}

        {(gauges.length > 0 || numbers.length > 0) && (
          <div className="blk">
            <h4>{t('sensors')}</h4>
            <div className="gauges">
              {gauges.map(({ entity, percent }) => (
                <Gauge key={entity.entityId} label={entity.name || entity.entityId} percent={percent} low={percent < 15} color={inkColor(entity.name)} />
              ))}
            </div>
            {gauges.some((g) => g.percent < 15) && <div className="flag">{t('tone_low')}</div>}
            {numbers.map((e) => (
              <SensorRow key={e.entityId} entity={e} t={t} />
            ))}
          </div>
        )}

        <OwnerChoices device={device} devices={devices} rooms={rooms} roomDevices={roomDevices} t={t} onPrefs={onPrefs} onClose={onClose} />

        {details.length > 0 && (
          <div className="blk">
            <details>
              <summary>
                {t('details_n', details.length)}
                <Icon name="chev" className="sm flip" />
              </summary>
              <dl>
                {details.map((e) => (
                  <React.Fragment key={e.entityId}>
                    <dt dir="auto">{e.name || e.entityId}</dt>
                    <dd dir="auto">{readingText(e)}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </details>
          </div>
        )}
      </div>
    </>
  );
};

export default DeviceSheet;

