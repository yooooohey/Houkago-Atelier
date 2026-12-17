import React, {useMemo, useState} from 'react';
import {
  ArrowUpDown,
  Camera,
  Check,
  Eye,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {DriveMedia} from './DriveMedia';
import {ImageCropperModal} from './ImageCropperModal';
import {LongPressSortableList} from './LongPressSortableList';
import {
  reorderStaff,
  saveStaffMember,
  setRecordDeleted,
  uploadDriveMedia,
} from '../services/apiClient';
import {normalizeMemberIdMatch} from '../utils/memberUtils';
import type {
  ConfirmationRequest,
  MemberProfile,
  StaffMember,
  StaffRole,
  ViewRole,
} from '../types/atelier';

interface StaffViewProps {
  role: ViewRole;
  currentStaffId?: string;
  actorName: string;
  staff: StaffMember[];
  members: MemberProfile[];
  onRefresh: () => Promise<void>;
  requestConfirm: (req: ConfirmationRequest) => void;
  onNotify: (msg: string) => void;
}

interface StaffDraft {
  staffId: string;
  role: StaffRole;
  name: string;
  password: string;
  thumbnailFileId: string;
  memberNos: string[];
  deleted?: boolean;
  isExisting: boolean;
}

function normalizeStaffId(id?: string): string {
  return String(id || '')
    .trim()
    .replace(/[！-～]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
    .replace(/[ー―‐−]/g, '-')
    .toUpperCase();
}

export const StaffView: React.FC<StaffViewProps> = ({
  role,
  currentStaffId,
  actorName,
  staff,
  members,
  onRefresh,
  requestConfirm,
  onNotify,
}) => {
  const isDevMode = role === 'developer';
  const [reorderMode, setReorderMode] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const [localOrder, setLocalOrder] = useState<StaffMember[] | null>(null);
  const [editing, setEditing] = useState<StaffDraft | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [localThumbPreview, setLocalThumbPreview] = useState<string | null>(null);
  const [cropperOpen, setCropperOpen] = useState(false);

  const activeMembers = useMemo(
    () => members.filter((m) => !m.deleted),
    [members],
  );

  const deletedStaffCount = useMemo(
    () => staff.filter((s) => Boolean(s.deleted)).length,
    [staff],
  );

  const displayedStaff = useMemo(() => {
    const base = localOrder ?? staff;
    if (reorderMode) return base.filter((s) => !s.deleted);
    return isDevMode && showDeleted ? base : base.filter((s) => !s.deleted);
  }, [localOrder, staff, reorderMode, isDevMode, showDeleted]);

  const isSelfStaff = (st: StaffMember): boolean => {
    if (!currentStaffId) return false;
    return normalizeStaffId(st.staffId) === normalizeStaffId(currentStaffId);
  };

  const canEditStaff = (st: StaffMember): boolean => {
    if (isDevMode) return true;
    return role === 'staff' && isSelfStaff(st);
  };

  const resolveMemberLabel = (memberNo: string): string => {
    const found = activeMembers.find((m) => normalizeMemberIdMatch(m.memberNo, memberNo));
    if (found) return `${found.childName}（${found.memberNo}）`;
    return memberNo;
  };

  const filteredMemberCandidates = useMemo(() => {
    if (!editing) return [];
    const q = memberSearch.trim().toLowerCase();
    return activeMembers.filter((m) => {
      if (editing.memberNos.some((no) => normalizeMemberIdMatch(no, m.memberNo))) return false;
      if (!q) return true;
      return (
        m.childName.toLowerCase().includes(q) ||
        m.furigana.toLowerCase().includes(q) ||
        m.memberNo.toLowerCase().includes(q) ||
        m.guardianName.toLowerCase().includes(q)
      );
    });
  }, [activeMembers, editing, memberSearch]);

  const handleToggleStaffDeleted = (
    staffId: string,
    name: string,
    nextDeleted: boolean,
  ) => {
    if (!isDevMode) return;
    if (nextDeleted && staffId.trim() === '99') {
      onNotify('開発者アカウント（ID: 99）は削除できません');
      return;
    }
    requestConfirm({
      title: nextDeleted
        ? 'このスタッフを削除（非表示）にしますか？'
        : 'このスタッフを復元しますか？',
      description: nextDeleted
        ? `${name}（${staffId}）の削除フラグを有効にします。一覧から非表示になりますが、開発者モードからいつでも復元できます。`
        : `${name}（${staffId}）の削除フラグを解除し、一覧に復元します。`,
      confirmLabel: nextDeleted ? '削除する' : '復元する',
      destructive: nextDeleted,
      onConfirm: async () => {
        await setRecordDeleted({
          entity: 'staff',
          id: staffId,
          deleted: nextDeleted,
          actor: actorName,
        });
        setEditing(null);
        setLocalThumbPreview(null);
        await onRefresh();
        onNotify(
          nextDeleted
            ? `${name}を削除（非表示）にしました`
            : `${name}を復元しました`,
        );
      },
    });
  };

  const handleSave = () => {
    if (!editing || !editing.name.trim()) {
      onNotify('スタッフ名を入力してください');
      return;
    }
    requestConfirm({
      title: 'スタッフ情報を保存しますか？',
      description: `${editing.name}（${editing.role}）をマスタ（スタッフ）へ保存します。`,
      confirmLabel: '保存する',
      onConfirm: async () => {
        await saveStaffMember({
          staffId: editing.staffId || undefined,
          role: editing.role,
          name: editing.name,
          password: editing.password || undefined,
          thumbnailFileId: editing.thumbnailFileId,
          ...(isDevMode ? {memberNos: editing.memberNos} : {}),
          actor: actorName,
        });
        setEditing(null);
        setMemberSearch('');
        setLocalThumbPreview(null);
        await onRefresh();
        onNotify('スタッフ情報を保存しました');
      },
    });
  };

  const handleThumbnailCropped = (result: {
    base64Data: string;
    mimeType: string;
    fileName: string;
    previewDataUrl: string;
  }) => {
    setCropperOpen(false);
    if (!editing) return;
    const currentDraft = {...editing};
    const canAutoSave = Boolean(currentDraft.staffId && currentDraft.name.trim());
    requestConfirm({
      title: 'スタッフサムネイルを登録しますか？',
      description: canAutoSave
        ? `クロップした画像（${result.fileName}）をGoogleドライブ「スタッフサムネイル」フォルダへ保存し、${currentDraft.name}のプロフィールに即反映します。`
        : `クロップした画像（${result.fileName}）をGoogleドライブ「スタッフサムネイル」フォルダへ保存します。`,
      confirmLabel: '登録する',
      onConfirm: async () => {
        const res = await uploadDriveMedia({
          folder: 'staff',
          fileName: result.fileName,
          mimeType: result.mimeType,
          base64Data: result.base64Data,
          actor: actorName,
        });
        setLocalThumbPreview(result.previewDataUrl);
        setEditing((prev) => (prev ? {...prev, thumbnailFileId: res.file.id} : prev));

        if (canAutoSave) {
          await saveStaffMember({
            staffId: currentDraft.staffId,
            role: currentDraft.role,
            name: currentDraft.name,
            password: currentDraft.password || undefined,
            thumbnailFileId: res.file.id,
            ...(isDevMode ? {memberNos: currentDraft.memberNos} : {}),
            actor: actorName,
          });
          await onRefresh();
          onNotify('サムネイルをGoogleドライブとマスタ（スタッフ）に登録しました');
        } else {
          onNotify('サムネイルをアップロードしました。「保存する」を押して登録を完了してください');
        }
      },
    });
  };

  const handleCommitReorder = () => {
    if (!isDevMode) return;
    if (!localOrder) {
      setReorderMode(false);
      return;
    }
    const ids = localOrder.map((s) => s.staffId);
    requestConfirm({
      title: 'スタッフの並び順を保存しますか？',
      description: `${ids.length}名のスタッフ表示順をスプレッドシートへ保存します。`,
      confirmLabel: '並び順を保存',
      onConfirm: async () => {
        await reorderStaff(ids, actorName);
        setLocalOrder(null);
        setReorderMode(false);
        await onRefresh();
        onNotify('スタッフの並び順を保存しました');
      },
    });
  };

  const openEditorForStaff = (st: StaffMember) => {
    if (!canEditStaff(st)) return;
    setLocalThumbPreview(null);
    setMemberSearch('');
    setEditing({
      staffId: st.staffId,
      role: st.role,
      name: st.name,
      password: '',
      thumbnailFileId: st.thumbnailFileId,
      memberNos: [...(st.memberNos || [])],
      deleted: st.deleted,
      isExisting: true,
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
            スタッフ名簿
          </h1>
          <p className="mt-0.5 text-xs text-[#6E5660] dark:text-[#CBB6BE]">
            {isDevMode
              ? '先生・アシスタントのアカウント、スタッフ会員紐づけ、サムネイルを管理します'
              : 'スタッフ一覧の確認と、ご自身のプロフィール・パスワード・サムネイルを編集できます'}
          </p>
        </div>

        {isDevMode && (
          <div className="flex flex-wrap items-center gap-1.5">
            {deletedStaffCount > 0 && (
              <button
                type="button"
                onClick={() => setShowDeleted((v) => !v)}
                className={`min-h-[36px] inline-flex items-center gap-1.5 rounded border px-2.5 text-xs font-semibold whitespace-nowrap ${
                  showDeleted
                    ? 'border-[#C9B3E3] bg-[#F5EFFB] text-[#7C58A6] dark:border-[#6A518B] dark:bg-[#312442] dark:text-[#D1B7F0]'
                    : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>
                  {showDeleted ? '削除済みを隠す' : `削除済みを表示 (${deletedStaffCount}件)`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (reorderMode) {
                  handleCommitReorder();
                } else {
                  setLocalOrder(staff.filter((s) => !s.deleted));
                  setReorderMode(true);
                }
              }}
              className={`min-h-[36px] inline-flex items-center gap-1.5 rounded px-3 text-xs font-medium whitespace-nowrap ${
                reorderMode
                  ? 'bg-[#D45D79] dark:bg-[#C85A75] text-white'
                  : 'border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]'
              }`}
            >
              {reorderMode ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <ArrowUpDown className="w-3.5 h-3.5" />
              )}
              <span>{reorderMode ? '並替を保存' : '並替'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setLocalThumbPreview(null);
                setMemberSearch('');
                setEditing({
                  staffId: '',
                  role: '先生',
                  name: '',
                  password: '',
                  thumbnailFileId: '',
                  memberNos: [],
                  deleted: false,
                  isExisting: false,
                });
              }}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-3 text-xs font-semibold text-white whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>スタッフ追加</span>
            </button>
          </div>
        )}
      </div>

      {reorderMode && isDevMode && (
        <div className="flex items-center justify-between rounded border border-[#F5C6D4] bg-[#FDEBF0] dark:border-[#633C49] dark:bg-[#3A232B] px-3 py-2 text-xs text-[#9E3651] dark:text-[#F5B8C7]">
          <span>長押ししてドラッグでスタッフの並び順を変更できます。</span>
          <button
            type="button"
            onClick={() => {
              setLocalOrder(null);
              setReorderMode(false);
            }}
            className="ml-3 text-xs font-semibold underline underline-offset-4 whitespace-nowrap"
          >
            中止
          </button>
        </div>
      )}

      {displayedStaff.length === 0 ? (
        <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-6 text-center">
          <p className="text-sm font-semibold">スタッフがまだ登録されていません</p>
          <p className="mt-1 text-xs text-[#8C727D] dark:text-[#A48E96]">
            {isDevMode
              ? '右上の「スタッフ追加」から先生・アシスタントを登録してください。'
              : 'マスタ（スタッフ）に登録されたスタッフが表示されます。'}
          </p>
        </div>
      ) : (
        <LongPressSortableList
          items={displayedStaff}
          getId={(s) => s.staffId}
          reorderEnabled={reorderMode && isDevMode}
          onReorder={(next) => setLocalOrder(next)}
          renderItem={(st) => {
            const self = isSelfStaff(st);
            const editable = canEditStaff(st);
            const linkedMembers = (st.memberNos || []).map((no) => {
              const found = activeMembers.find((m) => normalizeMemberIdMatch(m.memberNo, no));
              return found ? found.childName : no;
            });

            return (
              <div
                onClick={() => {
                  if (reorderMode || !editable) return;
                  openEditorForStaff(st);
                }}
                className={`flex items-center justify-between gap-3 rounded-md border p-2.5 transition-colors ${
                  editable ? 'cursor-pointer' : 'cursor-default'
                } ${
                  st.deleted
                    ? 'border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1]/70 dark:bg-[#3A2024]/40 opacity-80'
                    : self
                      ? 'border-[#E6A9BC] dark:border-[#7B4F5E] bg-[#FFFFFF] dark:bg-[#261D21] hover:border-[#D45D79]'
                      : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21]'
                } ${editable && !st.deleted ? 'hover:border-[#E4AEBF] dark:hover:border-[#6B4F5C]' : ''}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <DriveMedia
                    fileId={st.thumbnailFileId}
                    alt={st.name}
                    fallbackKind="avatar"
                    className="w-10 h-10 rounded-full border border-[#F1D6DF] dark:border-[#44343C] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                        {st.name}
                      </span>
                      {self && (
                        <span className="rounded bg-[#FDEBF0] dark:bg-[#3F2630] px-1.5 py-0.5 text-[10px] font-semibold text-[#B94462] dark:text-[#F29EB2] shrink-0">
                          自分
                        </span>
                      )}
                      {st.deleted && (
                        <span className="text-[11px] font-semibold text-[#B93A48] dark:text-[#F2909A] shrink-0">
                          削除済
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#8C727D] dark:text-[#A48E96]">
                      <span className="font-mono-num">{st.staffId}</span>
                      <span>·</span>
                      <span>{st.role}</span>
                      {linkedMembers.length > 0 && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 text-[#B94462] dark:text-[#F29EB2]">
                            <Users className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[160px] sm:max-w-[320px]">
                              会員: {linkedMembers.join('、')}
                            </span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {st.deleted && isDevMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleStaffDeleted(st.staffId, st.name, false);
                      }}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2 text-[11px] font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>復元</span>
                    </button>
                  )}
                  {editable && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!reorderMode) openEditorForStaff(st);
                      }}
                      className="min-h-[30px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#32262C] px-2.5 text-xs font-semibold text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FDEBF0] dark:hover:bg-[#3F2630]"
                    >
                      編集
                    </button>
                  )}
                </div>
              </div>
            );
          }}
        />
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
          data-no-swipe="true"
        >
          <div className="w-full max-w-lg max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
              <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                {editing.isExisting
                  ? isDevMode
                    ? 'スタッフ編集'
                    : '自分のスタッフ情報を編集'
                  : '新規スタッフ登録'}
              </h2>
              <div className="flex items-center gap-1.5 shrink-0">
                {isDevMode && editing.isExisting && editing.staffId && (
                  editing.deleted ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleStaffDeleted(editing.staffId, editing.name, false)
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2.5 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>復元</span>
                    </button>
                  ) : (
                    editing.staffId.trim() !== '99' && (
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleStaffDeleted(editing.staffId, editing.name, true)
                        }
                        className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-2.5 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>削除</span>
                      </button>
                    )
                  )
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setMemberSearch('');
                    setLocalThumbPreview(null);
                  }}
                  className="min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="min-h-[34px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3.5 text-xs font-semibold text-white"
                >
                  保存する
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
              <div className="flex items-center gap-3">
                {localThumbPreview ? (
                  <img
                    src={localThumbPreview}
                    alt={editing.name || 'サムネイルプレビュー'}
                    className="w-14 h-14 rounded-full object-cover border border-[#E6C2CE] dark:border-[#54404A] shrink-0"
                  />
                ) : (
                  <DriveMedia
                    fileId={editing.thumbnailFileId}
                    alt={editing.name || 'サムネイル'}
                    fallbackKind="avatar"
                    className="w-14 h-14 rounded-full border border-[#E6C2CE] dark:border-[#54404A] shrink-0"
                  />
                )}
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setCropperOpen(true)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#B94462] dark:text-[#F29EB2]" />
                    <span>サムネイルをクロップして登録</span>
                  </button>
                  {editing.thumbnailFileId && (
                    <p className="text-xs text-[#3F7D5E] dark:text-[#7DC7A3]">
                      Googleドライブに登録済み
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    スタッフID{isDevMode ? '（空欄で自動採番）' : ''}
                  </label>
                  <input
                    type="text"
                    value={editing.staffId}
                    disabled={!isDevMode}
                    onChange={(e) => setEditing({...editing, staffId: e.target.value})}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    スタッフ区分
                  </label>
                  <select
                    value={editing.role}
                    onChange={(e) => setEditing({...editing, role: e.target.value as StaffRole})}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                  >
                    <option value="先生">先生</option>
                    <option value="アシスタント">アシスタント</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  名前
                </label>
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({...editing, name: e.target.value})}
                  className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  スタッフログインパスワード（変更時のみ入力）
                </label>
                <input
                  type="password"
                  value={editing.password}
                  onChange={(e) => setEditing({...editing, password: e.target.value})}
                  placeholder="安全にハッシュ化して保存されます"
                  className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                />
              </div>

              {/* スタッフ会員（複数登録可能） */}
              <div className="pt-2 border-t border-[#F1D6DF] dark:border-[#44343C] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0] flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#B94462] dark:text-[#F29EB2]" />
                    <span>スタッフ会員（複数登録可）</span>
                  </label>
                  <span className="font-mono-num text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                    {editing.memberNos.length}名登録
                  </span>
                </div>
                <p className="text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">
                  {isDevMode
                    ? '対象の会員を紐づけると、このスタッフは設定メニューから会員モードへ切り替えて対象家族の情報を閲覧・編集できます。'
                    : editing.memberNos.length > 0
                      ? '紐づけられたご家族の会員情報は、設定メニューから「会員モード」に切り替えて閲覧・編集できます（紐づけ変更は開発者モードで行います）。'
                      : 'スタッフ会員の紐づけは開発者モードで設定できます。'}
                </p>

                {editing.memberNos.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {editing.memberNos.map((no) => (
                      <span
                        key={no}
                        className="inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-2 py-1 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0]"
                      >
                        <span>{resolveMemberLabel(no)}</span>
                        {isDevMode && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditing({
                                ...editing,
                                memberNos: editing.memberNos.filter((x) => x !== no),
                              })
                            }
                            aria-label={`${no}を解除`}
                            className="p-0.5 text-[#8C727D] hover:text-[#B93A48]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#8C727D] dark:text-[#A48E96]">
                    紐づけられた会員はありません
                  </p>
                )}

                {isDevMode && (
                  <div className="space-y-1.5 pt-1">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#8C727D] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={memberSearch}
                        onChange={(e) => setMemberSearch(e.target.value)}
                        placeholder="会員名・ふりがな・会員番号で検索して追加..."
                        className="w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] pl-8 pr-2.5 text-xs"
                      />
                    </div>
                    <div className="max-h-36 overflow-y-auto rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1C1518] divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
                      {filteredMemberCandidates.length === 0 ? (
                        <p className="p-2 text-xs text-[#8C727D] dark:text-[#A48E96]">
                          追加できる会員が見つかりません
                        </p>
                      ) : (
                        filteredMemberCandidates.slice(0, 30).map((m) => (
                          <button
                            key={m.memberNo}
                            type="button"
                            onClick={() =>
                              setEditing({
                                ...editing,
                                memberNos: [...editing.memberNos, m.memberNo],
                              })
                            }
                            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                          >
                            <span className="truncate font-medium text-[#3A2930] dark:text-[#F7EDF0]">
                              {m.childName}
                              <span className="ml-1 font-mono-num text-[11px] text-[#8C727D]">
                                （{m.memberNo}）
                              </span>
                            </span>
                            <span className="shrink-0 text-[11px] font-semibold text-[#B94462] dark:text-[#F29EB2]">
                              + 追加
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ImageCropperModal
        open={cropperOpen}
        title="スタッフサムネイルのクロップ"
        onClose={() => setCropperOpen(false)}
        onCropped={handleThumbnailCropped}
      />
    </div>
  );
};
