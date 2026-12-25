/**
 * @fileoverview The Home tab (route /home, story 23.18): whole-home strip, Home brief,
 * Needs attention, rooms as tile grids, the device sheet, Activity, AI access and Health.
 * The Ask Home bar (23.19) and the shortcuts and suggestions (23.21) have their places but
 * stay hidden. Admin only: the rail shows the tab only when /api/auth/status says so.
 * @module Contacts/home/HomePage
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Box, GlobalStyles } from '@mui/material';
import {
  RUNBOOK_AI_URL,
  RUNBOOK_SETUP_URL,
  attentionText,
  briefText,
  conditionLabel,
  roomLabel,
  type HomeLang,
  type Translate,
} from './strings';
import DeviceSheet from './DeviceSheet';
import { homeAttention, homeBrief } from './brief';
import { HOME_CSS } from './homeStyles';
import { Icon } from './parts';
import NetworkCard from './network/NetworkCard';
import { reorderInRoom, restoreDevice } from './prefsOps';
import Tile from './Tile';
import type {
  HomeActionBody,
  HomeActivityEntry,
  HomeDevice,
  HomeEntity,
  HomeStateV2,
} from './types';
import { useHomeData, type FailureKind } from './useHomeData';
import { useFinePointer, useHomeUi, useNow } from './useHomeUi';

/** How long a toast stays */
const TOAST_MS = 3500;

/**
 * Local time for a timestamp.
 * @param iso - ISO 8601 text
 * @param lang - Language
 * @returns Time (and date when not today), or an empty string when invalid
 */
