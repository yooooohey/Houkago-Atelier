import React, {useState} from 'react';
import {
  ChevronRight,
  ClipboardList,
  Code2,
  Copy,
  Loader2,
  LogOut,
  MessageCircle,
  Moon,
  Settings2,
  Shield,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import {PWAInstallButton} from './PWAInstallButton';
import {ApiError, revealGasCode, syncLineFriends} from '../services/apiClient';
import {APP_NAME, type TextSize, type ThemeMode, type ViewRole} from '../types/atelier';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  versionLabel: string;
  onIncrementVersion: () => void;
  theme: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
  textSize: TextSize;
  onChangeTextSize: (size: TextSize) => void;
  role: ViewRole;
  isDeveloper?: boolean;
  canSwitchToMember?: boolean;
  linkedFamilyNames?: string[];
  staffActorName: string;
  onSwitchRole: (nextRole: ViewRole) => void | Promise<void>;
  googleEmail: string;
  serverSyncMode?: 'service_account' | 'gas_webapp' | 'none';
  deviceIdLabel?: string;
  accountType?: 'staff' | 'member';
  displayName?: string;
  onGoogleSignIn: () => Promise<void>;
  googleSigningIn?: boolean;
  onGoogleLogout: () => void;
  onDeviceLogout: () => void;
  onFullLogout: () => void;
  configuredSecrets: {gasWebApp: boolean; serviceAccount?: boolean; freee: boolean; line: boolean};
  autoOpenGasModal?: boolean;
  onGasModalOpened?: () => void;
  onOpenAdminModal?: (target: 'staff' | 'ticketMaster' | 'logs') => void;
  onRefreshWorkspace?: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  onClose,
  versionLabel,
  onIncrementVersion,
  theme,
  onChangeTheme,
  textSize,
  onChangeTextSize,
  role,
  isDeveloper = false,
  canSwitchToMember = false,
  linkedFamilyNames = [],
  staffActorName,
  onSwitchRole,
  googleEmail,
  serverSyncMode = 'none',
  deviceIdLabel,
  accountType,
  displayName,
  onGoogleSignIn,
  googleSigningIn = false,
  onGoogleLogout,
  onDeviceLogout,
  onFullLogout,
  configuredSecrets,
  autoOpenGasModal = false,
  onGasModalOpened,
  onOpenAdminModal,
  onRefreshWorkspace,
  onNotify,
}) => {
  // GAS Code modal (passwordless direct copy for Developer ID 99; passcode 8800 for others)
  const [showGasModal, setShowGasModal] = useState(false);
  const [gasPasscode, setGasPasscode] = useState('');
  const [pendingCopyCode, setPendingCopyCode] = useState<string | null>(null);
  const [gasError, setGasError] = useState('');
  const [gasLoading, setGasLoading] = useState(false);
  const [syncingLineFriends, setSyncingLineFriends] = useState(false);

  const handleSyncLineFriends = async () => {
    if (syncingLineFriends) return;
    setSyncingLineFriends(true);
    try {
      const res = await syncLineFriends(staffActorName || 'スタッフ');
      if (res.ok) {
        onNotify(
          `LINE友だち一覧をマスタ「LINE」シートへ書き出しました（新規 ${res.addedCount ?? 0}件 / 合計 ${res.totalCount ?? 0}件）`,
        );
        if (onRefreshWorkspace) {
          await onRefreshWorkspace();
        }
      } else {
        onNotify(res.error || 'LINE友だち一覧の書き出しに失敗しました');
      }
    } catch (err) {
      if (err instanceof ApiError && err.needsGasUpdate) {
        onNotify('GASコードの更新が必要です（設定→GASコードをコピー→再デプロイしてください）');
      } else {
        onNotify(err instanceof Error ? err.message : 'LINE友だち一覧の書き出しに失敗しました');
      }
    } finally {
      setSyncingLineFriends(false);
    }
  };

  const copyTextSilently = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.className = 'fixed -top-[9999px] -left-[9999px] opacity-0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleDeveloperDirectGasCopy = async () => {
    setGasLoading(true);
    setGasError('');
    try {
      const res = await revealGasCode('');
      const copiedOk = await copyTextSilently(res.code);
      if (copiedOk) {
        setShowGasModal(false);
        setPendingCopyCode(null);
        onNotify('GASコードをクリップボードにコピーしました（開発者モード）');
      } else {
        setPendingCopyCode(res.code);
        setShowGasModal(true);
      }
    } catch (err) {
      setGasError(err instanceof Error ? err.message : 'GASコードの取得に失敗しました');
      setShowGasModal(true);
    } finally {
      setGasLoading(false);
    }
  };

  React.useEffect(() => {
    if (open && autoOpenGasModal) {
      onGasModalOpened?.();
      if (isDeveloper) {
        void handleDeveloperDirectGasCopy();
      } else {
        setGasPasscode('');
        setPendingCopyCode(null);
        setGasError('');
        setShowGasModal(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoOpenGasModal, isDeveloper]);

  if (!open) return null;

  const showDeveloperOnly = role === 'developer';

  const handleSelectMode = (nextRole: ViewRole) => {
    void onSwitchRole(nextRole);
    onClose();
  };

  const handleVerifyGasPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setGasLoading(true);
    setGasError('');
    try {
      const res = await revealGasCode(gasPasscode);
      const copiedOk = await copyTextSilently(res.code);
      if (copiedOk) {
        setShowGasModal(false);
        setGasPasscode('');
        setPendingCopyCode(null);
        onNotify('GASコードをクリップボードにコピーしました');
      } else {
        setPendingCopyCode(res.code);
      }
    } catch (err) {
      setGasError(err instanceof Error ? err.message : 'パスワードが一致しません');
    } finally {
      setGasLoading(false);
    }
  };

  const handleManualFallbackCopy = async () => {
    if (!pendingCopyCode) return;
    const copiedOk = await copyTextSilently(pendingCopyCode);
    if (copiedOk) {
      setShowGasModal(false);
      setGasPasscode('');
      setPendingCopyCode(null);
      onNotify('GASコードをクリップボードにコピーしました');
    } else {
      setGasError('クリップボードへのコピーがブラウザにより制限されました。再度お試しください。');
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className="fixed top-0 left-0 bottom-0 z-50 w-full max-w-sm border-r border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#1C1518] flex flex-col shadow-lg"
        role="dialog"
        aria-modal="true"
        aria-label="設定メニュー"
        data-no-swipe="true"
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5">
          <h2 className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">設定</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded text-[#6E5660] hover:bg-[#FCEEF2] dark:text-[#CBB6BE] dark:hover:bg-[#32262C]"
            aria-label="設定を閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
          {/* 1. Interface Mode Switcher (3 modes for Developer; Staff/Member for Staff with linked members) */}
          {isDeveloper ? (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
                  表示モード切替（開発者専用）
                </h3>
                <span className="font-mono-num text-[11px] font-semibold text-[#7C58A6] dark:text-[#D1B7F0]">
                  ID: 99
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectMode('developer')}
                  className={`min-h-[36px] rounded border text-xs font-semibold transition-colors ${
                    role === 'developer'
                      ? 'border-[#7C58A6] bg-[#7C58A6] text-white dark:bg-[#7B5FA0] dark:border-[#7B5FA0]'
                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21]'
                  }`}
                >
                  開発者
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMode('staff')}
                  className={`min-h-[36px] rounded border text-xs font-semibold transition-colors ${
                    role === 'staff'
                      ? 'border-[#D45D79] bg-[#D45D79] text-white dark:bg-[#C85A75] dark:border-[#C85A75]'
                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21]'
                  }`}
                >
                  スタッフ
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMode('member')}
                  className={`min-h-[36px] rounded border text-xs font-semibold transition-colors ${
                    role === 'member'
                      ? 'border-[#D45D79] bg-[#D45D79] text-white dark:bg-[#C85A75] dark:border-[#C85A75]'
                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21]'
                  }`}
                >
                  会員
                </button>
              </div>
              <p className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                {role === 'developer'
                  ? `開発者モード：全データの閲覧・編集・復元が可能（操作者: ${staffActorName}）`
                  : role === 'staff'
                    ? 'スタッフモード：全会員の編集と自分のスタッフ情報のみ編集可能'
                    : linkedFamilyNames.length > 0
                      ? `会員モード：対象家族全員の閲覧・編集が可能（${linkedFamilyNames.join('、')}）`
                      : '会員モード：会員視点で閲覧・編集が可能'}
              </p>
            </section>
          ) : canSwitchToMember ? (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
                  表示モード切替
                </h3>
                <span className="text-[11px] font-medium text-[#B94462] dark:text-[#F29EB2]">
                  スタッフ会員連携あり
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectMode('staff')}
                  className={`min-h-[36px] rounded border text-xs font-semibold transition-colors ${
                    role === 'staff'
                      ? 'border-[#D45D79] bg-[#D45D79] text-white dark:bg-[#C85A75] dark:border-[#C85A75]'
                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21]'
                  }`}
                >
                  スタッフモード
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMode('member')}
                  className={`min-h-[36px] rounded border text-xs font-semibold transition-colors ${
                    role === 'member'
                      ? 'border-[#D45D79] bg-[#D45D79] text-white dark:bg-[#C85A75] dark:border-[#C85A75]'
                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21]'
                  }`}
                >
                  会員モード
                </button>
              </div>
              {linkedFamilyNames.length > 0 && (
                <p className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                  会員モードの対象家族：{linkedFamilyNames.join('、')}
                </p>
              )}
            </section>
          ) : null}

          {/* 1b. Admin Management Modals (スタッフ・チケットマスタ・ログ) */}
          {(role === 'developer' || role === 'staff') && onOpenAdminModal && (
            <section className="space-y-1.5">
              <h3 className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
                管理メニュー
              </h3>
              <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAdminModal('staff');
                  }}
                  className="w-full min-h-[40px] flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2]" />
                    <span>スタッフ</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#8C727D] dark:text-[#A48E96]" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAdminModal('ticketMaster');
                  }}
                  className="w-full min-h-[40px] flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <Settings2 className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2]" />
                    <span>チケットマスタ</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#8C727D] dark:text-[#A48E96]" />
                </button>
                <button
                  type="button"
                  disabled={syncingLineFriends}
                  onClick={handleSyncLineFriends}
                  className="w-full min-h-[40px] flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] disabled:opacity-60 transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    {syncingLineFriends ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#06C755]" />
                    ) : (
                      <MessageCircle className="w-4 h-4 text-[#06C755]" />
                    )}
                    <span>
                      {syncingLineFriends
                        ? 'LINE友だち一覧を書き出し中…'
                        : 'LINE友だち一覧をマスタへ書き出す'}
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#8C727D] dark:text-[#A48E96]" />
                </button>
                {showDeveloperOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAdminModal('logs');
                    }}
                    className="w-full min-h-[40px] flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2]" />
                      <span>ログ</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#8C727D] dark:text-[#A48E96]" />
                  </button>
                )}
              </div>
            </section>
          )}

          {/* 2. Theme Mode (ライト / ダーク) */}
          <section className="space-y-1.5">
            <h3 className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
              外観モード
            </h3>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onChangeTheme('light')}
                className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded border text-xs font-medium ${
                  theme === 'light'
                    ? 'border-[#D45D79] bg-[#FFFFFF] text-[#B94462] font-semibold'
                    : 'border-[#E6C2CE] dark:border-[#54404A] bg-transparent text-[#6E5660] dark:text-[#CBB6BE]'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>ライト</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme('dark')}
                className={`min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded border text-xs font-medium ${
                  theme === 'dark'
                    ? 'border-[#F29EB2] bg-[#32262C] text-[#F7EDF0] font-semibold'
                    : 'border-[#E6C2CE] dark:border-[#54404A] bg-transparent text-[#6E5660] dark:text-[#CBB6BE]'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>ダーク</span>
              </button>
            </div>
          </section>

          {/* 3. Text Size (小 / 中 / 大) */}
          <section className="space-y-1.5">
            <h3 className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
              テキストサイズ
            </h3>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['small', '小'],
                  ['medium', '中'],
                  ['large', '大'],
                ] as const
              ).map(([sz, label]) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => onChangeTextSize(sz)}
                  className={`min-h-[36px] rounded border text-xs font-medium ${
                    textSize === sz
                      ? 'border-[#D45D79] bg-[#D45D79] text-white dark:bg-[#C85A75] dark:border-[#C85A75]'
                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {/* 4. Version Counter (0.1刻み — 開発者のみ) */}
          {showDeveloperOnly && (
            <section className="space-y-1.5">
              <h3 className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
                アプリバージョン管理
              </h3>
              <div className="flex items-center justify-between rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] px-3 py-2">
                <span className="font-mono-num text-xs font-semibold">{versionLabel}</span>
                <button
                  type="button"
                  onClick={onIncrementVersion}
                  className="min-h-[30px] rounded border border-[#E6C2CE] dark:border-[#54404A] px-2.5 text-xs font-medium hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                >
                  +0.1 更新
                </button>
              </div>
            </section>
          )}

          {/* 5. PWA Install */}
          <section>
            <PWAInstallButton />
          </section>

          {/* 6. Server-side Secret Connection State (URLs hidden from app UI — 開発者のみ) */}
          {showDeveloperOnly && (
            <section className="space-y-1.5">
              <h3 className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
                シークレット連携（URL非表示）
              </h3>
              <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] divide-y divide-[#F7E5EC] dark:divide-[#382B31] text-xs">
                <div className="flex items-center justify-between px-3 py-2">
                  <span>スプレッドシート・ドライブ接続</span>
                  <span className="font-semibold text-[#3F7D5E] dark:text-[#7DC7A3]">保護管理中</span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span>GAS Webアプリ連携</span>
                  <span className="text-[#6E5660] dark:text-[#CBB6BE]">
                    {configuredSecrets.gasWebApp ? '設定済み' : 'シークレット未登録'}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span>freee / 公式LINE連携</span>
                  <span className="text-[#6E5660] dark:text-[#CBB6BE]">
                    {configuredSecrets.freee || configuredSecrets.line ? '設定済み' : 'GAS側で管理'}
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* 7. Accounts & Device Auto-Login (開発者のみ) */}
          {showDeveloperOnly && (
            <section className="space-y-1.5">
              <h3 className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
                同期方式・端末ログイン
              </h3>
              <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8C727D] dark:text-[#A48E96]">同期方式</span>
                  <span className="font-medium text-right truncate text-[#B94462] dark:text-[#F29EB2]">
                    {googleEmail
                      ? `Google (${googleEmail})`
                      : serverSyncMode === 'service_account'
                        ? '自動同期（サインイン不要）'
                        : serverSyncMode === 'gas_webapp'
                          ? 'GAS自動同期（サインイン不要）'
                          : '未接続'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8C727D] dark:text-[#A48E96]">ログイン中</span>
                  <span className="font-mono-num font-medium text-right truncate">
                    {accountType === 'member'
                      ? `会員: ${displayName || deviceIdLabel || ''}`
                      : isDeveloper
                        ? `開発者: ${displayName || deviceIdLabel || ''}`
                        : accountType === 'staff'
                          ? `スタッフ: ${displayName || deviceIdLabel || ''}`
                          : deviceIdLabel || '有効'}
                  </span>
                </div>
                <div className="pt-1.5 flex flex-col gap-1.5">
                  {googleEmail ? (
                    <button
                      type="button"
                      onClick={onGoogleLogout}
                      className="min-h-[34px] w-full inline-flex items-center justify-center gap-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] text-xs font-medium hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Google連携を解除</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onGoogleSignIn}
                      disabled={googleSigningIn}
                      className="min-h-[34px] w-full inline-flex items-center justify-center gap-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] text-xs font-medium hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] disabled:opacity-50"
                    >
                      <span>{googleSigningIn ? '接続中...' : 'Googleアカウントで接続（任意）'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onDeviceLogout}
                    className="min-h-[34px] w-full inline-flex items-center justify-center gap-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                  >
                    <Shield className="w-3.5 h-3.5" />
                    <span>自動ログインのみ解除</span>
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* 8. Dedicated Logout Button */}
          <section className="pt-0.5">
            <button
              type="button"
              onClick={onFullLogout}
              className="min-h-[38px] w-full inline-flex items-center justify-center gap-1.5 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] text-xs font-semibold text-[#B93A48] dark:text-[#F2909A] hover:bg-[#FCE3E6] dark:hover:bg-[#49272C] transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>ログアウト</span>
            </button>
          </section>
        </div>

        {/* Drawer Footer: App Name & Version at the very bottom + Code Icon */}
        <div className="border-t border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="text-xs font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
              {APP_NAME}
            </span>
            <span className="font-mono-num text-xs font-medium text-[#8C727D] dark:text-[#A48E96] shrink-0">
              {versionLabel}
            </span>
          </div>
          {showDeveloperOnly && (
            <button
              type="button"
              disabled={gasLoading}
              onClick={() => {
                if (isDeveloper) {
                  void handleDeveloperDirectGasCopy();
                } else {
                  setGasPasscode('');
                  setPendingCopyCode(null);
                  setGasError('');
                  setShowGasModal(true);
                }
              }}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded text-[#8C727D] hover:text-[#B94462] dark:hover:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] transition-colors disabled:opacity-50 shrink-0"
              aria-label="GASコードをコピー"
              title="GASコードを直接コピー（パスワード不要）"
            >
              <Code2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* GAS Code Direct Copy Modal (Sticky Top Action Header, never renders code) */}
      {showDeveloperOnly && showGasModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3"
          data-no-swipe="true"
        >
          <div className="w-full max-w-sm rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
            {!pendingCopyCode ? (
              <form onSubmit={handleVerifyGasPasscode}>
                <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5">
                  <h3 className="text-sm font-bold flex items-center gap-1.5 truncate">
                    <Code2 className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2] shrink-0" />
                    <span className="truncate">GASコードコピー</span>
                  </h3>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowGasModal(false)}
                      className="min-h-[32px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-2.5 text-xs font-medium"
                    >
                      キャンセル
                    </button>
                    <button
                      type="submit"
                      disabled={gasLoading}
                      className="min-h-[32px] inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3 text-xs font-semibold text-white"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{gasLoading ? '確認中...' : 'コピー'}</span>
                    </button>
                  </div>
                </div>
                <div className="p-4 space-y-3">
                  <p className="text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                    パスワードを入力すると、最新のGASコードを直接クリップボードにコピーします。
                  </p>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoFocus
                    value={gasPasscode}
                    onChange={(e) => setGasPasscode(e.target.value)}
                    placeholder="パスワードを入力"
                    className="w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-3 text-sm font-mono-num tracking-widest"
                  />
                  {gasError && <p className="text-xs text-[#B93A48]">{gasError}</p>}
                </div>
              </form>
            ) : (
              <div>
                <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5">
                  <h3 className="text-sm font-bold flex items-center gap-1.5 truncate">
                    <Code2 className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2] shrink-0" />
                    <span className="truncate">GASコードコピー</span>
                  </h3>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setShowGasModal(false);
                        setPendingCopyCode(null);
                      }}
                      className="min-h-[32px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-2.5 text-xs font-medium"
                    >
                      閉じる
                    </button>
                    <button
                      type="button"
                      onClick={handleManualFallbackCopy}
                      className="min-h-[32px] inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3 text-xs font-semibold text-white"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>コピー</span>
                    </button>
                  </div>
                </div>
                <div className="p-4 space-y-2">
                  <p className="text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                    準備が完了しました。上の「コピー」ボタンを押してクリップボードへコピーしてください。
                  </p>
                  {gasError && <p className="text-xs text-[#B93A48]">{gasError}</p>}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
