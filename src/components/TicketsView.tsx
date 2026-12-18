import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Eye,
  Loader2,
  MessageCircle,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  Ticket,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  addPaymentRecord,
  addTicketRecord,
  importFreeeDeposits,
  previewFreeeDeposits,
  savePaymentRecord,
  saveTicketRecord,
  setRecordDeleted,
} from '../services/apiClient';
import {
  type ConfirmationRequest,
  type FreeeDepositCandidate,
  type FreeeImportSelectionItem,
  type FreeePreviewResult,
  type MemberProfile,
  type PaymentMethod,
  type PaymentRecord,
  type TicketMasterRecord,
  type TicketRecord,
  type TicketType,
  type ViewRole,
} from '../types/atelier';
import {
  DEFAULT_TICKET_MASTERS,
  PAYMENT_METHOD_OPTIONS,
  calculateMemberDepositBalance,
  computeTicketExpiryDate,
  findTicketMasterByName,
  formatDateListMdW,
  formatDateMdW,
  normalizeMemberIdMatch,
  toHalfWidthKatakana,
} from '../utils/memberUtils';

interface TicketsViewProps {
  viewMode: 'payments' | 'tickets';
  role: ViewRole;
  isDeveloper?: boolean;
  actorName?: string;
  members: MemberProfile[];
  tickets: TicketRecord[];
  payments: PaymentRecord[];
  ticketMasters: TicketMasterRecord[];
  selectedMemberNo: string;
  onSelectMemberNo?: (memberNo: string) => void;
  gasConfigured: boolean;
  onRefresh: () => Promise<void>;
  requestConfirm: (req: ConfirmationRequest) => void;
  onNotify: (msg: string) => void;
}

interface PaymentDraft {
  recordId: string;
  memberNo: string;
  date: string;
  type: '入金' | '返金';
  paymentMethod: PaymentMethod;
  payerName: string;
  amount: string;
  memo: string;
  deleted?: boolean;
}

interface TicketDraft {
  ticketId: string;
  memberNo: string;
  ticketType: TicketType;
  expiresAt: string;
  remainingCount: number;
  price: number;
  usedDatesText: string;
  memo: string;
  linkedPaymentTag?: string;
  deleted?: boolean;
}

