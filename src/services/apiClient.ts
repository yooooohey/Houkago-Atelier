import {getAccessToken} from './firebaseAuth';
import type {
  ContactDirection,
  ContactMethod,
  ContactRecord,
  DeviceAuthStatus,
  DriveMediaItem,
  FormDuplicateAlert,
  FormPreviewResult,
  FreeeImportResult,
  FreeeImportSelectionItem,
  FreeePreviewResult,
  LineFriendRecord,
  MemberProfile,
  ScheduleSession,
  SchoolRecord,
  SessionRecord,
  SoftDeleteEntity,
  StaffRole,
  TicketMasterRecord,
  TicketType,
  WorkspaceSnapshot,
} from '../types/atelier';

export class ApiError extends Error {
  status: number;
  needsGasUpdate?: boolean;
  constructor(message: string, status: number, needsGasUpdate = false) {
    super(message);
    this.status = status;
    this.needsGasUpdate = needsGasUpdate;
  }
}

const API_BASE_URL = String(import.meta.env.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');
const CROSS_ORIGIN_SESSION_KEY = 'atelier_cross_origin_session';

function resolveApiUrl(path: string): string {
  if (!API_BASE_URL || /^https?:\/\//i.test(path)) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

function getCrossOriginSessionToken(): string | null {
  if (!API_BASE_URL || typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(CROSS_ORIGIN_SESSION_KEY);
  } catch {
    return null;
  }
}

function syncCrossOriginSessionFromResponse(res: Response): void {
  if (!API_BASE_URL || typeof window === 'undefined') return;
  try {
    const headerVal = res.headers.get('X-Atelier-Session');
    if (headerVal === 'clear') {
      window.localStorage.removeItem(CROSS_ORIGIN_SESSION_KEY);
    } else if (headerVal) {
      window.localStorage.setItem(CROSS_ORIGIN_SESSION_KEY, headerVal);
    } else if (res.status === 401) {
      window.localStorage.removeItem(CROSS_ORIGIN_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

async function requestJson<T>(
  url: string,
  options: {method?: string; body?: unknown; requireGoogle?: boolean} = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'atelier-client',
  };
  const crossOriginToken = getCrossOriginSessionToken();
  if (crossOriginToken) {
    headers['X-Atelier-Session'] = crossOriginToken;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.requireGoogle) {
    // Attach Google OAuth token if user signed in; otherwise server uses GAS Web App / Service Account sync
    const token = getAccessToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const res = await fetch(resolveApiUrl(url), {
    method: options.method || 'GET',
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  syncCrossOriginSessionFromResponse(res);

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data.error || `エラーが発生しました (${res.status})`,
      res.status,
      Boolean(data.needsGasUpdate),
    );
  }
  return data as T;
}

// Device Auth APIs
export const getDeviceAuthStatus = () => requestJson<DeviceAuthStatus>('/api/device-auth/status');

export const setupDeviceAuth = (accessId: string, password: string) =>
  requestJson<{ok: boolean; accessId: string}>('/api/device-auth/setup', {
    method: 'POST',
    body: {accessId, password},
  });

export const loginDeviceAuth = (accessId: string, password = '') =>
  requestJson<{
    ok: boolean;
    accessId: string;
    accountType: 'staff' | 'member';
    memberNo?: string;
    staffId?: string;
    displayName?: string;
    isDeveloper?: boolean;
  }>('/api/device-auth/login', {
    method: 'POST',
    body: {accessId, password},
  });

export const logoutDeviceAuth = () =>
  requestJson<{ok: boolean}>('/api/device-auth/logout', {method: 'POST'});

// GAS Code & Trigger APIs
export const revealGasCode = (passcode = '') =>
  requestJson<{code: string}>('/api/gas/code', {
    method: 'POST',
    body: {passcode},
  });

export const triggerGasAction = (action: 'syncFreee') =>
  requestJson<{
    ok: boolean;
    imported?: number;
    matchedCount?: number;
    unmatchedCount?: number;
    totalFetched?: number;
    tokenRefreshed?: boolean;
    status?: number;
    message?: string;
    result: string;
  }>('/api/gas/trigger', {
    method: 'POST',
    body: {action},
  });

export const previewFreeeDeposits = () =>
  requestJson<FreeePreviewResult>('/api/gas/trigger', {
    method: 'POST',
    body: {action: 'previewFreee'},
  });

export const importFreeeDeposits = (items: FreeeImportSelectionItem[], actor: string) =>
  requestJson<FreeeImportResult>('/api/gas/trigger', {
    method: 'POST',
    body: {action: 'importFreee', items, actor},
  });

// Workspace Data APIs
export const fetchWorkspaceSnapshot = (force = false) =>
  requestJson<WorkspaceSnapshot>(`/api/workspace/snapshot${force ? '?force=1' : ''}`, {
    requireGoogle: true,
  });

export const saveMemberProfile = (
  member: MemberProfile,
  actor: string,
  newSchoolInfo?: Partial<SchoolRecord>,
  previousMemberNo?: string,
  password?: string,
) =>
  requestJson<{
    ok: boolean;
    member: MemberProfile;
    cascaded?: boolean;
    cascadeSummary?: {
      familyMembers: number;
      payments: number;
      tickets: number;
      attendances: number;
      contacts?: number;
      staff: number;
      otherSheets: number;
    };
  }>(
    '/api/workspace/members/save',
    {
      method: 'POST',
      body: {member, actor, newSchoolInfo, previousMemberNo, password: password || undefined},
      requireGoogle: true,
    },
  );

export const reorderMembers = (orderedMemberNos: string[], actor: string) =>
  requestJson<{ok: boolean}>('/api/workspace/members/reorder', {
    method: 'POST',
    body: {orderedMemberNos, actor},
    requireGoogle: true,
  });

export const addSchoolRecord = (payload: SchoolRecord & {actor: string}) =>
  requestJson<{ok: boolean; added: boolean; school: SchoolRecord}>('/api/workspace/schools/add', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const addPaymentRecord = (payload: {
  memberNo: string;
  date: string;
  type: '入金' | '返金';
  paymentMethod?: '銀行振込' | '現金' | '';
  payerName?: string;
  amount: number;
  memo: string;
  actor: string;
}) =>
  requestJson<{ok: boolean; recordId: string}>('/api/workspace/payments/add', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const savePaymentRecord = (payload: {
  recordId?: string;
  memberNo: string;
  date: string;
  type: '入金' | '返金';
  paymentMethod?: '銀行振込' | '現金' | '';
  payerName?: string;
  amount: number;
  memo: string;
  actor: string;
}) =>
  requestJson<{ok: boolean; recordId: string}>('/api/workspace/payments/save', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const addTicketRecord = (payload: {
  memberNo: string;
  ticketType: TicketType;
  expiresAt: string;
  remainingCount: number;
  price?: number;
  memo: string;
  actor: string;
}) =>
  requestJson<{ok: boolean; ticketId: string}>('/api/workspace/tickets/add', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const saveTicketRecord = (payload: {
  ticketId?: string;
  memberNo: string;
  ticketType: TicketType;
  expiresAt: string;
  remainingCount: number;
  usedDates?: string[];
  price?: number;
  memo: string;
  actor: string;
}) =>
  requestJson<{ok: boolean; ticketId: string}>('/api/workspace/tickets/save', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const saveTicketMaster = (payload: {
  originalName?: string;
  ticketMaster: TicketMasterRecord;
  actor: string;
}) =>
  requestJson<{ok: boolean; ticketMaster: TicketMasterRecord}>(
    '/api/workspace/ticket-masters/save',
    {
      method: 'POST',
      body: payload,
      requireGoogle: true,
    },
  );

export const addAttendanceRecord = (payload: {
  memberNo: string;
  date: string;
  participantName: string;
  memo: string;
  actor: string;
}) =>
  requestJson<{ok: boolean; attendanceId: string}>('/api/workspace/attendance/add', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const saveAttendanceRecord = (payload: {
  attendanceId?: string;
  memberNo: string;
  date: string;
  participantName: string;
  memo: string;
  actor: string;
}) =>
  requestJson<{ok: boolean; attendanceId: string}>('/api/workspace/attendance/save', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const saveContactRecord = (payload: {
  contactId?: string;
  memberNo: string;
  contactDateTime: string;
  method: ContactMethod;
  direction: ContactDirection;
  senderName: string;
  staffName: string;
  content: string;
  memo: string;
  actor: string;
  sendToLine?: boolean;
}) =>
  requestJson<{
    ok: boolean;
    contactId: string;
    contact?: ContactRecord;
    lineSent?: boolean;
    needsGasUpdate?: boolean;
  }>('/api/workspace/contacts/save', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const syncLineFriends = (actor: string) =>
  requestJson<{
    ok: boolean;
    fetchedCount?: number;
    addedCount?: number;
    totalCount?: number;
    lineFriends?: LineFriendRecord[];
    requiresVerifiedAccount?: boolean;
    existingCount?: number;
    error?: string;
  }>('/api/workspace/line/sync-friends', {
    method: 'POST',
    body: {actor},
    requireGoogle: true,
  });

export const setRecordDeleted = (payload: {
  entity: SoftDeleteEntity;
  id: string;
  deleted: boolean;
  actor: string;
}) =>
  requestJson<{ok: boolean; entity: SoftDeleteEntity; id: string; deleted: boolean}>(
    '/api/workspace/records/delete',
    {
      method: 'POST',
      body: payload,
      requireGoogle: true,
    },
  );

export const saveStaffMember = (payload: {
  staffId?: string;
  role: StaffRole;
  name: string;
  password?: string;
  thumbnailFileId?: string;
  memberNos?: string[];
  actor: string;
}) =>
  requestJson<{ok: boolean; staffId: string}>('/api/workspace/staff/save', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const reorderStaff = (orderedStaffIds: string[], actor: string) =>
  requestJson<{ok: boolean}>('/api/workspace/staff/reorder', {
    method: 'POST',
    body: {orderedStaffIds, actor},
    requireGoogle: true,
  });

export const verifyStaffCredentials = (staffId: string, password: string) =>
  requestJson<{ok: boolean; staffId?: string; staffName: string; role: string}>(
    '/api/workspace/staff/verify',
    {
      method: 'POST',
      body: {staffId, password},
      requireGoogle: true,
    },
  );

export const saveScheduleSession = (
  schedule: ScheduleSession,
  syncCalendar: boolean,
  actor: string,
) =>
  requestJson<{
    ok: boolean;
    schedule: ScheduleSession;
    calendarSynced?: boolean;
    calendarWarning?: string;
  }>('/api/workspace/schedules/save', {
    method: 'POST',
    body: {schedule, syncCalendar, actor},
    requireGoogle: true,
  });

export const reorderSchedules = (orderedScheduleIds: string[], actor: string) =>
  requestJson<{ok: boolean}>('/api/workspace/schedules/reorder', {
    method: 'POST',
    body: {orderedScheduleIds, actor},
    requireGoogle: true,
  });

export const saveSessionRecord = (record: SessionRecord, actor: string) =>
  requestJson<{ok: boolean; record: SessionRecord}>('/api/workspace/session-records/save', {
    method: 'POST',
    body: {record, actor},
    requireGoogle: true,
  });

export const reserveScheduleSlot = (payload: {
  scheduleId: string;
  memberNo: string;
  childName: string;
  actor: string;
}) =>
  requestJson<{ok: boolean; outcome: 'confirmed' | 'waitlist'}>('/api/workspace/schedules/reserve', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const fetchCalendarEvents = (force = false) =>
  requestJson<{
    events: Array<{
      id: string;
      summary?: string;
      start?: {dateTime?: string; date?: string};
      end?: {dateTime?: string; date?: string};
      description?: string;
    }>;
    warning?: string;
  }>(`/api/workspace/calendar/events${force ? '?force=1' : ''}`, {requireGoogle: true});

export const previewGoogleFormResponses = () =>
  requestJson<FormPreviewResult>('/api/workspace/forms/preview', {
    method: 'POST',
    body: {},
    requireGoogle: true,
  });

export const syncGoogleFormResponses = (actor: string, forceAddKeys?: string[]) =>
  requestJson<{
    ok: boolean;
    addedCount: number;
    updatedCount: number;
    skippedCount?: number;
    duplicateAlerts?: FormDuplicateAlert[];
  }>('/api/workspace/forms/sync', {
    method: 'POST',
    body: {actor, forceAddKeys},
    requireGoogle: true,
  });

// Google Drive Media APIs
export const listDriveMedia = (folder: 'profile' | 'session' | 'staff', force = false) =>
  requestJson<{items: DriveMediaItem[]}>(
    `/api/workspace/drive/media?folder=${folder}${force ? '&force=1' : ''}`,
    {requireGoogle: true},
  );

export const uploadDriveMedia = (payload: {
  folder: 'profile' | 'session' | 'staff';
  fileName: string;
  mimeType: string;
  base64Data: string;
  actor: string;
  tags?: string[];
}) =>
  requestJson<{ok: boolean; file: DriveMediaItem}>('/api/workspace/drive/upload', {
    method: 'POST',
    body: payload,
    requireGoogle: true,
  });

export const updateDriveMediaTags = (
  updates: Array<{fileId: string; tags: string[]}>,
  actor: string,
) =>
  requestJson<{ok: boolean; updatedCount: number; persisted?: boolean; needsGasUpdate?: boolean}>(
    '/api/workspace/drive/tags',
    {
      method: 'POST',
      body: {updates, actor},
      requireGoogle: true,
    },
  );

// High-speed in-memory + Cache API Drive media loader with concurrency throttle & deduplication
const MEDIA_CACHE_NAME = 'atelier-media-cache-v1';
const MAX_CONCURRENT_MEDIA_FETCHES = 4;
const mediaBlobCache = new Map<string, string>();
const mediaMimeCache = new Map<string, string>();
const mediaInFlight = new Map<string, Promise<string | null>>();
let activeMediaFetches = 0;
const mediaFetchQueue: Array<() => void> = [];

function runQueuedMediaFetch<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeMediaFetches++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeMediaFetches--;
          const next = mediaFetchQueue.shift();
          if (next) next();
        });
    };
    if (activeMediaFetches < MAX_CONCURRENT_MEDIA_FETCHES) {
      start();
    } else {
      mediaFetchQueue.push(start);
    }
  });
}

export function getCachedDriveFileObjectUrl(
  fileId: string,
  size: 'thumb' | 'full' = 'thumb',
): string | null {
  if (!fileId) return null;
  const exact = mediaBlobCache.get(`${fileId}:${size}`);
  if (exact) return exact;
  if (size === 'thumb') {
    return mediaBlobCache.get(`${fileId}:full`) || null;
  }
  return null;
}

export function getCachedDriveFileMimeType(fileId: string): string | null {
  if (!fileId) return null;
  return mediaMimeCache.get(fileId) || null;
}

export function prewarmDriveMediaObjectUrl(
  fileId: string,
  blob: Blob,
  size: 'thumb' | 'full' = 'full',
): string {
  const url = URL.createObjectURL(blob);
  mediaBlobCache.set(`${fileId}:${size}`, url);
  if (blob.type && (size === 'full' || !mediaMimeCache.has(fileId))) {
    mediaMimeCache.set(fileId, blob.type);
  }
  if (size === 'full' && !mediaBlobCache.has(`${fileId}:thumb`)) {
    mediaBlobCache.set(`${fileId}:thumb`, url);
  }
  return url;
}

export async function fetchDriveFileObjectUrl(
  fileId: string,
  size: 'thumb' | 'full' = 'thumb',
): Promise<string | null> {
  if (!fileId) return null;
  const cachedMem = getCachedDriveFileObjectUrl(fileId, size);
  if (cachedMem) return cachedMem;

  const key = `${fileId}:${size}`;
  const existing = mediaInFlight.get(key);
  if (existing) return existing;

  const urlPath = resolveApiUrl(`/api/workspace/drive/file/${encodeURIComponent(fileId)}?size=${size}`);

  const promise = (async (): Promise<string | null> => {
    // 1. Check browser Cache API for instant reload display
    if (typeof window !== 'undefined' && 'caches' in window) {
      try {
        const cache = await window.caches.open(MEDIA_CACHE_NAME);
        const cachedResp = await cache.match(urlPath);
        if (cachedResp && cachedResp.ok) {
          const blob = await cachedResp.blob();
          const objUrl = URL.createObjectURL(blob);
          mediaBlobCache.set(key, objUrl);
          if (blob.type && (size === 'full' || !mediaMimeCache.has(fileId))) {
            mediaMimeCache.set(fileId, blob.type);
          }
          return objUrl;
        }
      } catch {
        // Ignore Cache API errors in private contexts
      }
    }

    // 2. Fetch through concurrency-limited queue
    return runQueuedMediaFetch(async () => {
      const token = getAccessToken();
      const headers: Record<string, string> = {
        'X-Requested-With': 'atelier-client',
      };
      const crossOriginToken = getCrossOriginSessionToken();
      if (crossOriginToken) {
        headers['X-Atelier-Session'] = crossOriginToken;
      }
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      try {
        const res = await fetch(urlPath, {
          credentials: 'include',
          headers,
        });
        syncCrossOriginSessionFromResponse(res);
        if (!res.ok) return null;
        if (typeof window !== 'undefined' && 'caches' in window) {
          try {
            const cache = await window.caches.open(MEDIA_CACHE_NAME);
            cache.put(urlPath, res.clone()).catch(() => undefined);
          } catch {
            // Non-fatal
          }
        }
        const blob = await res.blob();
        const objUrl = URL.createObjectURL(blob);
        mediaBlobCache.set(key, objUrl);
        if (blob.type && (size === 'full' || !mediaMimeCache.has(fileId))) {
          mediaMimeCache.set(fileId, blob.type);
        }
        if (size === 'full' && !mediaBlobCache.has(`${fileId}:thumb`)) {
          mediaBlobCache.set(`${fileId}:thumb`, objUrl);
        }
        return objUrl;
      } catch {
        return null;
      }
    });
  })().finally(() => {
    mediaInFlight.delete(key);
  });

  mediaInFlight.set(key, promise);
  return promise;
}

export function clearDriveMediaCache(): void {
  const revoked = new Set<string>();
  for (const url of mediaBlobCache.values()) {
    if (!revoked.has(url)) {
      URL.revokeObjectURL(url);
      revoked.add(url);
    }
  }
  mediaBlobCache.clear();
  mediaMimeCache.clear();
  mediaInFlight.clear();
  if (typeof window !== 'undefined' && 'caches' in window) {
    window.caches.delete(MEDIA_CACHE_NAME).catch(() => undefined);
  }
}
