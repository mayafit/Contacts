/**
 * @fileoverview homeEnabled from /api/auth/status reaches the store and clears on logout (story 23.14)
 * @module Contacts/redux/slices/auth/__tests__/authSlice.home.test
 */

import authReducer, { checkAuthStatus, logout } from '../authSlice';
import { selectHomeEnabled } from '../selectors';
import type { RootState } from '../../../../types/store';

const fulfilled = (payload: { isAuthenticated: boolean; homeEnabled?: boolean }) =>
  checkAuthStatus.fulfilled(payload, 'req');

const asRoot = (auth: ReturnType<typeof authReducer>): RootState =>
  ({ contacts: { auth } }) as unknown as RootState;

describe('authSlice homeEnabled', () => {
  it('is false until the status says otherwise', () => {
    const state = authReducer(undefined, { type: 'init' });
    expect(selectHomeEnabled(asRoot(state))).toBe(false);
  });

  it('is stored when signed in and homeEnabled is true', () => {
    const state = authReducer(undefined, fulfilled({ isAuthenticated: true, homeEnabled: true }));
    expect(selectHomeEnabled(asRoot(state))).toBe(true);
  });

  it('is false when the status omits it or the user is signed out', () => {
    expect(
      selectHomeEnabled(asRoot(authReducer(undefined, fulfilled({ isAuthenticated: true })))),
    ).toBe(false);
    expect(
      selectHomeEnabled(
        asRoot(authReducer(undefined, fulfilled({ isAuthenticated: false, homeEnabled: true }))),
      ),
    ).toBe(false);
  });

  it('is cleared on logout', () => {
    const on = authReducer(undefined, fulfilled({ isAuthenticated: true, homeEnabled: true }));
    expect(selectHomeEnabled(asRoot(authReducer(on, logout())))).toBe(false);
  });
});
