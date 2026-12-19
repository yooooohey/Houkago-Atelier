import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Code2,
  MessageCircle,
  RefreshCw,
  Settings2,
  ShieldCheck,
  User as UserIcon,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {AuthGate} from './components/AuthGate';
import {ConfirmModal} from './components/ConfirmModal';
import {ContactsView} from './components/ContactsView';
import {LogsView} from './components/LogsView';
import {MembersView} from './components/MembersView';
import {OfflineIndicator} from './components/OfflineIndicator';
import {ScheduleView} from './components/ScheduleView';
import {SettingsDrawer} from './components/SettingsDrawer';
import {StaffView} from './components/StaffView';
import {TicketMasterPanel} from './components/TicketMasterPanel';
import {TicketsView} from './components/TicketsView';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {useSwipeNavigation} from './hooks/useSwipeNavigation';
import {
  ApiError,
  clearDriveMediaCache,
  fetchCalendarEvents,
  fetchWorkspaceSnapshot,
  getDeviceAuthStatus,
  listDriveMedia,
  logoutDeviceAuth,
} from './services/apiClient';
import {clearAccessToken, googleSignIn, initAuth, logoutGoogle} from './services/firebaseAuth';
import {
  APP_NAME,
  BASE_VERSION,
  VERSION_STEP,
  type ConfirmationRequest,
  type DeviceAuthStatus,
  type DriveMediaItem,
  type NavTab,
  type TextSize,
  type ThemeMode,
  type ViewRole,
  type WorkspaceSnapshot,
} from './types/atelier';

import {normalizeMemberIdMatch, resolveFamilyMembers} from './utils/memberUtils';

const STORAGE_THEME_KEY = 'atelier_theme_mode';
const STORAGE_TEXT_KEY = 'atelier_text_size';
const STORAGE_VERSION_KEY = 'atelier_app_version';
const STORAGE_MEMBER_KEY = 'atelier_selected_member';
const STORAGE_SNAPSHOT_CACHE_KEY = 'atelier_snapshot_cache_v2';
const STORAGE_DRIVE_CACHE_KEY = 'atelier_drive_cache_v2';
const APP_ICON_SRC = `${import.meta.env.BASE_URL}assets/aistudio/__________2026-09-07_18.12.26_1e5a53de.png`;

function normalizeStaffIdCompare(value?: string): string {
  const s = String(value || '').trim().toUpperCase();
  if (!s) return '';
  return /^0+\d+$/.test(s) ? s.replace(/^0+/, '') : s;
}

function normalizePersonName(value?: string): string {
  return String(value || '')
    .replace(/[\s\u3000]+/g, '')
    .trim();
}

const EMPTY_SNAPSHOT: WorkspaceSnapshot = {
  members: [],
  payments: [],
  tickets: [],
  attendances: [],
  contacts: [],
  staff: [],
  schools: [],
  ticketMasters: [],
  lineFriends: [],
  schedules: [],
  sessionRecords: [],
  logs: [],
  syncedAt: '',
};

