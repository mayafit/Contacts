/**
 * @fileoverview Backend API Client
 * Handles all communication with the C# ASP.NET backend API
 * Replaces direct Google People API calls with backend endpoints
 * Story: 2.1B - Backend API Integration
 */

import type { Contact, ContactGroup, ContactPatch } from '../../entries/Contacts/types/Contact';
import type {
  AccessTokenInfo,
  ActivityDetail,
  ActivitySummary,
  AtlasQuery,
  AtlasSummary,
  DensityData,
  OneDriveStatus,
  PhotoMapData,
  PhotoSummary,
  FusionSettings,
  FusionStatus,
  RouteJob,
  RouteStatus,
  HistogramRow,
  Insights,
  LocationLookup,
  NearbyPlace,
  NearResult,
  ParsedData,
  PlaceAssociation,
  PlaceDetail,
  ReviewAction,
  ReviewState,
  ReviewsOverview,
  TakeoutDriveStatus,
  PlacePatch,
  SearchResult,
  SeriesPoint,
  SourceConnection,
  VisitPlaceResult,
} from '../../entries/Contacts/atlas/types';
import type { Flight } from '../../entries/Contacts/atlas/flights';
import type {
  HomeActionBody,
  HomeActivity,
  HomeDevice,
  HomeHealth,
  HomeHistory,
  HomePrefsDoc,
  HomeStateV2,
} from '../../entries/Contacts/home/types';

/** One ingest batch */
export type AtlasIngest = Omit<ParsedData, 'source'> & {
  source: string;
  importId?: string | null;
  fileName?: string | null;
};
import { logger } from '../../shared/logger';
import type {
  NetDevice,
  NetDeviceChoice,
  NetDeviceDetails,
  NetEvent,
  NetHistory,
  NetLive,
  NetMetric,
  NetSpeedtests,
  NetStability,
  NetSummary,
  NetTimeseries,
} from '../../entries/Contacts/home/network/types';

const API_BASE_URL = process.env.REACT_APP_API_BASE_URL || 'http://localhost:5000/api';

/**
 * API response wrapper from backend
 */
interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
    timestamp: string;
  };
  /** HTTP status of the response (added by the client, not sent by the server) */
  status?: number;
}

/** Header the backend requires on state-changing requests (CSRF, AD-50 rule 7) */
export const ECHO_REQUEST_HEADER = 'X-Echo-Request';

/** Window event raised when an API call reports the Google session has ended */
export const SESSION_EXPIRED_EVENT = 'contacts:session-expired';

/**
 * Error thrown for a failed backend call. The message ends with "[HTTP <status>]"
 * so status-based classification (retryable, 412 conflict) works on the text alone.
 */
export class ApiRequestError extends Error {
  /** HTTP status, 0 when the server could not be reached */
  readonly status: number;

  /** Backend error code, e.g. CONTACT_CONFLICT */
  readonly code: string;

  /** Structured details from the server (e.g. what a merge would lose) */
  readonly details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(status ? `${message} [HTTP ${status}]` : message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Throws ApiRequestError when a response is not a success with data.
 * @param response - Backend response
 * @param fallback - Message when the server sent none
 * @returns The response data
 */
function unwrap<T>(response: ApiResponse<T>, fallback: string): T {
  if (!response.success || response.data === undefined || response.data === null) {
    throw new ApiRequestError(
      response.error?.message || fallback,
      response.status ?? 0,
      response.error?.code || 'UNKNOWN_ERROR',
      response.error?.details,
    );
  }
  return response.data;
}

/**
 * Merge request sent to the backend
 */
/** Activity per email address, from Gmail headers and Calendar */
export interface PersonActivity {
  lastEmailAt?: string | null;
  lastSentAt?: string | null;
  lastReceivedAt?: string | null;
  sentCount: number;
  receivedCount: number;
  /** Emails per month, "yyyy-MM" */
  emailMonths: Record<string, number>;
  lastMeetingAt?: string | null;
  lastMeetingTitle?: string | null;
  nextMeetingAt?: string | null;
  nextMeetingTitle?: string | null;
  /** Past meetings per month, "yyyy-MM" */
  meetingMonths: Record<string, number>;
}

/** Activity snapshot state */
export interface ActivityStatusResponse {
  connected: { gmail: boolean; calendar: boolean; signatures?: boolean };
  status: 'none' | 'running' | 'ready' | 'error';
  progress?: { phase: string; done: number } | null;
  error?: string | null;
  errorCode?: string | null;
  updatedAt?: string | null;
  since?: string | null;
  peopleCount: number;
  /** The name directory (find a person by name in mail/meetings) exists */
  hasDirectory?: boolean;
  /** The scan period in years (AD-47 rule 1) */
  windowYears?: number;
}

/** Emails one way with a Contact, at any date */
export interface MailCount {
  count: number;
  /** Listing stopped at 20,000 */
  capped: boolean;
  first?: string | null;
  last?: string | null;
}

/** One of Google's Other contacts, automated addresses removed (AD-48 rule 2) */
export interface OtherContactEntry {
  resourceName: string;
  /** Null when Gmail stored an address as the name */
  name?: string | null;
  /** Lower-case plain addresses */
  emails: string[];
  phones: string[];
}

/** A read of Other contacts */
export interface OtherContactsRead {
  entries: OtherContactEntry[];
  /** Entries Google returned */
  read: number;
  /** Entries left out because every address was automated */
  automated: number;
  /** The read stopped at 20,000 */
  capped: boolean;
}

/** A Contact's whole history (AD-47 rule 6) */
export interface ContactHistory {
  checkedAt: string;
  mail: 'searched' | 'not_allowed' | 'failed';
  calendar: 'searched' | 'not_allowed' | 'failed';
  /** Why a part failed */
  error?: string | null;
  received?: MailCount | null;
  sent?: MailCount | null;
  meetings?: {
    count: number;
    first?: string | null;
    last?: string | null;
    next?: string | null;
    capped?: boolean;
  } | null;
}

/** Signature reading result for one contact */
export interface SignatureResult {
  /** Details were extracted */
  found: boolean;
  /** Emails read */
  emails: number;
  lastEmailAt?: string;
  details?: import('../../entries/Contacts/assistant/signatures').SignatureDetails | null;
}

/** Someone seen in mail headers or as a meeting guest */
export interface DirectoryMatch {
  email: string;
  names: string[];
  sent: number;
  received: number;
  copiedTogether: number;
  meetings: number;
  lastSeen?: string | null;
  /** Name match strength (suggestions): 3 same name, 2 address spells it, 1 name plus a word */
  score?: number;
}

/** An address found for one contact in the mail (AD-43 rule 7) */
export interface FoundEmail {
  email: string;
  /** Display names seen for it (at most 3) */
  names: string[];
  /** 3 the same name, 2 the address spells it, 1 the name plus a word */
  score: number;
  /** Mails seen with it */
  mails: number;
  lastSeen?: string | null;
  sources: ('directory' | 'mail')[];
}

/** Find-email answer: candidates, and what was searched */
export interface FindEmailResponse {
  candidates: FoundEmail[];
  /** The activity scan's names exist */
  directory: boolean;
  /** The mailbox search */
  mail: 'searched' | 'not_allowed' | 'sign_in' | 'failed';
}

/** A link of a public profile */
export interface ProfileLink {
  label: string;
  url: string;
}

/** A person's public profile on Gravatar (AD-46 rule 3) */
export interface GravatarProfile {
  displayName?: string | null;
  jobTitle?: string | null;
  company?: string | null;
  location?: string | null;
  description?: string | null;
  profileUrl?: string | null;
  verifiedAccounts?: ProfileLink[];
  links?: ProfileLink[];
}

/** The public-profile look-up's state */
export interface ProfilesStatus {
  enabled: boolean;
  checked: number;
  pending: number;
  found: number;
  hourlyLimit: number;
  limitedUntil?: string | null;
  /** Found profiles by email hash (from GET only) */
  profiles?: Record<string, GravatarProfile> | null;
}

/** A recent email thread with a person: who wrote last, and when */
export interface ThreadState {
  threadId: string;
  lastAt: string;
  lastFromMe: boolean;
  counterparts: string[];
  subject?: string | null;
  inInbox: boolean;
  messages: number;
}

/** Activity snapshot with the data */
export interface ActivityResponse extends ActivityStatusResponse {
  people: Record<string, PersonActivity>;
  /** Recent threads, newest first */
  threads?: ThreadState[];
}

/** Gemini content part (only the shapes the assistant uses are typed) */
export interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
  /** An attached file: base64 bytes with its MIME type (validated server-side) */
  inlineData?: { mimeType: string; data: string };
}

/** Gemini message */
export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

/** Gemini generateContent request */
export interface GeminiRequest {
  systemInstruction?: { parts: GeminiPart[] };
  contents: GeminiContent[];
  tools?: unknown[];
  toolConfig?: unknown;
}

/** Gemini generateContent response */
export interface GeminiResponse {
  candidates?: { content?: GeminiContent; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

/** Outcome of a merge */
export interface MergeResult {
  contact: Contact;
  deleted: string[];
  trashLabel?: string | null;
  /**
   * Per merged-away contact, what could not be carried over to the kept one
   * (photo, skills, a different gender); it stays on that contact in Trash
   */
  notCopied?: Record<string, string[]>;
}

export interface MergeRequest {
  /** Contact that is kept */
  primaryResourceName: string;
  /** Etag plus merged groups for the kept contact; null when it needs no change */
  patch: ContactPatch | null;
  /** Contacts folded in and then deleted */
  deleteResourceNames: string[];
  /** Labels to add to the kept contact */
  addLabels: string[];
  /** Move the merged-away contacts to the app's Trash instead of deleting them */
  moveToTrash: boolean;
  /** Contacts whose unmerged data (reported by a previous 409) the user accepted losing */
  acknowledgedResourceNames: string[];
  /** Etags of the contacts to delete as the merge was planned; changed ones are refused */
  deleteEtags: Record<string, string>;
}

/**
 * Contacts list response
 */
interface ContactsResponse {
  contacts: Contact[];
  nextPageToken?: string;
  totalCount: number;
}

/**
 * Authentication status response
 */
interface AuthStatusResponse {
  isAuthenticated: boolean;
  /** True only when the Home module is on and the Owner is admin (Epic 23) */
  homeEnabled?: boolean;
  user?: {
    id: string;
    email: string;
    name: string;
    picture?: string;
  };
}

/**
 * Backend API client for communicating with C# ASP.NET API
 */
export class BackendApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string = API_BASE_URL) {
    this.baseUrl = baseUrl;
  }

