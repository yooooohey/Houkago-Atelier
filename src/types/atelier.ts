export const APP_NAME = 'アトリエさんα';
// アプリ変更ごとに 0.1 刻みで更新
export const BASE_VERSION = 3.9;
export const VERSION_STEP = 0.1;

export type ThemeMode = 'light' | 'dark';
export type TextSize = 'small' | 'medium' | 'large';
export type ViewRole = 'developer' | 'staff' | 'member';

export type NavTab =
  | 'members'
  | 'schedule'
  | 'records'
  | 'payments'
  | 'contacts'
  | 'staff'
  | 'logs';

export type TicketType =
  | 'クラス１ 初回チケット'
  | 'クラス１ 短日チケット'
  | 'クラス１ 5回チケット'
  | 'クラス１ スタッフ専用チケット'
  | 'クラス２ 初回チケット'
  | 'クラス２ 短日チケット'
  | 'クラス２ 5回チケット'
  | 'クラス２ 10回チケット'
  | 'クラス２ スタッフ専用チケット'
  | '保険料'
  | (string & {});

export const TICKET_TYPES: TicketType[] = [
  'クラス１ 初回チケット',
  'クラス１ 短日チケット',
  'クラス１ 5回チケット',
  'クラス１ スタッフ専用チケット',
  'クラス２ 初回チケット',
  'クラス２ 短日チケット',
  'クラス２ 5回チケット',
  'クラス２ 10回チケット',
  'クラス２ スタッフ専用チケット',
  '保険料',
];

export type StaffRole = '先生' | 'アシスタント';

export type MemberGender = '男の子' | '女の子' | '無回答' | '';

export type SoftDeleteEntity =
  | 'member'
  | 'payment'
  | 'ticket'
  | 'attendance'
  | 'contact'
  | 'staff'
  | 'school'
  | 'ticketMaster'
  | 'schedule'
  | 'sessionRecord';

export interface TicketMasterRecord {
  name: string;
  availableSlots: string;
  usableCount: number;
  validityRule: string;
  price: number;
  deleted?: boolean;
}

export interface FormDuplicateAlert {
  responseKey: string;
  childName: string;
  furigana: string;
  birthDate: string;
  guardianName: string;
  schoolName: string;
  submittedAt: string;
  existingMembers: Array<{
    memberNo: string;
    childName: string;
    birthDate?: string;
    guardianName?: string;
    initialFormSubmittedDate?: string;
  }>;
}