const clock = (iso: string | null | undefined, lang: HomeLang): string => {
  if (!iso) {
    return '';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return '';
  }
  const locale = lang === 'he' ? 'he-IL' : 'en-GB';
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString(locale, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
};

/** The toast text of a failure */
const FAILURE_KEY = {
  not_allowed: 'err_not_allowed',
  unreachable: 'err_unreachable',
  wait: 'err_wait',
  generic: 'err_generic',
  prefs: 'err_prefs',
} as const satisfies Record<FailureKind, string>;

/** The red dot of a failing status */
const BAD_DOT = { background: 'var(--warn)', boxShadow: '0 0 0 3px var(--warn-t)' } as const;

/**
 * The whole-home strip: weather, sunset and the internet.
 * @param props.home - What belongs to no device
 * @param props.t - Translate
 * @param props.lang - Language
 * @returns The pills
 */
const Strip: React.FC<{ home: HomeStateV2['home']; t: Translate; lang: HomeLang }> = ({
  home,
  t,
  lang,
}) => {
  const { weather, sun, internet } = home;
  const sunUp = sun?.state === 'above_horizon';
  const sunTime = clock(sunUp ? sun?.nextSetting : sun?.nextRising, lang);
  return (
    <section className="strip" aria-label={t('whole_aria')}>
      {weather && (
        <div className="pill">
          {t('w_weather')}
          <b>
            <Icon name="cloud" className="sm" />
            {weather.temperature != null ? `${Math.round(weather.temperature)}°` : '–'}
          </b>
          <span dir="auto">{conditionLabel(t, weather.condition)}</span>
        </div>
      )}
      {sunTime && (
        <div className="pill">
          {sunUp ? t('w_sunset') : t('w_sunrise')}
          <b>
            <Icon name="sunset" className="sm" />
            {sunTime}
          </b>
        </div>
      )}
      {internet && (
        <div className="pill">
          {t('w_inet')}
          <b>
            <span className="dot" style={internet.online === false ? BAD_DOT : undefined} />
            {internet.online === false ? t('w_down') : internet.online ? t('w_up') : t('unknown')}
          </b>
        </div>
      )}
    </section>
  );
};

/** An external link that cannot reach back into Echo */
const External: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => (
  <a className="linkbtn" href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

/** Text keys of the actors of the v1 feed */
const ACTORS = {
  owner: 'actor_owner',
  ai: 'actor_ai',
  echo: 'actor_echo',
  automation: 'actor_automation',
  device: 'actor_device',
  unknown: 'actor_unknown',
} as const;

/**
 * One row of the activity list; the AI actor is visually distinct.
 * @param props.entry - A v1 logbook entry
 * @param props.t - Translate
 * @param props.lang - Language
 * @returns The row
 */
const ActivityRow: React.FC<{ entry: HomeActivityEntry; t: Translate; lang: HomeLang }> = ({
  entry,
  t,
  lang,
}) => {
  const kind = entry.actor.kind;
  return (
    <li data-actor={kind}>
      <div className={`av ${kind === 'ai' ? 'ai' : kind === 'automation' ? 'rule' : kind === 'device' ? 'dev' : ''}`}>
        <Icon name={kind === 'ai' ? 'spark' : kind === 'automation' ? 'shield' : kind === 'device' ? 'chip' : 'user'} />
      </div>
      <div>
        <div className="who">
          <span>{t(ACTORS[kind] ?? 'actor_unknown')}</span>
          <time dateTime={entry.when}>{clock(entry.when, lang)}</time>
        </div>
        <p dir="auto">
          <b>{entry.label}</b> {entry.message}
        </p>
      </div>
    </li>
  );
};

/**
 * The Home page.
 * @returns Page element
 */
const HomePage: React.FC = () => {
  const uid = useId();
  const ui = useHomeUi();
  const { t, lang, dir, theme } = ui;
  const data = useHomeData();
  const fine = useFinePointer();
  const [openId, setOpenId] = useState<string | null>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [drag, setDrag] = useState<{ id: string | null; over: string | null }>({
    id: null,
    over: null,
  });
  const [toast, setToast] = useState<string | null>(null);

  const devices = useMemo(() => data.state?.devices ?? [], [data.state]);
  const byId = useMemo(() => new Map(devices.map((d) => [d.id, d])), [devices]);
  const nowMs = useNow(devices.some((d) => !!d.autoOff));

  const rooms = useMemo(() => {
    const s = data.state;
    if (!s) {
      return [] as { key: string; name: string; devices: HomeDevice[] }[];
    }
    const placed = new Set<string>();
    // Ids come from the position, never from the name (a name may hold spaces or quotes)
    const list = s.rooms
      .map((r, i) => ({
        key: `r${i}`,
        name: r.name,
        devices: r.deviceIds.flatMap((id) => {
          const d = byId.get(id);
          if (d) {
            placed.add(id);
          }
          return d ? [d] : [];
        }),
      }))
      .filter((r) => r.devices.length > 0);
    const rest = s.devices.filter((d) => !placed.has(d.id));
    // The group of devices without a room has an empty name, so a real room called "Other" is a different group
    return rest.length > 0 ? [...list, { key: 'none', name: '', devices: rest }] : list;
  }, [data.state, byId]);

  // The clock is read when the state or the feed changes, which is when the sentences can change
  const facts = useMemo(
    () => (data.state ? { state: data.state, activity: data.activity, now: new Date() } : null),
    [data.state, data.activity],
  );
  const brief = useMemo(() => (facts ? homeBrief(facts) : []), [facts]);
  const attention = useMemo(() => (facts ? homeAttention(facts) : []), [facts]);
  const aiEntries = useMemo(
    () => data.activity.filter((e) => e.actor.kind === 'ai'),
    [data.activity],
  );

  // Toasts: plain words, one at a time
  const lastSeq = useRef(0);
  useEffect(() => {
    if (!data.failure || data.failure.seq === lastSeq.current) {
      return undefined;
    }
    lastSeq.current = data.failure.seq;
    setToast(t(FAILURE_KEY[data.failure.kind]));
    const id = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(id);
  }, [data.failure, t]);

  // A device that went away (hidden, merged) closes its sheet
  useEffect(() => {
    if (openId && data.state && !byId.has(openId)) {
      setOpenId(null);
    }
  }, [openId, data.state, byId]);

  const act = data.act;
  const onAct = useCallback(
    (device: HomeDevice, entity: HomeEntity, action: string, body?: HomeActionBody) => {
      return act(device, entity.entityId, action, body);
    },
    [act],
  );
  const onOpen = useCallback((d: HomeDevice, el: HTMLElement) => {
    setOpener(el);
    setOpenId(d.id);
  }, []);
  const closeSheet = useCallback(() => setOpenId(null), []);

  const open = openId ? byId.get(openId) : undefined;
  const openRoom = open ? rooms.find((r) => r.devices.some((d) => d.id === open.id)) : undefined;

  const dropOn = (room: { devices: HomeDevice[] }, targetId: string): void => {
    const dragged = drag.id;
    setDrag({ id: null, over: null });
    if (!dragged || dragged === targetId) {
      return;
    }
    const to = room.devices.findIndex((d) => d.id === targetId);
    if (to >= 0 && room.devices.some((d) => d.id === dragged)) {
      void data.savePrefs((doc) => reorderInRoom(doc, room.devices, dragged, to));
    }
  };

  const toggleHidden = (): void => {
    const next = !showHidden;
    setShowHidden(next);
    if (next) {
      void data.loadHidden();
    }
  };

  const refused = data.health?.homeAssistantAuth === 'refused';
  const lastBackup = data.health?.lastBackupAt ?? data.state?.home.backup?.lastSuccessfulAt ?? null;
  const backup = data.state?.home.backup;

  return (
    <Box
      className="home-root"
      data-theme={theme}
      dir={dir}
      lang={lang}
      sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}
    >
      <GlobalStyles styles={HOME_CSS} />
      <div className="wrap">
        <header className="top">
          <div className="brand">
            <div className="orb" aria-hidden="true">
              <Icon name="home" />
            </div>
            <div>
              <h1>{t('home')}</h1>
              <div className="date">
                {new Date().toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-GB', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}
              </div>
            </div>
          </div>
          <div className="tools">
            <span className={`livedot${data.mode === 'live' ? ' live' : ''}`} role="status">
              <i aria-hidden="true" />
              {data.mode === 'live' ? t('live_on') : data.mode === 'polling' ? t('live_poll') : ''}
            </span>
            <button
              type="button"
              className={`ibtn${showHidden ? ' sel' : ''}`}
              aria-pressed={showHidden}
              onClick={toggleHidden}
            >
              {t('show_hidden')}
            </button>
            <button type="button" className="ibtn" aria-label={t('lang_aria')} onClick={ui.toggleLang}>
              <Icon name="globe" />
              {lang === 'he' ? 'EN' : 'עב'}
            </button>
            <button type="button" className="ibtn" aria-label={t('theme_aria')} onClick={ui.toggleTheme}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
          </div>
        </header>

        {/* Ask Home (23.19): its place in the layout, hidden until that story */}
        <div className="ask-slot" data-testid="ask-home-slot" hidden />

        <main>
          {data.problem === 'not_available' && (
            <div className="alert" role="alert" data-testid="not-available">
              <div>
                <b>{t('na_t')}</b>
                {t('na_b')}
              </div>
            </div>
          )}
          {data.problem === 'unreachable' && (
            <div className="alert" role="alert">
              <div>
                <b>{t('unreach_t')}</b>
                {t('unreach_b')}
              </div>
              <button type="button" className="btn" onClick={data.reload}>
                {t('retry')}
              </button>
            </div>
          )}
          {data.problem === 'error' && (
            <div className="alert" role="alert">
              <div>{t('load_error')}</div>
              <button type="button" className="btn" onClick={data.reload}>
                {t('retry')}
              </button>
            </div>
          )}

          {data.problem === 'not_available' ? null : data.loading ? (
            <p role="status">{t('loading')}</p>
          ) : (
            data.state && (
              <>
                {brief.length > 0 && (
                  <section className="brief" aria-labelledby="briefH">
                    <div className="eye">
                      <Icon name="spark" className="sm" />
                      <span id="briefH">{t('brief_h')}</span>
                    </div>
                    <p dir="auto" data-testid="brief">
                      {brief.map((s) => briefText(t, lang, s)).join(' ')}
                    </p>
                    <div className="meta">{t('brief_meta')}</div>
                  </section>
                )}

                <Strip home={data.state.home} t={t} lang={lang} />

                <section aria-labelledby="attnH">
                  <div className="sec-h">
                    <h2 id="attnH">{t('attn_h')}</h2>
                  </div>
                  <ul className="attn" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                    {attention.length === 0 ? (
                      <li className="achip ok">
                        <Icon name="check" className="sm" />
                        {t('attn_ok')}
                      </li>
                    ) : (
                      attention.map((a) => (
                        <li
                          key={a.id}
                          className={`achip ${a.kind === 'heater' ? 'heat' : a.kind === 'internet' || a.kind === 'vacuum' ? 'off' : 'warn'}`}
                          data-kind={a.kind}
                        >
                          <Icon
                            name={a.kind === 'heater' ? 'drop' : a.kind === 'internet' ? 'wifi' : a.kind === 'vacuum' ? 'vac' : 'alert'}
                            className="sm"
                          />
                          {attentionText(t, a)}
                        </li>
                      ))
                    )}
                  </ul>
                </section>

                {/* Shortcuts and suggestions (23.21): their place, empty until that story */}
                <section className="ask-slot" data-testid="shortcuts-slot" hidden />

                <section aria-labelledby="roomsH">
                  <div className="sec-h">
                    <h2 id="roomsH">{t('rooms_h')}</h2>
                    {fine && <span className="sc-note">{t('drag_hint')}</span>}
                  </div>
                  {rooms.length === 0 ? (
                    <p>{t('no_devices')}</p>
                  ) : (
                    <div className="rooms">
                      {rooms.map((room) => (
                        <section key={room.key} className="room" aria-labelledby={`${uid}-room-${room.key}`}>
                          <div className="room-h">
                            <b id={`${uid}-room-${room.key}`} dir="auto">
                              {roomLabel(t, room.name)}
                            </b>
                            <span>{room.devices.length === 1 ? t('devices_1') : t('devices_n', room.devices.length)}</span>
                          </div>
                          <div className="tiles">
                            {room.devices.map((d) => (
                              <Tile
                                key={d.id}
                                device={d}
                                nowMs={nowMs}
                                t={t}
                                busy={d.entities.some((e) => data.pending.has(e.entityId))}
                                onOpen={onOpen}
                                onQuick={onAct}
                                drag={
                                  fine
                                    ? {
                                        onDragStart: () => setDrag({ id: d.id, over: null }),
                                        onDragEnd: () => setDrag({ id: null, over: null }),
                                        onDrop: () => dropOn(room, d.id),
                                        over: false,
                                        dragging: drag.id === d.id,
                                      }
                                    : undefined
                                }
                              />
                            ))}
                          </div>
                        </section>
                      ))}
                    </div>
                  )}
                </section>

                {showHidden && (
                  <section aria-labelledby="hiddenH">
                    <div className="sec-h">
                      <h2 id="hiddenH">{t('hidden_h')}</h2>
                    </div>
                    <div className="card">
                      {data.hidden === null ? (
                        <p role="status">{t('loading')}</p>
                      ) : data.hidden.length === 0 ? (
                        <p>{t('hidden_none')}</p>
                      ) : (
                        <ul className="tl">
                          {data.hidden.map((d) => (
                            <li key={d.id}>
                              <div className="av dev">
                                <Icon name="chip" />
                              </div>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                }}
                              >
                                <span dir="auto">
                                  <b>{d.name}</b> · {roomLabel(t, d.room)}
                                </span>
                                <button
                                  type="button"
                                  className="btn"
                                  onClick={() => void data.savePrefs((doc) => restoreDevice(doc, d))}
                                >
                                  {t('restore')}
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </section>
                )}
              </>
            )
          )}

          <div className="two">
            <section aria-labelledby="actH">
              <div className="sec-h">
                <h2 id="actH">{t('act_h')}</h2>
              </div>
              <div className="card">
                {data.activity.length === 0 ? (
                  <p style={{ margin: 0 }}>{t('act_none')}</p>
                ) : (
                  <ol className="tl" aria-labelledby="actH">
                    {data.activity.map((e, i) => (
                      <ActivityRow key={`${e.when}-${e.deviceId}-${i}`} entry={e} t={t} lang={lang} />
                    ))}
                  </ol>
                )}
              </div>
            </section>
            <section aria-labelledby="aiH">
              <div className="sec-h">
                <h2 id="aiH">{t('ai_h')}</h2>
              </div>
              <div className="card access">
                {aiEntries.length === 0 ? (
                  <p style={{ margin: 0 }}>{t('ai_none')}</p>
                ) : (
                  <ol className="tl" aria-labelledby="aiH">
                    {aiEntries.map((e, i) => (
                      <ActivityRow key={`ai-${e.when}-${e.deviceId}-${i}`} entry={e} t={t} lang={lang} />
                    ))}
                  </ol>
                )}
                <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>{t('ai_note')}</p>
                <External href={RUNBOOK_AI_URL}>{t('rb_cut')}</External>
                <External href={RUNBOOK_AI_URL}>{t('rb_rotate')}</External>
              </div>
            </section>
          </div>

          {data.problem !== 'not_available' && <NetworkCard t={t} />}

          <section aria-labelledby="healthH">
            <div className="sec-h">
              <h2 id="healthH">{t('health_h')}</h2>
            </div>
            <div className="card">
              {data.health === null ? (
                <p role="status" style={{ margin: 0 }}>
                  {t('loading')}
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                    <span className="dot" style={data.health.reachable ? undefined : BAD_DOT} />
                    {data.health.reachable ? t('h_ok') : t('h_down')}
                  </span>
                  {refused && (
                    <div className="alert" role="alert">
                      {t('h_refused')}
                    </div>
                  )}
                  <span style={{ color: 'var(--muted)' }}>
                    {t('version')}: {data.health.version || t('unknown')}
                  </span>
                  <span style={{ color: 'var(--muted)' }}>
                    {t('backup_last')}: {clock(lastBackup, lang) || t('unknown')}
                  </span>
                  {backup?.nextScheduledAt && (
                    <span style={{ color: 'var(--muted)' }}>
                      {t('backup_next')}: {clock(backup.nextScheduledAt, lang)}
                    </span>
                  )}
                  {backup?.state && (
                    <span style={{ color: 'var(--muted)' }}>
                      {t('backup_state')}: <span dir="auto">{backup.state}</span>
                    </span>
                  )}
                </div>
              )}
              <p style={{ margin: '8px 0 0' }}>
                <External href={RUNBOOK_SETUP_URL}>{t('rb_setup')}</External>
              </p>
            </div>
          </section>
        </main>
      </div>

      {open && data.state && (
        <DeviceSheet
          key={open.id}
          device={open}
          devices={devices}
          rooms={rooms.filter((r) => r.name !== '').map((r) => r.name)}
          roomDevices={openRoom?.devices ?? [open]}
          nowMs={nowMs}
          t={t}
          pending={data.pending}
          opener={opener}
          onAct={onAct}
          onPrefs={data.savePrefs}
          onClose={closeSheet}
        />
      )}

      <div className="toast" role="status" aria-live="polite">
        {toast && <div>{toast}</div>}
      </div>
    </Box>
  );
};

export default HomePage;
