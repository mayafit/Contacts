/**
 * @fileoverview One device: label, state, availability and the controls Echo allows
 * @module Contacts/home/DeviceCard
 */

import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  MenuItem,
  Paper,
  Select,
  Slider,
  Stack,
  Typography,
} from '@mui/material';
import { tokens } from '../theme/contactsTheme';
import { fs } from '../settings/uiSettings';
import type { HomeActionBody } from './types';
import type { DeviceView } from './useHome';
import type { HomeStrings } from './strings';

/** Minutes offered by the "on for" buttons */
export const TIMER_MINUTES: readonly number[] = [15, 30, 60];

/** Temperature limits the backend accepts */
const MIN_TEMP = 16;
const MAX_TEMP = 30;

/** Props of DeviceCard */
export interface DeviceCardProps {
  view: DeviceView;
  texts: HomeStrings;
  /** An action for this device is in flight */
  busy: boolean;
  /** HTTP status of the last failed action, if any */
  errorStatus?: number;
  onAction: (deviceId: string, action: string, body?: HomeActionBody) => Promise<void>;
}

/**
 * Formats seconds as h:mm:ss or m:ss.
 * @param total - Seconds, clamped to zero
 * @returns Clock text
 */
export const formatCountdown = (total: number): string => {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/**
 * Seconds left until auto-off, counting down locally between polls.
 * @param secondsLeft - Value from the server, or undefined when there is no timer
 * @param receivedAt - Client time (ms) the server answered
 * @returns Seconds left now, or null without a timer
 */
const useCountdown = (secondsLeft: number | undefined, receivedAt: number): number | null => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (secondsLeft === undefined) {
      return undefined;
    }
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [secondsLeft, receivedAt]);
  return secondsLeft === undefined ? null : Math.max(0, secondsLeft - (now - receivedAt) / 1000);
};

/**
 * The inline text for a failed action.
 * @param status - HTTP status (0: network)
 * @param texts - UI texts
 * @returns Message
 */
const errorText = (status: number, texts: HomeStrings): string => {
  if (status === 400) {
    return texts.actionRejected;
  }
  if (status === 502) {
    return texts.actionFailed;
  }
  return texts.actionUnreachable;
};

/**
 * A device card.
 * @param props - Device, texts and the action runner
 * @returns Card element
 */
