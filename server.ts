import 'dotenv/config';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import express, {type NextFunction, type Request, type Response} from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {buildGasSourceCode} from './src/server/gasCodeTemplate.ts';
import {
  DEFAULT_TICKET_MASTERS,
  allocateNextMemberNo3Digit,
  calculateJapaneseGrade,
  combineFullName,
  deriveSchoolShortName,
  formatDateTimeJst,
  formatMemberNo3Digit,
  inferJapaneseNameSplit,
  isLegacyDefaultTicketMasterSet,
  matchSchoolFromMaster,
  normalizeGender,
  normalizeJapanPhone,
  normalizeMemberIdMatch,
  normalizeNameForDuplicate,
  normalizePaymentMethod,
  parseStringList,
  resolveFamilyMembers,
  toHalfWidthKatakana,
} from './src/utils/memberUtils.ts';
import type {
  ActivityLog,
  AttendanceRecord,
  DriveMediaItem,
  FormDuplicateAlert,
  FormFieldDiff,
  FormPreviewResult,
  FormSyncNewCandidate,
  FormSyncUpdateCandidate,
  MemberNoCascadeSummary,
  MemberProfile,
  PaymentRecord,
  ScheduleSession,
  SchoolRecord,
  SessionRecord,
  SoftDeleteEntity,
  StaffMember,
  TicketMasterRecord,
  TicketRecord,
  TicketType,
} from './src/types/atelier.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DEVICE_COOKIE_NAME = 'atelier_device_session';

function extractGoogleResourceId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Handle full Google Docs / Sheets / Forms / Drive URLs cleanly
  const docsMatch = trimmed.match(/\/(?:spreadsheets|forms|document|presentation)\/d\/(?:e\/)?([a-zA-Z0-9_-]{10,})/);
  if (docsMatch) return docsMatch[1];
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];
  const fileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  if (fileMatch) return fileMatch[1];
  const idParam = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParam) return idParam[1];
  return trimmed;
}

function extractGoogleCalendarId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const srcMatch = trimmed.match(/[?&]src=([^&]+)/);
  if (srcMatch) {
    try {
      return decodeURIComponent(srcMatch[1]).trim();
    } catch {
      return srcMatch[1].trim();
    }
  }
  const cidMatch = trimmed.match(/[?&]cid=([^&]+)/);
  if (cidMatch) {
    try {
      const dec = decodeURIComponent(cidMatch[1]);
      if (dec.includes('@')) return dec.trim();
      const b64 = Buffer.from(dec, 'base64').toString('utf8').trim();
      if (b64.includes('@')) return b64;
    } catch {
      // fall through
    }
  }
  return trimmed;
}

function normalizeDateYmd(raw: string): string {
  const m = String(raw || '')
    .trim()
    .match(/(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/);
  if (!m) return String(raw || '').trim();
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function normalizeTimeHm(raw: string, fallback: string): string {
  const m = String(raw || '')
    .trim()
    .match(/(\d{1,2})[:：](\d{2})/);
  if (!m) return fallback;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

// Server-side hidden resource identifiers (overrideable via Secrets / .env, never exposed to client UI)
const SERVER_CONFIG = {
  memberSpreadsheetId: extractGoogleResourceId(
    process.env.MEMBER_SPREADSHEET_ID || '1J8nvzQ_ego5JLsx2AsCiHy1djyCmRa1NYH54PyvyFXo',
  ),
  staffSpreadsheetId: extractGoogleResourceId(
    process.env.STAFF_SPREADSHEET_ID || '1JFhu_b4Pk-vqelSKe5yl8Gv9LGGtx4eOPGHVuCzA8JQ',
  ),
  bookingSpreadsheetId: extractGoogleResourceId(
    process.env.BOOKING_SPREADSHEET_ID || '1SetgQnU4o4yqy7JGO_MfrkwOQypo6TXB3jNFGR4r-Dw',
  ),
  logSpreadsheetId: extractGoogleResourceId(
    process.env.LOG_SPREADSHEET_ID || '1IIEGJuCoT3bgQ0dyPe6dLg4ZKcoQlU3E7cIzMYbiYIs',
  ),
  googleFormId: extractGoogleResourceId(
    process.env.GOOGLE_FORM_ID || '1NZirkiToXNi_LdO-2uYtzAqBYALfVGEtWYqg0qNyqYE',
  ),
  googleCalendarId: extractGoogleCalendarId(
    process.env.GOOGLE_CALENDAR_ID ||
      'c_5d8c08edac5b14ffdae6eefac879abf46c026cf761ef091c3d9d9059ee0c5416@group.calendar.google.com',
  ),
  driveFolders: {
    profile: extractGoogleResourceId(
      process.env.DRIVE_FOLDER_PROFILE_ID || '15msMQj3zWoY9prSYa7coxAoZDGIQw729',
    ),
    session: extractGoogleResourceId(
      process.env.DRIVE_FOLDER_SESSION_ID || '1u_J8WkLHHhjS17e7U9g-fxay0HqIaZCI',
    ),
    staff: extractGoogleResourceId(
      process.env.DRIVE_FOLDER_STAFF_ID || '1bVK6IEyGV14oCNPkpkjndeWKK1x4cy7w',
    ),
  },
};

// In-memory first-run claimed device credential (used only when APP_ACCESS_PASSWORD env is unset)
let claimedDeviceAuth: {accessId: string; salt: string; hash: string} | null = null;

function hashPassword(password: string, salt?: string): {salt: string; hash: string} {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, s, 64).toString('hex');
  return {salt: s, hash: derived};
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isDeveloperStaffId(id?: string): boolean {
  const norm = String(id || '')
    .trim()
    .replace(/[！-～]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0));
  return norm === '99';
}

interface DeviceSessionPayload {
  sub: string;
  accountType: 'staff' | 'member';
  memberNo?: string;
  staffId?: string;
  displayName?: string;
  isDeveloper?: boolean;
}

type AuthenticatedRequest = Request & {
  deviceSub?: string;
  deviceSession?: DeviceSessionPayload;
};

function signDeviceToken(session: DeviceSessionPayload): string {
  const isDev =
    session.accountType === 'staff' &&
    (Boolean(session.isDeveloper) || isDeveloperStaffId(session.staffId || session.sub));
  const payload = Buffer.from(
    JSON.stringify({
      sub: session.sub,
      accountType: session.accountType,
      memberNo: session.memberNo || undefined,
      staffId: session.staffId || undefined,
      displayName: session.displayName || undefined,
      isDeveloper: isDev || undefined,
      iat: Date.now(),
      nonce: crypto.randomBytes(8).toString('hex'),
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyDeviceToken(token: string | undefined): DeviceSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof parsed.sub !== 'string') return null;
    const accountType: 'staff' | 'member' = parsed.accountType === 'member' ? 'member' : 'staff';
    const staffId = typeof parsed.staffId === 'string' ? parsed.staffId : undefined;
    const isDeveloper =
      accountType === 'staff' &&
      (Boolean(parsed.isDeveloper) || isDeveloperStaffId(staffId || parsed.sub));
    return {
      sub: parsed.sub,
      accountType,
      memberNo: typeof parsed.memberNo === 'string' ? parsed.memberNo : undefined,
      staffId,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : undefined,
      isDeveloper,
    };
  } catch {
    return null;
  }
}

function setDeviceCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${DEVICE_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${60 * 60 * 24 * 365}; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
  res.setHeader('X-Atelier-Session', token);
}

function clearDeviceCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${DEVICE_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
  );
  res.setHeader('X-Atelier-Session', 'clear');
}

function extractDeviceToken(req: Request): string | undefined {
  const fromCookie = req.cookies?.[DEVICE_COOKIE_NAME];
  if (typeof fromCookie === 'string' && fromCookie.trim()) return fromCookie.trim();
  const fromHeader = req.header('X-Atelier-Session');
  if (typeof fromHeader === 'string' && fromHeader.trim() && fromHeader.trim() !== 'clear') {
    return fromHeader.trim();
  }
  return undefined;
}

function getAllowedCorsOrigins(): Set<string> {
  const origins = new Set<string>([
    'https://asovivart.or.jp',
    'https://www.asovivart.or.jp',
    'https://yooooohey.github.io',
  ]);
  const envAllowed = String(process.env.ALLOWED_ORIGINS || '').trim();
  if (envAllowed) {
    for (const entry of envAllowed.split(',')) {
      const cleaned = entry.trim().replace(/\/+$/, '');
      if (cleaned) origins.add(cleaned);
    }
  }
  const appUrl = String(process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      origins.add(new URL(appUrl).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }
  return origins;
}

function applyApiCors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.header('Origin');
  if (origin) {
    const allowed = getAllowedCorsOrigins();
    if (allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-Atelier-Session',
      );
      res.setHeader('Access-Control-Expose-Headers', 'X-Atelier-Session');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const header = req.header('X-Requested-With');
    if (header !== 'atelier-client') {
      res.status(403).json({error: '不正なリクエストヘッダーです'});
      return;
    }
  }
  next();
}

function requireDeviceAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractDeviceToken(req);
  const verified = verifyDeviceToken(token);
  if (!verified) {
    res.status(401).json({error: '端末認証が必要です'});
    return;
  }
  const authReq = req as AuthenticatedRequest;
  authReq.deviceSub = verified.sub;
  authReq.deviceSession = verified;
  next();
}

function requireStaffRole(req: Request, res: Response, next: NextFunction): void {
  const session = (req as AuthenticatedRequest).deviceSession;
  if (!session || session.accountType !== 'staff') {
    res.status(403).json({error: 'この操作は管理スタッフのみ実行できます'});
    return;
  }
  next();
}

function verifyStoredStaffPassword(inputPassword: string, storedPassword: string): boolean {
  const stored = String(storedPassword || '').trim();
  if (!stored) return true;
  if (!inputPassword) return false;
  if (stored.startsWith('scrypt:')) {
    const [, salt, hash] = stored.split(':');
    if (!salt || !hash) return false;
    const check = hashPassword(inputPassword, salt);
    return safeEqual(check.hash, hash);
  }
  return safeEqual(inputPassword, stored);
}

// ==========================================
// Server-Side Google Sync (Service Account + GAS Web App Proxy + Optional OAuth)
// ==========================================
const SERVICE_ACCOUNT_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/forms.body.readonly',
].join(' ');

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

let cachedServiceAccountToken: {token: string; expiresAt: number} | null = null;

function parseServiceAccountConfig(): ServiceAccountKey | null {
  const raw = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountKey>;
    if (!parsed.client_email || !parsed.private_key) return null;
    return {
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
      token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
    };
  } catch {
    return null;
  }
}

async function getServiceAccountAccessToken(): Promise<string | null> {
  const sa = parseServiceAccountConfig();
  if (!sa) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedServiceAccountToken && cachedServiceAccountToken.expiresAt > nowSec + 120) {
    return cachedServiceAccountToken.token;
  }

  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const header = Buffer.from(JSON.stringify({alg: 'RS256', typ: 'JWT'})).toString('base64url');
  const claimSet = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: SERVICE_ACCOUNT_SCOPES,
      aud: tokenUri,
      exp: nowSec + 3600,
      iat: nowSec,
    }),
  ).toString('base64url');
  const unsigned = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(sa.private_key).toString('base64url');
  const assertion = `${unsigned}.${signature}`;

  const tokenRes = await fetch(tokenUri, {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    const txt = await tokenRes.text();
    throw Object.assign(
      new Error(`Googleサービスアカウント認証に失敗しました (${tokenRes.status}): ${txt.slice(0, 160)}`),
      {status: 502},
    );
  }
  const tokenData = (await tokenRes.json()) as {access_token?: string; expires_in?: number};
  if (!tokenData.access_token) {
    throw Object.assign(new Error('サービスアカウントのアクセストークンを取得できませんでした'), {status: 502});
  }
  cachedServiceAccountToken = {
    token: tokenData.access_token,
    expiresAt: nowSec + Number(tokenData.expires_in || 3600),
  };
  return cachedServiceAccountToken.token;
}

function getValidatedGasUrl(): string | null {
  const raw = (process.env.GAS_WEBAPP_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (
      parsed.protocol === 'https:' &&
      ['script.google.com', 'script.googleusercontent.com'].includes(parsed.hostname)
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getServerSyncMode(): 'service_account' | 'gas_webapp' | 'none' {
  if (parseServiceAccountConfig()) return 'service_account';
  if (getValidatedGasUrl()) return 'gas_webapp';
  return 'none';
}

class GasSyncError extends Error {
  status: number;
  needsGasUpdate?: boolean;
  constructor(message: string, status = 502, needsGasUpdate = false) {
    super(message);
    this.status = status;
    this.needsGasUpdate = needsGasUpdate;
  }
}

async function callGasBackend<T = Record<string, unknown>>(
  gasUrl: string,
  action: string,
  data: Record<string, unknown> = {},
): Promise<T> {
  const secret = (process.env.GAS_API_SECRET || '').trim();
  const res = await fetch(gasUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({action, data, ...(secret ? {secret} : {})}),
  });

  const text = await res.text();
  const trimmed = text.trim();

  if (
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.includes('accounts.google.com')
  ) {
    throw new GasSyncError(
      'GASウェブアプリのアクセス権限が「全員」になっていません。Apps Scriptの「デプロイを管理」で「実行するユーザー：自分」「アクセスできるユーザー：全員」に設定して再デプロイしてください。',
      502,
      true,
    );
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new GasSyncError(
      `GASからの応答を読み取れませんでした（HTTP ${res.status}）。GASウェブアプリURLとデプロイ設定を確認してください。`,
      502,
      true,
    );
  }

  if (typeof parsed.gasBackendVersion !== 'number' || parsed.gasBackendVersion < 2) {
    throw new GasSyncError(
      'Googleサインインなしで同期するにはGASコードの更新が必要です。右上の設定メニュー最下部のコードアイコン（パスワード8800）から最新のGASコード(v2)をコピーし、Apps Scriptに貼り付けて「新バージョン」で再デプロイしてください。',
      428,
      true,
    );
  }

  if (parsed.ok === false) {
    throw new GasSyncError(
      String(parsed.error || 'GAS側でエラーが発生しました'),
      Number(parsed.status || 400),
      false,
    );
  }

  return parsed as T;
}

type WorkspaceAuth =
  | {mode: 'google'; accessToken: string; source: 'oauth' | 'service_account'}
  | {mode: 'gas'; gasUrl: string};

async function resolveWorkspaceAuth(req: Request, res: Response): Promise<WorkspaceAuth | null> {
  // 1. Optional explicit Google OAuth Bearer token if user chose to sign in with Google
  const authHeader = req.header('Authorization') || '';
  if (authHeader.startsWith('Bearer ') && authHeader.length >= 20) {
    return {mode: 'google', accessToken: authHeader.slice(7).trim(), source: 'oauth'};
  }

  // 2. Server-side Service Account (no user Google sign-in required)
  if (parseServiceAccountConfig()) {
    try {
      const saToken = await getServiceAccountAccessToken();
      if (saToken) return {mode: 'google', accessToken: saToken, source: 'service_account'};
    } catch (err) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 502).json({error: e.message || 'サービスアカウント認証に失敗しました'});
      return null;
    }
  }

  // 3. Server-side GAS Web App proxy (no user Google sign-in required)
  const gasUrl = getValidatedGasUrl();
  if (gasUrl) {
    return {mode: 'gas', gasUrl};
  }

  res.status(401).json({
    error:
      '同期先が未設定です。シークレットに GAS_WEBAPP_URL（または GOOGLE_SERVICE_ACCOUNT_JSON）を設定するか、Googleアカウントでサインインしてください。',
  });
  return null;
}

// ==========================================
// Google Sheets Helper Utilities
// ==========================================
const PROFILE_HEADERS = [
  '会員番号',
  'お子さまの姓',
  'お子さまの名',
  '姓ふりがな',
  '名ふりがな',
  '生年月日',
  '性別',
  '顔写真',
  '学校名',
  '学年',
  '住所',
  'お子さんの携帯電話',
  '好きなこと・得意なこと',
  '苦手なこと・気をつけて欲しいこと',
  '健康・アレルギーについて',
  'その他伝達事項',
  'おうちの方の姓',
  'おうちの方の名',
  'おうちの方の氏名',
  'おうちの方の連絡先',
  'メールアドレス',
  'お子さまの帰宅方法について',
  'お迎えに来られる方のお名前①',
  'お迎えに来られる方とお子さまとの続柄①',
  'お迎えに来られる方の電話番号①',
  'お迎えに来られる方のお名前②',
  'お迎えに来られる方とお子さまとの続柄②',
  'お迎えに来られる方の電話番号②',
  'SNS等への写真掲載について',
  '利用手引きの確認',
  '利用手引きの理解と承認',
  '初回参加日',
  '初回登録フォーム提出有無',
  '初回日予約',
  '保険料／初回利用料払い込み',
  '保険登録',
  'LINE ID',
  '一人登所',
  '保険備考',
  'メモ',
  '家族',
  'パスワード',
  '表示順',
  '削除フラグ',
];

const PAYMENT_HEADERS = [
  '記録ID',
  '会員番号',
  '日付',
  '入金返金区分',
  '入金区分',
  '振込名',
  '金額',
  'メモ',
  '削除フラグ',
];
const TICKET_HEADERS = ['チケットID', '会員番号', 'チケット種別', '有効期限', '残り回数', '使用日', '金額', 'メモ', '削除フラグ'];
const ATTENDANCE_HEADERS = ['参加ID', '会員番号', '参加日', '参加者名', 'メモ', '削除フラグ'];
const STAFF_HEADERS = ['スタッフID', 'スタッフ区分', 'パスワード', '名前', 'サムネイル', 'スタッフ会員', '表示順', '削除フラグ'];
const SCHOOL_HEADERS = ['学校・園名', '呼称', '住所', '電話番号', '種別', '自治体', '削除フラグ'];
const TICKET_MASTER_HEADERS = ['チケット名', '利用可能時間枠', '使用可能回数', '有効期限', '価格', '削除フラグ'];
const SCHEDULE_HEADERS = [
  'スケジュールID',
  '日時',
  '時間',
  '参加枠',
  '待機枠',
  '参加者氏名',
  '待機者氏名',
  'スタッフ氏名',
  'メディア',
  '告知文',
  '告知リンクURL',
  'メモ',
  'カレンダーID',
  '表示順',
  '削除フラグ',
];
const SESSION_RECORD_HEADERS = [
  '記録ID',
  'スケジュールID',
  '日時',
  '時間',
  '参加者氏名',
  'スタッフ氏名',
  'メディア',
  'メモ',
  '削除フラグ',
];
const LOG_HEADERS = ['日時', '操作者', 'カテゴリ', '操作', '詳細'];

function parseBoolFlag(raw: unknown): boolean {
  if (raw === true) return true;
  const s = String(raw ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'はい' || s === '○' || s === '削除' || s === '済';
}

function toSheetPhoneCell(raw: string): string {
  const normalized = normalizeJapanPhone(raw);
  return normalized ? `'${normalized}` : '';
}

function toSheetMemberNoCell(raw: string): string {
  const formatted = formatMemberNo3Digit(raw);
  if (!formatted) return '';
  return /^\d+$/.test(formatted) ? `'${formatted}` : formatted;
}

function toSheetMemberNoListCell(list: string[] | undefined): string {
  const formatted = parseStringList(list)
    .map((no) => formatMemberNo3Digit(no))
    .filter(Boolean);
  if (formatted.length === 0) return '';
  const joined = formatted.join(', ');
  return /^\d+$/.test(joined) ? `'${joined}` : joined;
}

async function googleFetch(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  return res;
}

const MEMBER_SHEET_TITLE = '会員名簿';
const MEMBER_SHEET_LEGACY_TITLES = ['シート1', 'Sheet1', 'プロフィール'];
const PAYMENT_SHEET_TITLE = '入金一覧';
const PAYMENT_SHEET_LEGACY_TITLES = ['入金返金履歴', '入金履歴'];
const TICKET_SHEET_TITLE = '券売一覧';
const TICKET_SHEET_LEGACY_TITLES = ['チケット購入履歴', 'チケット履歴'];
const BOOKING_SHEET_TITLE = '予約帳';
const BOOKING_SHEET_LEGACY_TITLES = ['予約表', 'シート1', 'Sheet1', 'スケジュール'];
const SESSION_RECORD_SHEET_TITLE = '開室録';
const SESSION_RECORD_SHEET_LEGACY_TITLES = ['開催記録'];

interface SheetTabMeta {
  sheetId: number;
  title: string;
}

async function getSheetsMetadata(
  spreadsheetId: string,
  accessToken: string,
): Promise<SheetTabMeta[]> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
    accessToken,
  );
  if (res.status === 401) throw Object.assign(new Error('GOOGLE_UNAUTHORIZED'), {status: 401});
  if (!res.ok) {
    const txt = await res.text();
    throw Object.assign(new Error(`Sheets metadata error (${res.status}): ${txt.slice(0, 200)}`), {
      status: res.status,
    });
  }
  const data = (await res.json()) as {
    sheets?: Array<{properties?: {sheetId?: number; title?: string}}>;
  };
  return (data.sheets || [])
    .filter((s) => typeof s.properties?.sheetId === 'number' && Boolean(s.properties?.title))
    .map((s) => ({
      sheetId: s.properties!.sheetId as number,
      title: s.properties!.title as string,
    }));
}

async function getSheetTitles(spreadsheetId: string, accessToken: string): Promise<string[]> {
  const meta = await getSheetsMetadata(spreadsheetId, accessToken);
  return meta.map((s) => s.title);
}

async function renameSheetTab(
  spreadsheetId: string,
  sheetId: number,
  newTitle: string,
  accessToken: string,
): Promise<boolean> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        requests: [
          {
            updateSheetProperties: {
              properties: {sheetId, title: newTitle},
              fields: 'title',
            },
          },
        ],
      }),
    },
  );
  return res.ok;
}

function findSheetTitleByAliases(titles: string[], desiredTitle: string, legacyAliases: string[]): string {
  if (titles.includes(desiredTitle)) return desiredTitle;
  for (const alias of legacyAliases) {
    if (titles.includes(alias)) return alias;
  }
  return titles[0] || desiredTitle;
}

function findOptionalSheetTitleByAliases(
  titles: string[],
  desiredTitle: string,
  legacyAliases: string[],
): string | null {
  if (titles.includes(desiredTitle)) return desiredTitle;
  for (const alias of legacyAliases) {
    if (titles.includes(alias)) return alias;
  }
  return null;
}

async function ensureSheetExists(
  spreadsheetId: string,
  desiredTitle: string,
  headers: string[],
  accessToken: string,
  fallbackFirstSheet = false,
  legacyAliases: string[] = [],
): Promise<string> {
  const sheets = await getSheetsMetadata(spreadsheetId, accessToken);
  const titles = sheets.map((s) => s.title);
  if (titles.includes(desiredTitle)) {
    // Ensure header row if sheet is empty
    const firstRow = await readSheetRows(spreadsheetId, desiredTitle, accessToken, 'A1:AZ1');
    if (firstRow.length === 0) {
      await writeSheetRange(spreadsheetId, `${desiredTitle}!A1`, [headers], accessToken);
    }
    return desiredTitle;
  }

  // Try matching legacy alias tabs first (e.g. シート1 / 予約帳 -> 予約表 / 会員名簿), then optional first sheet
  let candidate: SheetTabMeta | undefined;
  for (const alias of legacyAliases) {
    const found = sheets.find((s) => s.title === alias);
    if (found) {
      candidate = found;
      break;
    }
  }
  if (!candidate && fallbackFirstSheet && sheets.length > 0) {
    const first = sheets[0];
    const firstRow = await readSheetRows(spreadsheetId, first.title, accessToken, 'A1:AZ1');
    if (firstRow.length === 0 || (firstRow[0] && firstRow[0].includes(headers[0]))) {
      candidate = first;
    }
  }

  if (candidate) {
    let activeTitle = candidate.title;
    if (activeTitle !== desiredTitle) {
      try {
        const renamed = await renameSheetTab(
          spreadsheetId,
          candidate.sheetId,
          desiredTitle,
          accessToken,
        );
        if (renamed) activeTitle = desiredTitle;
      } catch {
        // Keep existing title if rename is not permitted
      }
    }
    const firstRow = await readSheetRows(spreadsheetId, activeTitle, accessToken, 'A1:AZ1');
    if (firstRow.length === 0) {
      await writeSheetRange(spreadsheetId, `${activeTitle}!A1`, [headers], accessToken);
    }
    return activeTitle;
  }

  // Create the sheet tab via batchUpdate
  const addRes = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        requests: [{addSheet: {properties: {title: desiredTitle}}}],
      }),
    },
  );
  if (!addRes.ok) {
    // Fallback to first sheet if creation fails
    if (titles.length > 0) return titles[0];
    throw new Error('Failed to create sheet tab');
  }
  await writeSheetRange(spreadsheetId, `${desiredTitle}!A1`, [headers], accessToken);
  return desiredTitle;
}

async function readSheetRows(
  spreadsheetId: string,
  sheetTitle: string,
  accessToken: string,
  rangeSuffix = 'A1:AZ1000',
): Promise<string[][]> {
  const encodedRange = encodeURIComponent(`'${sheetTitle}'!${rangeSuffix}`);
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodedRange}`,
    accessToken,
  );
  if (res.status === 401) throw Object.assign(new Error('GOOGLE_UNAUTHORIZED'), {status: 401});
  if (!res.ok) return [];
  const data = (await res.json()) as {values?: string[][]};
  return data.values || [];
}

async function writeSheetRange(
  spreadsheetId: string,
  range: string,
  values: (string | number | boolean)[][],
  accessToken: string,
): Promise<void> {
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({values}),
    },
  );
  if (res.status === 401) throw Object.assign(new Error('GOOGLE_UNAUTHORIZED'), {status: 401});
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Sheets write error (${res.status}): ${txt.slice(0, 200)}`);
  }
}

