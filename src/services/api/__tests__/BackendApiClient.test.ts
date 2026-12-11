/**
 * @fileoverview Tests for BackendApiClient
 * Story: 3.1 - Service Layer for Google Contacts API Operations
 */

import { jest } from '@jest/globals';
import {
  ApiRequestError,
  BackendApiClient,
  backendApiClient,
  ECHO_REQUEST_HEADER,
  SESSION_EXPIRED_EVENT,
} from '../BackendApiClient';
import type { Contact } from '../../../entries/Contacts/types/Contact';

// Mock global fetch
global.fetch = jest.fn() as jest.MockedFunction<typeof fetch>;

describe('BackendApiClient', () => {
  let client: BackendApiClient;

  beforeEach(() => {
    client = new BackendApiClient('http://localhost:5000/api');
    jest.clearAllMocks();
  });

  describe('CSRF header (AD-50 rule 7)', () => {
    const ok = () =>
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: {} }),
      });

    it('sends X-Echo-Request: 1 on state-changing calls', async () => {
      ok();
      await client.updateContactField('people/c1', 'names', [{ givenName: 'A' }], 'e');
      ok();
      await client.logout().catch(() => undefined);

      const calls = (global.fetch as jest.Mock).mock.calls as [string, RequestInit][];
      expect(calls.length).toBe(2);
      for (const [, init] of calls) {
        expect((init.headers as Record<string, string>)[ECHO_REQUEST_HEADER]).toBe('1');
      }
    });

    it('keeps the header even when a caller passes its own headers', async () => {
      ok();
      await (
        client as unknown as {
          request: (e: string, o: RequestInit) => Promise<unknown>;
        }
      ).request('/settings/x', {
        method: 'PUT',
        headers: { [ECHO_REQUEST_HEADER]: '0' },
      });

      const [, init] = (global.fetch as jest.Mock).mock.calls[0] as [string, RequestInit];
      expect((init.headers as Record<string, string>)[ECHO_REQUEST_HEADER]).toBe('1');
    });
  });

  describe('updateContactField', () => {
    const mockContact: Contact = {
      resourceName: 'people/c12345',
      names: [
        {
          givenName: 'Jane',
          familyName: 'Doe',
          displayName: 'Jane Doe',
        },
      ],
    };

    it('should update contact field successfully', async () => {
      const mockResponse = {
        success: true,
        data: mockContact,
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await client.updateContactField(
        'people/c12345',
        'names',
        [{ givenName: 'Jane', familyName: 'Doe' }],
        'etag-1',
      );

      expect(result).toEqual(mockContact);
      // One group plus the etag, through the real PUT endpoint
      expect(global.fetch).toHaveBeenCalledWith(
        'http://localhost:5000/api/contacts/people%2Fc12345',
        expect.objectContaining({
          method: 'PUT',
          credentials: 'include',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({
            etag: 'etag-1',
            names: [{ givenName: 'Jane', familyName: 'Doe' }],
          }),
        }),
      );
    });

    it('should URL encode resource name', async () => {
      const mockResponse = {
        success: true,
        data: mockContact,
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      await client.updateContactField('people/c12345', 'phoneNumbers', [
        { value: '555-1234', type: 'mobile' },
      ]);

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('people%2Fc12345'),
        expect.any(Object),
      );
    });

    it('should throw error when backend returns failure', async () => {
      const mockErrorResponse = {
        success: false,
        error: {
          code: 'CONTACT_NOT_FOUND',
          message: 'Contact not found',
          timestamp: '2026-02-06T10:00:00Z',
        },
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockErrorResponse,
      });

      await expect(client.updateContactField('people/c12345', 'names', {})).rejects.toThrow(
        'Contact not found',
      );
    });

    it('should throw error when response data is missing', async () => {
      const mockResponse = {
        success: true,
        data: undefined,
      };

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      await expect(client.updateContactField('people/c12345', 'names', {})).rejects.toThrow(
        'Failed to update contact',
      );
    });

    it('should put the HTTP status in the error so conflicts can be detected', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 412,
        json: async () => ({
          success: false,
          error: { code: 'CONTACT_CONFLICT', message: 'Changed elsewhere', timestamp: '' },
        }),
      });

      const error = await client
        .updateContactField('people/c12345', 'names', [], 'stale')
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiRequestError);
      expect((error as ApiRequestError).status).toBe(412);
      expect((error as ApiRequestError).code).toBe('CONTACT_CONFLICT');
      expect((error as Error).message).toBe('Changed elsewhere [HTTP 412]');
    });

    it('should keep the status when the server answers with a non-JSON error page', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      });

      await expect(client.updateContactField('people/c12345', 'names', [], 'e')).rejects.toThrow(
        'Unexpected response from server (502) [HTTP 502]',
      );
    });
  });

  describe('deleteContacts', () => {
    it('should send at most 500 per request and sum the results', async () => {
      const names = Array.from({ length: 501 }, (_, i) => `people/c${i}`);
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: { deleted: 500 } }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: { deleted: 1 } }),
        });

      await expect(client.deleteContacts(names)).resolves.toBe(501);
      const calls = (global.fetch as jest.Mock).mock.calls;
      expect(calls[0][0]).toBe('http://localhost:5000/api/contacts/batch-delete');
      expect(JSON.parse(calls[0][1].body).resourceNames).toHaveLength(500);
      expect(JSON.parse(calls[1][1].body).resourceNames).toEqual(['people/c500']);
    });
  });

  describe('mergeContacts', () => {
    it('should surface what a merge would lose (409 with details)', async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({
          success: false,
          error: {
            code: 'MERGE_WOULD_LOSE_DATA',
            message: 'Some contacts to delete hold data this app cannot merge',
            details: { 'people/c2': ['photo', 'events'] },
            timestamp: '',
          },
        }),
      });

      const error = await client
        .mergeContacts({
          primaryResourceName: 'people/c1',
          patch: null,
          deleteResourceNames: ['people/c2'],
          addLabels: [],
          acknowledgeDataLoss: false,
        })
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiRequestError);
      expect((error as ApiRequestError).status).toBe(409);
      expect((error as ApiRequestError).details).toEqual({ 'people/c2': ['photo', 'events'] });
    });
  });

  describe('session expiry', () => {
    const respond401 = () =>
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({
          success: false,
          error: { code: 'SESSION_EXPIRED', message: 'expired', timestamp: '' },
        }),
      });

    it('announces an ended Google session so the app can send the user to sign in', async () => {
      const listener = jest.fn();
      window.addEventListener(SESSION_EXPIRED_EVENT, listener);
      respond401();
      await client.fetchContactGroups().catch(() => undefined);
      window.removeEventListener(SESSION_EXPIRED_EVENT, listener);
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it('does not treat "not signed in" from the status check as an expiry', async () => {
      const listener = jest.fn();
      window.addEventListener(SESSION_EXPIRED_EVENT, listener);
      respond401();
      await client.getAuthStatus().catch(() => undefined);
      window.removeEventListener(SESSION_EXPIRED_EVENT, listener);
      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('fetchContactGroups', () => {
    it('should return the labels', async () => {
      const groups = [{ resourceName: 'contactGroups/a', name: 'Family' }];
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: groups }),
      });

      await expect(client.fetchContactGroups()).resolves.toEqual(groups);
      expect(global.fetch).toHaveBeenCalledWith(
        'http://localhost:5000/api/contacts/groups',
        expect.any(Object),
      );
    });
  });
  describe('Home v2 calls', () => {
    const ok = (data: unknown = {}) =>
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data }),
      });
    const lastCall = () => {
      const calls = (global.fetch as jest.Mock).mock.calls as [string, RequestInit][];
      return calls[calls.length - 1];
    };

    it('encodes the entity id and the action in the action address and sends the CSRF header', async () => {
      ok();
      await client.homeAction('switch.a/b?c', 'turn_on', { minutes: 15 });
      const [url, init] = lastCall();
      expect(url).toBe('http://localhost:5000/api/home/v2/entities/switch.a%2Fb%3Fc/actions/turn_on');
      expect(init.method).toBe('POST');
      expect(init.body).toBe(JSON.stringify({ minutes: 15 }));
      expect((init.headers as Record<string, string>)[ECHO_REQUEST_HEADER]).toBe('1');
    });

    it('replaces the prefs document with PUT /home/v2/prefs', async () => {
      ok({ version: 1, devices: {} });
      const doc = { version: 1 as const, devices: { d1: { name: 'Heater' } } };
      await client.homePutPrefs(doc);
      const [url, init] = lastCall();
      expect(url).toBe('http://localhost:5000/api/home/v2/prefs');
      expect(init.method).toBe('PUT');
      expect(init.body).toBe(JSON.stringify(doc));
      expect((init.headers as Record<string, string>)[ECHO_REQUEST_HEADER]).toBe('1');
    });

    it('accepts only the v2 image path of an entity', () => {
      expect(client.homeImageUrl('/api/home/v2/entities/media_player.tv/image', 'abc')).toBe(
        'http://localhost:5000/api/home/v2/entities/media_player.tv/image?v=abc',
      );
      expect(client.homeImageUrl('https://evil.test/x.png')).toBeNull();
      expect(client.homeImageUrl('/api/home/v2/entities/../../x/image')).toBeNull();
      expect(client.homeImageUrl('//evil.test/api/home/v2/entities/a/image')).toBeNull();
      expect(client.homeImageUrl(null)).toBeNull();
    });

    it('opens the live stream on the v2 address', () => {
      expect(client.homeLiveUrl()).toBe('http://localhost:5000/api/home/v2/live');
    });
  });
});
