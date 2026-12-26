/**
 * @fileoverview The Owner's name, type and tags of a device. They are stored in Echo's
 * database by MAC address, so they outlast the monitor's own history.
 * @module Contacts/home/network/DeviceForm
 */

import React, { useId, useState } from 'react';
import type { Translate } from '../strings';
import { DEVICE_KINDS, kindLabel, parseTags } from './format';
import type { NetDevice, NetDeviceChoice } from './types';

interface Props {
  device: NetDevice;
  /** Rejects when it could not be saved */
  onSave: (mac: string, choice: NetDeviceChoice) => Promise<void>;
  t: Translate;
}

/**
 * The form; give it the MAC as its key, so another device starts with its own values.
 * @returns Form
 */
const DeviceForm: React.FC<Props> = ({ device, onSave, t }) => {
  const id = useId();
  const detected = device.detectedKind ?? null;
  const chosenKind =
    device.detectedKind !== undefined && device.kind !== detected ? device.kind : '';
  const [name, setName] = useState(device.customName ?? '');
  const [kind, setKind] = useState(chosenKind ?? '');
  const [tags, setTags] = useState((device.tags ?? []).join(', '));
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const edit =
    (set: (v: string) => void) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>): void => {
      setState('idle');
      set(e.target.value);
    };
  const submit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!device.mac) {
      return;
    }
    setState('saving');
    onSave(device.mac, {
      name: name.trim() || null,
      kind: kind || null,
      tags: parseTags(tags),
    }).then(
      () => setState('saved'),
      () => setState('failed'),
    );
  };

  return (
    <form className="nform" onSubmit={submit} aria-label={t('net_edit_h')}>
      <label htmlFor={`${id}n`}>{t('net_f_name')}</label>
      <input
        id={`${id}n`}
        dir="auto"
        maxLength={60}
        autoComplete="off"
        placeholder={device.name ?? device.vendor ?? ''}
        value={name}
        onChange={edit(setName)}
      />
      <label htmlFor={`${id}k`}>{t('net_f_kind')}</label>
      <select id={`${id}k`} value={kind} onChange={edit(setKind)}>
        <option value="">{t('net_kind_auto', kindLabel(t, detected ?? device.kind))}</option>
        {DEVICE_KINDS.map((k) => (
          <option key={k} value={k}>
            {kindLabel(t, k)}
          </option>
        ))}
      </select>
      <label htmlFor={`${id}t`}>{t('net_f_tags')}</label>
      <input
        id={`${id}t`}
        dir="auto"
        autoComplete="off"
        aria-describedby={`${id}h`}
        value={tags}
        onChange={edit(setTags)}
      />
      <span id={`${id}h`} className="nmuted">
        {t('net_f_tags_help')}
      </span>
      {device.randomizedMac && <p className="nmuted">{t('net_random_note')}</p>}
      <div className="nacts">
        <button type="submit" className="nbtn" disabled={state === 'saving'}>
          {t('net_save')}
        </button>
        {state === 'saved' && <span role="status">{t('net_saved')}</span>}
        {state === 'failed' && (
          <span role="alert" className="q-poor">
            {t('net_save_fail')}
          </span>
        )}
      </div>
    </form>
  );
};

export default DeviceForm;