  /**
   * Make authenticated API request to backend
   */
  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${endpoint}`;

    const config: RequestInit = {
      ...options,
      credentials: 'include', // Send cookies with request
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
        // Required on every state-changing call (AD-50 rule 7); sent on all of them so
        // no call can forget it. Last, so a caller cannot drop it.
        [ECHO_REQUEST_HEADER]: '1',
      },
    };

    logger.debug(
      {
        context: 'BackendApiClient',
        metadata: { method: config.method || 'GET', url },
      },
      'Making API request',
    );

    try {
      const response = await fetch(url, config);
      // A proxy error page (502/504) is HTML, not JSON; keep the status either way.
      const data = (await response.json().catch(() => ({
        success: false,
        error: {
          code: 'BAD_RESPONSE',
          message: `Unexpected response from server (${response.status})`,
          timestamp: new Date().toISOString(),
        },
      }))) as ApiResponse<T>;
      data.status = response.status;
      // The Google session ended (refresh token expired or revoked). The app
      // listens for this and sends the user to sign in; the status check is
      // excluded because "not signed in" is its normal answer.
      if (response.status === 401 && !endpoint.startsWith('/auth/')) {
        window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
      }

      if (!response.ok) {
        logger.error(
          {
            context: 'BackendApiClient',
            metadata: {
              status: response.status,
              statusText: response.statusText,
              error: data.error,
            },
          },
          'API request failed',
        );

        // Return error response
        return data as ApiResponse<T>;
      }

      logger.debug(
        {
          context: 'BackendApiClient',
          metadata: { url, success: data.success },
        },
        'API request successful',
      );

      return data as ApiResponse<T>;
    } catch (error) {
      logger.error(
        {
          context: 'BackendApiClient',
          metadata: { url, error },
        },
        'Network error during API request',
      );

      throw error;
    }
  }

  // ===================================
  // Authentication Methods
  // ===================================

  /**
   * Redirect to backend OAuth login
   */
  login(): void {
    logger.info({ context: 'BackendApiClient' }, 'Redirecting to backend OAuth login');

    window.location.href = `${this.baseUrl}/auth/login`;
  }

  /**
   * Logout from backend
   */
  async logout(): Promise<void> {
    logger.info({ context: 'BackendApiClient' }, 'Logging out');

    const response = await this.request('/auth/logout', {
      method: 'POST',
    });

    if (!response.success) {
      throw new Error(response.error?.message || 'Logout failed');
    }
  }

  /**
   * Check authentication status
   */
  async getAuthStatus(): Promise<AuthStatusResponse> {
    logger.info({ context: 'BackendApiClient/getAuthStatus' }, 'Checking authentication status');

    const response = await this.request<AuthStatusResponse>('/auth/status');

    logger.info(
      {
        context: 'BackendApiClient/getAuthStatus',
        metadata: {
          success: response.success,
          isAuthenticated: response.data?.isAuthenticated,
          hasUser: !!response.data?.user,
        },
      },
      'Auth status response received',
    );

    if (!response.success || !response.data) {
      throw new Error(response.error?.message || 'Failed to get auth status');
    }

    return response.data;
  }

  /**
   * Refresh access token
   */
  async refreshToken(): Promise<void> {
    logger.debug({ context: 'BackendApiClient' }, 'Refreshing access token');

    const response = await this.request('/auth/refresh', {
      method: 'POST',
    });

    if (!response.success) {
      throw new Error(response.error?.message || 'Token refresh failed');
    }
  }

  // ===================================
  // Contacts Methods
  // ===================================

  /**
   * Fetch all contacts with pagination
   */
  async fetchContacts(
    pageSize: number = 1000,
    pageToken?: string,
  ): Promise<{ contacts: Contact[]; nextPageToken?: string }> {
    logger.info(
      {
        context: 'BackendApiClient',
        metadata: { pageSize, hasPageToken: !!pageToken },
      },
      'Fetching contacts',
    );

    const params = new URLSearchParams({
      pageSize: pageSize.toString(),
    });

    if (pageToken) {
      params.append('pageToken', pageToken);
    }

    const response = await this.request<ContactsResponse>(`/contacts?${params.toString()}`);
    const data = unwrap(response, 'Failed to fetch contacts');

    logger.info(
      {
        context: 'BackendApiClient',
        metadata: { count: data.contacts.length },
      },
      'Contacts fetched successfully',
    );

    return {
      contacts: data.contacts,
      nextPageToken: data.nextPageToken,
    };
  }

  /**
   * Fetch the user's contact groups (labels)
   */
  async fetchContactGroups(): Promise<ContactGroup[]> {
    const response = await this.request<ContactGroup[]>('/contacts/groups');
    return unwrap(response, 'Failed to fetch labels');
  }

  /**
   * Get a single contact by resource name
   */
  async getContact(resourceName: string): Promise<Contact> {
    logger.info(
      {
        context: 'BackendApiClient',
        metadata: { resourceName },
      },
      'Fetching contact',
    );

    const response = await this.request<Contact>(`/contacts/${encodeURIComponent(resourceName)}`);
    return unwrap(response, 'Failed to fetch contact');
  }

  /**
   * Update a contact. Only the groups present in the patch are written; the
   * etag must be the one the contact was last read with.
   * @param resourceName - Contact resource name (e.g., "people/c123")
   * @param patch - Etag plus the changed field groups
   * @returns The full updated contact with its new etag
   */
  async updateContact(resourceName: string, patch: ContactPatch): Promise<Contact> {
    logger.info(
      {
        context: 'BackendApiClient',
        metadata: { resourceName, fields: Object.keys(patch).filter((k) => k !== 'etag') },
      },
      'Updating contact',
    );

    const response = await this.request<Contact>(`/contacts/${encodeURIComponent(resourceName)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    const contact = unwrap(response, 'Failed to update contact');

    logger.info(
      {
        context: 'BackendApiClient',
        metadata: { resourceName },
      },
      'Contact updated successfully',
    );

    return contact;
  }

