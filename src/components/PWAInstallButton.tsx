import React, {useState} from 'react';
import {Download} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{compact?: boolean}> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-1.5 rounded bg-[#D45D79] dark:bg-[#C85A75] text-white font-medium transition-colors hover:bg-[#BF4A66] dark:hover:bg-[#D46B85] whitespace-nowrap shrink-0 ${
          compact ? 'min-h-[34px] px-2.5 py-1 text-xs' : 'w-full min-h-[38px] px-3 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>アプリをインストール</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#3A2930] dark:text-[#F7EDF0] font-medium transition-colors hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36] whitespace-nowrap shrink-0 ${
            compact ? 'min-h-[34px] px-2.5 py-1 text-xs' : 'w-full min-h-[38px] px-3 py-2 text-xs'
          }`}
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>ホーム画面に追加</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3">
            <div className="w-full max-w-sm rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5">
                <h3 className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                  iPhone / iPad への追加手順
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-h-[32px] rounded bg-[#D45D79] dark:bg-[#C85A75] px-3 text-xs font-semibold text-white"
                >
                  閉じる
                </button>
              </div>
              <ol className="p-4 space-y-1.5 text-xs text-[#6E5660] dark:text-[#CBB6BE] list-decimal pl-8">
                <li>Safari下部の「共有」アイコンをタップします。</li>
                <li>メニューをスクロールし「ホーム画面に追加」を選択します。</li>
                <li>右上の「追加」をタップするとPWAとして起動できます。</li>
              </ol>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
