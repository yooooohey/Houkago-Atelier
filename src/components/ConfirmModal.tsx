import React, {useEffect, useState} from 'react';
import type {ConfirmationRequest} from '../types/atelier';

interface ConfirmModalProps {
  request: ConfirmationRequest | null;
  onClose: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({request, onClose}) => {
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setErrorMessage(null);
    setBusy(false);
  }, [request]);

  if (!request) return null;

  const handleConfirm = async () => {
    setBusy(true);
    setErrorMessage(null);
    try {
      await request.onConfirm();
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : '処理中にエラーが発生しました。もう一度お試しください。',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      data-no-swipe="true"
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
        {/* Sticky Top Action Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
          <h3
            id="confirm-modal-title"
            className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate"
          >
            確認
          </h3>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="min-h-[32px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 py-1 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36] transition-colors whitespace-nowrap"
            >
              {errorMessage ? '閉じる' : 'キャンセル'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirm}
              className={`min-h-[32px] rounded px-3.5 py-1 text-xs font-semibold text-white transition-colors whitespace-nowrap ${
                request.destructive
                  ? 'bg-[#C63F4D] hover:bg-[#AE3240]'
                  : 'bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85]'
              }`}
            >
              {busy ? '処理中...' : errorMessage ? '再試行' : request.confirmLabel}
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          <p className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">{request.title}</p>
          <p className="mt-2 text-xs sm:text-sm leading-relaxed text-[#6E5660] dark:text-[#CBB6BE] whitespace-pre-line">
            {request.description}
          </p>

          {errorMessage && (
            <div className="mt-3 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-3 py-2 text-xs leading-relaxed text-[#B93A48] dark:text-[#F2909A]">
              {errorMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
