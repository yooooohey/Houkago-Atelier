import React, {useMemo, useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Eye,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Ticket,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  addPaymentRecord,
  addTicketRecord,
  savePaymentRecord,
  saveTicketRecord,
  setRecordDeleted,
  triggerGasAction,
} from '../services/apiClient';
import {
  type ConfirmationRequest,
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
  const [paymentSortKey, setPaymentSortKey] = useState<'date' | 'payerName' | 'memberFurigana'>('date');
  const [paymentSortDir, setPaymentSortDir] = useState<'asc' | 'desc'>('desc');
  const [editingPayment, setEditingPayment] = useState<PaymentDraft | null>(null);
  const [editingTicket, setEditingTicket] = useState<TicketDraft | null>(null);

  const activeMembers = useMemo(() => members.filter((m) => !m.deleted), [members]);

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
    const dir = paymentSortDir === 'asc' ? 1 : -1;
    return [...base].sort((a, b) => {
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
  }, [payments, members, isDevMode, showDeleted, paymentSortKey, paymentSortDir]);

  const visibleTickets = useMemo(
    () => (isDevMode && showDeleted ? tickets : tickets.filter((t) => !t.deleted)),
    [tickets, isDevMode, showDeleted],
  );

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

  const handleRunFreeeSync = () => {
    requestConfirm({
      title: 'freee入金同期を今すぐ実行しますか？',
      description:
        'GAS経由でみずほ銀行の入金明細をfreeeから取得し、会員名簿の入金履歴とチケット残高を更新します（通常は1時間おきに自動実行されます）。',
      confirmLabel: '同期を実行',
      onConfirm: async () => {
        const res = await triggerGasAction('syncFreee');
        await onRefresh();
        onNotify(res.ok ? 'freee入金同期を完了しました' : '同期レスポンスを確認してください');
      },
    });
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
        if (editingTicket.ticketId) {
          await saveTicketRecord({
            ticketId: editingTicket.ticketId,
            memberNo: editingTicket.memberNo,
            ticketType: editingTicket.ticketType,
            expiresAt: editingTicket.expiresAt,
            remainingCount: editingTicket.remainingCount,
            usedDates: parsedUsedDates,
            price: ticketPrice,
            memo: editingTicket.memo,
            actor: actorName,
          });
        } else {
          await addTicketRecord({
            memberNo: editingTicket.memberNo,
            ticketType: editingTicket.ticketType,
            expiresAt: editingTicket.expiresAt,
            remainingCount: editingTicket.remainingCount,
            price: ticketPrice,
            memo: editingTicket.memo,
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
      <div className="flex flex-wrap items-center justify-end md:justify-between gap-2">
        <div className="hidden md:block">
          <h1 className="text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
            {viewMode === 'payments' ? '入金一覧' : '券売一覧'}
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
          {viewMode === 'payments' ? (
            <button
              type="button"
              onClick={handleRunFreeeSync}
              disabled={!gasConfigured}
              title={
                gasConfigured
                  ? 'GAS経由でfreee入金同期を実行'
                  : 'GAS_WEBAPP_URLをシークレットに設定すると有効になります'
              }
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-3 text-xs font-semibold text-white disabled:opacity-45 whitespace-nowrap transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>freee入金を手動同期</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openNewTicketModal()}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-3 text-xs font-semibold text-white whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>チケットを発行</span>
            </button>
          )}
        </div>
      </div>

      {viewMode === 'payments' ? (
        <div className="space-y-3 min-w-0">
          {/* Editable Payments List */}
          <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold flex items-center gap-1.5 text-[#3A2930] dark:text-[#F7EDF0]">
                <Wallet className="w-4 h-4 text-[#B94462] dark:text-[#F29EB2]" />
                <span>入金一覧</span>
              </h2>
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  className="inline-flex flex-wrap items-center gap-1"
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
                        className={`min-h-[30px] inline-flex items-center gap-1 rounded border px-2 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                          active
                            ? 'border-[#D45D79] bg-[#FCEEF2] text-[#B94462] dark:border-[#F29EB2] dark:bg-[#3A232B] dark:text-[#F7EDF0]'
                            : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1E161A] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FFF7F9] dark:hover:bg-[#32262C]'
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
                <button
                  type="button"
                  title="追加"
                  aria-label="追加"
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
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#32262C] text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            {visiblePayments.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#8C727D]">入金・返金履歴はまだありません</p>
            ) : (
              <div className="mt-2.5 divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
                {visiblePayments.map((p) => (
                  <div
                    key={p.recordId}
                    className={`py-2 flex items-center justify-between gap-2 text-sm ${
                      p.deleted ? 'opacity-65 bg-[#FDF0F1]/50 dark:bg-[#3A2024]/30 px-1.5 rounded' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono-num text-xs text-[#8C727D] dark:text-[#A48E96] flex items-center gap-1.5 flex-wrap">
                        <span>
                          {formatDateMdW(p.date)} · {memberNameMap.get(p.memberNo) || p.memberNo}
                        </span>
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
                      {p.deleted ? (
                        isDevMode && (
                          <button
                            type="button"
                            onClick={() =>
                              handleTogglePaymentDeleted(
                                p.recordId,
                                `${formatDateMdW(p.date)} ${p.type} ¥${p.amount.toLocaleString()}`,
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
                          onClick={() =>
                            setEditingPayment({
                              recordId: p.recordId,
                              memberNo: p.memberNo,
                              date: p.date,
                              type: p.type,
                              paymentMethod: p.paymentMethod || '',
                              payerName: p.payerName || '',
                              amount: String(p.amount),
                              memo: p.memo,
                              deleted: p.deleted,
                            })
                          }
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
                          {t.memo ? ` · ${t.memo}` : ''}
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
                            onClick={() =>
                              setEditingTicket({
                                ticketId: t.ticketId,
                                memberNo: t.memberNo,
                                ticketType: t.ticketType,
                                expiresAt: t.expiresAt,
                                remainingCount: t.remainingCount,
                                price: t.price ?? 0,
                                usedDatesText: t.usedDates.join(', '),
                                memo: t.memo,
                                deleted: t.deleted,
                              })
                            }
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
                        setEditingTicket({
                          ...editingTicket,
                          ticketType: tt,
                          remainingCount: editingTicket.ticketId
                            ? editingTicket.remainingCount
                            : (master?.usableCount ?? 1),
                          price: editingTicket.ticketId
                            ? editingTicket.price
                            : (master?.price ?? 0),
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
    </div>
  );
};