export const TicketsView: React.FC<TicketsViewProps> = ({
  viewMode,
  role,
  actorName = 'スタッフ',
  members,
  tickets,
  payments,
  ticketMasters,
  selectedMemberNo,
  onSelectMemberNo,
  gasConfigured,
  onRefresh,
  requestConfirm,
  onNotify,
}) => {
  const isDevMode = role === 'developer';
  const [showDeleted, setShowDeleted] = useState(false);
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentSortKey, setPaymentSortKey] = useState<'date' | 'payerName' | 'memberFurigana'>('date');
  const [paymentSortDir, setPaymentSortDir] = useState<'asc' | 'desc'>('desc');
  const [editingPayment, setEditingPayment] = useState<PaymentDraft | null>(null);
  const [editingTicket, setEditingTicket] = useState<TicketDraft | null>(null);
  const [viewingPaymentId, setViewingPaymentId] = useState<string | null>(null);
  const [purchaseTargetMemberNo, setPurchaseTargetMemberNo] = useState<string>('');
  const [purchaseTicketQty, setPurchaseTicketQty] = useState<Record<string, number>>({});
  const [purchaseMemo, setPurchaseMemo] = useState<string>('');
  const [linkingMemberNo, setLinkingMemberNo] = useState<string>('');
  const [linkingMemberSaving, setLinkingMemberSaving] = useState<boolean>(false);

  // freee 選択取込モーダル用 state
  const [freeeModalOpen, setFreeeModalOpen] = useState<boolean>(false);
  const [freeeLoading, setFreeeLoading] = useState<boolean>(false);
  const [freeeImporting, setFreeeImporting] = useState<boolean>(false);
  const [freeeError, setFreeeError] = useState<string | null>(null);
  const [freeeNeedsGasUpdate, setFreeeNeedsGasUpdate] = useState<boolean>(false);
  const [freeePreview, setFreeePreview] = useState<FreeePreviewResult | null>(null);
  const [freeeSelectedIds, setFreeeSelectedIds] = useState<Record<string, boolean>>({});
  const [freeeMemberOverrides, setFreeeMemberOverrides] = useState<Record<string, string>>({});
  const [freeeShowImported, setFreeeShowImported] = useState<boolean>(false);

  const activeMembers = useMemo(() => members.filter((m) => !m.deleted), [members]);
  const sortedActiveMembers = useMemo(
    () =>
      [...activeMembers].sort((a, b) =>
        (a.furigana || a.childName || '').localeCompare(b.furigana || b.childName || '', 'ja'),
      ),
    [activeMembers],
  );

  const masterList = useMemo(
    () => (ticketMasters.length > 0 ? ticketMasters : DEFAULT_TICKET_MASTERS),
    [ticketMasters],
  );
  const activeTicketMasters = useMemo(
    () => masterList.filter((t) => !t.deleted),
    [masterList],
  );

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.memberNo, m.childName);
    }
    return map;
  }, [members]);

  const resolveMemberProfile = (memberNo: string): MemberProfile | undefined => {
    return (
      members.find((m) => m.memberNo === memberNo) ||
      members.find((m) => normalizeMemberIdMatch(m.memberNo, memberNo))
    );
  };

  const resolveMemberName = (memberNo: string) => {
    const exact = memberNameMap.get(memberNo);
    if (exact) return exact;
    const found = members.find((m) => normalizeMemberIdMatch(m.memberNo, memberNo));
    return found ? found.childName : memberNo;
  };

  const memberBalances = useMemo(() => {
    return activeMembers.map((m) => {
      const mTickets = tickets.filter(
        (t) => normalizeMemberIdMatch(t.memberNo, m.memberNo) && !t.deleted,
      );
      const total = mTickets.reduce((s, t) => s + Math.max(0, t.remainingCount), 0);
      const deposit = calculateMemberDepositBalance(m.memberNo, payments, tickets);
      return {member: m, total, tickets: mTickets, depositBalance: deposit.balance};
    });
  }, [activeMembers, tickets, payments]);

  const activeMember = useMemo(
    () =>
      activeMembers.find((m) => normalizeMemberIdMatch(m.memberNo, selectedMemberNo)) ||
      activeMembers[0] ||
      null,
    [activeMembers, selectedMemberNo],
  );

  const deletedPaymentsCount = useMemo(
    () => payments.filter((p) => Boolean(p.deleted)).length,
    [payments],
  );
  const deletedTicketsCount = useMemo(
    () => tickets.filter((t) => Boolean(t.deleted)).length,
    [tickets],
  );
  const currentDeletedCount =
    viewMode === 'payments' ? deletedPaymentsCount : deletedTicketsCount;

  const normalizeKanaSort = (raw: string): string =>
    raw
      .normalize('NFKC')
      .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
      .replace(/[\s\u3000]+/g, '')
      .toLowerCase();

  const normalizeDateSort = (raw: string): string => {
    const s = String(raw || '').trim().replace(/\//g, '-');
    const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return s;
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  };

  const handleSelectPaymentSort = (key: 'date' | 'payerName' | 'memberFurigana') => {
    if (paymentSortKey === key) {
      setPaymentSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setPaymentSortKey(key);
      setPaymentSortDir(key === 'date' ? 'desc' : 'asc');
    }
  };

  const visiblePayments = useMemo(() => {
    const base = isDevMode && showDeleted ? payments : payments.filter((p) => !p.deleted);
    const tokens = paymentSearch
      .trim()
      .split(/[\s\u3000]+/)
      .filter(Boolean);
    const filtered =
      tokens.length === 0
        ? base
        : base.filter((p) => {
            const mem = resolveMemberProfile(p.memberNo);
            const rawFields = [
              p.date,
              formatDateMdW(p.date),
              p.payerName,
              p.memberNo,
              mem?.childName || '',
              mem?.furigana || '',
              mem?.guardianName || '',
              p.paymentMethod,
              p.type,
              String(p.amount ?? ''),
              Number(p.amount || 0).toLocaleString(),
              p.memo,
            ].join(' ');
            const rawLower = rawFields.toLowerCase();
            const kanaNorm = normalizeKanaSort(rawFields);
            return tokens.every((tok) => {
              const tLower = tok.toLowerCase();
              const tKana = normalizeKanaSort(tok);
              return rawLower.includes(tLower) || (tKana.length > 0 && kanaNorm.includes(tKana));
            });
          });
    const dir = paymentSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const dateA = normalizeDateSort(a.date);
      const dateB = normalizeDateSort(b.date);

      if (paymentSortKey === 'date') {
        if (dateA !== dateB) {
          if (!dateA) return 1;
          if (!dateB) return -1;
          return dateA.localeCompare(dateB) * dir;
        }
        return String(b.recordId || '').localeCompare(String(a.recordId || ''));
      }

      if (paymentSortKey === 'payerName') {
        const payerA = normalizeKanaSort(a.payerName || '');
        const payerB = normalizeKanaSort(b.payerName || '');
        if (!payerA && payerB) return 1;
        if (payerA && !payerB) return -1;
        if (payerA !== payerB) {
          return payerA.localeCompare(payerB, 'ja') * dir;
        }
        return dateB.localeCompare(dateA);
      }

      const memA = resolveMemberProfile(a.memberNo);
      const memB = resolveMemberProfile(b.memberNo);
      const kanaA = normalizeKanaSort(memA?.furigana || memA?.childName || a.memberNo || '');
      const kanaB = normalizeKanaSort(memB?.furigana || memB?.childName || b.memberNo || '');
      if (!kanaA && kanaB) return 1;
      if (kanaA && !kanaB) return -1;
      if (kanaA !== kanaB) {
        return kanaA.localeCompare(kanaB, 'ja') * dir;
      }
      return dateB.localeCompare(dateA);
    });
  }, [payments, members, isDevMode, showDeleted, paymentSearch, paymentSortKey, paymentSortDir]);

  const visibleTickets = useMemo(
    () => (isDevMode && showDeleted ? tickets : tickets.filter((t) => !t.deleted)),
    [tickets, isDevMode, showDeleted],
  );

  const PAYMENT_TAG_RE = /\s*\[入金ID:([^\]]+)\]/;
  const extractPaymentIdFromMemo = (memo: string): string => {
    const m = String(memo || '').match(PAYMENT_TAG_RE);
    return m ? m[1].trim() : '';
  };
  const formatTicketMemoDisplay = (memo: string): string =>
    String(memo || '').replace(PAYMENT_TAG_RE, '').trim();

  const ticketsByPaymentId = useMemo(() => {
    const map = new Map<string, TicketRecord[]>();
    const pushTicket = (paymentId: string, t: TicketRecord) => {
      const list = map.get(paymentId);
      if (list) list.push(t);
      else map.set(paymentId, [t]);
    };

    const activeTicketList = tickets.filter((t) => !t.deleted);
    const untagged: TicketRecord[] = [];
    for (const t of activeTicketList) {
      const taggedPaymentId = extractPaymentIdFromMemo(t.memo);
      if (taggedPaymentId) {
        pushTicket(taggedPaymentId, t);
      } else {
        untagged.push(t);
      }
    }

    if (untagged.length > 0) {
      for (const t of untagged) {
        if (!t.memo || !t.memo.includes('入金分')) continue;
        const matchedPayment = payments.find(
          (p) =>
            !p.deleted &&
            p.date &&
            normalizeMemberIdMatch(p.memberNo, t.memberNo) &&
            t.memo.includes(`${formatDateMdW(p.date)} 入金分`),
        );
        if (matchedPayment) {
          pushTicket(matchedPayment.recordId, t);
        }
      }
    }
    return map;
  }, [tickets, payments]);

  const summarizeLinkedTickets = (payment: PaymentRecord) => {
    const linked = ticketsByPaymentId.get(payment.recordId) || [];
    if (linked.length === 0) return [];
    const grouped = new Map<string, {label: string; count: number}>();
    for (const t of linked) {
      const sameMember =
        !payment.memberNo || normalizeMemberIdMatch(t.memberNo, payment.memberNo);
      const baseLabel = sameMember
        ? String(t.ticketType)
        : `${resolveMemberName(t.memberNo)}: ${t.ticketType}`;
      const key = `${t.memberNo}|${t.ticketType}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        grouped.set(key, {label: baseLabel, count: 1});
      }
    }
    return Array.from(grouped.entries()).map(([key, info]) => ({
      key,
      label: info.count > 1 ? `${info.label} ×${info.count}` : info.label,
    }));
  };

  const buildLinkedTicketQty = (paymentId: string, memberNo: string): Record<string, number> => {
    const linked = ticketsByPaymentId.get(paymentId) || [];
    const counts: Record<string, number> = {};
    for (const t of linked) {
      if (memberNo && !normalizeMemberIdMatch(t.memberNo, memberNo)) continue;
      const key = String(t.ticketType);
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  };

  const openTicketEditModal = (t: TicketRecord) => {
    const taggedId = extractPaymentIdFromMemo(t.memo);
    setEditingTicket({
      ticketId: t.ticketId,
      memberNo: t.memberNo,
      ticketType: t.ticketType,
      expiresAt: t.expiresAt,
      remainingCount: t.remainingCount,
      price: t.price ?? 0,
      usedDatesText: t.usedDates.join(', '),
      memo: formatTicketMemoDisplay(t.memo),
      linkedPaymentTag: taggedId ? `[入金ID:${taggedId}]` : '',
      deleted: t.deleted,
    });
  };

  const openPaymentDetail = (p: PaymentRecord) => {
    const linked = ticketsByPaymentId.get(p.recordId) || [];
    const initialTarget = linked[0]?.memberNo || p.memberNo || '';
    setViewingPaymentId(p.recordId);
    setPurchaseTargetMemberNo(initialTarget);
    setPurchaseTicketQty(buildLinkedTicketQty(p.recordId, initialTarget));
    setPurchaseMemo('');
    setLinkingMemberNo(p.memberNo || '');
  };

  const handleLinkPaymentMember = async (payment: PaymentRecord) => {
    if (!linkingMemberNo) {
      onNotify('紐づける会員を選択してください');
      return;
    }
    setLinkingMemberSaving(true);
    try {
      const cleanedMemo = String(payment.memo || '')
        .replace(/（会員未紐づけ）/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      await savePaymentRecord({
        recordId: payment.recordId,
        memberNo: linkingMemberNo,
        date: payment.date,
        type: payment.type,
        paymentMethod: payment.paymentMethod || '銀行振込',
        payerName: payment.payerName || '',
        amount: payment.amount,
        memo: cleanedMemo,
        actor: actorName,
      });
      setPurchaseTargetMemberNo(linkingMemberNo);
      setPurchaseTicketQty(buildLinkedTicketQty(payment.recordId, linkingMemberNo));
      await onRefresh();
      const memberLabel = resolveMemberName(linkingMemberNo);
      onNotify(
        `${memberLabel}さまに紐づけました（次回以降の同じ振込名も自動で一致します）`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '会員の紐づけに失敗しました');
    } finally {
      setLinkingMemberSaving(false);
    }
  };

  const viewingPayment = useMemo(
    () => (viewingPaymentId ? payments.find((p) => p.recordId === viewingPaymentId) || null : null),
    [viewingPaymentId, payments],
  );

  const toggleTicketSelection = (masterName: string) => {
    setPurchaseTicketQty((prev) => {
      const current = prev[masterName] || 0;
      const next = {...prev};
      if (current > 0) {
        delete next[masterName];
      } else {
        next[masterName] = 1;
      }
      return next;
    });
  };

  const adjustTicketQty = (masterName: string, delta: number) => {
    setPurchaseTicketQty((prev) => {
      const nextVal = Math.max(0, (prev[masterName] || 0) + delta);
      const next = {...prev};
      if (nextVal <= 0) {
        delete next[masterName];
      } else {
        next[masterName] = nextVal;
      }
      return next;
    });
  };

  const computePaymentTicketChanges = (paymentId: string, targetNo: string) => {
    const existingForTarget = (ticketsByPaymentId.get(paymentId) || []).filter((t) =>
      targetNo ? normalizeMemberIdMatch(t.memberNo, targetNo) : false,
    );
    const toAdd: Array<{master: TicketMasterRecord; qty: number}> = [];
    const toRemove: TicketRecord[] = [];
    let existingManagedTotal = 0;

    for (const tm of activeTicketMasters) {
      const matchingExisting = existingForTarget.filter((t) => String(t.ticketType) === tm.name);
      for (const t of matchingExisting) {
        existingManagedTotal += Number(t.price ?? tm.price) || 0;
      }
      const desired = purchaseTicketQty[tm.name] || 0;
      const diff = desired - matchingExisting.length;
      if (diff > 0) {
        toAdd.push({master: tm, qty: diff});
      } else if (diff < 0) {
        // Remove unused tickets first so used tickets are preserved whenever possible
        const sortedForRemoval = [...matchingExisting].sort(
          (a, b) => (a.usedDates?.length || 0) - (b.usedDates?.length || 0),
        );
        toRemove.push(...sortedForRemoval.slice(0, Math.abs(diff)));
      }
    }

    const addCount = toAdd.reduce((s, x) => s + x.qty, 0);
    const removeCount = toRemove.length;
    return {
      existingForTarget,
      existingManagedTotal,
      toAdd,
      toRemove,
      addCount,
      removeCount,
      hasChanges: addCount > 0 || removeCount > 0,
    };
  };

  const handlePurchaseSelectedTickets = (payment: PaymentRecord) => {
    const targetNo = purchaseTargetMemberNo || payment.memberNo;
    if (!targetNo) {
      onNotify('対象会員を選択してください');
      return;
    }

    const {existingForTarget, toAdd, toRemove, addCount, removeCount, hasChanges} =
      computePaymentTicketChanges(payment.recordId, targetNo);

    if (!hasChanges) {
      onNotify(
        existingForTarget.length > 0
          ? 'チケットの変更はありません'
          : '購入するチケットを選択してください',
      );
      return;
    }

    const isModify = existingForTarget.length > 0;
    const addPrice = toAdd.reduce((s, x) => s + x.master.price * x.qty, 0);
    const removePrice = toRemove.reduce((s, t) => s + (Number(t.price) || 0), 0);
    const deltaPrice = addPrice - removePrice;
    const memberObj = resolveMemberProfile(targetNo);
    const memberLabel = resolveMemberName(targetNo);
    const curDeposit = calculateMemberDepositBalance(targetNo, payments, tickets);
    const afterBal = curDeposit.balance - deltaPrice;

    const addSummary = toAdd
      .map((x) => (x.qty > 1 ? `${x.master.name} ×${x.qty}` : x.master.name))
      .join('、');
    const removeSummary = (() => {
      const grouped = new Map<string, number>();
      for (const t of toRemove) {
        const k = String(t.ticketType);
        grouped.set(k, (grouped.get(k) || 0) + 1);
      }
      return Array.from(grouped.entries())
        .map(([name, cnt]) => (cnt > 1 ? `${name} ×${cnt}` : name))
        .join('、');
    })();

    const balanceNote =
      afterBal < 0
        ? `（反映後の入金残高: -¥${Math.abs(afterBal).toLocaleString()}）`
        : `（反映後の入金残高: ¥${afterBal.toLocaleString()}）`;
    const usedWarning = toRemove.some((t) => (t.usedDates?.length || 0) > 0)
      ? ' ※使用履歴があるチケットも取り消し対象に含まれます。'
      : '';

    const baseDate = payment.date || new Date().toISOString().slice(0, 10);
    const defaultMemo = `${formatDateMdW(baseDate)} 入金分`;
    const visibleMemo = purchaseMemo.trim()
      ? `${defaultMemo} / ${purchaseMemo.trim()}`
      : defaultMemo;
    const finalMemo = payment.recordId
      ? `${visibleMemo} [入金ID:${payment.recordId}]`
      : visibleMemo;

    const title = isModify
      ? 'チケットの購入内容を変更しますか？'
      : `選択したチケット（${addCount}件）を購入しますか？`;

    const detailParts: string[] = [];
    if (addCount > 0) detailParts.push(`追加: 「${addSummary}」（+¥${addPrice.toLocaleString()}）`);
    if (removeCount > 0) {
      detailParts.push(`取消: 「${removeSummary}」（-¥${removePrice.toLocaleString()}）`);
    }
    const description = isModify
      ? `${memberLabel}さまのチケットを変更します（${detailParts.join(' / ')}）。${balanceNote}${usedWarning}`
      : `${memberLabel}さまへ「${addSummary}」（合計 ¥${addPrice.toLocaleString()}）を発行します。${balanceNote}`;

    requestConfirm({
      title,
      description,
      confirmLabel: isModify ? '変更を反映する' : `${addCount}件を購入する`,
      destructive: removeCount > 0 && addCount === 0,
      onConfirm: async () => {
        for (const t of toRemove) {
          await setRecordDeleted({
            entity: 'ticket',
            id: t.ticketId,
            deleted: true,
            actor: actorName,
          });
        }
        for (const {master, qty} of toAdd) {
          const expiresAt = computeTicketExpiryDate(
            master.validityRule,
            baseDate,
            memberObj?.firstBookingDate,
          );
          for (let i = 0; i < qty; i += 1) {
            await addTicketRecord({
              memberNo: targetNo,
              ticketType: master.name as TicketType,
              expiresAt,
              remainingCount: master.usableCount,
              price: master.price,
              memo: finalMemo,
              actor: actorName,
            });
          }
        }
        setPurchaseTicketQty({});
        setPurchaseMemo('');
        setViewingPaymentId(null);
        await onRefresh();
        onNotify(
          isModify
            ? `${memberLabel}さまの購入チケットを変更しました`
            : `${memberLabel}さまのチケットを${addCount}件購入（発行）しました`,
        );
      },
    });
  };

  const openNewTicketModal = (targetMemberNo?: string) => {
    const memberNo = targetMemberNo || activeMembers[0]?.memberNo || '';
    const memberObj = activeMembers.find((m) => normalizeMemberIdMatch(m.memberNo, memberNo));
    const defaultMaster =
      findTicketMasterByName('5回チケット', activeTicketMasters) ||
      activeTicketMasters[0] ||
      DEFAULT_TICKET_MASTERS[2];
    const today = new Date().toISOString().slice(0, 10);
    setEditingTicket({
      ticketId: '',
      memberNo,
      ticketType: defaultMaster.name as TicketType,
      expiresAt: computeTicketExpiryDate(
        defaultMaster.validityRule,
        today,
        memberObj?.firstBookingDate,
      ),
      remainingCount: defaultMaster.usableCount,
      price: defaultMaster.price,
      usedDatesText: '',
      memo: '',
    });
  };

  const formatFreeeErrorMessage = (res: {
    status?: number;
    message?: string;
    needsGasUpdate?: boolean;
  }): string => {
    if (res.needsGasUpdate) {
      return 'GASコードが旧バージョンのため、明細の選択取得に対応していません。';
    }
    if (res.message?.includes('not configured')) {
      return 'freee未設定: GASのスクリプトプロパティに FREEE_CLIENT_ID / FREEE_CLIENT_SECRET / FREEE_REFRESH_TOKEN を設定してください';
    }
    if (res.status === 403 || res.message?.includes('事業所') || res.message?.includes('権限')) {
      return `freee権限エラー: ${res.message || 'HTTP 403'}。FREEE_COMPANY_ID、またはfreeeアプリの権限設定（明細の参照）を確認してください`;
    }
    if (res.status === 401 || res.message?.includes('token refresh failed')) {
      return `freee認証エラー: トークンの更新に失敗しました（${res.message || 'HTTP 401'}）。freeeのリフレッシュトークンを再設定してください`;
    }
    return `freee同期エラー: ${res.message || (res.status ? `HTTP ${res.status}` : '設定またはログを確認してください')}`;
  };

  const isExcludedFreeeDeposit = (raw: string): boolean => {
    const s = String(raw || '').trim();
    if (!s) return false;
    const half = toHalfWidthKatakana(s).trim();
    const upper = half
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .toUpperCase();
    if (upper.startsWith('ATM')) return true;
    const compact = half.replace(/[\s　]+/g, '');
    if (compact.includes('ﾆｼｶﾜﾖｳﾍｲ')) return true;
    return false;
  };

  const loadFreeePreview = async () => {
    setFreeeLoading(true);
    setFreeeError(null);
    setFreeeNeedsGasUpdate(false);
    try {
      const res = await previewFreeeDeposits();
      if (!res.ok) {
        setFreeePreview(null);
        setFreeeNeedsGasUpdate(Boolean(res.needsGasUpdate));
        setFreeeError(formatFreeeErrorMessage(res));
        return;
      }
      const rawItems = Array.isArray(res.items) ? res.items : [];
      const items = rawItems.filter(
        (it) =>
          !isExcludedFreeeDeposit(it.description || '') &&
          !isExcludedFreeeDeposit(it.payerName || ''),
      );
      const memberMap: Record<string, string> = {};
      for (const item of items) {
        memberMap[item.txId] = item.matchedMemberNo || '';
      }
      const alreadyImportedCount = items.filter((it) => it.alreadyImported).length;
      setFreeePreview({
        ...res,
        items,
        totalFetched: items.length,
        newCount: items.length - alreadyImportedCount,
        alreadyImportedCount,
      });
      setFreeeMemberOverrides(memberMap);
      setFreeeSelectedIds({});
    } catch (err) {
      setFreeePreview(null);
      setFreeeError(err instanceof Error ? err.message : 'freee明細の取得に失敗しました');
    } finally {
      setFreeeLoading(false);
    }
  };

  const handleRunFreeeSync = () => {
    setFreeeModalOpen(true);
    setFreeeShowImported(false);
    void loadFreeePreview();
  };

  const handleImportSelectedFreee = async () => {
    const items = freeePreview?.items || [];
    const targets: FreeeImportSelectionItem[] = items
      .filter((item) => !item.alreadyImported && Boolean(freeeSelectedIds[item.txId]))
      .map((item) => ({
        txId: item.txId,
        date: item.date,
        amount: item.amount,
        payerName: item.payerName || item.description,
        memberNo: freeeMemberOverrides[item.txId] ?? item.matchedMemberNo ?? '',
      }));

    if (targets.length === 0) {
      onNotify('取り込む入金データを選択してください');
      return;
    }

    setFreeeImporting(true);
    setFreeeError(null);
    try {
      const res = await importFreeeDeposits(targets, actorName);
      if (!res.ok) {
        setFreeeNeedsGasUpdate(Boolean(res.needsGasUpdate));
        setFreeeError(formatFreeeErrorMessage(res));
        return;
      }
      await onRefresh();
      const imported = typeof res.imported === 'number' ? res.imported : targets.length;
      const matched = typeof res.matchedCount === 'number' ? res.matchedCount : 0;
      const unmatched = typeof res.unmatchedCount === 'number' ? res.unmatchedCount : 0;
      const breakdown =
        unmatched > 0
          ? `（会員紐づけ ${matched}件 / 会員未紐づけ ${unmatched}件）`
          : matched > 0
            ? `（会員紐づけ ${matched}件）`
            : '';
      setFreeeModalOpen(false);
      onNotify(`freee同期完了: 選択した ${imported}件 を取り込みました${breakdown}`);
    } catch (err) {
      setFreeeError(err instanceof Error ? err.message : 'freee入金の取り込みに失敗しました');
    } finally {
      setFreeeImporting(false);
    }
  };

  const handleSavePayment = () => {
    if (!editingPayment) return;
    if (!editingPayment.memberNo) {
      onNotify('会員を選択してください');
      return;
    }
    if (!editingPayment.amount) {
      onNotify('金額を入力してください');
      return;
    }
    const isEdit = Boolean(editingPayment.recordId);
    const memberLabel = memberNameMap.get(editingPayment.memberNo) || editingPayment.memberNo;
    const normalizedPayer = toHalfWidthKatakana(editingPayment.payerName);
    const extraInfo = [editingPayment.paymentMethod, normalizedPayer].filter(Boolean).join(' / ');
    requestConfirm({
      title: isEdit ? '入金・返金履歴を更新しますか？' : '入金・返金履歴を追加しますか？',
      description: `${memberLabel}さまの ${editingPayment.type} ¥${Number(
        editingPayment.amount,
      ).toLocaleString()}${extraInfo ? `（${extraInfo}）` : ''} を${isEdit ? '更新' : '記録'}します。`,
      confirmLabel: isEdit ? '更新する' : '記録する',
      onConfirm: async () => {
        if (editingPayment.recordId) {
          await savePaymentRecord({
            recordId: editingPayment.recordId,
            memberNo: editingPayment.memberNo,
            date: editingPayment.date,
            type: editingPayment.type,
            paymentMethod: editingPayment.paymentMethod,
            payerName: normalizedPayer,
            amount: Number(editingPayment.amount),
            memo: editingPayment.memo,
            actor: actorName,
          });
        } else {
          await addPaymentRecord({
            memberNo: editingPayment.memberNo,
            date: editingPayment.date,
            type: editingPayment.type,
            paymentMethod: editingPayment.paymentMethod,
            payerName: normalizedPayer,
            amount: Number(editingPayment.amount),
            memo: editingPayment.memo,
            actor: actorName,
          });
        }
        setEditingPayment(null);
        await onRefresh();
        onNotify(isEdit ? '入金・返金履歴を更新しました' : '入金・返金履歴を記録しました');
      },
    });
  };

  const handleTogglePaymentDeleted = (recordId: string, label: string, nextDeleted: boolean) => {
    requestConfirm({
      title: nextDeleted ? 'この入金・返金履歴を削除しますか？' : 'この入金・返金履歴を復元しますか？',
      description: `${label} の削除フラグを${
        nextDeleted ? '有効（非表示）' : '解除（復元）'
      }にします。`,
      confirmLabel: nextDeleted ? '削除する' : '復元する',
      destructive: nextDeleted,
      onConfirm: async () => {
        await setRecordDeleted({
          entity: 'payment',
          id: recordId,
          deleted: nextDeleted,
          actor: actorName,
        });
        setEditingPayment(null);
        if (nextDeleted && !isDevMode) {
          setViewingPaymentId(null);
        }
        await onRefresh();
        onNotify(nextDeleted ? '入金・返金履歴を削除しました' : '入金・返金履歴を復元しました');
      },
    });
  };

  const handleSaveTicket = () => {
    if (!editingTicket) return;
    if (!editingTicket.memberNo) {
      onNotify('会員を選択してください');
      return;
    }
    const isEdit = Boolean(editingTicket.ticketId);
    const memberLabel = resolveMemberName(editingTicket.memberNo);
    const parsedUsedDates = editingTicket.usedDatesText
      .split(/[,、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const ticketPrice = Math.max(0, Number(editingTicket.price) || 0);
    const curDeposit = calculateMemberDepositBalance(
      editingTicket.memberNo,
      payments,
      tickets,
      editingTicket.ticketId || undefined,
    );
    const afterBal = curDeposit.balance - ticketPrice;
    const balanceNote =
      afterBal < 0
        ? `（入金残高が不足するため発行後の残高は -¥${Math.abs(afterBal).toLocaleString()} のマイナス計算となります）`
        : `（発行後の入金残高: ¥${afterBal.toLocaleString()}）`;
    requestConfirm({
      title: isEdit ? '券売記録を更新しますか？' : 'チケットを発行しますか？',
      description: `${memberLabel}さまの「${editingTicket.ticketType}」（残 ${editingTicket.remainingCount}回 / ¥${ticketPrice.toLocaleString()}）を${
        isEdit ? '更新' : '発行'
      }します。${balanceNote}`,
      confirmLabel: isEdit ? '更新する' : '発行する',
      onConfirm: async () => {
        const cleanMemo = editingTicket.memo.trim();
        const savedMemo = editingTicket.linkedPaymentTag
          ? cleanMemo
            ? `${cleanMemo} ${editingTicket.linkedPaymentTag}`
            : editingTicket.linkedPaymentTag
          : cleanMemo;
        if (editingTicket.ticketId) {
          await saveTicketRecord({
            ticketId: editingTicket.ticketId,
            memberNo: editingTicket.memberNo,
            ticketType: editingTicket.ticketType,
            expiresAt: editingTicket.expiresAt,
            remainingCount: editingTicket.remainingCount,
            usedDates: parsedUsedDates,
            price: ticketPrice,
            memo: savedMemo,
            actor: actorName,
          });
        } else {
          await addTicketRecord({
            memberNo: editingTicket.memberNo,
            ticketType: editingTicket.ticketType,
            expiresAt: editingTicket.expiresAt,
            remainingCount: editingTicket.remainingCount,
            price: ticketPrice,
            memo: savedMemo,
            actor: actorName,
          });
        }
        setEditingTicket(null);
        await onRefresh();
        onNotify(isEdit ? '券売記録を更新しました' : 'チケットを発行しました');
      },
    });
  };

  const handleToggleTicketDeleted = (ticketId: string, label: string, nextDeleted: boolean) => {
    requestConfirm({
      title: nextDeleted ? 'この券売記録を削除しますか？' : 'この券売記録を復元しますか？',
      description: `${label} の削除フラグを${
        nextDeleted ? '有効（非表示）' : '解除（復元）'
      }にします。`,
      confirmLabel: nextDeleted ? '削除する' : '復元する',
      destructive: nextDeleted,
      onConfirm: async () => {
        await setRecordDeleted({
          entity: 'ticket',
          id: ticketId,
          deleted: nextDeleted,
          actor: actorName,
        });
        setEditingTicket(null);
        await onRefresh();
        onNotify(nextDeleted ? '券売記録を削除しました' : '券売記録を復元しました');
      },
    });
  };

  if (role === 'member') {
    if (viewMode === 'payments') {
      const myPayments = activeMember
        ? payments.filter(
            (p) => normalizeMemberIdMatch(p.memberNo, activeMember.memberNo) && !p.deleted,
          )
        : [];
      const myDeposit = activeMember
        ? calculateMemberDepositBalance(activeMember.memberNo, payments, tickets)
        : {balance: 0, totalDeposits: 0, totalRefunds: 0, totalTicketSpend: 0};

      return (
        <div className="space-y-3 min-w-0">
          <div
            className={`${
              activeMembers.length > 1 && activeMember && onSelectMemberNo
                ? 'flex'
                : 'hidden md:flex'
            } flex-col gap-2 sm:flex-row sm:items-end sm:justify-between`}
          >
            <div className="hidden md:block">
              <h1 className="text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
                入金履歴
              </h1>
            </div>
            {activeMembers.length > 1 && activeMember && onSelectMemberNo && (
              <select
                value={activeMember.memberNo}
                onChange={(e) => onSelectMemberNo(e.target.value)}
                className="min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2.5 text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0]"
              >
                {activeMembers.map((m) => (
                  <option key={m.memberNo} value={m.memberNo}>
                    {m.childName}（{m.memberNo}）
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5">
            <div className="flex items-baseline justify-between">
              <div>
                <div className="text-xs text-[#8C727D] dark:text-[#A48E96]">
                  {activeMember ? `${activeMember.childName}さまの入金残高` : '入金残高'}
                </div>
                <div
                  className={`mt-0.5 font-mono-num text-2xl font-bold ${
                    myDeposit.balance < 0
                      ? 'text-[#B93A48] dark:text-[#F2909A]'
                      : 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                  }`}
                >
                  {myDeposit.balance < 0 ? '-' : ''}¥{Math.abs(myDeposit.balance).toLocaleString()}
                </div>
              </div>
              <Wallet className="w-6 h-6 text-[#B94462] dark:text-[#F29EB2]" />
            </div>

            <div className="mt-3 divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
              {myPayments.length === 0 ? (
                <p className="py-3 text-xs text-[#8C727D] dark:text-[#A48E96]">
                  入金・返金履歴はまだありません。
                </p>
              ) : (
                myPayments.map((p) => (
                  <div
                    key={p.recordId}
                    className="py-2 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap font-mono-num text-xs text-[#8C727D] dark:text-[#A48E96]">
                        <span>{formatDateMdW(p.date)}</span>
                        {p.paymentMethod && (
                          <span className="font-sans rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#32262C] px-1.5 py-0.5 text-[10px] font-semibold text-[#6E5660] dark:text-[#CBB6BE]">
                            {p.paymentMethod}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#3A2930] dark:text-[#F7EDF0] truncate">
                        {p.payerName ? `${p.payerName} · ` : ''}
                        {p.memo || p.type}
                      </div>
                    </div>
                    <span
                      className={`font-mono-num font-bold whitespace-nowrap ${
                        p.type === '返金'
                          ? 'text-[#B93A48] dark:text-[#F2909A]'
                          : 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                      }`}
                    >
                      {p.type === '返金' ? '-' : '+'}¥{p.amount.toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      );
    }

    const myTickets = activeMember
      ? tickets.filter(
          (t) => normalizeMemberIdMatch(t.memberNo, activeMember.memberNo) && !t.deleted,
        )
      : [];
    const total = myTickets.reduce((s, t) => s + Math.max(0, t.remainingCount), 0);

    return (
      <div className="space-y-3 min-w-0">
        <div
          className={`${
            activeMembers.length > 1 && activeMember && onSelectMemberNo
              ? 'flex'
              : 'hidden md:flex'
          } flex-col gap-2 sm:flex-row sm:items-end sm:justify-between`}
        >
          <div className="hidden md:block">
            <h1 className="text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
              チケット履歴
            </h1>
          </div>
          {activeMembers.length > 1 && activeMember && onSelectMemberNo && (
            <select
              value={activeMember.memberNo}
              onChange={(e) => onSelectMemberNo(e.target.value)}
              className="min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2.5 text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0]"
            >
              {activeMembers.map((m) => (
                <option key={m.memberNo} value={m.memberNo}>
                  {m.childName}（{m.memberNo}）
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5">
          <div className="flex items-baseline justify-between">
            <div>
              <div className="text-xs text-[#8C727D] dark:text-[#A48E96]">
                {activeMember ? `${activeMember.childName}さまの有効残高` : '有効チケット残高'}
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <span className="font-mono-num text-3xl font-bold text-[#B94462] dark:text-[#F29EB2]">
                  {total}
                </span>
                <span className="text-xs text-[#6E5660] dark:text-[#CBB6BE]">回</span>
              </div>
            </div>
            <Ticket className="w-6 h-6 text-[#B94462] dark:text-[#F29EB2]" />
          </div>

          <div className="mt-3 divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
            {myTickets.length === 0 ? (
              <p className="py-3 text-xs text-[#8C727D] dark:text-[#A48E96]">
                保有しているチケット履歴はまだありません。
              </p>
            ) : (
              myTickets.map((t) => (
                <div
                  key={t.ticketId}
                  className="py-2 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                      {t.ticketType}
                      {typeof t.price === 'number' && t.price > 0 && (
                        <span className="ml-1.5 font-mono-num text-xs font-normal text-[#6E5660] dark:text-[#CBB6BE]">
                          ¥{t.price.toLocaleString()}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#8C727D] dark:text-[#A48E96] font-mono-num break-words">
                      有効期限: {t.expiresAt ? formatDateMdW(t.expiresAt) : '設定なし'}
                      {t.usedDates.length > 0 ? ` · 使用日: ${formatDateListMdW(t.usedDates)}` : ''}
                    </div>
                  </div>
                  <span className="font-mono-num font-bold text-[#B94462] dark:text-[#F29EB2] shrink-0">
                    残 {t.remainingCount} 回
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
            <MessageCircle className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2]" />
            <span>公式LINEでの自動案内キーワード</span>
          </div>
          <div className="divide-y divide-[#F7E5EC] dark:divide-[#382B31] text-xs">
            <div className="py-2 flex justify-between gap-3">
              <span className="font-mono-num font-semibold shrink-0">空席確認</span>
              <span className="text-[#6E5660] dark:text-[#CBB6BE]">
                直近の開催スケジュールとチケット残高を自動返信します
              </span>
            </div>
            <div className="py-2 flex justify-between gap-3">
              <span className="font-mono-num font-semibold shrink-0">予約 YYYY-MM-DD</span>
              <span className="text-[#6E5660] dark:text-[#CBB6BE]">
                空席・残高を確認し予約完了またはキャンセル待ちを自動登録します
              </span>
            </div>
            <div className="py-2 flex justify-between gap-3">
              <span className="font-mono-num font-semibold shrink-0">チケット残高</span>
              <span className="text-[#6E5660] dark:text-[#CBB6BE]">
                現在の有効チケット種別と残り回数・有効期限を返信します
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Staff Overview of Payments or Tickets
  return (
    <div className="space-y-3 min-w-0">
      {viewMode === 'payments' ? (
        <>
          {/* Sticky Search + Sort Bar + Developer Deleted Toggle */}
          <div className="sticky top-12 md:top-14 z-20 -mx-2.5 sm:-mx-4 px-2.5 sm:px-4 py-2 bg-[#FFF7F9]/95 dark:bg-[#1C1518]/95 backdrop-blur-sm border-b border-[#F1D6DF]/80 dark:border-[#44343C]/80 space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[#8C727D] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={paymentSearch}
                onChange={(e) => setPaymentSearch(e.target.value)}
                placeholder="会員名・ふりがな・振込名・会員番号・日付・金額・メモで検索..."
                className="w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] pl-9 pr-3 text-sm text-[#3A2930] dark:text-[#F7EDF0]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="flex flex-wrap items-center gap-1"
                role="group"
                aria-label="並べ替え"
              >
                {(
                  [
                    {key: 'date', label: '日付'},
                    {key: 'payerName', label: '振込名'},
                    {key: 'memberFurigana', label: '会員名ふりがな'},
                  ] as const
                ).map((opt) => {
                  const active = paymentSortKey === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleSelectPaymentSort(opt.key)}
                      className={`min-h-[30px] inline-flex items-center gap-1 rounded border px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'border-[#D45D79] bg-[#FDEBF0] text-[#9E3651] dark:border-[#F29EB2] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                          : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active ? (
                        paymentSortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3 shrink-0" />
                        ) : (
                          <ArrowDown className="w-3 h-3 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 shrink-0 opacity-50" />
                      )}
                    </button>
                  );
                })}
              </div>

              {isDevMode && deletedPaymentsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDeleted((v) => !v)}
                  className={`min-h-[30px] inline-flex items-center gap-1 rounded border px-2.5 text-xs font-semibold whitespace-nowrap ${
                    showDeleted
                      ? 'border-[#C9B3E3] bg-[#F5EFFB] text-[#7C58A6] dark:border-[#6A518B] dark:bg-[#312442] dark:text-[#D1B7F0]'
                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {showDeleted ? '削除済みを隠す' : `削除済みを表示 (${deletedPaymentsCount}件)`}
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <h1 className="hidden md:block text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
              入金一覧
            </h1>

            <div className="flex flex-wrap items-center gap-1.5 ml-auto">
              <button
                type="button"
                onClick={handleRunFreeeSync}
                disabled={!gasConfigured}
                title={
                  gasConfigured
                    ? 'GAS経由でfreee入金同期を実行'
                    : 'GAS_WEBAPP_URLをシークレットに設定すると有効になります'
                }
                className="min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2.5 text-xs font-semibold text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] disabled:opacity-45 whitespace-nowrap transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>freeeから取得</span>
              </button>

              <button
                type="button"
                title="新規登録"
                aria-label="新規登録"
                onClick={() =>
                  setEditingPayment({
                    recordId: '',
                    memberNo: activeMembers[0]?.memberNo || '',
                    date: new Date().toISOString().slice(0, 10),
                    type: '入金',
                    paymentMethod: '銀行振込',
                    payerName: '',
                    amount: '',
                    memo: '',
                  })
                }
                className="min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>新規登録</span>
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-end md:justify-between gap-2">
          <div className="hidden md:block">
            <h1 className="text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
              券売一覧
            </h1>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {isDevMode && currentDeletedCount > 0 && (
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
                  {showDeleted ? '削除済みを隠す' : `削除済みを表示 (${currentDeletedCount}件)`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openNewTicketModal()}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-3 text-xs font-semibold text-white whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>チケットを発行</span>
            </button>
          </div>
        </div>
      )}

      {viewMode === 'payments' ? (
        <div className="space-y-3 min-w-0">
          {/* Editable Payments List */}
          <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5">
            {visiblePayments.length === 0 ? (
              <p className="text-xs text-[#8C727D]">
                {paymentSearch.trim()
                  ? '該当する入金が見つかりません'
                  : '入金・返金履歴はまだありません'}
              </p>
            ) : (
              <div className="divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
                {visiblePayments.map((p) => {
                  const linkedTicketSummaries = summarizeLinkedTickets(p);
                  const isUnlinked = !p.memberNo;
                  return (
                    <div
                      key={p.recordId}
                      role="button"
                      tabIndex={0}
                      onClick={() => openPaymentDetail(p)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openPaymentDetail(p);
                        }
                      }}
                      className={`py-2 px-1.5 -mx-1.5 rounded flex items-center justify-between gap-2 text-sm cursor-pointer transition-colors hover:bg-[#FFF7F9] dark:hover:bg-[#31252B] ${
                        p.deleted
                          ? 'opacity-65 bg-[#FDF0F1]/50 dark:bg-[#3A2024]/30'
                          : isUnlinked
                            ? 'bg-[#FFF9EC]/80 dark:bg-[#2F2519]/50'
                            : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-mono-num text-xs text-[#8C727D] dark:text-[#A48E96] flex items-center gap-1.5 flex-wrap">
                          <span>{formatDateMdW(p.date)}</span>
                          <span>·</span>
                          {isUnlinked ? (
                            <span className="font-sans rounded border border-[#EBC683] dark:border-[#7A5D2A] bg-[#FEF3D9] dark:bg-[#3F3118] px-1.5 py-0.5 text-[10px] font-bold text-[#9A630E] dark:text-[#F6CE82]">
                              会員未紐づけ
                            </span>
                          ) : (
                            <span>{memberNameMap.get(p.memberNo) || p.memberNo}</span>
                          )}
                          {p.paymentMethod && (
                            <span className="font-sans rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#32262C] px-1.5 py-0.5 text-[10px] font-semibold text-[#6E5660] dark:text-[#CBB6BE]">
                              {p.paymentMethod}
                            </span>
                          )}
                          {p.deleted && (
                            <span className="font-sans font-semibold text-[#B93A48] dark:text-[#F2909A]">
                              削除済
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-[#3A2930] dark:text-[#F7EDF0] flex items-center gap-1.5 flex-wrap">
                          {p.payerName && (
                            <span className="font-mono-num font-semibold text-[#6E5660] dark:text-[#E2CFD6]">
                              {p.payerName}
                            </span>
                          )}
                          {p.payerName && (p.memo || p.type) && (
                            <span className="text-[#8C727D]">·</span>
                          )}
                          <span className="truncate">{p.memo || p.type}</span>
                        </div>
                        {linkedTicketSummaries.length > 0 && (
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {linkedTicketSummaries.map((item) => (
                              <span
                                key={item.key}
                                className="inline-flex items-center gap-1 rounded border border-[#E8C5D0] dark:border-[#5A3E4A] bg-[#FCEEF2] dark:bg-[#35232B] px-1.5 py-0.5 text-[10px] font-medium text-[#9D3B55] dark:text-[#F4B4C4]"
                              >
                                <Ticket className="w-2.5 h-2.5 shrink-0" />
                                <span>{item.label}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono-num font-bold whitespace-nowrap ${
                            p.type === '返金'
                              ? 'text-[#B93A48] dark:text-[#F2909A]'
                              : 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                          }`}
                        >
                          {p.type === '返金' ? '-' : '+'}¥{p.amount.toLocaleString()}
                        </span>
                        {p.deleted && isDevMode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleTogglePaymentDeleted(
                                p.recordId,
                                `${formatDateMdW(p.date)} ${p.type} ¥${p.amount.toLocaleString()}`,
                                false,
                              );
                            }}
                            className="min-h-[28px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2 text-[11px] font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>復元</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3 min-w-0">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
            {/* Editable Ticket Purchase History */}
            <div className="lg:col-span-7 min-w-0 rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold flex items-center gap-1.5 text-[#3A2930] dark:text-[#F7EDF0]">
                  <Ticket className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2]" />
                  <span>券売一覧</span>
                </h2>
                <button
                  type="button"
                  title="発行"
                  aria-label="発行"
                  onClick={() => openNewTicketModal()}
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#32262C] text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {visibleTickets.length === 0 ? (
                <p className="mt-2.5 text-xs text-[#8C727D]">券売記録はまだありません</p>
              ) : (
                <div className="mt-2.5 divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
                  {visibleTickets.map((t) => (
                    <div
                      key={t.ticketId}
                      className={`py-2 flex items-center justify-between gap-2 text-sm ${
                        t.deleted ? 'opacity-65 bg-[#FDF0F1]/50 dark:bg-[#3A2024]/30 px-1.5 rounded' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                            {resolveMemberName(t.memberNo)}
                          </span>
                          <span className="text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                            · {t.ticketType}
                          </span>
                          {typeof t.price === 'number' && t.price > 0 && (
                            <span className="font-mono-num text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                              ¥{t.price.toLocaleString()}
                            </span>
                          )}
                          {t.deleted && (
                            <span className="text-[11px] font-semibold text-[#B93A48] dark:text-[#F2909A]">
                              削除済
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#8C727D] dark:text-[#A48E96] font-mono-num break-words">
                          有効期限: {t.expiresAt ? formatDateMdW(t.expiresAt) : '未設定'}
                          {t.usedDates.length > 0 ? ` · 使用日: ${formatDateListMdW(t.usedDates)}` : ''}
                          {formatTicketMemoDisplay(t.memo)
                            ? ` · ${formatTicketMemoDisplay(t.memo)}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num font-bold text-[#B94462] dark:text-[#F29EB2] whitespace-nowrap">
                          残 {t.remainingCount} 回
                        </span>
                        {t.deleted ? (
                          isDevMode && (
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleTicketDeleted(
                                  t.ticketId,
                                  `${resolveMemberName(t.memberNo)} ${t.ticketType}`,
                                  false,
                                )
                              }
                              className="min-h-[28px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2 text-[11px] font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>復元</span>
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            title="編集"
                            aria-label="編集"
                            onClick={() => openTicketEditModal(t)}
                            className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Member Ticket & Deposit Balances */}
            <div className="lg:col-span-5 min-w-0 rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <h2 className="text-sm font-bold flex items-center gap-1.5 text-[#3A2930] dark:text-[#F7EDF0]">
                  <Ticket className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2]" />
                  <span>会員別チケット残高</span>
                </h2>
                <span className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                  残高不足でもマイナス発行可
                </span>
              </div>
              {memberBalances.length === 0 ? (
                <p className="mt-2.5 text-xs text-[#8C727D]">会員データがまだありません</p>
              ) : (
                <div className="mt-2.5 divide-y divide-[#F7E5EC] dark:divide-[#382B31] max-h-[600px] overflow-y-auto">
                  {memberBalances.map(({member, total, depositBalance}) => (
                    <div
                      key={member.memberNo}
                      className="py-2 flex items-center justify-between gap-2 text-sm"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                          {member.childName}
                        </span>
                        <span className="ml-2 font-mono-num text-xs text-[#8C727D] dark:text-[#A48E96]">
                          {member.memberNo}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div
                            className={`font-mono-num text-xs font-bold ${
                              total === 0
                                ? 'text-[#B93A48] dark:text-[#F2909A]'
                                : 'text-[#B94462] dark:text-[#F29EB2]'
                            }`}
                          >
                            残 {total} 回
                          </div>
                          <div
                            className={`font-mono-num text-[11px] font-semibold ${
                              depositBalance < 0
                                ? 'text-[#B93A48] dark:text-[#F2909A]'
                                : 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                            }`}
                          >
                            残高 {depositBalance < 0 ? '-' : ''}¥
                            {Math.abs(depositBalance).toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          title="発行"
                          aria-label="発行"
                          onClick={() => openNewTicketModal(member.memberNo)}
                          className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#32262C] text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Payment Detail Modal (with Multi-Ticket Purchase & Change) */}
      {viewingPayment && (() => {
        const targetNo = purchaseTargetMemberNo || viewingPayment.memberNo;
        const targetMember = resolveMemberProfile(targetNo);
        const paymentMember = resolveMemberProfile(viewingPayment.memberNo);
        const depositInfo = calculateMemberDepositBalance(targetNo, payments, tickets);
        const linkedTicketsAll = ticketsByPaymentId.get(viewingPayment.recordId) || [];
        const {
          existingForTarget,
          existingManagedTotal,
          addCount,
          removeCount,
          hasChanges,
        } = computePaymentTicketChanges(viewingPayment.recordId, targetNo);
        const isModifyMode = existingForTarget.length > 0;
        const selectedItems = activeTicketMasters
          .map((tm) => ({master: tm, qty: purchaseTicketQty[tm.name] || 0}))
          .filter((x) => x.qty > 0);
        const selectedCount = selectedItems.reduce((s, x) => s + x.qty, 0);
        const selectedTotal = selectedItems.reduce((s, x) => s + x.master.price * x.qty, 0);
        const deltaTotal = selectedTotal - existingManagedTotal;
        const projectedBalance = depositInfo.balance - deltaTotal;
        const paymentDiff = viewingPayment.amount - selectedTotal;
        const memberTickets = targetNo
          ? tickets.filter((t) => normalizeMemberIdMatch(t.memberNo, targetNo) && !t.deleted)
          : [];

        return (
          <div
            className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-2 sm:p-4"
            data-no-swipe="true"
            onClick={() => setViewingPaymentId(null)}
          >
            <div
              className="w-full max-w-xl max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden shadow-lg"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Sticky Top Header */}
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF0F4] dark:bg-[#2E2228]">
                <div className="flex items-center gap-2 min-w-0">
                  <Wallet className="w-4 h-4 text-[#D45D79] dark:text-[#F29EB2] shrink-0" />
                  <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                    入金詳細
                  </h2>
                  {viewingPayment.deleted && (
                    <span className="rounded bg-[#FDF0F1] dark:bg-[#3A2024] px-1.5 py-0.5 text-[10px] font-semibold text-[#B93A48] dark:text-[#F2909A]">
                      削除済
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {viewingPayment.deleted ? (
                    isDevMode && (
                      <button
                        type="button"
                        onClick={() =>
                          handleTogglePaymentDeleted(
                            viewingPayment.recordId,
                            `${formatDateMdW(viewingPayment.date)} ${viewingPayment.type} ¥${viewingPayment.amount.toLocaleString()}`,
                            false,
                          )
                        }
                        className="min-h-[32px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2.5 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>復元</span>
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      title="編集"
                      aria-label="編集"
                      onClick={() =>
                        setEditingPayment({
                          recordId: viewingPayment.recordId,
                          memberNo: viewingPayment.memberNo,
                          date: viewingPayment.date,
                          type: viewingPayment.type,
                          paymentMethod: viewingPayment.paymentMethod || '',
                          payerName: viewingPayment.payerName || '',
                          amount: String(viewingPayment.amount),
                          memo: viewingPayment.memo,
                          deleted: viewingPayment.deleted,
                        })
                      }
                      className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#3C2D34]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="閉じる"
                    onClick={() => setViewingPaymentId(null)}
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#6E5660] dark:text-[#CBB6BE] hover:text-[#3A2930] dark:hover:text-[#F7EDF0]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-3.5">
                {/* Payment Summary Card */}
                <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A] p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono-num text-xs text-[#8C727D] dark:text-[#A48E96]">
                          {formatDateMdW(viewingPayment.date)}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            viewingPayment.type === '返金'
                              ? 'bg-[#FDF0F1] text-[#B93A48] dark:bg-[#3A2024] dark:text-[#F2909A]'
                              : 'bg-[#EBF7F1] text-[#2F6F51] dark:bg-[#1E352B] dark:text-[#7DC7A3]'
                          }`}
                        >
                          {viewingPayment.type}
                        </span>
                        {viewingPayment.paymentMethod && (
                          <span className="rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#32262C] px-1.5 py-0.5 text-[10px] font-semibold text-[#6E5660] dark:text-[#CBB6BE]">
                            {viewingPayment.paymentMethod}
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                        {paymentMember ? (
                          `${paymentMember.childName}（${paymentMember.memberNo}）`
                        ) : viewingPayment.memberNo ? (
                          viewingPayment.memberNo
                        ) : (
                          <span className="inline-flex items-center rounded border border-[#EBC683] dark:border-[#7A5D2A] bg-[#FEF3D9] dark:bg-[#3F3118] px-2 py-0.5 text-xs font-bold text-[#9A630E] dark:text-[#F6CE82]">
                            会員未紐づけ（下から紐づけ可能）
                          </span>
                        )}
                      </div>
                    </div>
                    <div
                      className={`font-mono-num text-xl font-bold whitespace-nowrap ${
                        viewingPayment.type === '返金'
                          ? 'text-[#B93A48] dark:text-[#F2909A]'
                          : 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                      }`}
                    >
                      {viewingPayment.type === '返金' ? '-' : '+'}¥
                      {viewingPayment.amount.toLocaleString()}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1.5 border-t border-[#F7E5EC] dark:border-[#34272D] text-xs">
                    <div>
                      <span className="text-[#8C727D] dark:text-[#A48E96]">振込名: </span>
                      <span className="font-mono-num font-medium text-[#3A2930] dark:text-[#F7EDF0]">
                        {viewingPayment.payerName || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#8C727D] dark:text-[#A48E96]">メモ: </span>
                      <span className="text-[#3A2930] dark:text-[#F7EDF0] break-words">
                        {viewingPayment.memo || '—'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Member Linking Box for Unmatched freee Deposits */}
                {!viewingPayment.memberNo && !viewingPayment.deleted && (
                  <div className="rounded-md border border-[#EBC683] dark:border-[#7A5D2A] bg-[#FFFBEB] dark:bg-[#302616] p-3 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#9A630E] dark:text-[#F6CE82]">
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span>この入金を会員に紐づける</span>
                    </div>
                    <p className="text-[11px] text-[#7A5A22] dark:text-[#E2C896] leading-relaxed">
                      振込名（{viewingPayment.payerName || '未記載'}）から会員を自動特定できませんでした。一度紐づけると、次回以降の同じ振込名も自動で一致するようになります。
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={linkingMemberNo}
                        onChange={(e) => setLinkingMemberNo(e.target.value)}
                        className="flex-1 min-h-[36px] rounded border border-[#E5C17B] dark:border-[#7A5D2A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-xs sm:text-sm text-[#3A2930] dark:text-[#F7EDF0]"
                      >
                        <option value="">紐づける会員を選択してください</option>
                        {activeMembers.map((m) => (
                          <option key={m.memberNo} value={m.memberNo}>
                            {m.childName}（{m.memberNo}）
                            {m.guardianName ? ` / 保護者: ${m.guardianName}` : ''}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!linkingMemberNo || linkingMemberSaving}
                        onClick={() => void handleLinkPaymentMember(viewingPayment)}
                        className="min-h-[36px] shrink-0 rounded bg-[#C47F17] hover:bg-[#A66910] dark:bg-[#B87718] dark:hover:bg-[#CA8724] px-3.5 text-xs font-semibold text-white disabled:opacity-45 transition-colors"
                      >
                        {linkingMemberSaving ? '紐づけ中...' : 'この会員に紐づける'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Linked Purchased Tickets (with individual Edit button) */}
                {linkedTicketsAll.length > 0 && (
                  <div className="rounded-md border border-[#E8C5D0] dark:border-[#5A3E4A] bg-[#FFFDFD] dark:bg-[#1F171A] p-3 space-y-1.5">
                    <div className="text-xs font-bold text-[#9D3B55] dark:text-[#F29EB2] flex items-center gap-1.5">
                      <Ticket className="w-3.5 h-3.5" />
                      <span>この入金で購入済みのチケット（{linkedTicketsAll.length}件）</span>
                    </div>
                    <div className="divide-y divide-[#F7E5EC] dark:divide-[#34272D]">
                      {linkedTicketsAll.map((t) => (
                        <div
                          key={t.ticketId}
                          className="py-1.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#3A2930] dark:text-[#F7EDF0] flex items-center gap-1.5 flex-wrap">
                              {(!viewingPayment.memberNo ||
                                !normalizeMemberIdMatch(t.memberNo, viewingPayment.memberNo)) && (
                                <span className="text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                                  {resolveMemberName(t.memberNo)}:
                                </span>
                              )}
                              <span className="truncate">{t.ticketType}</span>
                              {typeof t.price === 'number' && t.price > 0 && (
                                <span className="font-mono-num text-[11px] font-normal text-[#8C727D] dark:text-[#A48E96]">
                                  ¥{t.price.toLocaleString()}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] font-mono-num text-[#8C727D] dark:text-[#A48E96] truncate">
                              期限: {t.expiresAt ? formatDateMdW(t.expiresAt) : '未設定'}
                              {t.usedDates.length > 0
                                ? ` · 使用日: ${formatDateListMdW(t.usedDates)}`
                                : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="font-mono-num font-bold text-[#B94462] dark:text-[#F29EB2]">
                              残 {t.remainingCount} 回
                            </span>
                            <button
                              type="button"
                              title="このチケットを編集"
                              aria-label="このチケットを編集"
                              onClick={() => openTicketEditModal(t)}
                              className="min-h-[28px] min-w-[28px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#3C2D34]"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Multi-Ticket Purchase / Change Section */}
                {!viewingPayment.deleted && (
                  <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A] p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                        <ShoppingCart className="w-4 h-4 text-[#D45D79] dark:text-[#F29EB2]" />
                        <span>
                          {isModifyMode
                            ? '購入チケットを変更（複数選択可）'
                            : 'チケットを購入（複数選択可）'}
                        </span>
                      </div>
                      {selectedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setPurchaseTicketQty({})}
                          className="text-[11px] font-medium text-[#8C727D] hover:text-[#B94462] dark:text-[#A48E96] dark:hover:text-[#F29EB2]"
                        >
                          選択をクリア
                        </button>
                      )}
                    </div>

                    {/* Target Member Selector */}
                    <div>
                      <label className="block text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                        購入対象会員
                      </label>
                      <select
                        value={targetNo}
                        onChange={(e) => {
                          const nextNo = e.target.value;
                          setPurchaseTargetMemberNo(nextNo);
                          setPurchaseTicketQty(
                            buildLinkedTicketQty(viewingPayment.recordId, nextNo),
                          );
                        }}
                        className="mt-1 w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFDFD] dark:bg-[#1C1518] px-2.5 text-xs sm:text-sm text-[#3A2930] dark:text-[#F7EDF0]"
                      >
                        <option value="">会員を選択してください</option>
                        {activeMembers.map((m) => (
                          <option key={m.memberNo} value={m.memberNo}>
                            {m.childName}（{m.memberNo}）
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Ticket Master Multi-Select List */}
                    <div className="divide-y divide-[#F7E5EC] dark:divide-[#34272D] rounded border border-[#F1D6DF] dark:border-[#44343C] overflow-hidden">
                      {activeTicketMasters.map((tm) => {
                        const qty = purchaseTicketQty[tm.name] || 0;
                        const selected = qty > 0;
                        return (
                          <div
                            key={tm.name}
                            onClick={() => toggleTicketSelection(tm.name)}
                            className={`px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors select-none ${
                              selected
                                ? 'bg-[#FCEEF2]/80 dark:bg-[#3A232B]/70'
                                : 'bg-[#FFFFFF] dark:bg-[#1F171A] hover:bg-[#FFF7F9] dark:hover:bg-[#2A2025]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                  selected
                                    ? 'border-[#D45D79] bg-[#D45D79] text-white dark:border-[#F29EB2] dark:bg-[#C85A75]'
                                    : 'border-[#D8B4C0] dark:border-[#5E4A53] bg-[#FFFFFF] dark:bg-[#261D21]'
                                }`}
                              >
                                {selected && <Check className="w-3 h-3" />}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs sm:text-sm font-semibold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                                  {tm.name}
                                </div>
                                <div className="text-[11px] text-[#8C727D] dark:text-[#A48E96] font-mono-num">
                                  {tm.usableCount > 0 ? `${tm.usableCount}回` : tm.validityRule || '年間'}
                                  {' · '}¥{tm.price.toLocaleString()}
                                </div>
                              </div>
                            </div>

                            {selected ? (
                              <div
                                className="flex items-center gap-1 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  aria-label="減らす"
                                  onClick={() => adjustTicketQty(tm.name, -1)}
                                  className="w-7 h-7 inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#3C2D34]"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-6 text-center font-mono-num text-xs font-bold text-[#B94462] dark:text-[#F29EB2]">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  aria-label="増やす"
                                  onClick={() => adjustTicketQty(tm.name, 1)}
                                  className="w-7 h-7 inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#3C2D34]"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <span className="font-mono-num text-xs font-semibold text-[#6E5660] dark:text-[#CBB6BE] shrink-0">
                                ¥{tm.price.toLocaleString()}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Optional Memo */}
                    <div>
                      <label className="block text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                        チケットメモ（任意・新規追加分に反映）
                      </label>
                      <input
                        type="text"
                        value={purchaseMemo}
                        onChange={(e) => setPurchaseMemo(e.target.value)}
                        placeholder={`未入力時は「${formatDateMdW(viewingPayment.date)} 入金分」を記録`}
                        className="mt-1 w-full min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFDFD] dark:bg-[#1C1518] px-2.5 text-xs text-[#3A2930] dark:text-[#F7EDF0]"
                      />
                    </div>

                    {/* Live Calculation & Balance Preview */}
                    <div
                      className={`rounded-md border p-2.5 text-xs space-y-1.5 ${
                        hasChanges && projectedBalance < 0
                          ? 'border-[#F0BFC5] bg-[#FDF0F1]/80 dark:border-[#6E363E] dark:bg-[#3A2024]/50'
                          : 'border-[#DCECE3] bg-[#F2FAF6]/90 dark:border-[#355444] dark:bg-[#1E2E26]/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                          {targetMember ? `${targetMember.childName}さまの残高確認` : '入金残高確認'}
                        </span>
                        {viewingPayment.type === '入金' && selectedCount > 0 && (
                          <span
                            className={`font-mono-num text-[11px] font-semibold ${
                              paymentDiff === 0
                                ? 'text-[#2F6F51] dark:text-[#7DC7A3]'
                                : 'text-[#6E5660] dark:text-[#CBB6BE]'
                            }`}
                          >
                            {paymentDiff === 0
                              ? 'この入金額と一致'
                              : `この入金額との差額: ${paymentDiff > 0 ? '+' : '-'}¥${Math.abs(
                                  paymentDiff,
                                ).toLocaleString()}`}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <div className="text-[10px] text-[#6E5660] dark:text-[#CBB6BE]">現在の残高</div>
                          <div
                            className={`font-mono-num text-xs sm:text-sm font-bold ${
                              depositInfo.balance < 0
                                ? 'text-[#B93A48] dark:text-[#F2909A]'
                                : 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                            }`}
                          >
                            {depositInfo.balance < 0 ? '-' : ''}¥
                            {Math.abs(depositInfo.balance).toLocaleString()}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#6E5660] dark:text-[#CBB6BE]">
                            選択合計 ({selectedCount}件)
                          </div>
                          <div className="font-mono-num text-xs sm:text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                            ¥{selectedTotal.toLocaleString()}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#6E5660] dark:text-[#CBB6BE]">
                            {isModifyMode ? '変更後残高' : '購入後残高'}
                          </div>
                          <div
                            className={`font-mono-num text-xs sm:text-sm font-bold ${
                              projectedBalance < 0
                                ? 'text-[#B93A48] dark:text-[#F2909A]'
                                : 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                            }`}
                          >
                            {projectedBalance < 0 ? '-' : ''}¥
                            {Math.abs(projectedBalance).toLocaleString()}
                          </div>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!hasChanges || !targetNo}
                      onClick={() => handlePurchaseSelectedTickets(viewingPayment)}
                      className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#B24963] px-4 text-xs sm:text-sm font-semibold text-white disabled:opacity-45 transition-colors"
                    >
                      <Ticket className="w-4 h-4" />
                      <span>
                        {isModifyMode
                          ? hasChanges
                            ? `チケットを変更する（${[
                                addCount > 0 ? `追加 ${addCount}件` : '',
                                removeCount > 0 ? `取消 ${removeCount}件` : '',
                              ]
                                .filter(Boolean)
                                .join(' / ')}）`
                            : '現在の購入内容と同じです'
                          : selectedCount > 0
                            ? `選択したチケットを購入（${selectedCount}件 / ¥${selectedTotal.toLocaleString()}）`
                            : '購入するチケットを選択してください'}
                      </span>
                    </button>
                  </div>
                )}

                {/* Existing Member Tickets Reference */}
                {targetNo && (
                  <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A] p-3 space-y-1.5">
                    <div className="text-xs font-bold text-[#6E5660] dark:text-[#CBB6BE] flex items-center gap-1.5">
                      <Ticket className="w-3.5 h-3.5 text-[#B94462] dark:text-[#F29EB2]" />
                      <span>
                        {targetMember ? `${targetMember.childName}さまの` : ''}発行済みチケット（
                        {memberTickets.length}件）
                      </span>
                    </div>
                    {memberTickets.length === 0 ? (
                      <p className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                        発行済みチケットはまだありません
                      </p>
                    ) : (
                      <div className="divide-y divide-[#F7E5EC] dark:divide-[#34272D]">
                        {memberTickets.slice(0, 6).map((t) => (
                          <div
                            key={t.ticketId}
                            className="py-1.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-[#3A2930] dark:text-[#F7EDF0] truncate">
                                {t.ticketType}
                                {typeof t.price === 'number' && t.price > 0 && (
                                  <span className="ml-1.5 font-mono-num text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                                    ¥{t.price.toLocaleString()}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-mono-num text-[#8C727D] dark:text-[#A48E96] truncate">
                                期限: {t.expiresAt ? formatDateMdW(t.expiresAt) : '未設定'}
                                {formatTicketMemoDisplay(t.memo)
                                  ? ` · ${formatTicketMemoDisplay(t.memo)}`
                                  : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="font-mono-num font-bold text-[#B94462] dark:text-[#F29EB2]">
                                残 {t.remainingCount} 回
                              </span>
                              <button
                                type="button"
                                title="チケットを編集"
                                aria-label="チケットを編集"
                                onClick={() => openTicketEditModal(t)}
                                className="min-h-[26px] min-w-[26px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Payment Edit / Add Modal */}
      {editingPayment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
          data-no-swipe="true"
        >
          <div className="w-full max-w-lg max-h-[calc(100dvh-1rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
              <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                {editingPayment.recordId ? '入金・返金履歴を編集' : '入金・返金履歴を追加'}
              </h2>
              <div className="flex items-center gap-1.5 shrink-0">
                {editingPayment.recordId && (
                  <button
                    type="button"
                    onClick={() =>
                      handleTogglePaymentDeleted(
                        editingPayment.recordId,
                        `${formatDateMdW(editingPayment.date)} ${editingPayment.type} ¥${Number(
                          editingPayment.amount || 0,
                        ).toLocaleString()}`,
                        true,
                      )
                    }
                    className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-2.5 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>削除</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingPayment(null)}
                  className="min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleSavePayment}
                  className="min-h-[34px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3.5 text-xs font-semibold text-white"
                >
                  保存する
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  会員
                </label>
                <select
                  value={editingPayment.memberNo}
                  onChange={(e) =>
                    setEditingPayment({...editingPayment, memberNo: e.target.value})
                  }
                  className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                >
                  <option value="">会員を選択してください</option>
                  {activeMembers.map((m) => (
                    <option key={m.memberNo} value={m.memberNo}>
                      {m.childName}（{m.memberNo}）
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    日付
                  </label>
                  <input
                    type="date"
                    value={editingPayment.date}
                    onChange={(e) => setEditingPayment({...editingPayment, date: e.target.value})}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    種別
                  </label>
                  <select
                    value={editingPayment.type}
                    onChange={(e) =>
                      setEditingPayment({
                        ...editingPayment,
                        type: e.target.value as '入金' | '返金',
                      })
                    }
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                  >
                    <option value="入金">入金</option>
                    <option value="返金">返金</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    入金区分
                  </label>
                  <select
                    value={editingPayment.paymentMethod}
                    onChange={(e) =>
                      setEditingPayment({
                        ...editingPayment,
                        paymentMethod: e.target.value as PaymentMethod,
                      })
                    }
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                  >
                    {PAYMENT_METHOD_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                    <option value="">未選択</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    金額（円）
                  </label>
                  <input
                    type="number"
                    value={editingPayment.amount}
                    onChange={(e) => setEditingPayment({...editingPayment, amount: e.target.value})}
                    placeholder="例: 10000"
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  振込名（半角カタカナ）
                </label>
                <input
                  type="text"
                  value={editingPayment.payerName}
                  onChange={(e) =>
                    setEditingPayment({...editingPayment, payerName: e.target.value})
                  }
                  onBlur={() =>
                    setEditingPayment((prev) =>
                      prev ? {...prev, payerName: toHalfWidthKatakana(prev.payerName)} : prev,
                    )
                  }
                  placeholder="例: ﾔﾏﾀﾞ ﾀﾛｳ（ひらがな・全角カナも自動変換）"
                  className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  メモ
                </label>
                <input
                  type="text"
                  value={editingPayment.memo}
                  onChange={(e) => setEditingPayment({...editingPayment, memo: e.target.value})}
                  placeholder="備考や確認メモなど"
                  className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Ticket Edit / Add Modal (with Deposit Balance Live Preview) */}
      {editingTicket && (() => {
        const depositInfo = calculateMemberDepositBalance(
          editingTicket.memberNo,
          payments,
          tickets,
          editingTicket.ticketId || undefined,
        );
        const ticketPrice = Math.max(0, Number(editingTicket.price) || 0);
        const projectedBalance = depositInfo.balance - ticketPrice;
        const matchedMaster = findTicketMasterByName(editingTicket.ticketType, activeTicketMasters);
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
            data-no-swipe="true"
          >
            <div className="w-full max-w-lg max-h-[calc(100dvh-1rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
                <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                  {editingTicket.ticketId ? '券売記録を編集' : 'チケットを発行'}
                </h2>
                <div className="flex items-center gap-1.5 shrink-0">
                  {editingTicket.ticketId && (
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleTicketDeleted(
                          editingTicket.ticketId,
                          `${resolveMemberName(editingTicket.memberNo)} ${editingTicket.ticketType}`,
                          true,
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-2.5 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>削除</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditingTicket(null)}
                    className="min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveTicket}
                    className="min-h-[34px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3.5 text-xs font-semibold text-white"
                  >
                    {editingTicket.ticketId ? '保存する' : '発行する'}
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
                {/* Deposit Balance Verification Box */}
                <div
                  className={`rounded-md border p-3 text-xs space-y-1.5 ${
                    projectedBalance < 0
                      ? 'border-[#F0BFC5] bg-[#FDF0F1]/80 dark:border-[#6E363E] dark:bg-[#3A2024]/50'
                      : 'border-[#DCECE3] bg-[#F2FAF6]/90 dark:border-[#355444] dark:bg-[#1E2E26]/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                      入金残高の確認
                    </span>
                    <span className="font-mono-num text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                      入金 ¥{depositInfo.depositTotal.toLocaleString()} − 返金 ¥
                      {depositInfo.refundTotal.toLocaleString()} − 既発行 ¥
                      {depositInfo.ticketSpendTotal.toLocaleString()}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div>
                      <div className="text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">現在の残高</div>
                      <div
                        className={`font-mono-num text-sm font-bold ${
                          depositInfo.balance < 0
                            ? 'text-[#B93A48] dark:text-[#F2909A]'
                            : 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                        }`}
                      >
                        {depositInfo.balance < 0 ? '-' : ''}¥
                        {Math.abs(depositInfo.balance).toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">今回金額</div>
                      <div className="font-mono-num text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                        ¥{ticketPrice.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">発行後残高</div>
                      <div
                        className={`font-mono-num text-sm font-bold ${
                          projectedBalance < 0
                            ? 'text-[#B93A48] dark:text-[#F2909A]'
                            : 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                        }`}
                      >
                        {projectedBalance < 0 ? '-' : ''}¥
                        {Math.abs(projectedBalance).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  {projectedBalance < 0 && (
                    <p className="text-[11px] font-medium text-[#B93A48] dark:text-[#F2909A]">
                      残高不足ですが、このままマイナス残高として発行できます。
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    会員
                  </label>
                  <select
                    value={editingTicket.memberNo}
                    onChange={(e) => {
                      const nextNo = e.target.value;
                      const memberObj = activeMembers.find((m) =>
                        normalizeMemberIdMatch(m.memberNo, nextNo),
                      );
                      const today = new Date().toISOString().slice(0, 10);
                      setEditingTicket({
                        ...editingTicket,
                        memberNo: nextNo,
                        expiresAt:
                          !editingTicket.ticketId && matchedMaster
                            ? computeTicketExpiryDate(
                                matchedMaster.validityRule,
                                today,
                                memberObj?.firstBookingDate,
                              )
                            : editingTicket.expiresAt,
                      });
                    }}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                  >
                    <option value="">会員を選択してください</option>
                    {activeMembers.map((m) => (
                      <option key={m.memberNo} value={m.memberNo}>
                        {m.childName}（{m.memberNo}）
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                      チケット種別（マスタ連動）
                    </label>
                    <select
                      value={editingTicket.ticketType}
                      onChange={(e) => {
                        const tt = e.target.value as TicketType;
                        const master = findTicketMasterByName(tt, activeTicketMasters);
                        const memberObj = activeMembers.find((m) =>
                          normalizeMemberIdMatch(m.memberNo, editingTicket.memberNo),
                        );
                        const today = new Date().toISOString().slice(0, 10);
                        const isUnusedEdit =
                          !editingTicket.ticketId || editingTicket.usedDatesText.trim() === '';
                        setEditingTicket({
                          ...editingTicket,
                          ticketType: tt,
                          remainingCount: isUnusedEdit
                            ? (master?.usableCount ?? 1)
                            : editingTicket.remainingCount,
                          price: isUnusedEdit ? (master?.price ?? 0) : editingTicket.price,
                          expiresAt: editingTicket.ticketId
                            ? editingTicket.expiresAt
                            : master
                              ? computeTicketExpiryDate(
                                  master.validityRule,
                                  today,
                                  memberObj?.firstBookingDate,
                                )
                              : editingTicket.expiresAt,
                        });
                      }}
                      className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                    >
                      {activeTicketMasters.map((tm) => (
                        <option key={tm.name} value={tm.name}>
                          {tm.name}（
                          {tm.usableCount > 0 ? `${tm.usableCount}回` : tm.validityRule || '年間'} / ¥
                          {tm.price.toLocaleString()}）
                        </option>
                      ))}
                      {!activeTicketMasters.some((tm) => tm.name === editingTicket.ticketType) && (
                        <option value={editingTicket.ticketType}>{editingTicket.ticketType}</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                      有効期限
                    </label>
                    <input
                      type="date"
                      value={editingTicket.expiresAt}
                      onChange={(e) =>
                        setEditingTicket({...editingTicket, expiresAt: e.target.value})
                      }
                      className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                    />
                  </div>
                </div>

                {matchedMaster && (
                  <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A] px-2.5 py-1.5 text-[11px] text-[#6E5660] dark:text-[#CBB6BE] space-y-0.5">
                    <div>利用可能時間枠: {matchedMaster.availableSlots}</div>
                    <div>有効期限ルール: {matchedMaster.validityRule || '指定なし'}</div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                      残り回数
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editingTicket.remainingCount}
                      onChange={(e) =>
                        setEditingTicket({
                          ...editingTicket,
                          remainingCount: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                      チケット金額（円）
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editingTicket.price}
                      onChange={(e) =>
                        setEditingTicket({
                          ...editingTicket,
                          price: Math.max(0, Number(e.target.value)),
                        })
                      }
                      className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                    />
                  </div>
                </div>

                {editingTicket.ticketId && (
                  <div>
                    <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                      使用日（カンマ区切り・例: 2026-04-05, 2026-04-12）
                    </label>
                    <input
                      type="text"
                      value={editingTicket.usedDatesText}
                      onChange={(e) =>
                        setEditingTicket({...editingTicket, usedDatesText: e.target.value})
                      }
                      className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    メモ
                  </label>
                  <input
                    type="text"
                    value={editingTicket.memo}
                    onChange={(e) => setEditingTicket({...editingTicket, memo: e.target.value})}
                    placeholder="購入方法や備考など"
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* freee 入金データ選択取込モーダル */}
      {freeeModalOpen && (() => {
        const allItems: FreeeDepositCandidate[] = freeePreview?.items || [];
        const unimportedItems = allItems.filter((it) => !it.alreadyImported);
        const importedItems = allItems.filter((it) => it.alreadyImported);
        const displayedItems = freeeShowImported ? allItems : unimportedItems;
        const selectedItems = unimportedItems.filter((it) => Boolean(freeeSelectedIds[it.txId]));
        const selectedCount = selectedItems.length;
        const selectedTotalAmount = selectedItems.reduce((sum, it) => sum + Number(it.amount || 0), 0);
        const autoMatchedUnimported = unimportedItems.filter((it) => Boolean(it.matchedMemberNo));

        const toggleFreeeItem = (txId: string) => {
          setFreeeSelectedIds((prev) => ({...prev, [txId]: !prev[txId]}));
        };

        const selectAllUnimported = () => {
          const next: Record<string, boolean> = {};
          for (const it of unimportedItems) {
            next[it.txId] = true;
          }
          setFreeeSelectedIds(next);
        };

        const selectMatchedOnly = () => {
          const next: Record<string, boolean> = {};
          for (const it of autoMatchedUnimported) {
            next[it.txId] = true;
          }
          setFreeeSelectedIds(next);
        };

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
            data-no-swipe="true"
            onClick={() => {
              if (!freeeImporting) setFreeeModalOpen(false);
            }}
          >
            <div
              className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden shadow-lg"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Sticky Header */}
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF0F4] dark:bg-[#2E2228]">
                <div className="flex items-center gap-2 min-w-0">
                  <Wallet className="w-4 h-4 text-[#D45D79] dark:text-[#F29EB2] shrink-0" />
                  <h2 className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                    freee入金同期（取り込むデータを選択）
                  </h2>
                  {freeePreview?.lookbackDays && (
                    <span className="shrink-0 rounded bg-[#F5DEE5] dark:bg-[#3F2E36] px-1.5 py-0.5 text-[10px] font-medium text-[#7A5462] dark:text-[#DFB9C5]">
                      直近{freeePreview.lookbackDays}日
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={freeeLoading || freeeImporting}
                    onClick={() => void loadFreeePreview()}
                    title="freeeから最新の明細を再取得"
                    className="min-h-[32px] inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-2.5 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#3C2D34] disabled:opacity-45"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${freeeLoading ? 'animate-spin' : ''}`}
                    />
                    再読込
                  </button>
                  <button
                    type="button"
                    disabled={freeeImporting}
                    onClick={() => setFreeeModalOpen(false)}
                    aria-label="閉じる"
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#6E5660] dark:text-[#CBB6BE] hover:text-[#3A2930] dark:hover:text-[#F7EDF0] disabled:opacity-45"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Selection & Filter Toolbar */}
              {!freeeLoading && !freeeError && freeePreview && (
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A] px-3.5 py-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold text-[#3A2930] dark:text-[#F7EDF0] font-mono-num">
                      未取込 {unimportedItems.length}件
                    </span>
                    <span className="text-[#8E747E] dark:text-[#A48E96] font-mono-num">
                      / 全 {allItems.length}件
                    </span>
                    {importedItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFreeeShowImported((v) => !v)}
                        className={`ml-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          freeeShowImported
                            ? 'border-[#D45D79] bg-[#FFF0F4] text-[#B94462] dark:border-[#F29EB2] dark:bg-[#36242C] dark:text-[#F29EB2]'
                            : 'border-[#E6C2CE] dark:border-[#54404A] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FFF5F8] dark:hover:bg-[#2C2126]'
                        }`}
                      >
                        取込済も表示 ({importedItems.length}件)
                      </button>
                    )}
                  </div>
                  {unimportedItems.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {autoMatchedUnimported.length > 0 && (
                        <button
                          type="button"
                          disabled={freeeImporting}
                          onClick={selectMatchedOnly}
                          className="rounded border border-[#C9DFD6] dark:border-[#396253] bg-[#F2FAF6] dark:bg-[#1D3029] px-2 py-1 text-[11px] font-medium text-[#2A6F58] dark:text-[#8AD3B8] hover:bg-[#E4F5EC] dark:hover:bg-[#243B33] disabled:opacity-45"
                        >
                          自動一致のみ ({autoMatchedUnimported.length})
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={freeeImporting}
                        onClick={selectAllUnimported}
                        className="rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#2C2126] px-2 py-1 text-[11px] font-medium text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#382930] disabled:opacity-45"
                      >
                        すべて選択
                      </button>
                      {selectedCount > 0 && (
                        <button
                          type="button"
                          disabled={freeeImporting}
                          onClick={() => setFreeeSelectedIds({})}
                          className="rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#2C2126] px-2 py-1 text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#382930] disabled:opacity-45"
                        >
                          解除
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2">
                {freeeLoading ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                    <Loader2 className="w-5 h-5 animate-spin text-[#D45D79] dark:text-[#F29EB2]" />
                    <span>freeeの銀行入金明細を取得中...</span>
                  </div>
                ) : freeeError ? (
                  <div className="rounded-md border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] p-3.5 space-y-1.5">
                    <div className="flex items-start gap-2 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A]">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{freeeError}</span>
                    </div>
                    {freeeNeedsGasUpdate && (
                      <p className="pl-6 text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">
                        設定画面のGASコードを最新版（v21）に更新して再デプロイしたあと、「再読込」を押してください。
                      </p>
                    )}
                  </div>
                ) : displayedItems.length === 0 ? (
                  <div className="py-10 text-center space-y-1.5">
                    <p className="text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                      未取込のfreee入金明細はありません
                    </p>
                    {importedItems.length > 0 && !freeeShowImported && (
                      <p className="text-[11px] text-[#8E747E] dark:text-[#A48E96]">
                        （取込済 {importedItems.length}件。「取込済も表示」から確認できます）
                      </p>
                    )}
                  </div>
                ) : (
                  displayedItems.map((item) => {
                    const isSelected = !item.alreadyImported && Boolean(freeeSelectedIds[item.txId]);
                    const assignedMemberNo = freeeMemberOverrides[item.txId] ?? item.matchedMemberNo ?? '';
                    const isAutoMatched =
                      Boolean(item.matchedMemberNo) && assignedMemberNo === item.matchedMemberNo;

                    return (
                      <div
                        key={item.txId}
                        onClick={() => {
                          if (!item.alreadyImported && !freeeImporting) {
                            toggleFreeeItem(item.txId);
                          }
                        }}
                        className={`rounded-md border p-3 transition-colors ${
                          item.alreadyImported
                            ? 'border-[#E6D7DC] dark:border-[#3A2E34] bg-[#F7EFF2] dark:bg-[#20191C] opacity-70'
                            : isSelected
                              ? 'border-[#D45D79] dark:border-[#E27B96] bg-[#FFF0F4] dark:bg-[#34232B] cursor-pointer'
                              : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A] hover:border-[#DDA6B8] dark:hover:border-[#634A56] cursor-pointer'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={item.alreadyImported ? true : isSelected}
                            disabled={item.alreadyImported || freeeImporting}
                            onChange={() => {
                              if (!item.alreadyImported) toggleFreeeItem(item.txId);
                            }}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`${item.date} ${item.payerName || item.description}`}
                            className="mt-0.5 h-4 w-4 rounded border-[#D8B4C0] text-[#D45D79] focus:ring-[#D45D79] shrink-0"
                          />
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                <span className="font-mono-num text-xs font-semibold text-[#6E5660] dark:text-[#CBB6BE]">
                                  {formatDateMdW(item.date)}
                                </span>
                                {item.alreadyImported ? (
                                  <span className="rounded bg-[#E2F2EC] dark:bg-[#213B31] px-1.5 py-0.5 text-[10px] font-semibold text-[#2A6F58] dark:text-[#8AD3B8]">
                                    取込済
                                  </span>
                                ) : isAutoMatched ? (
                                  <span className="rounded bg-[#E7F5EF] dark:bg-[#203930] px-1.5 py-0.5 text-[10px] font-semibold text-[#2A6F58] dark:text-[#8AD3B8]">
                                    自動一致
                                  </span>
                                ) : (
                                  <span className="rounded bg-[#FDF0E1] dark:bg-[#3A2D1E] px-1.5 py-0.5 text-[10px] font-medium text-[#9A6320] dark:text-[#E8B87A]">
                                    会員未特定
                                  </span>
                                )}
                              </div>
                              <span className="font-mono-num text-sm font-bold text-[#2A6F58] dark:text-[#7CD1B2] shrink-0">
                                +¥{Number(item.amount || 0).toLocaleString()}
                              </span>
                            </div>

                            <div className="text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0] break-words">
                              {item.payerName || item.description || '（摘要なし）'}
                            </div>

                            {!item.alreadyImported && (
                              <div
                                className="flex items-center gap-2 pt-0.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <label className="text-[11px] text-[#6E5660] dark:text-[#CBB6BE] shrink-0">
                                  会員紐づけ:
                                </label>
                                <select
                                  value={assignedMemberNo}
                                  disabled={freeeImporting}
                                  onChange={(e) => {
                                    const nextNo = e.target.value;
                                    setFreeeMemberOverrides((prev) => ({
                                      ...prev,
                                      [item.txId]: nextNo,
                                    }));
                                    if (nextNo && !freeeSelectedIds[item.txId]) {
                                      setFreeeSelectedIds((prev) => ({
                                        ...prev,
                                        [item.txId]: true,
                                      }));
                                    }
                                  }}
                                  className="flex-1 min-w-0 min-h-[30px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#2A2025] px-2 text-xs text-[#3A2930] dark:text-[#F7EDF0]"
                                >
                                  <option value="">会員未紐づけ（あとで設定）</option>
                                  {sortedActiveMembers.map((m) => (
                                    <option key={m.memberNo} value={m.memberNo}>
                                      No.{m.memberNo} {m.childName}
                                      {m.guardianName ? `（${m.guardianName}）` : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Sticky Footer */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF0F4] dark:bg-[#2E2228] px-3.5 py-2.5">
                <div className="text-xs text-[#6E5660] dark:text-[#CBB6BE] font-mono-num">
                  選択中:{' '}
                  <span className="font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                    {selectedCount}件
                  </span>
                  {selectedCount > 0 && (
                    <span className="ml-1.5 text-[#2A6F58] dark:text-[#7CD1B2] font-semibold">
                      （合計 ¥{selectedTotalAmount.toLocaleString()}）
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={freeeImporting}
                    onClick={() => setFreeeModalOpen(false)}
                    className="min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] hover:text-[#3A2930] dark:hover:text-[#F7EDF0] disabled:opacity-45"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    disabled={freeeLoading || freeeImporting || selectedCount === 0}
                    onClick={() => void handleImportSelectedFreee()}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded bg-[#D45D79] hover:bg-[#BE4A66] px-3.5 text-xs font-semibold text-white disabled:opacity-45"
                  >
                    {freeeImporting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        取り込み中...
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        選択した {selectedCount}件 を取り込む
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
