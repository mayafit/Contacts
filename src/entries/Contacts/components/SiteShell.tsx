/**
 * @fileoverview The personal site's frame: an area rail (bottom bar on phones)
 * and the areas: Contacts, Atlas and (when enabled) Home
 * @module Contacts/components/SiteShell
 */

import React, { useEffect } from 'react';
import { useSelector } from 'react-redux';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { Box, ButtonBase, Tooltip, Typography } from '@mui/material';
import {
  ContactPhone,
  Home as HomeIcon,
  Map as MapIcon,
  Settings as SettingsIcon,
} from '@mui/icons-material';
import { selectHomeEnabled, selectIsAuthenticated } from '../redux/slices/auth/selectors';
import SignedOutHome from './SignedOutHome';
import { ContactsWorkspace } from './ContactsHome';
import AtlasHome from '../atlas/AtlasHome';
import HomePage from '../home/HomePage';
import NetworkPage from '../home/network/NetworkPage';
import SettingsPage from '../settings/SettingsPage';
import { tokens } from '../theme/contactsTheme';
import { fs } from '../settings/uiSettings';

const BASE_AREAS = [
  { path: '/contacts', label: 'Contacts', icon: <ContactPhone /> },
  { path: '/atlas', label: 'Atlas', icon: <MapIcon /> },
];

/** Home comes after Atlas, and only when /api/auth/status said homeEnabled (Epic 23) */
const HOME_AREA = { path: '/home', label: 'Home', icon: <HomeIcon /> };

const LAST_AREA = 'site.lastArea';

/** Opens the area used last (Contacts the first time) */
const LastArea: React.FC<{ areas: readonly { path: string }[] }> = ({ areas }) => {
  let last = '/contacts';
  try {
    last = localStorage.getItem(LAST_AREA) ?? last;
  } catch {
    // Not stored: Contacts
  }
  const { search } = useLocation();
  return (
    <Navigate to={`${areas.some((a) => a.path === last) ? last : '/contacts'}${search}`} replace />
  );
};

/**
 * Site frame for a signed-in user; the welcome page otherwise.
 * @returns Frame element
 */
const SiteShell: React.FC = () => {
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const location = useLocation();
  const navigate = useNavigate();
  const homeEnabled = useSelector(selectHomeEnabled);
  const areas = homeEnabled ? [...BASE_AREAS, HOME_AREA] : BASE_AREAS;
  const current = areas.find((a) => location.pathname.startsWith(a.path));

  useEffect(() => {
    if (current) {
      try {
        localStorage.setItem(LAST_AREA, current.path);
      } catch {
        // Not remembered
      }
    }
  }, [current]);

  if (!isAuthenticated) {
    return <SignedOutHome />;
  }

  return (
    <Box
      sx={{
        height: '100dvh',
        display: 'flex',
        flexDirection: { xs: 'column-reverse', sm: 'row' },
        bgcolor: tokens.page,
      }}
    >
      <Box
        component="nav"
        aria-label="Areas"
        sx={{
          display: 'flex',
          flexDirection: { xs: 'row', sm: 'column' },
          alignItems: 'center',
          justifyContent: { xs: 'space-around', sm: 'flex-start' },
          gap: { sm: 0.5 },
          // Grows with the navigation text (AD-41): wider labels widen the rail
          width: { xs: '100%', sm: 'auto' },
          minWidth: { sm: 64 },
          px: { sm: 0.5 },
          height: { xs: 56, sm: '100%' },
          pt: { sm: 1.5 },
          flexShrink: 0,
          bgcolor: tokens.surface,
          borderRight: { sm: `1px solid ${tokens.border}` },
          borderTop: { xs: `1px solid ${tokens.border}`, sm: 'none' },
        }}
      >
        {[
          ...areas,
          // Settings sit apart at the end of the rail; not an Area, so never a landing page (FR-68)
          { path: '/settings', label: 'Settings', icon: <SettingsIcon /> },
        ].map((a) => {
          const active = location.pathname.startsWith(a.path);
          return (
            <Tooltip key={a.path} title={a.label} placement="right">
              <ButtonBase
                onClick={() => navigate(a.path)}
                aria-current={active ? 'page' : undefined}
                sx={{
                  flexDirection: 'column',
                  gap: 0.25,
                  minWidth: 56,
                  px: 0.5,
                  mt: a.path === '/settings' ? { sm: 'auto' } : undefined,
                  mb: a.path === '/settings' ? { sm: 1.5 } : undefined,
                  py: 0.75,
                  borderRadius: '10px',
                  color: active ? tokens.accent : tokens.textSecondary,
                  bgcolor: active ? 'rgba(57,135,229,0.14)' : 'transparent',
                  '&:hover': { bgcolor: tokens.hover },
                }}
              >
                {a.icon}
                <Typography sx={{ fontSize: fs.nav(11.5), fontWeight: 600 }}>{a.label}</Typography>
              </ButtonBase>
            </Tooltip>
          );
        })}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <Routes>
          <Route path="/contacts" element={<ContactsWorkspace />} />
          <Route path="/atlas" element={<AtlasHome />} />
          {homeEnabled && <Route path="/home" element={<HomePage />} />}
          {homeEnabled && <Route path="/home/network" element={<NetworkPage />} />}
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<LastArea areas={areas} />} />
        </Routes>
      </Box>
    </Box>
  );
};

export default SiteShell;
