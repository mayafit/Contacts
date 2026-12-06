/**
 * @fileoverview The rail shows Home only when /api/auth/status said homeEnabled (story 23.14)
 * @module Contacts/components/__tests__/SiteShell.home.test
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { configureStore } from '@reduxjs/toolkit';
import SiteShell from '../SiteShell';

jest.mock('../ContactsHome', () => ({ ContactsWorkspace: () => <div>contacts-page</div> }));
jest.mock('../../atlas/AtlasHome', () => ({
  __esModule: true,
  default: () => <div>atlas-page</div>,
}));
jest.mock('../../settings/SettingsPage', () => ({
  __esModule: true,
  default: () => <div>settings-page</div>,
}));
jest.mock('../SignedOutHome', () => ({ __esModule: true, default: () => <div>signed-out</div> }));
jest.mock('../../home/HomePage', () => ({ __esModule: true, default: () => <div>home-page</div> }));

const renderShell = (
  auth: { isAuthenticated: boolean; homeEnabled?: boolean },
  path = '/contacts',
) => {
  const store = configureStore({
    reducer: { contacts: () => ({ auth }) },
  });
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <SiteShell />
      </MemoryRouter>
    </Provider>,
  );
};

describe('SiteShell Home area (AD-59 rule 6)', () => {
  beforeEach(() => localStorage.clear());

  it('shows Home after Atlas when homeEnabled is true', () => {
    renderShell({ isAuthenticated: true, homeEnabled: true });
    const nav = screen.getByRole('navigation', { name: 'Areas' });
    const labels = Array.from(nav.querySelectorAll('button')).map((b) => b.textContent);
    expect(labels).toEqual(['Contacts', 'Atlas', 'Home', 'Settings']);
  });

  it('hides Home when homeEnabled is false', () => {
    renderShell({ isAuthenticated: true, homeEnabled: false });
    expect(screen.queryByRole('button', { name: 'Home' })).not.toBeInTheDocument();
  });

  it('does not route /home when it is not enabled', () => {
    renderShell({ isAuthenticated: true }, '/home');
    expect(screen.queryByText('home-page')).not.toBeInTheDocument();
    expect(screen.getByText('contacts-page')).toBeInTheDocument();
  });

  it('opens the Home page at /home and remembers it as the last area', () => {
    renderShell({ isAuthenticated: true, homeEnabled: true }, '/home');
    expect(screen.getByText('home-page')).toBeInTheDocument();
    expect(localStorage.getItem('site.lastArea')).toBe('/home');
  });

  it('sends "/" to the remembered Home area when enabled', () => {
    localStorage.setItem('site.lastArea', '/home');
    renderShell({ isAuthenticated: true, homeEnabled: true }, '/');
    expect(screen.getByText('home-page')).toBeInTheDocument();
  });
});
