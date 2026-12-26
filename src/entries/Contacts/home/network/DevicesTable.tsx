/**
 * @fileoverview Every device, with search, filters and sorting by last seen
 * @module Contacts/home/network/DevicesTable
 */

import React, { useMemo, useState } from 'react';
import type { HomeLang, Translate } from '../strings';
import { DASH, deviceName, kindLabel, when } from './format';
import type { NetDevice } from './types';

/** Rows on one page */
export const PAGE_SIZE = 50;

export interface DeviceFilter {
  search: string;
  online: boolean;
  isNew: boolean;
  randomized: boolean;
}

/**
 * The devices that pass the filter, sorted by last seen.
 * @param devices - All devices
 * @param filter - Search text (names, tags, IP, MAC, vendor) and toggles
 * @param newestFirst - Sort direction
 */
export const filterDevices = (
  devices: NetDevice[],
  filter: DeviceFilter,
  newestFirst: boolean,
): NetDevice[] => {
  const q = filter.search.trim().toLowerCase();
  return devices
    .filter(
      (d) =>
        (!filter.online || d.online) &&
        (!filter.isNew || d.status === 'new') &&
        (!filter.randomized || d.randomizedMac) &&
        (!q ||
          [d.customName, d.name, d.ip, d.mac, d.vendor, ...(d.tags ?? [])].some((v) =>
            v?.toLowerCase().includes(q),
          )),
    )
    .sort((a, b) => {
      const diff = (Date.parse(b.lastSeen ?? '') || 0) - (Date.parse(a.lastSeen ?? '') || 0);
      return newestFirst ? diff : -diff;
    });
};

const TOGGLES = [
  ['online', 'net_f_online'],
  ['isNew', 'net_f_new'],
  ['randomized', 'net_f_random'],
] as const;

interface Props {
  devices: NetDevice[] | null;
  onOpen: (d: NetDevice) => void;
  t: Translate;
  lang: HomeLang;
}

/**
 * The table; a device's name is the button that opens it.
 * @returns Section
 */
const DevicesTable: React.FC<Props> = ({ devices, onOpen, t, lang }) => {
  const [filter, setFilter] = useState<DeviceFilter>({
    search: '',
    online: false,
    isNew: false,
    randomized: false,
  });
  const [newestFirst, setNewestFirst] = useState(true);
  const [page, setPage] = useState(0);
  const rows = useMemo(
    () => filterDevices(devices ?? [], filter, newestFirst),
    [devices, filter, newestFirst],
  );
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  // A list that shrank since the page was chosen shows its last page
  const current = Math.min(page, pages - 1);
  const change = (next: Partial<DeviceFilter>): void => {
    setPage(0);
    setFilter((f) => ({ ...f, ...next }));
  };

  return (
    <section className="npanel" aria-label={t('net_devices_h')}>
      <h2 className="net-h">{t('net_devices_h')}</h2>
      <div className="nfilters">
        <input
          type="search"
          dir="auto"
          aria-label={t('net_search')}
          placeholder={t('net_search')}
          value={filter.search}
          onChange={(e) => change({ search: e.target.value })}
        />
        {TOGGLES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className="nbtn"
            aria-pressed={filter[key]}
            onClick={() => change({ [key]: !filter[key] })}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {devices === null ? (
        <p role="status">{t('loading')}</p>
      ) : rows.length === 0 ? (
        <p className="nmuted">{t('net_no_match')}</p>
      ) : (
        <div className="nscroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{t('net_col_name')}</th>
                <th scope="col">{t('net_col_ip')}</th>
                <th scope="col">{t('net_col_kind')}</th>
                <th scope="col">{t('net_col_state')}</th>
                <th scope="col" aria-sort={newestFirst ? 'descending' : 'ascending'}>
                  <button type="button" className="nsort" onClick={() => setNewestFirst((v) => !v)}>
                    {t('net_col_seen')} <span aria-hidden="true">{newestFirst ? '▼' : '▲'}</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).map((d, i) => (
                <tr key={`${d.mac}-${i}`} onClick={() => onOpen(d)}>
                  <th scope="row">
                    <button
                      type="button"
                      className="nsort"
                      dir="auto"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(d);
                      }}
                    >
                      {deviceName(t, d)}
                    </button>
                    {d.status === 'new' && <span className="ntag amber">{t('net_new_badge')}</span>}
                    {(d.tags ?? []).map((tag) => (
                      <span key={tag} className="ntag" dir="auto">
                        {tag}
                      </span>
                    ))}
                  </th>
                  <td className="num" dir="ltr">
                    {d.ip ?? DASH}
                  </td>
                  <td>{kindLabel(t, d.kind)}</td>
                  <td>
                    <span className={`ntag${d.online ? ' ok' : ''}`}>
                      {d.online ? t('net_state_on') : t('net_state_off')}
                    </span>
                  </td>
                  <td className="num">{when(d.lastSeen, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="nrow">
          <button
            type="button"
            className="nbtn"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            {t('net_prev')}
          </button>
          <span className="nmuted">{t('net_page', current + 1, pages)}</span>
          <button
            type="button"
            className="nbtn"
            disabled={current >= pages - 1}
            onClick={() => setPage(current + 1)}
          >
            {t('net_next')}
          </button>
        </div>
      )}
    </section>
  );
};

export default React.memo(DevicesTable);