async function clearAndWriteSheet(
  spreadsheetId: string,
  sheetTitle: string,
  rows: (string | number | boolean)[][],
  accessToken: string,
): Promise<void> {
  const clearRange = encodeURIComponent(`'${sheetTitle}'!A1:AZ1000`);
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${clearRange}:clear`,
    accessToken,
    {method: 'POST'},
  );
  await writeSheetRange(spreadsheetId, `'${sheetTitle}'!A1`, rows, accessToken);
}

async function appendSheetRow(
  spreadsheetId: string,
  sheetTitle: string,
  row: (string | number | boolean)[],
  accessToken: string,
): Promise<void> {
  const range = encodeURIComponent(`'${sheetTitle}'!A1`);
  const res = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({values: [row]}),
    },
  );
  if (res.status === 401) throw Object.assign(new Error('GOOGLE_UNAUTHORIZED'), {status: 401});
}

async function recordWorkspaceLog(
  accessToken: string,
  actor: string,
  category: string,
  action: string,
  detail: string,
): Promise<void> {
  try {
    const tab = await ensureSheetExists(
      SERVER_CONFIG.logSpreadsheetId,
      '操作変更履歴',
      LOG_HEADERS,
      accessToken,
      true,
    );
    const ts = new Date().toLocaleString('ja-JP', {timeZone: 'Asia/Tokyo'});
    await appendSheetRow(SERVER_CONFIG.logSpreadsheetId, tab, [ts, actor, category, action, detail], accessToken);
  } catch (err) {
    console.warn('Log append skipped:', err);
  }
}

// ==========================================
// Row Mappers
// ==========================================
function buildHeaderIndexMap(headerRow?: string[]): Map<string, number> {
  const map = new Map<string, number>();
  (headerRow || []).forEach((h, i) => {
    const key = String(h || '').trim();
    if (key && !map.has(key)) map.set(key, i);
  });
  return map;
}

function normalizeMemberObject(
  m: Partial<MemberProfile>,
  index = 0,
  schools: SchoolRecord[] = [],
): MemberProfile {
  const inferredChild = inferJapaneseNameSplit(m.childName || '', m.furigana || '', '');
  const childLastName = String(m.childLastName ?? '').trim() || inferredChild.lastName;
  const childFirstName = String(m.childFirstName ?? '').trim() || inferredChild.firstName;
  const childName = combineFullName(childLastName, childFirstName, m.childName || '');

  const furiganaLast = String(m.furiganaLast ?? '').trim() || inferredChild.furiganaLast;
  const furiganaFirst = String(m.furiganaFirst ?? '').trim() || inferredChild.furiganaFirst;
  const furigana = combineFullName(furiganaLast, furiganaFirst, m.furigana || '');

  const inferredGuard = inferJapaneseNameSplit(m.guardianName || '', '', childLastName);
  const guardianLastName = String(m.guardianLastName ?? '').trim() || inferredGuard.lastName;
  const guardianFirstName = String(m.guardianFirstName ?? '').trim() || inferredGuard.firstName;
  const guardianName = combineFullName(guardianLastName, guardianFirstName, m.guardianName || '');

  const birthDate = String(m.birthDate ?? '').trim();
  const grade = calculateJapaneseGrade(birthDate) || String(m.grade ?? '').trim();
  const address = String(m.address ?? '').trim();
  const rawSchool = String(m.schoolName ?? '').trim();
  const schoolName =
    schools.length > 0 && rawSchool
      ? matchSchoolFromMaster(rawSchool, schools, address)
      : rawSchool;

  return {
    memberNo: formatMemberNo3Digit(m.memberNo) || String(index + 1).padStart(3, '0'),
    childLastName,
    childFirstName,
    childName,
    furiganaLast,
    furiganaFirst,
    furigana,
    birthDate,
    gender: normalizeGender(String(m.gender ?? '')),
    photoFileId: String(m.photoFileId ?? '').trim(),
    schoolName,
    grade,
    address,
    childPhone: normalizeJapanPhone(String(m.childPhone ?? '')),
    likesStrengths: String(m.likesStrengths ?? '').trim(),
    dislikesCaution: String(m.dislikesCaution ?? '').trim(),
    healthAllergy: String(m.healthAllergy ?? '').trim(),
    otherNotes: String(m.otherNotes ?? '').trim(),
    guardianLastName,
    guardianFirstName,
    guardianName,
    guardianPhone: normalizeJapanPhone(String(m.guardianPhone ?? '')),
    email: String(m.email ?? '').trim(),
    returnMethod: String(m.returnMethod ?? '').trim(),
    pickup1Name: String(m.pickup1Name ?? '').trim(),
    pickup1Relation: String(m.pickup1Relation ?? '').trim(),
    pickup1Phone: normalizeJapanPhone(String(m.pickup1Phone ?? '')),
    pickup2Name: String(m.pickup2Name ?? '').trim(),
    pickup2Relation: String(m.pickup2Relation ?? '').trim(),
    pickup2Phone: normalizeJapanPhone(String(m.pickup2Phone ?? '')),
    snsConsent: String(m.snsConsent ?? '').trim(),
    guideCheckedDate: String(m.guideCheckedDate ?? '').trim(),
    guideApprovedDate: String(m.guideApprovedDate ?? '').trim(),
    firstAttendanceDate: String(m.firstAttendanceDate ?? '').trim(),
    initialFormSubmittedDate: formatDateTimeJst(String(m.initialFormSubmittedDate ?? '').trim()),
    firstBookingDate: String(m.firstBookingDate ?? '').trim(),
    initialFeePaidDate: String(m.initialFeePaidDate ?? '').trim(),
    insuranceRegisteredDate: String(m.insuranceRegisteredDate ?? '').trim(),
    lineId: String(m.lineId ?? '').trim(),
    soloAttendance: Boolean(m.soloAttendance),
    insuranceNotes: String(m.insuranceNotes ?? '').trim(),
    staffMemo: String(m.staffMemo ?? '').trim(),
    familyMemberNos: parseStringList(m.familyMemberNos).map((no) => formatMemberNo3Digit(no) || no),
    hasPassword: Boolean(m.hasPassword),
    sortOrder: Number(m.sortOrder) || index + 1,
    deleted: parseBoolFlag(m.deleted),
  };
}

interface MemberInternalRow extends MemberProfile {
  storedPassword: string;
}

function memberInternalToPublic(m: MemberInternalRow): MemberProfile {
  const {storedPassword, ...pub} = m;
  return {
    ...pub,
    hasPassword: Boolean(storedPassword || pub.hasPassword),
  };
}

function rowToMember(
  row: string[],
  index: number,
  headerRow?: string[],
  schools: SchoolRecord[] = [],
): MemberInternalRow {
  const hMap = buildHeaderIndexMap(headerRow);
  const hasSplitHeaders = hMap.has('お子さまの姓') || hMap.has('お子さまの名');

  const getByHeader = (names: string[], legacyIdx: number): string => {
    for (const name of names) {
      const idx = hMap.get(name);
      if (idx !== undefined) return String(row[idx] ?? '').trim();
    }
    if (!hasSplitHeaders && legacyIdx >= 0) {
      return String(row[legacyIdx] ?? '').trim();
    }
    return '';
  };

  const soloRaw = getByHeader(['一人登所'], 33);
  const storedPassword = getByHeader(['パスワード', 'PW', 'Password'], -1);

  const normalized = normalizeMemberObject(
    {
      memberNo: getByHeader(['会員番号'], 0) || `AT-${String(index + 1).padStart(4, '0')}`,
      childLastName: getByHeader(['お子さまの姓', '姓'], -1),
      childFirstName: getByHeader(['お子さまの名', '名'], -1),
      childName: getByHeader(['お子さまの名前', 'お子様のお名前'], 1),
      furiganaLast: getByHeader(['姓ふりがな', 'ふりがな（せい）', 'せい'], -1),
      furiganaFirst: getByHeader(['名ふりがな', 'ふりがな（めい）', 'めい'], -1),
      furigana: getByHeader(['ふりがな'], 2),
      birthDate: getByHeader(['生年月日'], 3),
      gender: normalizeGender(getByHeader(['性別'], 4)),
      photoFileId: getByHeader(['顔写真'], 5),
      schoolName: getByHeader(['学校名'], 6),
      grade: getByHeader(['学年'], 7),
      address: getByHeader(['住所'], 8),
      childPhone: getByHeader(['お子さんの携帯電話'], 9),
      likesStrengths: getByHeader(['好きなこと・得意なこと'], 10),
      dislikesCaution: getByHeader(['苦手なこと・気をつけて欲しいこと'], 11),
      healthAllergy: getByHeader(['健康・アレルギーについて'], 12),
      otherNotes: getByHeader(['その他伝達事項'], 13),
      guardianLastName: getByHeader(['おうちの方の姓'], -1),
      guardianFirstName: getByHeader(['おうちの方の名'], -1),
      guardianName: getByHeader(['おうちの方の氏名', '保護者氏名'], 14),
      guardianPhone: getByHeader(['おうちの方の連絡先'], 15),
      email: getByHeader(['メールアドレス'], 16),
      returnMethod: getByHeader(['お子さまの帰宅方法について'], 17),
      pickup1Name: getByHeader(['お迎えに来られる方のお名前①'], 18),
      pickup1Relation: getByHeader(['お迎えに来られる方とお子さまとの続柄①'], 19),
      pickup1Phone: getByHeader(['お迎えに来られる方の電話番号①'], 20),
      pickup2Name: getByHeader(['お迎えに来られる方のお名前②'], 21),
      pickup2Relation: getByHeader(['お迎えに来られる方とお子さまとの続柄②'], 22),
      pickup2Phone: getByHeader(['お迎えに来られる方の電話番号②'], 23),
      snsConsent: getByHeader(['SNS等への写真掲載について'], 24),
      guideCheckedDate: getByHeader(['利用手引きの確認'], 25),
      guideApprovedDate: getByHeader(['利用手引きの理解と承認'], 26),
      firstAttendanceDate: getByHeader(['初回参加日'], 27),
      initialFormSubmittedDate: getByHeader(['初回登録フォーム提出有無'], 28),
      firstBookingDate: getByHeader(['初回日予約'], 29),
      initialFeePaidDate: getByHeader(['保険料／初回利用料払い込み'], 30),
      insuranceRegisteredDate: getByHeader(['保険登録'], 31),
      lineId: getByHeader(['LINE ID'], 32),
      soloAttendance: soloRaw.toLowerCase() === 'true' || soloRaw === 'はい' || soloRaw === '○',
      insuranceNotes: getByHeader(['保険備考'], 34),
      staffMemo: getByHeader(['メモ', '管理メモ'], 35),
      familyMemberNos: parseStringList(getByHeader(['家族', '家族会員'], -1)),
      hasPassword: Boolean(storedPassword),
      sortOrder: Number(getByHeader(['表示順'], 36)) || index + 1,
      deleted: parseBoolFlag(getByHeader(['削除フラグ', '削除'], -1)),
    },
    index,
    schools,
  );
  return {
    ...normalized,
    storedPassword,
  };
}

function memberToRow(raw: MemberInternalRow): (string | number | boolean)[] {
  const m = normalizeMemberObject(raw);
  return [
    toSheetMemberNoCell(m.memberNo),
    m.childLastName,
    m.childFirstName,
    m.furiganaLast,
    m.furiganaFirst,
    m.birthDate,
    m.gender,
    m.photoFileId,
    m.schoolName,
    m.grade,
    m.address,
    toSheetPhoneCell(m.childPhone),
    m.likesStrengths,
    m.dislikesCaution,
    m.healthAllergy,
    m.otherNotes,
    m.guardianLastName,
    m.guardianFirstName,
    m.guardianName,
    toSheetPhoneCell(m.guardianPhone),
    m.email,
    m.returnMethod,
    m.pickup1Name,
    m.pickup1Relation,
    toSheetPhoneCell(m.pickup1Phone),
    m.pickup2Name,
    m.pickup2Relation,
    toSheetPhoneCell(m.pickup2Phone),
    m.snsConsent,
    m.guideCheckedDate,
    m.guideApprovedDate,
    m.firstAttendanceDate,
    m.initialFormSubmittedDate,
    m.firstBookingDate,
    m.initialFeePaidDate,
    m.insuranceRegisteredDate,
    m.lineId,
    m.soloAttendance ? 'TRUE' : 'FALSE',
    m.insuranceNotes,
    m.staffMemo,
    toSheetMemberNoListCell(m.familyMemberNos),
    raw.storedPassword || '',
    m.sortOrder,
    m.deleted ? 'TRUE' : 'FALSE',
  ];
}

interface StaffInternalRow {
  staffId: string;
  role: '先生' | 'アシスタント';
  storedPassword: string;
  name: string;
  thumbnailFileId: string;
  memberNos: string[];
  sortOrder: number;
  deleted: boolean;
}

function parseStaffRowsInternal(rows: string[][]): StaffInternalRow[] {
  if (rows.length <= 1) return [];
  const hMap = buildHeaderIndexMap(rows[0] || []);
  const hasMemberNosCol = hMap.has('スタッフ会員') || hMap.has('会員番号');
  const pick = (r: string[], names: string[], fallbackIdx: number) => {
    for (const n of names) {
      const idx = hMap.get(n);
      if (idx !== undefined) return String(r[idx] ?? '').trim();
    }
    return fallbackIdx >= 0 ? String(r[fallbackIdx] ?? '').trim() : '';
  };
  return rows
    .slice(1)
    .filter((r) => r.some((c) => String(c || '').trim() !== ''))
    .map((r, i): StaffInternalRow => ({
      staffId: pick(r, ['スタッフID', 'スタッフ番号', 'ID'], 0) || `STF-${i + 1}`,
      role: pick(r, ['スタッフ区分', '区分', '役割'], 1) === 'アシスタント' ? 'アシスタント' : '先生',
      storedPassword: pick(r, ['パスワード', 'PW', 'Password'], 2),
      name: pick(r, ['名前', '氏名', 'スタッフ名'], 3),
      thumbnailFileId: pick(r, ['サムネイル'], 4),
      memberNos: parseStringList(
        pick(r, ['スタッフ会員', '会員番号'], hasMemberNosCol ? 5 : -1),
      ).map((no) => formatMemberNo3Digit(no) || no),
      sortOrder: Number(pick(r, ['表示順'], hasMemberNosCol ? 6 : 5)) || i + 1,
      deleted: parseBoolFlag(pick(r, ['削除フラグ', '削除'], hasMemberNosCol ? 7 : 6)),
    }));
}

function staffInternalToRow(s: StaffInternalRow): (string | number | boolean)[] {
  return [
    s.staffId,
    s.role === 'アシスタント' ? 'アシスタント' : '先生',
    s.storedPassword,
    s.name,
    s.thumbnailFileId || '',
    toSheetMemberNoListCell(s.memberNos),
    s.sortOrder,
    s.deleted ? 'TRUE' : 'FALSE',
  ];
}

function staffInternalToPublic(s: StaffInternalRow): StaffMember {
  return {
    staffId: s.staffId,
    role: s.role,
    name: s.name,
    thumbnailFileId: s.thumbnailFileId,
    memberNos: s.memberNos,
    sortOrder: s.sortOrder,
    hasPassword: Boolean(s.storedPassword),
    deleted: s.deleted,
  };
}

function syncReciprocalFamilyLinks(
  list: MemberProfile[],
  targetMemberNo: string,
  prevFamilyNos: string[],
  nextFamilyNos: string[],
): void {
  const cleanNext = parseStringList(nextFamilyNos).filter(
    (no) => !normalizeMemberIdMatch(no, targetMemberNo),
  );
  const cleanPrev = parseStringList(prevFamilyNos).filter(
    (no) => !normalizeMemberIdMatch(no, targetMemberNo),
  );

  // Add reciprocal link on newly linked members
  for (const linkedNo of cleanNext) {
    const idx = list.findIndex((m) => normalizeMemberIdMatch(linkedNo, m.memberNo));
    if (idx >= 0 && !normalizeMemberIdMatch(list[idx].memberNo, targetMemberNo)) {
      const existing = parseStringList(list[idx].familyMemberNos);
      if (!existing.some((x) => normalizeMemberIdMatch(x, targetMemberNo))) {
        list[idx] = {...list[idx], familyMemberNos: [...existing, targetMemberNo]};
      }
    }
  }

  // Remove reciprocal link from unlinked members
  for (const oldNo of cleanPrev) {
    if (cleanNext.some((x) => normalizeMemberIdMatch(x, oldNo))) continue;
    const idx = list.findIndex((m) => normalizeMemberIdMatch(oldNo, m.memberNo));
    if (idx >= 0 && !normalizeMemberIdMatch(list[idx].memberNo, targetMemberNo)) {
      const filtered = parseStringList(list[idx].familyMemberNos).filter(
        (x) => !normalizeMemberIdMatch(x, targetMemberNo),
      );
      list[idx] = {...list[idx], familyMemberNos: filtered};
    }
  }
}

function parseSchoolRows(rows: string[][]): SchoolRecord[] {
  if (rows.length <= 1) return [];
  const hMap = buildHeaderIndexMap(rows[0]);
  const hasShortCol = hMap.has('呼称') || hMap.has('略称');
  const pickCol = (r: string[], names: string[], fallbackIdx: number): string => {
    for (const n of names) {
      const idx = hMap.get(n);
      if (idx !== undefined) return String(r[idx] ?? '').trim();
    }
    if (fallbackIdx < 0) return '';
    return String(r[fallbackIdx] ?? '').trim();
  };
  return rows
    .slice(1)
    .filter((r) => r.some((c) => String(c || '').trim() !== ''))
    .map((r) => {
      const name = pickCol(r, ['学校・園名', '学校名', '名前', '名称'], 0);
      const rawShort = pickCol(r, ['呼称', '略称'], hasShortCol ? 1 : -1);
      return {
        name,
        shortName: rawShort || deriveSchoolShortName(name),
        address: pickCol(r, ['住所', '所在地'], hasShortCol ? 2 : 1),
        phone: normalizeJapanPhone(pickCol(r, ['電話番号', '連絡先', 'TEL'], hasShortCol ? 3 : 2)),
        category: pickCol(r, ['種別', '区分'], hasShortCol ? 4 : 3),
        municipality: pickCol(r, ['自治体', '市区町村'], hasShortCol ? 5 : 4),
        deleted: parseBoolFlag(pickCol(r, ['削除フラグ', '削除'], -1)),
      };
    })
    .filter((s) => Boolean(s.name));
}

function schoolToRow(s: SchoolRecord): (string | number | boolean)[] {
  const name = s.name.trim();
  return [
    name,
    (s.shortName || '').trim() || deriveSchoolShortName(name),
    (s.address || '').trim(),
    toSheetPhoneCell(s.phone || ''),
    (s.category || '').trim(),
    (s.municipality || '').trim(),
    s.deleted ? 'TRUE' : 'FALSE',
  ];
}

function splitMulti(raw: string | undefined): string[] {
  return String(raw || '')
    .split(/[,、\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseTicketMasterRows(rows: string[][]): TicketMasterRecord[] {
  if (rows.length <= 1) return [];
  const hMap = buildHeaderIndexMap(rows[0]);
  const hasPriceCol = hMap.has('価格') || hMap.has('金額') || hMap.has('料金');
  const pick = (r: string[], names: string[], idxFallback: number) => {
    for (const n of names) {
      const idx = hMap.get(n);
      if (idx !== undefined) return String(r[idx] ?? '').trim();
    }
    return idxFallback >= 0 ? String(r[idxFallback] ?? '').trim() : '';
  };
  return rows
    .slice(1)
    .filter((r) => r.some((c) => String(c || '').trim() !== ''))
    .map((r): TicketMasterRecord => {
      const name = pick(r, ['チケット名', '名前', '名称', 'チケット種別'], 0);
      const rawCountStr = pick(r, ['使用可能回数', '回数'], 2);
      const rawCount = rawCountStr !== '' ? Number(rawCountStr) : NaN;
      const rawPrice = Number(
        pick(r, ['価格', '金額', '料金'], hasPriceCol ? 4 : -1).replace(/[,¥円\s]/g, ''),
      );
      return {
        name,
        availableSlots: pick(r, ['利用可能時間枠', '時間枠', '利用時間枠'], 1),
        usableCount: Number.isFinite(rawCount) && rawCount >= 0 ? Math.floor(rawCount) : 1,
        validityRule: pick(r, ['有効期限', '期限'], 3),
        price: Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0,
        deleted: parseBoolFlag(pick(r, ['削除フラグ', '削除'], hasPriceCol ? 5 : 4)),
      };
    })
    .filter((t) => Boolean(t.name));
}

function ticketMasterToRow(t: TicketMasterRecord): (string | number | boolean)[] {
  const cnt = Number(t.usableCount);
  return [
    String(t.name || '').trim(),
    String(t.availableSlots || '').trim(),
    Number.isFinite(cnt) && cnt >= 0 ? Math.floor(cnt) : 0,
    String(t.validityRule || '').trim(),
    Math.max(0, Number(t.price) || 0),
    t.deleted ? 'TRUE' : 'FALSE',
  ];
}

function parsePaymentRows(rows: string[][]): PaymentRecord[] {
  if (rows.length <= 1) return [];
  const hMap = buildHeaderIndexMap(rows[0]);
  const hasMethodOrPayerCol =
    hMap.has('入金区分') || hMap.has('振込名') || hMap.has('振込名（半角カタカナ）');
  const pick = (r: string[], names: string[], idxFallback: number) => {
    for (const n of names) {
      const idx = hMap.get(n);
      if (idx !== undefined) return String(r[idx] ?? '').trim();
    }
    return idxFallback >= 0 ? String(r[idxFallback] ?? '').trim() : '';
  };
  return rows
    .slice(1)
    .filter((r) => r.some(Boolean))
    .map((r, i) => ({
      recordId: pick(r, ['記録ID', 'ID'], 0) || `PAY-${i + 1}`,
      memberNo: formatMemberNo3Digit(pick(r, ['会員番号'], 1)),
      date: pick(r, ['日付'], 2),
      type: pick(r, ['入金返金区分', '区分'], 3) === '返金' ? '返金' : '入金',
      paymentMethod: normalizePaymentMethod(pick(r, ['入金区分', '支払方法', '決済方法'], hasMethodOrPayerCol ? 4 : -1)),
      payerName: toHalfWidthKatakana(pick(r, ['振込名', '振込名（半角カタカナ）', '振込名義'], hasMethodOrPayerCol ? 5 : -1)),
      amount: Number(pick(r, ['金額'], hasMethodOrPayerCol ? 6 : 4)) || 0,
      memo: pick(r, ['メモ'], hasMethodOrPayerCol ? 7 : 5),
      deleted: parseBoolFlag(pick(r, ['削除フラグ', '削除'], hasMethodOrPayerCol ? 8 : 6)),
    }));
}

function paymentToRow(p: PaymentRecord): (string | number | boolean)[] {
  return [
    p.recordId,
    toSheetMemberNoCell(p.memberNo),
    p.date,
    p.type === '返金' ? '返金' : '入金',
    normalizePaymentMethod(p.paymentMethod),
    toHalfWidthKatakana(p.payerName),
    Number(p.amount) || 0,
    p.memo || '',
    p.deleted ? 'TRUE' : 'FALSE',
  ];
}

function parseTicketRows(rows: string[][]): TicketRecord[] {
  if (rows.length <= 1) return [];
  const hMap = buildHeaderIndexMap(rows[0]);
  const hasPriceCol = hMap.has('金額') || hMap.has('価格');
  const pick = (r: string[], names: string[], idxFallback: number) => {
    for (const n of names) {
      const idx = hMap.get(n);
      if (idx !== undefined) return String(r[idx] ?? '').trim();
    }
    return idxFallback >= 0 ? String(r[idxFallback] ?? '').trim() : '';
  };
  return rows
    .slice(1)
    .filter((r) => r.some(Boolean))
    .map((r, i) => {
      const rawPrice = Number(
        pick(r, ['金額', '価格'], hasPriceCol ? 6 : -1).replace(/[,¥円\s]/g, ''),
      );
      return {
        ticketId: pick(r, ['チケットID', 'ID'], 0) || `TKT-${i + 1}`,
        memberNo: formatMemberNo3Digit(pick(r, ['会員番号'], 1)),
        ticketType: (pick(r, ['チケット種別', '種別'], 2) || '単日チケット') as TicketType,
        expiresAt: pick(r, ['有効期限'], 3),
        remainingCount: Number(pick(r, ['残り回数'], 4)) || 0,
        usedDates: splitMulti(pick(r, ['使用日'], 5)),
        price: Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0,
        memo: pick(r, ['メモ'], hasPriceCol ? 7 : 6),
        deleted: parseBoolFlag(pick(r, ['削除フラグ', '削除'], hasPriceCol ? 8 : 7)),
      };
    });
}

function ticketToRow(t: TicketRecord): (string | number | boolean)[] {
  const safePrice = Number(t.price ?? 0);
  return [
    t.ticketId,
    toSheetMemberNoCell(t.memberNo),
    t.ticketType,
    t.expiresAt || '',
    Number(t.remainingCount ?? 0),
    (t.usedDates || []).join(', '),
    Number.isFinite(safePrice) && safePrice >= 0 ? safePrice : 0,
    t.memo || '',
    t.deleted ? 'TRUE' : 'FALSE',
  ];
}

function parseAttendanceRows(rows: string[][]): AttendanceRecord[] {
  if (rows.length <= 1) return [];
  const hMap = buildHeaderIndexMap(rows[0]);
  const pick = (r: string[], names: string[], idxFallback: number) => {
    for (const n of names) {
      const idx = hMap.get(n);
      if (idx !== undefined) return String(r[idx] ?? '').trim();
    }
    return idxFallback >= 0 ? String(r[idxFallback] ?? '').trim() : '';
  };
  return rows
    .slice(1)
    .filter((r) => r.some(Boolean))
    .map((r, i) => ({
      attendanceId: pick(r, ['参加ID', 'ID'], 0) || `ATT-${i + 1}`,
      memberNo: formatMemberNo3Digit(pick(r, ['会員番号'], 1)),
      date: pick(r, ['参加日', '日付'], 2),
      participantName: pick(r, ['参加者名'], 3),
      memo: pick(r, ['メモ'], 4),
      deleted: parseBoolFlag(pick(r, ['削除フラグ', '削除'], 5)),
    }));
}

function attendanceToRow(a: AttendanceRecord): (string | number | boolean)[] {
  return [
    a.attendanceId,
    toSheetMemberNoCell(a.memberNo),
    a.date,
    a.participantName || '',
    a.memo || '',
    a.deleted ? 'TRUE' : 'FALSE',
  ];
}

function rowToSchedule(row: string[], index: number, headerRow?: string[]): ScheduleSession {
  const hMap = buildHeaderIndexMap(headerRow);
  const hasAnnouncementCol = hMap.has('告知文') || hMap.has('告知リンクURL');
  const pick = (names: string[], idxFallback: number) => {
    for (const n of names) {
      const idx = hMap.get(n);
      if (idx !== undefined) return String(row[idx] ?? '').trim();
    }
    return idxFallback >= 0 ? String(row[idxFallback] ?? '').trim() : '';
  };
  return {
    scheduleId: pick(['スケジュールID', 'ID'], 0) || `SCH-${index + 1}`,
    date: pick(['日時', '日付'], 1),
    time: pick(['時間'], 2),
    capacity: Number(pick(['参加枠'], 3)) || 0,
    waitlistCapacity: Number(pick(['待機枠'], 4)) || 0,
    participants: splitMulti(pick(['参加者氏名'], 5)),
    waitlist: splitMulti(pick(['待機者氏名'], 6)),
    staffNames: splitMulti(pick(['スタッフ氏名'], 7)),
    mediaFileIds: splitMulti(pick(['メディア'], 8)),
    announcementText: pick(['告知文'], hasAnnouncementCol ? 9 : -1),
    announcementUrl: pick(['告知リンクURL', '告知URL'], hasAnnouncementCol ? 10 : -1),
    memo: pick(['メモ'], hasAnnouncementCol ? 11 : 9),
    calendarEventId: pick(['カレンダーID'], hasAnnouncementCol ? 12 : 10),
    sortOrder: Number(pick(['表示順'], hasAnnouncementCol ? 13 : 11)) || index + 1,
    deleted: parseBoolFlag(pick(['削除フラグ', '削除'], hasAnnouncementCol ? 14 : 12)),
  };
}

function scheduleToRow(s: ScheduleSession): (string | number | boolean)[] {
  return [
    s.scheduleId,
    s.date,
    s.time,
    s.capacity,
    s.waitlistCapacity,
    s.participants.join(', '),
    s.waitlist.join(', '),
    s.staffNames.join(', '),
    s.mediaFileIds.join(', '),
    s.announcementText || '',
    s.announcementUrl || '',
    s.memo,
    s.calendarEventId,
    s.sortOrder,
    s.deleted ? 'TRUE' : 'FALSE',
  ];
}

function rowToSessionRecord(row: string[], index: number, headerRow?: string[]): SessionRecord {
  const hMap = buildHeaderIndexMap(headerRow);
  const pick = (names: string[], idxFallback: number) => {
    for (const n of names) {
      const idx = hMap.get(n);
      if (idx !== undefined) return String(row[idx] ?? '').trim();
    }
    return idxFallback >= 0 ? String(row[idxFallback] ?? '').trim() : '';
  };
  return {
    recordId: pick(['記録ID', 'ID'], 0) || `REC-${index + 1}`,
    scheduleId: pick(['スケジュールID'], 1),
    date: pick(['日時', '日付'], 2),
    time: pick(['時間'], 3),
    participants: splitMulti(pick(['参加者氏名'], 4)),
    staffNames: splitMulti(pick(['スタッフ氏名'], 5)),
    mediaFileIds: splitMulti(pick(['メディア'], 6)),
    memo: pick(['メモ'], 7),
    deleted: parseBoolFlag(pick(['削除フラグ', '削除'], 8)),
  };
}

function sessionRecordToRow(r: SessionRecord): (string | number | boolean)[] {
  return [
    r.recordId,
    r.scheduleId || '',
    r.date,
    r.time,
    r.participants.join(', '),
    r.staffNames.join(', '),
    r.mediaFileIds.join(', '),
    r.memo || '',
    r.deleted ? 'TRUE' : 'FALSE',
  ];
}

// ==========================================
// Express Server Setup
// ==========================================
async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({limit: '25mb'}));

  // Apply CORS (for external static hosting such as Sakura Server) & CSRF header check on API calls
  app.use('/api', applyApiCors);
  app.use('/api', requireCsrfHeader);

  function normalizeStaffIdCompare(a?: string, b?: string): boolean {
    const norm = (v?: string) =>
      String(v || '')
        .trim()
        .replace(/[！-～]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
        .replace(/[ー―‐−]/g, '-')
        .toUpperCase();
    const na = norm(a);
    const nb = norm(b);
    return Boolean(na && nb && na === nb);
  }

  function filterDeletedForRole<
    T extends {
      members: MemberProfile[];
      payments: PaymentRecord[];
      tickets: TicketRecord[];
      attendances: AttendanceRecord[];
      staff: StaffMember[];
      schools: SchoolRecord[];
      ticketMasters: TicketMasterRecord[];
      schedules: ScheduleSession[];
      sessionRecords: SessionRecord[];
      logs: ActivityLog[];
    },
  >(data: T, isDeveloper: boolean): T {
    if (isDeveloper) return data;
    return {
      ...data,
      members: data.members.filter((m) => !m.deleted),
      payments: data.payments.filter((p) => !p.deleted),
      tickets: data.tickets.filter((t) => !t.deleted),
      attendances: data.attendances.filter((a) => !a.deleted),
      staff: data.staff.filter((st) => !st.deleted),
      schools: data.schools.filter((sc) => !sc.deleted),
      ticketMasters: data.ticketMasters.filter((tm) => !tm.deleted),
      schedules: data.schedules.filter((s) => !s.deleted),
      sessionRecords: data.sessionRecords.filter((r) => !r.deleted),
    };
  }

  function scopeSnapshotForMember(
    data: {
      members: MemberProfile[];
      payments: PaymentRecord[];
      tickets: TicketRecord[];
      attendances: AttendanceRecord[];
      staff: StaffMember[];
      schools: SchoolRecord[];
      ticketMasters: TicketMasterRecord[];
      schedules: ScheduleSession[];
      sessionRecords: SessionRecord[];
      logs: ActivityLog[];
    },
    memberNo: string,
  ) {
    const normalizePersonName = (value: string) =>
      String(value || '')
        .replace(/[\s\u3000]+/g, '')
        .trim();
    const familyMembers = resolveFamilyMembers([memberNo], data.members);
    const matchesFamilyNo = (candidateNo: string) =>
      familyMembers.some((fm) => normalizeMemberIdMatch(fm.memberNo, candidateNo)) ||
      normalizeMemberIdMatch(memberNo, candidateNo);
    const familyChildNames = new Set(
      familyMembers.map((fm) => normalizePersonName(fm.childName)).filter(Boolean),
    );
    const matchesFamilyName = (name: string) => {
      const norm = normalizePersonName(name);
      return Boolean(norm && familyChildNames.has(norm));
    };
    return {
      members: familyMembers,
      payments: data.payments.filter((p) => !p.deleted && matchesFamilyNo(p.memberNo)),
      tickets: data.tickets.filter((t) => !t.deleted && matchesFamilyNo(t.memberNo)),
      attendances: data.attendances.filter((a) => !a.deleted && matchesFamilyNo(a.memberNo)),
      staff: data.staff
        .filter((st) => !st.deleted)
        .map((st) => ({...st, hasPassword: false, memberNos: []})),
      schools: data.schools.filter((sc) => !sc.deleted),
      ticketMasters: data.ticketMasters.filter((tm) => !tm.deleted),
      schedules: data.schedules
        .filter((sc) => !sc.deleted)
        .map((sc) => {
          const familyJoined = sc.participants.some((p) => matchesFamilyName(p));
          return {
            ...sc,
            participants: sc.participants.map((p) => (matchesFamilyName(p) ? p : '予約済')),
            waitlist: sc.waitlist.map((w) => (matchesFamilyName(w) ? w : '待機中')),
            mediaFileIds: familyJoined ? sc.mediaFileIds : [],
          };
        }),
      sessionRecords: data.sessionRecords
        .filter((rec) => !rec.deleted && rec.participants.some((p) => matchesFamilyName(p)))
        .map((rec) => ({
          ...rec,
          participants: rec.participants.filter((p) => matchesFamilyName(p)),
        })),
      logs: [] as ActivityLog[],
    };
  }

  // ---------- 1. Device Initial Login & Auto-Login (Staff ID or Member No) ----------
  // ---------- Server-Side High-Speed Caches & In-Flight Deduplication ----------
  const SNAPSHOT_TTL_MS = 15_000;
  const CALENDAR_TTL_MS = 60_000;
  const DRIVE_LIST_TTL_MS = 20_000;
  const DRIVE_FILE_TTL_MS = 20 * 60_000;
  const DRIVE_FILE_MAX_ENTRIES = 160;
  const DRIVE_FILE_MAX_BYTES = 60 * 1024 * 1024;
  const MEDIA_TAG_HEADERS = ['ファイルID', 'タグ', '更新日時'];

  let snapshotCacheEntry: {data: Record<string, unknown>; expiresAt: number} | null = null;
  let snapshotInFlight: Promise<Record<string, unknown>> | null = null;
  let calendarCacheEntry: {data: {events: unknown[]; warning?: string}; expiresAt: number} | null = null;
  let calendarInFlight: Promise<{events: unknown[]; warning?: string}> | null = null;
  const driveListCache = new Map<string, {items: DriveMediaItem[]; expiresAt: number}>();
  const driveListInFlight = new Map<string, Promise<DriveMediaItem[]>>();
  const driveFileCache = new Map<string, {buf: Buffer; contentType: string; expiresAt: number}>();
  const driveFileInFlight = new Map<string, Promise<{buf: Buffer; contentType: string} | null>>();
  let driveFileCacheBytes = 0;
  const mediaTagOverlay = new Map<string, string[]>();

  function setDriveFileCache(key: string, buf: Buffer, contentType: string): void {
    if (buf.length > 8 * 1024 * 1024) return;
    if (driveFileCache.has(key)) {
      driveFileCacheBytes -= driveFileCache.get(key)!.buf.length;
      driveFileCache.delete(key);
    }
    while (
      driveFileCache.size >= DRIVE_FILE_MAX_ENTRIES ||
      driveFileCacheBytes + buf.length > DRIVE_FILE_MAX_BYTES
    ) {
      const oldestKey = driveFileCache.keys().next().value;
      if (!oldestKey) break;
      const old = driveFileCache.get(oldestKey);
      if (old) driveFileCacheBytes -= old.buf.length;
      driveFileCache.delete(oldestKey);
    }
    driveFileCache.set(key, {buf, contentType, expiresAt: Date.now() + DRIVE_FILE_TTL_MS});
    driveFileCacheBytes += buf.length;
  }

  function invalidateWorkspaceCaches(opts: {snapshot?: boolean; calendar?: boolean; drive?: boolean} = {}): void {
    if (opts.snapshot !== false) snapshotCacheEntry = null;
    if (opts.calendar) calendarCacheEntry = null;
    if (opts.drive) driveListCache.clear();
  }

  // Auto-invalidate caches whenever any mutation endpoint completes successfully
  app.use('/api/workspace', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'POST' && !req.path.startsWith('/staff/verify')) {
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          invalidateWorkspaceCaches({
            snapshot: true,
            calendar: req.path.includes('/schedules'),
            drive: req.path.includes('/drive'),
          });
        }
      });
    }
    next();
  });

  app.get('/api/device-auth/status', (req: Request, res: Response) => {
    const token = extractDeviceToken(req);
    const verified = verifyDeviceToken(token);
    const hasEnvCredentials = Boolean(process.env.APP_ACCESS_ID && process.env.APP_ACCESS_PASSWORD);
    const serverSyncMode = getServerSyncMode();
    const needsSetup = serverSyncMode === 'none' && !hasEnvCredentials && !claimedDeviceAuth;
    res.json({
      authenticated: Boolean(verified),
      needsSetup,
      deviceIdLabel: verified?.sub,
      accountType: verified?.accountType,
      memberNo: verified?.memberNo,
      staffId: verified?.staffId,
      displayName: verified?.displayName,
      isDeveloper: Boolean(verified?.isDeveloper),
      serverSyncMode,
      configuredSecrets: {
        gasWebApp: Boolean(getValidatedGasUrl()),
        serviceAccount: Boolean(parseServiceAccountConfig()),
        freee: Boolean(process.env.FREEE_ACCESS_TOKEN),
        line: Boolean(process.env.LINE_CHANNEL_ACCESS_TOKEN),
      },
    });
  });

  app.post('/api/device-auth/setup', (req: Request, res: Response) => {
    const hasEnvCredentials = Boolean(process.env.APP_ACCESS_ID && process.env.APP_ACCESS_PASSWORD);
    if (hasEnvCredentials || claimedDeviceAuth) {
      res.status(409).json({error: '初期ログイン情報は既に設定済みです'});
      return;
    }
    const accessId = String(req.body?.accessId || '').trim();
    const password = String(req.body?.password || '');
    if (accessId.length < 2 || password.length < 4) {
      res.status(400).json({error: 'IDは2文字以上、パスワードは4文字以上で入力してください'});
      return;
    }
    const {salt, hash} = hashPassword(password);
    claimedDeviceAuth = {accessId, salt, hash};
    const payload: DeviceSessionPayload = {
      sub: accessId,
      accountType: 'staff',
      staffId: accessId,
      displayName: accessId,
      isDeveloper: isDeveloperStaffId(accessId),
    };
    setDeviceCookie(res, signDeviceToken(payload));
    res.json({ok: true, accessId, ...payload});
  });

  app.post('/api/device-auth/login', async (req: Request, res: Response) => {
    const accessId = String(req.body?.accessId || '').trim();
    const password = String(req.body?.password || '');
    if (!accessId) {
      res.status(400).json({error: '会員番号またはスタッフIDを入力してください'});
      return;
    }

    // 1. Check Env Admin Credentials or Claimed Local Credentials
    const envId = process.env.APP_ACCESS_ID;
    const envPass = process.env.APP_ACCESS_PASSWORD;
    if (envId && envPass && safeEqual(accessId, envId)) {
      if (!password || !safeEqual(password, envPass)) {
        res.status(401).json({error: 'パスワードが正しくありません'});
        return;
      }
      const payload: DeviceSessionPayload = {
        sub: accessId,
        accountType: 'staff',
        staffId: accessId,
        displayName: '管理者',
        isDeveloper: isDeveloperStaffId(accessId),
      };
      setDeviceCookie(res, signDeviceToken(payload));
      res.json({ok: true, accessId, ...payload});
      return;
    }

    if (claimedDeviceAuth && safeEqual(accessId, claimedDeviceAuth.accessId)) {
      if (!password) {
        res.status(401).json({error: 'パスワードを入力してください'});
        return;
      }
      const check = hashPassword(password, claimedDeviceAuth.salt);
      if (!safeEqual(check.hash, claimedDeviceAuth.hash)) {
        res.status(401).json({error: 'パスワードが正しくありません'});
        return;
      }
      const payload: DeviceSessionPayload = {
        sub: accessId,
        accountType: 'staff',
        staffId: accessId,
        displayName: accessId,
        isDeveloper: isDeveloperStaffId(accessId),
      };
      setDeviceCookie(res, signDeviceToken(payload));
      res.json({ok: true, accessId, ...payload});
      return;
    }

    // 2. Lookup Staff ID or Member Number from Server-Side Sync Backend
    const serverSyncMode = getServerSyncMode();

    if (serverSyncMode === 'gas_webapp') {
      const gasUrl = getValidatedGasUrl();
      if (gasUrl) {
        try {
          let lookupResult:
            | {
                found: boolean;
                accountType?: 'staff' | 'member';
                staffId?: string;
                memberNo?: string;
                name?: string;
                childName?: string;
                storedPassword?: string;
                staff?: {
                  staffId?: string;
                  role?: string;
                  name?: string;
                  storedPassword?: string;
                };
                member?: {
                  memberNo?: string;
                  childName?: string;
                  storedPassword?: string;
                };
              }
            | null = null;

          const normalizedAccessId = accessId
            .replace(/[！-～]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
            .replace(/[ー―‐−]/g, '-')
            .trim();

          try {
            lookupResult = await callGasBackend(gasUrl, 'lookupAccount', {
              accessId: normalizedAccessId,
              identifier: normalizedAccessId,
            });
          } catch (err) {
            const e = err as GasSyncError;
            if (!e.message || !e.message.includes('未対応のアクション')) {
              throw err;
            }
          }

          if (lookupResult?.found && lookupResult.accountType === 'staff') {
            const staffObj = lookupResult.staff || {};
            const storedPw = staffObj.storedPassword ?? lookupResult.storedPassword ?? '';
            if (!verifyStoredStaffPassword(password, storedPw)) {
              res.status(401).json({
                error: password
                  ? 'パスワードが一致しません'
                  : 'パスワードを入力してください',
              });
              return;
            }
            const sid = staffObj.staffId || lookupResult.staffId || normalizedAccessId;
            const sname = staffObj.name || lookupResult.name || sid;
            const payload: DeviceSessionPayload = {
              sub: sid,
              accountType: 'staff',
              staffId: sid,
              displayName: sname,
              isDeveloper: isDeveloperStaffId(sid),
            };
            setDeviceCookie(res, signDeviceToken(payload));
            res.json({ok: true, accessId: sid, ...payload});
            return;
          }

          if (lookupResult?.found && lookupResult.accountType === 'member') {
            const memberObj = lookupResult.member || {};
            const storedMemberPw = memberObj.storedPassword ?? lookupResult.storedPassword ?? '';
            if (!verifyStoredStaffPassword(password, storedMemberPw)) {
              res.status(401).json({
                error: password
                  ? 'パスワードが一致しません'
                  : 'パスワードを入力してください',
              });
              return;
            }
            const mno = memberObj.memberNo || lookupResult.memberNo || '';
            if (mno) {
              const cname = memberObj.childName || lookupResult.childName || mno;
              const payload: DeviceSessionPayload = {
                sub: mno,
                accountType: 'member',
                memberNo: mno,
                displayName: cname,
              };
              setDeviceCookie(res, signDeviceToken(payload));
              res.json({ok: true, accessId: mno, ...payload});
              return;
            }
          }

          // Fallback when GAS lookupAccount is older or returned not found
          const staffAuth = await callGasBackend<{
            totalCount: number;
            match: {staffId: string; role: string; name: string; storedPassword: string} | null;
          }>(gasUrl, 'getStaffAuthRow', {
            staffId: normalizedAccessId,
            accessId: normalizedAccessId,
          }).catch(() => null);

          if (staffAuth?.match) {
            if (!verifyStoredStaffPassword(password, staffAuth.match.storedPassword || '')) {
              res.status(401).json({
                error: password
                  ? 'スタッフパスワードが一致しません'
                  : 'スタッフIDでログインするにはパスワードを入力してください',
              });
              return;
            }
            const sid = staffAuth.match.staffId;
            const payload: DeviceSessionPayload = {
              sub: sid,
              accountType: 'staff',
              staffId: sid,
              displayName: staffAuth.match.name || sid,
              isDeveloper: isDeveloperStaffId(sid),
            };
            setDeviceCookie(res, signDeviceToken(payload));
            res.json({ok: true, accessId: sid, ...payload});
            return;
          }

          if (!lookupResult) {
            const snap = await callGasBackend<Record<string, unknown>>(gasUrl, 'snapshot');
            const snapMembers = Array.isArray(snap.members)
              ? (snap.members as Partial<MemberProfile>[])
              : [];
            const matchedMember = snapMembers.find(
              (m) => !parseBoolFlag(m.deleted) && normalizeMemberIdMatch(normalizedAccessId, String(m.memberNo || '')),
            );
            if (matchedMember?.memberNo) {
              const mno = String(matchedMember.memberNo).trim();
              const payload: DeviceSessionPayload = {
                sub: mno,
                accountType: 'member',
                memberNo: mno,
                displayName: String(matchedMember.childName || mno).trim(),
              };
              setDeviceCookie(res, signDeviceToken(payload));
              res.json({ok: true, accessId: mno, ...payload});
              return;
            }
          }
        } catch (err) {
          console.error('GAS login lookup error:', err);
          res.status(502).json({
            error:
              err instanceof Error
                ? `認証照会エラー: ${err.message}`
                : 'GAS認証照会に失敗しました',
          });
          return;
        }
      }
    } else if (serverSyncMode === 'service_account') {
      try {
        const accessToken = await getServiceAccountAccessToken();
        if (accessToken) {
          const normalizedAccessId = accessId
            .replace(/[！-～]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
            .replace(/[ー―‐−]/g, '-')
            .trim();
          const [masterTitles, memberTitles] = await Promise.all([
            getSheetTitles(SERVER_CONFIG.staffSpreadsheetId, accessToken).catch((): string[] => []),
            getSheetTitles(SERVER_CONFIG.memberSpreadsheetId, accessToken).catch((): string[] => []),
          ]);
          const staffTab = masterTitles.includes('スタッフ')
            ? 'スタッフ'
            : masterTitles.includes('スタッフマスタ')
              ? 'スタッフマスタ'
              : masterTitles.includes('スタッフ一覧')
                ? 'スタッフ一覧'
                : masterTitles.find((t) => t !== '学校') || null;
          if (staffTab) {
            const staffRows = await readSheetRows(
              SERVER_CONFIG.staffSpreadsheetId,
              staffTab,
              accessToken,
            );
            const parsedStaff = parseStaffRowsInternal(staffRows);
            const staffMatch = parsedStaff.find(
              (st) => !st.deleted && normalizeStaffIdCompare(st.staffId, normalizedAccessId),
            );
            if (staffMatch) {
              if (!verifyStoredStaffPassword(password, staffMatch.storedPassword)) {
                res.status(401).json({
                  error: password
                    ? 'スタッフパスワードが一致しません'
                    : 'スタッフIDでログインするにはパスワードを入力してください',
                });
                return;
              }
              const sid = staffMatch.staffId;
              const sname = staffMatch.name || sid;
              const payload: DeviceSessionPayload = {
                sub: sid,
                accountType: 'staff',
                staffId: sid,
                displayName: sname,
                isDeveloper: isDeveloperStaffId(sid),
              };
              setDeviceCookie(res, signDeviceToken(payload));
              res.json({ok: true, accessId: sid, ...payload});
              return;
            }
          }

          const profileTab = findSheetTitleByAliases(
            memberTitles,
            MEMBER_SHEET_TITLE,
            MEMBER_SHEET_LEGACY_TITLES,
          );
          if (profileTab) {
            const profileRows = await readSheetRows(
              SERVER_CONFIG.memberSpreadsheetId,
              profileTab,
              accessToken,
            );
            const headerRow = profileRows[0] || [];
            const members = profileRows
              .slice(1)
              .filter((r) => r.some((c) => String(c || '').trim() !== ''))
              .map((r, i) => rowToMember(r, i, headerRow));
            const matchedMember = members.find(
              (m) => !m.deleted && normalizeMemberIdMatch(accessId, m.memberNo),
            );
            if (matchedMember) {
              if (!verifyStoredStaffPassword(password, matchedMember.storedPassword)) {
                res.status(401).json({
                  error: password
                    ? 'パスワードが一致しません'
                    : 'パスワードを入力してください',
                });
                return;
              }
              const payload: DeviceSessionPayload = {
                sub: matchedMember.memberNo,
                accountType: 'member',
                memberNo: matchedMember.memberNo,
                displayName: matchedMember.childName || matchedMember.memberNo,
              };
              setDeviceCookie(res, signDeviceToken(payload));
              res.json({ok: true, accessId: matchedMember.memberNo, ...payload});
              return;
            }
          }
        }
      } catch (err) {
        console.error('Service Account login lookup error:', err);
        res.status(502).json({error: '名簿照会に失敗しました。しばらくしてから再度お試しください'});
        return;
      }
    }

    if (serverSyncMode === 'none' && !envId && !claimedDeviceAuth) {
      res.status(409).json({error: '初回セットアップが必要です'});
      return;
    }

    res.status(401).json({error: '会員番号またはスタッフIDが見つかりません（パスワードもご確認ください）'});
  });

  app.post('/api/device-auth/logout', (_req: Request, res: Response) => {
    clearDeviceCookie(res);
    res.json({ok: true});
  });

  // ---------- 2. GAS Code Reveal (Developer ID 99 skips passcode; others require 8800) ----------
  app.post('/api/gas/code', requireDeviceAuth, (req: Request, res: Response) => {
    const session = (req as AuthenticatedRequest).deviceSession;
    const isDev = Boolean(
      session &&
        session.accountType === 'staff' &&
        (session.isDeveloper || isDeveloperStaffId(session.staffId || session.sub)),
    );
    if (!isDev) {
      const passcode = String(req.body?.passcode || '').trim();
      const expected = process.env.GAS_CODE_PASSCODE || '8800';
      if (!safeEqual(passcode, expected)) {
        res.status(403).json({error: 'パスワードが一致しません'});
        return;
      }
    }
    const code = buildGasSourceCode({
      memberSpreadsheetId: SERVER_CONFIG.memberSpreadsheetId,
      staffSpreadsheetId: SERVER_CONFIG.staffSpreadsheetId,
      bookingSpreadsheetId: SERVER_CONFIG.bookingSpreadsheetId,
      logSpreadsheetId: SERVER_CONFIG.logSpreadsheetId,
      formId: SERVER_CONFIG.googleFormId,
      calendarId: SERVER_CONFIG.googleCalendarId,
      profileFolderId: SERVER_CONFIG.driveFolders.profile,
      sessionFolderId: SERVER_CONFIG.driveFolders.session,
      staffFolderId: SERVER_CONFIG.driveFolders.staff,
    });
    res.json({code});
  });

  // ---------- 3. GAS Web App Trigger (SSRF-validated) ----------
  app.post('/api/gas/trigger', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const gasUrl = getValidatedGasUrl();
    if (!gasUrl) {
      res.status(400).json({
        error: 'GAS_WEBAPP_URL がシークレットに設定されていません。設定画面最下部のコードアイコンからGASコードをコピーしてデプロイしてください。',
      });
      return;
    }
    const action = String(req.body?.action || 'syncFreee');
    if (!['syncFreee', 'previewFreee', 'importFreee'].includes(action)) {
      res.status(400).json({error: '不正なアクションです'});
      return;
    }
    const secret = (process.env.GAS_API_SECRET || '').trim();
    const gasPayload: Record<string, unknown> = {action, ...(secret ? {secret} : {})};
    if (action === 'importFreee') {
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      if (rawItems.length === 0 || rawItems.length > 200) {
        res.status(400).json({error: '取り込む明細を1件以上選択してください'});
        return;
      }
      gasPayload.items = rawItems.map((it: Record<string, unknown>) => ({
        txId: String(it?.txId || '').trim(),
        date: String(it?.date || '').trim(),
        amount: Number(it?.amount || 0),
        payerName: String(it?.payerName || '').trim(),
        memberNo: String(it?.memberNo || '').trim(),
      }));
      gasPayload.actor = String(req.body?.actor || '').trim() || 'アプリ';
    }
    try {
      const response = await fetch(gasUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(gasPayload),
      });
      const text = await response.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
      const gasOk = response.ok && (parsed ? parsed.ok !== false && !parsed.error : true);
      const imported = typeof parsed?.imported === 'number' ? parsed.imported : undefined;
      const matchedCount = typeof parsed?.matchedCount === 'number' ? parsed.matchedCount : undefined;
      const unmatchedCount =
        typeof parsed?.unmatchedCount === 'number' ? parsed.unmatchedCount : undefined;
      const skippedCount = typeof parsed?.skippedCount === 'number' ? parsed.skippedCount : undefined;
      const totalFetched = typeof parsed?.totalFetched === 'number' ? parsed.totalFetched : undefined;
      const newCount = typeof parsed?.newCount === 'number' ? parsed.newCount : undefined;
      const alreadyImportedCount =
        typeof parsed?.alreadyImportedCount === 'number' ? parsed.alreadyImportedCount : undefined;
      const lookbackDays = typeof parsed?.lookbackDays === 'number' ? parsed.lookbackDays : undefined;
      const items = Array.isArray(parsed?.items) ? parsed.items : undefined;
      const tokenRefreshed = Boolean(parsed?.tokenRefreshed);
      const status = typeof parsed?.status === 'number' ? parsed.status : undefined;
      const message =
        typeof parsed?.message === 'string'
          ? parsed.message
          : typeof parsed?.error === 'string'
            ? parsed.error
            : undefined;
      const needsGasUpdate = Boolean(message && message.includes('未対応のアクションです'));

      if (gasOk && (action === 'syncFreee' || action === 'importFreee')) {
        invalidateWorkspaceCaches({snapshot: true});
      }

      res.json({
        ok: gasOk,
        items,
        imported,
        matchedCount,
        unmatchedCount,
        skippedCount,
        totalFetched,
        newCount,
        alreadyImportedCount,
        lookbackDays,
        tokenRefreshed,
        status,
        message,
        needsGasUpdate,
        result: text.slice(0, 1000),
      });
    } catch (err) {
      res.status(502).json({error: 'GAS連携呼び出しに失敗しました', detail: String(err)});
    }
  });

  // ---------- 4. Full Workspace Snapshot (Members, Payments, Tickets, Attendance, Staff, Schedules, Logs) ----------
  app.get('/api/workspace/snapshot', requireDeviceAuth, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const session = (req as AuthenticatedRequest).deviceSession;
    const force = req.query.force === '1' || req.query.force === 'true';

    if (auth.mode === 'gas') {
      try {
        let snap: Record<string, unknown>;
        if (!force && snapshotCacheEntry && snapshotCacheEntry.expiresAt > Date.now()) {
          snap = snapshotCacheEntry.data;
        } else {
          if (!snapshotInFlight || force) {
            snapshotInFlight = callGasBackend<Record<string, unknown>>(auth.gasUrl, 'snapshot')
              .then((data) => {
                snapshotCacheEntry = {data, expiresAt: Date.now() + SNAPSHOT_TTL_MS};
                return data;
              })
              .finally(() => {
                snapshotInFlight = null;
              });
          }
          snap = await snapshotInFlight;
        }
        const isDeveloper = Boolean(
          session &&
            session.accountType === 'staff' &&
            (session.isDeveloper || isDeveloperStaffId(session.staffId || session.sub)),
        );
        const rawSchools: SchoolRecord[] = Array.isArray(snap.schools)
          ? (snap.schools as SchoolRecord[]).map((s) => ({
              ...s,
              shortName: (s.shortName || '').trim() || deriveSchoolShortName(s.name || ''),
              phone: normalizeJapanPhone(s.phone || ''),
              deleted: parseBoolFlag(s.deleted),
            }))
          : [];
        const rawMembers = Array.isArray(snap.members)
          ? (snap.members as Partial<MemberProfile>[])
          : [];
        const normalizedMembers = rawMembers.map((m, idx) =>
          normalizeMemberObject(m, idx, rawSchools),
        );
        const parsedGasTicketMasters: TicketMasterRecord[] =
          Array.isArray(snap.ticketMasters) && snap.ticketMasters.length > 0
            ? (snap.ticketMasters as TicketMasterRecord[]).map((tm) => {
                const cnt = Number(tm.usableCount);
                return {
                  name: String(tm.name || '').trim(),
                  availableSlots: String(tm.availableSlots || '').trim(),
                  usableCount: Number.isFinite(cnt) && cnt >= 0 ? Math.floor(cnt) : 1,
                  validityRule: String(tm.validityRule || '').trim(),
                  price: Math.max(0, Number(tm.price) || 0),
                  deleted: parseBoolFlag(tm.deleted),
                };
              })
            : [];
        const rawTicketMasters: TicketMasterRecord[] =
          parsedGasTicketMasters.length > 0 &&
          !isLegacyDefaultTicketMasterSet(parsedGasTicketMasters)
            ? parsedGasTicketMasters
            : DEFAULT_TICKET_MASTERS.map((tm) => ({...tm}));
        const fullData = {
          members: normalizedMembers,
          payments: ((snap.payments as PaymentRecord[]) || []).map((p) => ({
            ...p,
            memberNo: formatMemberNo3Digit(p.memberNo),
            paymentMethod: normalizePaymentMethod(p.paymentMethod),
            payerName: toHalfWidthKatakana(p.payerName),
            deleted: parseBoolFlag(p.deleted),
          })),
          tickets: ((snap.tickets as TicketRecord[]) || []).map((t) => ({
            ...t,
            memberNo: formatMemberNo3Digit(t.memberNo),
            price: Math.max(0, Number(t.price ?? 0) || 0),
            deleted: parseBoolFlag(t.deleted),
          })),
          attendances: ((snap.attendances as AttendanceRecord[]) || []).map((a) => ({
            ...a,
            memberNo: formatMemberNo3Digit(a.memberNo),
            deleted: parseBoolFlag(a.deleted),
          })),
          staff: ((snap.staff as StaffMember[]) || []).map((st) => ({
            ...st,
            memberNos: parseStringList(st.memberNos).map((no) => formatMemberNo3Digit(no) || no),
            deleted: parseBoolFlag(st.deleted),
          })),
          schools: rawSchools,
          ticketMasters: rawTicketMasters,
          schedules: ((snap.schedules as ScheduleSession[]) || []).map((sc) => ({
            ...sc,
            announcementText: String(sc.announcementText || ''),
            announcementUrl: String(sc.announcementUrl || ''),
            deleted: parseBoolFlag(sc.deleted),
          })),
          sessionRecords: ((snap.sessionRecords as SessionRecord[]) || []).map((rec) => ({
            ...rec,
            scheduleId: String(rec.scheduleId || ''),
            participants: Array.isArray(rec.participants) ? rec.participants : splitMulti(String(rec.participants || '')),
            staffNames: Array.isArray(rec.staffNames) ? rec.staffNames : splitMulti(String(rec.staffNames || '')),
            mediaFileIds: Array.isArray(rec.mediaFileIds) ? rec.mediaFileIds : splitMulti(String(rec.mediaFileIds || '')),
            memo: String(rec.memo || ''),
            deleted: parseBoolFlag(rec.deleted),
          })),
          logs: (snap.logs as ActivityLog[]) || [],
        };
        const roleFiltered = filterDeletedForRole(fullData, isDeveloper);
        const scoped =
          session?.accountType === 'member' && session.memberNo
            ? scopeSnapshotForMember(roleFiltered, session.memberNo)
            : roleFiltered;
        res.json({
          ...scoped,
          syncedAt: snap.syncedAt || new Date().toISOString(),
          warnings: snap.warnings || [],
          needsReauth: false,
        });
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({
          error: e.message || 'GAS経由のデータ読み込みに失敗しました',
          needsGasUpdate: Boolean(e.needsGasUpdate),
        });
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const sheetChecks = await Promise.allSettled([
        getSheetTitles(SERVER_CONFIG.memberSpreadsheetId, accessToken),
        getSheetTitles(SERVER_CONFIG.staffSpreadsheetId, accessToken),
        getSheetTitles(SERVER_CONFIG.bookingSpreadsheetId, accessToken),
        getSheetTitles(SERVER_CONFIG.logSpreadsheetId, accessToken),
      ]);

      const fileLabels = ['会員名簿', 'スタッフ名簿', '予約帳', 'ログ'];
      const titlesList: string[][] = [[], [], [], []];
      const forbiddenLabels: string[] = [];
      const otherErrors: string[] = [];

      for (let i = 0; i < sheetChecks.length; i++) {
        const result = sheetChecks[i];
        if (result.status === 'fulfilled') {
          titlesList[i] = result.value;
        } else {
          const err = result.reason as {status?: number; message?: string};
          if (err?.status === 401) {
            res.status(401).json({error: 'Google認証の有効期限が切れました。再度サインインしてください。'});
            return;
          }
          if (err?.status === 403) {
            forbiddenLabels.push(fileLabels[i]);
          } else {
            otherErrors.push(`${fileLabels[i]}: ${err?.message || '読込エラー'}`);
          }
        }
      }

      const warnings: string[] = [];
      let needsReauth = false;

      if (forbiddenLabels.length > 0) {
        needsReauth = true;
        let missingSheetsScope = false;
        let tokenEmail = '';
        try {
          const infoRes = await fetch(
            `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
          );
          if (infoRes.ok) {
            const info = (await infoRes.json()) as {scope?: string; email?: string};
            tokenEmail = info.email || '';
            const scopes = String(info.scope || '').split(/\s+/);
            if (!scopes.includes('https://www.googleapis.com/auth/spreadsheets')) {
              missingSheetsScope = true;
            }
          }
        } catch {
          // Ignore tokeninfo diagnostic failure
        }

        if (missingSheetsScope) {
          warnings.push(
            'Googleスプレッドシートへのアクセス許可が付与されていません。「権限を再承認／アカウント切替」を押し、同意画面ですべてのチェックボックスをオンにしてサインインしてください。',
          );
        } else {
          warnings.push(
            `「${forbiddenLabels.join('・')}」のアクセス権限がありません（403）。${
              tokenEmail ? `現在サインイン中の ${tokenEmail} に` : 'サインイン中のGoogleアカウントに'
            }対象スプレッドシートの編集権限を共有するか、オーナーアカウントへ切り替えて再度お試しください。`,
          );
        }
      }

      if (otherErrors.length > 0) {
        warnings.push(...otherErrors);
      }

      const [memberTitles, masterTitles, bookingTitles, logTitles] = titlesList;

      let profileTab = findSheetTitleByAliases(
        memberTitles,
        MEMBER_SHEET_TITLE,
        MEMBER_SHEET_LEGACY_TITLES,
      );
      if (memberTitles.length > 0 && !memberTitles.includes(MEMBER_SHEET_TITLE)) {
        try {
          profileTab = await ensureSheetExists(
            SERVER_CONFIG.memberSpreadsheetId,
            MEMBER_SHEET_TITLE,
            PROFILE_HEADERS,
            accessToken,
            true,
            MEMBER_SHEET_LEGACY_TITLES,
          );
        } catch {
          // Keep resolved tab on read-only fallback
        }
      }
      let paymentTab = findOptionalSheetTitleByAliases(
        memberTitles,
        PAYMENT_SHEET_TITLE,
        PAYMENT_SHEET_LEGACY_TITLES,
      );
      if (paymentTab && paymentTab !== PAYMENT_SHEET_TITLE) {
        try {
          paymentTab = await ensureSheetExists(
            SERVER_CONFIG.memberSpreadsheetId,
            PAYMENT_SHEET_TITLE,
            PAYMENT_HEADERS,
            accessToken,
            false,
            PAYMENT_SHEET_LEGACY_TITLES,
          );
        } catch {
          // Keep resolved tab on read-only fallback
        }
      }
      let ticketTab = findOptionalSheetTitleByAliases(
        memberTitles,
        TICKET_SHEET_TITLE,
        TICKET_SHEET_LEGACY_TITLES,
      );
      if (ticketTab && ticketTab !== TICKET_SHEET_TITLE) {
        try {
          ticketTab = await ensureSheetExists(
            SERVER_CONFIG.memberSpreadsheetId,
            TICKET_SHEET_TITLE,
            TICKET_HEADERS,
            accessToken,
            false,
            TICKET_SHEET_LEGACY_TITLES,
          );
        } catch {
          // Keep resolved tab on read-only fallback
        }
      }
      const attendanceTab = memberTitles.includes('参加履歴') ? '参加履歴' : null;
      const staffTab = masterTitles.includes('スタッフ')
        ? 'スタッフ'
        : masterTitles.includes('スタッフマスタ')
          ? 'スタッフマスタ'
          : masterTitles.includes('スタッフ一覧')
            ? 'スタッフ一覧'
            : null;
      const schoolTab = masterTitles.includes('学校') ? '学校' : null;
      const ticketMasterTab = masterTitles.includes('チケット') ? 'チケット' : null;
      let scheduleTab = findSheetTitleByAliases(
        bookingTitles,
        BOOKING_SHEET_TITLE,
        BOOKING_SHEET_LEGACY_TITLES,
      );
      if (bookingTitles.length > 0 && !bookingTitles.includes(BOOKING_SHEET_TITLE)) {
        try {
          scheduleTab = await ensureSheetExists(
            SERVER_CONFIG.bookingSpreadsheetId,
            BOOKING_SHEET_TITLE,
            SCHEDULE_HEADERS,
            accessToken,
            true,
            BOOKING_SHEET_LEGACY_TITLES,
          );
        } catch {
          // Keep resolved tab on read-only fallback
        }
      }
      let sessionRecordTab = findOptionalSheetTitleByAliases(
        bookingTitles,
        SESSION_RECORD_SHEET_TITLE,
        SESSION_RECORD_SHEET_LEGACY_TITLES,
      );
      if (sessionRecordTab && sessionRecordTab !== SESSION_RECORD_SHEET_TITLE) {
        try {
          sessionRecordTab = await ensureSheetExists(
            SERVER_CONFIG.bookingSpreadsheetId,
            SESSION_RECORD_SHEET_TITLE,
            SESSION_RECORD_HEADERS,
            accessToken,
            false,
            SESSION_RECORD_SHEET_LEGACY_TITLES,
          );
        } catch {
          // Keep resolved tab on read-only fallback
        }
      }
      const logTab = logTitles.includes('操作変更履歴') ? '操作変更履歴' : logTitles[0];

      const [
        profileRows,
        paymentRows,
        ticketRows,
        attendanceRows,
        staffRows,
        schoolRowsRaw,
        ticketMasterRowsRaw,
        scheduleRows,
        sessionRecordRows,
        logRows,
      ] = await Promise.all([
        profileTab ? readSheetRows(SERVER_CONFIG.memberSpreadsheetId, profileTab, accessToken) : [],
        paymentTab ? readSheetRows(SERVER_CONFIG.memberSpreadsheetId, paymentTab, accessToken) : [],
        ticketTab ? readSheetRows(SERVER_CONFIG.memberSpreadsheetId, ticketTab, accessToken) : [],
        attendanceTab ? readSheetRows(SERVER_CONFIG.memberSpreadsheetId, attendanceTab, accessToken) : [],
        staffTab ? readSheetRows(SERVER_CONFIG.staffSpreadsheetId, staffTab, accessToken) : [],
        schoolTab ? readSheetRows(SERVER_CONFIG.staffSpreadsheetId, schoolTab, accessToken) : [],
        ticketMasterTab
          ? readSheetRows(SERVER_CONFIG.staffSpreadsheetId, ticketMasterTab, accessToken)
          : [],
        scheduleTab ? readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, scheduleTab, accessToken) : [],
        sessionRecordTab
          ? readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, sessionRecordTab, accessToken)
          : [],
        logTab ? readSheetRows(SERVER_CONFIG.logSpreadsheetId, logTab, accessToken) : [],
      ]);

      const schools: SchoolRecord[] = parseSchoolRows(schoolRowsRaw);
      let ticketMasters: TicketMasterRecord[] = parseTicketMasterRows(ticketMasterRowsRaw);
      if (ticketMasters.length === 0 || isLegacyDefaultTicketMasterSet(ticketMasters)) {
        ticketMasters = DEFAULT_TICKET_MASTERS.map((tm) => ({...tm}));
        if (session?.accountType === 'staff') {
          try {
            const tmTab = await ensureSheetExists(
              SERVER_CONFIG.staffSpreadsheetId,
              'チケット',
              TICKET_MASTER_HEADERS,
              accessToken,
              false,
            );
            await clearAndWriteSheet(
              SERVER_CONFIG.staffSpreadsheetId,
              tmTab,
              [TICKET_MASTER_HEADERS, ...ticketMasters.map(ticketMasterToRow)],
              accessToken,
            );
          } catch (tmSeedErr) {
            console.warn('Auto ticket master seed skipped:', tmSeedErr);
          }
        }
      }

      const profileHeaderRow = profileRows[0] || [];
      const rawDataRows = profileRows
        .slice(1)
        .filter((r) => r.some((c) => String(c || '').trim() !== ''));
      const membersInternal: MemberInternalRow[] = rawDataRows
        .map((r, i) => rowToMember(r, i, profileHeaderRow, schools))
        .sort((a, b) => a.sortOrder - b.sortOrder);

      const payments: PaymentRecord[] = parsePaymentRows(paymentRows);
      const tickets: TicketRecord[] = parseTicketRows(ticketRows);
      const attendances: AttendanceRecord[] = parseAttendanceRows(attendanceRows);
      const staffInternal = parseStaffRowsInternal(staffRows);

      // Auto-save split names, Master-matched schools, password column, and 3-digit memberNo format across linked sheets
      if (profileTab && rawDataRows.length > 0 && session?.accountType === 'staff') {
        const colIdx = (label: string) =>
          profileHeaderRow.findIndex((h) => String(h || '').trim() === label);
        const rawNoCol = colIdx('会員番号');
        const rawSchoolCol = colIdx('学校名');
        const rawChildLastCol = colIdx('お子さまの姓');
        const rawChildFirstCol = colIdx('お子さまの名');
        const rawKanaLastCol = colIdx('姓ふりがな');
        const rawKanaFirstCol = colIdx('名ふりがな');
        const hasSplitSchema =
          rawChildLastCol >= 0 &&
          rawChildFirstCol >= 0 &&
          rawKanaLastCol >= 0 &&
          rawKanaFirstCol >= 0;
        const hasPasswordCol = colIdx('パスワード') >= 0;
        const hasDeprecatedCols =
          colIdx('お子さまの名前') >= 0 ||
          colIdx('ふりがな') >= 0 ||
          colIdx('ふりがな（せい）') >= 0 ||
          colIdx('ふりがな（めい）') >= 0;

        let needsMigrationSave = !hasSplitSchema || !hasPasswordCol || hasDeprecatedCols;
        let needsMemberNoCascade = false;

        // Detect legacy non-3-digit member numbers (e.g. AT-0001 or bare "1")
        for (let i = 0; i < rawDataRows.length; i++) {
          const rawR = rawDataRows[i];
          const rawNo = rawNoCol >= 0 ? String(rawR[rawNoCol] || '').trim() : String(rawR[0] || '').trim();
          const formattedNo = formatMemberNo3Digit(rawNo);
          if (rawNo && formattedNo && rawNo !== formattedNo) {
            needsMigrationSave = true;
            needsMemberNoCascade = true;
          }
          const parsed = rowToMember(rawR, i, profileHeaderRow, schools);
          const rawSch = rawSchoolCol >= 0 ? String(rawR[rawSchoolCol] || '').trim() : '';
          const rawCL = rawChildLastCol >= 0 ? String(rawR[rawChildLastCol] || '').trim() : '';
          const rawCF = rawChildFirstCol >= 0 ? String(rawR[rawChildFirstCol] || '').trim() : '';
          const rawKL = rawKanaLastCol >= 0 ? String(rawR[rawKanaLastCol] || '').trim() : '';
          const rawKF = rawKanaFirstCol >= 0 ? String(rawR[rawKanaFirstCol] || '').trim() : '';
          if (
            (parsed.schoolName && parsed.schoolName !== rawSch) ||
            (parsed.childLastName && parsed.childLastName !== rawCL) ||
            (parsed.childFirstName && parsed.childFirstName !== rawCF) ||
            (parsed.furiganaLast && parsed.furiganaLast !== rawKL) ||
            (parsed.furiganaFirst && parsed.furiganaFirst !== rawKF)
          ) {
            needsMigrationSave = true;
          }
        }

        // Also check linked sheets for legacy memberNo format
        const hasLegacyNoInRows = (rowsArr: string[][], col = 1) =>
          rowsArr.slice(1).some((r) => {
            const v = String(r[col] || '').trim();
            return Boolean(v && formatMemberNo3Digit(v) !== v);
          });
        const payHeaderSet = new Set((paymentRows[0] || []).map((h) => String(h || '').trim()));
        const payHeaderLegacy =
          Boolean(paymentTab && paymentRows.length > 0) &&
          (!payHeaderSet.has('入金区分') || !payHeaderSet.has('振込名'));
        const payLegacy = Boolean(paymentTab && (hasLegacyNoInRows(paymentRows, 1) || payHeaderLegacy));
        const tktLegacy = ticketTab && hasLegacyNoInRows(ticketRows, 1);
        const attLegacy = attendanceTab && hasLegacyNoInRows(attendanceRows, 1);
        const staffMemberCol = (staffRows[0] || []).findIndex((h) => String(h || '').trim() === 'スタッフ会員');
        const stLegacy =
          staffTab &&
          staffMemberCol >= 0 &&
          staffRows.slice(1).some((r) => {
            const vals = parseStringList(r[staffMemberCol]);
            return vals.some((v) => formatMemberNo3Digit(v) !== v);
          });

        if (needsMigrationSave) {
          try {
            await clearAndWriteSheet(
              SERVER_CONFIG.memberSpreadsheetId,
              profileTab,
              [PROFILE_HEADERS, ...membersInternal.map(memberToRow)],
              accessToken,
            );
          } catch (migErr) {
            console.warn('Auto profile migration write skipped:', migErr);
          }
        }
        if (needsMemberNoCascade || payLegacy) {
          if (paymentTab && (payments.length > 0 || payHeaderLegacy)) {
            await clearAndWriteSheet(
              SERVER_CONFIG.memberSpreadsheetId,
              paymentTab,
              [PAYMENT_HEADERS, ...payments.map(paymentToRow)],
              accessToken,
            ).catch(() => undefined);
          }
        }
        if (needsMemberNoCascade || tktLegacy) {
          if (ticketTab && tickets.length > 0) {
            await clearAndWriteSheet(
              SERVER_CONFIG.memberSpreadsheetId,
              ticketTab,
              [TICKET_HEADERS, ...tickets.map(ticketToRow)],
              accessToken,
            ).catch(() => undefined);
          }
        }
        if (needsMemberNoCascade || attLegacy) {
          if (attendanceTab && attendances.length > 0) {
            await clearAndWriteSheet(
              SERVER_CONFIG.memberSpreadsheetId,
              attendanceTab,
              [ATTENDANCE_HEADERS, ...attendances.map(attendanceToRow)],
              accessToken,
            ).catch(() => undefined);
          }
        }
        if (needsMemberNoCascade || stLegacy) {
          if (staffTab && staffInternal.length > 0) {
            await clearAndWriteSheet(
              SERVER_CONFIG.staffSpreadsheetId,
              staffTab,
              [STAFF_HEADERS, ...staffInternal.map(staffInternalToRow)],
              accessToken,
            ).catch(() => undefined);
          }
        }
      }

      const staff: StaffMember[] = staffInternal
        .map(staffInternalToPublic)
        .sort((a, b) => a.sortOrder - b.sortOrder);

      const scheduleHeaderRow = scheduleRows[0] || [];
      const schedules: ScheduleSession[] = scheduleRows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToSchedule(r, i, scheduleHeaderRow))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.date.localeCompare(b.date));

      if (scheduleTab && scheduleRows.length > 0 && session?.accountType === 'staff') {
        const schedHeaderSet = new Set(scheduleHeaderRow.map((h) => String(h || '').trim()));
        if (!schedHeaderSet.has('告知文') || !schedHeaderSet.has('告知リンクURL')) {
          await clearAndWriteSheet(
            SERVER_CONFIG.bookingSpreadsheetId,
            scheduleTab,
            [SCHEDULE_HEADERS, ...schedules.map(scheduleToRow)],
            accessToken,
          ).catch(() => undefined);
        }
      }

      const sessionRecordHeaderRow = sessionRecordRows[0] || [];
      const sessionRecords: SessionRecord[] = sessionRecordRows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToSessionRecord(r, i, sessionRecordHeaderRow))
        .sort((a, b) => b.date.localeCompare(a.date) || a.time.localeCompare(b.time));

      if (!sessionRecordTab && bookingTitles.length > 0 && session?.accountType === 'staff') {
        await ensureSheetExists(
          SERVER_CONFIG.bookingSpreadsheetId,
          SESSION_RECORD_SHEET_TITLE,
          SESSION_RECORD_HEADERS,
          accessToken,
          false,
          SESSION_RECORD_SHEET_LEGACY_TITLES,
        ).catch(() => undefined);
      }

      const logs: ActivityLog[] = logRows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r) => ({
          timestamp: String(r[0] || ''),
          actor: String(r[1] || ''),
          category: String(r[2] || ''),
          action: String(r[3] || ''),
          detail: String(r[4] || ''),
        }))
        .reverse()
        .slice(0, 200);

      const isDeveloper = Boolean(
        session &&
          session.accountType === 'staff' &&
          (session.isDeveloper || isDeveloperStaffId(session.staffId || session.sub)),
      );
      const members: MemberProfile[] = membersInternal.map(memberInternalToPublic);
      const fullData = {
        members,
        payments,
        tickets,
        attendances,
        staff,
        schools,
        ticketMasters,
        schedules,
        sessionRecords,
        logs,
      };
      const roleFiltered = filterDeletedForRole(fullData, isDeveloper);
      const scoped =
        session?.accountType === 'member' && session.memberNo
          ? scopeSnapshotForMember(roleFiltered, session.memberNo)
          : roleFiltered;

      res.json({
        ...scoped,
        syncedAt: new Date().toISOString(),
        warnings,
        needsReauth,
      });
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      if (e.status === 401) {
        res.status(401).json({error: 'Google認証の有効期限が切れました。再度サインインしてください。'});
        return;
      }
      console.error('Snapshot load error:', err);
      res.status(e.status || 500).json({error: e.message || 'スプレッドシートの読み込みに失敗しました'});
    }
  });

  // ---------- 5. Save / Reorder Members ----------
  app.post('/api/workspace/members/save', requireDeviceAuth, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const session = (req as AuthenticatedRequest).deviceSession;
    const rawMember = req.body?.member as Partial<MemberProfile> | undefined;
    const actor = String(req.body?.actor || 'スタッフ');
    const newSchoolInfo = req.body?.newSchoolInfo as Partial<SchoolRecord> | undefined;
    const rawPreviousMemberNo = String(req.body?.previousMemberNo || '').trim();
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    let hashedMemberPassword = '';
    if (rawPassword) {
      const hashed = hashPassword(rawPassword);
      hashedMemberPassword = `scrypt:${hashed.salt}:${hashed.hash}`;
    }
    const normalizedInput = rawMember ? normalizeMemberObject(rawMember) : null;
    if (!normalizedInput || (!normalizedInput.childName && !normalizedInput.childLastName)) {
      res.status(400).json({error: 'お子さまの姓・名を入力してください'});
      return;
    }

    async function loadAllMembersForAuthCheck(): Promise<MemberProfile[]> {
      if (auth!.mode === 'gas') {
        const snap = await callGasBackend<Record<string, unknown>>(auth!.gasUrl, 'snapshot');
        const rawMembers = Array.isArray(snap.members)
          ? (snap.members as Partial<MemberProfile>[])
          : [];
        return rawMembers.map((m, idx) => normalizeMemberObject(m, idx));
      }
      const tab = await ensureSheetExists(
        SERVER_CONFIG.memberSpreadsheetId,
        MEMBER_SHEET_TITLE,
        PROFILE_HEADERS,
        auth!.accessToken,
        true,
        MEMBER_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, auth!.accessToken);
      const headerRow = rows[0] || [];
      return rows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToMember(r, i, headerRow));
    }

    let memberPayloadToSave: MemberProfile = normalizedInput;
    const isMemberSession = session?.accountType === 'member';
    const effectivePreviousMemberNo = isMemberSession ? '' : formatMemberNo3Digit(rawPreviousMemberNo);
    if (isMemberSession) {
      if (!session?.memberNo) {
        res.status(403).json({error: 'ご家族の会員情報のみ編集できます'});
        return;
      }
      try {
        const allMembers = await loadAllMembersForAuthCheck();
        const allowedFamily = resolveFamilyMembers([session.memberNo], allMembers);
        const targetExisting = allowedFamily.find((m) =>
          normalizeMemberIdMatch(m.memberNo, normalizedInput.memberNo),
        );
        if (!targetExisting) {
          res.status(403).json({error: 'ご家族の会員情報のみ編集できます'});
          return;
        }
        // Preserve admin-only fields, memberNo, and family links so member accounts cannot escalate privileges
        memberPayloadToSave = {
          ...normalizedInput,
          memberNo: targetExisting.memberNo,
          snsConsent: targetExisting.snsConsent,
          guideCheckedDate: targetExisting.guideCheckedDate,
          guideApprovedDate: targetExisting.guideApprovedDate,
          firstAttendanceDate: targetExisting.firstAttendanceDate,
          initialFormSubmittedDate: targetExisting.initialFormSubmittedDate,
          firstBookingDate: targetExisting.firstBookingDate,
          initialFeePaidDate: targetExisting.initialFeePaidDate,
          insuranceRegisteredDate: targetExisting.insuranceRegisteredDate,
          lineId: targetExisting.lineId,
          soloAttendance: targetExisting.soloAttendance,
          insuranceNotes: targetExisting.insuranceNotes,
          staffMemo: targetExisting.staffMemo,
          familyMemberNos: targetExisting.familyMemberNos,
          sortOrder: targetExisting.sortOrder,
          deleted: targetExisting.deleted,
        };
      } catch (err) {
        const e = err as {status?: number; message?: string};
        res.status(e.status || 502).json({error: e.message || '権限確認に失敗しました'});
        return;
      }
    } else {
      const requestedRawNo = String(rawMember?.memberNo || '').trim();
      if (requestedRawNo) {
        const formattedReqNo = formatMemberNo3Digit(requestedRawNo);
        if (!/^\d{3,}$/.test(formattedReqNo)) {
          res.status(400).json({error: '会員番号は3桁の数字（例: 001）で入力してください'});
          return;
        }
        memberPayloadToSave = {...memberPayloadToSave, memberNo: formattedReqNo};
      } else {
        memberPayloadToSave = {...memberPayloadToSave, memberNo: ''};
      }
    }

    if (auth.mode === 'gas') {
      try {
        const result = await callGasBackend<{
          ok: boolean;
          member: MemberProfile;
          cascaded?: boolean;
          cascadeSummary?: MemberNoCascadeSummary;
        }>(
          auth.gasUrl,
          'saveMember',
          {
            member: memberPayloadToSave,
            previousMemberNo: effectivePreviousMemberNo || undefined,
            hashedPassword: hashedMemberPassword || undefined,
            actor,
            syncFamilyLinks: !isMemberSession,
            newSchoolShortName: newSchoolInfo?.shortName || '',
            newSchoolAddress: newSchoolInfo?.address || '',
            newSchoolPhone: normalizeJapanPhone(newSchoolInfo?.phone || ''),
            newSchoolCategory: newSchoolInfo?.category || '',
            newSchoolMunicipality: newSchoolInfo?.municipality || '',
          },
        );
        invalidateWorkspaceCaches({snapshot: true});
        res.json({
          ok: true,
          member: normalizeMemberObject(result.member),
          cascaded: Boolean(result.cascaded),
          cascadeSummary: result.cascadeSummary,
        });
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || '会員情報の保存に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      let existingSchools: SchoolRecord[] = [];
      try {
        const sRows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, '学校', accessToken);
        existingSchools = parseSchoolRows(sRows);
      } catch {
        // Ignore if school tab not accessible
      }

      const tab = await ensureSheetExists(
        SERVER_CONFIG.memberSpreadsheetId,
        MEMBER_SHEET_TITLE,
        PROFILE_HEADERS,
        accessToken,
        true,
        MEMBER_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
      const headerRow = rows[0] || [];
      const list = rows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToMember(r, i, headerRow, existingSchools));

      const lookupNo = effectivePreviousMemberNo || memberPayloadToSave.memberNo;
      const existingIdx = lookupNo
        ? list.findIndex((m) => normalizeMemberIdMatch(m.memberNo, lookupNo))
        : -1;
      const previousNo = existingIdx >= 0 ? list[existingIdx].memberNo : '';
      const assignedNo =
        memberPayloadToSave.memberNo?.trim() ||
        previousNo ||
        allocateNextMemberNo3Digit(list.map((m) => m.memberNo));

      // Reject duplicate 3-digit memberNo assigned to a different member
      const collisionIdx = list.findIndex(
        (m, idx) => idx !== existingIdx && normalizeMemberIdMatch(m.memberNo, assignedNo),
      );
      if (collisionIdx >= 0) {
        res.status(400).json({error: `会員番号「${assignedNo}」は既に他の会員に使用されています`});
        return;
      }

      const isMemberNoRenamed =
        Boolean(previousNo) && !normalizeMemberIdMatch(previousNo, assignedNo);

      const prevFamilyNos = existingIdx >= 0 ? list[existingIdx].familyMemberNos || [] : [];
      const cleanFamilyNos = parseStringList(memberPayloadToSave.familyMemberNos)
        .map((no) => formatMemberNo3Digit(no) || no)
        .filter((no) => !normalizeMemberIdMatch(no, assignedNo));
      const preservedStoredPassword = existingIdx >= 0 ? list[existingIdx].storedPassword : '';
      const nextStoredPassword = hashedMemberPassword || preservedStoredPassword;
      const record: MemberInternalRow = {
        ...normalizeMemberObject(
          {
            ...memberPayloadToSave,
            memberNo: assignedNo,
            familyMemberNos: cleanFamilyNos,
            hasPassword: Boolean(nextStoredPassword),
            sortOrder:
              memberPayloadToSave.sortOrder ||
              (existingIdx >= 0 ? list[existingIdx].sortOrder : list.length + 1),
            deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : Boolean(memberPayloadToSave.deleted),
          },
          existingIdx >= 0 ? existingIdx : list.length,
          existingSchools,
        ),
        storedPassword: nextStoredPassword,
      };

      if (existingIdx >= 0) {
        list[existingIdx] = record;
      } else {
        list.push(record);
      }

      let familyUpdatedCount = 0;
      if (isMemberNoRenamed) {
        // Cascade rename inside all members' familyMemberNos
        for (let i = 0; i < list.length; i++) {
          if (i === existingIdx) continue;
          const fam = parseStringList(list[i].familyMemberNos);
          if (fam.some((x) => normalizeMemberIdMatch(x, previousNo))) {
            familyUpdatedCount += 1;
            list[i] = {
              ...list[i],
              familyMemberNos: parseStringList(
                fam.map((x) =>
                  normalizeMemberIdMatch(x, previousNo) ? assignedNo : formatMemberNo3Digit(x) || x,
                ),
              ),
            };
          }
        }
      }

      if (!isMemberSession) {
        const cleanedPrevFamilyNos = prevFamilyNos.filter(
          (no) => !previousNo || !normalizeMemberIdMatch(no, previousNo),
        );
        syncReciprocalFamilyLinks(list, record.memberNo, cleanedPrevFamilyNos, record.familyMemberNos);
      }

      await clearAndWriteSheet(
        SERVER_CONFIG.memberSpreadsheetId,
        tab,
        [PROFILE_HEADERS, ...list.map(memberToRow)],
        accessToken,
      );

      // Cascade memberNo rename to all linked sheets (入金一覧, 券売一覧, 参加履歴, その他会員番号列, マスタ:スタッフ)
      let cascadeSummary: MemberNoCascadeSummary | undefined;
      if (isMemberNoRenamed) {
        cascadeSummary = {
          familyMembers: familyUpdatedCount,
          payments: 0,
          tickets: 0,
          attendances: 0,
          staff: 0,
          otherSheets: 0,
        };
        try {
          const memberTitles = await getSheetTitles(SERVER_CONFIG.memberSpreadsheetId, accessToken);
          const processedMemberTabs = new Set<string>([tab]);

          for (const payCandidate of [PAYMENT_SHEET_TITLE, ...PAYMENT_SHEET_LEGACY_TITLES]) {
            if (processedMemberTabs.has(payCandidate) || !memberTitles.includes(payCandidate)) continue;
            processedMemberTabs.add(payCandidate);
            const pRows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, payCandidate, accessToken);
            const pays = parsePaymentRows(pRows);
            let changed = false;
            const nextPays = pays.map((p) => {
              if (normalizeMemberIdMatch(p.memberNo, previousNo)) {
                changed = true;
                cascadeSummary!.payments += 1;
                return {...p, memberNo: assignedNo};
              }
              return p;
            });
            if (changed) {
              await clearAndWriteSheet(
                SERVER_CONFIG.memberSpreadsheetId,
                payCandidate,
                [PAYMENT_HEADERS, ...nextPays.map(paymentToRow)],
                accessToken,
              );
            }
          }

          for (const tktCandidate of [TICKET_SHEET_TITLE, ...TICKET_SHEET_LEGACY_TITLES]) {
            if (processedMemberTabs.has(tktCandidate) || !memberTitles.includes(tktCandidate)) continue;
            processedMemberTabs.add(tktCandidate);
            const tRows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tktCandidate, accessToken);
            const tkts = parseTicketRows(tRows);
            let changed = false;
            const nextTkts = tkts.map((t) => {
              if (normalizeMemberIdMatch(t.memberNo, previousNo)) {
                changed = true;
                cascadeSummary!.tickets += 1;
                return {...t, memberNo: assignedNo};
              }
              return t;
            });
            if (changed) {
              await clearAndWriteSheet(
                SERVER_CONFIG.memberSpreadsheetId,
                tktCandidate,
                [TICKET_HEADERS, ...nextTkts.map(ticketToRow)],
                accessToken,
              );
            }
          }

          for (const attCandidate of ['参加履歴', '出席履歴']) {
            if (processedMemberTabs.has(attCandidate) || !memberTitles.includes(attCandidate)) continue;
            processedMemberTabs.add(attCandidate);
            const aRows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, attCandidate, accessToken);
            const atts = parseAttendanceRows(aRows);
            let changed = false;
            const nextAtts = atts.map((a) => {
              if (normalizeMemberIdMatch(a.memberNo, previousNo)) {
                changed = true;
                cascadeSummary!.attendances += 1;
                return {...a, memberNo: assignedNo};
              }
              return a;
            });
            if (changed) {
              await clearAndWriteSheet(
                SERVER_CONFIG.memberSpreadsheetId,
                attCandidate,
                [ATTENDANCE_HEADERS, ...nextAtts.map(attendanceToRow)],
                accessToken,
              );
            }
          }

          // Safety net: cascade any additional tab in the member spreadsheet with a 「会員番号」 column
          for (const otherTab of memberTitles) {
            if (processedMemberTabs.has(otherTab)) continue;
            const otherRows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, otherTab, accessToken);
            if (otherRows.length <= 1) continue;
            const hMap = buildHeaderIndexMap(otherRows[0]);
            const colIdx = hMap.get('会員番号');
            if (colIdx === undefined) continue;
            let changed = false;
            const nextRows = otherRows.map((r, rIdx) => {
              if (rIdx === 0) return r;
              if (normalizeMemberIdMatch(String(r[colIdx] ?? ''), previousNo)) {
                changed = true;
                cascadeSummary!.otherSheets += 1;
                const copy = [...r];
                copy[colIdx] = toSheetMemberNoCell(assignedNo);
                return copy;
              }
              return r;
            });
            if (changed) {
              await clearAndWriteSheet(
                SERVER_CONFIG.memberSpreadsheetId,
                otherTab,
                nextRows,
                accessToken,
              );
            }
          }

          const masterTitles = await getSheetTitles(SERVER_CONFIG.staffSpreadsheetId, accessToken);
          const stTab = masterTitles.includes('スタッフ')
            ? 'スタッフ'
            : masterTitles.includes('スタッフマスタ')
              ? 'スタッフマスタ'
              : masterTitles.includes('スタッフ一覧')
                ? 'スタッフ一覧'
                : masterTitles.find((t) => t !== '学校' && t !== 'チケット' && t !== 'チケットマスタ') || null;
          if (stTab) {
            const stRows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, stTab, accessToken);
            const stList = parseStaffRowsInternal(stRows);
            let changed = false;
            const nextSt = stList.map((st) => {
              if (st.memberNos.some((no) => normalizeMemberIdMatch(no, previousNo))) {
                changed = true;
                cascadeSummary!.staff += 1;
                return {
                  ...st,
                  memberNos: parseStringList(
                    st.memberNos.map((no) =>
                      normalizeMemberIdMatch(no, previousNo) ? assignedNo : formatMemberNo3Digit(no) || no,
                    ),
                  ),
                };
              }
              return st;
            });
            if (changed) {
              await clearAndWriteSheet(
                SERVER_CONFIG.staffSpreadsheetId,
                stTab,
                [STAFF_HEADERS, ...nextSt.map(staffInternalToRow)],
                accessToken,
              );
            }
          }
        } catch (cascadeErr) {
          console.warn('MemberNo cascade update warning:', cascadeErr);
        }
      }

      const cascadeParts: string[] = [];
      if (cascadeSummary) {
        if (cascadeSummary.familyMembers > 0) cascadeParts.push(`家族:${cascadeSummary.familyMembers}`);
        if (cascadeSummary.payments > 0) cascadeParts.push(`入金:${cascadeSummary.payments}`);
        if (cascadeSummary.tickets > 0) cascadeParts.push(`チケット:${cascadeSummary.tickets}`);
        if (cascadeSummary.attendances > 0) cascadeParts.push(`参加:${cascadeSummary.attendances}`);
        if (cascadeSummary.staff > 0) cascadeParts.push(`スタッフ:${cascadeSummary.staff}`);
        if (cascadeSummary.otherSheets > 0) cascadeParts.push(`その他:${cascadeSummary.otherSheets}`);
      }
      const cascadeLogSuffix = cascadeParts.length > 0 ? `（連動更新: ${cascadeParts.join(' / ')}）` : '';

      await recordWorkspaceLog(
        accessToken,
        actor,
        '会員名簿',
        isMemberNoRenamed
          ? '会員番号変更（連動更新）'
          : existingIdx >= 0
            ? 'プロフィール更新'
            : '新規会員登録',
        isMemberNoRenamed
          ? `${previousNo} → ${record.memberNo} ${record.childName}${cascadeLogSuffix}`
          : `${record.memberNo} ${record.childName}`,
      );

      // Auto-register newly entered school name to Master 「学校」 tab if not present
      if (record.schoolName) {
        try {
          const schoolTab = await ensureSheetExists(
            SERVER_CONFIG.staffSpreadsheetId,
            '学校',
            SCHOOL_HEADERS,
            accessToken,
            false,
          );
          if (!existingSchools.some((s) => s.name === record.schoolName)) {
            await appendSheetRow(
              SERVER_CONFIG.staffSpreadsheetId,
              schoolTab,
              schoolToRow({
                name: record.schoolName,
                shortName: (newSchoolInfo?.shortName || '').trim() || deriveSchoolShortName(record.schoolName),
                address: newSchoolInfo?.address || '',
                phone: normalizeJapanPhone(newSchoolInfo?.phone || ''),
                category: newSchoolInfo?.category || '',
                municipality: newSchoolInfo?.municipality || '',
                deleted: false,
              }),
              accessToken,
            );
          }
        } catch (schErr) {
          console.warn('Auto school append skipped:', schErr);
        }
      }

      invalidateWorkspaceCaches({snapshot: true});
      res.json({
        ok: true,
        member: memberInternalToPublic(record),
        cascaded: isMemberNoRenamed,
        cascadeSummary,
      });
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || '会員情報の保存に失敗しました'});
    }
  });

  app.post('/api/workspace/members/reorder', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const orderedIds = Array.isArray(req.body?.orderedMemberNos) ? (req.body.orderedMemberNos as string[]) : [];
    const actor = String(req.body?.actor || 'スタッフ');

    if (auth.mode === 'gas') {
      try {
        await callGasBackend(auth.gasUrl, 'reorderMembers', {orderedMemberNos: orderedIds, actor});
        res.json({ok: true});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || '並び替えの保存に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.memberSpreadsheetId,
        MEMBER_SHEET_TITLE,
        PROFILE_HEADERS,
        accessToken,
        true,
        MEMBER_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
      const headerRow = rows[0] || [];
      const list = rows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToMember(r, i, headerRow));

      const map = new Map(list.map((m) => [m.memberNo, m]));
      const reordered: MemberInternalRow[] = [];
      orderedIds.forEach((id, idx) => {
        const item = map.get(id);
        if (item) {
          reordered.push({...item, sortOrder: idx + 1});
          map.delete(id);
        }
      });
      for (const leftover of map.values()) {
        reordered.push({...leftover, sortOrder: reordered.length + 1});
      }

      await clearAndWriteSheet(
        SERVER_CONFIG.memberSpreadsheetId,
        tab,
        [PROFILE_HEADERS, ...reordered.map(memberToRow)],
        accessToken,
      );
      await recordWorkspaceLog(accessToken, actor, '会員名簿', '並び替え', `${reordered.length}件の表示順を更新`);
      res.json({ok: true});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || '並び替えの保存に失敗しました'});
    }
  });

  // ---------- 5b. Master 「学校」 Tab Add ----------
  app.post('/api/workspace/schools/add', requireDeviceAuth, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const name = String(req.body?.name || '').trim();
    const shortName = String(req.body?.shortName || '').trim() || deriveSchoolShortName(name);
    const address = String(req.body?.address || '').trim();
    const phone = normalizeJapanPhone(String(req.body?.phone || ''));
    const category = String(req.body?.category || '').trim();
    const municipality = String(req.body?.municipality || '').trim();
    const actor = String(req.body?.actor || 'スタッフ');
    if (!name) {
      res.status(400).json({error: '学校・園名を入力してください'});
      return;
    }

    if (auth.mode === 'gas') {
      try {
        const r = await callGasBackend<{added: boolean; school: SchoolRecord}>(
          auth.gasUrl,
          'addSchool',
          {name, shortName, address, phone, category, municipality, actor},
        );
        res.json({ok: true, added: r.added, school: r.school});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || '学校の登録に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.staffSpreadsheetId,
        '学校',
        SCHOOL_HEADERS,
        accessToken,
        false,
      );
      const rows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, tab, accessToken);
      const existing = parseSchoolRows(rows);
      const found = existing.find((s) => s.name === name);
      if (found) {
        res.json({ok: true, added: false, school: found});
        return;
      }
      const record: SchoolRecord = {name, shortName, address, phone, category, municipality, deleted: false};
      const updatedList = [...existing, record];
      await clearAndWriteSheet(
        SERVER_CONFIG.staffSpreadsheetId,
        tab,
        [SCHOOL_HEADERS, ...updatedList.map(schoolToRow)],
        accessToken,
      );
      await recordWorkspaceLog(accessToken, actor, 'マスタ(学校)', '学校追加', `${name} (${shortName})`);
      res.json({ok: true, added: true, school: record});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || '学校の登録に失敗しました'});
    }
  });

  // ---------- 5c. Master 「チケット」 Tab Save ----------
  app.post('/api/workspace/ticket-masters/save', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const rawTm = req.body?.ticketMaster as Partial<TicketMasterRecord> | undefined;
    const originalName = String(req.body?.originalName || '').trim();
    const actor = String(req.body?.actor || 'スタッフ');
    const name = String(rawTm?.name || '').trim();
    if (!name) {
      res.status(400).json({error: 'チケット名を入力してください'});
      return;
    }
    const rawCount = Number(rawTm?.usableCount ?? 1);
    const usableCount = Number.isFinite(rawCount) && rawCount >= 0 ? Math.floor(rawCount) : 0;
    const rawPrice = Number(rawTm?.price ?? 0);
    const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? Math.floor(rawPrice) : 0;
    const record: TicketMasterRecord = {
      name,
      availableSlots: String(rawTm?.availableSlots || '').trim() || 'クラス１（15:00-16:15）のみ',
      usableCount,
      validityRule: String(rawTm?.validityRule || '').trim(),
      price,
      deleted: Boolean(rawTm?.deleted),
    };

    if (auth.mode === 'gas') {
      try {
        const r = await callGasBackend<{ticketMaster: TicketMasterRecord}>(
          auth.gasUrl,
          'saveTicketMaster',
          {originalName, ticketMaster: record, actor},
        );
        res.json({ok: true, ticketMaster: r.ticketMaster || record});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({
          error: e.message || 'チケットマスタの保存に失敗しました',
          needsGasUpdate: Boolean(e.needsGasUpdate),
        });
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.staffSpreadsheetId,
        'チケット',
        TICKET_MASTER_HEADERS,
        accessToken,
        false,
      );
      const rows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, tab, accessToken);
      const list = parseTicketMasterRows(rows);
      const baseList =
        list.length > 0 && !isLegacyDefaultTicketMasterSet(list)
          ? list
          : DEFAULT_TICKET_MASTERS.map((tm) => ({...tm}));
      const matchName = originalName || name;
      const existingIdx = baseList.findIndex((t) => t.name === matchName);
      if (existingIdx >= 0) {
        baseList[existingIdx] = {...record, deleted: Boolean(baseList[existingIdx].deleted)};
      } else {
        baseList.push({...record, deleted: false});
      }
      await clearAndWriteSheet(
        SERVER_CONFIG.staffSpreadsheetId,
        tab,
        [TICKET_MASTER_HEADERS, ...baseList.map(ticketMasterToRow)],
        accessToken,
      );
      await recordWorkspaceLog(
        accessToken,
        actor,
        'マスタ(チケット)',
        existingIdx >= 0 ? 'チケットマスタ更新' : 'チケットマスタ追加',
        `${record.name} (${record.usableCount}回 / ${record.validityRule} / ¥${record.price.toLocaleString()})`,
      );
      res.json({ok: true, ticketMaster: record});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || 'チケットマスタの保存に失敗しました'});
    }
  });

  // ---------- 6. Payments, Tickets, Attendance Records (Add & Edit) ----------
  const handleSavePayment = async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const {recordId, memberNo, date, type, paymentMethod, payerName, amount, memo, actor} = req.body || {};
    const cleanMemberNo = formatMemberNo3Digit(memberNo);
    if (!cleanMemberNo || !amount) {
      res.status(400).json({error: '会員番号と金額を入力してください'});
      return;
    }
    const cleanDate = date || new Date().toISOString().slice(0, 10);
    const cleanType: '入金' | '返金' = type === '返金' ? '返金' : '入金';
    const cleanMethod = normalizePaymentMethod(paymentMethod);
    const cleanPayerName = toHalfWidthKatakana(payerName);
    const cleanAmount = Number(amount);
    const cleanMemo = String(memo || '');
    const cleanActor = String(actor || 'スタッフ');

    if (auth.mode === 'gas') {
      try {
        const action = recordId ? 'savePayment' : 'addPayment';
        const r = await callGasBackend<{recordId: string}>(auth.gasUrl, action, {
          recordId: recordId || '',
          memberNo: cleanMemberNo,
          date: cleanDate,
          type: cleanType,
          paymentMethod: cleanMethod,
          payerName: cleanPayerName,
          amount: cleanAmount,
          memo: cleanMemo,
          actor: cleanActor,
        });
        res.json({ok: true, recordId: r.recordId});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({
          error: e.message || '入金返金履歴の保存に失敗しました',
          needsGasUpdate: Boolean(e.needsGasUpdate),
        });
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.memberSpreadsheetId,
        PAYMENT_SHEET_TITLE,
        PAYMENT_HEADERS,
        accessToken,
        false,
        PAYMENT_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
      const list = parsePaymentRows(rows);
      const existingIdx = recordId ? list.findIndex((p) => p.recordId === recordId) : -1;
      const assignedId = existingIdx >= 0 ? list[existingIdx].recordId : recordId || `PAY-${Date.now()}`;
      const record: PaymentRecord = {
        recordId: assignedId,
        memberNo: cleanMemberNo,
        date: cleanDate,
        type: cleanType,
        paymentMethod: cleanMethod,
        payerName: cleanPayerName,
        amount: cleanAmount,
        memo: cleanMemo,
        deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : false,
      };
      if (existingIdx >= 0) {
        list[existingIdx] = record;
      } else {
        list.push(record);
      }
      await clearAndWriteSheet(
        SERVER_CONFIG.memberSpreadsheetId,
        tab,
        [PAYMENT_HEADERS, ...list.map(paymentToRow)],
        accessToken,
      );
      const methodDetail = [cleanMethod, cleanPayerName].filter(Boolean).join(' / ');
      await recordWorkspaceLog(
        accessToken,
        cleanActor,
        '入金返金',
        existingIdx >= 0 ? `${cleanType}更新` : cleanType,
        `${cleanMemberNo} ¥${cleanAmount.toLocaleString()}${methodDetail ? ` (${methodDetail})` : ''}`,
      );
      res.json({ok: true, recordId: assignedId});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || '入金返金履歴の保存に失敗しました'});
    }
  };
  app.post('/api/workspace/payments/add', requireDeviceAuth, requireStaffRole, handleSavePayment);
  app.post('/api/workspace/payments/save', requireDeviceAuth, requireStaffRole, handleSavePayment);

  const handleSaveTicket = async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const {ticketId, memberNo, ticketType, expiresAt, remainingCount, usedDates, price, memo, actor} =
      req.body || {};
    const cleanMemberNo = formatMemberNo3Digit(memberNo);
    if (!cleanMemberNo || !ticketType) {
      res.status(400).json({error: '会員番号とチケット種別を指定してください'});
      return;
    }
    const cleanUsedDates = Array.isArray(usedDates)
      ? usedDates.map((d: unknown) => String(d).trim()).filter(Boolean)
      : typeof usedDates === 'string'
        ? splitMulti(usedDates)
        : undefined;
    const parsedPrice = price !== undefined && price !== null && price !== '' ? Number(price) : undefined;
    if (parsedPrice !== undefined && (!Number.isFinite(parsedPrice) || parsedPrice < 0)) {
      res.status(400).json({error: 'チケット金額は0以上の数値で入力してください'});
      return;
    }
    const cleanPrice = parsedPrice !== undefined ? Math.floor(parsedPrice) : undefined;
    const rawRemaining = Number(remainingCount ?? 0);
    if (!Number.isFinite(rawRemaining) || rawRemaining < 0) {
      res.status(400).json({error: '残回数は0以上の数値で入力してください'});
      return;
    }
    const cleanRemainingCount = Math.floor(rawRemaining);
    const cleanActor = String(actor || 'スタッフ');

    if (auth.mode === 'gas') {
      try {
        const action = ticketId ? 'saveTicket' : 'addTicket';
        const r = await callGasBackend<{ticketId: string}>(auth.gasUrl, action, {
          ticketId: ticketId || '',
          memberNo: cleanMemberNo,
          ticketType,
          expiresAt: expiresAt || '',
          remainingCount: cleanRemainingCount,
          usedDates: cleanUsedDates,
          price: cleanPrice,
          memo: String(memo || ''),
          actor: cleanActor,
        });
        res.json({ok: true, ticketId: r.ticketId});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({
          error: e.message || 'チケットの保存に失敗しました',
          needsGasUpdate: Boolean(e.needsGasUpdate),
        });
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.memberSpreadsheetId,
        TICKET_SHEET_TITLE,
        TICKET_HEADERS,
        accessToken,
        false,
        TICKET_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
      const list = parseTicketRows(rows);
      const existingIdx = ticketId ? list.findIndex((t) => t.ticketId === ticketId) : -1;
      const assignedId = existingIdx >= 0 ? list[existingIdx].ticketId : ticketId || `TKT-${Date.now()}`;
      const record: TicketRecord = {
        ticketId: assignedId,
        memberNo: cleanMemberNo,
        ticketType: ticketType as TicketType,
        expiresAt: String(expiresAt || ''),
        remainingCount: cleanRemainingCount,
        usedDates:
          cleanUsedDates !== undefined
            ? cleanUsedDates
            : existingIdx >= 0
              ? list[existingIdx].usedDates
              : [],
        price:
          cleanPrice !== undefined
            ? cleanPrice
            : existingIdx >= 0
              ? Number(list[existingIdx].price ?? 0)
              : 0,
        memo: String(memo || ''),
        deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : false,
      };
      if (existingIdx >= 0) {
        list[existingIdx] = record;
      } else {
        list.push(record);
      }
      await clearAndWriteSheet(
        SERVER_CONFIG.memberSpreadsheetId,
        tab,
        [TICKET_HEADERS, ...list.map(ticketToRow)],
        accessToken,
      );
      await recordWorkspaceLog(
        accessToken,
        cleanActor,
        'チケット',
        existingIdx >= 0 ? 'チケット更新' : 'チケット発行',
        `${cleanMemberNo} ${ticketType} (残${record.remainingCount}回 / ¥${(record.price ?? 0).toLocaleString()})`,
      );
      res.json({ok: true, ticketId: assignedId});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || 'チケットの保存に失敗しました'});
    }
  };
  app.post('/api/workspace/tickets/add', requireDeviceAuth, requireStaffRole, handleSaveTicket);
  app.post('/api/workspace/tickets/save', requireDeviceAuth, requireStaffRole, handleSaveTicket);

  const handleSaveAttendance = async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const {attendanceId, memberNo, date, participantName, memo, actor} = req.body || {};
    if (!memberNo || !date) {
      res.status(400).json({error: '会員番号と参加日を入力してください'});
      return;
    }
    const cleanActor = String(actor || 'スタッフ');

    if (auth.mode === 'gas') {
      try {
        const action = attendanceId ? 'saveAttendance' : 'addAttendance';
        const r = await callGasBackend<{attendanceId: string}>(auth.gasUrl, action, {
          attendanceId: attendanceId || '',
          memberNo,
          date,
          participantName: participantName || '',
          memo: memo || '',
          actor: cleanActor,
        });
        res.json({ok: true, attendanceId: r.attendanceId});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({
          error: e.message || '参加履歴の保存に失敗しました',
          needsGasUpdate: Boolean(e.needsGasUpdate),
        });
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.memberSpreadsheetId,
        '参加履歴',
        ATTENDANCE_HEADERS,
        accessToken,
      );
      const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
      const list = parseAttendanceRows(rows);
      const existingIdx = attendanceId ? list.findIndex((a) => a.attendanceId === attendanceId) : -1;
      const assignedId =
        existingIdx >= 0 ? list[existingIdx].attendanceId : attendanceId || `ATT-${Date.now()}`;
      const record: AttendanceRecord = {
        attendanceId: assignedId,
        memberNo: String(memberNo),
        date: String(date),
        participantName: String(participantName || ''),
        memo: String(memo || ''),
        deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : false,
      };
      if (existingIdx >= 0) {
        list[existingIdx] = record;
      } else {
        list.push(record);
      }
      await clearAndWriteSheet(
        SERVER_CONFIG.memberSpreadsheetId,
        tab,
        [ATTENDANCE_HEADERS, ...list.map(attendanceToRow)],
        accessToken,
      );
      await recordWorkspaceLog(
        accessToken,
        cleanActor,
        '参加履歴',
        existingIdx >= 0 ? '記録更新' : '記録追加',
        `${memberNo} ${date}`,
      );
      res.json({ok: true, attendanceId: assignedId});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || '参加履歴の保存に失敗しました'});
    }
  };
  app.post('/api/workspace/attendance/add', requireDeviceAuth, requireStaffRole, handleSaveAttendance);
  app.post('/api/workspace/attendance/save', requireDeviceAuth, requireStaffRole, handleSaveAttendance);

  // ---------- 6b. Soft Delete & Developer-Only Restore ----------
  app.post('/api/workspace/records/delete', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const session = (req as AuthenticatedRequest).deviceSession;
    const isDeveloper = Boolean(
      session &&
        session.accountType === 'staff' &&
        (session.isDeveloper || isDeveloperStaffId(session.staffId || session.sub)),
    );
    const entity = String(req.body?.entity || '').trim() as SoftDeleteEntity;
    const id = String(req.body?.id || '').trim();
    const deleted = Boolean(req.body?.deleted);
    const actor = String(req.body?.actor || session?.displayName || 'スタッフ');

    const allowedEntities: SoftDeleteEntity[] = [
      'member',
      'payment',
      'ticket',
      'attendance',
      'staff',
      'school',
      'ticketMaster',
      'schedule',
      'sessionRecord',
    ];
    if (!allowedEntities.includes(entity) || !id) {
      res.status(400).json({error: '削除対象のデータが正しく指定されていません'});
      return;
    }
    if (!deleted && !isDeveloper) {
      res.status(403).json({error: '削除データの復元は開発者モードでのみ実行できます'});
      return;
    }
    if (entity === 'staff' && !isDeveloper) {
      res.status(403).json({error: 'スタッフの削除は開発者モードでのみ実行できます'});
      return;
    }

    if (auth.mode === 'gas') {
      try {
        await callGasBackend(auth.gasUrl, 'setDeletedFlag', {entity, id, deleted, actor});
        res.json({ok: true, entity, id, deleted});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({
          error: e.message || (deleted ? '削除処理に失敗しました' : '復元処理に失敗しました'),
          needsGasUpdate: Boolean(e.needsGasUpdate),
        });
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const actionLabel = deleted ? '削除（非表示）' : '復元';
      if (entity === 'member') {
        const tab = await ensureSheetExists(SERVER_CONFIG.memberSpreadsheetId, MEMBER_SHEET_TITLE, PROFILE_HEADERS, accessToken, true, MEMBER_SHEET_LEGACY_TITLES);
        const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
        const list = rows.slice(1).filter((r) => r.some(Boolean)).map((r, i) => rowToMember(r, i, rows[0] || []));
        const idx = list.findIndex((m) => normalizeMemberIdMatch(m.memberNo, id));
        if (idx < 0) {
          res.status(404).json({error: '対象の会員が見つかりません'});
          return;
        }
        list[idx] = {...list[idx], deleted};
        await clearAndWriteSheet(SERVER_CONFIG.memberSpreadsheetId, tab, [PROFILE_HEADERS, ...list.map(memberToRow)], accessToken);
        await recordWorkspaceLog(accessToken, actor, '会員名簿', actionLabel, `${list[idx].memberNo} ${list[idx].childName}`);
      } else if (entity === 'payment') {
        const tab = await ensureSheetExists(SERVER_CONFIG.memberSpreadsheetId, PAYMENT_SHEET_TITLE, PAYMENT_HEADERS, accessToken, false, PAYMENT_SHEET_LEGACY_TITLES);
        const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
        const list = parsePaymentRows(rows);
        const idx = list.findIndex((p) => p.recordId === id);
        if (idx < 0) {
          res.status(404).json({error: '対象の入金一覧レコードが見つかりません'});
          return;
        }
        list[idx] = {...list[idx], deleted};
        await clearAndWriteSheet(SERVER_CONFIG.memberSpreadsheetId, tab, [PAYMENT_HEADERS, ...list.map(paymentToRow)], accessToken);
        await recordWorkspaceLog(accessToken, actor, '入金一覧', actionLabel, `${list[idx].recordId} (${list[idx].memberNo})`);
      } else if (entity === 'ticket') {
        const tab = await ensureSheetExists(SERVER_CONFIG.memberSpreadsheetId, TICKET_SHEET_TITLE, TICKET_HEADERS, accessToken, false, TICKET_SHEET_LEGACY_TITLES);
        const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
        const list = parseTicketRows(rows);
        const idx = list.findIndex((t) => t.ticketId === id);
        if (idx < 0) {
          res.status(404).json({error: '対象のチケットが見つかりません'});
          return;
        }
        list[idx] = {...list[idx], deleted};
        await clearAndWriteSheet(SERVER_CONFIG.memberSpreadsheetId, tab, [TICKET_HEADERS, ...list.map(ticketToRow)], accessToken);
        await recordWorkspaceLog(accessToken, actor, '券売一覧', actionLabel, `${list[idx].ticketId} (${list[idx].memberNo})`);
      } else if (entity === 'attendance') {
        const tab = await ensureSheetExists(SERVER_CONFIG.memberSpreadsheetId, '参加履歴', ATTENDANCE_HEADERS, accessToken);
        const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
        const list = parseAttendanceRows(rows);
        const idx = list.findIndex((a) => a.attendanceId === id);
        if (idx < 0) {
          res.status(404).json({error: '対象の参加履歴が見つかりません'});
          return;
        }
        list[idx] = {...list[idx], deleted};
        await clearAndWriteSheet(SERVER_CONFIG.memberSpreadsheetId, tab, [ATTENDANCE_HEADERS, ...list.map(attendanceToRow)], accessToken);
        await recordWorkspaceLog(accessToken, actor, '参加履歴', actionLabel, `${list[idx].attendanceId} (${list[idx].memberNo})`);
      } else if (entity === 'staff') {
        const tab = await ensureSheetExists(SERVER_CONFIG.staffSpreadsheetId, 'スタッフ', STAFF_HEADERS, accessToken, false);
        const rows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, tab, accessToken);
        const staffList = parseStaffRowsInternal(rows);
        const idx = staffList.findIndex((s) => s.staffId === id);
        if (idx < 0) {
          res.status(404).json({error: '対象のスタッフが見つかりません'});
          return;
        }
        staffList[idx] = {...staffList[idx], deleted};
        await clearAndWriteSheet(
          SERVER_CONFIG.staffSpreadsheetId,
          tab,
          [STAFF_HEADERS, ...staffList.map(staffInternalToRow)],
          accessToken,
        );
        await recordWorkspaceLog(accessToken, actor, 'スタッフ名簿', actionLabel, `${id} ${staffList[idx].name || ''}`);
      } else if (entity === 'school') {
        const tab = await ensureSheetExists(SERVER_CONFIG.staffSpreadsheetId, '学校', SCHOOL_HEADERS, accessToken, false);
        const rows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, tab, accessToken);
        const list = parseSchoolRows(rows);
        const idx = list.findIndex((s) => s.name === id);
        if (idx < 0) {
          res.status(404).json({error: '対象の学校が見つかりません'});
          return;
        }
        list[idx] = {...list[idx], deleted};
        await clearAndWriteSheet(SERVER_CONFIG.staffSpreadsheetId, tab, [SCHOOL_HEADERS, ...list.map(schoolToRow)], accessToken);
        await recordWorkspaceLog(accessToken, actor, 'マスタ(学校)', actionLabel, id);
      } else if (entity === 'ticketMaster') {
        const tab = await ensureSheetExists(SERVER_CONFIG.staffSpreadsheetId, 'チケット', TICKET_MASTER_HEADERS, accessToken, false);
        const rows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, tab, accessToken);
        const list = parseTicketMasterRows(rows);
        const idx = list.findIndex((t) => t.name === id);
        if (idx < 0) {
          res.status(404).json({error: '対象のチケットマスタが見つかりません'});
          return;
        }
        list[idx] = {...list[idx], deleted};
        await clearAndWriteSheet(SERVER_CONFIG.staffSpreadsheetId, tab, [TICKET_MASTER_HEADERS, ...list.map(ticketMasterToRow)], accessToken);
        await recordWorkspaceLog(accessToken, actor, 'マスタ(チケット)', actionLabel, id);
      } else if (entity === 'schedule') {
        const tab = await ensureSheetExists(SERVER_CONFIG.bookingSpreadsheetId, BOOKING_SHEET_TITLE, SCHEDULE_HEADERS, accessToken, true, BOOKING_SHEET_LEGACY_TITLES);
        const rows = await readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, tab, accessToken);
        const list = rows.slice(1).filter((r) => r.some(Boolean)).map((r, i) => rowToSchedule(r, i, rows[0] || []));
        const idx = list.findIndex((s) => s.scheduleId === id);
        if (idx < 0) {
          res.status(404).json({error: '対象のスケジュールが見つかりません'});
          return;
        }
        list[idx] = {...list[idx], deleted};
        await clearAndWriteSheet(SERVER_CONFIG.bookingSpreadsheetId, tab, [SCHEDULE_HEADERS, ...list.map(scheduleToRow)], accessToken);
        await recordWorkspaceLog(accessToken, actor, '予約帳', actionLabel, `${list[idx].date} ${list[idx].time}`);
      } else if (entity === 'sessionRecord') {
        const tab = await ensureSheetExists(SERVER_CONFIG.bookingSpreadsheetId, SESSION_RECORD_SHEET_TITLE, SESSION_RECORD_HEADERS, accessToken, false, SESSION_RECORD_SHEET_LEGACY_TITLES);
        const rows = await readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, tab, accessToken);
        const list = rows.slice(1).filter((r) => r.some(Boolean)).map((r, i) => rowToSessionRecord(r, i, rows[0] || []));
        const idx = list.findIndex((r) => r.recordId === id);
        if (idx < 0) {
          res.status(404).json({error: '対象の開室録が見つかりません'});
          return;
        }
        list[idx] = {...list[idx], deleted};
        await clearAndWriteSheet(SERVER_CONFIG.bookingSpreadsheetId, tab, [SESSION_RECORD_HEADERS, ...list.map(sessionRecordToRow)], accessToken);
        await recordWorkspaceLog(accessToken, actor, '開室録', actionLabel, `${list[idx].date} ${list[idx].time}`);
      }
      res.json({ok: true, entity, id, deleted});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || '削除フラグの更新に失敗しました'});
    }
  });

  // ---------- 7. Staff Roster & Staff Verification ----------
  app.post('/api/workspace/staff/save', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const session = (req as AuthenticatedRequest).deviceSession;
    const isDeveloper = Boolean(
      session &&
        session.accountType === 'staff' &&
        (session.isDeveloper || isDeveloperStaffId(session.staffId || session.sub)),
    );
    const {staffId, role, name, password, thumbnailFileId, memberNos, actor} = req.body || {};
    if (!name) {
      res.status(400).json({error: 'スタッフ名を入力してください'});
      return;
    }

    const requestedStaffId = String(staffId || '').trim();
    if (!isDeveloper) {
      const ownStaffId = session?.staffId || session?.sub || '';
      if (!requestedStaffId || !normalizeStaffIdCompare(requestedStaffId, ownStaffId)) {
        res.status(403).json({error: 'スタッフモードではご自身の情報のみ編集できます'});
        return;
      }
    }

    const cleanedMemberNos = isDeveloper ? parseStringList(memberNos) : undefined;

    if (auth.mode === 'gas') {
      try {
        let hashedPassword = '';
        if (password && String(password).trim()) {
          const hashed = hashPassword(String(password).trim());
          hashedPassword = `scrypt:${hashed.salt}:${hashed.hash}`;
        }
        const r = await callGasBackend<{staffId: string}>(auth.gasUrl, 'saveStaff', {
          staffId: requestedStaffId || undefined,
          role,
          name,
          hashedPassword,
          thumbnailFileId,
          ...(isDeveloper ? {memberNos: cleanedMemberNos} : {preserveMemberNos: true}),
          actor,
        });
        res.json({ok: true, staffId: r.staffId});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || 'スタッフ情報の保存に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.staffSpreadsheetId,
        'スタッフ',
        STAFF_HEADERS,
        accessToken,
        false,
      );
      const rows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, tab, accessToken);
      const staffList = parseStaffRowsInternal(rows);
      const existingIdx = requestedStaffId
        ? staffList.findIndex((s) => normalizeStaffIdCompare(s.staffId, requestedStaffId))
        : -1;
      if (!isDeveloper && existingIdx < 0) {
        res.status(403).json({error: '新規スタッフ登録は開発者モードでのみ実行できます'});
        return;
      }
      const assignedId =
        (existingIdx >= 0 ? staffList[existingIdx].staffId : requestedStaffId) ||
        `STF-${String(staffList.length + 1).padStart(3, '0')}`;

      let storedPassword = existingIdx >= 0 ? staffList[existingIdx].storedPassword : '';
      if (password && String(password).trim()) {
        const hashed = hashPassword(String(password).trim());
        storedPassword = `scrypt:${hashed.salt}:${hashed.hash}`;
      }

      const nextRecord: StaffInternalRow = {
        staffId: assignedId,
        role: role === 'アシスタント' ? 'アシスタント' : '先生',
        storedPassword,
        name: String(name).trim(),
        thumbnailFileId: String(thumbnailFileId || '').trim(),
        memberNos: isDeveloper
          ? cleanedMemberNos || []
          : existingIdx >= 0
            ? staffList[existingIdx].memberNos
            : [],
        sortOrder: existingIdx >= 0 ? staffList[existingIdx].sortOrder : staffList.length + 1,
        deleted: existingIdx >= 0 ? staffList[existingIdx].deleted : false,
      };

      if (existingIdx >= 0) {
        staffList[existingIdx] = nextRecord;
      } else {
        staffList.push(nextRecord);
      }

      await clearAndWriteSheet(
        SERVER_CONFIG.staffSpreadsheetId,
        tab,
        [STAFF_HEADERS, ...staffList.map(staffInternalToRow)],
        accessToken,
      );
      await recordWorkspaceLog(
        accessToken,
        actor || 'スタッフ',
        'スタッフ名簿',
        existingIdx >= 0 ? '更新' : '追加',
        `${assignedId} ${name} (${role})`,
      );
      res.json({ok: true, staffId: assignedId});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || 'スタッフ情報の保存に失敗しました'});
    }
  });

  app.post('/api/workspace/staff/reorder', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const session = (req as AuthenticatedRequest).deviceSession;
    const isDeveloper = Boolean(
      session &&
        session.accountType === 'staff' &&
        (session.isDeveloper || isDeveloperStaffId(session.staffId || session.sub)),
    );
    if (!isDeveloper) {
      res.status(403).json({error: 'スタッフの並び替えは開発者モードでのみ実行できます'});
      return;
    }
    const orderedIds = Array.isArray(req.body?.orderedStaffIds) ? (req.body.orderedStaffIds as string[]) : [];
    const actor = String(req.body?.actor || 'スタッフ');

    if (auth.mode === 'gas') {
      try {
        await callGasBackend(auth.gasUrl, 'reorderStaff', {orderedStaffIds: orderedIds, actor});
        res.json({ok: true});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || 'スタッフ並び替えの保存に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.staffSpreadsheetId,
        'スタッフ',
        STAFF_HEADERS,
        accessToken,
        false,
      );
      const rows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, tab, accessToken);
      const staffList = parseStaffRowsInternal(rows);
      const map = new Map(staffList.map((s) => [s.staffId, s]));
      const reordered: StaffInternalRow[] = [];

      orderedIds.forEach((id, idx) => {
        const item = map.get(id);
        if (item) {
          reordered.push({...item, sortOrder: idx + 1});
          map.delete(id);
        }
      });
      for (const leftover of map.values()) {
        reordered.push({...leftover, sortOrder: reordered.length + 1});
      }

      await clearAndWriteSheet(
        SERVER_CONFIG.staffSpreadsheetId,
        tab,
        [STAFF_HEADERS, ...reordered.map(staffInternalToRow)],
        accessToken,
      );
      await recordWorkspaceLog(accessToken, actor, 'スタッフ名簿', '並び替え', `${reordered.length}名の表示順を更新`);
      res.json({ok: true});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || 'スタッフ並び替えの保存に失敗しました'});
    }
  });

  app.post('/api/workspace/staff/verify', requireDeviceAuth, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const staffId = String(req.body?.staffId || '').trim();
    const password = String(req.body?.password || '');

    if (auth.mode === 'gas') {
      try {
        const result = await callGasBackend<{
          totalCount: number;
          match: {staffId: string; role: string; name: string; storedPassword: string} | null;
        }>(auth.gasUrl, 'getStaffAuthRow', {staffId});

        if (result.totalCount === 0) {
          setDeviceCookie(
            res,
            signDeviceToken({
              sub: staffId || 'admin',
              accountType: 'staff',
              staffId: staffId || 'admin',
              displayName: '初期管理者',
            }),
          );
          res.json({ok: true, staffName: '初期管理者', role: '先生'});
          return;
        }
        if (!result.match) {
          res.status(401).json({error: '該当するスタッフIDが見つかりません'});
          return;
        }
        if (!verifyStoredStaffPassword(password, result.match.storedPassword || '')) {
          res.status(401).json({error: 'スタッフパスワードが一致しません'});
          return;
        }
        setDeviceCookie(
          res,
          signDeviceToken({
            sub: result.match.staffId,
            accountType: 'staff',
            staffId: result.match.staffId,
            displayName: result.match.name || result.match.staffId,
          }),
        );
        res.json({
          ok: true,
          staffId: result.match.staffId,
          role: result.match.role,
          staffName: result.match.name,
        });
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || 'スタッフ認証に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const masterTitles = await getSheetTitles(SERVER_CONFIG.staffSpreadsheetId, accessToken).catch(
        (): string[] => [],
      );
      const staffTabName = masterTitles.includes('スタッフ')
        ? 'スタッフ'
        : masterTitles.includes('スタッフマスタ')
          ? 'スタッフマスタ'
          : masterTitles.includes('スタッフ一覧')
            ? 'スタッフ一覧'
            : 'スタッフ';
      const tab = await ensureSheetExists(
        SERVER_CONFIG.staffSpreadsheetId,
        staffTabName,
        STAFF_HEADERS,
        accessToken,
        false,
      );
      const rows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, tab, accessToken);
      const dataRows = rows.slice(1).filter((r) => r.some(Boolean));

      // If no staff records exist yet in the spreadsheet, allow signed-in owner to enter staff mode to set up initial staff
      if (dataRows.length === 0) {
        setDeviceCookie(
          res,
          signDeviceToken({
            sub: staffId || 'admin',
            accountType: 'staff',
            staffId: staffId || 'admin',
            displayName: '初期管理者',
          }),
        );
        res.json({ok: true, staffName: '初期管理者', role: '先生'});
        return;
      }

      const match = dataRows.find(
        (r) => !parseBoolFlag(r[6]) && String(r[0]).trim().toUpperCase() === staffId.toUpperCase(),
      );
      if (!match) {
        res.status(401).json({error: '該当するスタッフIDが見つかりません'});
        return;
      }
      if (!verifyStoredStaffPassword(password, String(match[2] || ''))) {
        res.status(401).json({error: 'スタッフパスワードが一致しません'});
        return;
      }
      const verifiedId = String(match[0]).trim();
      const verifiedName = String(match[3] || verifiedId).trim();
      setDeviceCookie(
        res,
        signDeviceToken({
          sub: verifiedId,
          accountType: 'staff',
          staffId: verifiedId,
          displayName: verifiedName,
        }),
      );
      res.json({ok: true, staffId: verifiedId, role: match[1], staffName: verifiedName});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || 'スタッフ認証に失敗しました'});
    }
  });

  // ---------- 8. Schedules + Google Calendar Sync + Booking ----------
  app.post('/api/workspace/schedules/save', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const session = req.body?.schedule as ScheduleSession | undefined;
    const syncCalendar = Boolean(req.body?.syncCalendar);
    const actor = String(req.body?.actor || 'スタッフ');
    if (!session || !session.date) {
      res.status(400).json({error: '開催日時を入力してください'});
      return;
    }

    if (auth.mode === 'gas') {
      try {
        const r = await callGasBackend<{
          schedule: ScheduleSession;
          calendarSynced?: boolean;
          calendarWarning?: string;
        }>(auth.gasUrl, 'saveSchedule', {
          schedule: session,
          syncCalendar,
          actor,
        });
        const formattedCalWarn =
          r.calendarWarning && /Required permissions|auth\/calendar|authorization/i.test(r.calendarWarning)
            ? 'GAS側でGoogleカレンダー権限が未承認です。Apps Scriptエディタで関数「authorizeAtelierPermissions」を1回実行してアクセスを許可し、ウェブアプリを「新バージョン」で再デプロイしてください。'
            : r.calendarWarning;
        res.json({
          ok: true,
          schedule: r.schedule,
          calendarSynced: r.calendarSynced,
          calendarWarning: formattedCalWarn,
        });
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || 'スケジュールの保存に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.bookingSpreadsheetId,
        BOOKING_SHEET_TITLE,
        SCHEDULE_HEADERS,
        accessToken,
        true,
        BOOKING_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, tab, accessToken);
      const list = rows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToSchedule(r, i, rows[0] || []));

      const existingIdx = list.findIndex((s) => s.scheduleId === session.scheduleId);
      let calendarEventId = session.calendarEventId || '';
      let calendarSynced = false;
      let calendarWarning: string | undefined;

      if (syncCalendar) {
        const normDate = normalizeDateYmd(session.date);
        const parts = (session.time || '16:00-17:30').split(/[-〜~]/).map((t) => t.trim());
        const startHm = normalizeTimeHm(parts[0] || '', '16:00');
        let endHm = normalizeTimeHm(parts[1] || '', '17:30');
        if (endHm <= startHm) {
          const [sh, sm] = startHm.split(':').map(Number);
          endHm = `${String(Math.min(23, sh + 2)).padStart(2, '0')}:${String(sm).padStart(2, '0')}`;
        }
        const startIso = `${normDate}T${startHm}:00+09:00`;
        const endIso = `${normDate}T${endHm}:00+09:00`;
        const descLines = [
          `先生: ${session.staffNames.join(', ') || '未設定'}`,
          `参加者: ${session.participants.join(', ') || 'なし'}`,
        ];
        if (session.waitlist && session.waitlist.length > 0) {
          descLines.push(`待機者: ${session.waitlist.join(', ')}`);
        }
        if (session.announcementText) {
          descLines.push(`告知文: ${session.announcementText}`);
        }
        if (session.announcementUrl) {
          descLines.push(`告知リンク: ${session.announcementUrl}`);
        }
        descLines.push(`メモ: ${session.memo || ''}`);
        const eventBody = {
          summary: `放課後アトリエ 開催 (${session.participants.length}/${session.capacity}名)`,
          description: descLines.join('\n'),
          start: {dateTime: startIso, timeZone: 'Asia/Tokyo'},
          end: {dateTime: endIso, timeZone: 'Asia/Tokyo'},
        };

        const calId = encodeURIComponent(SERVER_CONFIG.googleCalendarId || 'primary');
        const cleanRestEventId = calendarEventId.replace(/@google\.com$/i, '').trim();
        let calRes: globalThis.Response;

        if (cleanRestEventId) {
          calRes = await googleFetch(
            `https://www.googleapis.com/calendar/v3/calendars/${calId}/events/${encodeURIComponent(cleanRestEventId)}`,
            accessToken,
            {
              method: 'PATCH',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify(eventBody),
            },
          );
          if (calRes.status === 404 || calRes.status === 410) {
            calRes = await googleFetch(
              `https://www.googleapis.com/calendar/v3/calendars/${calId}/events`,
              accessToken,
              {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(eventBody),
              },
            );
          }
        } else {
          calRes = await googleFetch(
            `https://www.googleapis.com/calendar/v3/calendars/${calId}/events`,
            accessToken,
            {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify(eventBody),
            },
          );
        }

        if (calRes.ok) {
          const evData = (await calRes.json()) as {id?: string};
          if (evData.id) calendarEventId = evData.id;
          calendarSynced = true;
        } else {
          const errTxt = await calRes.text().catch(() => '');
          calendarWarning =
            calRes.status === 403
              ? 'Googleカレンダーへの書き込み権限がありません（403）。カレンダーの編集権限または権限の再承認をご確認ください。'
              : calRes.status === 404
                ? '指定されたGoogleカレンダーが見つかりません（404）。GOOGLE_CALENDAR_IDと共有設定をご確認ください。'
                : `Googleカレンダー同期に失敗しました（${calRes.status}）: ${errTxt.slice(0, 120)}`;
        }
      }

      const assignedId = session.scheduleId || `SCH-${Date.now()}`;
      const saved: ScheduleSession = {
        ...session,
        scheduleId: assignedId,
        announcementText: String(session.announcementText || ''),
        announcementUrl: String(session.announcementUrl || ''),
        calendarEventId,
        sortOrder: session.sortOrder || (existingIdx >= 0 ? list[existingIdx].sortOrder : list.length + 1),
        deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : Boolean(session.deleted),
      };

      if (existingIdx >= 0) {
        list[existingIdx] = saved;
      } else {
        list.push(saved);
      }

      await clearAndWriteSheet(
        SERVER_CONFIG.bookingSpreadsheetId,
        tab,
        [SCHEDULE_HEADERS, ...list.map(scheduleToRow)],
        accessToken,
      );
      await recordWorkspaceLog(
        accessToken,
        actor,
        '予約帳',
        existingIdx >= 0 ? 'スケジュール更新' : 'スケジュール作成',
        `${saved.date} ${saved.time} (枠:${saved.capacity})${calendarSynced ? ' [カレンダー同期済]' : ''}`,
      );
      res.json({ok: true, schedule: saved, calendarSynced, calendarWarning});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || 'スケジュールの保存に失敗しました'});
    }
  });

  app.post('/api/workspace/session-records/save', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const rec = req.body?.record as SessionRecord | undefined;
    const actor = String(req.body?.actor || 'スタッフ');
    if (!rec || !rec.date) {
      res.status(400).json({error: '開室日時を入力してください'});
      return;
    }

    if (auth.mode === 'gas') {
      try {
        const r = await callGasBackend<{record: SessionRecord}>(auth.gasUrl, 'saveSessionRecord', {
          record: rec,
          actor,
        });
        res.json({ok: true, record: r.record});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || '開室録の保存に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.bookingSpreadsheetId,
        SESSION_RECORD_SHEET_TITLE,
        SESSION_RECORD_HEADERS,
        accessToken,
        false,
        SESSION_RECORD_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, tab, accessToken);
      const list = rows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToSessionRecord(r, i, rows[0] || []));

      const existingIdx = rec.recordId ? list.findIndex((item) => item.recordId === rec.recordId) : -1;
      const assignedId = rec.recordId || `REC-${Date.now()}`;
      const saved: SessionRecord = {
        recordId: assignedId,
        scheduleId: String(rec.scheduleId || ''),
        date: String(rec.date || '').trim(),
        time: String(rec.time || '').trim(),
        participants: Array.isArray(rec.participants) ? rec.participants.map((p) => String(p).trim()).filter(Boolean) : [],
        staffNames: Array.isArray(rec.staffNames) ? rec.staffNames.map((s) => String(s).trim()).filter(Boolean) : [],
        mediaFileIds: Array.isArray(rec.mediaFileIds) ? rec.mediaFileIds.map((m) => String(m).trim()).filter(Boolean) : [],
        memo: String(rec.memo || ''),
        deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : Boolean(rec.deleted),
      };

      if (existingIdx >= 0) {
        list[existingIdx] = saved;
      } else {
        list.push(saved);
      }

      await clearAndWriteSheet(
        SERVER_CONFIG.bookingSpreadsheetId,
        tab,
        [SESSION_RECORD_HEADERS, ...list.map(sessionRecordToRow)],
        accessToken,
      );
      await recordWorkspaceLog(
        accessToken,
        actor,
        '開室録',
        existingIdx >= 0 ? '開室録更新' : '開室録作成',
        `${saved.date} ${saved.time} (参加:${saved.participants.length}名)`,
      );
      res.json({ok: true, record: saved});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || '開室録の保存に失敗しました'});
    }
  });

  app.post('/api/workspace/schedules/reorder', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const orderedIds = Array.isArray(req.body?.orderedScheduleIds) ? (req.body.orderedScheduleIds as string[]) : [];
    const actor = String(req.body?.actor || 'スタッフ');

    if (auth.mode === 'gas') {
      try {
        await callGasBackend(auth.gasUrl, 'reorderSchedules', {orderedScheduleIds: orderedIds, actor});
        res.json({ok: true});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || 'スケジュール並び替えの保存に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.bookingSpreadsheetId,
        BOOKING_SHEET_TITLE,
        SCHEDULE_HEADERS,
        accessToken,
        true,
        BOOKING_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, tab, accessToken);
      const list = rows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToSchedule(r, i, rows[0] || []));

      const map = new Map(list.map((s) => [s.scheduleId, s]));
      const reordered: ScheduleSession[] = [];
      orderedIds.forEach((id, idx) => {
        const item = map.get(id);
        if (item) {
          reordered.push({...item, sortOrder: idx + 1});
          map.delete(id);
        }
      });
      for (const leftover of map.values()) {
        reordered.push({...leftover, sortOrder: reordered.length + 1});
      }

      await clearAndWriteSheet(
        SERVER_CONFIG.bookingSpreadsheetId,
        tab,
        [SCHEDULE_HEADERS, ...reordered.map(scheduleToRow)],
        accessToken,
      );
      await recordWorkspaceLog(accessToken, actor, '予約帳', '並び替え', `${reordered.length}件の表示順を更新`);
      res.json({ok: true});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || 'スケジュール並び替えの保存に失敗しました'});
    }
  });

  app.post('/api/workspace/schedules/reserve', requireDeviceAuth, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const session = (req as AuthenticatedRequest).deviceSession;
    const {scheduleId, memberNo, childName, actor} = req.body || {};
    if (!scheduleId || !memberNo || !childName) {
      res.status(400).json({error: '予約対象の日程と会員を選択してください'});
      return;
    }
    if (session?.accountType === 'member') {
      if (!session.memberNo) {
        res.status(403).json({error: 'ご家族の会員番号でのみ予約できます'});
        return;
      }
      try {
        let allMembers: MemberProfile[] = [];
        if (auth.mode === 'gas') {
          const snap = await callGasBackend<Record<string, unknown>>(auth.gasUrl, 'snapshot');
          const rawMembers = Array.isArray(snap.members)
            ? (snap.members as Partial<MemberProfile>[])
            : [];
          allMembers = rawMembers.map((m, idx) => normalizeMemberObject(m, idx));
        } else {
          const pTab = await ensureSheetExists(
            SERVER_CONFIG.memberSpreadsheetId,
            MEMBER_SHEET_TITLE,
            PROFILE_HEADERS,
            auth.accessToken,
            true,
            MEMBER_SHEET_LEGACY_TITLES,
          );
          const pRows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, pTab, auth.accessToken);
          const pHeader = pRows[0] || [];
          allMembers = pRows
            .slice(1)
            .filter((r) => r.some(Boolean))
            .map((r, i) => rowToMember(r, i, pHeader));
        }
        const allowedFamily = resolveFamilyMembers([session.memberNo], allMembers);
        const allowed = allowedFamily.some((fm) => normalizeMemberIdMatch(fm.memberNo, String(memberNo)));
        if (!allowed) {
          res.status(403).json({error: 'ご家族の会員番号でのみ予約できます'});
          return;
        }
      } catch (err) {
        const e = err as {status?: number; message?: string};
        res.status(e.status || 502).json({error: e.message || '家族確認に失敗しました'});
        return;
      }
    }

    if (auth.mode === 'gas') {
      try {
        const r = await callGasBackend<{outcome: 'confirmed' | 'waitlist'}>(
          auth.gasUrl,
          'reserveSchedule',
          {scheduleId, memberNo, childName, actor},
        );
        res.json({ok: true, outcome: r.outcome});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || '予約処理に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      // 1. Check ticket balance
      const ticketTab = await ensureSheetExists(
        SERVER_CONFIG.memberSpreadsheetId,
        TICKET_SHEET_TITLE,
        TICKET_HEADERS,
        accessToken,
        false,
        TICKET_SHEET_LEGACY_TITLES,
      );
      const ticketRows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, ticketTab, accessToken);
      const tickets = parseTicketRows(ticketRows);
      const activeTicketIdx = tickets.findIndex(
        (t) => !t.deleted && normalizeMemberIdMatch(t.memberNo, memberNo) && t.remainingCount > 0,
      );
      if (activeTicketIdx < 0) {
        res.status(400).json({error: '有効なチケット残高がありません。チケットをご購入ください。'});
        return;
      }

      // 2. Load schedules
      const schedTab = await ensureSheetExists(
        SERVER_CONFIG.bookingSpreadsheetId,
        BOOKING_SHEET_TITLE,
        SCHEDULE_HEADERS,
        accessToken,
        true,
        BOOKING_SHEET_LEGACY_TITLES,
      );
      const schedRows = await readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, schedTab, accessToken);
      const schedules = schedRows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToSchedule(r, i, schedRows[0] || []));

      const target = schedules.find((s) => s.scheduleId === scheduleId);
      if (!target) {
        res.status(404).json({error: '指定されたスケジュールが見つかりません'});
        return;
      }
      if (target.participants.includes(childName) || target.waitlist.includes(childName)) {
        res.status(400).json({error: 'すでに予約またはキャンセル待ち登録済みです'});
        return;
      }

      let outcome: 'confirmed' | 'waitlist' = 'confirmed';
      if (target.participants.length < target.capacity) {
        target.participants.push(childName);
        // Consume 1 ticket & record usage date
        const currentTicket = tickets[activeTicketIdx];
        tickets[activeTicketIdx] = {
          ...currentTicket,
          remainingCount: Math.max(0, currentTicket.remainingCount - 1),
          usedDates: [...(currentTicket.usedDates || []), target.date],
        };

        await clearAndWriteSheet(
          SERVER_CONFIG.memberSpreadsheetId,
          ticketTab,
          [TICKET_HEADERS, ...tickets.map(ticketToRow)],
          accessToken,
        );

        const attendTab = await ensureSheetExists(
          SERVER_CONFIG.memberSpreadsheetId,
          '参加履歴',
          ATTENDANCE_HEADERS,
          accessToken,
        );
        await appendSheetRow(
          SERVER_CONFIG.memberSpreadsheetId,
          attendTab,
          [
            `ATT-${Date.now()}`,
            toSheetMemberNoCell(memberNo),
            target.date,
            childName,
            'アプリ予約',
            'FALSE',
          ],
          accessToken,
        );
      } else if (target.waitlist.length < target.waitlistCapacity) {
        outcome = 'waitlist';
        target.waitlist.push(childName);
      } else {
        res.status(400).json({error: '参加枠・待機枠ともに満席です'});
        return;
      }

      await clearAndWriteSheet(
        SERVER_CONFIG.bookingSpreadsheetId,
        schedTab,
        [SCHEDULE_HEADERS, ...schedules.map(scheduleToRow)],
        accessToken,
      );
      await recordWorkspaceLog(
        accessToken,
        actor || childName,
        '予約',
        outcome === 'confirmed' ? '予約完了' : 'キャンセル待ち登録',
        `${target.date} ${target.time} / ${childName}`,
      );
      res.json({ok: true, outcome});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || '予約処理に失敗しました'});
    }
  });

  // Sync Google Calendar events into app view / import
  app.get('/api/workspace/calendar/events', requireDeviceAuth, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const force = req.query.force === '1' || req.query.force === 'true';

    if (auth.mode === 'gas') {
      try {
        let calData: {events: unknown[]; warning?: string};
        if (!force && calendarCacheEntry && calendarCacheEntry.expiresAt > Date.now()) {
          calData = calendarCacheEntry.data;
        } else {
          if (!calendarInFlight || force) {
            calendarInFlight = callGasBackend<{events?: unknown[]; warning?: string}>(
              auth.gasUrl,
              'calendarEvents',
            )
              .then((r) => {
                const formattedWarn =
                  r.warning && /Required permissions|auth\/calendar|authorization/i.test(r.warning)
                    ? 'GAS側でGoogleカレンダー権限が未承認です。Apps Scriptエディタで関数「authorizeAtelierPermissions」を1回実行してアクセスを許可し、ウェブアプリを「新バージョン」で再デプロイしてください。'
                    : r.warning;
                const payload = {events: r.events || [], warning: formattedWarn};
                calendarCacheEntry = {data: payload, expiresAt: Date.now() + CALENDAR_TTL_MS};
                return payload;
              })
              .finally(() => {
                calendarInFlight = null;
              });
          }
          calData = await calendarInFlight;
        }
        res.json(calData);
      } catch {
        res.json({events: []});
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const timeMin = new Date(Date.now() - 1000 * 60 * 60 * 24 * 30).toISOString();
      const calId = encodeURIComponent(SERVER_CONFIG.googleCalendarId);
      const calRes = await googleFetch(
        `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?singleEvents=true&orderBy=startTime&timeMin=${encodeURIComponent(timeMin)}&maxResults=50`,
        accessToken,
      );
      if (calRes.status === 401) {
        res.status(401).json({error: 'Google認証が必要です'});
        return;
      }
      if (!calRes.ok) {
        res.json({
          events: [],
          warning:
            calRes.status === 403
              ? 'Googleカレンダーのアクセス権限がありません（403）。カレンダーの共有設定または権限の再承認をご確認ください。'
              : calRes.status === 404
                ? '指定されたGoogleカレンダーが見つかりません（404）。GOOGLE_CALENDAR_IDをご確認ください。'
                : `カレンダー取得に失敗しました（${calRes.status}）`,
        });
        return;
      }
      const data = (await calRes.json()) as {items?: Array<{id: string; summary?: string; start?: {dateTime?: string; date?: string}; end?: {dateTime?: string; date?: string}; description?: string}>};
      res.json({events: data.items || []});
    } catch (err) {
      res.status(500).json({error: 'Googleカレンダーの取得に失敗しました', detail: String(err)});
    }
  });

  // ---------- 8b. Google Forms Preview (New + Update diffs without mutating sheet) ----------
  app.post('/api/workspace/forms/preview', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;

    if (auth.mode === 'gas') {
      try {
        const r = await callGasBackend<FormPreviewResult>(auth.gasUrl, 'previewForms', {});
        res.json({
          ok: true,
          newCandidates: Array.isArray(r.newCandidates) ? r.newCandidates : [],
          updateCandidates: Array.isArray(r.updateCandidates) ? r.updateCandidates : [],
          upToDateCount: r.upToDateCount || 0,
          totalResponses: r.totalResponses || 0,
        });
      } catch (err) {
        const e = err as GasSyncError;
        if (e.message && e.message.includes('未対応のアクション')) {
          res.status(409).json({
            error:
              'フォームの新規・更新プレビュー機能を利用するには、設定画面から最新GASコード（v16）をコピーして再デプロイしてください。',
            needsGasUpdate: true,
          });
          return;
        }
        res
          .status(e.status || 502)
          .json({error: e.message || 'Googleフォームの回答取得に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const safeFormId = encodeURIComponent(SERVER_CONFIG.googleFormId.trim());
      const [formMetaRes, responsesRes] = await Promise.all([
        googleFetch(`https://forms.googleapis.com/v1/forms/${safeFormId}`, accessToken),
        googleFetch(`https://forms.googleapis.com/v1/forms/${safeFormId}/responses`, accessToken),
      ]);
      if (formMetaRes.status === 401 || responsesRes.status === 401) {
        res.status(401).json({error: 'Google認証が必要です'});
        return;
      }

      const normalizedEntries: Array<{
        answerMap: Record<string, string>;
        submittedDateTime: string;
        respondentEmail?: string;
      }> = [];

      if (formMetaRes.ok && responsesRes.ok) {
        const formMeta = (await formMetaRes.json()) as {
          items?: Array<{title?: string; questionItem?: {question?: {questionId?: string}}}>;
        };
        const formResponses = (await responsesRes.json()) as {
          responses?: Array<{
            responseId: string;
            lastSubmittedTime?: string;
            respondentEmail?: string;
            answers?: Record<string, {textAnswers?: {answers?: Array<{value?: string}>}}>;
          }>;
        };
        const questionTitleById = new Map<string, string>();
        for (const item of formMeta.items || []) {
          const qId = item.questionItem?.question?.questionId;
          if (qId && item.title) questionTitleById.set(qId, item.title.trim());
        }
        for (const resp of formResponses.responses || []) {
          const answerMap: Record<string, string> = {};
          for (const [qId, ans] of Object.entries(resp.answers || {})) {
            const title = questionTitleById.get(qId) || qId;
            const val = (ans.textAnswers?.answers || [])
              .map((a) => a.value || '')
              .join(', ')
              .trim();
            answerMap[title] = val;
          }
          normalizedEntries.push({
            answerMap,
            submittedDateTime: formatDateTimeJst(resp.lastSubmittedTime || new Date()),
            respondentEmail: resp.respondentEmail,
          });
        }
      } else {
        const driveCheck = await googleFetch(
          `https://www.googleapis.com/drive/v3/files/${safeFormId}?fields=id,name,mimeType&supportsAllDrives=true`,
          accessToken,
        );
        if (driveCheck.ok) {
          const meta = (await driveCheck.json()) as {mimeType?: string; name?: string};
          if (meta.mimeType === 'application/vnd.google-apps.spreadsheet') {
            const respTitles = await getSheetTitles(SERVER_CONFIG.googleFormId, accessToken);
            const firstTab = respTitles[0];
            if (firstTab) {
              const respRows = await readSheetRows(SERVER_CONFIG.googleFormId, firstTab, accessToken);
              const headers = respRows[0] || [];
              for (const row of respRows.slice(1)) {
                if (!row.some((c) => String(c || '').trim())) continue;
                const answerMap: Record<string, string> = {};
                headers.forEach((h, i) => {
                  if (h) answerMap[String(h).trim()] = String(row[i] ?? '').trim();
                });
                const rawTs = answerMap['タイムスタンプ'] || answerMap['Timestamp'] || '';
                const submittedDateTime = formatDateTimeJst(rawTs) || formatDateTimeJst(new Date());
                normalizedEntries.push({answerMap, submittedDateTime});
              }
            }
          } else {
            res.status(responsesRes.status).json({
              error: `Googleフォーム「${meta.name || ''}」の回答を取得できませんでした（${responsesRes.status}）。`,
            });
            return;
          }
        } else {
          res.status(responsesRes.status).json({
            error: `Googleフォームが見つかりませんでした（${responsesRes.status}）。GOOGLE_FORM_IDをご確認ください。`,
          });
          return;
        }
      }

      let masterSchools: SchoolRecord[] = [];
      try {
        const sRows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, '学校', accessToken);
        masterSchools = parseSchoolRows(sRows);
      } catch {
        // Ignore if school tab not readable
      }

      const tab = await ensureSheetExists(
        SERVER_CONFIG.memberSpreadsheetId,
        MEMBER_SHEET_TITLE,
        PROFILE_HEADERS,
        accessToken,
        true,
        MEMBER_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
      const headerRow = rows[0] || [];
      const allMembers = rows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToMember(r, i, headerRow, masterSchools));
      const activeMembers = allMembers.filter((m) => !m.deleted);

      const normalizeCompare = (field: string, val: unknown): string => {
        const s = String(val || '').replace(/[\s\u3000]+/g, ' ').trim();
        if (!s) return '';
        if (field === 'birthDate') return normalizeDateYmd(s);
        if (
          field === 'childPhone' ||
          field === 'guardianPhone' ||
          field === 'pickup1Phone' ||
          field === 'pickup2Phone'
        ) {
          return normalizeJapanPhone(s).replace(/[^0-9]/g, '');
        }
        if (field === 'childName' || field === 'furigana' || field === 'guardianName') {
          return s.replace(/[\s\u3000]+/g, '');
        }
        return s;
      };

      const DIFF_FIELDS: Array<[keyof MemberProfile, string]> = [
        ['childName', 'お子さまの名前'],
        ['furigana', 'ふりがな'],
        ['birthDate', '生年月日'],
        ['gender', '性別'],
        ['schoolName', '学校・園名'],
        ['address', '住所'],
        ['childPhone', 'お子さんの携帯電話'],
        ['returnMethod', '帰宅方法'],
        ['likesStrengths', '好きなこと・得意なこと'],
        ['dislikesCaution', '苦手なこと・気をつけて欲しいこと'],
        ['healthAllergy', '健康・アレルギー'],
        ['otherNotes', 'その他伝達事項'],
        ['guardianName', 'おうちの方の氏名'],
        ['guardianPhone', 'おうちの方の連絡先'],
        ['email', 'メールアドレス'],
        ['pickup1Name', 'お迎え①お名前'],
        ['pickup1Relation', 'お迎え①続柄'],
        ['pickup1Phone', 'お迎え①電話番号'],
        ['pickup2Name', 'お迎え②お名前'],
        ['pickup2Relation', 'お迎え②続柄'],
        ['pickup2Phone', 'お迎え②電話番号'],
      ];

      normalizedEntries.sort((a, b) =>
        String(a.submittedDateTime || '').localeCompare(String(b.submittedDateTime || '')),
      );

      const latestNewByKey = new Map<string, FormSyncNewCandidate>();
      const latestUpdateByMemberNo = new Map<
        string,
        {
          responseKey: string;
          submittedAt: string;
          existingMember: MemberProfile;
          parsedData: Partial<MemberProfile>;
        }
      >();

      for (const entry of normalizedEntries) {
        const answerMap = entry.answerMap;
        const pick = (...keys: string[]) => {
          for (const k of keys) {
            if (answerMap[k]) return answerMap[k];
            const fuzzy = Object.keys(answerMap).find((t) => t.includes(k));
            if (fuzzy && answerMap[fuzzy]) return answerMap[fuzzy];
          }
          return '';
        };
        const pickExact = (...keys: string[]) => {
          for (const k of keys) {
            if (answerMap[k]) return answerMap[k];
          }
          return '';
        };

        const rawChildLast = pickExact('お子さまの姓', 'お子様の姓', '姓');
        const rawChildFirst = pickExact('お子さまの名', 'お子様の名', '名');
        const rawChildName = pick('お子さまの名前', 'お子様の名前', 'お子さまのお名前', 'お子様のお名前');
        const rawKana =
          pickExact('ふりがな', 'フリガナ', 'お子さまのふりがな', 'お子様のふりがな') || pick('ふりがな');
        const rawGuard = pick('おうちの方の氏名', '保護者');
        const inferred = inferJapaneseNameSplit(rawChildName, rawKana);
        const childLastName = rawChildLast || inferred.lastName;
        const childFirstName = rawChildFirst || inferred.firstName;
        const childName = combineFullName(childLastName, childFirstName, rawChildName);
        const email = pick('メールアドレス') || entry.respondentEmail || '';
        if (!childName && !email) continue;

        const submittedAt = entry.submittedDateTime;
        const normName = normalizeNameForDuplicate(childName);
        const birthDate = normalizeDateYmd(pick('生年月日') || '');
        const address = pick('住所') || '';
        const rawSchool = pick('学校名') || '';
        const matchedSchool = matchSchoolFromMaster(rawSchool, masterSchools, address);
        const guardInferred = inferJapaneseNameSplit(rawGuard, '', childLastName);
        const guardianLastName = pickExact('おうちの方の姓', '保護者の姓') || guardInferred.lastName;
        const guardianFirstName = pickExact('おうちの方の名', '保護者の名') || guardInferred.firstName;
        const guardianName = combineFullName(guardianLastName, guardianFirstName, rawGuard);
        const furiganaLast =
          pickExact('姓ふりがな', 'ふりがな（せい）', 'せい', 'セイ') || inferred.furiganaLast;
        const furiganaFirst =
          pickExact('名ふりがな', 'ふりがな（めい）', 'めい', 'メイ') || inferred.furiganaFirst;
        const furigana = combineFullName(furiganaLast, furiganaFirst, rawKana);

        const parsedData: Partial<MemberProfile> = {
          childLastName,
          childFirstName,
          childName,
          furiganaLast,
          furiganaFirst,
          furigana,
          birthDate,
          gender: normalizeGender(pick('性別')),
          schoolName: matchedSchool,
          grade: calculateJapaneseGrade(birthDate) || pick('学年'),
          address,
          childPhone: normalizeJapanPhone(pick('お子さんの携帯電話', '携帯電話')),
          likesStrengths: pick('好きなこと', '得意なこと'),
          dislikesCaution: pick('苦手なこと', '気をつけて'),
          healthAllergy: pick('健康', 'アレルギー'),
          otherNotes: pick('その他伝達事項', '伝達事項'),
          guardianLastName,
          guardianFirstName,
          guardianName,
          guardianPhone: normalizeJapanPhone(pick('おうちの方の連絡先', '保護者連絡先')),
          email,
          returnMethod: pick('帰宅方法'),
          pickup1Name: pick('お迎えに来られる方のお名前①', 'お迎え①'),
          pickup1Relation: pick('続柄①'),
          pickup1Phone: normalizeJapanPhone(pick('電話番号①')),
          pickup2Name: pick('お迎えに来られる方のお名前②', 'お迎え②'),
          pickup2Relation: pick('続柄②'),
          pickup2Phone: normalizeJapanPhone(pick('電話番号②')),
          initialFormSubmittedDate: submittedAt,
        };

        const sameNameMatches = normName
          ? activeMembers.filter((m) => normalizeNameForDuplicate(m.childName) === normName)
          : [];
        let matched: MemberProfile | null = null;
        let sameNameHint = '';
        if (sameNameMatches.length > 0) {
          for (const cand of sameNameMatches) {
            const candBirth = normalizeDateYmd(cand.birthDate || '');
            const sameBirth = !birthDate || !candBirth || birthDate === candBirth;
            const sameGuard =
              !guardianName ||
              !cand.guardianName ||
              normalizeNameForDuplicate(cand.guardianName) === normalizeNameForDuplicate(guardianName);
            const sameEmail = Boolean(
              email && cand.email && email.toLowerCase() === String(cand.email).toLowerCase(),
            );
            if (sameBirth || sameGuard || sameEmail) {
              matched = cand;
              break;
            }
          }
          if (!matched) {
            sameNameHint = `同姓同名の既存会員あり（${sameNameMatches[0].memberNo}）`;
          }
        } else if (birthDate && email) {
          const byBirthEmail = activeMembers.filter(
            (m) =>
              normalizeDateYmd(m.birthDate || '') === birthDate &&
              String(m.email || '').toLowerCase() === email.toLowerCase(),
          );
          if (byBirthEmail.length === 1) {
            matched = byBirthEmail[0];
          }
        }

        const responseKey = `${normName || email}|${submittedAt}`;
        if (matched) {
          latestUpdateByMemberNo.set(matched.memberNo, {
            responseKey,
            submittedAt,
            existingMember: {...matched},
            parsedData,
          });
        } else {
          const dedupeKey = `${normName || email}|${birthDate || ''}`;
          latestNewByKey.set(dedupeKey, {
            responseKey,
            submittedAt,
            childName: childName || email,
            furigana,
            birthDate,
            guardianName,
            schoolName: matchedSchool,
            email,
            sameNameHint: sameNameHint || undefined,
            memberData: parsedData,
          });
        }
      }

      const newCandidates = Array.from(latestNewByKey.values());
      const updateCandidates: FormSyncUpdateCandidate[] = [];
      let upToDateCount = 0;

      for (const item of latestUpdateByMemberNo.values()) {
        const existing = item.existingMember;
        const parsed = item.parsedData;
        const diffs: FormFieldDiff[] = [];
        const merged: MemberProfile = {...existing};

        for (const [field, label] of DIFF_FIELDS) {
          const rawAfter = String(parsed[field] ?? '').trim();
          if (!rawAfter) continue;
          const rawBefore = String(existing[field] ?? '').trim();
          if (normalizeCompare(field, rawBefore) !== normalizeCompare(field, rawAfter)) {
            diffs.push({field, label, before: rawBefore, after: rawAfter});
            (merged as unknown as Record<string, unknown>)[field] = rawAfter;
            if (field === 'childName') {
              merged.childLastName = parsed.childLastName || merged.childLastName;
              merged.childFirstName = parsed.childFirstName || merged.childFirstName;
            } else if (field === 'furigana') {
              merged.furiganaLast = parsed.furiganaLast || merged.furiganaLast;
              merged.furiganaFirst = parsed.furiganaFirst || merged.furiganaFirst;
            } else if (field === 'guardianName') {
              merged.guardianLastName = parsed.guardianLastName || merged.guardianLastName;
              merged.guardianFirstName = parsed.guardianFirstName || merged.guardianFirstName;
            } else if (field === 'birthDate' && parsed.grade) {
              merged.grade = parsed.grade;
            }
          }
        }

        if (diffs.length === 0) {
          upToDateCount++;
          continue;
        }

        if (
          item.submittedAt &&
          (!existing.initialFormSubmittedDate ||
            String(item.submittedAt) > String(existing.initialFormSubmittedDate))
        ) {
          merged.initialFormSubmittedDate = item.submittedAt;
        }

        updateCandidates.push({
          responseKey: item.responseKey,
          submittedAt: item.submittedAt,
          memberNo: existing.memberNo,
          childName: existing.childName || parsed.childName || '',
          guardianName: existing.guardianName || parsed.guardianName || '',
          existingMember: existing,
          mergedMember: merged,
          diffs,
        });
      }

      newCandidates.sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
      updateCandidates.sort((a, b) =>
        String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')),
      );

      res.json({
        ok: true,
        newCandidates,
        updateCandidates,
        upToDateCount,
        totalResponses: normalizedEntries.length,
      });
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || 'Googleフォームの回答取得に失敗しました'});
    }
  });

  // ---------- 9. Google Forms New-Only Import → 会員名簿 ----------
  app.post('/api/workspace/forms/sync', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const actor = String(req.body?.actor || 'スタッフ');
    const forceAddKeys = Array.isArray(req.body?.forceAddKeys)
      ? (req.body.forceAddKeys as unknown[]).map((k) => String(k || '').trim()).filter(Boolean)
      : [];

    if (auth.mode === 'gas') {
      try {
        const r = await callGasBackend<{
          addedCount: number;
          updatedCount: number;
          skippedCount?: number;
          duplicateAlerts?: FormDuplicateAlert[];
        }>(auth.gasUrl, 'syncForms', {actor, forceAddKeys});
        res.json({
          ok: true,
          addedCount: r.addedCount || 0,
          updatedCount: r.updatedCount || 0,
          skippedCount: r.skippedCount || 0,
          duplicateAlerts: Array.isArray(r.duplicateAlerts) ? r.duplicateAlerts : [],
        });
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || 'フォームからの新規取得に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const safeFormId = encodeURIComponent(SERVER_CONFIG.googleFormId.trim());
      const [formMetaRes, responsesRes] = await Promise.all([
        googleFetch(`https://forms.googleapis.com/v1/forms/${safeFormId}`, accessToken),
        googleFetch(`https://forms.googleapis.com/v1/forms/${safeFormId}/responses`, accessToken),
      ]);
      if (formMetaRes.status === 401 || responsesRes.status === 401) {
        res.status(401).json({error: 'Google認証が必要です'});
        return;
      }

      const normalizedEntries: Array<{
        answerMap: Record<string, string>;
        submittedDateTime: string;
        respondentEmail?: string;
      }> = [];

      if (formMetaRes.ok && responsesRes.ok) {
        const formMeta = (await formMetaRes.json()) as {
          items?: Array<{title?: string; questionItem?: {question?: {questionId?: string}}}>;
        };
        const formResponses = (await responsesRes.json()) as {
          responses?: Array<{
            responseId: string;
            lastSubmittedTime?: string;
            respondentEmail?: string;
            answers?: Record<string, {textAnswers?: {answers?: Array<{value?: string}>}}>;
          }>;
        };

        const questionTitleById = new Map<string, string>();
        for (const item of formMeta.items || []) {
          const qId = item.questionItem?.question?.questionId;
          if (qId && item.title) questionTitleById.set(qId, item.title.trim());
        }

        for (const resp of formResponses.responses || []) {
          const answerMap: Record<string, string> = {};
          for (const [qId, ans] of Object.entries(resp.answers || {})) {
            const title = questionTitleById.get(qId) || qId;
            const val = (ans.textAnswers?.answers || [])
              .map((a) => a.value || '')
              .join(', ')
              .trim();
            answerMap[title] = val;
          }
          normalizedEntries.push({
            answerMap,
            submittedDateTime: formatDateTimeJst(resp.lastSubmittedTime || new Date()),
            respondentEmail: resp.respondentEmail,
          });
        }
      } else {
        // Fallback: Check via Google Drive API whether the ID is a Form Response Spreadsheet or inaccessible
        const driveCheck = await googleFetch(
          `https://www.googleapis.com/drive/v3/files/${safeFormId}?fields=id,name,mimeType&supportsAllDrives=true`,
          accessToken,
        );
        if (driveCheck.ok) {
          const meta = (await driveCheck.json()) as {mimeType?: string; name?: string};
          if (meta.mimeType === 'application/vnd.google-apps.spreadsheet') {
            const respTitles = await getSheetTitles(SERVER_CONFIG.googleFormId, accessToken);
            const firstTab = respTitles[0];
            if (firstTab) {
              const respRows = await readSheetRows(SERVER_CONFIG.googleFormId, firstTab, accessToken);
              const headers = respRows[0] || [];
              for (const row of respRows.slice(1)) {
                if (!row.some((c) => String(c || '').trim())) continue;
                const answerMap: Record<string, string> = {};
                headers.forEach((h, i) => {
                  if (h) answerMap[String(h).trim()] = String(row[i] ?? '').trim();
                });
                const rawTs = answerMap['タイムスタンプ'] || answerMap['Timestamp'] || '';
                const submittedDateTime = formatDateTimeJst(rawTs) || formatDateTimeJst(new Date());
                normalizedEntries.push({
                  answerMap,
                  submittedDateTime,
                });
              }
            }
          } else {
            res.status(responsesRes.status).json({
              error: `Googleフォーム「${meta.name || ''}」の回答を取得できませんでした（${responsesRes.status}）。Googleフォームの編集権限があるアカウントか、回答スプレッドシートIDをGOOGLE_FORM_IDに設定してください。`,
            });
            return;
          }
        } else {
          res.status(responsesRes.status).json({
            error: `Googleフォームが見つかりませんでした（${responsesRes.status}）。シークレット（GOOGLE_FORM_ID）に回答用URL（/d/e/...）ではなくフォーム編集画面のIDまたは回答スプレッドシートIDが設定されているか、閲覧・編集権限があるかご確認ください。`,
          });
          return;
        }
      }

      let masterSchools: SchoolRecord[] = [];
      try {
        const sRows = await readSheetRows(SERVER_CONFIG.staffSpreadsheetId, '学校', accessToken);
        masterSchools = parseSchoolRows(sRows);
      } catch {
        // Ignore if school tab not readable
      }

      const tab = await ensureSheetExists(
        SERVER_CONFIG.memberSpreadsheetId,
        MEMBER_SHEET_TITLE,
        PROFILE_HEADERS,
        accessToken,
        true,
        MEMBER_SHEET_LEGACY_TITLES,
      );
      const rows = await readSheetRows(SERVER_CONFIG.memberSpreadsheetId, tab, accessToken);
      const headerRow = rows[0] || [];
      const members = rows
        .slice(1)
        .filter((r) => r.some(Boolean))
        .map((r, i) => rowToMember(r, i, headerRow, masterSchools));

      let addedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const duplicateAlerts: FormDuplicateAlert[] = [];
      const forceSet = new Set(forceAddKeys);
      let sheetModified = false;

      for (const entry of normalizedEntries) {
        const answerMap = entry.answerMap;

        const pick = (...keys: string[]) => {
          for (const k of keys) {
            if (answerMap[k]) return answerMap[k];
            const fuzzy = Object.keys(answerMap).find((t) => t.includes(k));
            if (fuzzy && answerMap[fuzzy]) return answerMap[fuzzy];
          }
          return '';
        };

        const pickExact = (...keys: string[]) => {
          for (const k of keys) {
            if (answerMap[k]) return answerMap[k];
          }
          return '';
        };

        const rawChildLast = pickExact('お子さまの姓', 'お子様の姓', '姓');
        const rawChildFirst = pickExact('お子さまの名', 'お子様の名', '名');
        const rawChildName = pick('お子さまの名前', 'お子様の名前', 'お子さまのお名前', 'お子様のお名前');
        const rawKana =
          pickExact('ふりがな', 'フリガナ', 'お子さまのふりがな', 'お子様のふりがな') || pick('ふりがな');
        const rawGuard = pick('おうちの方の氏名', '保護者');
        const inferred = inferJapaneseNameSplit(rawChildName, rawKana);
        const childLastName = rawChildLast || inferred.lastName;
        const childFirstName = rawChildFirst || inferred.firstName;
        const childName = combineFullName(childLastName, childFirstName, rawChildName);
        const email = pick('メールアドレス') || entry.respondentEmail || '';
        if (!childName && !email) continue;

        const submittedDateTime = entry.submittedDateTime;
        const normName = normalizeNameForDuplicate(childName);
        const birthDate = pick('生年月日') || '';
        const address = pick('住所') || '';
        const rawSchool = pick('学校名') || '';
        const matchedSchool = matchSchoolFromMaster(rawSchool, masterSchools, address);
        const guardInferred = inferJapaneseNameSplit(rawGuard, '', childLastName);
        const guardianLastName =
          pickExact('おうちの方の姓', '保護者の姓') || guardInferred.lastName;
        const guardianFirstName =
          pickExact('おうちの方の名', '保護者の名') || guardInferred.firstName;
        const guardianName = combineFullName(guardianLastName, guardianFirstName, rawGuard);
        const furiganaLast =
          pickExact('姓ふりがな', 'ふりがな（せい）', 'せい', 'セイ') || inferred.furiganaLast;
        const furiganaFirst =
          pickExact('名ふりがな', 'ふりがな（めい）', 'めい', 'メイ') || inferred.furiganaFirst;
        const furigana = combineFullName(furiganaLast, furiganaFirst, rawKana);

        // 1. Check if this exact form submission was already imported (same name + same timestamp)
        const exactImportedIdx = members.findIndex((m) => {
          if (normName && normalizeNameForDuplicate(m.childName) !== normName) return false;
          if (!normName && email && m.email !== email) return false;
          return Boolean(
            submittedDateTime &&
              m.initialFormSubmittedDate &&
              formatDateTimeJst(m.initialFormSubmittedDate) === submittedDateTime,
          );
        });
        if (exactImportedIdx >= 0) {
          skippedCount++;
          continue;
        }

        // 2. Backfill datetime if existing member already has matching date-only submission & same name
        const dateOnlyBackfillIdx = members.findIndex((m) => {
          if (!normName || normalizeNameForDuplicate(m.childName) !== normName) return false;
          const existingTs = formatDateTimeJst(m.initialFormSubmittedDate);
          if (!existingTs || existingTs.length !== 10) return false;
          if (existingTs !== submittedDateTime.slice(0, 10)) return false;
          if (birthDate && m.birthDate && birthDate !== m.birthDate) return false;
          return true;
        });
        if (dateOnlyBackfillIdx >= 0) {
          members[dateOnlyBackfillIdx] = {
            ...members[dateOnlyBackfillIdx],
            initialFormSubmittedDate: submittedDateTime,
          };
          updatedCount++;
          sheetModified = true;
          continue;
        }

        // 3. Check 同姓同名 (same normalized child name among active members)
        const sameNameMatches = normName
          ? members.filter((m) => !m.deleted && normalizeNameForDuplicate(m.childName) === normName)
          : [];
        const responseKey = `${normName || email}|${submittedDateTime}`;

        if (sameNameMatches.length > 0 && !forceSet.has(responseKey)) {
          duplicateAlerts.push({
            responseKey,
            childName: childName || email,
            furigana,
            birthDate,
            guardianName,
            schoolName: matchedSchool,
            submittedAt: submittedDateTime,
            existingMembers: sameNameMatches.map((m) => ({
              memberNo: m.memberNo,
              childName: m.childName,
              birthDate: m.birthDate,
              guardianName: m.guardianName,
              initialFormSubmittedDate: m.initialFormSubmittedDate,
            })),
          });
          continue;
        }

        // 4. Not duplicated (or explicitly confirmed as force-add): append as new member with 3-digit ID
        const nextMemberNo = allocateNextMemberNo3Digit(members.map((m) => m.memberNo));
        const newMember: MemberInternalRow = {
          ...normalizeMemberObject(
            {
              memberNo: nextMemberNo,
              childLastName,
              childFirstName,
              childName,
              furiganaLast,
              furiganaFirst,
              furigana,
              birthDate,
              gender: normalizeGender(pick('性別')),
              schoolName: matchedSchool,
              grade: calculateJapaneseGrade(birthDate) || pick('学年'),
              address,
              childPhone: normalizeJapanPhone(pick('お子さんの携帯電話', '携帯電話')),
              likesStrengths: pick('好きなこと', '得意なこと'),
              dislikesCaution: pick('苦手なこと', '気をつけて'),
              healthAllergy: pick('健康', 'アレルギー'),
              otherNotes: pick('その他伝達事項', '伝達事項'),
              guardianLastName,
              guardianFirstName,
              guardianName,
              guardianPhone: normalizeJapanPhone(pick('おうちの方の連絡先', '保護者連絡先')),
              email,
              returnMethod: pick('帰宅方法'),
              pickup1Name: pick('お迎えに来られる方のお名前①', 'お迎え①'),
              pickup1Relation: pick('続柄①'),
              pickup1Phone: normalizeJapanPhone(pick('電話番号①')),
              pickup2Name: pick('お迎えに来られる方のお名前②', 'お迎え②'),
              pickup2Relation: pick('続柄②'),
              pickup2Phone: normalizeJapanPhone(pick('電話番号②')),
              initialFormSubmittedDate: submittedDateTime,
              hasPassword: false,
              sortOrder: members.length + 1,
              deleted: false,
            },
            members.length,
            masterSchools,
          ),
          storedPassword: '',
        };

        members.push(newMember);
        addedCount++;
        sheetModified = true;
      }

      if (sheetModified) {
        await clearAndWriteSheet(
          SERVER_CONFIG.memberSpreadsheetId,
          tab,
          [PROFILE_HEADERS, ...members.map(memberToRow)],
          accessToken,
        );
      }
      await recordWorkspaceLog(
        accessToken,
        actor,
        'Googleフォーム',
        'フォームから新規取得',
        `新規 ${addedCount}件 / 同姓同名アラート ${duplicateAlerts.length}件 / 取得済 ${skippedCount}件`,
      );

      res.json({ok: true, addedCount, updatedCount, skippedCount, duplicateAlerts});
    } catch (err: unknown) {
      const e = err as {status?: number; message?: string};
      res.status(e.status || 500).json({error: e.message || 'フォームからの新規取得に失敗しました'});
    }
  });

  // ---------- 10. Google Drive Media List, Upload, Tags & Cached Proxy ----------
  function applyMediaTagOverlay(items: DriveMediaItem[]): DriveMediaItem[] {
    return items.map((item) => {
      const overlay = mediaTagOverlay.get(item.id);
      if (overlay !== undefined) {
        return {...item, tags: overlay};
      }
      return {...item, tags: Array.isArray(item.tags) ? item.tags : []};
    });
  }

  app.get('/api/workspace/drive/media', requireDeviceAuth, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;

    const folderKey = String(req.query.folder || 'session') as 'profile' | 'session' | 'staff';
    const folderId = SERVER_CONFIG.driveFolders[folderKey];
    const force = req.query.force === '1' || req.query.force === 'true';
    if (!folderId) {
      res.status(400).json({error: '無効なフォルダ指定です'});
      return;
    }

    const cacheKey = `${auth.mode}:${folderKey}`;
    if (!force) {
      const cached = driveListCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json({items: applyMediaTagOverlay(cached.items)});
        return;
      }
    }

    if (auth.mode === 'gas') {
      try {
        let p = !force ? driveListInFlight.get(cacheKey) : undefined;
        if (!p) {
          p = callGasBackend<{items?: DriveMediaItem[]}>(auth.gasUrl, 'driveList', {
            folder: folderKey,
          })
            .then((r) => {
              const items = r.items || [];
              driveListCache.set(cacheKey, {items, expiresAt: Date.now() + DRIVE_LIST_TTL_MS});
              return items;
            })
            .finally(() => {
              driveListInFlight.delete(cacheKey);
            });
          driveListInFlight.set(cacheKey, p);
        }
        const items = await p;
        res.json({items: applyMediaTagOverlay(items)});
      } catch (err) {
        const e = err as GasSyncError;
        res.status(e.status || 502).json({error: e.message || 'Googleドライブ同期に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const q = encodeURIComponent(
        `'${folderId}' in parents and trashed = false and (mimeType contains 'image/' or mimeType contains 'video/')`,
      );
      const fields = encodeURIComponent('files(id,name,mimeType,modifiedTime,size)');
      const [driveRes, tagRows] = await Promise.all([
        googleFetch(
          `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=modifiedTime%20desc&pageSize=120&supportsAllDrives=true&includeItemsFromAllDrives=true`,
          accessToken,
        ),
        readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, 'メディアタグ', accessToken).catch(
          (): string[][] => [],
        ),
      ]);
      if (driveRes.status === 401) {
        res.status(401).json({error: 'Google認証が必要です'});
        return;
      }
      if (!driveRes.ok) {
        const txt = await driveRes.text();
        res.status(driveRes.status).json({
          error: `Googleドライブの読み込みに失敗しました (${driveRes.status})`,
          detail: txt.slice(0, 200),
        });
        return;
      }
      const tagMap = new Map<string, string[]>();
      for (const row of tagRows.slice(1)) {
        const fid = String(row[0] || '').trim();
        if (!fid) continue;
        const parsed = String(row[1] || '')
          .split(/[,、]/)
          .map((t) => t.trim())
          .filter(Boolean);
        if (parsed.length > 0) tagMap.set(fid, parsed);
      }
      const data = (await driveRes.json()) as {
        files?: Array<{id: string; name: string; mimeType: string; modifiedTime: string; size?: string}>;
      };
      const items: DriveMediaItem[] = (data.files || []).map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        modifiedTime: f.modifiedTime,
        size: f.size,
        folder: folderKey,
        isVideo: f.mimeType.startsWith('video/'),
        tags: tagMap.get(f.id) || [],
      }));
      driveListCache.set(cacheKey, {items, expiresAt: Date.now() + DRIVE_LIST_TTL_MS});
      res.json({items: applyMediaTagOverlay(items)});
    } catch (err) {
      res.status(500).json({error: 'Googleドライブ同期に失敗しました', detail: String(err)});
    }
  });

  app.post('/api/workspace/drive/tags', requireDeviceAuth, requireStaffRole, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;

    const rawUpdates = Array.isArray(req.body?.updates)
      ? (req.body.updates as Array<{fileId?: string; tags?: string[]}>)
      : req.body?.fileId
        ? [{fileId: String(req.body.fileId), tags: Array.isArray(req.body.tags) ? req.body.tags : []}]
        : [];
    const actor = String(req.body?.actor || 'スタッフ');

    const updates = rawUpdates
      .map((u) => ({
        fileId: String(u.fileId || '').trim(),
        tags: Array.from(
          new Set(
            (Array.isArray(u.tags) ? u.tags : [])
              .map((t) => String(t || '').trim())
              .filter(Boolean),
          ),
        ),
      }))
      .filter((u) => u.fileId.length > 0);

    if (updates.length === 0) {
      res.status(400).json({error: '更新対象のメディアが指定されていません'});
      return;
    }

    for (const u of updates) {
      mediaTagOverlay.set(u.fileId, u.tags);
    }

    if (auth.mode === 'gas') {
      try {
        await callGasBackend(auth.gasUrl, 'driveUpdateTags', {updates, actor});
        res.json({ok: true, updatedCount: updates.length, persisted: true});
      } catch (err) {
        const e = err as GasSyncError;
        if (e.message && e.message.includes('未対応のアクション')) {
          res.json({ok: true, updatedCount: updates.length, persisted: false, needsGasUpdate: true});
          return;
        }
        res.status(e.status || 502).json({error: e.message || 'タグの保存に失敗しました'});
      }
      return;
    }

    const accessToken = auth.accessToken;
    try {
      const tab = await ensureSheetExists(
        SERVER_CONFIG.bookingSpreadsheetId,
        'メディアタグ',
        MEDIA_TAG_HEADERS,
        accessToken,
      );
      const rows = await readSheetRows(SERVER_CONFIG.bookingSpreadsheetId, tab, accessToken);
      const map = new Map<string, {tags: string; updatedAt: string}>();
      for (const r of rows.slice(1)) {
        const fid = String(r[0] || '').trim();
        if (fid) map.set(fid, {tags: String(r[1] || '').trim(), updatedAt: String(r[2] || '').trim()});
      }
      const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
      for (const u of updates) {
        if (u.tags.length > 0) {
          map.set(u.fileId, {tags: u.tags.join(', '), updatedAt: nowStr});
        } else {
          map.delete(u.fileId);
        }
      }
      const outRows: (string | number | boolean)[][] = [MEDIA_TAG_HEADERS];
      for (const [fid, val] of map.entries()) {
        outRows.push([fid, val.tags, val.updatedAt]);
      }
      await clearAndWriteSheet(SERVER_CONFIG.bookingSpreadsheetId, tab, outRows, accessToken);
      await recordWorkspaceLog(
        accessToken,
        actor,
        'Googleドライブ',
        'メディアタグ更新',
        `${updates.length}件のタグを更新`,
      );
      res.json({ok: true, updatedCount: updates.length, persisted: true});
    } catch (err) {
      res.status(500).json({error: 'タグの保存に失敗しました', detail: String(err)});
    }
  });

  app.post('/api/workspace/drive/upload', requireDeviceAuth, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;

    const {folder, fileName, mimeType, base64Data, actor, tags} = req.body || {};
    const folderKey = String(folder || 'session') as 'profile' | 'session' | 'staff';
    const folderId = SERVER_CONFIG.driveFolders[folderKey];
    const cleanTags: string[] = Array.isArray(tags)
      ? Array.from(new Set(tags.map((t: unknown) => String(t || '').trim()).filter(Boolean)))
      : [];

    if (!folderId || !fileName || !mimeType || !base64Data) {
      res.status(400).json({error: 'アップロードファイル情報が不足しています'});
      return;
    }
    if (!String(mimeType).startsWith('image/') && !String(mimeType).startsWith('video/')) {
      res.status(400).json({error: '画像または動画ファイルのみアップロード可能です'});
      return;
    }

    if (auth.mode === 'gas') {
      try {
        const r = await callGasBackend<{file: DriveMediaItem}>(auth.gasUrl, 'driveUpload', {
          folder: folderKey,
          fileName: String(fileName).slice(0, 140),
          mimeType: String(mimeType),
          base64Data: String(base64Data),
          actor: actor || 'ユーザー',
          tags: cleanTags,
        });
        if (r.file?.id && cleanTags.length > 0) {
          mediaTagOverlay.set(r.file.id, cleanTags);
        }
        // Pre-warm full cache if small image
        if (r.file?.id && String(mimeType).startsWith('image/')) {
          const buf = Buffer.from(String(base64Data), 'base64');
          setDriveFileCache(`${r.file.id}:full`, buf, String(mimeType));
          setDriveFileCache(`${r.file.id}:thumb`, buf, String(mimeType));
        }
        res.json({ok: true, file: {...r.file, tags: cleanTags}});
      } catch (err) {
        const e = err as GasSyncError;
        const rawMsg = e.message || 'Googleドライブ保存に失敗しました';
        const isDriveAuthError = /権限がありません|Required permissions|auth\/drive|createFile|authorization/i.test(rawMsg);
        res.status(isDriveAuthError ? 403 : e.status || 502).json({
          error: isDriveAuthError
            ? 'Googleドライブ書き込み権限が未承認です。設定画面最下部のコードアイコンから最新GASコードをコピーしてApps Scriptへ保存し、「authorizeAtelierPermissions」を1回実行して許可した後、「デプロイを管理」→「新バージョン」で再デプロイしてください。'
            : rawMsg,
          needsGasUpdate: isDriveAuthError,
        });
      }
      return;
    }

    const accessToken = auth.accessToken;

    try {
      const boundary = `atelier_${crypto.randomBytes(12).toString('hex')}`;
      const metadata = JSON.stringify({
        name: String(fileName).slice(0, 140),
        parents: [folderId],
        mimeType: String(mimeType),
      });
      const fileBuf = Buffer.from(String(base64Data), 'base64');
      const multipartBody = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        ),
        fileBuf,
        Buffer.from(`\r\n--${boundary}--`),
      ]);

      const uploadRes = await googleFetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,modifiedTime,size',
        accessToken,
        {
          method: 'POST',
          headers: {
            'Content-Type': `multipart/related; boundary=${boundary}`,
          },
          body: multipartBody,
        },
      );
      if (uploadRes.status === 401) {
        res.status(401).json({error: 'Google認証が必要です'});
        return;
      }
      if (!uploadRes.ok) {
        const txt = await uploadRes.text();
        res.status(uploadRes.status).json({
          error:
            uploadRes.status === 404 || uploadRes.status === 403
              ? `Googleドライブの保存先フォルダへアクセスできません（${uploadRes.status}）。フォルダの編集権限を確認してください。`
              : `Googleドライブ保存に失敗しました (${uploadRes.status})`,
          detail: txt.slice(0, 200),
        });
        return;
      }
      const created = (await uploadRes.json()) as {
        id: string;
        name: string;
        mimeType: string;
        modifiedTime: string;
        size?: string;
      };
      if (cleanTags.length > 0) {
        mediaTagOverlay.set(created.id, cleanTags);
        try {
          const tab = await ensureSheetExists(
            SERVER_CONFIG.bookingSpreadsheetId,
            'メディアタグ',
            MEDIA_TAG_HEADERS,
            accessToken,
          );
          const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');
          await appendSheetRow(
            SERVER_CONFIG.bookingSpreadsheetId,
            tab,
            [created.id, cleanTags.join(', '), nowStr],
            accessToken,
          );
        } catch {
          // Non-fatal
        }
      }
      if (String(mimeType).startsWith('image/')) {
        setDriveFileCache(`${created.id}:full`, fileBuf, String(mimeType));
        setDriveFileCache(`${created.id}:thumb`, fileBuf, String(mimeType));
      }
      await recordWorkspaceLog(
        accessToken,
        actor || 'ユーザー',
        'Googleドライブ',
        'メディア保存',
        `${folderKey}: ${created.name}`,
      );
      res.json({
        ok: true,
        file: {
          ...created,
          folder: folderKey,
          isVideo: created.mimeType.startsWith('video/'),
          tags: cleanTags,
        },
      });
    } catch (err) {
      res.status(500).json({error: 'アップロードに失敗しました', detail: String(err)});
    }
  });

  app.get('/api/workspace/drive/file/:fileId', requireDeviceAuth, async (req: Request, res: Response) => {
    const auth = await resolveWorkspaceAuth(req, res);
    if (!auth) return;
    const fileId = String(req.params.fileId || '');
    const sizeMode = req.query.size === 'thumb' ? 'thumb' : 'full';
    if (!/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      res.status(400).json({error: '不正なファイルIDです'});
      return;
    }

    const cacheKey = `${fileId}:${sizeMode}`;
    const etag = `"drv-${fileId}-${sizeMode}"`;
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }

    // Serve from server LRU cache (or full cache when thumb requested!)
    const hit =
      driveFileCache.get(cacheKey) ||
      (sizeMode === 'thumb' ? driveFileCache.get(`${fileId}:full`) : undefined);
    if (hit && hit.expiresAt > Date.now()) {
      res.setHeader('Content-Type', hit.contentType);
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
      res.send(hit.buf);
      return;
    }

    try {
      let pending = driveFileInFlight.get(cacheKey);
      if (!pending) {
        pending = (async (): Promise<{buf: Buffer; contentType: string} | null> => {
          if (auth.mode === 'gas') {
            const r = await callGasBackend<{mimeType?: string; base64Data?: string}>(
              auth.gasUrl,
              'driveGetFile',
              {fileId, size: sizeMode},
            );
            if (!r.base64Data) return null;
            return {
              buf: Buffer.from(r.base64Data, 'base64'),
              contentType: r.mimeType || 'application/octet-stream',
            };
          }

          const accessToken = auth.accessToken;
          if (sizeMode === 'thumb') {
            const metaRes = await googleFetch(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=thumbnailLink&supportsAllDrives=true`,
              accessToken,
            );
            if (metaRes.ok) {
              const meta = (await metaRes.json()) as {thumbnailLink?: string};
              if (meta.thumbnailLink) {
                const sizedUrl = meta.thumbnailLink.replace(/=s\d+$/, '=s480');
                const thumbRes = await fetch(sizedUrl, {
                  headers: {Authorization: `Bearer ${accessToken}`},
                });
                if (thumbRes.ok) {
                  return {
                    buf: Buffer.from(await thumbRes.arrayBuffer()),
                    contentType: thumbRes.headers.get('content-type') || 'image/jpeg',
                  };
                }
              }
            }
          }

          const driveRes = await googleFetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
            accessToken,
          );
          if (!driveRes.ok) return null;
          return {
            buf: Buffer.from(await driveRes.arrayBuffer()),
            contentType: driveRes.headers.get('content-type') || 'application/octet-stream',
          };
        })()
          .then((result) => {
            if (result) {
              setDriveFileCache(cacheKey, result.buf, result.contentType);
            }
            return result;
          })
          .finally(() => {
            driveFileInFlight.delete(cacheKey);
          });
        driveFileInFlight.set(cacheKey, pending);
      }

      const result = await pending;
      if (!result) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=86400, immutable');
      res.send(result.buf);
    } catch {
      res.status(502).end();
    }
  });

  // ---------- Static / Vite Dev Middleware ----------
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist'))) {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  } else {
    // Prevent Vite 8's /@vite/client from opening a failing ws://...:24678 connection when HMR is disabled
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`アトリエさんα server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
