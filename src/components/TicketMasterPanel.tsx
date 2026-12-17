import React, {useMemo, useState} from 'react';
import {Clock, Eye, Pencil, Plus, RotateCcw, Settings2, Trash2} from 'lucide-react';
import {saveTicketMaster, setRecordDeleted} from '../services/apiClient';
import {DEFAULT_TICKET_MASTERS, TICKET_SLOT_OPTIONS} from '../utils/memberUtils';
import type {ConfirmationRequest, TicketMasterRecord, ViewRole} from '../types/atelier';

interface TicketMasterPanelProps {
  role: ViewRole;
  actorName: string;
  ticketMasters: TicketMasterRecord[];
  onRefresh: () => Promise<void>;
  requestConfirm: (req: ConfirmationRequest) => void;
  onNotify: (msg: string) => void;
}

interface EditingMasterDraft {
  previousName: string;
  name: string;
  availableSlots: string;
  usableCount: number;
  validityRule: string;
  price: number;
  deleted?: boolean;
}

export const TicketMasterPanel: React.FC<TicketMasterPanelProps> = ({
  role,
  actorName,
  ticketMasters,
  onRefresh,
  requestConfirm,
  onNotify,
}) => {
  const isDevMode = role === 'developer';
  const [showDeleted, setShowDeleted] = useState(false);
  const [editingMaster, setEditingMaster] = useState<EditingMasterDraft | null>(null);

  const effectiveTicketMasters = useMemo(
    () => (ticketMasters.length > 0 ? ticketMasters : DEFAULT_TICKET_MASTERS),
    [ticketMasters],
  );

  const deletedCount = useMemo(
    () => effectiveTicketMasters.filter((tm) => Boolean(tm.deleted)).length,
    [effectiveTicketMasters],
  );

  const visibleTicketMasters = useMemo(
    () =>
      isDevMode && showDeleted
        ? effectiveTicketMasters
        : effectiveTicketMasters.filter((tm) => !tm.deleted),
    [effectiveTicketMasters, isDevMode, showDeleted],
  );

  const handleSaveTicketMaster = () => {
    if (!editingMaster) return;
    const cleanName = editingMaster.name.trim();
    if (!cleanName) {
      onNotify('チケット名を入力してください');
      return;
    }
    const isEdit = Boolean(editingMaster.previousName);
    requestConfirm({
      title: isEdit ? 'チケットマスタを更新しますか？' : 'チケットマスタを追加しますか？',
      description: `「${cleanName}」（${editingMaster.usableCount > 0 ? `${editingMaster.usableCount}回` : '回数対象外'} / ${editingMaster.availableSlots} / ${editingMaster.validityRule} / ¥${editingMaster.price.toLocaleString()}）をマスタ「チケット」タブに保存します。`,
      confirmLabel: '保存する',
      onConfirm: async () => {
        await saveTicketMaster({
          originalName: editingMaster.previousName || undefined,
          ticketMaster: {
            name: cleanName,
            availableSlots: editingMaster.availableSlots.trim() || TICKET_SLOT_OPTIONS[0],
            usableCount: Math.max(0, Math.floor(Number(editingMaster.usableCount) || 0)),
            validityRule: editingMaster.validityRule.trim() || '1か月',
            price: Math.max(0, Number(editingMaster.price) || 0),
          },
          actor: actorName,
        });
        setEditingMaster(null);
        await onRefresh();
        onNotify(`チケットマスタ「${cleanName}」を保存しました`);
      },
    });
  };

  const handleToggleTicketMasterDeleted = (name: string, deleted: boolean) => {
    requestConfirm({
      title: deleted ? 'チケットマスタを削除（非表示）にしますか？' : 'チケットマスタを復元しますか？',
      description: deleted
        ? `「${name}」の削除フラグをオンにします。開発者モードからいつでも復元できます。`
        : `「${name}」の削除フラグを解除して復元します。`,
      confirmLabel: deleted ? '削除する' : '復元する',
      destructive: deleted,
      onConfirm: async () => {
        await setRecordDeleted({
          entity: 'ticketMaster',
          id: name,
          deleted,
          actor: actorName,
        });
        setEditingMaster(null);
        await onRefresh();
        onNotify(deleted ? `「${name}」を削除しました` : `「${name}」を復元しました`);
      },
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <p className="text-xs text-[#6E5660] dark:text-[#CBB6BE]">
            マスタ「チケット」タブ連動：クラス１（15:00-16:15）・クラス２（16:30-17:45）の利用可能時間枠、使用可能回数、有効期限、価格を管理します
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isDevMode && deletedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowDeleted((v) => !v)}
              className={`min-h-[32px] inline-flex items-center gap-1 rounded border px-2.5 text-xs font-medium ${
                showDeleted
                  ? 'border-[#7C58A6] bg-[#F5EFFB] text-[#7C58A6] dark:bg-[#312442] dark:text-[#D1B7F0]'
                  : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>削除済({deletedCount})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              setEditingMaster({
                previousName: '',
                name: '',
                availableSlots: TICKET_SLOT_OPTIONS[0],
                usableCount: 1,
                validityRule: '1か月',
                price: 2500,
              })
            }
            className="min-h-[32px] inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3 text-xs font-semibold text-white"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>マスタ追加</span>
          </button>
        </div>
      </div>

      <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#3A2930] dark:text-[#F7EDF0] pb-2 border-b border-[#F7E5EC] dark:border-[#382B31]">
          <Settings2 className="w-3.5 h-3.5 text-[#B94462] dark:text-[#F29EB2]" />
          <span>登録済みチケット種別（{visibleTicketMasters.length}件）</span>
        </div>

        <div className="divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
          {visibleTicketMasters.map((tm) => (
            <div
              key={tm.name}
              className={`py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs ${
                tm.deleted ? 'opacity-65 bg-[#FDF0F1]/50 dark:bg-[#3A2024]/30 px-1.5 rounded' : ''
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                    {tm.name}
                  </span>
                  <span className="font-mono-num font-semibold text-[#B94462] dark:text-[#F29EB2]">
                    {tm.usableCount > 0 ? `${tm.usableCount}回` : '年間（回数対象外）'}
                  </span>
                  <span className="font-mono-num font-semibold text-[#3F7D5E] dark:text-[#7DC7A3]">
                    ¥{(tm.price || 0).toLocaleString()}
                  </span>
                  <span className="text-[#6E5660] dark:text-[#CBB6BE]">
                    有効期限: {tm.validityRule || '指定なし'}
                  </span>
                  {tm.deleted && (
                    <span className="font-semibold text-[#B93A48] dark:text-[#F2909A]">削除済</span>
                  )}
                </div>
                <div className="flex items-center gap-1 text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>{tm.availableSlots}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {tm.deleted ? (
                  isDevMode && (
                    <button
                      type="button"
                      onClick={() => handleToggleTicketMasterDeleted(tm.name, false)}
                      className="min-h-[28px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2 text-[11px] font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>復元</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setEditingMaster({
                        previousName: tm.name,
                        name: tm.name,
                        availableSlots: tm.availableSlots,
                        usableCount: tm.usableCount,
                        validityRule: tm.validityRule,
                        price: tm.price,
                        deleted: tm.deleted,
                      })
                    }
                    className="min-h-[28px] inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] px-2 text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>編集</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Add / Edit Ticket Master Modal (Sticky Top Header) */}
      {editingMaster && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3"
          data-no-swipe="true"
        >
          <div className="w-full max-w-md max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
              <h3 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                {editingMaster.previousName ? 'チケットマスタを編集' : 'チケットマスタを追加'}
              </h3>
              <div className="flex items-center gap-1.5 shrink-0">
                {editingMaster.previousName && (
                  <button
                    type="button"
                    onClick={() =>
                      handleToggleTicketMasterDeleted(editingMaster.previousName, true)
                    }
                    className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-2.5 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>削除</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingMaster(null)}
                  className="min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleSaveTicketMaster}
                  className="min-h-[34px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3.5 text-xs font-semibold text-white"
                >
                  保存する
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  チケット名
                </label>
                <input
                  type="text"
                  value={editingMaster.name}
                  onChange={(e) => setEditingMaster({...editingMaster, name: e.target.value})}
                  placeholder="例: クラス１ 5回チケット"
                  className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  利用可能時間枠
                </label>
                <select
                  value={
                    (TICKET_SLOT_OPTIONS as readonly string[]).includes(
                      editingMaster.availableSlots,
                    )
                      ? editingMaster.availableSlots
                      : '__custom__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__custom__') {
                      setEditingMaster({...editingMaster, availableSlots: e.target.value});
                    }
                  }}
                  className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                >
                  {TICKET_SLOT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  <option value="__custom__">その他（下欄に直接入力）</option>
                </select>
                <input
                  type="text"
                  value={editingMaster.availableSlots}
                  onChange={(e) =>
                    setEditingMaster({...editingMaster, availableSlots: e.target.value})
                  }
                  placeholder="例: クラス２（16:30-17:45）のみ"
                  className="mt-1.5 w-full min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    使用可能回数（保険料等は0）
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingMaster.usableCount}
                    onChange={(e) =>
                      setEditingMaster({
                        ...editingMaster,
                        usableCount: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    価格（円）
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingMaster.price}
                    onChange={(e) =>
                      setEditingMaster({
                        ...editingMaster,
                        price: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  有効期限ルール（例: 初回予約日のみ / 1か月 / 4か月 / 6か月 / 1年 / 年間（年度末まで有効））
                </label>
                <input
                  type="text"
                  value={editingMaster.validityRule}
                  onChange={(e) =>
                    setEditingMaster({...editingMaster, validityRule: e.target.value})
                  }
                  placeholder="例: 4か月"
                  className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