  /**
   * Delete contacts (one request per 500)
   * @param resourceNames - Contacts to delete
   * @returns Number deleted
   */
  async deleteContacts(resourceNames: string[]): Promise<number> {
    logger.warn(
      { context: 'BackendApiClient', metadata: { count: resourceNames.length } },
      'Deleting contacts',
    );
    let deleted = 0;
    for (let i = 0; i < resourceNames.length; i += 500) {
      const response = await this.request<{ deleted: number }>('/contacts/batch-delete', {
        method: 'POST',
        body: JSON.stringify({ resourceNames: resourceNames.slice(i, i + 500) }),
      });
      deleted += unwrap(response, 'Failed to delete contacts').deleted;
    }
    return deleted;
  }

  /**
   * Move contacts to the app's Trash label, or back out of it
   * @param resourceNames - Contacts (sent 1000 per request)
   * @param restore - True to take them out of Trash
   * @returns The Trash label's resource name
   */
  async trashContacts(resourceNames: string[], restore = false): Promise<string> {
    let label = '';
    for (let i = 0; i < resourceNames.length; i += 1000) {
      const response = await this.request<{ trashLabel: string }>(
        `/contacts/trash${restore ? '?restore=true' : ''}`,
        {
          method: 'POST',
          body: JSON.stringify({ resourceNames: resourceNames.slice(i, i + 1000) }),
        },
      );
      label = unwrap(
        response,
        restore ? 'Failed to restore contacts' : 'Failed to move contacts to Trash',
      ).trashLabel;
    }
    return label;
  }

  /**
   * Merge contacts: the server saves the kept contact, then deletes the others.
   * Throws ApiRequestError with code MERGE_WOULD_LOSE_DATA (409) and details
   * { resourceName: fieldNames[] } when deleting would lose data the app does
   * not merge and acknowledgeDataLoss is false.
   * @param request - Merge request
   * @returns The kept contact and the deleted names
   */
  async mergeContacts(request: MergeRequest): Promise<MergeResult> {
    logger.warn(
      {
        context: 'BackendApiClient',
        metadata: {
          primary: request.primaryResourceName,
          deleting: request.deleteResourceNames.length,
        },
      },
      'Merging contacts',
    );
    const response = await this.request<MergeResult>('/contacts/merge', {
      method: 'POST',
      body: JSON.stringify(request),
    });
    return unwrap(response, 'Failed to merge contacts');
  }

  // ===================================
  // Contacts: create and labels (assistant)
  // ===================================

  /**
   * Create a contact
   * @param contact - Field groups of the new contact
   * @returns The created contact
   */
  async createContact(contact: ContactPatch): Promise<Contact> {
    const response = await this.request<Contact>('/contacts', {
      method: 'POST',
      body: JSON.stringify(contact),
    });
    return unwrap(response, 'Failed to create contact');
  }

  /**
   * Add contacts to a label and/or remove them from it
   * @param request - Label (by name, created when missing, or resource name) and members
   * @returns The label's resource name (null when nothing changed)
   */
  async modifyLabel(request: {
    labelName?: string;
    labelResourceName?: string;
    add?: string[];
    remove?: string[];
  }): Promise<string | null> {
    const response = await this.request<{ label: string | null }>('/contacts/labels', {
      method: 'POST',
      body: JSON.stringify(request),
    });
    return unwrap(response, 'Failed to update the label').label;
  }

  /** Whether the public-profile look-up is on, its progress and the profiles found */
  async profiles(): Promise<ProfilesStatus> {
    return unwrap(await this.request<ProfilesStatus>('/profiles'), 'Failed to read profiles');
  }

  /** Turns the public-profile look-up on (AD-46 rule 3) */
  async enableProfiles(): Promise<ProfilesStatus> {
    return unwrap(
      await this.request<ProfilesStatus>('/profiles/enable', { method: 'POST' }),
      'Failed to turn on the look-up',
    );
  }

  /** Turns it off and deletes what was found */
  async forgetProfiles(): Promise<ProfilesStatus> {
    return unwrap(
      await this.request<ProfilesStatus>('/profiles', { method: 'DELETE' }),
      'Failed to forget the profiles',
    );
  }

  /** Sends the contacts' email hashes; the server queues the ones not checked lately */
  async sendProfileHashes(hashes: string[], complete = false): Promise<ProfilesStatus> {
    return unwrap(
      await this.request<ProfilesStatus>('/profiles/hashes', {
        method: 'POST',
        body: JSON.stringify({ hashes, complete }),
      }),
      'Failed to send the addresses',
    );
  }

  /** The links in the signatures of a contact's last 3 emails (T2) */
  async signatureLinks(
    emails: string[],
  ): Promise<{ matched: number; emails: number; urls: string[] }> {
    return unwrap(
      await this.request<{ matched: number; emails: number; urls: string[] }>(
        '/profiles/signatures',
        {
          method: 'POST',
          body: JSON.stringify({ emails }),
        },
      ),
      'Failed to read the signatures',
    );
  }

  /** The members of the starred group and of every user label (AD-44 rule 3) */
  async groupMembers(): Promise<Record<string, string[]>> {
    return unwrap(
      await this.request<{ members: Record<string, string[]> }>('/contacts/groups/members'),
      'Failed to read the labels',
    ).members;
  }

  /** Creates a user label (AD-45 rule 1) */
  async createLabel(name: string): Promise<ContactGroup> {
    return unwrap(
      await this.request<ContactGroup>('/contacts/groups', {
        method: 'POST',
        body: JSON.stringify({ name }),
      }),
      'Failed to create the label',
    );
  }

  /** Renames a user label */
  async renameLabel(resourceName: string, name: string): Promise<void> {
    unwrap(
      await this.request<object>(
        `/contacts/groups/${resourceName.replace(/^contactGroups\//, '')}`,
        {
          method: 'PUT',
          body: JSON.stringify({ name }),
        },
      ),
      'Failed to rename the label',
    );
  }

  /** Deletes a user label, never its contacts */
  async deleteLabel(resourceName: string): Promise<void> {
    unwrap(
      await this.request<object>(
        `/contacts/groups/${resourceName.replace(/^contactGroups\//, '')}`,
        {
          method: 'DELETE',
        },
      ),
      'Failed to delete the label',
    );
  }

  // ===================================
  // Home (Home Assistant devices, activity, health; Epic 23)
  // ===================================

  /**
   * Rooms, devices with their entities and allowed actions, and whole-home data (API v2).
   * @param includeHidden - Also list the devices the Owner hid, so they can be shown again
   */
  async homeState(includeHidden = false): Promise<HomeStateV2> {
    return unwrap(
      await this.request<HomeStateV2>(
        `/home/v2/state${includeHidden ? '?includeHidden=true' : ''}`,
      ),
      'Home state failed',
    );
  }

  /** What happened in the last `hours` hours, newest first (v1 feed, unchanged) */
  async homeActivity(hours = 24): Promise<HomeActivity> {
    const h = Math.min(168, Math.max(1, Math.trunc(hours)));
    return unwrap(
      await this.request<HomeActivity>(`/home/activity?hours=${h}`),
      'Home activity failed',
    );
  }

  /** Home Assistant reachability, version, last backup and whether it refused Echo's token (v1) */
  async homeHealth(): Promise<HomeHealth> {
    return unwrap(await this.request<HomeHealth>('/home/health'), 'Home health failed');
  }

  /**
   * Runs one allowed action on an entity; resolves to the device as re-read after it.
   * @param entityId - Home Assistant entity id (encoded here)
   * @param action - Action name, e.g. turn_on_with_timer
   * @param body - Action parameters; the server rejects unknown fields
   */
  async homeAction(
    entityId: string,
    action: string,
    body: HomeActionBody = {},
  ): Promise<HomeDevice> {
    return unwrap(
      await this.request<HomeDevice>(
        `/home/v2/entities/${encodeURIComponent(entityId)}/actions/${encodeURIComponent(action)}`,
        { method: 'POST', body: JSON.stringify(body) },
      ),
      'Home action failed',
    );
  }

