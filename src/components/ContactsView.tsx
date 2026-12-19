import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  Clock,
  Eye,
  Instagram,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Smartphone,
  StickyNote,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import {saveContactRecord, setRecordDeleted} from '../services/apiClient';
import {
  CONTACT_DIRECTIONS,
  CONTACT_METHODS,
  type ConfirmationRequest,
  type ContactDirection,
  type ContactMethod,
  type ContactRecord,
  type MemberProfile,
  type StaffMember,
  type ViewRole,
} from '../types/atelier';
import {normalizeMemberIdMatch} from '../utils/memberUtils';
import {DriveMedia} from './DriveMedia';

interface ContactsViewProps {
  role: ViewRole;
  isDeveloper: boolean;
  actorName: string;
  members: MemberProfile[];
  contacts: ContactRecord[];
  staff: StaffMember[];
  selectedMemberNo: string;
  onSelectMemberNo: (memberNo: string) => void;
  onRefresh: () => Promise<void>;
  requestConfirm: (req: ConfirmationRequest) => void;
  onNotify: (msg: string) => void;
}

const WEEKDAYS_JP = ['日', '月', '火', '水', '木', '金', '土'];

function getCurrentLocalDateTimeInput(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

function toInputDateTime(raw: string): string {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2}))?/);
  if (!m) return getCurrentLocalDateTimeInput();
  const yyyy = m[1];
  const mm = m[2].padStart(2, '0');
  const dd = m[3].padStart(2, '0');
  const hh = (m[4] || '00').padStart(2, '0');
  const mi = (m[5] || '00').padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

function fromInputDateTime(inputVal: string): string {
  const s = String(inputVal || '').trim();
  if (!s) return getCurrentLocalDateTimeInput().replace('T', ' ');
  return s.replace('T', ' ').slice(0, 16);
}

function normalizeSortTimestamp(raw: string): string {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (!m) return s;
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')} ${(m[4] || '00').padStart(2, '0')}:${(m[5] || '00').padStart(2, '0')}:${(m[6] || '00').padStart(2, '0')}`;
}

function extractDateKey(raw: string): string {
  const m = String(raw || '').trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function extractTimeHm(raw: string): string {
  const m = String(raw || '').trim().match(/[T\s]+(\d{1,2}):(\d{1,2})/);
  if (!m) return '';
  return `${m[1].padStart(2, '0')}:${m[2].padStart(2, '0')}`;
}

function formatDateDividerJp(ymd: string): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd || '日付未設定';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  const w = Number.isNaN(dt.getTime()) ? '' : ` (${WEEKDAYS_JP[dt.getDay()]})`;
  return `${y}年${mo}月${d}日${w}`;
}

function formatCompactListTime(raw: string): string {
  const ymd = extractDateKey(raw);
  const hm = extractTimeHm(raw);
  if (!ymd) return raw || '';
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (ymd === todayKey && hm) return hm;
  const parts = ymd.split('-');
  if (parts[0] === String(now.getFullYear())) {
    return `${Number(parts[1])}/${Number(parts[2])}${hm ? ` ${hm}` : ''}`;
  }
  return `${parts[0]}/${Number(parts[1])}/${Number(parts[2])}`;
}

function normalizeMethodValue(raw: string): ContactMethod {
  if (
    raw === 'LINE' ||
    raw === '電話' ||
    raw === '対面' ||
    raw === 'Instagram' ||
    raw === 'メール' ||
    raw === 'アプリ'
  ) {
    return raw;
  }
  return 'LINE';
}

function normalizeDirectionValue(raw?: string, fallbackSenderName?: string): ContactDirection {
  const v = String(raw || '').trim();
  if (v === '受信' || v === '発信') return v;
  return String(fallbackSenderName || '').trim() ? '受信' : '発信';
}

function isCenteredContactMethod(method: string): boolean {
  return method === '電話' || method === '対面';
}

function getDirectionMeta(direction: ContactDirection): {
  label: ContactDirection;
  badgeClass: string;
  Icon: React.ComponentType<{className?: string}>;
} {
  if (direction === '発信') {
    return {
      label: '発信',
      badgeClass:
        'bg-[#E6F6E4] text-[#226B2C] border-[#BBE3B7] dark:bg-[#1E3B23] dark:text-[#8AE496] dark:border-[#305E38]',
      Icon: ArrowUpRight,
    };
  }
  return {
    label: '受信',
    badgeClass:
      'bg-[#FDEEF3] text-[#A23654] border-[#F0C7D4] dark:bg-[#3A222B] dark:text-[#F4A6BA] dark:border-[#5D3645]',
    Icon: ArrowDownLeft,
  };
}

function getMethodMeta(method: string): {
  label: string;
  badgeClass: string;
  Icon: React.ComponentType<{className?: string}>;
} {
  switch (method) {
    case 'LINE':
      return {
        label: 'LINE',
        badgeClass:
          'bg-[#E6F8E8] text-[#1E7E34] border-[#BCE8C2] dark:bg-[#1B3A22] dark:text-[#7CE08E] dark:border-[#2C5E37]',
        Icon: MessageCircle,
      };
    case '電話':
      return {
        label: '電話',
        badgeClass:
          'bg-[#E8F4FD] text-[#1D6FA5] border-[#BDDDF6] dark:bg-[#1B3142] dark:text-[#82C8F8] dark:border-[#2E526E]',
        Icon: Phone,
      };
    case '対面':
      return {
        label: '対面',
        badgeClass:
          'bg-[#FEF3E2] text-[#9A5B13] border-[#F6DAB0] dark:bg-[#3A2B16] dark:text-[#F4C47C] dark:border-[#5D4523]',
        Icon: Users,
      };
    case 'Instagram':
      return {
        label: 'Instagram',
        badgeClass:
          'bg-[#FCEBF4] text-[#AD2A70] border-[#F3C3DD] dark:bg-[#3E1E30] dark:text-[#F59BC9] dark:border-[#63324D]',
        Icon: Instagram,
      };
    case 'メール':
      return {
        label: 'メール',
        badgeClass:
          'bg-[#EEF0FD] text-[#434FA8] border-[#C9CEFA] dark:bg-[#232744] dark:text-[#A9B2FA] dark:border-[#393F6B]',
        Icon: Mail,
      };
    case 'アプリ':
      return {
        label: 'アプリ',
        badgeClass:
          'bg-[#E4F6F4] text-[#176B68] border-[#B4E3DE] dark:bg-[#193837] dark:text-[#7ADAD4] dark:border-[#2B5D5B]',
        Icon: Smartphone,
      };
    default:
      return {
        label: method || 'LINE',
        badgeClass:
          'bg-[#FCEEF2] text-[#9E3651] border-[#F1D6DF] dark:bg-[#3A232B] dark:text-[#F29EB2] dark:border-[#54404A]',
        Icon: MessageCircle,
      };
  }
}