export default function App() {
  // UI Preferences (Light mode default, medium text size default, 0.1 version step)
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [textSize, setTextSize] = useState<TextSize>(() => {
    const saved = localStorage.getItem(STORAGE_TEXT_KEY);
    return saved === 'small' || saved === 'large' ? saved : 'medium';
  });
  const [versionNum, setVersionNum] = useState<number>(() => {
    const saved = Number(localStorage.getItem(STORAGE_VERSION_KEY));
    if (Number.isFinite(saved) && saved >= BASE_VERSION) {
      return saved;
    }
    localStorage.setItem(STORAGE_VERSION_KEY, BASE_VERSION.toFixed(1));
    return BASE_VERSION;
  });

  // Device Auth + Google Workspace Auth State
  const [deviceLoading, setDeviceLoading] = useState(true);
  const [deviceStatus, setDeviceStatus] = useState<DeviceAuthStatus>({
    authenticated: false,
    needsSetup: false,
    serverSyncMode: 'none',
    configuredSecrets: {gasWebApp: false, serviceAccount: false, freee: false, line: false},
  });
  const [isCheckingGoogle, setIsCheckingGoogle] = useState(true);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);

  // Interface Role & Navigation History (for right-flick Back / left-flick Forward)
  const [role, setRole] = useState<ViewRole>('member');
  const [staffActorName, setStaffActorName] = useState('管理者');
  const [navHistory, setNavHistory] = useState<NavTab[]>(['schedule']);
  const [navIndex, setNavIndex] = useState(0);
  const currentTab = navHistory[navIndex] || 'schedule';
  const [adminModal, setAdminModal] = useState<'staff' | 'ticketMaster' | 'logs' | null>(null);
  const lastAuthIdentityRef = useRef<string>('');

  // Live Workspace Data (hydrated instantly from local cache for fast startup)
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SNAPSHOT_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as WorkspaceSnapshot;
        if (parsed && Array.isArray(parsed.members)) {
          return {
            ...EMPTY_SNAPSHOT,
            ...parsed,
            contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
            ticketMasters: Array.isArray(parsed.ticketMasters) ? parsed.ticketMasters : [],
            sessionRecords: Array.isArray(parsed.sessionRecords) ? parsed.sessionRecords : [],
          };
        }
      }
    } catch {
      // Ignore corrupt cache
    }
    return EMPTY_SNAPSHOT;
  });
  const [calendarEvents, setCalendarEvents] = useState<
    Array<{
      id: string;
      summary?: string;
      start?: {dateTime?: string; date?: string};
      end?: {dateTime?: string; date?: string};
    }>
  >([]);
  const [calendarWarning, setCalendarWarning] = useState<string | undefined>(undefined);
  const [sessionMedia, setSessionMedia] = useState<DriveMediaItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_DRIVE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<'profile' | 'session' | 'staff', DriveMediaItem[]>>;
        if (parsed?.session) return parsed.session;
      }
    } catch {
      // Ignore
    }
    return [];
  });
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [needsGasUpdate, setNeedsGasUpdate] = useState(false);

  // Member selection for 利用者向け画面
  const [selectedMemberNo, setSelectedMemberNo] = useState<string>(
    () => localStorage.getItem(STORAGE_MEMBER_KEY) || '',
  );
  const selectedMemberNoRef = useRef(selectedMemberNo);
  selectedMemberNoRef.current = selectedMemberNo;

  // Overlays & Toasts
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [autoOpenGasModal, setAutoOpenGasModal] = useState(false);
  const [confirmReq, setConfirmReq] = useState<ConfirmationRequest | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const hasServerSync =
    deviceStatus.serverSyncMode === 'service_account' ||
    deviceStatus.serverSyncMode === 'gas_webapp';
  const canSyncWorkspace = deviceStatus.authenticated && (hasServerSync || Boolean(googleToken));

  const isOnline = useOnlineStatus();
  const versionLabel = `v${versionNum.toFixed(1)}`;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  // Apply light/dark theme class & meta theme-color
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(STORAGE_THEME_KEY, theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#1C1518' : '#FFF7F9');
    }
  }, [theme]);

  // Apply text size class (小 / 中 / 大)
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('text-scale-small', 'text-scale-medium', 'text-scale-large');
    root.classList.add(`text-scale-${textSize}`);
    localStorage.setItem(STORAGE_TEXT_KEY, textSize);
  }, [textSize]);

  // Check initial device cookie auto-login
  const refreshDeviceStatus = useCallback(async () => {
    try {
      const status = await getDeviceAuthStatus();
      setDeviceStatus(status);
    } catch {
      setDeviceStatus((prev) => ({...prev, authenticated: false}));
    } finally {
      setDeviceLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshDeviceStatus();
  }, [refreshDeviceStatus]);

  // Apply role, member lock, and default landing tab when authenticated identity changes
  useEffect(() => {
    if (!deviceStatus.authenticated) {
      lastAuthIdentityRef.current = '';
      return;
    }
    const identityKey = `${deviceStatus.accountType || 'staff'}:${
      deviceStatus.isDeveloper ? 'dev' : 'std'
    }:${deviceStatus.memberNo || deviceStatus.staffId || deviceStatus.deviceIdLabel || ''}`;
    if (lastAuthIdentityRef.current === identityKey) return;
    lastAuthIdentityRef.current = identityKey;

    if (deviceStatus.accountType === 'member') {
      setRole('member');
      if (deviceStatus.memberNo) {
        setSelectedMemberNo(deviceStatus.memberNo);
        localStorage.setItem(STORAGE_MEMBER_KEY, deviceStatus.memberNo);
      }
      // Show the member's own/family info immediately on member login
      setNavHistory(['members']);
      setNavIndex(0);
    } else if (deviceStatus.isDeveloper) {
      setRole('developer');
      setStaffActorName(deviceStatus.displayName || deviceStatus.staffId || deviceStatus.deviceIdLabel || '開発者');
      setNavHistory(['schedule']);
      setNavIndex(0);
    } else {
      setRole('staff');
      setStaffActorName(deviceStatus.displayName || deviceStatus.staffId || deviceStatus.deviceIdLabel || '管理者');
      setNavHistory(['schedule']);
      setNavIndex(0);
    }
  }, [
    deviceStatus.authenticated,
    deviceStatus.accountType,
    deviceStatus.isDeveloper,
    deviceStatus.memberNo,
    deviceStatus.staffId,
    deviceStatus.displayName,
    deviceStatus.deviceIdLabel,
  ]);

  // Initialize Firebase Auth listener (in-memory OAuth token)
  useEffect(() => {
    const unsub = initAuth(
      (user, token) => {
        setGoogleUser(user);
        setGoogleToken(token);
        setIsCheckingGoogle(false);
      },
      () => {
        setGoogleUser(null);
        setGoogleToken(null);
        setIsCheckingGoogle(false);
      },
    );
    return unsub;
  }, []);

  const handleUnauthorized = useCallback(() => {
    clearAccessToken();
    clearDriveMediaCache();
    setGoogleToken(null);
    if (!hasServerSync) {
      setGoogleNotice('Google認証の有効期限が切れました。再度サインインしてください。');
    } else {
      refreshDeviceStatus();
    }
  }, [hasServerSync, refreshDeviceStatus]);

  // Load real Google Sheets + Calendar data (via GAS/ServiceAccount without Google Sign-In, or via Google OAuth)
  const loadWorkspaceData = useCallback(
    async (force = false) => {
      if (!canSyncWorkspace) return;
      setLoadingData(true);
      setDataError(null);
      setNeedsGasUpdate(false);
      try {
        const [snap, cal] = await Promise.all([
          fetchWorkspaceSnapshot(force),
          fetchCalendarEvents(force).catch(() => ({events: [], warning: undefined})),
        ]);
        const normalizedSnap: WorkspaceSnapshot = {
          ...EMPTY_SNAPSHOT,
          ...snap,
          contacts: Array.isArray(snap.contacts) ? snap.contacts : [],
          ticketMasters: Array.isArray(snap.ticketMasters) ? snap.ticketMasters : [],
          sessionRecords: Array.isArray(snap.sessionRecords) ? snap.sessionRecords : [],
        };
        setSnapshot(normalizedSnap);
        try {
          localStorage.setItem(STORAGE_SNAPSHOT_CACHE_KEY, JSON.stringify(normalizedSnap));
        } catch {
          // Ignore storage quota errors
        }
        setCalendarEvents(cal.events || []);
        setCalendarWarning(cal.warning);
        const currentSel = selectedMemberNoRef.current;
        if (deviceStatus.accountType === 'member' && deviceStatus.memberNo) {
          setSelectedMemberNo(deviceStatus.memberNo);
          localStorage.setItem(STORAGE_MEMBER_KEY, deviceStatus.memberNo);
        } else if (
          snap.members.length > 0 &&
          (!currentSel || !snap.members.some((m) => m.memberNo === currentSel))
        ) {
          const firstNo = snap.members[0].memberNo;
          setSelectedMemberNo(firstNo);
          localStorage.setItem(STORAGE_MEMBER_KEY, firstNo);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
        } else {
          setDataError(err instanceof Error ? err.message : 'データの読み込みに失敗しました');
          if (err instanceof ApiError && err.needsGasUpdate) {
            setNeedsGasUpdate(true);
          }
        }
      } finally {
        setLoadingData(false);
      }
    },
    [canSyncWorkspace, deviceStatus.accountType, deviceStatus.memberNo, handleUnauthorized],
  );

  const persistSessionMedia = useCallback((nextItems: DriveMediaItem[]) => {
    setSessionMedia(nextItems);
    try {
      localStorage.setItem(STORAGE_DRIVE_CACHE_KEY, JSON.stringify({session: nextItems}));
    } catch {
      // Ignore quota
    }
  }, []);

  // Load Google Drive session media (used in 開催記録 / 参加記録)
  const loadSessionMedia = useCallback(
    async (force = false) => {
      if (!canSyncWorkspace) return;
      try {
        const res = await listDriveMedia('session', force);
        persistSessionMedia(res.items);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          handleUnauthorized();
        }
      }
    },
    [canSyncWorkspace, handleUnauthorized, persistSessionMedia],
  );

  // Trigger initial workspace data load once when authenticated
  useEffect(() => {
    if (canSyncWorkspace) {
      loadWorkspaceData(false);
    }
  }, [canSyncWorkspace, loadWorkspaceData]);

  // Load Drive session media when authenticated
  useEffect(() => {
    if (canSyncWorkspace) {
      loadSessionMedia(false);
    }
  }, [canSyncWorkspace, loadSessionMedia]);

  // Automatic Google Drive sync every 90 seconds while online and viewing 開催記録
  useEffect(() => {
    if (!canSyncWorkspace || !isOnline || currentTab !== 'records') return;
    const id = window.setInterval(() => {
      loadSessionMedia(false);
    }, 90000);
    return () => window.clearInterval(id);
  }, [canSyncWorkspace, isOnline, currentTab, loadSessionMedia]);

  const isDeveloper = Boolean(deviceStatus.isDeveloper);
  const isMemberAccount = deviceStatus.accountType === 'member';
  const currentStaffId = deviceStatus.staffId || (deviceStatus.accountType === 'staff' ? deviceStatus.deviceIdLabel : '') || '';

  const currentStaffRecord = useMemo(() => {
    if (deviceStatus.accountType !== 'staff') return null;
    const targetId = normalizeStaffIdCompare(currentStaffId);
    if (!targetId) return null;
    return (
      snapshot.staff.find(
        (st) => !st.deleted && normalizeStaffIdCompare(st.staffId) === targetId,
      ) || null
    );
  }, [deviceStatus.accountType, currentStaffId, snapshot.staff]);

  const staffLinkedFamilyMembers = useMemo(() => {
    if (!currentStaffRecord || !currentStaffRecord.memberNos || currentStaffRecord.memberNos.length === 0) {
      return [];
    }
    return resolveFamilyMembers(currentStaffRecord.memberNos, snapshot.members);
  }, [currentStaffRecord, snapshot.members]);

  const canStaffSwitchToMember =
    !isDeveloper && deviceStatus.accountType === 'staff' && staffLinkedFamilyMembers.length > 0;

  // Guard: if a non-developer staff loses linked members while in member mode, revert to staff mode
  useEffect(() => {
    if (
      !isDeveloper &&
      deviceStatus.accountType === 'staff' &&
      role === 'member' &&
      snapshot.syncedAt !== '' &&
      staffLinkedFamilyMembers.length === 0
    ) {
      setRole('staff');
    }
  }, [isDeveloper, deviceStatus.accountType, role, snapshot.syncedAt, staffLinkedFamilyMembers.length]);

  const allActiveMembers = useMemo(
    () => snapshot.members.filter((m) => !m.deleted),
    [snapshot.members],
  );

  // Scoped datasets for Member Mode: STRICTLY limited to the active member's own family group
  const memberModeMembers = useMemo(() => {
    if (isMemberAccount) {
      const anchor = deviceStatus.memberNo || allActiveMembers[0]?.memberNo || '';
      if (!anchor) return [];
      const fam = resolveFamilyMembers([anchor], snapshot.members);
      return fam.length > 0 ? fam : allActiveMembers;
    }
    if (staffLinkedFamilyMembers.length > 0) {
      return staffLinkedFamilyMembers;
    }
    if (isDeveloper) {
      const anchor =
        (selectedMemberNo &&
          allActiveMembers.find((m) => normalizeMemberIdMatch(m.memberNo, selectedMemberNo))
            ?.memberNo) ||
        allActiveMembers[0]?.memberNo ||
        '';
      return anchor ? resolveFamilyMembers([anchor], snapshot.members) : [];
    }
    return [];
  }, [
    isMemberAccount,
    isDeveloper,
    deviceStatus.memberNo,
    selectedMemberNo,
    allActiveMembers,
    snapshot.members,
    staffLinkedFamilyMembers,
  ]);

  const matchesMemberModeMember = useCallback(
    (memberNo: string) =>
      memberModeMembers.some((m) => normalizeMemberIdMatch(m.memberNo, memberNo)),
    [memberModeMembers],
  );

  const memberModeFamilyNameSet = useMemo(
    () =>
      new Set(
        memberModeMembers
          .map((m) => normalizePersonName(m.childName))
          .filter(Boolean),
      ),
    [memberModeMembers],
  );

  const matchesMemberModeFamilyName = useCallback(
    (name: string) => {
      const norm = normalizePersonName(name);
      return Boolean(norm && memberModeFamilyNameSet.has(norm));
    },
    [memberModeFamilyNameSet],
  );

  const memberModeTickets = useMemo(() => {
    return snapshot.tickets.filter((t) => !t.deleted && matchesMemberModeMember(t.memberNo));
  }, [snapshot.tickets, matchesMemberModeMember]);

  const memberModePayments = useMemo(() => {
    return snapshot.payments.filter((p) => !p.deleted && matchesMemberModeMember(p.memberNo));
  }, [snapshot.payments, matchesMemberModeMember]);

  const memberModeAttendances = useMemo(() => {
    return snapshot.attendances.filter((a) => !a.deleted && matchesMemberModeMember(a.memberNo));
  }, [snapshot.attendances, matchesMemberModeMember]);

  const memberModeContacts = useMemo(() => {
    return (snapshot.contacts || [])
      .filter((c) => !c.deleted && matchesMemberModeMember(c.memberNo))
      .map((c) => ({...c, memo: ''}));
  }, [snapshot.contacts, matchesMemberModeMember]);

  const memberModeSchedules = useMemo(() => {
    return snapshot.schedules
      .filter((sc) => !sc.deleted)
      .map((sc) => ({
        ...sc,
        participants: sc.participants.map((p) =>
          matchesMemberModeFamilyName(p) ? p : '予約済',
        ),
        waitlist: sc.waitlist.map((w) =>
          matchesMemberModeFamilyName(w) ? w : '待機中',
        ),
      }));
  }, [snapshot.schedules, matchesMemberModeFamilyName]);

  const memberModeSessionRecords = useMemo(() => {
    const allRecords = snapshot.sessionRecords || [];
    if (memberModeFamilyNameSet.size === 0) return [];
    return allRecords
      .filter(
        (r) => !r.deleted && r.participants.some((p) => matchesMemberModeFamilyName(p)),
      )
      .map((r) => ({
        ...r,
        participants: r.participants.filter((p) => matchesMemberModeFamilyName(p)),
      }));
  }, [snapshot.sessionRecords, memberModeFamilyNameSet, matchesMemberModeFamilyName]);

  // Keep selectedMemberNo valid for the active member mode family list
  useEffect(() => {
    if (role !== 'member' || memberModeMembers.length === 0) return;
    if (!memberModeMembers.some((m) => normalizeMemberIdMatch(m.memberNo, selectedMemberNo))) {
      const preferred =
        (deviceStatus.memberNo &&
          memberModeMembers.find((m) =>
            normalizeMemberIdMatch(m.memberNo, deviceStatus.memberNo || ''),
          )?.memberNo) ||
        memberModeMembers[0].memberNo;
      setSelectedMemberNo(preferred);
      localStorage.setItem(STORAGE_MEMBER_KEY, preferred);
    }
  }, [role, memberModeMembers, selectedMemberNo, deviceStatus.memberNo]);

  // Allowed top-level tabs (スタッフ・チケットマスタ・ログは設定メニューからモーダル表示)
  const navItems = useMemo(() => {
    if (role === 'developer' || role === 'staff') {
      return [
        {id: 'members' as NavTab, label: '会員一覧', icon: Users},
        {id: 'contacts' as NavTab, label: '連絡一覧', icon: MessageCircle},
        {id: 'payments' as NavTab, label: '入金一覧', icon: Wallet},
        {id: 'schedule' as NavTab, label: '予約一覧', icon: CalendarDays},
        {id: 'records' as NavTab, label: '開室一覧', icon: ClipboardList},
      ];
    }
    return [
      {id: 'members' as NavTab, label: 'プロフィール', icon: Users},
      {id: 'contacts' as NavTab, label: '連絡帳', icon: MessageCircle},
      {id: 'payments' as NavTab, label: '入金履歴', icon: Wallet},
      {id: 'schedule' as NavTab, label: '予約', icon: CalendarDays},
      {id: 'records' as NavTab, label: '参加記録', icon: ClipboardList},
    ];
  }, [role]);

  const navigateTo = useCallback(
    (tab: NavTab) => {
      if (tab === currentTab) return;
      setNavHistory((prev) => [...prev.slice(0, navIndex + 1), tab]);
      setNavIndex((i) => i + 1);
    },
    [currentTab, navIndex],
  );

  // 右フリックで戻る / 左フリックで進む
  const handleBack = useCallback(() => {
    if (navIndex > 0) {
      setNavIndex((i) => i - 1);
      return;
    }
    const idx = navItems.findIndex((n) => n.id === currentTab);
    if (idx > 0) {
      navigateTo(navItems[idx - 1].id);
    }
  }, [navIndex, navItems, currentTab, navigateTo]);

  const handleForward = useCallback(() => {
    if (navIndex < navHistory.length - 1) {
      setNavIndex((i) => i + 1);
      return;
    }
    const idx = navItems.findIndex((n) => n.id === currentTab);
    if (idx >= 0 && idx < navItems.length - 1) {
      navigateTo(navItems[idx + 1].id);
    }
  }, [navIndex, navHistory.length, navItems, currentTab, navigateTo]);

  const {flickHint} = useSwipeNavigation({
    onSwipeRight: handleBack,
    onSwipeLeft: handleForward,
    disabled: settingsOpen || Boolean(adminModal) || Boolean(confirmReq) || !canSyncWorkspace,
  });

  const handleGoogleLogin = async () => {
    setGoogleSigningIn(true);
    setGoogleNotice(null);
    try {
      const res = await googleSignIn();
      setGoogleUser(res.user);
      setGoogleToken(res.accessToken);
    } catch (err) {
      setGoogleNotice(
        err instanceof Error
          ? err.message
          : 'Googleサインインがキャンセルされました。ポップアップを許可して再試行してください。',
      );
    } finally {
      setGoogleSigningIn(false);
    }
  };

  const handleSwitchRole = async (nextRole: ViewRole) => {
    if (isDeveloper) {
      if (nextRole !== 'developer' && nextRole !== 'staff' && nextRole !== 'member') return;
    } else if (canStaffSwitchToMember) {
      if (nextRole !== 'staff' && nextRole !== 'member') return;
    } else {
      return;
    }

    setRole(nextRole);
    if (nextRole === 'member') {
      setAdminModal(null);
      if (currentTab === 'staff' || currentTab === 'logs') {
        navigateTo('members');
      }
      if (
        memberModeMembers.length > 0 &&
        !memberModeMembers.some((m) => m.memberNo === selectedMemberNo)
      ) {
        const firstNo = memberModeMembers[0].memberNo;
        setSelectedMemberNo(firstNo);
        localStorage.setItem(STORAGE_MEMBER_KEY, firstNo);
      }
      notify('会員モードに切り替えました');
    } else if (nextRole === 'staff') {
      if (adminModal === 'logs') {
        setAdminModal(null);
      }
      notify('スタッフモードに切り替えました');
    } else {
      notify('開発者モードに切り替えました');
    }
  };

  const handleSelectMemberNo = (no: string) => {
    setSelectedMemberNo(no);
    localStorage.setItem(STORAGE_MEMBER_KEY, no);
  };

  const handleIncrementVersion = () => {
    const next = Math.round((versionNum + VERSION_STEP) * 10) / 10;
    setVersionNum(next);
    localStorage.setItem(STORAGE_VERSION_KEY, next.toFixed(1));
    notify(`バージョンを v${next.toFixed(1)} に更新しました`);
  };

  const activeMemberForHeader = useMemo(
    () =>
      memberModeMembers.find((m) => m.memberNo === selectedMemberNo) ||
      memberModeMembers[0] ||
      null,
    [memberModeMembers, selectedMemberNo],
  );
  const staffDisplayName =
    staffActorName || deviceStatus.displayName || deviceStatus.staffId || 'スタッフ';
  const loginDisplayName =
    role === 'developer'
      ? `開発者・${staffDisplayName}`
      : role === 'staff'
        ? `スタッフ・${staffDisplayName}`
        : `会員・${
            activeMemberForHeader?.childName ||
            deviceStatus.displayName ||
            deviceStatus.memberNo ||
            deviceStatus.deviceIdLabel ||
            'メンバー'
          }`;
  const actorName =
    role === 'developer' || role === 'staff'
      ? staffActorName
      : deviceStatus.displayName || googleUser?.displayName || googleUser?.email || deviceStatus.deviceIdLabel || '利用者';

  // Loading Splash
  if (deviceLoading || (!hasServerSync && isCheckingGoogle)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FFF7F9] dark:bg-[#1C1518]">
        <div className="text-center space-y-2">
          <div className="text-lg font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
            {APP_NAME}{' '}
            <span className="font-mono-num text-xs font-normal text-[#8C727D]">{versionLabel}</span>
          </div>
          <p className="text-xs text-[#8C727D] dark:text-[#B9A2AA]">読み込み中...</p>
        </div>
      </div>
    );
  }

  // Gate behind Device First-Launch Auth (Google Sign-In is skipped when server-side sync is active)
  if (!deviceStatus.authenticated || (!hasServerSync && (!googleUser || !googleToken))) {
    return (
      <>
        <AuthGate
          versionLabel={versionLabel}
          deviceStatus={deviceStatus}
          onDeviceAuthenticated={refreshDeviceStatus}
          onGoogleSignIn={handleGoogleLogin}
          googleSigningIn={googleSigningIn}
          googleNotice={googleNotice}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen w-full max-w-[100vw] overflow-x-clip bg-[#FFF7F9] dark:bg-[#1C1518] text-[#3A2930] dark:text-[#F7EDF0] flex flex-col">
      {/* Top Navigation Bar (Compact matte pastel bar) */}
      <header className="sticky top-0 z-30 h-12 md:h-14 border-b border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9]/95 dark:bg-[#1C1518]/95 backdrop-blur-sm">
        <div className="h-full max-w-7xl mx-auto px-2 sm:px-4 flex items-center justify-between gap-2 sm:gap-3 min-w-0">
          {/* Zone 1: Compact App Logo (opens Settings) + Mobile Page Title */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="設定画面を開く"
              title="設定"
              className="flex items-center shrink-0 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D45D79] hover:opacity-90 active:scale-95 transition"
            >
              <img
                src={APP_ICON_SRC}
                alt={APP_NAME}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-md object-cover bg-white border border-[#F1D6DF] dark:border-[#44343C] shrink-0"
              />
            </button>
            <h1 className="md:hidden text-base font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0] truncate">
              {navItems.find((item) => item.id === currentTab)?.label || ''}
            </h1>
          </div>

          {/* Zone 2: Clean Typography Desktop/Tablet Nav Links */}
          <nav
            className="hidden md:flex items-center gap-3 lg:gap-4 text-sm font-medium min-w-0"
            aria-label="メインナビゲーション"
          >
            {navItems.map((item) => {
              const active = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'border-[#D45D79] dark:border-[#F29EB2] text-[#B94462] dark:text-[#F7EDF0] font-semibold'
                      : 'border-transparent text-[#6E5660] dark:text-[#CBB6BE] hover:text-[#3A2930] dark:hover:text-[#F7EDF0]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Sync + Mode Icon & Login Name + Top-Right Settings Menu */}
          <div className="flex items-center gap-1.5 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => {
                loadWorkspaceData(true);
                loadSessionMedia(true);
              }}
              aria-label="最新データを同期"
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCE6ED] dark:hover:bg-[#32262C] transition-colors shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title={
                role === 'developer'
                  ? '開発者モード（全データの閲覧・編集・復元）'
                  : role === 'staff'
                    ? 'スタッフモード（全会員編集・自分のみスタッフ編集）'
                    : '会員モード（家族全員の閲覧・編集）'
              }
              aria-label={loginDisplayName}
              className={`min-h-[32px] max-w-[126px] sm:max-w-[235px] inline-flex items-center gap-1 sm:gap-1.5 rounded border px-1.5 sm:px-2 text-xs font-medium transition-colors ${
                role === 'developer'
                  ? 'border-[#C9B3E3] dark:border-[#7B5FA0] bg-[#F5EFFB] dark:bg-[#342742] text-[#4E356E] dark:text-[#E5D7F7]'
                  : role === 'staff'
                    ? 'border-[#E6C2CE] dark:border-[#6A4554] bg-[#FCEEF2] dark:bg-[#322229] text-[#9E3250] dark:text-[#F6B4C4]'
                    : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCE6ED] dark:hover:bg-[#32262C]'
              }`}
            >
              {role === 'developer' ? (
                <Code2
                  className="w-3.5 h-3.5 text-[#7C58A6] dark:text-[#CBB0EE] shrink-0"
                  aria-hidden="true"
                />
              ) : role === 'staff' ? (
                <ShieldCheck
                  className="w-3.5 h-3.5 text-[#D45D79] dark:text-[#F29EB2] shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <UserIcon
                  className="w-3.5 h-3.5 text-[#6E5660] dark:text-[#CBB6BE] shrink-0"
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{loginDisplayName}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="flex-1 max-w-7xl w-full min-w-0 overflow-x-clip mx-auto px-2.5 sm:px-4 pt-3 pb-16 md:pb-6">
        {/* Error / Permission Warning / Retry Banner */}
        {(dataError || (snapshot.warnings && snapshot.warnings.length > 0)) && (
          <div className="mb-3 flex flex-col gap-2 rounded-md border border-[#F0BFC5] dark:border-[#6B333C] bg-[#FDF0F1] dark:bg-[#2E1A1E] px-3 py-2.5 text-xs text-[#9C2F3E] dark:text-[#F5B0B9]">
            <div className="space-y-0.5">
              {dataError && <p>{dataError}</p>}
              {snapshot.warnings?.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => loadWorkspaceData(true)}
                className="min-h-[32px] rounded border border-current px-2.5 text-xs font-semibold whitespace-nowrap"
              >
                再試行
              </button>
              {needsGasUpdate && (
                <button
                  type="button"
                  onClick={() => {
                    setAutoOpenGasModal(true);
                    setSettingsOpen(true);
                  }}
                  className="min-h-[32px] rounded bg-[#D45D79] dark:bg-[#C85A75] px-2.5 text-xs font-semibold text-white whitespace-nowrap"
                >
                  最新GASコードをコピー
                </button>
              )}
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={googleSigningIn}
                className="min-h-[32px] rounded bg-[#B93A48] dark:bg-[#B84552] px-2.5 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50"
              >
                {googleSigningIn
                  ? '再接続中...'
                  : googleToken
                    ? '権限を再承認／アカウント切替'
                    : 'Googleでサインインして同期（任意）'}
              </button>
            </div>
          </div>
        )}

        {/* Developer-only Member Preview Family Switcher (when developer has no linked staff family) */}
        {isDeveloper &&
          role === 'member' &&
          staffLinkedFamilyMembers.length === 0 &&
          allActiveMembers.length > 1 && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#2A2036] px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 text-[#4E356E] dark:text-[#E5D7F7] font-medium">
                <Code2 className="w-3.5 h-3.5 shrink-0" />
                <span>会員ビュー確認対象（選択した会員とその家族の記録のみ表示）:</span>
              </div>
              <select
                value={selectedMemberNo || allActiveMembers[0]?.memberNo || ''}
                onChange={(e) => handleSelectMemberNo(e.target.value)}
                className="min-h-[30px] rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#FFFFFF] dark:bg-[#1C1524] px-2 text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0]"
              >
                {allActiveMembers.map((m) => (
                  <option key={m.memberNo} value={m.memberNo}>
                    {m.childName}（{m.memberNo}）
                  </option>
                ))}
              </select>
            </div>
          )}

        {/* Loading Skeleton */}
        {loadingData && snapshot.syncedAt === '' ? (
          <div className="space-y-2.5">
            <div className="h-7 w-48 rounded bg-[#FCE6ED] dark:bg-[#32262C] animate-pulse" />
            <div className="h-24 w-full rounded-md bg-[#FCE6ED] dark:bg-[#32262C] animate-pulse" />
            <div className="h-24 w-full rounded-md bg-[#FCE6ED] dark:bg-[#32262C] animate-pulse" />
          </div>
        ) : (
          <>
            {(currentTab === 'schedule' || currentTab === 'records') && (
              <ScheduleView
                viewMode={currentTab === 'records' ? 'records' : 'schedule'}
                role={role}
                isDeveloper={isDeveloper}
                isMemberAccount={isMemberAccount}
                actorName={actorName}
                schedules={role === 'member' ? memberModeSchedules : snapshot.schedules}
                sessionRecords={
                  role === 'member' ? memberModeSessionRecords : snapshot.sessionRecords || []
                }
                members={role === 'member' ? memberModeMembers : snapshot.members}
                tickets={role === 'member' ? memberModeTickets : snapshot.tickets}
                staff={snapshot.staff}
                sessionMedia={sessionMedia}
                onSessionMediaChange={persistSessionMedia}
                onRefreshMedia={() => loadSessionMedia(true)}
                calendarEvents={calendarEvents}
                calendarWarning={calendarWarning}
                selectedMemberNo={selectedMemberNo}
                onSelectMemberNo={handleSelectMemberNo}
                onRefresh={() => loadWorkspaceData(true)}
                requestConfirm={setConfirmReq}
                onNotify={notify}
              />
            )}

            {currentTab === 'members' && (
              <MembersView
                role={role}
                isDeveloper={isDeveloper}
                isMemberAccount={isMemberAccount}
                actorName={actorName}
                members={role === 'member' ? memberModeMembers : snapshot.members}
                payments={role === 'member' ? memberModePayments : snapshot.payments}
                tickets={role === 'member' ? memberModeTickets : snapshot.tickets}
                attendances={role === 'member' ? memberModeAttendances : snapshot.attendances}
                schools={snapshot.schools}
                ticketMasters={snapshot.ticketMasters || []}
                lineFriends={role === 'member' ? [] : snapshot.lineFriends || []}
                selectedMemberNo={selectedMemberNo}
                onSelectMemberNo={handleSelectMemberNo}
                onRefresh={() => loadWorkspaceData(true)}
                requestConfirm={setConfirmReq}
                onNotify={notify}
              />
            )}

            {currentTab === 'payments' && (
              <TicketsView
                viewMode="payments"
                role={role}
                isDeveloper={isDeveloper}
                actorName={actorName}
                members={role === 'member' ? memberModeMembers : snapshot.members}
                tickets={role === 'member' ? memberModeTickets : snapshot.tickets}
                payments={role === 'member' ? memberModePayments : snapshot.payments}
                ticketMasters={snapshot.ticketMasters || []}
                selectedMemberNo={selectedMemberNo}
                onSelectMemberNo={handleSelectMemberNo}
                gasConfigured={deviceStatus.configuredSecrets.gasWebApp}
                onRefresh={() => loadWorkspaceData(true)}
                requestConfirm={setConfirmReq}
                onNotify={notify}
              />
            )}

            {currentTab === 'contacts' && (
              <ContactsView
                role={role}
                isDeveloper={isDeveloper}
                actorName={actorName}
                members={role === 'member' ? memberModeMembers : snapshot.members}
                contacts={role === 'member' ? memberModeContacts : snapshot.contacts || []}
                staff={snapshot.staff}
                selectedMemberNo={selectedMemberNo}
                onSelectMemberNo={handleSelectMemberNo}
                onRefresh={() => loadWorkspaceData(true)}
                requestConfirm={setConfirmReq}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (Compact 48px) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9]/95 dark:bg-[#1C1518]/95 backdrop-blur-sm pb-safe"
        aria-label="モバイルナビゲーション"
      >
        <div
          className={`grid h-12 items-center ${
            navItems.length === 5
              ? 'grid-cols-5'
              : navItems.length <= 4
                ? 'grid-cols-4'
                : 'grid-cols-6'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = currentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex flex-col items-center justify-center min-h-[40px] min-w-0 px-0.5 transition-colors ${
                  active
                    ? 'text-[#B94462] dark:text-[#F29EB2] font-semibold'
                    : 'text-[#8C727D] dark:text-[#A48E96]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-[9px] sm:text-[10px] leading-tight mt-0.5 truncate max-w-full">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Subtle Flick Navigation Feedback */}
      {flickHint && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF]/95 dark:bg-[#261D21]/95 px-2.5 py-1 text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
          {flickHint === 'back' ? (
            <>
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>戻る</span>
            </>
          ) : (
            <>
              <span>進む</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </>
          )}
        </div>
      )}

      {/* Action Toast */}
      {toast && (
        <div className="fixed bottom-16 md:bottom-4 right-3 z-50 max-w-[calc(100vw-1.5rem)] break-words rounded border border-[#D45D79]/40 bg-[#3A2930] dark:bg-[#F7EDF0] px-3 py-2 text-xs font-medium text-[#FFF7F9] dark:text-[#1C1518]">
          {toast}
        </div>
      )}

      {/* Top-Right Hamburger Settings Drawer */}
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        versionLabel={versionLabel}
        onIncrementVersion={handleIncrementVersion}
        theme={theme}
        onChangeTheme={setTheme}
        textSize={textSize}
        onChangeTextSize={setTextSize}
        role={role}
        isDeveloper={isDeveloper}
        canSwitchToMember={canStaffSwitchToMember}
        linkedFamilyNames={staffLinkedFamilyMembers.map((m) => m.childName)}
        staffActorName={staffActorName}
        onSwitchRole={handleSwitchRole}
        googleEmail={googleUser?.email || ''}
        serverSyncMode={deviceStatus.serverSyncMode}
        deviceIdLabel={deviceStatus.deviceIdLabel}
        accountType={deviceStatus.accountType}
        displayName={deviceStatus.displayName}
        onGoogleSignIn={async () => {
          await handleGoogleLogin();
          setSettingsOpen(false);
        }}
        googleSigningIn={googleSigningIn}
        onGoogleLogout={async () => {
          await logoutGoogle();
          clearDriveMediaCache();
          setGoogleUser(null);
          setGoogleToken(null);
          setSettingsOpen(false);
        }}
        onDeviceLogout={async () => {
          await logoutDeviceAuth();
          lastAuthIdentityRef.current = '';
          localStorage.removeItem(STORAGE_SNAPSHOT_CACHE_KEY);
          localStorage.removeItem(STORAGE_DRIVE_CACHE_KEY);
          setSnapshot(EMPTY_SNAPSHOT);
          setSessionMedia([]);
          setDeviceStatus((prev) => ({
            ...prev,
            authenticated: false,
            accountType: undefined,
            memberNo: undefined,
            staffId: undefined,
            displayName: undefined,
            isDeveloper: false,
          }));
          setAdminModal(null);
          setSettingsOpen(false);
        }}
        onFullLogout={async () => {
          await Promise.allSettled([logoutGoogle(), logoutDeviceAuth()]);
          clearDriveMediaCache();
          lastAuthIdentityRef.current = '';
          localStorage.removeItem(STORAGE_SNAPSHOT_CACHE_KEY);
          localStorage.removeItem(STORAGE_DRIVE_CACHE_KEY);
          setSnapshot(EMPTY_SNAPSHOT);
          setSessionMedia([]);
          setGoogleUser(null);
          setGoogleToken(null);
          setRole('member');
          setDeviceStatus((prev) => ({
            ...prev,
            authenticated: false,
            accountType: undefined,
            memberNo: undefined,
            staffId: undefined,
            displayName: undefined,
            isDeveloper: false,
          }));
          setAdminModal(null);
          setSettingsOpen(false);
        }}
        configuredSecrets={deviceStatus.configuredSecrets}
        autoOpenGasModal={autoOpenGasModal}
        onGasModalOpened={() => setAutoOpenGasModal(false)}
        onOpenAdminModal={(target) => setAdminModal(target)}
        onRefreshWorkspace={() => loadWorkspaceData(true)}
        onNotify={notify}
      />

      {/* Settings-launched Admin Modals (スタッフ・チケットマスタ・ログ) */}
      {adminModal &&
        ((adminModal === 'logs' && role === 'developer') ||
          (adminModal !== 'logs' && (role === 'developer' || role === 'staff'))) && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
          data-no-swipe="true"
        >
          <div className="w-full max-w-5xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#1C1518] overflow-hidden">
            {/* Sticky Top Action Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#1C1518] px-3.5 py-2.5">
              <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] inline-flex items-center gap-1.5 truncate">
                {adminModal === 'staff' && (
                  <>
                    <UserCheck className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2] shrink-0" />
                    <span>スタッフ管理</span>
                  </>
                )}
                {adminModal === 'ticketMaster' && (
                  <>
                    <Settings2 className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2] shrink-0" />
                    <span>チケットマスタ</span>
                  </>
                )}
                {adminModal === 'logs' && (
                  <>
                    <ClipboardList className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2] shrink-0" />
                    <span>操作変更履歴ログ</span>
                  </>
                )}
              </h2>
              <button
                type="button"
                onClick={() => setAdminModal(null)}
                className="min-h-[32px] inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2.5 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>閉じる</span>
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
              {adminModal === 'staff' && (
                <StaffView
                  role={role}
                  currentStaffId={currentStaffId}
                  actorName={actorName}
                  staff={snapshot.staff}
                  members={snapshot.members}
                  onRefresh={() => loadWorkspaceData(true)}
                  requestConfirm={setConfirmReq}
                  onNotify={notify}
                />
              )}
              {adminModal === 'ticketMaster' && (
                <TicketMasterPanel
                  role={role}
                  actorName={actorName}
                  ticketMasters={snapshot.ticketMasters || []}
                  onRefresh={() => loadWorkspaceData(true)}
                  requestConfirm={setConfirmReq}
                  onNotify={notify}
                />
              )}
              {adminModal === 'logs' && <LogsView logs={snapshot.logs} />}
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Confirmation Dialog for Workspace Mutations */}
      <ConfirmModal request={confirmReq} onClose={() => setConfirmReq(null)} />

      {/* Offline PWA Banner */}
      <OfflineIndicator />
    </div>
  );
}