  /**
   * A downsampled series of one entity, for a sparkline.
   * @param entityId - Home Assistant entity id (encoded here)
   * @param hours - 1 to 48
   */
  async homeHistory(entityId: string, hours = 24): Promise<HomeHistory> {
    const h = Math.min(48, Math.max(1, Math.trunc(hours)));
    return unwrap(
      await this.request<HomeHistory>(
        `/home/v2/history/${encodeURIComponent(entityId)}?hours=${h}`,
      ),
      'Home history failed',
    );
  }

  /** The Owner's choices (names, rooms, hidden, order, control, merge groups) */
  async homeGetPrefs(): Promise<HomePrefsDoc> {
    return unwrap(await this.request<HomePrefsDoc>('/home/v2/prefs'), 'Home choices failed');
  }

  /** Replaces the Owner's choices; resolves to the document as stored */
  async homePutPrefs(doc: HomePrefsDoc): Promise<HomePrefsDoc> {
    return unwrap(
      await this.request<HomePrefsDoc>('/home/v2/prefs', {
        method: 'PUT',
        body: JSON.stringify(doc),
      }),
      'Saving the Home choices failed',
    );
  }

  /**
   * Address of an entity's artwork, only for the paths the server itself hands out.
   * @param picture - `Entity.picture` as /state returned it
   * @param version - Changes when the artwork may have changed (the entity's last change)
   * @returns Absolute address, or null when the path is not an image path of the v2 API
   */
  homeImageUrl(picture: string | null | undefined, version?: string | null): string | null {
    if (!picture || !/^\/api\/home\/v2\/entities\/[A-Za-z0-9_.%-]+\/image$/.test(picture)) {
      return null;
    }
    const origin = new URL(this.baseUrl, window.location.origin).origin;
    return `${origin}${picture}${version ? `?v=${encodeURIComponent(version)}` : ''}`;
  }

  /** Address of the live Server-Sent Events stream, for EventSource */
  homeLiveUrl(): string {
    return `${this.baseUrl}/home/v2/live`;
  }

  // ===================================
  // Home network (read-only view of the monitor, /api/home/network)
  // ===================================

  /** GET one network endpoint; a failure is an ApiRequestError with the HTTP status */
  private async network<T>(path: string, options?: RequestInit): Promise<T> {
    return unwrap(
      await this.request<T>(`/home/network/${path}`, options),
      'Network request failed',
    );
  }

  /** The fast payload, for polling every few seconds */
  homeNetworkLive(): Promise<NetLive> {
    return this.network<NetLive>('live');
  }

  /** Internet, devices and alerts overview */
  homeNetworkSummary(): Promise<NetSummary> {
    return this.network<NetSummary>('summary');
  }

  /** Uptime, outages and round trip percentiles of the last `hours` hours (1 to 168) */
  homeNetworkStability(hours: number): Promise<NetStability> {
    return this.network<NetStability>(`stability?hours=${Math.trunc(hours)}`);
  }

  /** Every known device */
  homeNetworkDevices(): Promise<NetDevice[]> {
    return this.network<NetDevice[]>('devices');
  }

  /**
   * Presence segments of one device.
   * @param mac - Lower-case, colon separated
   * @param days - 1 to 30
   */
  homeNetworkHistory(mac: string, days: number): Promise<NetHistory> {
    return this.network<NetHistory>(
      `devices/${encodeURIComponent(mac)}/history?days=${Math.trunc(days)}`,
    );
  }

  /** Recent events, newest first */
  homeNetworkEvents(limit = 50, since?: string): Promise<NetEvent[]> {
    const after = since ? `&since=${encodeURIComponent(since)}` : '';
    return this.network<NetEvent[]>(`events?limit=${Math.trunc(limit)}${after}`);
  }

  /** Ports, services and protocols of one device */
  homeNetworkDetails(mac: string): Promise<NetDeviceDetails> {
    return this.network<NetDeviceDetails>(`devices/${encodeURIComponent(mac)}/details`);
  }

  /** Saves the Owner's name, type and tags of a device; empty values go back to what was detected */
  homeNetworkSaveDevice(mac: string, choice: NetDeviceChoice): Promise<NetDeviceChoice> {
    return this.network<NetDeviceChoice>(`devices/${encodeURIComponent(mac)}`, {
      method: 'PUT',
      body: JSON.stringify(choice),
    });
  }

  /**
   * Clears alerts.
   * @param scope - 'event' for this one, 'through' for it and everything older
   * @param event - The event, by number and time
   */
  homeNetworkClear(
    scope: 'event' | 'through',
    event: Pick<NetEvent, 'id' | 'at'>,
  ): Promise<{ cleared: boolean }> {
    return this.network<{ cleared: boolean }>('alerts/clear', {
      method: 'POST',
      body: JSON.stringify({ [scope]: { id: event.id, at: event.at } }),
    });
  }

  /** Brings every cleared alert back */
  homeNetworkRestore(): Promise<{ cleared: boolean }> {
    return this.network<{ cleared: boolean }>('alerts/cleared', { method: 'DELETE' });
  }

  /** Speed tests of the last `hours` hours (1 to 720), oldest first */
  homeNetworkSpeedtests(hours: number): Promise<NetSpeedtests> {
    return this.network<NetSpeedtests>(`speedtests?hours=${Math.trunc(hours)}`);
  }

  /** 5-minute buckets of one metric over the last `hours` hours */
  homeNetworkTimeseries(metric: NetMetric, hours: number): Promise<NetTimeseries> {
    return this.network<NetTimeseries>(`timeseries?metric=${metric}&hours=${Math.trunc(hours)}`);
  }

  // ===================================
  // Atlas (activities, places, visits, health)
  // ===================================

  /** Whether Atlas is configured and its database ready */
  async atlasStatus(): Promise<{ configured: boolean; ready: boolean }> {
    return unwrap(
      await this.request<{ configured: boolean; ready: boolean }>('/atlas/status'),
      'Atlas status failed',
    );
  }

  /** Adds or updates one batch of imported items */
  async atlasIngest(batch: AtlasIngest): Promise<{
    importId: string;
    activities: number;
    places: number;
    visits: number;
    healthSamples: number;
  }> {
    return unwrap(
      await this.request<{
        importId: string;
        activities: number;
        places: number;
        visits: number;
        healthSamples: number;
      }>('/atlas/ingest', { method: 'POST', body: JSON.stringify(batch) }),
      'Import failed',
    );
  }

  /** Activities and visits by time, area, type and text */
  async atlasSearch(query: AtlasQuery): Promise<SearchResult> {
    return unwrap(
      await this.request<SearchResult>('/atlas/search', {
        method: 'POST',
        body: JSON.stringify(query),
      }),
      'Search failed',
    );
  }

  /** Counts per time bucket (timeline) */
  async atlasHistogram(
    from: string,
    to: string,
    bucket: string,
    timeZone?: string,
    filter?: AtlasQuery,
  ): Promise<HistogramRow[]> {
    // With the map's filters (area, types, text) the counts match the map
    return unwrap(
      await this.request<HistogramRow[]>('/atlas/histogram', {
        method: 'POST',
        body: JSON.stringify({ from, to, bucket, tz: timeZone, filter }),
      }),
      'Timeline failed',
    );
  }

  /**
   * Insights for a query: totals, trends, places, records and proposals.
   * @param query - The same filters as the search (the limit is ignored)
   * @param timeZone - IANA zone for weekdays and hours (default UTC)
   * @returns Insights
   */
  async atlasInsights(query: AtlasQuery, timeZone?: string): Promise<Insights> {
    return unwrap(
      await this.request<Insights>('/atlas/insights', {
        method: 'POST',
        body: JSON.stringify({ query, tz: timeZone }),
      }),
      'Insights failed',
    );
  }

  /** Totals and imports */
  async atlasSummary(): Promise<AtlasSummary> {
    return unwrap(await this.request<AtlasSummary>('/atlas/summary'), 'Summary failed');
  }

  /** An activity with its track and heart rate */
  async atlasActivity(id: string, maxPoints = 2000): Promise<ActivityDetail> {
    return unwrap(
      await this.request<ActivityDetail>(`/atlas/activities/${id}?maxPoints=${maxPoints}`),
      'Activity failed',
    );
  }

