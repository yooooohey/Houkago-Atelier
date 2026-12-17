import React, {useState} from 'react';
import {GoogleSignInButton} from './GoogleSignInButton';
import {PWAInstallButton} from './PWAInstallButton';
import {loginDeviceAuth, setupDeviceAuth} from '../services/apiClient';
import {APP_NAME, type DeviceAuthStatus} from '../types/atelier';

const APP_ICON_SRC = '/assets/aistudio/__________2026-09-07_18.12.26_1e5a53de.png';

interface AuthGateProps {
  versionLabel: string;
  deviceStatus: DeviceAuthStatus;
  onDeviceAuthenticated: () => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  googleSigningIn: boolean;
  googleNotice: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  versionLabel,
  deviceStatus,
  onDeviceAuthenticated,
  onGoogleSignIn,
  googleSigningIn,
  googleNotice,
}) => {
  const [accessId, setAccessId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleDeviceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (deviceStatus.needsSetup && password !== confirmPassword) {
      setError('確認用パスワードが一致しません');
      return;
    }
    setSubmitting(true);
    try {
      if (deviceStatus.needsSetup) {
        await setupDeviceAuth(accessId, password);
      } else {
        await loginDeviceAuth(accessId, password);
      }
      await onDeviceAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ログインに失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF7F9] dark:bg-[#1C1518] text-[#3A2930] dark:text-[#F7EDF0] flex flex-col">
      <header className="px-4 py-2.5 flex items-center justify-end max-w-5xl w-full mx-auto">
        <PWAInstallButton compact />
      </header>

      <main className="flex-1 flex items-center justify-center px-4 pb-10 pt-2">
        <div className="w-full max-w-md rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-6 sm:p-8 shadow-sm">
          {/* Logo & Subtitle */}
          <div className="flex flex-col items-center text-center mb-6">
            <img
              src={APP_ICON_SRC}
              alt={APP_NAME}
              className="w-24 h-24 rounded-md object-cover bg-white border border-[#F1D6DF] dark:border-[#44343C]"
            />
            <p className="mt-3 text-sm font-semibold tracking-tight text-[#6E5660] dark:text-[#CBB6BE]">
              {APP_NAME}{' '}
              <span className="font-mono-num text-xs text-[#8C727D] dark:text-[#A48E96]">
                {versionLabel}
              </span>
            </p>
          </div>

          {!deviceStatus.authenticated ? (
            <form onSubmit={handleDeviceSubmit} className="space-y-4">
              <p className="text-xs sm:text-sm text-[#6E5660] dark:text-[#CBB6BE] leading-relaxed text-center">
                IDとパスワードを入力して下さい。認証後はこの端末で自動ログインされます。
              </p>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                    ID
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={accessId}
                    onChange={(e) => setAccessId(e.target.value)}
                    placeholder="IDを入力して下さい。"
                    className="w-full min-h-[40px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#1C1518] px-3 text-sm font-mono-num"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                    パスワード
                  </label>
                  <input
                    type="password"
                    required={deviceStatus.needsSetup}
                    autoComplete={deviceStatus.needsSetup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="パスワードを入力して下さい。"
                    className="w-full min-h-[40px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#1C1518] px-3 text-sm"
                  />
                </div>

                {deviceStatus.needsSetup && (
                  <div>
                    <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                      パスワード（確認）
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="もう一度パスワードを入力して下さい。"
                      className="w-full min-h-[40px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#1C1518] px-3 text-sm"
                    />
                  </div>
                )}
              </div>

              {error && <p className="text-xs text-[#B93A48] dark:text-[#F2909A]">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[40px] rounded bg-[#D45D79] dark:bg-[#C85A75] text-sm font-semibold text-white hover:bg-[#BF4A66] dark:hover:bg-[#D46B85] transition-colors disabled:opacity-50"
              >
                {submitting
                  ? '認証しています...'
                  : deviceStatus.needsSetup
                    ? '設定して次へ進む'
                    : 'ログイン'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="text-center">
                <p className="text-xs font-semibold text-[#B94462] dark:text-[#F29EB2]">
                  Google Workspace 連携
                </p>
                <h2 className="mt-1 text-base font-bold tracking-tight">
                  Googleアカウントで接続する
                </h2>
                <p className="mt-1.5 text-xs text-[#6E5660] dark:text-[#CBB6BE] leading-relaxed">
                  サインインすると、会員名簿・スタッフ名簿・予約帳・ドライブ・カレンダーと同期します。
                </p>
              </div>

              {googleNotice && (
                <p className="text-xs text-[#B93A48] dark:text-[#F2909A] text-center">
                  {googleNotice}
                </p>
              )}

              <div>
                <GoogleSignInButton
                  onClick={onGoogleSignIn}
                  disabled={googleSigningIn}
                  label={googleSigningIn ? '接続中...' : 'Googleでサインイン'}
                />
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