function normalizeNameCompare(raw?: string): string {
  return String(raw || '')
    .replace(/[\s\u3000]+/g, '')
    .trim();
}

export const ContactsView: React.FC<ContactsViewProps> = ({
  role,
  isDeveloper,
  actorName,
  members,
  contacts,
  staff,
  selectedMemberNo,
  onSelectMemberNo,
  onRefresh,
  requestConfirm,
  onNotify,
}) => {
  const isStaffView = role === 'developer' || role === 'staff';
  const isDevMode = isDeveloper && role === 'developer';

  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<'ALL' | ContactMethod>('ALL');
  const [showDeleted, setShowDeleted] = useState(false);

  // Mobile pane state (staff only: list -> thread)
  const [mobileChatOpen, setMobileChatOpen] = useState(false);

  // Active member conversation in staff mode
  const activeMembers = useMemo(
    () => members.filter((m) => !m.deleted).sort((a, b) => a.sortOrder - b.sortOrder),
    [members],
  );
  const activeStaff = useMemo(
    () => staff.filter((s) => !s.deleted).sort((a, b) => a.sortOrder - b.sortOrder),
    [staff],
  );

  const staffByName = useMemo(() => {
    const map = new Map<string, StaffMember>();
    for (const st of staff) {
      const key = normalizeNameCompare(st.name);
      if (key && !map.has(key)) map.set(key, st);
    }
    return map;
  }, [staff]);

  const defaultStaffName = useMemo(() => {
    const normActor = normalizeNameCompare(actorName);
    const matched = activeStaff.find((s) => normalizeNameCompare(s.name) === normActor);
    return matched?.name || activeStaff[0]?.name || actorName || '';
  }, [activeStaff, actorName]);

  const deletedContactCount = useMemo(
    () => contacts.filter((c) => Boolean(c.deleted)).length,
    [contacts],
  );

  const visibleContacts = useMemo(() => {
    return contacts.filter((c) => {
      if (!isDevMode && c.deleted) return false;
      if (isDevMode && !showDeleted && c.deleted) return false;
      if (methodFilter !== 'ALL' && c.method !== methodFilter) return false;
      return true;
    });
  }, [contacts, isDevMode, showDeleted, methodFilter]);

  // Group visible contacts by memberNo
  const contactsByMember = useMemo(() => {
    const map = new Map<string, ContactRecord[]>();
    for (const c of visibleContacts) {
      const key = c.memberNo || '';
      if (!key) continue;
      const list = map.get(key) || [];
      list.push(c);
      map.set(key, list);
    }
    for (const [k, list] of map.entries()) {
      list.sort((a, b) =>
        normalizeSortTimestamp(a.contactDateTime).localeCompare(
          normalizeSortTimestamp(b.contactDateTime),
        ),
      );
      map.set(k, list);
    }
    return map;
  }, [visibleContacts]);

  const conversationList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeMembers.map((m) => {
      const thread = contactsByMember.get(m.memberNo) || [];
      const latest = thread.length > 0 ? thread[thread.length - 1] : null;
      return {
        member: m,
        thread,
        latest,
        latestSortKey: latest ? normalizeSortTimestamp(latest.contactDateTime) : '',
      };
    });

    const filtered = list.filter(({member, thread}) => {
      if (methodFilter !== 'ALL' && thread.length === 0) return false;
      if (!q) return true;
      const memberHit =
        member.childName.toLowerCase().includes(q) ||
        member.furigana.toLowerCase().includes(q) ||
        member.guardianName.toLowerCase().includes(q) ||
        member.memberNo.toLowerCase().includes(q) ||
        (member.lineDisplayName || '').toLowerCase().includes(q);
      if (memberHit) return true;
      return thread.some(
        (c) =>
          c.content.toLowerCase().includes(q) ||
          c.senderName.toLowerCase().includes(q) ||
          normalizeDirectionValue(c.direction, c.senderName).includes(q) ||
          c.staffName.toLowerCase().includes(q) ||
          (isStaffView && c.memo.toLowerCase().includes(q)),
      );
    });

    filtered.sort((a, b) => {
      if (a.latestSortKey && b.latestSortKey) {
        return b.latestSortKey.localeCompare(a.latestSortKey);
      }
      if (a.latestSortKey) return -1;
      if (b.latestSortKey) return 1;
      return a.member.sortOrder - b.member.sortOrder;
    });
    return filtered;
  }, [activeMembers, contactsByMember, methodFilter, searchQuery, isStaffView]);

  const [activeStaffMemberNo, setActiveStaffMemberNo] = useState<string>('');

  // Resolve currently viewed member
  const currentMemberNo = useMemo(() => {
    if (!isStaffView) {
      if (activeMembers.some((m) => normalizeMemberIdMatch(m.memberNo, selectedMemberNo))) {
        return (
          activeMembers.find((m) => normalizeMemberIdMatch(m.memberNo, selectedMemberNo))
            ?.memberNo || ''
        );
      }
      return activeMembers[0]?.memberNo || '';
    }
    if (
      activeStaffMemberNo &&
      activeMembers.some((m) => normalizeMemberIdMatch(m.memberNo, activeStaffMemberNo))
    ) {
      return activeStaffMemberNo;
    }
    return conversationList[0]?.member.memberNo || activeMembers[0]?.memberNo || '';
  }, [isStaffView, activeMembers, selectedMemberNo, activeStaffMemberNo, conversationList]);

  const currentMember = useMemo(
    () => activeMembers.find((m) => normalizeMemberIdMatch(m.memberNo, currentMemberNo)) || null,
    [activeMembers, currentMemberNo],
  );

  const currentThread = useMemo(() => {
    if (!currentMember) return [];
    return contactsByMember.get(currentMember.memberNo) || [];
  }, [currentMember, contactsByMember]);

  // Quick composer state (Staff only)
  const [composerMethod, setComposerMethod] = useState<ContactMethod>('LINE');
  const [composerDirection, setComposerDirection] = useState<ContactDirection>('受信');
  const [composerSenderName, setComposerSenderName] = useState('');
  const [composerStaffName, setComposerStaffName] = useState('');
  const [composerDateTime, setComposerDateTime] = useState(() => getCurrentLocalDateTimeInput());
  const [composerContent, setComposerContent] = useState('');
  const [composerMemo, setComposerMemo] = useState('');
  const [composerExtrasOpen, setComposerExtrasOpen] = useState(false);
  const [sending, setSending] = useState(false);

  // Sync default sender & staff when switching member
  useEffect(() => {
    setComposerStaffName((prev) => prev || defaultStaffName);
  }, [defaultStaffName]);

  useEffect(() => {
    if (!currentMember) return;
    setComposerSenderName(currentMember.guardianName || currentMember.childName || '');
    setComposerDateTime(getCurrentLocalDateTimeInput());
  }, [currentMember?.memberNo]);

  // Auto-scroll chat canvas to bottom on member switch or new message
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [currentMember?.memberNo, currentThread.length, mobileChatOpen]);

  // Edit / New modal state (Staff only)
  const [editing, setEditing] = useState<{
    contactId: string;
    memberNo: string;
    contactDateTimeInput: string;
    method: ContactMethod;
    direction: ContactDirection;
    senderName: string;
    staffName: string;
    content: string;
    memo: string;
    deleted: boolean;
  } | null>(null);
  const [savingModal, setSavingModal] = useState(false);

  const openNewModal = (targetMember?: MemberProfile | null) => {
    const m = targetMember || currentMember || activeMembers[0];
    setEditing({
      contactId: '',
      memberNo: m?.memberNo || '',
      contactDateTimeInput: getCurrentLocalDateTimeInput(),
      method: 'LINE',
      direction: '受信',
      senderName: m?.guardianName || m?.childName || '',
      staffName: defaultStaffName,
      content: '',
      memo: '',
      deleted: false,
    });
  };

  const openEditModal = (rec: ContactRecord) => {
    if (!isStaffView) return;
    setEditing({
      contactId: rec.contactId,
      memberNo: rec.memberNo,
      contactDateTimeInput: toInputDateTime(rec.contactDateTime),
      method: normalizeMethodValue(rec.method),
      direction: normalizeDirectionValue(rec.direction, rec.senderName),
      senderName: rec.senderName || '',
      staffName: rec.staffName || '',
      content: rec.content || '',
      memo: rec.memo || '',
      deleted: Boolean(rec.deleted),
    });
  };

  const isLineOutgoingSend = composerDirection === '発信' && composerMethod === 'LINE';
  const hasValidLineUserId = Boolean(
    currentMember?.lineUserId && /^U[0-9a-fA-F]{10,64}$/.test(currentMember.lineUserId.trim()),
  );

  const handleQuickSend = async () => {
    if (!isStaffView || !currentMember || sending) return;
    const text = composerContent.trim();
    if (!text) return;
    if (isLineOutgoingSend && !hasValidLineUserId) {
      onNotify(
        'この会員には LINE_USER_ID が未登録のためLINE送信できません。会員一覧で LINE_USER_ID を設定してください。',
      );
      return;
    }
    setSending(true);
    try {
      const dt = composerExtrasOpen
        ? fromInputDateTime(composerDateTime)
        : fromInputDateTime(getCurrentLocalDateTimeInput());
      const res = await saveContactRecord({
        memberNo: currentMember.memberNo,
        contactDateTime: dt,
        method: composerMethod,
        direction: composerDirection,
        senderName: composerSenderName.trim(),
        staffName: composerStaffName.trim() || defaultStaffName,
        content: text,
        memo: composerMemo.trim(),
        actor: actorName,
        sendToLine: isLineOutgoingSend,
      });
      setComposerContent('');
      setComposerMemo('');
      setComposerDateTime(getCurrentLocalDateTimeInput());
      setComposerExtrasOpen(false);
      await onRefresh();
      if (isLineOutgoingSend) {
        if (res.lineSent) {
          onNotify('LINEにメッセージを送信し、連絡一覧に記録しました');
        } else if (res.needsGasUpdate) {
          onNotify(
            '連絡は記録されましたが、LINE送信にはGASコード（v33）の更新・再デプロイが必要です',
          );
        } else {
          onNotify('連絡を記録しました');
        }
      } else {
        onNotify('連絡を記録しました');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '連絡の保存に失敗しました');
    } finally {
      setSending(false);
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || savingModal) return;
    if (!editing.memberNo) {
      onNotify('会員を選択してください');
      return;
    }
    if (!editing.content.trim()) {
      onNotify('内容を入力してください');
      return;
    }
    setSavingModal(true);
    try {
      await saveContactRecord({
        contactId: editing.contactId || undefined,
        memberNo: editing.memberNo,
        contactDateTime: fromInputDateTime(editing.contactDateTimeInput),
        method: editing.method,
        direction: editing.direction,
        senderName: editing.senderName.trim(),
        staffName: editing.staffName.trim(),
        content: editing.content.trim(),
        memo: editing.memo.trim(),
        actor: actorName,
      });
      setActiveStaffMemberNo(editing.memberNo);
      setEditing(null);
      await onRefresh();
      onNotify(editing.contactId ? '連絡を更新しました' : '連絡を記録しました');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '連絡の保存に失敗しました');
    } finally {
      setSavingModal(false);
    }
  };

  const handleToggleDeleted = (rec: ContactRecord, nextDeleted: boolean) => {
    requestConfirm({
      title: nextDeleted ? 'この連絡記録を削除しますか？' : 'この連絡記録を復元しますか？',
      description: nextDeleted
        ? `${rec.contactDateTime}（${rec.method}）の連絡記録を非表示にします。開発者モードから復元できます。`
        : `${rec.contactDateTime}（${rec.method}）の連絡記録を一覧に復元します。`,
      confirmLabel: nextDeleted ? '削除する' : '復元する',
      destructive: nextDeleted,
      onConfirm: async () => {
        try {
          await setRecordDeleted({
            entity: 'contact',
            id: rec.contactId,
            deleted: nextDeleted,
            actor: actorName,
          });
          setEditing(null);
          await onRefresh();
          onNotify(nextDeleted ? '連絡記録を削除しました' : '連絡記録を復元しました');
        } catch (err) {
          onNotify(err instanceof Error ? err.message : '処理に失敗しました');
        }
      },
    });
  };

  // Group current thread messages by date divider
  const groupedMessages = useMemo(() => {
    const groups: Array<{dateKey: string; label: string; items: ContactRecord[]}> = [];
    for (const item of currentThread) {
      const dateKey = extractDateKey(item.contactDateTime) || 'undated';
      const last = groups[groups.length - 1];
      if (last && last.dateKey === dateKey) {
        last.items.push(item);
      } else {
        groups.push({
          dateKey,
          label: dateKey === 'undated' ? '日付未設定' : formatDateDividerJp(dateKey),
          items: [item],
        });
      }
    }
    return groups;
  }, [currentThread]);

  const senderPresetOptions = useMemo(() => {
    if (!currentMember) return [];
    const list: Array<{label: string; value: string}> = [];
    if (currentMember.guardianName) {
      list.push({label: `保護者: ${currentMember.guardianName}`, value: currentMember.guardianName});
    }
    if (currentMember.childName) {
      list.push({label: `本人: ${currentMember.childName}`, value: currentMember.childName});
    }
    return list;
  }, [currentMember]);

  const editingTargetMember = useMemo(() => {
    if (!editing?.memberNo) return null;
    return activeMembers.find((m) => normalizeMemberIdMatch(m.memberNo, editing.memberNo)) || null;
  }, [editing?.memberNo, activeMembers]);

  // ---------- Chat Thread Renderer (Shared between Staff & Member views) ----------
  const renderChatPane = () => {
    if (!currentMember) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#8C727D] dark:text-[#A48E96]">
          <MessageCircle className="w-10 h-10 mb-2 opacity-40" />
          <p className="text-sm font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
            会員を選択してください
          </p>
          <p className="mt-1 text-xs">
            左の一覧から会員を選ぶと、やり取りをチャット形式で表示します。
          </p>
        </div>
      );
    }

    return (
      <div className="flex flex-col flex-1 min-h-0 min-w-0">
        {/* Chat Thread Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] px-3 py-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {isStaffView && (
              <button
                type="button"
                onClick={() => setMobileChatOpen(false)}
                className="md:hidden min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] text-[#6E5660] dark:text-[#CBB6BE]"
                aria-label="会員一覧に戻る"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <DriveMedia
              fileId={currentMember.photoFileId}
              alt={currentMember.childName}
              fallbackKind="avatar"
              className="w-9 h-9 rounded-full shrink-0 border border-[#F1D6DF] dark:border-[#44343C]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                  {currentMember.childName}
                </span>
                <span className="font-mono-num text-[11px] font-semibold text-[#8C727D] dark:text-[#A48E96] shrink-0">
                  #{currentMember.memberNo}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[#8C727D] dark:text-[#A48E96] truncate">
                {currentMember.guardianName && <span>保護者: {currentMember.guardianName}</span>}
                {isStaffView && currentMember.lineDisplayName && (
                  <span className="text-[#1E7E34] dark:text-[#7CE08E]">
                    LINE: {currentMember.lineDisplayName}
                  </span>
                )}
              </div>
            </div>
          </div>

          {isStaffView && (
            <button
              type="button"
              onClick={() => openNewModal(currentMember)}
              className="min-h-[34px] inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-2.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>連絡を記録</span>
            </button>
          )}
        </div>

        {/* LINE-style Chat Canvas */}
        <div
          ref={chatScrollRef}
          className="flex-1 min-h-0 overflow-y-auto bg-[#EBF1F6] dark:bg-[#171316] px-3 sm:px-4 py-4 space-y-4"
        >
          {groupedMessages.length === 0 ? (
            <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center text-[#7E6B74] dark:text-[#A48E96]">
              <MessageCircle className="w-9 h-9 mb-2 opacity-35" />
              <p className="text-sm font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                まだ連絡の記録はありません
              </p>
              <p className="mt-1 text-xs">
                {isStaffView
                  ? '下の入力欄または「連絡を記録」からやり取りを追加できます。'
                  : 'アトリエとの連絡履歴がここに表示されます。'}
              </p>
            </div>
          ) : (
            groupedMessages.map((group) => (
              <div key={group.dateKey} className="space-y-3">
                {/* Date Divider */}
                <div className="flex justify-center">
                  <span className="rounded-full bg-[#3A2930]/12 dark:bg-[#FFFFFF]/12 px-3 py-0.5 text-[11px] font-medium text-[#4D3B43] dark:text-[#DFCFD5]">
                    {group.label}
                  </span>
                </div>

                {/* Chat Messages */}
                {group.items.map((item) => {
                  const methodMeta = getMethodMeta(item.method);
                  const MethodIcon = methodMeta.Icon;
                  const direction = normalizeDirectionValue(item.direction, item.senderName);
                  const dirMeta = getDirectionMeta(direction);
                  const DirIcon = dirMeta.Icon;
                  const isCentered = isCenteredContactMethod(item.method);
                  const isOutgoing = direction === '発信';
                  const timeHm = extractTimeHm(item.contactDateTime);
                  const matchedStaff = item.staffName
                    ? staffByName.get(normalizeNameCompare(item.staffName))
                    : undefined;

                  // Centered card for 電話 & 対面
                  if (isCentered) {
                    const isPhone = item.method === '電話';
                    return (
                      <div
                        key={item.contactId}
                        className={`flex justify-center ${item.deleted ? 'opacity-60' : ''}`}
                      >
                        <div
                          role={isStaffView ? 'button' : undefined}
                          tabIndex={isStaffView ? 0 : undefined}
                          onClick={() => isStaffView && openEditModal(item)}
                          onKeyDown={(e) => {
                            if (isStaffView && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              openEditModal(item);
                            }
                          }}
                          className={`w-full max-w-[92%] sm:max-w-[78%] rounded-xl border px-3.5 py-2.5 shadow-xs transition-opacity ${
                            isStaffView ? 'cursor-pointer hover:opacity-92' : ''
                          } ${
                            isPhone
                              ? 'border-[#C5E0F5] bg-[#F5FAFE] dark:border-[#2E506B] dark:bg-[#1A2936]'
                              : 'border-[#F1DBBC] bg-[#FFFBF2] dark:border-[#5C4525] dark:bg-[#2E2316]'
                          }`}
                        >
                          {/* Top Metadata Header */}
                          <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5 border-b border-black/8 dark:border-white/10">
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${dirMeta.badgeClass}`}
                              >
                                <DirIcon className="w-2.5 h-2.5 shrink-0" />
                                <span>{dirMeta.label}</span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${methodMeta.badgeClass}`}
                              >
                                <MethodIcon className="w-2.5 h-2.5 shrink-0" />
                                <span>{methodMeta.label}</span>
                              </span>
                              {item.deleted && (
                                <span className="rounded bg-[#F5EFFB] dark:bg-[#312442] px-1.5 py-0.5 text-[10px] font-semibold text-[#7C58A6] dark:text-[#D1B7F0]">
                                  削除済み
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 text-[10px] font-mono-num text-[#6E6067] dark:text-[#9E8B93]">
                              {timeHm && <span>{timeHm}</span>}
                              {isStaffView && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditModal(item);
                                  }}
                                  title="編集"
                                  aria-label="編集"
                                  className="text-[#8C727D] hover:text-[#B94462] dark:text-[#A48E96] dark:hover:text-[#F29EB2]"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Body Content */}
                          <p className="mt-2 text-sm leading-relaxed text-[#3A2930] dark:text-[#F7EDF0] whitespace-pre-wrap break-words">
                            {item.content}
                          </p>

                          {/* Staff-only Memo */}
                          {isStaffView && item.memo && (
                            <div className="mt-2 pt-1.5 border-t border-black/10 dark:border-white/10 flex items-start gap-1 text-[11px] text-[#5C4A52] dark:text-[#D0BFC6]">
                              <StickyNote className="w-3 h-3 shrink-0 mt-0.5" />
                              <span className="whitespace-pre-wrap break-words">{item.memo}</span>
                            </div>
                          )}

                          {/* Bottom Participants Row (会話の相手 / 対応スタッフ) */}
                          <div className="mt-2 pt-1.5 border-t border-black/8 dark:border-white/10 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#5C4A52] dark:text-[#CBB6BE]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <DriveMedia
                                fileId={currentMember.photoFileId}
                                alt={item.senderName || currentMember.childName}
                                fallbackKind="avatar"
                                className="w-4 h-4 rounded-full shrink-0 border border-white/80 dark:border-[#44343C]"
                              />
                              <span className="truncate">
                                会話の相手: {item.senderName || currentMember.childName}
                              </span>
                            </div>
                            {item.staffName && (
                              <div className="flex items-center gap-1 shrink-0">
                                {matchedStaff?.thumbnailFileId ? (
                                  <DriveMedia
                                    fileId={matchedStaff.thumbnailFileId}
                                    alt={item.staffName}
                                    fallbackKind="avatar"
                                    className="w-4 h-4 rounded-full shrink-0 border border-[#F1D6DF] dark:border-[#54404A]"
                                  />
                                ) : (
                                  <User className="w-3 h-3 shrink-0 opacity-70" />
                                )}
                                <span>対応: {item.staffName}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  // Left (受信) / Right (発信) LINE-style Bubble for LINE, Instagram, メール
                  return (
                    <div
                      key={item.contactId}
                      className={`flex items-start gap-2 ${
                        isOutgoing ? 'justify-end' : 'justify-start'
                      } ${item.deleted ? 'opacity-60' : ''}`}
                    >
                      {/* Left Avatar (受信) */}
                      {!isOutgoing && (
                        <DriveMedia
                          fileId={currentMember.photoFileId}
                          alt={item.senderName || currentMember.childName}
                          fallbackKind="avatar"
                          className="w-8 h-8 rounded-full shrink-0 mt-0.5 border border-white/80 dark:border-[#44343C] shadow-xs"
                        />
                      )}

                      <div
                        className={`flex flex-col max-w-[82%] sm:max-w-[74%] ${
                          isOutgoing ? 'items-end' : 'items-start'
                        }`}
                      >
                        {/* Counterpart / Method / Direction Header above Bubble */}
                        <div
                          className={`flex flex-wrap items-center gap-1.5 mb-1 px-0.5 ${
                            isOutgoing ? 'justify-end' : 'justify-start'
                          }`}
                        >
                          {item.senderName && (
                            <span className="text-[11px] font-semibold text-[#4D3B43] dark:text-[#DFCFD5]">
                              {isOutgoing ? `相手: ${item.senderName}` : item.senderName}
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${dirMeta.badgeClass}`}
                          >
                            <DirIcon className="w-2.5 h-2.5 shrink-0" />
                            <span>{dirMeta.label}</span>
                          </span>
                          <span
                            className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none ${methodMeta.badgeClass}`}
                          >
                            <MethodIcon className="w-2.5 h-2.5 shrink-0" />
                            <span>{methodMeta.label}</span>
                          </span>
                          {item.deleted && (
                            <span className="rounded bg-[#F5EFFB] dark:bg-[#312442] px-1.5 py-0.5 text-[10px] font-semibold text-[#7C58A6] dark:text-[#D1B7F0]">
                              削除済み
                            </span>
                          )}
                        </div>

                        {/* Bubble + Time Row */}
                        <div
                          className={`flex items-end gap-1.5 ${
                            isOutgoing ? 'flex-row-reverse' : 'flex-row'
                          }`}
                        >
                          <div
                            role={isStaffView ? 'button' : undefined}
                            tabIndex={isStaffView ? 0 : undefined}
                            onClick={() => isStaffView && openEditModal(item)}
                            onKeyDown={(e) => {
                              if (isStaffView && (e.key === 'Enter' || e.key === ' ')) {
                                e.preventDefault();
                                openEditModal(item);
                              }
                            }}
                            className={`relative rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-xs transition-opacity ${
                              isStaffView ? 'cursor-pointer hover:opacity-92' : ''
                            } ${
                              isOutgoing
                                ? 'rounded-tr-sm bg-[#CBEFB8] text-[#1F2D1D] dark:bg-[#27492E] dark:text-[#EDF7EC]'
                                : 'rounded-tl-sm bg-[#FFFFFF] text-[#3A2930] dark:bg-[#2A2025] dark:text-[#F7EDF0]'
                            }`}
                          >
                            <p className="whitespace-pre-wrap break-words">{item.content}</p>

                            {/* Staff-only Memo inside bubble footer */}
                            {isStaffView && item.memo && (
                              <div className="mt-2 pt-1.5 border-t border-black/10 dark:border-white/10 flex items-start gap-1 text-[11px] opacity-80">
                                <StickyNote className="w-3 h-3 shrink-0 mt-0.5" />
                                <span className="whitespace-pre-wrap break-words">{item.memo}</span>
                              </div>
                            )}
                          </div>

                          {/* Timestamp beside bubble (LINE style) */}
                          <div className="shrink-0 flex flex-col items-start text-[10px] font-mono-num text-[#6E6067] dark:text-[#9E8B93] leading-tight pb-0.5">
                            {timeHm && <span>{timeHm}</span>}
                            {isStaffView && (
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                title="編集"
                                aria-label="編集"
                                className="mt-0.5 text-[#8C727D] hover:text-[#B94462] dark:text-[#A48E96] dark:hover:text-[#F29EB2]"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Responding Staff Badge */}
                        {item.staffName && (
                          <div
                            className={`mt-1 flex items-center gap-1 text-[11px] text-[#6E5660] dark:text-[#CBB6BE] px-0.5 ${
                              isOutgoing ? 'justify-end' : 'justify-start'
                            }`}
                          >
                            {matchedStaff?.thumbnailFileId ? (
                              <DriveMedia
                                fileId={matchedStaff.thumbnailFileId}
                                alt={item.staffName}
                                fallbackKind="avatar"
                                className="w-4 h-4 rounded-full shrink-0 border border-[#F1D6DF] dark:border-[#54404A]"
                              />
                            ) : (
                              <User className="w-3 h-3 shrink-0 opacity-70" />
                            )}
                            <span>
                              {isOutgoing ? item.staffName : `対応: ${item.staffName}`}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Right Avatar (発信) */}
                      {isOutgoing && (
                        <DriveMedia
                          fileId={matchedStaff?.thumbnailFileId}
                          alt={item.staffName || 'スタッフ'}
                          fallbackKind="avatar"
                          className="w-8 h-8 rounded-full shrink-0 mt-0.5 border border-white/80 dark:border-[#44343C] shadow-xs"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Bottom LINE-style Quick Composer (Staff / Dev only) */}
        {isStaffView && (
          <div className="shrink-0 border-t border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] px-2.5 sm:px-3 py-2 space-y-2">
            {/* Compact Metadata Selector Strip */}
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Direction (受発信) Toggle */}
              <div className="inline-flex items-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#1C1518] p-0.5">
                {CONTACT_DIRECTIONS.map((dir) => {
                  const active = composerDirection === dir;
                  const dMeta = getDirectionMeta(dir);
                  const DIcon = dMeta.Icon;
                  return (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setComposerDirection(dir)}
                      className={`min-h-[24px] inline-flex items-center gap-0.5 rounded px-2 text-[11px] font-semibold transition-colors ${
                        active
                          ? dir === '発信'
                            ? 'bg-[#2E8540] text-white dark:bg-[#3B9A4F]'
                            : 'bg-[#D45D79] text-white dark:bg-[#C85A75]'
                          : 'text-[#7D6670] dark:text-[#A48E96]'
                      }`}
                    >
                      <DIcon className="w-3 h-3 shrink-0" />
                      <span>{dir}</span>
                    </button>
                  );
                })}
              </div>

              {/* Contact Method Selector (right of 受発信) */}
              <div className="flex flex-wrap items-center gap-1">
                {CONTACT_METHODS.map((m) => {
                  const active = composerMethod === m;
                  const meta = getMethodMeta(m);
                  const Icon = meta.Icon;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setComposerMethod(m)}
                      className={`min-h-[28px] inline-flex items-center gap-1 rounded border px-2 text-[11px] font-semibold transition-colors ${
                        active
                          ? meta.badgeClass
                          : 'border-[#EFE0E5] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#1C1518] text-[#7D6670] dark:text-[#A48E96]'
                      }`}
                    >
                      <Icon className="w-3 h-3 shrink-0" />
                      <span>{m}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setComposerExtrasOpen((v) => !v)}
                className={`ml-auto min-h-[28px] inline-flex items-center gap-1 rounded border px-2 text-[11px] font-semibold transition-colors ${
                  composerExtrasOpen
                    ? 'border-[#D45D79] bg-[#FDEBF0] text-[#9E3651] dark:border-[#C85A75] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                    : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#6E5660] dark:text-[#CBB6BE]'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>詳細設定</span>
              </button>
            </div>

            {/* Expandable Counterpart / Staff / DateTime / Memo Row */}
            {composerExtrasOpen && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#1C1518] p-2 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                    会話の相手
                  </label>
                  <input
                    type="text"
                    value={composerSenderName}
                    onChange={(e) => setComposerSenderName(e.target.value)}
                    placeholder="例: 保護者氏名 / お子さま氏名"
                    className="w-full min-h-[32px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2 text-xs"
                  />
                  {senderPresetOptions.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {senderPresetOptions.map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => setComposerSenderName(opt.value)}
                          className="rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-1.5 py-0.5 text-[10px] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div>
                    <label className="block text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                      対応スタッフ
                    </label>
                    <input
                      type="text"
                      list="atelier-contact-staff-list"
                      value={composerStaffName}
                      onChange={(e) => setComposerStaffName(e.target.value)}
                      placeholder="スタッフ名"
                      className="w-full min-h-[32px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                      連絡日時
                    </label>
                    <input
                      type="datetime-local"
                      value={composerDateTime}
                      onChange={(e) => setComposerDateTime(e.target.value)}
                      className="w-full min-h-[32px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2 text-xs font-mono-num"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                    スタッフ用メモ（会員の連絡帳には非表示）
                  </label>
                  <input
                    type="text"
                    value={composerMemo}
                    onChange={(e) => setComposerMemo(e.target.value)}
                    placeholder="引き継ぎ事項など"
                    className="w-full min-h-[32px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2 text-xs"
                  />
                </div>
              </div>
            )}

            {/* Quick Counterpart Indicator + Message Input */}
            <div className="flex items-end gap-2">
              <div className="flex-1 min-w-0">
                {!composerExtrasOpen && (
                  <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[#8C727D] dark:text-[#A48E96]">
                    <button
                      type="button"
                      onClick={() => setComposerExtrasOpen(true)}
                      className="underline underline-offset-2 hover:text-[#B94462] dark:hover:text-[#F29EB2]"
                    >
                      会話の相手: {composerSenderName || '未設定'}
                    </button>
                    <span>・</span>
                    <span>対応: {composerStaffName || defaultStaffName || '未指定'}</span>
                    <span>・</span>
                    <span>
                      {isCenteredContactMethod(composerMethod)
                        ? `${composerMethod}（中央表示）`
                        : composerDirection === '発信'
                          ? '発信（右表示）'
                          : '受信（左表示）'}
                    </span>
                  </div>
                )}
                {isLineOutgoingSend && (
                  <div
                    className={`mb-1 flex items-center gap-1 text-[11px] font-medium ${
                      hasValidLineUserId
                        ? 'text-[#1E7E34] dark:text-[#7CE08E]'
                        : 'text-[#B26A00] dark:text-[#F3BE6A]'
                    }`}
                  >
                    <MessageCircle className="w-3 h-3 shrink-0" />
                    <span>
                      {hasValidLineUserId
                        ? '相手の公式LINEにもメッセージを送信します'
                        : 'LINE_USER_ID未登録（会員一覧で設定するとLINE送信できます）'}
                    </span>
                  </div>
                )}
                <textarea
                  rows={2}
                  value={composerContent}
                  onChange={(e) => setComposerContent(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickSend();
                    }
                  }}
                  placeholder={
                    isLineOutgoingSend
                      ? 'LINEに送信するメッセージを入力...（Ctrl / ⌘ + Enter で送信）'
                      : 'やり取りの内容を入力...（Ctrl / ⌘ + Enter で送信）'
                  }
                  className="w-full resize-none rounded-xl border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#1C1518] px-3 py-2 text-sm text-[#3A2930] dark:text-[#F7EDF0] focus:outline-none focus:border-[#D45D79]"
                />
              </div>
              <button
                type="button"
                disabled={sending || !composerContent.trim()}
                onClick={() => void handleQuickSend()}
                title={isLineOutgoingSend ? 'LINEへ送信して記録' : '記録を送信'}
                aria-label={isLineOutgoingSend ? 'LINEへ送信して記録' : '記録を送信'}
                className={`min-h-[42px] min-w-[42px] mb-0.5 inline-flex items-center justify-center rounded-full text-white disabled:opacity-40 transition-colors shrink-0 ${
                  isLineOutgoingSend && hasValidLineUserId
                    ? 'bg-[#06C755] hover:bg-[#05B34C]'
                    : 'bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85]'
                }`}
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 min-w-0">
      <datalist id="atelier-contact-staff-list">
        {activeStaff.map((st) => (
          <option key={st.staffId} value={st.name} />
        ))}
      </datalist>

      {/* Top Bar (Title + Member Family Switcher OR Staff Dev Deleted Toggle) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="hidden md:block text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
            {isStaffView ? '連絡一覧' : '連絡帳'}
          </h1>
          {!isStaffView && activeMembers.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeMembers.map((m) => {
                const active = normalizeMemberIdMatch(m.memberNo, currentMemberNo);
                return (
                  <button
                    key={m.memberNo}
                    type="button"
                    onClick={() => onSelectMemberNo(m.memberNo)}
                    className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[#D45D79] bg-[#FDEBF0] text-[#9E3651] dark:border-[#C85A75] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                        : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE]'
                    }`}
                  >
                    <DriveMedia
                      fileId={m.photoFileId}
                      alt={m.childName}
                      fallbackKind="avatar"
                      className="w-5 h-5 rounded-full shrink-0"
                    />
                    <span>{m.childName}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          {isDevMode && deletedContactCount > 0 && (
            <button
              type="button"
              onClick={() => setShowDeleted((v) => !v)}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded border px-2.5 text-xs font-semibold whitespace-nowrap ${
                showDeleted
                  ? 'border-[#C9B3E3] bg-[#F5EFFB] text-[#7C58A6] dark:border-[#6A518B] dark:bg-[#312442] dark:text-[#D1B7F0]'
                  : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>
                {showDeleted ? '削除済みを隠す' : `削除済みを表示 (${deletedContactCount}件)`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Main Chat Container */}
      <div className="flex h-[calc(100dvh-11.2rem)] md:h-[calc(100dvh-8.8rem)] min-h-[440px] rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] overflow-hidden shadow-xs">
        {/* Left Conversation List (Staff / Developer only) */}
        {isStaffView && (
          <aside
            className={`${
              mobileChatOpen ? 'hidden md:flex' : 'flex'
            } w-full md:w-80 lg:w-96 shrink-0 flex-col border-r border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] min-h-0`}
          >
            {/* Sticky Search + Method Filter */}
            <div className="shrink-0 p-2.5 border-b border-[#F1D6DF] dark:border-[#44343C] space-y-2 bg-[#FFF7F9] dark:bg-[#221A1E]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8C727D] dark:text-[#A48E96]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="会員名・LINE表示名・連絡内容で検索..."
                  className="w-full min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] pl-8 pr-2.5 text-xs text-[#3A2930] dark:text-[#F7EDF0]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMethodFilter('ALL')}
                  className={`min-h-[26px] rounded border px-2 text-[11px] font-semibold transition-colors ${
                    methodFilter === 'ALL'
                      ? 'border-[#D45D79] bg-[#FDEBF0] text-[#9E3651] dark:border-[#C85A75] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                      : 'border-[#EFE0E5] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#7D6670] dark:text-[#A48E96]'
                  }`}
                >
                  すべて
                </button>
                {CONTACT_METHODS.map((m) => {
                  const active = methodFilter === m;
                  const meta = getMethodMeta(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethodFilter(m)}
                      className={`min-h-[26px] rounded border px-2 text-[11px] font-semibold transition-colors ${
                        active
                          ? meta.badgeClass
                          : 'border-[#EFE0E5] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#7D6670] dark:text-[#A48E96]'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Member Threads List */}
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
              {conversationList.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8C727D] dark:text-[#A48E96]">
                  該当する連絡履歴がありません
                </div>
              ) : (
                conversationList.map(({member, thread, latest}) => {
                  const selected = normalizeMemberIdMatch(member.memberNo, currentMemberNo);
                  const latestMethod = latest ? getMethodMeta(latest.method) : null;
                  return (
                    <button
                      key={member.memberNo}
                      type="button"
                      onClick={() => {
                        setActiveStaffMemberNo(member.memberNo);
                        setMobileChatOpen(true);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-colors ${
                        selected
                          ? 'bg-[#FDEBF0] dark:bg-[#36222A]'
                          : 'hover:bg-[#FFF7F9] dark:hover:bg-[#2E2328]'
                      }`}
                    >
                      <DriveMedia
                        fileId={member.photoFileId}
                        alt={member.childName}
                        fallbackKind="avatar"
                        className="w-10 h-10 rounded-full shrink-0 border border-[#F1D6DF] dark:border-[#44343C]"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                              {member.childName}
                            </span>
                            <span className="font-mono-num text-[10px] text-[#8C727D] dark:text-[#A48E96] shrink-0">
                              #{member.memberNo}
                            </span>
                          </div>
                          {latest && (
                            <span className="font-mono-num text-[10px] text-[#8C727D] dark:text-[#A48E96] shrink-0">
                              {formatCompactListTime(latest.contactDateTime)}
                            </span>
                          )}
                        </div>

                        <div className="mt-0.5 flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 min-w-0">
                            {latest && latestMethod ? (
                              <>
                                <span
                                  className={`shrink-0 rounded border px-1 py-0 text-[9px] font-semibold leading-tight ${
                                    getDirectionMeta(
                                      normalizeDirectionValue(latest.direction, latest.senderName),
                                    ).badgeClass
                                  }`}
                                >
                                  {normalizeDirectionValue(latest.direction, latest.senderName)}
                                </span>
                                <span
                                  className={`shrink-0 rounded border px-1 py-0 text-[9px] font-semibold leading-tight ${latestMethod.badgeClass}`}
                                >
                                  {latestMethod.label}
                                </span>
                                <span className="text-xs text-[#6E5660] dark:text-[#CBB6BE] truncate">
                                  {latest.content}
                                </span>
                              </>
                            ) : (
                              <span className="text-xs text-[#A38A95] dark:text-[#7E6B74] truncate">
                                {member.guardianName
                                  ? `保護者: ${member.guardianName}`
                                  : 'やり取りはまだありません'}
                              </span>
                            )}
                          </div>
                          {thread.length > 0 && (
                            <span className="shrink-0 font-mono-num rounded-full bg-[#D45D79]/15 dark:bg-[#F29EB2]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#B94462] dark:text-[#F29EB2]">
                              {thread.length}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Right Chat Area (Always visible on Member mode; toggled on mobile in Staff mode) */}
        <section
          className={`${
            isStaffView && !mobileChatOpen ? 'hidden md:flex' : 'flex'
          } flex-1 flex-col min-w-0 min-h-0`}
        >
          {renderChatPane()}
        </section>
      </div>

      {/* Add / Edit Contact Record Modal (Staff only) */}
      {isStaffView && editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3"
          data-no-swipe="true"
          onClick={() => !savingModal && setEditing(null)}
        >
          <div
            className="w-full max-w-lg max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-4 py-2.5 bg-[#FFF0F4] dark:bg-[#2E2228]">
              <h2 className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                {editing.contactId ? '連絡記録を編集' : '新しい連絡を記録'}
              </h2>
              <button
                type="button"
                disabled={savingModal}
                onClick={() => setEditing(null)}
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#3A2D33]"
                aria-label="閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
              {/* Member */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                  会員
                </label>
                <select
                  value={editing.memberNo}
                  onChange={(e) => {
                    const nextNo = e.target.value;
                    const m = activeMembers.find((x) => normalizeMemberIdMatch(x.memberNo, nextNo));
                    setEditing((prev) =>
                      prev
                        ? {
                            ...prev,
                            memberNo: nextNo,
                            senderName:
                              !prev.contactId && m
                                ? m.guardianName || m.childName || ''
                                : prev.senderName,
                          }
                        : prev,
                    );
                  }}
                  className="w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                >
                  {activeMembers.map((m) => (
                    <option key={m.memberNo} value={m.memberNo}>
                      #{m.memberNo} {m.childName}
                      {m.guardianName ? `（${m.guardianName}）` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Contact DateTime */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                  連絡日時
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="datetime-local"
                    value={editing.contactDateTimeInput}
                    onChange={(e) =>
                      setEditing({...editing, contactDateTimeInput: e.target.value})
                    }
                    className="flex-1 min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        ...editing,
                        contactDateTimeInput: getCurrentLocalDateTimeInput(),
                      })
                    }
                    className="min-h-[38px] inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-xs font-semibold text-[#6E5660] dark:text-[#CBB6BE]"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>現在</span>
                  </button>
                </div>
              </div>

              {/* Direction (受発信) */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                  受発信
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {CONTACT_DIRECTIONS.map((dir) => {
                    const active = editing.direction === dir;
                    const dMeta = getDirectionMeta(dir);
                    const DIcon = dMeta.Icon;
                    return (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => setEditing({...editing, direction: dir})}
                        className={`min-h-[34px] inline-flex items-center gap-1.5 rounded border px-3 text-xs font-semibold transition-colors ${
                          active
                            ? dMeta.badgeClass
                            : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#6E5660] dark:text-[#CBB6BE]'
                        }`}
                      >
                        <DIcon className="w-3.5 h-3.5" />
                        <span>{dir}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                  受信は左側・発信は右側に表示されます（電話・対面は中央表示）
                </p>
              </div>

              {/* Contact Method (below 受発信) */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                  連絡方法
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {CONTACT_METHODS.map((m) => {
                    const active = editing.method === m;
                    const meta = getMethodMeta(m);
                    const Icon = meta.Icon;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setEditing({...editing, method: m})}
                        className={`min-h-[34px] inline-flex items-center gap-1.5 rounded border px-3 text-xs font-semibold transition-colors ${
                          active
                            ? meta.badgeClass
                            : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#6E5660] dark:text-[#CBB6BE]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{m}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Counterpart Name (会話の相手) */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                  会話の相手
                </label>
                <input
                  type="text"
                  value={editing.senderName}
                  onChange={(e) => setEditing({...editing, senderName: e.target.value})}
                  placeholder="例: 保護者氏名 / お子さま氏名"
                  className="w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                />
                {editingTargetMember && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {editingTargetMember.guardianName && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({...editing, senderName: editingTargetMember.guardianName})
                        }
                        className="rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 py-0.5 text-[11px] text-[#6E5660] dark:text-[#CBB6BE]"
                      >
                        保護者: {editingTargetMember.guardianName}
                      </button>
                    )}
                    {editingTargetMember.childName && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({...editing, senderName: editingTargetMember.childName})
                        }
                        className="rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 py-0.5 text-[11px] text-[#6E5660] dark:text-[#CBB6BE]"
                      >
                        本人: {editingTargetMember.childName}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Staff Name */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                  対応スタッフ
                </label>
                <input
                  type="text"
                  list="atelier-contact-staff-list"
                  value={editing.staffName}
                  onChange={(e) => setEditing({...editing, staffName: e.target.value})}
                  placeholder="対応したスタッフ名"
                  className="w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                />
                {activeStaff.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {activeStaff.map((st) => {
                      const active = normalizeNameCompare(editing.staffName) === normalizeNameCompare(st.name);
                      return (
                        <button
                          key={st.staffId}
                          type="button"
                          onClick={() => setEditing({...editing, staffName: st.name})}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-[#D45D79] bg-[#FDEBF0] text-[#9E3651] dark:border-[#C85A75] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                              : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#6E5660] dark:text-[#CBB6BE]'
                          }`}
                        >
                          {st.thumbnailFileId && (
                            <DriveMedia
                              fileId={st.thumbnailFileId}
                              alt={st.name}
                              fallbackKind="avatar"
                              className="w-4 h-4 rounded-full shrink-0"
                            />
                          )}
                          <span>{st.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Content */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                  内容
                </label>
                <textarea
                  rows={4}
                  required
                  value={editing.content}
                  onChange={(e) => setEditing({...editing, content: e.target.value})}
                  placeholder="連絡の内容を入力"
                  className="w-full rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] p-2.5 text-sm"
                />
              </div>

              {/* Memo */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] mb-1">
                  メモ（管理スタッフ用・会員には非表示）
                </label>
                <textarea
                  rows={2}
                  value={editing.memo}
                  onChange={(e) => setEditing({...editing, memo: e.target.value})}
                  placeholder="社内共有メモや対応状況など"
                  className="w-full rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] p-2.5 text-sm"
                />
              </div>

              {/* Action Footer */}
              <div className="pt-2 border-t border-[#F1D6DF] dark:border-[#44343C] flex flex-wrap items-center justify-between gap-2">
                {editing.contactId ? (
                  editing.deleted ? (
                    isDevMode ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleDeleted(
                            {
                              contactId: editing.contactId,
                              memberNo: editing.memberNo,
                              contactDateTime: fromInputDateTime(editing.contactDateTimeInput),
                              method: editing.method,
                              direction: editing.direction,
                              senderName: editing.senderName,
                              staffName: editing.staffName,
                              content: editing.content,
                              memo: editing.memo,
                              deleted: true,
                            },
                            false,
                          )
                        }
                        className="min-h-[36px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-3 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>復元する</span>
                      </button>
                    ) : (
                      <span />
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleDeleted(
                          {
                            contactId: editing.contactId,
                            memberNo: editing.memberNo,
                            contactDateTime: fromInputDateTime(editing.contactDateTimeInput),
                            method: editing.method,
                            direction: editing.direction,
                            senderName: editing.senderName,
                            staffName: editing.staffName,
                            content: editing.content,
                            memo: editing.memo,
                            deleted: false,
                          },
                          true,
                        )
                      }
                      className="min-h-[36px] inline-flex items-center gap-1 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-3 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>削除</span>
                    </button>
                  )
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={savingModal}
                    onClick={() => setEditing(null)}
                    className="min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-3 text-xs font-semibold text-[#6E5660] dark:text-[#CBB6BE]"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    disabled={savingModal}
                    className="min-h-[36px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-4 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {savingModal ? '保存中...' : '保存する'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
