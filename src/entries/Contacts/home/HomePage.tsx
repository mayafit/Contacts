/**
 * @fileoverview The Home area: devices by room, activity, AI access and health (story 23.14)
 * @module Contacts/home/HomePage
 */

import React, { useMemo } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Link,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import { tokens } from '../theme/contactsTheme';
import { fs } from '../settings/uiSettings';
import DeviceCard from './DeviceCard';
import { useHome } from './useHome';
import {
  RUNBOOK_AI_URL,
  RUNBOOK_SETUP_URL,
  getHomeDir,
  getHomeStrings,
  type HomeStrings,
} from './strings';
import type { HomeActivityEntry } from './types';

/**
 * Local date and time for a timestamp.
 * @param iso - ISO 8601 text
 * @param fallback - Text when it is missing or invalid
 * @returns Display text
 */
const when = (iso: string | null | undefined, fallback: string): string => {
  if (!iso) {
    return fallback;
  }
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : d.toLocaleString();
};

/** Section heading plus a paper body */
const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <Box component="section" aria-label={title} sx={{ mb: 3 }}>
    <Typography component="h2" sx={{ fontWeight: 700, fontSize: fs(18), mb: 1 }}>
      {title}
    </Typography>
    {children}
  </Box>
);

/** An external link that cannot reach back into Echo */
const External: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => (
  <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover">
    {children}
  </Link>
);

/** One row of the activity list; the AI actor is visually distinct */
const ActivityRow: React.FC<{ entry: HomeActivityEntry; texts: HomeStrings }> = ({
  entry,
  texts,
}) => {
  const ai = entry.actor.kind === 'ai';
  return (
    <Box
      component="li"
      data-actor={entry.actor.kind}
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 1,
        py: 0.75,
        px: 1,
        listStyle: 'none',
        borderBottom: `1px solid ${tokens.border}`,
        borderInlineStart: ai ? `3px solid ${tokens.attention}` : '3px solid transparent',
        bgcolor: ai ? 'rgba(232,162,58,0.08)' : 'transparent',
      }}
    >
      <Typography sx={{ color: tokens.textSecondary, fontSize: fs(13), minWidth: 140 }}>
        {when(entry.when, '')}
      </Typography>
      <Typography dir="auto" sx={{ fontWeight: 600, fontSize: fs(14) }}>
        {entry.label}
      </Typography>
      <Typography dir="auto" sx={{ fontSize: fs(14) }}>
        {entry.message}
      </Typography>
      <Chip
        size="small"
        color={ai ? 'warning' : 'default'}
        variant={ai ? 'filled' : 'outlined'}
        label={texts.actors[entry.actor.kind] ?? entry.actor.kind}
        title={entry.actor.name}
        sx={{ marginInlineStart: 'auto' }}
      />
    </Box>
  );
};

/**
 * The Home page (route /home). Polling lives in useHome and stops when the page is
 * hidden or left.
 * @returns Page element
 */