export interface FormFieldDiff {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface FormSyncNewCandidate {
  responseKey: string;
  submittedAt: string;
  childName: string;
  furigana: string;
  birthDate: string;
  guardianName: string;
  schoolName: string;
  email: string;
  sameNameHint?: string;
  memberData: Partial<MemberProfile>;
}

export interface FormSyncUpdateCandidate {
  responseKey: string;
  submittedAt: string;
  memberNo: string;
  childName: string;
  guardianName: string;
  existingMember: MemberProfile;
  mergedMember: MemberProfile;
  diffs: FormFieldDiff[];
}

export interface FormPreviewResult {
  ok: boolean;
  newCandidates: FormSyncNewCandidate[];
  updateCandidates: FormSyncUpdateCandidate[];
  upToDateCount: number;
  totalResponses: number;
  needsGasUpdate?: boolean;
}

export interface SchoolRecord {
  name: string;
  shortName?: string;
  address: string;
  phone: string;
  category?: string;
  municipality?: string;
  deleted?: boolean;
}

export interface MemberProfile {
  memberNo: string;
  childLastName: string;
  childFirstName: string;
  childName: string;
  furiganaLast: string;
  furiganaFirst: string;
  furigana: string;
  birthDate: string; // YYYY-MM-DD
  gender: MemberGender;
  photoFileId: string;
  schoolName: string;
  grade: string;
  address: string;
  childPhone: string;
  likesStrengths: string;
  dislikesCaution: string;
  healthAllergy: string;
  otherNotes: string;
  guardianLastName: string;
  guardianFirstName: string;
  guardianName: string;
  guardianPhone: string;
  email: string;
  returnMethod: string;
  pickup1Name: string;
  pickup1Relation: string;
  pickup1Phone: string;
  pickup2Name: string;
  pickup2Relation: string;
  pickup2Phone: string;
  // 管理スタッフ用
  snsConsent: string;
  guideCheckedDate: string;
  guideApprovedDate: string;
  firstAttendanceDate: string;
  initialFormSubmittedDate: string;
  firstBookingDate: string;
  initialFeePaidDate: string;
  insuranceRegisteredDate: string;
  lineId: string;
  lineDisplayName: string;
  lineUserId: string;
  soloAttendance: boolean;
  insuranceNotes: string;
  staffMemo: string;
  familyMemberNos: string[];
  hasPassword?: boolean;
  sortOrder: number;
  deleted?: boolean;
}

export interface MemberNoCascadeSummary {
  familyMembers: number;
  payments: number;
  tickets: number;
  attendances: number;
  contacts?: number;
  staff: number;
  otherSheets: number;
}

export type PaymentMethod = '銀行振込' | '現金' | '';

export interface PaymentRecord {
  recordId: string;
  memberNo: string;
  date: string;
  type: '入金' | '返金';
  paymentMethod?: PaymentMethod;
  payerName?: string;
  amount: number;
  memo: string;
  deleted?: boolean;
}

export interface TicketRecord {
  ticketId: string;
  memberNo: string;
  ticketType: TicketType;
  expiresAt: string;
  remainingCount: number;
  usedDates: string[];
  price?: number;
  memo: string;
  deleted?: boolean;
}

export interface AttendanceRecord {
  attendanceId: string;
  memberNo: string;
  date: string;
  participantName: string;
  memo: string;
  deleted?: boolean;
}

export type ContactMethod = 'LINE' | '電話' | '対面' | 'Instagram' | 'メール' | 'アプリ';

export const CONTACT_METHODS: ContactMethod[] = ['LINE', '電話', '対面', 'Instagram', 'メール', 'アプリ'];

export type ContactDirection = '受信' | '発信';

export const CONTACT_DIRECTIONS: ContactDirection[] = ['受信', '発信'];

export interface ContactRecord {
  contactId: string;
  memberNo: string;
  contactDateTime: string; // YYYY-MM-DD HH:mm
  method: ContactMethod | (string & {});
  direction: ContactDirection; // 受発信
  senderName: string; // 会話の相手
  staffName: string; // 対応スタッフ
  content: string; // 内容
  memo: string; // メモ
  deleted?: boolean;
}

export interface StaffMember {
  staffId: string;
  role: StaffRole;
  name: string;
  thumbnailFileId: string;
  memberNos: string[];
  sortOrder: number;
  hasPassword?: boolean;
  deleted?: boolean;
}

export interface ScheduleSession {
  scheduleId: string;
  date: string; // YYYY-MM-DD
  time: string;
  capacity: number;
  waitlistCapacity: number;
  participants: string[];
  waitlist: string[];
  staffNames: string[];
  announcementText?: string;
  announcementUrl?: string;
  memo: string;
  calendarEventId: string;
  sortOrder: number;
  deleted?: boolean;
}

export interface SessionRecord {
  recordId: string;
  scheduleId?: string;
  date: string; // YYYY-MM-DD
  time: string;
  participants: string[];
  staffNames: string[];
  mediaFileIds: string[];
  memo: string;
  deleted?: boolean;
}

export interface ActivityLog {
  timestamp: string;
  actor: string;
  category: string;
  action: string;
  detail: string;
}

export interface DriveMediaItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
  folder: 'profile' | 'session' | 'staff';
  folderPath?: string;
  isVideo: boolean;
  tags?: string[];
}

export interface LineFriendRecord {
  displayName: string;
  lineId: string;
  lineUserId: string;
}

export interface WorkspaceSnapshot {
  members: MemberProfile[];
  payments: PaymentRecord[];
  tickets: TicketRecord[];
  attendances: AttendanceRecord[];
  contacts: ContactRecord[];
  staff: StaffMember[];
  schools: SchoolRecord[];
  ticketMasters: TicketMasterRecord[];
  lineFriends?: LineFriendRecord[];
  schedules: ScheduleSession[];
  sessionRecords: SessionRecord[];
  logs: ActivityLog[];
  syncedAt: string;
  warnings?: string[];
  needsReauth?: boolean;
}

export interface DeviceAuthStatus {
  authenticated: boolean;
  needsSetup: boolean;
  deviceIdLabel?: string;
  accountType?: 'staff' | 'member';
  memberNo?: string;
  staffId?: string;
  displayName?: string;
  isDeveloper?: boolean;
  serverSyncMode?: 'service_account' | 'gas_webapp' | 'none';
  configuredSecrets: {
    gasWebApp: boolean;
    serviceAccount?: boolean;
    freee: boolean;
    line: boolean;
  };
}

export interface ConfirmationRequest {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void> | void;
}

export interface FreeeDepositCandidate {
  txId: string;
  recordId: string;
  date: string;
  amount: number;
  description: string;
  payerName: string;
  matchedMemberNo: string;
  matchedMemberName: string;
  alreadyImported: boolean;
}

export interface FreeePreviewResult {
  ok: boolean;
  items: FreeeDepositCandidate[];
  totalFetched: number;
  newCount: number;
  alreadyImportedCount: number;
  lookbackDays?: number;
  tokenRefreshed?: boolean;
  status?: number;
  message?: string;
  needsGasUpdate?: boolean;
}

export interface FreeeImportSelectionItem {
  txId: string;
  date: string;
  amount: number;
  payerName: string;
  memberNo: string;
}

export interface FreeeImportResult {
  ok: boolean;
  imported?: number;
  matchedCount?: number;
  unmatchedCount?: number;
  skippedCount?: number;
  status?: number;
  message?: string;
  needsGasUpdate?: boolean;
}