  /** Changes an activity */
  async atlasUpdateActivity(
    id: string,
    patch: { name?: string; type?: string; notes?: string },
  ): Promise<ActivitySummary> {
    return unwrap(
      await this.request<ActivitySummary>(`/atlas/activities/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
      'Saving the activity failed',
    );
  }

  /** Deletes an activity */
  async atlasDeleteActivity(id: string): Promise<void> {
    unwrap(
      await this.request<unknown>(`/atlas/activities/${id}`, { method: 'DELETE' }),
      'Deleting the activity failed',
    );
  }

  /**
   * Splits a source record off a fused activity (remembered: never merged again automatically).
   * @param id - The fused activity's id
   * @param memberId - The member (source record) to split off
   * @returns The fused activity after the split
   */
  async atlasSplit(id: string, memberId: string): Promise<ActivityDetail> {
    return unwrap(
      await this.request<ActivityDetail>(`/atlas/activities/${id}/split`, {
        method: 'POST',
        body: JSON.stringify({ memberId }),
      }),
      'Splitting the activity failed',
    );
  }

  /**
   * Merges two activities into one (remembered: always together).
   * @param id - The activity to merge into
   * @param otherId - The activity to merge with it
   * @returns The merged activity
   */
  async atlasMerge(id: string, otherId: string): Promise<ActivityDetail> {
    return unwrap(
      await this.request<ActivityDetail>(`/atlas/activities/${id}/merge`, {
        method: 'POST',
        body: JSON.stringify({ otherId }),
      }),
      'Merging the activities failed',
    );
  }

  /**
   * Queues a full re-fusion (the background fusion service runs it).
   * @returns The fusion service's status; poll atlasFusionStatus until it is idle
   */
  async atlasFuse(): Promise<FusionStatus> {
    return unwrap(
      await this.request<FusionStatus>('/atlas/fuse', { method: 'POST' }),
      'Re-fusing failed',
    );
  }

  /** The owner's fusion settings (or the defaults) */
  async atlasFusionSettings(): Promise<FusionSettings> {
    return unwrap(
      await this.request<FusionSettings>('/atlas/fusion/settings'),
      'Loading the fusion settings failed',
    );
  }

  /**
   * Saves the fusion settings and queues a full re-fusion.
   * @param settings - Match threshold and each source's tolerances (the server clamps them)
   * @returns The saved settings
   */
  async atlasSaveFusionSettings(settings: FusionSettings): Promise<FusionSettings> {
    return unwrap(
      await this.request<FusionSettings>('/atlas/fusion/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
      }),
      'Saving the fusion settings failed',
    );
  }

  /**
   * Restores the default fusion settings and queues a full re-fusion.
   * @returns The default settings
   */
  async atlasResetFusionSettings(): Promise<FusionSettings> {
    return unwrap(
      await this.request<FusionSettings>('/atlas/fusion/settings', { method: 'DELETE' }),
      'Resetting the fusion settings failed',
    );
  }

  /** State of the background fusion service (queued windows, running, last result) */
  async atlasFusionStatus(): Promise<FusionStatus> {
    return unwrap(
      await this.request<FusionStatus>('/atlas/fusion/status'),
      'Loading the fusion status failed',
    );
  }

  // ===================================
  // Routes (route quality and road matching)
  // ===================================

  /** What the route service is doing; { available: false } when it is down or off */
  async routesStatus(): Promise<RouteStatus> {
    return unwrap(await this.request<RouteStatus>('/routes/status'), 'Route status failed');
  }

  /**
   * Queues matching ("Fix this route"): interactive for a few records, ahead of the backfill.
   * Throws ApiRequestError ROUTES_UNAVAILABLE (503) when the service is down or off.
   * @param activityIds - The records to match (the activity's drawn records)
   * @returns The job to poll with routesJob
   */
  async routesImprove(activityIds: string[]): Promise<{ jobId: string }> {
    return unwrap(
      await this.request<{ jobId: string }>('/routes/improve', {
        method: 'POST',
        body: JSON.stringify({ activityIds, force: true }),
      }),
      'Queueing the route failed',
    );
  }

  /**
   * Rebuilds an activity's route on demand (AD-38): from similar drives, or through points
   * marked on the map. The job's result is a suggestion (routesApply uses it).
   * @param activityId - The activity
   * @param method - similar or waypoints
   * @param waypoints - waypoints only: [lat, lon] in the order marked
   * @returns The job to poll with routesJob
   */
  async routesRebuild(
    activityId: string,
    method: 'similar' | 'waypoints',
    waypoints?: [number, number][],
  ): Promise<{ jobId: string }> {
    return unwrap(
      await this.request<{ jobId: string }>(`/routes/activities/${activityId}/rebuild`, {
        method: 'POST',
        body: JSON.stringify({ method, waypoints }),
      }),
      'Queueing the rebuild failed',
    );
  }

  /**
   * Uses a rebuild's suggestion as the activity's route (and keeps it shown).
   * @param activityId - The activity
   * @param jobId - The rebuild job
   */
  async routesApply(activityId: string, jobId: string): Promise<void> {
    unwrap(
      await this.request<unknown>(`/routes/activities/${activityId}/apply`, {
        method: 'POST',
        body: JSON.stringify({ jobId }),
      }),
      'Using the rebuilt route failed',
    );
  }

  /**
   * Clears the points marked for an activity's route; it is then matched again as usual.
   * @param activityId - The activity
   */
  async routesClearWaypoints(activityId: string): Promise<void> {
    unwrap(
      await this.request<unknown>(`/routes/activities/${activityId}/waypoints`, {
        method: 'DELETE',
      }),
      'Clearing the marked points failed',
    );
  }

  /** A route job's progress */
  async routesJob(id: string): Promise<RouteJob> {
    return unwrap(await this.request<RouteJob>(`/routes/jobs/${id}`), 'Route job failed');
  }

  /**
   * Keeps the recorded line ("reject"), remembered across re-matching and re-imports.
   * @param activityId - The activity
   * @param kind - reject (or accept)
   */
  async routesDecide(activityId: string, kind: 'reject' | 'accept' = 'reject'): Promise<void> {
    unwrap(
      await this.request<unknown>(`/routes/activities/${activityId}/decision`, {
        method: 'PUT',
        body: JSON.stringify({ kind }),
      }),
      'Saving the route choice failed',
    );
  }

  /** Forgets the route choice ("Try again" does this before matching again) */
  async routesClearDecision(activityId: string): Promise<void> {
    unwrap(
      await this.request<unknown>(`/routes/activities/${activityId}/decision`, {
        method: 'DELETE',
      }),
      'Clearing the route choice failed',
    );
  }

  /** Connected accounts (empty when nothing is connected) */
  async atlasConnections(): Promise<SourceConnection[]> {
    return unwrap(
      await this.request<SourceConnection[]>('/atlas/connections'),
      'Loading the connections failed',
    );
  }

  /**
   * Connects Sports Tracker and starts the first sync (in the background).
   * Throws ApiRequestError with code SPORTS_TRACKER_LOGIN_REFUSED when Sports Tracker
   * refuses the sign-in, or SPORTS_TRACKER_KEY_INVALID when the session key does not work.
   * @param credentials - Username and password (used once, never stored) or a session key
   * @returns The connection (status syncing)
   */
  async atlasConnectSportsTracker(credentials: {
    username?: string;
    password?: string;
    sessionKey?: string;
  }): Promise<SourceConnection> {
    return unwrap(
      await this.request<SourceConnection>('/atlas/connections/sports-tracker', {
        method: 'POST',
        body: JSON.stringify(credentials),
      }),
      'Connecting Sports Tracker failed',
    );
  }

  /**
   * Syncs Sports Tracker again with the stored session key.
   * Throws ApiRequestError with code SPORTS_TRACKER_KEY_EXPIRED when the key has expired.
   * @returns The connection (status syncing)
   */
  async atlasSyncSportsTracker(): Promise<SourceConnection> {
    return unwrap(
      await this.request<SourceConnection>('/atlas/connections/sports-tracker/sync', {
        method: 'POST',
      }),
      'Syncing Sports Tracker failed',
    );
  }

  /** Forgets the Sports Tracker session key (imported data stays) */
  async atlasDisconnectSportsTracker(): Promise<void> {
    unwrap(
      await this.request<{ removed: boolean }>('/atlas/connections/sports-tracker', {
        method: 'DELETE',
      }),
      'Disconnecting Sports Tracker failed',
    );
  }

  /** Health values in a range */
  async atlasHealth(
    type: string,
    from: string,
    to: string,
    maxPoints = 1500,
  ): Promise<SeriesPoint[]> {
    return unwrap(
      await this.request<SeriesPoint[]>(
        `/atlas/health?type=${encodeURIComponent(type)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&maxPoints=${maxPoints}`,
      ),
      'Health data failed',
    );
  }

  /** Visits and activities near a point */
  async atlasNear(
    lat: number,
    lon: number,
    radiusM: number,
    from?: string,
    to?: string,
  ): Promise<NearResult> {
    const range = `${from ? `&from=${encodeURIComponent(from)}` : ''}${to ? `&to=${encodeURIComponent(to)}` : ''}`;
    return unwrap(
      await this.request<NearResult>(
        `/atlas/near?lat=${lat}&lon=${lon}&radiusM=${radiusM}${range}`,
      ),
      'Search failed',
    );
  }

  /**
   * A place with what is known about it and its visit statistics.
   * @param id - Place id
   * @returns The place
   */
  async atlasPlace(id: string): Promise<PlaceDetail> {
    return unwrap(
      await this.request<PlaceDetail>(`/atlas/places/${encodeURIComponent(id)}`),
      'Loading the place failed',
    );
  }

  /**
   * Changes a place (every visit to it shows the change).
   * @param id - Place id
   * @param patch - Fields to change; "" clears linkedRef, website, phone, openingHours
   */
  async atlasUpdatePlace(id: string, patch: PlacePatch): Promise<void> {
    unwrap(
      await this.request<unknown>(`/atlas/places/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
      'Saving the place failed',
    );
  }

  /**
   * What is at a point: the street address and named places around it (OpenStreetMap).
   * Can take a few seconds; a failing source gives partial results with errors.
   * @param lat - Latitude
   * @param lon - Longitude
   * @param radius - Search radius in meters (20–300, server default 80)
   * @returns The address and the candidates, nearest first
   */
  async atlasLookup(lat: number, lon: number, radius?: number): Promise<LocationLookup> {
    const r =
      typeof radius === 'number' && Number.isFinite(radius) ? `&radius=${Math.round(radius)}` : '';
    return unwrap(
      await this.request<LocationLookup>(`/atlas/lookup?lat=${lat}&lon=${lon}${r}`),
      'Looking up the location failed',
    );
  }

  /**
   * Names a visit's place or associates it with a real-world location. A visit without a
   * place gets a new place at its position; the place keeps its own coordinates.
   * @param visitId - Visit id
   * @param body - Name (required), address, category and the candidate's ref and details
   * @returns The visit and its place after the change
   */
  async atlasAssociateVisitPlace(
    visitId: string,
    body: PlaceAssociation,
  ): Promise<VisitPlaceResult> {
    const r = unwrap(
      await this.request<VisitPlaceResult>(`/atlas/visits/${encodeURIComponent(visitId)}/place`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
      'Saving the place failed',
    );
    // Older servers do not propagate the identity to nearby places
    return { ...r, applied: r.applied ?? [], suggested: r.suggested ?? [] };
  }

  /**
   * Accepts a place's automatic identity (it becomes the user's).
   * @param id - Place id
   * @returns The place after the change
   */
  async atlasConfirmPlace(id: string): Promise<PlaceDetail> {
    return unwrap(
      await this.request<PlaceDetail>(`/atlas/places/${encodeURIComponent(id)}/confirm`, {
        method: 'POST',
      }),
      'Confirming the place failed',
    );
  }

  /**
   * Gives nearby places the identity of a place (name, address, category, link, details).
   * @param id - The identified place
   * @param placeIds - The places to give its identity
   * @returns The places that got it
   */
  async atlasApplyIdentity(id: string, placeIds: string[]): Promise<NearbyPlace[]> {
    const r = unwrap(
      await this.request<{ applied: NearbyPlace[] }>(
        `/atlas/places/${encodeURIComponent(id)}/apply-to`,
        { method: 'POST', body: JSON.stringify({ placeIds }) },
      ),
      'Naming the nearby places failed',
    );
    return r.applied ?? [];
  }

  /**
   * Every track and visit matching a query, light enough to draw at once (density map).
   * @param query - The same filters as the search
   * @returns Simplified tracks (newest first) and visits with their hours
   */
  async atlasDensity(query: AtlasQuery, signal?: AbortSignal): Promise<DensityData> {
    return unwrap(
      await this.request<DensityData>('/atlas/density', {
        method: 'POST',
        body: JSON.stringify(query),
        signal,
      }),
      'Loading the density map failed',
    );
  }

  /** The OneDrive connection and how many photos are known */
  async atlasOneDrive(): Promise<OneDriveStatus> {
    return unwrap(
      await this.request<OneDriveStatus>('/atlas/connections/onedrive'),
      'Loading the OneDrive connection failed',
    );
  }

  /**
   * Starts connecting OneDrive: the browser goes to Microsoft's sign-in and comes back
   * to /atlas?onedrive=connected (or ?onedrive=error&reason=…).
   */
  async atlasConnectOneDrive(): Promise<void> {
    const { url } = unwrap(
      await this.request<{ url: string }>('/atlas/connections/onedrive/start', { method: 'POST' }),
      'Connecting OneDrive failed',
    );
    window.location.href = url;
  }

  /** Syncs OneDrive again (what changed since the last sync) */
  async atlasSyncOneDrive(): Promise<OneDriveStatus> {
    return unwrap(
      await this.request<OneDriveStatus>('/atlas/connections/onedrive/sync', { method: 'POST' }),
      'Syncing OneDrive failed',
    );
  }

  /** Disconnects OneDrive and forgets its photos' details (the photos stay in OneDrive) */
  async atlasDisconnectOneDrive(): Promise<void> {
    unwrap(
      await this.request<{ removed: boolean }>('/atlas/connections/onedrive', { method: 'DELETE' }),
      'Disconnecting OneDrive failed',
    );
  }

  /** Photos taken during an activity, in time order */
  async atlasActivityPhotos(id: string): Promise<PhotoSummary[]> {
    return unwrap(
      await this.request<PhotoSummary[]>(`/atlas/activities/${id}/photos`),
      'Loading the photos failed',
    );
  }

  /** Photos taken during visits to a place, newest first */
  async atlasVisitPhotos(id: string): Promise<PhotoSummary[]> {
    return unwrap(
      await this.request<PhotoSummary[]>(`/atlas/visits/${id}/photos`),
      'Loading the photos failed',
    );
  }

  /**
   * The Owner's settings document of a kind (AD-41): an empty object when none was saved.
   * @param kind - ui
   */
  async settings(kind: 'ui' | 'segments'): Promise<{ json: unknown; updatedAt: string | null }> {
    return unwrap(
      await this.request<{ json: unknown; updatedAt: string | null }>(`/settings/${kind}`),
      'Loading the settings failed',
    );
  }

  /**
   * Saves the Owner's settings document of a kind.
   * @param kind - ui
   * @param json - The document
   * @param keepalive - Sent even if the page closes meanwhile
   */
  async saveSettings(kind: 'ui' | 'segments', json: unknown, keepalive = false): Promise<void> {
    unwrap(
      await this.request<unknown>(`/settings/${kind}`, {
        method: 'PUT',
        body: JSON.stringify(json),
        keepalive,
      }),
      'Saving the settings failed',
    );
  }

  /**
   * Forgets the Owner's settings document of a kind (the defaults apply).
   * @param kind - ui
   * @param keepalive - Sent even if the page closes meanwhile
   */
  async resetSettings(kind: 'ui' | 'segments', keepalive = false): Promise<void> {
    unwrap(
      await this.request<unknown>(`/settings/${kind}`, { method: 'DELETE', keepalive }),
      'Resetting the settings failed',
    );
  }

  /** The Google Drive connection for scheduled Takeout exports (AD-40) */
  async atlasTakeoutDrive(): Promise<TakeoutDriveStatus> {
    return unwrap(
      await this.request<TakeoutDriveStatus>('/atlas/connections/google-drive'),
      'Loading the Google Drive connection failed',
    );
  }

  /** Connects Google Drive (the sign-in must allow it) and checks it */
  async atlasTakeoutDriveConnect(): Promise<TakeoutDriveStatus> {
    return unwrap(
      await this.request<TakeoutDriveStatus>('/atlas/connections/google-drive', { method: 'POST' }),
      'Connecting Google Drive failed',
    );
  }

  /** Checks Google Drive for new Takeout exports now */
  async atlasTakeoutDriveSync(): Promise<TakeoutDriveStatus> {
    return unwrap(
      await this.request<TakeoutDriveStatus>('/atlas/connections/google-drive/sync', {
        method: 'POST',
      }),
      'Checking Google Drive failed',
    );
  }

  /** Stops checking Google Drive (the imported reviews stay) */
  async atlasTakeoutDriveDisconnect(): Promise<void> {
    unwrap(
      await this.request<unknown>('/atlas/connections/google-drive', { method: 'DELETE' }),
      'Disconnecting Google Drive failed',
    );
  }

  /** Signs in to Google again, allowing Echo to read Drive (comes back to /atlas?connected=takeout) */
  connectTakeoutDrive(): void {
    window.location.href = `${this.baseUrl}/auth/login?takeout=true`;
  }

  /** A flight's identity and public details (AD-42); looked up when it never was */
  async atlasFlight(activityId: string): Promise<Flight> {
    return unwrap(
      await this.request<Flight>(`/atlas/flights/${activityId}`),
      'Loading the flight failed',
    );
  }

  /** The Owner types the flight number (the day is the flight's recorded day) */
  async atlasSetFlightNumber(activityId: string, flightNumber: string): Promise<Flight> {
    return unwrap(
      await this.request<Flight>(`/atlas/flights/${activityId}`, {
        method: 'PUT',
        body: JSON.stringify({ flightNumber }),
      }),
      'Saving the flight number failed',
    );
  }

  /** Clears the Owner's flight number: Echo looks for it again */
  async atlasClearFlightNumber(activityId: string): Promise<Flight> {
    return unwrap(
      await this.request<Flight>(`/atlas/flights/${activityId}/number`, { method: 'DELETE' }),
      'Clearing the flight number failed',
    );
  }

  /** Looks the flight up again */
  async atlasSearchFlight(activityId: string): Promise<Flight> {
    return unwrap(
      await this.request<Flight>(`/atlas/flights/${activityId}/search`, { method: 'POST' }),
      'Searching again failed',
    );
  }

  /** Confirms a suggested public flight, named by its aircraft and take-off */
  async atlasConfirmFlight(activityId: string, icao24: string, firstSeen: string): Promise<Flight> {
    return unwrap(
      await this.request<Flight>(`/atlas/flights/${activityId}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ icao24, firstSeen }),
      }),
      'Confirming the flight failed',
    );
  }

  /** Allows reading email content for flights (leaves the page; back to /atlas?connected=mail) */
  connectMailForFlights(): void {
    window.location.href = `${this.baseUrl}/auth/login?signatures=true&back=atlas`;
  }

  /** The Owner's Google Maps reviews and the places to review (AD-39) */
  async atlasReviews(): Promise<ReviewsOverview> {
    return unwrap(
      await this.request<ReviewsOverview>('/atlas/reviews'),
      'Loading the reviews failed',
    );
  }

  /**
   * Sets a place's review reminder aside, or brings it back (AD-39 rule 6).
   * @param placeId - The place
   * @param action - later, never, done, never_kind, or clear
   * @param kind - With clear: its category's decision too
   * @returns Where the place stands now
   */
  async atlasReviewReminder(
    placeId: string,
    action: ReviewAction,
    kind = false,
  ): Promise<ReviewState> {
    return unwrap(
      await this.request<ReviewState>('/atlas/reviews/reminders', {
        method: 'POST',
        body: JSON.stringify({ placeId, action, kind }),
      }),
      'Saving the choice failed',
    );
  }

  async atlasPlacePhotos(id: string): Promise<PhotoSummary[]> {
    return unwrap(
      await this.request<PhotoSummary[]>(`/atlas/places/${id}/photos`),
      'Loading the photos failed',
    );
  }

  /** Photos for the map, with the search's time, area and activity types */
  async atlasMapPhotos(query: AtlasQuery, signal?: AbortSignal): Promise<PhotoMapData> {
    return unwrap(
      await this.request<PhotoMapData>('/atlas/photos/map', {
        method: 'POST',
        body: JSON.stringify(query),
        signal,
      }),
      'Loading the photos failed',
    );
  }

  /**
   * Address of a photo's thumbnail (the server fetches it from OneDrive).
   * @param id - Photo id
   * @param size - small (96 px), medium (176), large (800)
   */
  atlasPhotoUrl(id: string, size: 'small' | 'medium' | 'large' = 'medium'): string {
    return `${this.baseUrl}/atlas/photos/${id}/thumbnail?size=${size}`;
  }

  /** Deletes an import and what it brought in */
  async atlasDeleteImport(id: string): Promise<number> {
    return unwrap(
      await this.request<{ removed: number }>(`/atlas/imports/${id}`, { method: 'DELETE' }),
      'Deleting the import failed',
    ).removed;
  }

  /** MCP access tokens */
  async atlasTokens(): Promise<AccessTokenInfo[]> {
    return unwrap(await this.request<AccessTokenInfo[]>('/atlas/tokens'), 'Loading tokens failed');
  }

  /**
   * Creates an MCP access token (the token is returned only now). It is read-only unless
   * allowWrite, and expires after expiresInDays (default 90, at most 365).
   */
  async atlasCreateToken(
    name: string,
    allowWrite = false,
    expiresInDays?: number,
  ): Promise<{ token: string; info: AccessTokenInfo }> {
    return unwrap(
      await this.request<{ token: string; info: AccessTokenInfo }>('/atlas/tokens', {
        method: 'POST',
        body: JSON.stringify({ name, allowWrite, expiresInDays }),
      }),
      'Creating the token failed',
    );
  }

  /** Revokes an MCP access token */
  async atlasRevokeToken(id: string): Promise<void> {
    unwrap(
      await this.request<unknown>(`/atlas/tokens/${id}`, { method: 'DELETE' }),
      'Revoking the token failed',
    );
  }

  // ===================================
  // Activity (Gmail + Calendar)
  // ===================================

  /** Starts the opt-in to reading email content, for signatures (leaves the page) */
  connectSignatures(): void {
    window.location.href = `${this.baseUrl}/auth/login?signatures=true`;
  }

  /**
   * Contact details from the signatures in each contact's latest emails (up to 10)
   * @param contacts - Contacts with their names and addresses
   * @returns Per contact id: whether mail was found, and the details
   */
  async enrichSignatures(
    contacts: { id: string; name: string; emails: string[] }[],
  ): Promise<{ results: Record<string, SignatureResult>; rateLimited?: boolean }> {
    return unwrap(
      await this.request<{ results: Record<string, SignatureResult>; rateLimited?: boolean }>(
        '/enrich/signatures',
        { method: 'POST', body: JSON.stringify({ contacts }) },
      ),
      'Failed to read signatures',
    );
  }

  /** Starts the opt-in to Gmail and Calendar access (leaves the page) */
  connectActivity(): void {
    window.location.href = `${this.baseUrl}/auth/login?activity=true`;
  }

  /**
   * Activity snapshot state (cheap; polled during a scan)
   * @returns Status
   */
  async getActivityStatus(): Promise<ActivityStatusResponse> {
    return unwrap(
      await this.request<ActivityStatusResponse>('/activity/status'),
      'Failed to read activity status',
    );
  }

  /**
   * Activity snapshot with the per-address data
   * @returns Activity
   */
  async getActivity(): Promise<ActivityResponse> {
    return unwrap(await this.request<ActivityResponse>('/activity'), 'Failed to read activity');
  }

  /**
   * Marks addresses as the user's own ("This is me"): mail with them is no
   * conversation, they leave replies, rhythm and suggestions
   * @param emails - Addresses
   * @returns All addresses marked so far
   */
  async markOwnEmails(emails: string[]): Promise<string[]> {
    return unwrap(
      await this.request<string[]>('/activity/self', {
        method: 'POST',
        body: JSON.stringify({ emails }),
      }),
      'Marking the address failed',
    );
  }

  /**
   * People seen in mail or meetings whose name or address matches
   * @param queries - Name variants (e.g. Hebrew and English spellings)
   * @param limit - Most matches
   * @returns Whether the directory exists, and the matches
   */
  async findInDirectory(
    queries: string[],
    limit = 10,
  ): Promise<{ available: boolean; matches: DirectoryMatch[] }> {
    const q = encodeURIComponent(queries.map((x) => x.replace(/\|/g, ' ')).join('|'));
    return unwrap(
      await this.request<{ available: boolean; matches: DirectoryMatch[] }>(
        `/activity/directory?q=${q}&limit=${limit}`,
      ),
      'Failed to search mail and calendar',
    );
  }

  /**
   * Addresses from mail and meetings that match contacts without an email, by name
   * @param contacts - Contact ids and their name variants
   * @returns Candidates per contact id, best first
   */
  async suggestEmails(
    contacts: { id: string; names: string[] }[],
  ): Promise<{ available: boolean; suggestions: Record<string, DirectoryMatch[]> }> {
    return unwrap(
      await this.request<{ available: boolean; suggestions: Record<string, DirectoryMatch[]> }>(
        '/activity/suggest-emails',
        { method: 'POST', body: JSON.stringify({ contacts }) },
      ),
      'Failed to look for email addresses',
    );
  }

  /**
   * One contact's address from the activity scan's names and the mailbox's senders (FR-78)
   * @param names - The contact's names (two words or more)
   * @returns Up to 3 candidates, best first
   */
  async findEmail(names: string[]): Promise<FindEmailResponse> {
    return unwrap(
      await this.request<FindEmailResponse>('/activity/find-email', {
        method: 'POST',
        body: JSON.stringify({ names }),
      }),
      'Failed to look for the email',
    );
  }

  /**
   * Latin spellings of Hebrew name words, from Gemini (FR-77)
   * @param words - Hebrew words (at most 20)
   * @param name - The whole name's words in order, for Google Translate's context
   * @returns Word → spelling, and word → where it came from
   */
  async transliterateNames(
    words: string[],
    name?: string[],
  ): Promise<{
    spellings: Record<string, string>;
    sources?: Record<string, 'translate' | 'gemini'>;
    /** Why some words were not spelled */
    note?: string;
  }> {
    return unwrap(
      await this.request<{
        spellings: Record<string, string>;
        sources?: Record<string, 'translate' | 'gemini'>;
        note?: string;
      }>('/assistant/transliterate', {
        method: 'POST',
        body: JSON.stringify({ words, name }),
      }),
      'Failed to spell the name',
    );
  }

  /**
   * Start bringing the snapshot up to date
   * @param full - Rescan the whole window
   * @returns Status after queueing
   */
  async refreshActivity(full = false): Promise<ActivityStatusResponse> {
    return unwrap(
      await this.request<ActivityStatusResponse>(`/activity/refresh${full ? '?full=true' : ''}`, {
        method: 'POST',
      }),
      'Failed to start the activity scan',
    );
  }

  /**
   * Set the scan period; a change starts a full scan (AD-47 rule 1)
   * @param years - 1, 2, 3 or 5
   * @returns Status
   */
  async setActivityWindow(years: number): Promise<ActivityStatusResponse> {
    return unwrap(
      await this.request<ActivityStatusResponse>('/activity/window', {
        method: 'PUT',
        body: JSON.stringify({ years }),
      }),
      'Failed to save the scan period',
    );
  }

  /**
   * A Contact's whole history as last searched, or null
   * @param contact - Resource name
   * @returns The record
   */
  async getContactHistory(contact: string): Promise<ContactHistory | null> {
    const r = await this.request<ContactHistory>(
      `/activity/history?contact=${encodeURIComponent(contact)}`,
    );
    return r.status === 204 ? null : unwrap(r, 'Failed to read the history');
  }

  /**
   * Search a Contact's whole mail and calendar, without a date limit (AD-47)
   * @param contact - Resource name
   * @param emails - Its addresses
   * @returns The record
   */
  async searchContactHistory(contact: string, emails: string[]): Promise<ContactHistory> {
    return unwrap(
      await this.request<ContactHistory>('/activity/history', {
        method: 'POST',
        body: JSON.stringify({ contact, emails }),
      }),
      'Failed to search the history',
    );
  }

  /** Signs in to Google again, allowing Other contacts to be read (back to /contacts?connected=other) */
  connectOtherContacts(): void {
    window.location.href = `${this.baseUrl}/auth/login?other=true`;
  }

  /**
   * Google's Other contacts, read live (AD-48 rule 2); 403 NOT_CONNECTED without the opt-in
   * @returns The entries
   */
  async getOtherContacts(): Promise<OtherContactsRead> {
    return unwrap(
      await this.request<OtherContactsRead>('/other-contacts'),
      'Failed to read Other contacts',
    );
  }

  /**
   * The dismissed suggestion keys (AD-48 rule 7)
   * @returns Keys
   */
  async getDismissedOther(): Promise<string[]> {
    return unwrap(
      await this.request<string[]>('/other-contacts/dismissed'),
      'Failed to read dismissed suggestions',
    );
  }

  /**
   * Dismiss suggestions
   * @param keys - Suggestion keys
   * @returns All dismissed keys
   */
  async dismissOther(keys: string[]): Promise<string[]> {
    return unwrap(
      await this.request<string[]>('/other-contacts/dismissed', {
        method: 'POST',
        body: JSON.stringify({ keys }),
      }),
      'Failed to dismiss',
    );
  }

  /**
   * Bring every dismissed suggestion back
   * @returns No keys
   */
  async clearDismissedOther(): Promise<string[]> {
    return unwrap(
      await this.request<string[]>('/other-contacts/dismissed', { method: 'DELETE' }),
      'Failed to show dismissed suggestions',
    );
  }

  /**
   * Forget the stored activity
   * @returns Empty status
   */
  async forgetActivity(): Promise<ActivityStatusResponse> {
    return unwrap(
      await this.request<ActivityStatusResponse>('/activity', { method: 'DELETE' }),
      'Failed to forget activity',
    );
  }

  // ===================================
  // Assistant (Gemini proxy)
  // ===================================

  /**
   * Whether the assistant is configured
   * @returns Enabled flag and model
   */
  async getAssistantStatus(): Promise<{ enabled: boolean; model: string }> {
    return unwrap(
      await this.request<{ enabled: boolean; model: string }>('/assistant/status'),
      'Failed to read assistant status',
    );
  }

  /**
   * One Gemini generateContent call through the backend
   * @param request - systemInstruction, contents, tools, toolConfig
   * @returns Gemini's response
   */
  async assistantGenerate(request: GeminiRequest): Promise<GeminiResponse> {
    return unwrap(
      await this.request<GeminiResponse>('/assistant/generate', {
        method: 'POST',
        body: JSON.stringify(request),
      }),
      'The assistant failed to answer',
    );
  }

  /**
   * Web search with Google Search grounding
   * @param query - What to look up
   * @returns Answer and sources
   */
  async assistantSearch(
    query: string,
  ): Promise<{ text: string; sources: { title?: string; uri?: string }[] }> {
    return unwrap(
      await this.request<{ text: string; sources: { title?: string; uri?: string }[] }>(
        '/assistant/search',
        { method: 'POST', body: JSON.stringify({ query }) },
      ),
      'Web search failed',
    );
  }

  /**
   * Update one field group of a contact (inline editing)
   * Story 3.1 - Service Layer for Google Contacts API Operations
   * @param resourceName - Contact resource name (e.g., "people/c123")
   * @param fieldPath - Field group to replace (e.g., "names", "phoneNumbers")
   * @param newValue - New value for the whole group
   * @param etag - Etag the contact was last read with
   * @returns Promise resolving to updated Contact
   */
  async updateContactField(
    resourceName: string,
    fieldPath: string,
    newValue: unknown,
    etag?: string | null,
  ): Promise<Contact> {
    logger.info(
      {
        context: 'BackendApiClient/updateContactField',
        metadata: { resourceName, fieldPath },
      },
      'Updating contact field',
    );

    return this.updateContact(resourceName, { etag, [fieldPath]: newValue } as ContactPatch);
  }
}

// Export singleton instance
export const backendApiClient = new BackendApiClient();