const HomePage: React.FC = () => {
  const texts = useMemo(getHomeStrings, []);
  const dir = useMemo(getHomeDir, []);
  const home = useHome();

  const rooms = useMemo(() => {
    const byRoom = new Map<string, typeof home.devices>();
    for (const v of home.devices) {
      const room = v.device.room || texts.otherRoom;
      byRoom.set(room, [...(byRoom.get(room) ?? []), v]);
    }
    return [...byRoom.entries()];
  }, [home.devices, texts.otherRoom]);

  const aiEntries = useMemo(
    () => home.activity.filter((e) => e.actor.kind === 'ai'),
    [home.activity],
  );

  return (
    <Box dir={dir} sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: { xs: 1.5, sm: 3 } }}>
      <Section title={texts.devices}>
        {home.problem === 'unreachable' ? (
          <Alert
            severity="warning"
            action={
              <Button color="inherit" size="small" onClick={home.reload}>
                {texts.retry}
              </Button>
            }
          >
            <Typography sx={{ fontWeight: 600 }}>{texts.unreachableTitle}</Typography>
            {texts.unreachableBody}
          </Alert>
        ) : home.problem === 'error' ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={home.reload}>
                {texts.retry}
              </Button>
            }
          >
            {texts.loadError}
          </Alert>
        ) : home.loading ? (
          <CircularProgress size={24} aria-label={texts.loading} />
        ) : rooms.length === 0 ? (
          <Typography sx={{ color: tokens.textSecondary }}>{texts.noDevices}</Typography>
        ) : (
          rooms.map(([room, list]) => (
            <Box key={room} sx={{ mb: 2 }}>
              <Typography
                component="h3"
                dir="auto"
                sx={{ fontWeight: 600, color: tokens.textSecondary, fontSize: fs(14), mb: 0.75 }}
              >
                {room}
              </Typography>
              <Stack direction="row" flexWrap="wrap" gap={1.5}>
                {list.map((v) => (
                  <DeviceCard
                    key={v.device.id}
                    view={v}
                    texts={texts}
                    busy={home.pending.has(v.device.id)}
                    errorStatus={home.actionErrors[v.device.id]}
                    onAction={home.act}
                  />
                ))}
              </Stack>
            </Box>
          ))
        )}
      </Section>

      <Section title={texts.activity}>
        <Paper variant="outlined" sx={{ bgcolor: tokens.surface }}>
          {home.activity.length === 0 ? (
            <Typography sx={{ p: 1.5, color: tokens.textSecondary }}>{texts.noActivity}</Typography>
          ) : (
            <Box component="ul" aria-label={texts.activity} sx={{ m: 0, p: 0 }}>
              {home.activity.map((e, i) => (
                <ActivityRow key={`${e.when}-${e.deviceId}-${i}`} entry={e} texts={texts} />
              ))}
            </Box>
          )}
        </Paper>
      </Section>

      <Section title={texts.aiAccess}>
        <Paper variant="outlined" sx={{ bgcolor: tokens.surface }}>
          {aiEntries.length === 0 ? (
            <Typography sx={{ p: 1.5, color: tokens.textSecondary }}>
              {texts.noAiActivity}
            </Typography>
          ) : (
            <Box component="ul" aria-label={texts.aiAccess} sx={{ m: 0, p: 0 }}>
              {aiEntries.map((e, i) => (
                <ActivityRow key={`ai-${e.when}-${e.deviceId}-${i}`} entry={e} texts={texts} />
              ))}
            </Box>
          )}
          <Box sx={{ p: 1.5 }}>
            <Typography sx={{ color: tokens.textSecondary, fontSize: fs(13), mb: 1 }}>
              {texts.aiNote}
            </Typography>
            <Stack direction="row" gap={2} flexWrap="wrap">
              <External href={RUNBOOK_AI_URL}>{texts.runbookCut}</External>
              <External href={RUNBOOK_AI_URL}>{texts.runbookRotate}</External>
            </Stack>
          </Box>
        </Paper>
      </Section>

      <Section title={texts.health}>
        <Paper variant="outlined" sx={{ p: 1.5, bgcolor: tokens.surface }}>
          {home.health === null ? (
            <Typography sx={{ color: tokens.textSecondary }}>{texts.loading}</Typography>
          ) : (
            <Stack gap={0.5}>
              <Typography>
                {home.health.reachable ? texts.healthReachable : texts.healthUnreachable}
              </Typography>
              <Typography sx={{ color: tokens.textSecondary }}>
                {texts.version}: {home.health.version || texts.unknown}
              </Typography>
              <Typography sx={{ color: tokens.textSecondary }}>
                {texts.lastBackup}: {when(home.health.lastBackupAt, texts.unknown)}
              </Typography>
            </Stack>
          )}
          <Box sx={{ mt: 1 }}>
            <External href={RUNBOOK_SETUP_URL}>{texts.runbookSetup}</External>
          </Box>
        </Paper>
      </Section>
    </Box>
  );
};

export default HomePage;