const DeviceCard: React.FC<DeviceCardProps> = ({ view, texts, busy, errorStatus, onAction }) => {
  const { device, receivedAt } = view;
  const left = useCountdown(device.autoOff?.secondsLeft, receivedAt);
  const can = (a: string): boolean => device.actions.includes(a);
  const isOn = device.state === 'on' || device.state === 'playing' || device.state === 'heat';
  const attrs = device.attributes ?? {};
  const disabled = busy || !device.available;
  const run = (action: string, body?: HomeActionBody) => () =>
    void onAction(device.id, action, body);

  const volume = typeof attrs.volume_level === 'number' ? attrs.volume_level : null;
  const sources = Array.isArray(attrs.source_list)
    ? attrs.source_list.filter((x): x is string => typeof x === 'string')
    : [];
  const source = typeof attrs.source === 'string' ? attrs.source : '';
  const hvacModes = Array.isArray(attrs.hvac_modes)
    ? attrs.hvac_modes.filter((x): x is string => typeof x === 'string')
    : ['heat', 'cool', 'auto'];
  const hvacMode = typeof attrs.hvac_mode === 'string' ? attrs.hvac_mode : '';
  const target = typeof attrs.temperature === 'number' ? attrs.temperature : null;
  const current = typeof attrs.current_temperature === 'number' ? attrs.current_temperature : null;

  return (
    <Paper
      component="section"
      aria-label={device.label}
      variant="outlined"
      sx={{ p: 1.5, bgcolor: tokens.surface, minWidth: 240, flex: '1 1 260px', maxWidth: 420 }}
    >
      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
        <Typography dir="auto" sx={{ fontWeight: 600, fontSize: fs(15) }}>
          {device.label}
        </Typography>
        <Chip
          size="small"
          label={
            !device.available
              ? texts.unavailable
              : device.state === 'on'
                ? texts.on
                : device.state === 'off'
                  ? texts.off
                  : device.state
          }
          color={!device.available ? 'warning' : isOn ? 'primary' : 'default'}
          variant={isOn && device.available ? 'filled' : 'outlined'}
        />
      </Stack>

      {device.kind === 'appliance' && (
        <Typography sx={{ mt: 1, color: tokens.textSecondary, fontSize: fs(13) }}>
          {texts.readOnly}
          {current !== null ? ` · ${current}°` : ''}
        </Typography>
      )}

      {left !== null && isOn && (
        <Typography role="timer" sx={{ mt: 0.5, color: tokens.textSecondary, fontSize: fs(13) }}>
          {texts.autoOffIn(formatCountdown(left))}
        </Typography>
      )}

      <Stack direction="row" flexWrap="wrap" gap={0.75} sx={{ mt: 1.25 }}>
        {can('turn_on') && (
          <Button size="small" variant="outlined" disabled={disabled} onClick={run('turn_on')}>
            {texts.turnOn}
          </Button>
        )}
        {can('turn_off') && (
          <Button size="small" variant="outlined" disabled={disabled} onClick={run('turn_off')}>
            {texts.turnOff}
          </Button>
        )}
        {can('turn_on_with_timer') &&
          TIMER_MINUTES.map((m) => (
            <Button
              key={m}
              size="small"
              variant="outlined"
              disabled={disabled}
              onClick={run('turn_on_with_timer', { minutes: m })}
            >
              {texts.onForMinutes(m)}
            </Button>
          ))}
      </Stack>

      {can('volume_set') && volume !== null && (
        <Box sx={{ mt: 1.25 }}>
          <Typography
            id={`vol-${device.id}`}
            sx={{ fontSize: fs(12.5), color: tokens.textSecondary }}
          >
            {texts.volume}
          </Typography>
          <Slider
            size="small"
            min={0}
            max={1}
            step={0.05}
            // Remounted on every answer so it shows the device's own volume
            key={`${receivedAt}-${volume}`}
            defaultValue={volume}
            disabled={disabled}
            aria-labelledby={`vol-${device.id}`}
            onChangeCommitted={(_, v) =>
              void onAction(device.id, 'volume_set', { volume: v as number })
            }
          />
        </Box>
      )}

      {can('select_source') && sources.length > 0 && (
        <Box sx={{ mt: 1 }}>
          <Select
            size="small"
            fullWidth
            displayEmpty
            disabled={disabled}
            value={sources.includes(source) ? source : ''}
            inputProps={{ 'aria-label': texts.source }}
            renderValue={(v) => (v ? String(v) : texts.source)}
            onChange={(e) =>
              void onAction(device.id, 'select_source', { source: String(e.target.value) })
            }
          >
            {sources.map((s) => (
              <MenuItem key={s} value={s}>
                {s}
              </MenuItem>
            ))}
          </Select>
        </Box>
      )}

      {can('set_hvac_mode') && (
        <Box sx={{ mt: 1 }}>
          <Select
            size="small"
            fullWidth
            displayEmpty
            disabled={disabled}
            value={hvacModes.includes(hvacMode) ? hvacMode : ''}
            inputProps={{ 'aria-label': texts.mode }}
            renderValue={(v) => (v ? String(v) : texts.mode)}
            onChange={(e) =>
              void onAction(device.id, 'set_hvac_mode', { mode: String(e.target.value) })
            }
          >
            {hvacModes.map((m) => (
              <MenuItem key={m} value={m}>
                {m}
              </MenuItem>
            ))}
          </Select>
        </Box>
      )}

      {can('set_temperature') && target !== null && (
        <Stack direction="row" alignItems="center" gap={1} sx={{ mt: 1 }}>
          <Button
            size="small"
            variant="outlined"
            aria-label={texts.lower}
            disabled={disabled || target <= MIN_TEMP}
            onClick={run('set_temperature', { temperature: Math.max(MIN_TEMP, target - 0.5) })}
          >
            −
          </Button>
          <Typography aria-label={texts.temperature} sx={{ minWidth: 56, textAlign: 'center' }}>
            {target}°{current !== null ? ` (${current}°)` : ''}
          </Typography>
          <Button
            size="small"
            variant="outlined"
            aria-label={texts.raise}
            disabled={disabled || target >= MAX_TEMP}
            onClick={run('set_temperature', { temperature: Math.min(MAX_TEMP, target + 0.5) })}
          >
            +
          </Button>
        </Stack>
      )}

      {errorStatus !== undefined && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {errorText(errorStatus, texts)}
        </Alert>
      )}
    </Paper>
  );
};

export default DeviceCard;
