import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Cake,
  Camera,
  Check,
  ChevronDown,
  Download,
  Eye,
  FileSpreadsheet,
  Gift,
  Loader2,
  MapPin,
  Pencil,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Ticket,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {DriveMedia} from './DriveMedia';
import {ImageCropperModal} from './ImageCropperModal';
import {LongPressSortableList} from './LongPressSortableList';
import {
  ApiError,
  addAttendanceRecord,
  addPaymentRecord,
  addTicketRecord,
  previewGoogleFormResponses,
  reorderMembers,
  saveAttendanceRecord,
  saveMemberProfile,
  savePaymentRecord,
  saveTicketRecord,
  setRecordDeleted,
  uploadDriveMedia,
} from '../services/apiClient';
import {
  type AttendanceRecord,
  type ConfirmationRequest,
  type FormPreviewResult,
  type FormSyncNewCandidate,
  type FormSyncUpdateCandidate,
  type LineFriendRecord,
  type MemberGender,
  type MemberProfile,
  type PaymentMethod,
  type PaymentRecord,
  type SchoolRecord,
  type TicketMasterRecord,
  type TicketRecord,
  type TicketType,
  type ViewRole,
} from '../types/atelier';
import {
  DEFAULT_TICKET_MASTERS,
  GENDER_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
  RELATION_PRESETS,
  calculateJapaneseGrade,
  calculateMemberDepositBalance,
  combineFullName,
  computeTicketExpiryDate,
  deriveSchoolShortName,
  findTicketMasterByName,
  formatDateListMdW,
  formatDateMdW,
  formatDateTimeMdW,
  formatCircledAge,
  formatGenderSymbol,
  formatMemberNo3Digit,
  formatShortGrade,
  fromDatetimeLocalValue,
  getBirthdayBadgeInfo,
  getFirstNameFurigana,
  hasKanjiInFirstName,
  hasMeaningfulAllergy,
  inferJapaneseNameSplit,
  matchSchoolFromMaster,
  normalizeGender,
  normalizeJapanPhone,
  normalizeMemberIdMatch,
  resolveSchoolShortName,
  sortMembersWithFamilyGrouping,
  toDatetimeLocalValue,
  toHalfWidthKatakana,
} from '../utils/memberUtils';

interface MembersViewProps {
  role: ViewRole;
  isDeveloper?: boolean;
  isMemberAccount?: boolean;
  actorName: string;
  members: MemberProfile[];
  payments: PaymentRecord[];
  tickets: TicketRecord[];
  attendances: AttendanceRecord[];
  schools: SchoolRecord[];
  ticketMasters: TicketMasterRecord[];
  lineFriends?: LineFriendRecord[];
  selectedMemberNo: string;
  onSelectMemberNo: (memberNo: string) => void;
  onRefresh: () => Promise<void>;
  requestConfirm: (req: ConfirmationRequest) => void;
  onNotify: (msg: string) => void;
}

type MemberSortKey = 'sortOrder' | 'furigana' | 'school' | 'grade';

const CUSTOM_RELATION_SENTINEL = '__custom__';
const MUNICIPALITIES = ['すべて', '茅ヶ崎市', '寒川町', '平塚市', '藤沢市'] as const;

const createEmptyMember = (): MemberProfile => ({
  memberNo: '',
  childLastName: '',
  childFirstName: '',
  childName: '',
  furiganaLast: '',
  furiganaFirst: '',
  furigana: '',
  birthDate: '',
  gender: '無回答',
  photoFileId: '',
  schoolName: '',
  grade: '',
  address: '',
  childPhone: '',
  likesStrengths: '',
  dislikesCaution: '',
  healthAllergy: '',
  otherNotes: '',
  guardianLastName: '',
  guardianFirstName: '',
  guardianName: '',
  guardianPhone: '',
  email: '',
  returnMethod: '',
  pickup1Name: '',
  pickup1Relation: '',
  pickup1Phone: '',
  pickup2Name: '',
  pickup2Relation: '',
  pickup2Phone: '',
  snsConsent: '',
  guideCheckedDate: '',
  guideApprovedDate: '',
  firstAttendanceDate: '',
  initialFormSubmittedDate: '',
  firstBookingDate: '',
  initialFeePaidDate: '',
  insuranceRegisteredDate: '',
  lineId: '',
  lineDisplayName: '',
  lineUserId: '',
  soloAttendance: false,
  insuranceNotes: '',
  staffMemo: '',
  familyMemberNos: [],
  sortOrder: 0,
  deleted: false,
});

function hydrateMemberForEdit(
  member: MemberProfile,
  schools: SchoolRecord[],
): MemberProfile {
  const childInferred = inferJapaneseNameSplit(member.childName, member.furigana);
  const childLastName = member.childLastName || childInferred.lastName;
  const childFirstName = member.childFirstName || childInferred.firstName;
  const furiganaLast = member.furiganaLast || childInferred.furiganaLast;
  const furiganaFirst = member.furiganaFirst || childInferred.furiganaFirst;
  const guardInferred = inferJapaneseNameSplit(member.guardianName, '', childLastName);
  const guardianLastName = member.guardianLastName || guardInferred.lastName;
  const guardianFirstName = member.guardianFirstName || guardInferred.firstName;
  const matchedSchool = matchSchoolFromMaster(member.schoolName, schools, member.address);
  return {
    ...member,
    childLastName,
    childFirstName,
    childName: combineFullName(childLastName, childFirstName, member.childName),
    furiganaLast,
    furiganaFirst,
    furigana: combineFullName(furiganaLast, furiganaFirst, member.furigana),
    guardianLastName,
    guardianFirstName,
    guardianName: combineFullName(guardianLastName, guardianFirstName, member.guardianName),
    schoolName: matchedSchool,
    gender: normalizeGender(member.gender) || '無回答',
    grade: calculateJapaneseGrade(member.birthDate) || member.grade,
    childPhone: normalizeJapanPhone(member.childPhone),
    guardianPhone: normalizeJapanPhone(member.guardianPhone),
    pickup1Phone: normalizeJapanPhone(member.pickup1Phone),
    pickup2Phone: normalizeJapanPhone(member.pickup2Phone),
    lineUserId: member.lineUserId || '',
    familyMemberNos: [...(member.familyMemberNos || [])],
  };
}

interface RelationComboInputProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
}

const RelationComboInput: React.FC<RelationComboInputProps> = ({label, value, onChange}) => {
  const isPreset = (RELATION_PRESETS as readonly string[]).includes(value);
  const [customMode, setCustomMode] = useState(() => Boolean(value && !isPreset));
  const selectValue = customMode || (value && !isPreset) ? CUSTOM_RELATION_SENTINEL : value;

  return (
    <div>
      <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
        {label}
      </label>
      <select
        value={selectValue}
        onChange={(e) => {
          const v = e.target.value;
          if (v === CUSTOM_RELATION_SENTINEL) {
            setCustomMode(true);
            if (isPreset) onChange('');
          } else {
            setCustomMode(false);
            onChange(v);
          }
        }}
        className="mt-1 w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm text-[#3A2930] dark:text-[#F7EDF0]"
      >
        <option value="">選択してください</option>
        {RELATION_PRESETS.map((rel) => (
          <option key={rel} value={rel}>
            {rel}
          </option>
        ))}
        <option value={CUSTOM_RELATION_SENTINEL}>その他（テキスト入力）</option>
      </select>
      {(customMode || (value && !isPreset)) && (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="続柄を直接入力（例：いとこ、知人など）"
          className="mt-1.5 w-full min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm text-[#3A2930] dark:text-[#F7EDF0]"
        />
      )}
    </div>
  );
};

export const MembersView: React.FC<MembersViewProps> = ({
  role,
  isDeveloper = false,
  isMemberAccount = false,
  actorName,
  members,
  payments,
  tickets,
  attendances,
  schools,
  ticketMasters,
  lineFriends = [],
  selectedMemberNo,
  onSelectMemberNo,
  onRefresh,
  requestConfirm,
  onNotify,
}) => {
  const isDevMode = role === 'developer';
  const isStaffView = role === 'developer' || role === 'staff';
  const [search, setSearch] = useState('');
  const [familySearch, setFamilySearch] = useState('');
  const [sortKey, setSortKey] = useState<MemberSortKey>('furigana');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [showDeleted, setShowDeleted] = useState(false);
  const [showDeletedSub, setShowDeletedSub] = useState(false);
  const [reorderMode, setReorderMode] = useState(false);
  const [localOrder, setLocalOrder] = useState<MemberProfile[] | null>(null);
  const [editing, setEditing] = useState<MemberProfile | null>(null);
  const [editingOriginalMemberNo, setEditingOriginalMemberNo] = useState<string>('');
  const [editingPassword, setEditingPassword] = useState<string>('');
  const [detailTab, setDetailTab] = useState<'profile' | 'payments' | 'tickets' | 'attendance'>(
    'profile',
  );
  const [cropperOpen, setCropperOpen] = useState(false);

  // Gフォームから取得（新規取得・更新情報プレビューモーダル）
  const [formPreviewOpen, setFormPreviewOpen] = useState(false);
  const [formPreviewLoading, setFormPreviewLoading] = useState(false);
  const [formPreviewError, setFormPreviewError] = useState<string | null>(null);
  const [formPreviewNeedsGasUpdate, setFormPreviewNeedsGasUpdate] = useState(false);
  const [formPreviewData, setFormPreviewData] = useState<FormPreviewResult | null>(null);
  const [formPreviewTab, setFormPreviewTab] = useState<'new' | 'update'>('new');
  const [importingFormKeys, setImportingFormKeys] = useState<Record<string, boolean>>({});
  const [importedFormKeys, setImportedFormKeys] = useState<Record<string, boolean>>({});

  // School selector states inside editor modal
  const [schoolMunicipalityFilter, setSchoolMunicipalityFilter] = useState<string>('すべて');
  const [schoolSearch, setSchoolSearch] = useState('');
  const [schoolPickerOpen, setSchoolPickerOpen] = useState(false);
  const [customSchoolMode, setCustomSchoolMode] = useState(false);
  const [newSchoolShortName, setNewSchoolShortName] = useState('');
  const [newSchoolAddress, setNewSchoolAddress] = useState('');
  const [newSchoolPhone, setNewSchoolPhone] = useState('');

  // Payment add/edit state
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [paymentForm, setPaymentForm] = useState<{
    date: string;
    type: '入金' | '返金';
    paymentMethod: PaymentMethod;
    payerName: string;
    amount: string;
    memo: string;
  }>({
    date: new Date().toISOString().slice(0, 10),
    type: '入金',
    paymentMethod: '銀行振込',
    payerName: '',
    amount: '',
    memo: '',
  });

  const activeTicketMasters = useMemo(() => {
    const source = ticketMasters.length > 0 ? ticketMasters : DEFAULT_TICKET_MASTERS;
    return source.filter((t) => !t.deleted);
  }, [ticketMasters]);

  // Ticket add/edit state
  const [editingTicketId, setEditingTicketId] = useState<string | null>(null);
  const [ticketForm, setTicketForm] = useState<{
    ticketType: TicketType;
    expiresAt: string;
    remainingCount: number;
    price: number;
    usedDatesText: string;
    memo: string;
  }>({
    ticketType: '5回チケット',
    expiresAt: '',
    remainingCount: 5,
    price: 11000,
    usedDatesText: '',
    memo: '',
  });

  // Attendance add/edit state
  const [editingAttendanceId, setEditingAttendanceId] = useState<string | null>(null);
  const [attendanceForm, setAttendanceForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    memo: '',
  });

  const activeSchools = useMemo(() => {
    const seen = new Set<string>();
    const result: SchoolRecord[] = [];
    for (const s of schools) {
      if (s.deleted) continue;
      const trimmedName = String(s.name || '').trim();
      if (!trimmedName || seen.has(trimmedName)) continue;
      seen.add(trimmedName);
      result.push({...s, name: trimmedName});
    }
    return result;
  }, [schools]);

  const schoolMunicipalityOptions = useMemo(() => {
    const base: string[] = [...MUNICIPALITIES];
    for (const s of activeSchools) {
      const m = String(s.municipality || '').trim();
      if (m && !base.includes(m)) {
        base.push(m);
      }
    }
    return base;
  }, [activeSchools]);

  const filteredSchools = useMemo(() => {
    const q = schoolSearch.trim().toLowerCase();
    return activeSchools.filter((s) => {
      if (schoolMunicipalityFilter !== 'すべて') {
        const target = schoolMunicipalityFilter.trim();
        const targetStem = target.replace(/[市区町村]$/, '');
        const m = String(s.municipality || '').trim();
        const addr = String(s.address || '').trim();
        const name = String(s.name || '').trim();
        const cityMatches =
          m === target ||
          (Boolean(m) && Boolean(targetStem) && (m.includes(targetStem) || target.includes(m))) ||
          (!m && Boolean(targetStem) && (addr.includes(targetStem) || name.includes(targetStem)));
        if (!cityMatches) return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.shortName || '').toLowerCase().includes(q) ||
        (s.address || '').toLowerCase().includes(q) ||
        (s.municipality || '').toLowerCase().includes(q) ||
        (s.category || '').toLowerCase().includes(q)
      );
    });
  }, [activeSchools, schoolMunicipalityFilter, schoolSearch]);

  const deletedMemberCount = useMemo(
    () => members.filter((m) => Boolean(m.deleted)).length,
    [members],
  );

  const displayedMembers = useMemo(() => {
    const base = localOrder ?? members;
    const visible =
      isDevMode && showDeleted && !reorderMode ? base : base.filter((m) => !m.deleted);

    if (reorderMode) return visible;

    const q = search.trim().toLowerCase();
    const filtered = !q
      ? visible
      : visible.filter((m) => {
          const shortSch = resolveSchoolShortName(m.schoolName, activeSchools).toLowerCase();
          return (
            m.childName.toLowerCase().includes(q) ||
            m.childLastName.toLowerCase().includes(q) ||
            m.childFirstName.toLowerCase().includes(q) ||
            m.furigana.toLowerCase().includes(q) ||
            m.memberNo.toLowerCase().includes(q) ||
            m.guardianName.toLowerCase().includes(q) ||
            m.schoolName.toLowerCase().includes(q) ||
            shortSch.includes(q) ||
            (m.lineDisplayName || '').toLowerCase().includes(q) ||
            (m.lineUserId || '').toLowerCase().includes(q)
          );
        });

    return sortMembersWithFamilyGrouping(filtered, sortKey, sortDir, activeSchools);
  }, [
    localOrder,
    members,
    isDevMode,
    showDeleted,
    reorderMode,
    search,
    sortKey,
    sortDir,
    activeSchools,
  ]);

  // Connected family component map so consecutive family cards can stick together
  const familyGroupIdByMemberNo = useMemo(() => {
    const map = new Map<string, number>();
    const visited = new Set<number>();
    let groupId = 0;
    for (let i = 0; i < members.length; i++) {
      if (visited.has(i)) continue;
      groupId += 1;
      const queue: number[] = [i];
      visited.add(i);
      while (queue.length > 0) {
        const curIdx = queue.shift()!;
        const cur = members[curIdx];
        map.set(cur.memberNo, groupId);
        const curFam = cur.familyMemberNos || [];
        for (let j = 0; j < members.length; j++) {
          if (visited.has(j)) continue;
          const cand = members[j];
          const candFam = cand.familyMemberNos || [];
          const linked =
            curFam.some((no) => normalizeMemberIdMatch(no, cand.memberNo)) ||
            candFam.some((no) => normalizeMemberIdMatch(no, cur.memberNo));
          if (linked) {
            visited.add(j);
            queue.push(j);
          }
        }
      }
    }
    return map;
  }, [members]);

  const familyAdjacencyByMemberNo = useMemo(() => {
    const map = new Map<string, {index: number; samePrev: boolean; sameNext: boolean}>();
    for (let i = 0; i < displayedMembers.length; i++) {
      const cur = displayedMembers[i];
      const curGid = familyGroupIdByMemberNo.get(cur.memberNo);
      const prevGid = i > 0 ? familyGroupIdByMemberNo.get(displayedMembers[i - 1].memberNo) : undefined;
      const nextGid =
        i < displayedMembers.length - 1
          ? familyGroupIdByMemberNo.get(displayedMembers[i + 1].memberNo)
          : undefined;
      map.set(cur.memberNo, {
        index: i,
        samePrev: Boolean(curGid && prevGid && curGid === prevGid),
        sameNext: Boolean(curGid && nextGid && curGid === nextGid),
      });
    }
    return map;
  }, [displayedMembers, familyGroupIdByMemberNo]);

  const handleSortClick = (nextKey: MemberSortKey) => {
    if (sortKey === nextKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(nextKey);
      setSortDir('asc');
    }
  };

  const buildDefaultTicketForm = (firstBookingDate?: string) => {
    const defaultMaster =
      findTicketMasterByName('5回チケット', activeTicketMasters) ||
      activeTicketMasters[0] ||
      DEFAULT_TICKET_MASTERS[2];
    const today = new Date().toISOString().slice(0, 10);
    return {
      ticketType: defaultMaster.name as TicketType,
      expiresAt: computeTicketExpiryDate(defaultMaster.validityRule, today, firstBookingDate),
      remainingCount: defaultMaster.usableCount,
      price: defaultMaster.price,
      usedDatesText: '',
      memo: '',
    };
  };

  const resetSubForms = (firstBookingDate?: string) => {
    setEditingPaymentId(null);
    setPaymentForm({
      date: new Date().toISOString().slice(0, 10),
      type: '入金',
      paymentMethod: '銀行振込',
      payerName: '',
      amount: '',
      memo: '',
    });
    setEditingTicketId(null);
    setTicketForm(buildDefaultTicketForm(firstBookingDate));
    setEditingAttendanceId(null);
    setAttendanceForm({
      date: new Date().toISOString().slice(0, 10),
      memo: '',
    });
    setShowDeletedSub(false);
  };

  const openEditor = (member: MemberProfile) => {
    const hydrated = hydrateMemberForEdit(member, activeSchools);
    const trimmedSchoolName = hydrated.schoolName.trim();
    const existsInMaster =
      !trimmedSchoolName || activeSchools.some((s) => s.name === trimmedSchoolName);
    setSchoolMunicipalityFilter('すべて');
    setSchoolSearch('');
    setSchoolPickerOpen(false);
    setCustomSchoolMode(!existsInMaster);
    setNewSchoolShortName(existsInMaster ? '' : deriveSchoolShortName(trimmedSchoolName));
    setNewSchoolAddress('');
    setNewSchoolPhone('');
    setDetailTab('profile');
    setEditingOriginalMemberNo(
      hydrated.memberNo ? formatMemberNo3Digit(hydrated.memberNo) || hydrated.memberNo : '',
    );
    setEditingPassword('');
    resetSubForms(hydrated.firstBookingDate);
    setEditing(hydrated);
  };

  const getTicketTotal = (memberNo: string) =>
    tickets
      .filter((t) => normalizeMemberIdMatch(t.memberNo, memberNo) && !t.deleted)
      .reduce((sum, t) => sum + Math.max(0, t.remainingCount), 0);

  const getDisplayGrade = (m: MemberProfile) =>
    calculateJapaneseGrade(m.birthDate) || m.grade || '';

  const handleToggleMemberDeleted = (member: MemberProfile, nextDeleted: boolean) => {
    requestConfirm({
      title: nextDeleted ? 'この会員を削除（非表示）にしますか？' : 'この会員を復元しますか？',
      description: nextDeleted
        ? `${member.childName}さまの削除フラグを有効にします。一覧から非表示になりますが、開発者モードからいつでも復元できます。`
        : `${member.childName}さまの削除フラグを解除し、通常の一覧に復元します。`,
      confirmLabel: nextDeleted ? '削除する' : '復元する',
      destructive: nextDeleted,
      onConfirm: async () => {
        await setRecordDeleted({
          entity: 'member',
          id: member.memberNo,
          deleted: nextDeleted,
          actor: actorName,
        });
        setEditing(null);
        await onRefresh();
        onNotify(
          nextDeleted
            ? `${member.childName}さまを削除（非表示）にしました`
            : `${member.childName}さまを復元しました`,
        );
      },
    });
  };

  const handleSaveMember = () => {
    if (!editing) return;
    const combinedChild = combineFullName(
      editing.childLastName,
      editing.childFirstName,
      editing.childName,
    );
    if (!editing.childLastName.trim() && !editing.childFirstName.trim() && !combinedChild) {
      onNotify('お子さまの姓・名を入力してください');
      return;
    }

    const phoneChecks: Array<[string, string]> = [
      ['お子さんの携帯電話', normalizeJapanPhone(editing.childPhone)],
      ['おうちの方の連絡先', normalizeJapanPhone(editing.guardianPhone)],
      ['お迎え電話番号①', normalizeJapanPhone(editing.pickup1Phone)],
      ['お迎え電話番号②', normalizeJapanPhone(editing.pickup2Phone)],
    ];
    for (const [label, val] of phoneChecks) {
      if (val && !val.startsWith('0')) {
        onNotify(`${label}は0から始まる番号で入力してください`);
        return;
      }
    }
    const normalizedNewSchoolPhone = normalizeJapanPhone(newSchoolPhone);
    if (customSchoolMode && normalizedNewSchoolPhone && !normalizedNewSchoolPhone.startsWith('0')) {
      onNotify('新規学校の電話番号は0から始まる番号で入力してください');
      return;
    }

    const normalizedMemberNo = editing.memberNo.trim()
      ? formatMemberNo3Digit(editing.memberNo.trim())
      : '';
    if (normalizedMemberNo && !/^\d{3,}$/.test(normalizedMemberNo)) {
      onNotify('会員番号は3桁の数字（例: 001）で入力してください（空欄で自動採番）');
      return;
    }

    const prepared: MemberProfile = {
      ...editing,
      memberNo: normalizedMemberNo,
      childName: combinedChild,
      furigana: combineFullName(editing.furiganaLast, editing.furiganaFirst, editing.furigana),
      guardianName: combineFullName(
        editing.guardianLastName,
        editing.guardianFirstName,
        editing.guardianName,
      ),
      gender: normalizeGender(editing.gender) || '無回答',
      grade: calculateJapaneseGrade(editing.birthDate) || editing.grade,
      childPhone: normalizeJapanPhone(editing.childPhone),
      guardianPhone: normalizeJapanPhone(editing.guardianPhone),
      pickup1Phone: normalizeJapanPhone(editing.pickup1Phone),
      pickup2Phone: normalizeJapanPhone(editing.pickup2Phone),
    };

    const memberNoChanged = Boolean(
      isStaffView &&
        editingOriginalMemberNo &&
        normalizedMemberNo &&
        !normalizeMemberIdMatch(editingOriginalMemberNo, normalizedMemberNo),
    );

    const isNewSchool =
      Boolean(prepared.schoolName.trim()) &&
      !activeSchools.some((s) => s.name === prepared.schoolName.trim());

    const descParts: string[] = [];
    if (memberNoChanged) {
      descParts.push(
        `会員番号を ${editingOriginalMemberNo} → ${normalizedMemberNo} に変更します（入金履歴・チケット・参加履歴・家族・スタッフ紐づけも自動で連動更新されます）。`,
      );
    }
    if (isNewSchool) {
      descParts.push(
        `${prepared.childName}さまの情報を会員名簿へ保存し、新しい学校「${prepared.schoolName}」をマスタ（学校タブ）へ追加します。`,
      );
    } else if (!memberNoChanged) {
      descParts.push(`${prepared.childName}さまの情報を会員名簿スプレッドシートへ保存します。`);
    }

    requestConfirm({
      title: '会員プロフィールを保存しますか？',
      description: descParts.join(' '),
      confirmLabel: '保存する',
      onConfirm: async () => {
        const prevNo = editingOriginalMemberNo;
        const saved = await saveMemberProfile(
          prepared,
          actorName,
          isNewSchool
            ? {
                name: prepared.schoolName.trim(),
                shortName:
                  newSchoolShortName.trim() || deriveSchoolShortName(prepared.schoolName.trim()),
                address: newSchoolAddress.trim(),
                phone: normalizedNewSchoolPhone,
              }
            : undefined,
          prevNo || undefined,
          editingPassword.trim() || undefined,
        );
        if (memberNoChanged && prevNo && normalizeMemberIdMatch(selectedMemberNo, prevNo)) {
          onSelectMemberNo(saved.member.memberNo);
        }
        setEditing(null);
        setEditingOriginalMemberNo('');
        setEditingPassword('');
        await onRefresh();
        if (memberNoChanged) {
          const sum = saved.cascadeSummary;
          const details: string[] = [];
          if (sum) {
            if (sum.familyMembers > 0) details.push(`家族:${sum.familyMembers}件`);
            if (sum.payments > 0) details.push(`入金:${sum.payments}件`);
            if (sum.tickets > 0) details.push(`チケット:${sum.tickets}件`);
            if (sum.attendances > 0) details.push(`参加:${sum.attendances}件`);
            if ((sum.contacts ?? 0) > 0) details.push(`連絡:${sum.contacts}件`);
            if (sum.staff > 0) details.push(`スタッフ:${sum.staff}件`);
            if (sum.otherSheets > 0) details.push(`その他:${sum.otherSheets}件`);
          }
          const detailSuffix = details.length > 0 ? `（${details.join(' / ')}）` : '';
          onNotify(
            `会員番号を ${prevNo} → ${saved.member.memberNo} に変更し関連テーブルを更新しました${detailSuffix}`,
          );
        } else {
          onNotify(
            isNewSchool ? '会員情報と新規学校マスタを保存しました' : '会員情報を保存しました',
          );
        }
      },
    });
  };

  const handlePhotoCropped = (result: {base64Data: string; mimeType: string; fileName: string}) => {
    setCropperOpen(false);
    if (!editing) return;
    requestConfirm({
      title: '顔写真をGoogleドライブへ保存しますか？',
      description: `クロップした顔写真（${result.fileName}）を「参加者プロフィール写真」フォルダに保存し、会員情報へ紐づけます。`,
      confirmLabel: 'アップロードする',
      onConfirm: async () => {
        const res = await uploadDriveMedia({
          folder: 'profile',
          fileName: result.fileName,
          mimeType: result.mimeType,
          base64Data: result.base64Data,
          actor: actorName,
        });
        setEditing((prev) => (prev ? {...prev, photoFileId: res.file.id} : prev));
        onNotify('顔写真をGoogleドライブへ保存しました（「保存する」で名簿に反映）');
      },
    });
  };

  const loadFormPreview = async () => {
    setFormPreviewOpen(true);
    setFormPreviewLoading(true);
    setFormPreviewError(null);
    setFormPreviewNeedsGasUpdate(false);
    setImportedFormKeys({});
    try {
      const res = await previewGoogleFormResponses();
      setFormPreviewData(res);
      if (res.newCandidates.length > 0) {
        setFormPreviewTab('new');
      } else if (res.updateCandidates.length > 0) {
        setFormPreviewTab('update');
      } else {
        setFormPreviewTab('new');
      }
    } catch (err) {
      setFormPreviewData(null);
      if (err instanceof ApiError) {
        setFormPreviewError(err.message);
        setFormPreviewNeedsGasUpdate(Boolean(err.needsGasUpdate));
      } else {
        setFormPreviewError(
          err instanceof Error ? err.message : 'Gフォーム回答の読み込みに失敗しました',
        );
      }
    } finally {
      setFormPreviewLoading(false);
    }
  };

  const handleSyncForms = () => {
    void loadFormPreview();
  };

  const handleImportNewCandidate = async (item: FormSyncNewCandidate) => {
    if (importingFormKeys[item.responseKey] || importedFormKeys[item.responseKey]) return;
    setImportingFormKeys((prev) => ({...prev, [item.responseKey]: true}));
    try {
      const payload: MemberProfile = {
        ...createEmptyMember(),
        ...item.memberData,
        memberNo: '',
        deleted: false,
      };
      const saved = await saveMemberProfile(payload, actorName);
      await onRefresh();
      setImportedFormKeys((prev) => ({...prev, [item.responseKey]: true}));
      onNotify(
        `${item.childName} を新規会員（${formatMemberNo3Digit(saved.member.memberNo)}）として取得しました`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '新規取得に失敗しました');
    } finally {
      setImportingFormKeys((prev) => ({...prev, [item.responseKey]: false}));
    }
  };

  const handleImportUpdateCandidate = async (item: FormSyncUpdateCandidate) => {
    if (importingFormKeys[item.responseKey] || importedFormKeys[item.responseKey]) return;
    setImportingFormKeys((prev) => ({...prev, [item.responseKey]: true}));
    try {
      await saveMemberProfile(item.mergedMember, actorName);
      await onRefresh();
      setImportedFormKeys((prev) => ({...prev, [item.responseKey]: true}));
      onNotify(
        `${item.childName}（${formatMemberNo3Digit(item.memberNo)}）の更新情報を取得しました`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '更新情報の取得に失敗しました');
    } finally {
      setImportingFormKeys((prev) => ({...prev, [item.responseKey]: false}));
    }
  };

  const handleCommitReorder = () => {
    if (!localOrder) {
      setReorderMode(false);
      return;
    }
    const ids = localOrder.map((m) => m.memberNo);
    requestConfirm({
      title: '会員一覧の並び順を保存しますか？',
      description: `${ids.length}名の会員表示順をスプレッドシートへ保存します。`,
      confirmLabel: '並び順を保存',
      onConfirm: async () => {
        await reorderMembers(ids, actorName);
        setLocalOrder(null);
        setReorderMode(false);
        await onRefresh();
        onNotify('会員一覧の並び順を保存しました');
      },
    });
  };

  // ============================================
  // 会員モード (Member / Family Portal View)
  // ============================================
  if (role === 'member') {
    const activeMembers = members.filter((m) => !m.deleted);
    const activeMember =
      activeMembers.find((m) => m.memberNo === selectedMemberNo) || activeMembers[0] || null;
    const myTickets = activeMember
      ? tickets.filter((t) => t.memberNo === activeMember.memberNo && !t.deleted)
      : [];
    const myAttendances = activeMember
      ? attendances.filter((a) => a.memberNo === activeMember.memberNo && !a.deleted)
      : [];
    const familyTotalTickets = activeMembers.reduce(
      (sum, m) => sum + getTicketTotal(m.memberNo),
      0,
    );
    const otherFamilyNames = activeMember
      ? activeMembers
          .filter((m) => m.memberNo !== activeMember.memberNo)
          .map((m) => m.childName)
      : [];

    return (
      <div className="space-y-3">
        <div
          className={`${
            activeMembers.length > 1 ? 'flex' : 'hidden md:flex'
          } flex-col gap-2 sm:flex-row sm:items-end sm:justify-between`}
        >
          <div className="hidden md:block">
            <h1 className="text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
              プロフィール・ご家族情報
            </h1>
          </div>
          {activeMembers.length > 1 && (
            <div className="inline-flex items-center gap-2 rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] px-3 py-1.5 text-xs">
              <Users className="w-3.5 h-3.5 text-[#B94462] dark:text-[#F29EB2]" />
              <span className="text-[#6E5660] dark:text-[#CBB6BE]">
                ご家族 {activeMembers.length}名
              </span>
              <span className="text-[#E6C2CE] dark:text-[#54404A]">|</span>
              <span className="font-mono-num font-bold text-[#B94462] dark:text-[#F29EB2]">
                合計残 {familyTotalTickets} 回
              </span>
            </div>
          )}
        </div>

        {/* Family Roster Strip: view & edit button for EVERY family member */}
        {activeMembers.length > 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {activeMembers.map((fm) => {
              const isSelected = activeMember?.memberNo === fm.memberNo;
              const fmGrade = formatShortGrade(getDisplayGrade(fm));
              const fmGender = formatGenderSymbol(fm.gender);
              const fmSchool = resolveSchoolShortName(fm.schoolName, activeSchools);
              const fmKana = getFirstNameFurigana(fm);
              const fmRem = getTicketTotal(fm.memberNo);
              return (
                <div
                  key={fm.memberNo}
                  onClick={() => onSelectMemberNo(fm.memberNo)}
                  className={`flex items-center justify-between gap-2.5 rounded-md border p-2.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-[#D45D79] dark:border-[#F29EB2] bg-[#FDEBF0]/70 dark:bg-[#3A232B]/70'
                      : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] hover:border-[#E4AEBF] dark:hover:border-[#6B4F5C]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <DriveMedia
                      fileId={fm.photoFileId}
                      alt={fm.childName}
                      fallbackKind="avatar"
                      className="w-10 h-10 rounded-full border border-[#F1D6DF] dark:border-[#44343C] shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                        {fm.childName}
                        {fmKana && (
                          <span className="font-normal text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                            ({fmKana})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#6E5660] dark:text-[#CBB6BE] truncate">
                        {`${fmGrade}${fmGender}${fmSchool}` || fm.memberNo}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono-num text-xs font-bold text-[#B94462] dark:text-[#F29EB2]">
                      残{fmRem}回
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectMemberNo(fm.memberNo);
                        openEditor(fm);
                      }}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-2 text-xs font-semibold text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#3F2630]"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>編集</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!activeMember ? (
          <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-6 text-center">
            <p className="text-sm font-semibold">対象の会員プロフィールが登録されていません</p>
            <p className="mt-1 text-xs text-[#8C727D] dark:text-[#A48E96]">
              初回登録フォーム送信後、名簿に反映されるとこちらで確認できます。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* Profile Summary Card */}
            <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5 space-y-3">
              <div className="flex items-center gap-3">
                <DriveMedia
                  fileId={activeMember.photoFileId}
                  alt={activeMember.childName}
                  fallbackKind="avatar"
                  className="w-14 h-14 rounded-full border border-[#F1D6DF] dark:border-[#44343C] shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-mono-num text-xs text-[#8C727D] dark:text-[#A48E96]">
                    {activeMember.memberNo}
                  </div>
                  <div className="text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                    {activeMember.childName}
                  </div>
                  <div className="text-xs text-[#8C727D] dark:text-[#A48E96]">
                    {activeMember.furigana}
                    {getDisplayGrade(activeMember) ? ` · ${getDisplayGrade(activeMember)}` : ''}
                  </div>
                </div>
              </div>

              <dl className="divide-y divide-[#F7E5EC] dark:divide-[#382B31] text-xs">
                {[
                  [
                    '学校名',
                    activeMember.schoolName
                      ? `${activeMember.schoolName}（${resolveSchoolShortName(
                          activeMember.schoolName,
                          activeSchools,
                        )}）`
                      : '',
                  ],
                  ['生年月日', activeMember.birthDate ? formatDateMdW(activeMember.birthDate) : ''],
                  ['学年（自動計算）', getDisplayGrade(activeMember)],
                  ['性別', activeMember.gender],
                  ['おうちの方', activeMember.guardianName],
                  ['ご連絡先', normalizeJapanPhone(activeMember.guardianPhone)],
                  ['帰宅方法', activeMember.returnMethod],
                  ['健康・アレルギー', activeMember.healthAllergy],
                  ['好きなこと・得意なこと', activeMember.likesStrengths],
                  ...(otherFamilyNames.length > 0
                    ? [['ご家族', otherFamilyNames.join('、')]]
                    : []),
                ].map(([label, value]) => (
                  <div key={label} className="py-1.5 flex justify-between gap-3">
                    <dt className="text-xs text-[#8C727D] dark:text-[#A48E96] shrink-0">{label}</dt>
                    <dd className="text-right text-[#3A2930] dark:text-[#F7EDF0] break-words">
                      {value || '—'}
                    </dd>
                  </div>
                ))}
              </dl>

              <button
                type="button"
                onClick={() => openEditor(activeMember)}
                className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#32262C] text-xs font-semibold text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FDEBF0] dark:hover:bg-[#3F2630] transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{activeMember.childName}のプロフィール・顔写真を編集</span>
              </button>
            </div>

            {/* Tickets & Attendance */}
            <div className="lg:col-span-2 space-y-3">
              <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                    {activeMember.childName}のチケット残高・購入履歴
                  </h2>
                  <div className="font-mono-num text-lg font-bold text-[#B94462] dark:text-[#F29EB2]">
                    残り {getTicketTotal(activeMember.memberNo)} 回
                  </div>
                </div>

                {myTickets.length === 0 ? (
                  <p className="mt-2.5 text-xs text-[#8C727D] dark:text-[#A48E96]">
                    チケット履歴はまだありません。
                  </p>
                ) : (
                  <div className="mt-2.5 divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
                    {myTickets.map((t) => (
                      <div
                        key={t.ticketId}
                        className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                      >
                        <div>
                          <div className="text-sm font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                            {t.ticketType}
                          </div>
                          <div className="text-xs text-[#8C727D] dark:text-[#A48E96] font-mono-num">
                            有効期限: {t.expiresAt ? formatDateMdW(t.expiresAt) : '設定なし'}
                            {t.usedDates.length > 0 ? ` · 使用日: ${formatDateListMdW(t.usedDates)}` : ''}
                          </div>
                        </div>
                        <div className="font-mono-num text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                          残 {t.remainingCount} 回
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3.5">
                <h2 className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                  {activeMember.childName}の参加履歴
                </h2>
                {myAttendances.length === 0 ? (
                  <p className="mt-2.5 text-xs text-[#8C727D] dark:text-[#A48E96]">
                    参加履歴はまだありません。
                  </p>
                ) : (
                  <div className="mt-2.5 divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
                    {myAttendances.map((a) => (
                      <div
                        key={a.attendanceId}
                        className="py-2 flex items-center justify-between text-sm"
                      >
                        <span className="font-mono-num font-medium">{formatDateMdW(a.date)}</span>
                        <span className="text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                          {a.memo || '参加'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Member Profile Edit Modal (Non-staff fields only) */}
        {editing && renderEditorModal()}
        <ImageCropperModal
          open={cropperOpen}
          title="顔写真のクロップ"
          onClose={() => setCropperOpen(false)}
          onCropped={handlePhotoCropped}
        />
      </div>
    );
  }

  // ============================================
  // 管理スタッフ・開発者向け画面 (Staff / Developer Member Roster)
  // ============================================
  function renderEditorModal() {
    if (!editing) return null;
    const isStaff = isStaffView;
    const allMemberPayments = payments.filter((p) =>
      normalizeMemberIdMatch(p.memberNo, editing.memberNo),
    );
    const allMemberTickets = tickets.filter((t) =>
      normalizeMemberIdMatch(t.memberNo, editing.memberNo),
    );
    const allMemberAttendances = attendances.filter((a) =>
      normalizeMemberIdMatch(a.memberNo, editing.memberNo),
    );

    const activePaymentsCount = allMemberPayments.filter((p) => !p.deleted).length;
    const activeTicketsCount = allMemberTickets.filter((t) => !t.deleted).length;
    const activeAttendancesCount = allMemberAttendances.filter((a) => !a.deleted).length;

    const deletedPaymentsCount = allMemberPayments.length - activePaymentsCount;
    const deletedTicketsCount = allMemberTickets.length - activeTicketsCount;
    const deletedAttendancesCount = allMemberAttendances.length - activeAttendancesCount;

    const visiblePayments =
      isDevMode && showDeletedSub
        ? allMemberPayments
        : allMemberPayments.filter((p) => !p.deleted);
    const visibleTickets =
      isDevMode && showDeletedSub
        ? allMemberTickets
        : allMemberTickets.filter((t) => !t.deleted);
    const visibleAttendances =
      isDevMode && showDeletedSub
        ? allMemberAttendances
        : allMemberAttendances.filter((a) => !a.deleted);

    const depositSummary = calculateMemberDepositBalance(
      editing.memberNo,
      payments,
      tickets,
      editingTicketId || undefined,
    );
    const projectedBalanceAfterTicket = depositSummary.balance - Math.max(0, Number(ticketForm.price) || 0);
    const selectedTicketMaster = findTicketMasterByName(ticketForm.ticketType, activeTicketMasters);

    const computedGrade = calculateJapaneseGrade(editing.birthDate);
    const matchedSchool = activeSchools.find((s) => s.name === editing.schoolName.trim());

    const field = (
      label: string,
      key: keyof MemberProfile,
      type: 'text' | 'date' | 'datetime-local' | 'email' | 'tel' | 'textarea' = 'text',
      placeholder?: string,
    ) => (
      <div key={String(key)}>
        <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
          {label}
        </label>
        {type === 'textarea' ? (
          <textarea
            rows={2}
            value={String(editing[key] ?? '')}
            onChange={(e) => setEditing({...editing, [key]: e.target.value})}
            placeholder={placeholder}
            className="mt-1 w-full rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] p-2 text-sm text-[#3A2930] dark:text-[#F7EDF0]"
          />
        ) : type === 'tel' ? (
          <input
            type="tel"
            inputMode="tel"
            value={String(editing[key] ?? '')}
            onChange={(e) => setEditing({...editing, [key]: e.target.value})}
            onBlur={(e) =>
              setEditing({...editing, [key]: normalizeJapanPhone(e.target.value)})
            }
            placeholder={placeholder || '090-0000-0000'}
            className="mt-1 w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num text-[#3A2930] dark:text-[#F7EDF0]"
          />
        ) : type === 'datetime-local' ? (
          <input
            type="datetime-local"
            value={toDatetimeLocalValue(String(editing[key] ?? ''))}
            onChange={(e) =>
              setEditing({...editing, [key]: fromDatetimeLocalValue(e.target.value)})
            }
            className="mt-1 w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num text-[#3A2930] dark:text-[#F7EDF0]"
          />
        ) : (
          <input
            type={type}
            value={String(editing[key] ?? '')}
            onChange={(e) => setEditing({...editing, [key]: e.target.value})}
            placeholder={placeholder}
            className="mt-1 w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm text-[#3A2930] dark:text-[#F7EDF0]"
          />
        )}
      </div>
    );

    const handleSubmitPayment = () => {
      if (!paymentForm.amount) {
        onNotify('金額を入力してください');
        return;
      }
      const isEdit = Boolean(editingPaymentId);
      const normalizedPayer = toHalfWidthKatakana(paymentForm.payerName);
      const extraInfo = [paymentForm.paymentMethod, normalizedPayer].filter(Boolean).join(' / ');
      requestConfirm({
        title: isEdit ? '入金返金履歴を更新しますか？' : '入金返金履歴を追加しますか？',
        description: `${editing.childName}さまの ${paymentForm.type} ¥${Number(
          paymentForm.amount,
        ).toLocaleString()}${extraInfo ? `（${extraInfo}）` : ''} を${isEdit ? '更新' : '記録'}します。`,
        confirmLabel: isEdit ? '更新する' : '記録する',
        onConfirm: async () => {
          if (editingPaymentId) {
            await savePaymentRecord({
              recordId: editingPaymentId,
              memberNo: editing.memberNo,
              date: paymentForm.date,
              type: paymentForm.type,
              paymentMethod: paymentForm.paymentMethod,
              payerName: normalizedPayer,
              amount: Number(paymentForm.amount),
              memo: paymentForm.memo,
              actor: actorName,
            });
          } else {
            await addPaymentRecord({
              memberNo: editing.memberNo,
              date: paymentForm.date,
              type: paymentForm.type,
              paymentMethod: paymentForm.paymentMethod,
              payerName: normalizedPayer,
              amount: Number(paymentForm.amount),
              memo: paymentForm.memo,
              actor: actorName,
            });
          }
          setEditingPaymentId(null);
          setPaymentForm({
            date: new Date().toISOString().slice(0, 10),
            type: '入金',
            paymentMethod: '銀行振込',
            payerName: '',
            amount: '',
            memo: '',
          });
          await onRefresh();
          onNotify(isEdit ? '入金返金履歴を更新しました' : '入金返金履歴を記録しました');
        },
      });
    };

    const handleTogglePaymentDeleted = (p: PaymentRecord, nextDeleted: boolean) => {
      requestConfirm({
        title: nextDeleted ? 'この入金返金履歴を削除しますか？' : 'この入金返金履歴を復元しますか？',
        description: `${formatDateMdW(p.date)} ${p.type} ¥${p.amount.toLocaleString()} の削除フラグを${
          nextDeleted ? '有効（非表示）' : '解除（復元）'
        }にします。`,
        confirmLabel: nextDeleted ? '削除する' : '復元する',
        destructive: nextDeleted,
        onConfirm: async () => {
          await setRecordDeleted({
            entity: 'payment',
            id: p.recordId,
            deleted: nextDeleted,
            actor: actorName,
          });
          if (editingPaymentId === p.recordId) {
            setEditingPaymentId(null);
            setPaymentForm({
              date: new Date().toISOString().slice(0, 10),
              type: '入金',
              paymentMethod: '銀行振込',
              payerName: '',
              amount: '',
              memo: '',
            });
          }
          await onRefresh();
          onNotify(nextDeleted ? '入金返金履歴を削除しました' : '入金返金履歴を復元しました');
        },
      });
    };

    const handleSubmitTicket = () => {
      const isEdit = Boolean(editingTicketId);
      const parsedUsedDates = ticketForm.usedDatesText
        .split(/[,、\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const ticketPrice = Math.max(0, Number(ticketForm.price) || 0);
      const afterBal = depositSummary.balance - ticketPrice;
      const balanceNote =
        afterBal < 0
          ? `（入金残高が不足するため発行後の残高は -¥${Math.abs(afterBal).toLocaleString()} のマイナス計算となります）`
          : `（発行後の入金残高: ¥${afterBal.toLocaleString()}）`;
      requestConfirm({
        title: isEdit ? 'チケット購入履歴を更新しますか？' : 'チケットを発行しますか？',
        description: `${editing.childName}さまの「${ticketForm.ticketType}」（残 ${ticketForm.remainingCount}回 / ¥${ticketPrice.toLocaleString()}）を${
          isEdit ? '更新' : '発行'
        }します。${balanceNote}`,
        confirmLabel: isEdit ? '更新する' : '発行する',
        onConfirm: async () => {
          if (editingTicketId) {
            await saveTicketRecord({
              ticketId: editingTicketId,
              memberNo: editing.memberNo,
              ticketType: ticketForm.ticketType,
              expiresAt: ticketForm.expiresAt,
              remainingCount: ticketForm.remainingCount,
              usedDates: parsedUsedDates,
              price: ticketPrice,
              memo: ticketForm.memo,
              actor: actorName,
            });
          } else {
            await addTicketRecord({
              memberNo: editing.memberNo,
              ticketType: ticketForm.ticketType,
              expiresAt: ticketForm.expiresAt,
              remainingCount: ticketForm.remainingCount,
              price: ticketPrice,
              memo: ticketForm.memo,
              actor: actorName,
            });
          }
          setEditingTicketId(null);
          setTicketForm(buildDefaultTicketForm(editing.firstBookingDate));
          await onRefresh();
          onNotify(isEdit ? 'チケット購入履歴を更新しました' : 'チケットを発行しました');
        },
      });
    };

    const handleToggleTicketDeleted = (t: TicketRecord, nextDeleted: boolean) => {
      requestConfirm({
        title: nextDeleted ? 'このチケット履歴を削除しますか？' : 'このチケット履歴を復元しますか？',
        description: `${t.ticketType}（残 ${t.remainingCount}回）の削除フラグを${
          nextDeleted ? '有効（非表示）' : '解除（復元）'
        }にします。`,
        confirmLabel: nextDeleted ? '削除する' : '復元する',
        destructive: nextDeleted,
        onConfirm: async () => {
          await setRecordDeleted({
            entity: 'ticket',
            id: t.ticketId,
            deleted: nextDeleted,
            actor: actorName,
          });
          if (editingTicketId === t.ticketId) {
            setEditingTicketId(null);
            setTicketForm(buildDefaultTicketForm(editing.firstBookingDate));
          }
          await onRefresh();
          onNotify(nextDeleted ? 'チケット履歴を削除しました' : 'チケット履歴を復元しました');
        },
      });
    };

    const handleSubmitAttendance = () => {
      if (!attendanceForm.date) {
        onNotify('参加日を入力してください');
        return;
      }
      const isEdit = Boolean(editingAttendanceId);
      requestConfirm({
        title: isEdit ? '参加履歴を更新しますか？' : '参加履歴を追加しますか？',
        description: `${editing.childName}さまの ${formatDateMdW(attendanceForm.date)} の参加履歴を${
          isEdit ? '更新' : '記録'
        }します。`,
        confirmLabel: isEdit ? '更新する' : '追加する',
        onConfirm: async () => {
          if (editingAttendanceId) {
            await saveAttendanceRecord({
              attendanceId: editingAttendanceId,
              memberNo: editing.memberNo,
              date: attendanceForm.date,
              participantName: editing.childName,
              memo: attendanceForm.memo,
              actor: actorName,
            });
          } else {
            await addAttendanceRecord({
              memberNo: editing.memberNo,
              date: attendanceForm.date,
              participantName: editing.childName,
              memo: attendanceForm.memo,
              actor: actorName,
            });
          }
          setEditingAttendanceId(null);
          setAttendanceForm({date: new Date().toISOString().slice(0, 10), memo: ''});
          await onRefresh();
          onNotify(isEdit ? '参加履歴を更新しました' : '参加履歴を追加しました');
        },
      });
    };

    const handleToggleAttendanceDeleted = (a: AttendanceRecord, nextDeleted: boolean) => {
      requestConfirm({
        title: nextDeleted ? 'この参加履歴を削除しますか？' : 'この参加履歴を復元しますか？',
        description: `${formatDateMdW(a.date)} の参加履歴の削除フラグを${
          nextDeleted ? '有効（非表示）' : '解除（復元）'
        }にします。`,
        confirmLabel: nextDeleted ? '削除する' : '復元する',
        destructive: nextDeleted,
        onConfirm: async () => {
          await setRecordDeleted({
            entity: 'attendance',
            id: a.attendanceId,
            deleted: nextDeleted,
            actor: actorName,
          });
          if (editingAttendanceId === a.attendanceId) {
            setEditingAttendanceId(null);
            setAttendanceForm({date: new Date().toISOString().slice(0, 10), memo: ''});
          }
          await onRefresh();
          onNotify(nextDeleted ? '参加履歴を削除しました' : '参加履歴を復元しました');
        },
      });
    };

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
        data-no-swipe="true"
      >
        <div className="w-full max-w-4xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
          {/* Sticky Top Action Header */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                  {combineFullName(editing.childLastName, editing.childFirstName, editing.childName) ||
                    '新規会員プロフィール'}
                </h2>
                {editing.deleted && (
                  <span className="text-[11px] font-semibold text-[#B93A48] dark:text-[#F2909A] shrink-0">
                    削除済
                  </span>
                )}
              </div>
              {editing.memberNo && (
                <p className="font-mono-num text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                  会員番号 {editing.memberNo}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {isStaff && editing.memberNo && (
                editing.deleted ? (
                  isDevMode && (
                    <button
                      type="button"
                      onClick={() => handleToggleMemberDeleted(editing, false)}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2.5 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0] hover:bg-[#ECE1F7] dark:hover:bg-[#3D2D52]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>復元</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => handleToggleMemberDeleted(editing, true)}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-2.5 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A] hover:bg-[#FCE3E6] dark:hover:bg-[#49272C]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>削除</span>
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setEditingPassword('');
                }}
                className="min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={handleSaveMember}
                className="min-h-[34px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-3.5 text-xs font-semibold text-white transition-colors"
              >
                保存する
              </button>
            </div>
          </div>

          {/* Scrollable Modal Body */}
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3">
            {/* PROFILE */}
            <div className="space-y-4">
                {/* Cropped Photo Section */}
                <div className="flex items-center gap-3">
                  <DriveMedia
                    fileId={editing.photoFileId}
                    alt={editing.childName || '顔写真'}
                    fallbackKind="avatar"
                    className="w-16 h-16 rounded-full border border-[#E6C2CE] dark:border-[#54404A] shrink-0"
                  />
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setCropperOpen(true)}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#B94462] dark:text-[#F29EB2]" />
                      <span>顔写真をクロップしてアップロード</span>
                    </button>
                  </div>
                </div>

                {/* お子さまの情報 */}
                <div>
                  <h3 className="text-xs font-bold text-[#3A2930] dark:text-[#F7EDF0] mb-2">
                    お子さまの情報
                  </h3>

                  {/* 会員番号 + 姓・名分割 + ふりがな（せい・めい） */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {isStaff ? (
                      field('会員番号', 'memberNo', 'text', '例: 001')
                    ) : (
                      <div>
                        <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                          会員番号
                        </label>
                        <div className="mt-1 min-h-[36px] flex items-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FCEEF2]/70 dark:bg-[#1C1518] px-2.5 text-sm font-mono-num">
                          {editing.memberNo || '—'}
                        </div>
                      </div>
                    )}

                    {/* 会員ログインパスワード */}
                    <div>
                      <div className="flex items-center justify-between gap-1.5">
                        <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                          パスワード（変更時のみ入力）
                        </label>
                        <span
                          className={`text-[10px] font-semibold ${
                            editing.hasPassword
                              ? 'text-[#3F7B58] dark:text-[#8CD2A9]'
                              : 'text-[#8C727D] dark:text-[#A48E96]'
                          }`}
                        >
                          {editing.hasPassword ? '設定済み' : '未設定'}
                        </span>
                      </div>
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={editingPassword}
                        onChange={(e) => setEditingPassword(e.target.value)}
                        placeholder={
                          editing.hasPassword
                            ? '変更時のみ入力（空欄で維持）'
                            : 'パスワードを入力（安全に保存）'
                        }
                        className="mt-1 w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                      />
                    </div>

                    {/* お子さまの姓・名 */}
                    <div>
                      <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                        お子さまの姓・名
                      </label>
                      <div className="mt-1 grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={editing.childLastName}
                          onChange={(e) => {
                            const last = e.target.value;
                            setEditing({
                              ...editing,
                              childLastName: last,
                              childName: combineFullName(last, editing.childFirstName),
                            });
                          }}
                          placeholder="姓（例: 山田）"
                          className="w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm"
                        />
                        <input
                          type="text"
                          value={editing.childFirstName}
                          onChange={(e) => {
                            const first = e.target.value;
                            setEditing({
                              ...editing,
                              childFirstName: first,
                              childName: combineFullName(editing.childLastName, first),
                            });
                          }}
                          placeholder="名（例: 太郎）"
                          className="w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm"
                        />
                      </div>
                    </div>

                    {/* 姓ふりがな・名ふりがな */}
                    <div>
                      <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                        姓ふりがな・名ふりがな
                      </label>
                      <div className="mt-1 grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={editing.furiganaLast}
                          onChange={(e) => {
                            const last = e.target.value;
                            setEditing({
                              ...editing,
                              furiganaLast: last,
                              furigana: combineFullName(last, editing.furiganaFirst),
                            });
                          }}
                          placeholder="姓ふりがな（やまだ）"
                          className="w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm"
                        />
                        <input
                          type="text"
                          value={editing.furiganaFirst}
                          onChange={(e) => {
                            const first = e.target.value;
                            setEditing({
                              ...editing,
                              furiganaFirst: first,
                              furigana: combineFullName(editing.furiganaLast, first),
                            });
                          }}
                          placeholder="名ふりがな（たろう）"
                          className="w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm"
                        />
                      </div>
                    </div>

                    {/* 生年月日（変更時に学年を自動計算） */}
                    <div>
                      <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                        生年月日
                      </label>
                      <input
                        type="date"
                        value={editing.birthDate}
                        onChange={(e) => {
                          const nextBirth = e.target.value;
                          const nextGrade = calculateJapaneseGrade(nextBirth);
                          setEditing({
                            ...editing,
                            birthDate: nextBirth,
                            grade: nextGrade || editing.grade,
                          });
                        }}
                        className="mt-1 w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                      />
                    </div>

                    {/* 学年（生年月日から自動計算） */}
                    <div>
                      <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                        学年（生年月日から自動計算）
                      </label>
                      <div className="mt-1 min-h-[36px] flex items-center justify-between rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FCEEF2]/70 dark:bg-[#1C1518] px-2.5 text-sm">
                        <span className="font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                          {computedGrade || editing.grade || '—'}
                        </span>
                        <span className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                          {computedGrade ? '自動計算' : '生年月日を入力'}
                        </span>
                      </div>
                    </div>

                    {/* 性別（選択式：男の子 / 女の子 / 無回答） */}
                    <div>
                      <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                        性別
                      </label>
                      <div className="mt-1 grid grid-cols-3 gap-1">
                        {GENDER_OPTIONS.map((opt) => {
                          const active = editing.gender === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setEditing({...editing, gender: opt as MemberGender})}
                              className={`min-h-[36px] rounded border text-xs font-semibold transition-colors ${
                                active
                                  ? 'border-[#D45D79] bg-[#D45D79] text-white dark:border-[#C85A75] dark:bg-[#C85A75]'
                                  : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#6E5660] dark:text-[#CBB6BE]'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* 学校名（マスタ「学校」タブから選択＋新規入力可） */}
                  <div className="mt-2.5 rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A] p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                        学校・園名
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setCustomSchoolMode(false);
                            setSchoolMunicipalityFilter('すべて');
                            setSchoolSearch('');
                            setSchoolPickerOpen(true);
                          }}
                          className={`min-h-[26px] rounded px-2 text-[11px] font-semibold border ${
                            !customSchoolMode
                              ? 'border-[#D45D79] bg-[#D45D79] text-white dark:bg-[#C85A75] dark:border-[#C85A75]'
                              : 'border-[#E6C2CE] dark:border-[#54404A] text-[#6E5660] dark:text-[#CBB6BE]'
                          }`}
                        >
                          マスタから選択
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCustomSchoolMode(true);
                            setSchoolPickerOpen(false);
                          }}
                          className={`min-h-[26px] rounded px-2 text-[11px] font-semibold border ${
                            customSchoolMode
                              ? 'border-[#D45D79] bg-[#D45D79] text-white dark:bg-[#C85A75] dark:border-[#C85A75]'
                              : 'border-[#E6C2CE] dark:border-[#54404A] text-[#6E5660] dark:text-[#CBB6BE]'
                          }`}
                        >
                          新規入力
                        </button>
                      </div>
                    </div>

                    {!customSchoolMode ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <div className="flex flex-wrap gap-1">
                            {schoolMunicipalityOptions.map((city) => (
                              <button
                                key={city}
                                type="button"
                                onClick={() => {
                                  setSchoolMunicipalityFilter(city);
                                  setSchoolPickerOpen(true);
                                }}
                                className={`min-h-[26px] rounded border px-2 text-[11px] font-medium ${
                                  schoolMunicipalityFilter === city
                                    ? 'border-[#D45D79] bg-[#FDEBF0] text-[#9E3651] dark:border-[#F29EB2] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                                    : 'border-[#E6C2CE] dark:border-[#54404A] text-[#6E5660] dark:text-[#CBB6BE]'
                                }`}
                              >
                                {city}
                              </button>
                            ))}
                          </div>
                          <input
                            type="search"
                            value={schoolSearch}
                            onFocus={() => setSchoolPickerOpen(true)}
                            onChange={(e) => {
                              setSchoolSearch(e.target.value);
                              setSchoolPickerOpen(true);
                            }}
                            placeholder="学校名で絞り込み..."
                            className="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[160px] min-h-[30px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#1C1518] px-2 text-xs text-[#3A2930] dark:text-[#F7EDF0]"
                          />
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSchoolPickerOpen((prev) => !prev)}
                            aria-expanded={schoolPickerOpen}
                            className="flex-1 min-w-0 min-h-[36px] flex items-center justify-between gap-2 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-left text-sm text-[#3A2930] dark:text-[#F7EDF0] hover:border-[#D45D79] dark:hover:border-[#F29EB2] transition-colors"
                          >
                            <span
                              className={`truncate ${
                                matchedSchool
                                  ? 'font-medium text-[#3A2930] dark:text-[#F7EDF0]'
                                  : 'text-[#8C727D] dark:text-[#A48E96]'
                              }`}
                            >
                              {matchedSchool
                                ? matchedSchool.name
                                : `学校・園を選択してください（${filteredSchools.length}件）`}
                            </span>
                            <ChevronDown
                              className={`w-4 h-4 shrink-0 text-[#8C727D] dark:text-[#A48E96] transition-transform ${
                                schoolPickerOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                          {matchedSchool && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditing((prev) => (prev ? {...prev, schoolName: ''} : prev));
                                setSchoolPickerOpen(true);
                              }}
                              title="選択をクリア"
                              aria-label="学校・園の選択をクリア"
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#8C727D] dark:text-[#A48E96] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {schoolPickerOpen && (
                          <div className="rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFDFD] dark:bg-[#1C1518] overflow-hidden">
                            <div className="max-h-56 overflow-y-auto divide-y divide-[#F6E4EA] dark:divide-[#35282F]">
                              {filteredSchools.length === 0 ? (
                                <div className="px-3 py-3 text-xs text-[#8C727D] dark:text-[#A48E96] flex flex-wrap items-center justify-between gap-2">
                                  <span>
                                    {activeSchools.length === 0
                                      ? 'マスタに学校が登録されていません'
                                      : '条件に一致する学校・園がありません'}
                                  </span>
                                  {(schoolMunicipalityFilter !== 'すべて' || schoolSearch.trim()) && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSchoolMunicipalityFilter('すべて');
                                        setSchoolSearch('');
                                      }}
                                      className="text-[#B94462] dark:text-[#F29EB2] font-semibold underline"
                                    >
                                      絞り込みを解除
                                    </button>
                                  )}
                                </div>
                              ) : (
                                filteredSchools.map((s) => {
                                  const isSelected = editing.schoolName.trim() === s.name;
                                  const meta = [s.municipality, s.category].filter(Boolean).join('・');
                                  return (
                                    <button
                                      key={s.name}
                                      type="button"
                                      onClick={() => {
                                        setEditing((prev) =>
                                          prev ? {...prev, schoolName: s.name} : prev,
                                        );
                                        setSchoolSearch('');
                                        setSchoolPickerOpen(false);
                                      }}
                                      className={`w-full px-3 py-2 text-left text-xs sm:text-sm flex items-center justify-between gap-2 transition-colors ${
                                        isSelected
                                          ? 'bg-[#FDEBF0] dark:bg-[#3A232B] text-[#9E3651] dark:text-[#F29EB2] font-semibold'
                                          : 'text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FFF3F6] dark:hover:bg-[#2B2026]'
                                      }`}
                                    >
                                      <span className="min-w-0 truncate">
                                        {s.name}
                                        {meta && (
                                          <span className="ml-1.5 text-[11px] font-normal text-[#8C727D] dark:text-[#A48E96]">
                                            （{meta}）
                                          </span>
                                        )}
                                      </span>
                                      {isSelected && (
                                        <Check className="w-4 h-4 shrink-0 text-[#D45D79] dark:text-[#F29EB2]" />
                                      )}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setCustomSchoolMode(true);
                                setSchoolPickerOpen(false);
                                setNewSchoolShortName('');
                                setEditing((prev) => (prev ? {...prev, schoolName: ''} : prev));
                              }}
                              className="w-full border-t border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#261D21] px-3 py-2 text-left text-xs font-semibold text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                            >
                              ＋ リストにない学校・園を新規入力
                            </button>
                          </div>
                        )}

                        {matchedSchool && (matchedSchool.address || matchedSchool.phone) && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">
                            {matchedSchool.address && <span>住所: {matchedSchool.address}</span>}
                            {matchedSchool.phone && (
                              <span className="font-mono-num">
                                TEL: {normalizeJapanPhone(matchedSchool.phone)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                          <div>
                            <label className="block text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">
                              学校・園名（新規入力）
                            </label>
                            <input
                              type="text"
                              value={editing.schoolName}
                              onChange={(e) =>
                                setEditing({...editing, schoolName: e.target.value})
                              }
                              placeholder="例: 茅ヶ崎市立茅ヶ崎小学校"
                              className="mt-0.5 w-full min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">
                              呼称（一覧表示用）
                            </label>
                            <input
                              type="text"
                              value={newSchoolShortName}
                              onChange={(e) => setNewSchoolShortName(e.target.value)}
                              placeholder={
                                deriveSchoolShortName(editing.schoolName) || '例: 茅ヶ崎小'
                              }
                              className="mt-0.5 w-full min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">
                              住所（任意・マスタ登録）
                            </label>
                            <input
                              type="text"
                              value={newSchoolAddress}
                              onChange={(e) => setNewSchoolAddress(e.target.value)}
                              placeholder="例: 神奈川県茅ヶ崎市..."
                              className="mt-0.5 w-full min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">
                              電話番号（任意）
                            </label>
                            <input
                              type="tel"
                              inputMode="tel"
                              value={newSchoolPhone}
                              onChange={(e) => setNewSchoolPhone(e.target.value)}
                              onBlur={(e) =>
                                setNewSchoolPhone(normalizeJapanPhone(e.target.value))
                              }
                              placeholder="0467-00-0000"
                              className="mt-0.5 w-full min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm font-mono-num"
                            />
                          </div>
                        </div>
                        <p className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                          保存するとマスタファイルの「学校」タブに呼称付きで自動追加されます。
                        </p>
                      </div>
                    )}
                  </div>

                  {/* お子さまの連絡先・帰宅方法 */}
                  <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {field('お子さんの携帯電話', 'childPhone', 'tel', '090-0000-0000')}
                    {field('お子さまの帰宅方法について', 'returnMethod')}
                  </div>

                  <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {field('好きなこと・得意なこと', 'likesStrengths', 'textarea')}
                    {field('苦手なこと・気をつけて欲しいこと', 'dislikesCaution', 'textarea')}
                    {field('健康・アレルギーについて', 'healthAllergy', 'textarea')}
                    {field('その他伝達事項', 'otherNotes', 'textarea')}
                  </div>
                </div>

                {/* 保護者の情報 */}
                <div className="border-t border-[#F1D6DF] dark:border-[#44343C] pt-3.5">
                  <h3 className="text-xs font-bold text-[#3A2930] dark:text-[#F7EDF0] mb-2">
                    保護者の情報
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                        おうちの方の氏名（姓・名）
                      </label>
                      <div className="mt-1 grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={editing.guardianLastName}
                          onChange={(e) => {
                            const last = e.target.value;
                            setEditing({
                              ...editing,
                              guardianLastName: last,
                              guardianName: combineFullName(last, editing.guardianFirstName),
                            });
                          }}
                          placeholder="姓（例: 山田）"
                          className="w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm"
                        />
                        <input
                          type="text"
                          value={editing.guardianFirstName}
                          onChange={(e) => {
                            const first = e.target.value;
                            setEditing({
                              ...editing,
                              guardianFirstName: first,
                              guardianName: combineFullName(editing.guardianLastName, first),
                            });
                          }}
                          placeholder="名（例: 花子）"
                          className="w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2 text-sm"
                        />
                      </div>
                    </div>
                    {field('住所', 'address')}
                    {field('おうちの方の連絡先', 'guardianPhone', 'tel', '090-0000-0000')}
                    {field('メールアドレス', 'email', 'email')}
                  </div>
                </div>

                {/* お迎え連絡先 */}
                <div className="border-t border-[#F1D6DF] dark:border-[#44343C] pt-3.5">
                  <h3 className="text-xs font-bold text-[#3A2930] dark:text-[#F7EDF0] mb-2">
                    お迎え連絡先
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {field('お迎えに来られる方のお名前①', 'pickup1Name')}
                    <RelationComboInput
                      label="お子さまとの続柄①"
                      value={editing.pickup1Relation}
                      onChange={(next) => setEditing({...editing, pickup1Relation: next})}
                    />
                    {field('電話番号①', 'pickup1Phone', 'tel', '090-0000-0000')}
                    {field('お迎えに来られる方のお名前②', 'pickup2Name')}
                    <RelationComboInput
                      label="お子さまとの続柄②"
                      value={editing.pickup2Relation}
                      onChange={(next) => setEditing({...editing, pickup2Relation: next})}
                    />
                    {field('電話番号②', 'pickup2Phone', 'tel', '090-0000-0000')}
                  </div>
                </div>

                {/* 管理スタッフ用 12項目 */}
                {isStaff && (
                  <div className="border-t border-[#F1D6DF] dark:border-[#44343C] pt-3.5">
                    <h3 className="text-xs font-bold text-[#3A2930] dark:text-[#F7EDF0] mb-2">
                      管理スタッフ用項目
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {field('SNS等への写真掲載について', 'snsConsent')}
                      {field('利用手引きの確認', 'guideCheckedDate', 'date')}
                      {field('利用手引きの理解と承認', 'guideApprovedDate', 'date')}
                      {field('初回参加日', 'firstAttendanceDate', 'date')}
                      {field('初回登録フォーム提出有無', 'initialFormSubmittedDate', 'datetime-local')}
                      {field('初回日予約', 'firstBookingDate', 'date')}
                      {field('保険料／初回利用料払い込み', 'initialFeePaidDate', 'date')}
                      {field('保険登録', 'insuranceRegisteredDate', 'date')}
                      {field('LINE ID', 'lineId')}
                      {field('LINE表示名', 'lineDisplayName')}
                      {field('LINE_USER_ID', 'lineUserId', 'text', 'U...')}
                    </div>

                    {lineFriends.length > 0 && (
                      <div className="mt-2.5 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
                        <label className="text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE] shrink-0">
                          マスタ「LINE」シートから紐づけ
                        </label>
                        <select
                          value={
                            lineFriends.some((lf) => lf.lineUserId === editing.lineUserId)
                              ? editing.lineUserId
                              : ''
                          }
                          onChange={(e) => {
                            const uid = e.target.value;
                            if (!uid) return;
                            const found = lineFriends.find((lf) => lf.lineUserId === uid);
                            if (!found) return;
                            setEditing({
                              ...editing,
                              lineUserId: found.lineUserId,
                              lineDisplayName: found.displayName || editing.lineDisplayName,
                              lineId: found.lineId || editing.lineId,
                            });
                          }}
                          className="min-h-[34px] flex-1 max-w-md rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2 text-xs text-[#3A2930] dark:text-[#F7EDF0]"
                        >
                          <option value="">友だち一覧から選択（自動入力）…</option>
                          {lineFriends.map((lf) => (
                            <option key={lf.lineUserId || lf.displayName} value={lf.lineUserId}>
                              {lf.displayName || '(表示名なし)'}
                              {lf.lineId ? ` / ${lf.lineId}` : ''} ({lf.lineUserId.slice(0, 10)}…)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <label className="mt-3 inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editing.soloAttendance}
                        onChange={(e) => setEditing({...editing, soloAttendance: e.target.checked})}
                        className="w-4 h-4 accent-[#D45D79]"
                      />
                      <span>一人登所を許可</span>
                    </label>

                    <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {field('保険備考', 'insuranceNotes', 'textarea')}
                      {field('管理メモ', 'staffMemo', 'textarea')}
                    </div>
                  </div>
                )}

                {/* 家族 */}
                {isStaff && (
                  <div className="border-t border-[#F1D6DF] dark:border-[#44343C] pt-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-[#3A2930] dark:text-[#F7EDF0] flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#B94462] dark:text-[#F29EB2]" />
                        <span>家族</span>
                      </h3>
                      <span className="font-mono-num text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                        {(editing.familyMemberNos || []).length}名
                      </span>
                    </div>

                      {(editing.familyMemberNos || []).length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {(editing.familyMemberNos || []).map((fNo) => {
                            const matched = members.find((m) =>
                              normalizeMemberIdMatch(m.memberNo, fNo),
                            );
                            const label = matched
                              ? `${matched.childName}（${matched.memberNo}）`
                              : fNo;
                            return (
                              <span
                                key={fNo}
                                className="inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-2 py-1 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0]"
                              >
                                <span>{label}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditing({
                                      ...editing,
                                      familyMemberNos: (editing.familyMemberNos || []).filter(
                                        (x) => x !== fNo,
                                      ),
                                    })
                                  }
                                  aria-label={`${label}を解除`}
                                  className="p-0.5 text-[#8C727D] hover:text-[#B93A48]"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-[#8C727D] dark:text-[#A48E96]">
                          紐づけられた家族会員はありません
                        </p>
                      )}

                      <div className="space-y-1.5">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-[#8C727D] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={familySearch}
                            onChange={(e) => setFamilySearch(e.target.value)}
                            placeholder="家族として紐づける会員を名前・ふりがな・番号で検索..."
                            className="w-full min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] pl-8 pr-2.5 text-xs"
                          />
                        </div>
                        <div className="max-h-32 overflow-y-auto rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1C1518] divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
                          {(() => {
                            const q = familySearch.trim().toLowerCase();
                            const candidates = members.filter((m) => {
                              if (m.deleted) return false;
                              if (
                                editing.memberNo &&
                                normalizeMemberIdMatch(m.memberNo, editing.memberNo)
                              ) {
                                return false;
                              }
                              if (
                                (editing.familyMemberNos || []).some((x) =>
                                  normalizeMemberIdMatch(x, m.memberNo),
                                )
                              ) {
                                return false;
                              }
                              if (!q) return true;
                              return (
                                m.childName.toLowerCase().includes(q) ||
                                m.furigana.toLowerCase().includes(q) ||
                                m.memberNo.toLowerCase().includes(q) ||
                                m.guardianName.toLowerCase().includes(q)
                              );
                            });
                            if (candidates.length === 0) {
                              return (
                                <p className="p-2 text-xs text-[#8C727D] dark:text-[#A48E96]">
                                  追加できる会員が見つかりません
                                </p>
                              );
                            }
                            return candidates.slice(0, 25).map((m) => (
                              <button
                                key={m.memberNo}
                                type="button"
                                onClick={() =>
                                  setEditing({
                                    ...editing,
                                    familyMemberNos: [
                                      ...(editing.familyMemberNos || []),
                                      m.memberNo,
                                    ],
                                  })
                                }
                                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                              >
                                <span className="truncate font-medium text-[#3A2930] dark:text-[#F7EDF0]">
                                  {m.childName}
                                  <span className="ml-1 font-mono-num text-[11px] text-[#8C727D]">
                                    （{m.memberNo} / {m.guardianName || '保護者未設定'}）
                                  </span>
                                </span>
                                <span className="shrink-0 text-[11px] font-semibold text-[#B94462] dark:text-[#F29EB2]">
                                  + 追加
                                </span>
                              </button>
                            ));
                          })()}
                        </div>
                      </div>
                  </div>
                )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 min-w-0">
      {/* Sticky Search + Sort Bar + Developer Deleted Toggle */}
      {!reorderMode && (
        <div className="sticky top-12 md:top-14 z-20 -mx-2.5 sm:-mx-4 px-2.5 sm:px-4 py-2 bg-[#FFF7F9]/95 dark:bg-[#1C1518]/95 backdrop-blur-sm border-b border-[#F1D6DF]/80 dark:border-[#44343C]/80 space-y-2">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8C727D] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="姓・名・ふりがな・会員番号・学校名・LINE表示名で検索..."
              className="w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] pl-9 pr-3 text-sm text-[#3A2930] dark:text-[#F7EDF0]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ['furigana', 'ふりがな'],
                  ['school', '学校'],
                  ['grade', '学年'],
                ] as const
              ).map(([key, label]) => {
                const active = sortKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSortClick(key)}
                    className={`min-h-[30px] inline-flex items-center gap-1 rounded border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#D45D79] bg-[#FDEBF0] text-[#9E3651] dark:border-[#F29EB2] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                        : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]'
                    }`}
                  >
                    <span>{label}</span>
                    {active &&
                      (sortDir === 'asc' ? (
                        <ArrowUp className="w-3 h-3" />
                      ) : (
                        <ArrowDown className="w-3 h-3" />
                      ))}
                  </button>
                );
              })}

              {/* 並び替え（カスタム順編集）アイコン */}
              <div className="relative group">
                <button
                  type="button"
                  onClick={() => {
                    setSortKey('sortOrder');
                    setSortDir('asc');
                    setLocalOrder(members.filter((m) => !m.deleted));
                    setReorderMode(true);
                  }}
                  title="並び替え"
                  aria-label="並び替え"
                  className="min-h-[30px] min-w-[30px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] transition-colors"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </button>
                <span className="pointer-events-none absolute right-0 top-full mt-1.5 z-30 whitespace-nowrap rounded bg-[#3A2930] dark:bg-[#F7EDF0] px-2 py-1 text-[11px] font-medium text-white dark:text-[#261D21] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shadow-sm">
                  並び替え
                </span>
              </div>
            </div>

            {isDevMode && deletedMemberCount > 0 && (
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
                  {showDeleted ? '削除済みを隠す' : `削除済みを表示 (${deletedMemberCount}件)`}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <h1 className="hidden md:block text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
          会員一覧
        </h1>

        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          {/* Gフォームから取り込む */}
          <button
            type="button"
            onClick={handleSyncForms}
            title="Gフォームから取り込む"
            aria-label="Gフォームから取り込む"
            className="min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2.5 text-xs font-semibold text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span>Gフォームから取り込む</span>
          </button>

          {/* 新しい会員 */}
          <button
            type="button"
            onClick={() => openEditor(createEmptyMember())}
            title="新しい会員"
            aria-label="新しい会員"
            className="min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            <span>新しい会員</span>
          </button>
        </div>
      </div>

      {reorderMode && (
        <div className="flex items-center justify-between gap-2 rounded border border-[#F5C6D4] bg-[#FDEBF0] dark:border-[#633C49] dark:bg-[#3A232B] px-3 py-2 text-xs text-[#9E3651] dark:text-[#F5B8C7]">
          <span>長押ししてドラッグで会員の並び順を変更できます。</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCommitReorder}
              title="並替を保存"
              aria-label="並替を保存"
              className="min-h-[30px] inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>並替を保存</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLocalOrder(null);
                setReorderMode(false);
              }}
              className="text-xs font-semibold underline underline-offset-4 whitespace-nowrap"
            >
              中止
            </button>
          </div>
        </div>
      )}

      {displayedMembers.length === 0 ? (
        <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-6 text-center">
          <p className="text-sm font-semibold">該当する会員がいません</p>
          <p className="mt-1 text-xs text-[#8C727D] dark:text-[#A48E96]">
            「Gフォームから取り込む」で初回登録回答を取り込むか、「新しい会員」から追加してください。
          </p>
        </div>
      ) : (
        <LongPressSortableList
          items={displayedMembers}
          getId={(m) => m.memberNo}
          reorderEnabled={reorderMode}
          onReorder={(next) => setLocalOrder(next)}
          className="flex flex-col"
          renderItem={(member) => {
            const dispGrade = getDisplayGrade(member);
            const firstKana = hasKanjiInFirstName(member)
              ? getFirstNameFurigana(member)
              : '';
            const shortGrade = formatShortGrade(dispGrade);
            const genderSym = formatGenderSymbol(member.gender);
            const schoolShort = resolveSchoolShortName(member.schoolName, activeSchools);
            const secondLineSummary = `${shortGrade}${genderSym}${schoolShort}`;
            const circledAge = formatCircledAge(member.birthDate);
            const hasAllergy = hasMeaningfulAllergy(member.healthAllergy);
            const birthdayInfo = getBirthdayBadgeInfo(member.birthDate);
            const trimmedAddress = String(member.address || '').trim();
            const mapsUrl = trimmedAddress
              ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmedAddress)}`
              : '';
            const primaryPhone = normalizeJapanPhone(
              member.guardianPhone ||
                member.childPhone ||
                member.pickup1Phone ||
                member.pickup2Phone ||
                '',
            );
            const telHref = primaryPhone
              ? `tel:${primaryPhone.replace(/[^0-9+]/g, '')}`
              : '';
            const adj = familyAdjacencyByMemberNo.get(member.memberNo) || {
              index: 0,
              samePrev: false,
              sameNext: false,
            };
            const attachPrev = !reorderMode && adj.samePrev;
            const attachNext = !reorderMode && adj.sameNext;
            const radiusClass =
              attachPrev && attachNext
                ? 'rounded-none'
                : attachPrev
                  ? 'rounded-t-none rounded-b-md'
                  : attachNext
                    ? 'rounded-t-md rounded-b-none'
                    : 'rounded-md';
            const spacingClass = attachPrev ? '-mt-px' : adj.index > 0 ? 'mt-2' : '';

            return (
              <div
                onClick={() => {
                  if (reorderMode) return;
                  openEditor(member);
                }}
                className={`relative flex items-center justify-between gap-3 border p-2.5 transition-colors cursor-pointer ${radiusClass} ${spacingClass} ${
                  member.deleted
                    ? 'border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1]/70 dark:bg-[#3A2024]/40 opacity-80'
                    : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] hover:border-[#E4AEBF] dark:hover:border-[#6B4F5C] hover:z-[5]'
                }`}
              >
                {/* Family Connector Icon on the shared horizontal border */}
                {attachPrev && (
                  <span
                    title="家族"
                    aria-label="家族"
                    className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 z-10 inline-flex items-center justify-center rounded-full border border-[#E6C2CE] dark:border-[#5E4552] bg-[#FFF7F9] dark:bg-[#2B2025] px-1.5 py-0.5 text-[#B94462] dark:text-[#F29EB2]"
                  >
                    <Users className="w-3 h-3" />
                  </span>
                )}

                <div className="flex items-center gap-2.5 min-w-0">
                  <DriveMedia
                    fileId={member.photoFileId}
                    alt={member.childName}
                    fallbackKind="avatar"
                    className="w-11 h-11 rounded-full border border-[#F1D6DF] dark:border-[#44343C] shrink-0"
                  />
                  <div className="min-w-0">
                    {/* Line 1: 吉田 きなり(きなり) ⑦歳 */}
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                        {member.childName}
                        {firstKana && (
                          <span className="font-normal text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                            ({firstKana})
                          </span>
                        )}
                      </span>
                      {circledAge && (
                        <span className="text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] shrink-0">
                          {circledAge}
                        </span>
                      )}
                      {birthdayInfo && (
                        <span
                          title={
                            birthdayInfo.kind === 'today'
                              ? `本日お誕生日！（${birthdayInfo.month}月${birthdayInfo.day}日）`
                              : birthdayInfo.kind === 'thisMonth'
                                ? `今月お誕生日（${birthdayInfo.month}月${birthdayInfo.day}日）`
                                : `来月お誕生日（${birthdayInfo.month}月${birthdayInfo.day}日）`
                          }
                          aria-label={
                            birthdayInfo.kind === 'today'
                              ? '本日お誕生日'
                              : birthdayInfo.kind === 'thisMonth'
                                ? '今月お誕生日'
                                : '来月お誕生日'
                          }
                          className={`inline-flex items-center justify-center rounded-full border p-0.5 shrink-0 ${
                            birthdayInfo.kind === 'today'
                              ? 'border-[#F5B8C8] dark:border-[#7B4255] bg-[#FDEBF0] dark:bg-[#442330] text-[#D45D79] dark:text-[#F69EB4]'
                              : birthdayInfo.kind === 'thisMonth'
                                ? 'border-[#F0D5AC] dark:border-[#6B502A] bg-[#FDF4E6] dark:bg-[#3A2B18] text-[#B5651D] dark:text-[#F0BE78]'
                                : 'border-[#DACCF0] dark:border-[#564475] bg-[#F4EFFB] dark:bg-[#2F2540] text-[#6E56A3] dark:text-[#CAB7F2]'
                          }`}
                        >
                          {birthdayInfo.kind === 'today' ? (
                            <Cake className="w-3 h-3" />
                          ) : birthdayInfo.kind === 'thisMonth' ? (
                            <Gift className="w-3 h-3" />
                          ) : (
                            <Sparkles className="w-3 h-3" />
                          )}
                        </span>
                      )}
                      {member.deleted && (
                        <span className="text-[11px] font-semibold text-[#B93A48] dark:text-[#F2909A] shrink-0">
                          削除済
                        </span>
                      )}
                    </div>

                    {/* Line 2: 小２♀️茅ヶ崎小 */}
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                      <span className="font-medium text-[#3A2930] dark:text-[#EFE1E6]">
                        {secondLineSummary || member.memberNo}
                      </span>
                      {member.soloAttendance && (
                        <span className="text-[11px] text-[#3F7D5E] dark:text-[#7DC7A3] font-medium">
                          一人登所可
                        </span>
                      )}
                      {hasAllergy && (
                        <span
                          title={`アレルギー・健康注意: ${member.healthAllergy}`}
                          aria-label={`アレルギー注意: ${member.healthAllergy}`}
                          className="inline-flex items-center justify-center text-[#B96B18] dark:text-[#E8B76F]"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right side: Map & Phone shortcut icons above Guardian name (+ dev restore if deleted) */}
                <div className="flex items-center gap-2 shrink-0">
                  {member.deleted && isDevMode && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleMemberDeleted(member, false);
                      }}
                      className="min-h-[30px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2 text-[11px] font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>復元</span>
                    </button>
                  )}
                  <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center justify-end gap-1.5">
                      {mapsUrl ? (
                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          title={`Googleマップで開く: ${trimmedAddress}`}
                          aria-label="住所をGoogleマップで開く"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#EBCAD5] dark:border-[#533D47] bg-[#FFF7F9] dark:bg-[#31242B] text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FDEBF0] dark:hover:bg-[#442C36] transition-colors"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                        </a>
                      ) : (
                        <span
                          onClick={(e) => e.stopPropagation()}
                          title="住所未登録"
                          aria-label="住所未登録"
                          aria-disabled="true"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#F1DCE3] dark:border-[#3E2F36] bg-[#FAF4F6] dark:bg-[#241B1F] text-[#C8B2BA] dark:text-[#66505A] cursor-default"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                        </span>
                      )}
                      {telHref ? (
                        <a
                          href={telHref}
                          onClick={(e) => e.stopPropagation()}
                          title={`電話をかける: ${primaryPhone}`}
                          aria-label="電話をかける"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#CBE0D4] dark:border-[#3D594B] bg-[#F2FAF6] dark:bg-[#20322A] text-[#327354] dark:text-[#7FD1A7] hover:bg-[#E4F4EC] dark:hover:bg-[#2A4237] transition-colors"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </a>
                      ) : (
                        <span
                          onClick={(e) => e.stopPropagation()}
                          title="電話番号未登録"
                          aria-label="電話番号未登録"
                          aria-disabled="true"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#F1DCE3] dark:border-[#3E2F36] bg-[#FAF4F6] dark:bg-[#241B1F] text-[#C8B2BA] dark:text-[#66505A] cursor-default"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#6E5660] dark:text-[#CBB6BE] truncate max-w-[110px] sm:max-w-[150px] text-right">
                      {member.guardianName || '—'}
                    </div>
                  </div>
                </div>
              </div>
            );
          }}
        />
      )}

      {editing && renderEditorModal()}

      {/* Gフォームから取得モーダル（新規取得・更新情報） */}
      {formPreviewOpen && (() => {
        const newList = formPreviewData?.newCandidates || [];
        const updateList = formPreviewData?.updateCandidates || [];
        const remainingNewCount = newList.filter((i) => !importedFormKeys[i.responseKey]).length;
        const remainingUpdateCount = updateList.filter(
          (i) => !importedFormKeys[i.responseKey],
        ).length;
        const anyImporting = Object.values(importingFormKeys).some(Boolean);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
            data-no-swipe="true"
            onClick={() => {
              if (!anyImporting) setFormPreviewOpen(false);
            }}
          >
            <div
              className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden shadow-lg"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Sticky Top Header */}
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF0F4] dark:bg-[#2E2228]">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-[#D45D79] dark:text-[#F29EB2] shrink-0" />
                  <h2 className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                    Gフォームから取り込む
                  </h2>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={formPreviewLoading || anyImporting}
                    onClick={() => void loadFormPreview()}
                    title="最新の回答を再読込"
                    className="min-h-[32px] inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-2.5 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#3C2D34] disabled:opacity-45"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${formPreviewLoading ? 'animate-spin' : ''}`}
                    />
                    再読込
                  </button>
                  <button
                    type="button"
                    disabled={anyImporting}
                    onClick={() => setFormPreviewOpen(false)}
                    aria-label="閉じる"
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#6E5660] dark:text-[#CBB6BE] hover:text-[#3A2930] dark:hover:text-[#F7EDF0] disabled:opacity-45"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 2 Tabs: 新規取得 / 更新情報 */}
              <div className="shrink-0 grid grid-cols-2 border-b border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A]">
                <button
                  type="button"
                  onClick={() => setFormPreviewTab('new')}
                  className={`py-2.5 px-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors flex items-center justify-center gap-1.5 ${
                    formPreviewTab === 'new'
                      ? 'border-[#D45D79] text-[#B94462] dark:border-[#F29EB2] dark:text-[#F29EB2] bg-[#FFF7F9] dark:bg-[#2A1E24]'
                      : 'border-transparent text-[#6E5660] dark:text-[#CBB6BE] hover:text-[#3A2930] dark:hover:text-[#F7EDF0]'
                  }`}
                >
                  <span>新規取得</span>
                  <span
                    className={`font-mono-num text-[11px] px-1.5 py-0.5 rounded ${
                      remainingNewCount > 0
                        ? 'bg-[#D45D79] text-white dark:bg-[#C85A75]'
                        : 'bg-[#F1E2E7] text-[#6E5660] dark:bg-[#3A2D33] dark:text-[#A48E96]'
                    }`}
                  >
                    {remainingNewCount}件
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setFormPreviewTab('update')}
                  className={`py-2.5 px-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors flex items-center justify-center gap-1.5 ${
                    formPreviewTab === 'update'
                      ? 'border-[#D45D79] text-[#B94462] dark:border-[#F29EB2] dark:text-[#F29EB2] bg-[#FFF7F9] dark:bg-[#2A1E24]'
                      : 'border-transparent text-[#6E5660] dark:text-[#CBB6BE] hover:text-[#3A2930] dark:hover:text-[#F7EDF0]'
                  }`}
                >
                  <span>更新情報</span>
                  <span
                    className={`font-mono-num text-[11px] px-1.5 py-0.5 rounded ${
                      remainingUpdateCount > 0
                        ? 'bg-[#D45D79] text-white dark:bg-[#C85A75]'
                        : 'bg-[#F1E2E7] text-[#6E5660] dark:bg-[#3A2D33] dark:text-[#A48E96]'
                    }`}
                  >
                    {remainingUpdateCount}件
                  </span>
                </button>
              </div>

              {/* Content */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5">
                {formPreviewLoading ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                    <Loader2 className="w-5 h-5 animate-spin text-[#D45D79] dark:text-[#F29EB2]" />
                    <span>Gフォームの回答を確認中...</span>
                  </div>
                ) : formPreviewError ? (
                  <div className="rounded-md border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] p-3.5 space-y-1.5">
                    <div className="flex items-start gap-2 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A]">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{formPreviewError}</span>
                    </div>
                    {formPreviewNeedsGasUpdate && (
                      <p className="pl-6 text-[11px] text-[#6E5660] dark:text-[#CBB6BE]">
                        設定画面のGASコードを最新版（v16）に更新して再デプロイしたあと、「再読込」を押してください。
                      </p>
                    )}
                  </div>
                ) : formPreviewTab === 'new' ? (
                  newList.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                      新規取得の候補はありません
                    </div>
                  ) : (
                    newList.map((item) => {
                      const isImporting = Boolean(importingFormKeys[item.responseKey]);
                      const isImported = Boolean(importedFormKeys[item.responseKey]);
                      return (
                        <div
                          key={item.responseKey}
                          className={`rounded-md border p-3 transition-colors ${
                            isImported
                              ? 'border-[#BFE3D5] dark:border-[#2C5B4B] bg-[#F2FAF6] dark:bg-[#1B2C26]'
                              : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <span className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                                  {item.childName}
                                </span>
                                {item.furigana && (
                                  <span className="text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                                    ({item.furigana})
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#6E5660] dark:text-[#CBB6BE] flex flex-wrap gap-x-3 gap-y-0.5">
                                {item.guardianName && <span>保護者: {item.guardianName}</span>}
                                {item.schoolName && <span>学校: {item.schoolName}</span>}
                                {item.birthDate && (
                                  <span className="font-mono-num">
                                    生年月日: {formatDateMdW(item.birthDate)}
                                  </span>
                                )}
                                {item.submittedAt && (
                                  <span className="font-mono-num text-[#8C727D] dark:text-[#A48E96]">
                                    回答: {formatDateTimeMdW(item.submittedAt)}
                                  </span>
                                )}
                              </div>
                              {item.sameNameHint && (
                                <div className="inline-flex items-center gap-1 rounded bg-[#FDF0F1] dark:bg-[#3A2024] px-2 py-0.5 text-[11px] font-medium text-[#B93A48] dark:text-[#F2909A]">
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  <span>{item.sameNameHint}</span>
                                </div>
                              )}
                            </div>

                            <div className="shrink-0">
                              {isImported ? (
                                <span className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#9FD7C1] dark:border-[#2E6B55] bg-[#E6F6EF] dark:bg-[#1E3B30] px-3 text-xs font-semibold text-[#1E7A5A] dark:text-[#6EE0B4]">
                                  <Check className="w-3.5 h-3.5" />
                                  取得済
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isImporting}
                                  onClick={() => void handleImportNewCandidate(item)}
                                  className="min-h-[34px] inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#B24963] px-3.5 text-xs font-semibold text-white disabled:opacity-50"
                                >
                                  {isImporting ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      取得中...
                                    </>
                                  ) : (
                                    <>
                                      <Download className="w-3.5 h-3.5" />
                                      取得
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )
                ) : updateList.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                    更新情報のある会員はありません
                  </div>
                ) : (
                  updateList.map((item) => {
                    const isImporting = Boolean(importingFormKeys[item.responseKey]);
                    const isImported = Boolean(importedFormKeys[item.responseKey]);
                    return (
                      <div
                        key={item.responseKey}
                        className={`rounded-md border p-3 space-y-2.5 transition-colors ${
                          isImported
                            ? 'border-[#BFE3D5] dark:border-[#2C5B4B] bg-[#F2FAF6] dark:bg-[#1B2C26]'
                            : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1F171A]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="font-mono-num text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[#FCEEF2] dark:bg-[#35262D] text-[#B94462] dark:text-[#F29EB2]">
                                {formatMemberNo3Digit(item.memberNo)}
                              </span>
                              <span className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                                {item.childName}
                              </span>
                              {item.submittedAt && (
                                <span className="font-mono-num text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                                  回答: {formatDateTimeMdW(item.submittedAt)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0">
                            {isImported ? (
                              <span className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#9FD7C1] dark:border-[#2E6B55] bg-[#E6F6EF] dark:bg-[#1E3B30] px-3 text-xs font-semibold text-[#1E7A5A] dark:text-[#6EE0B4]">
                                <Check className="w-3.5 h-3.5" />
                                取得済
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isImporting}
                                onClick={() => void handleImportUpdateCandidate(item)}
                                className="min-h-[34px] inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#B24963] px-3.5 text-xs font-semibold text-white disabled:opacity-50"
                              >
                                {isImporting ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    取得中...
                                  </>
                                ) : (
                                  <>
                                    <Download className="w-3.5 h-3.5" />
                                    取得
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* 更新前 → 更新後 差分一覧 */}
                        <div className="rounded border border-[#F1D6DF] dark:border-[#3D2E35] bg-[#FFF9FB] dark:bg-[#261D21] divide-y divide-[#F1D6DF]/70 dark:divide-[#3D2E35]">
                          {item.diffs.map((diff) => (
                            <div key={diff.field} className="px-2.5 py-2 space-y-1">
                              <div className="text-[11px] font-semibold text-[#6E5660] dark:text-[#CBB6BE]">
                                {diff.label}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-start sm:items-center gap-1.5 text-xs">
                                <div className="rounded bg-[#F6ECEF] dark:bg-[#31252B] px-2 py-1 text-[#6E5660] dark:text-[#B9A4AC] break-words">
                                  <span className="mr-1.5 text-[10px] font-semibold text-[#8C727D] dark:text-[#9A858E]">
                                    更新前
                                  </span>
                                  <span>{diff.before || '（未設定）'}</span>
                                </div>
                                <ArrowRight className="w-3.5 h-3.5 text-[#D45D79] dark:text-[#F29EB2] hidden sm:block shrink-0" />
                                <div className="rounded bg-[#FCEAF0] dark:bg-[#3D242E] px-2 py-1 font-medium text-[#3A2930] dark:text-[#F7EDF0] break-words">
                                  <span className="mr-1.5 text-[10px] font-semibold text-[#B94462] dark:text-[#F29EB2]">
                                    更新後
                                  </span>
                                  <span>{diff.after || '（未設定）'}</span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Sticky Footer */}
              <div className="shrink-0 flex items-center justify-between gap-2 border-t border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5 bg-[#FFF0F4] dark:bg-[#2E2228]">
                <span className="text-[11px] text-[#6E5660] dark:text-[#CBB6BE] font-mono-num">
                  {formPreviewData
                    ? `変更なし（最新）: ${formPreviewData.upToDateCount}件 / 全回答: ${formPreviewData.totalResponses}件`
                    : ''}
                </span>
                <button
                  type="button"
                  disabled={anyImporting}
                  onClick={() => setFormPreviewOpen(false)}
                  className="min-h-[32px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#3C2D34] disabled:opacity-45"
                >
                  閉じる
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <ImageCropperModal
        open={cropperOpen}
        title="顔写真のクロップ"
        onClose={() => setCropperOpen(false)}
        onCropped={handlePhotoCropped}
      />
    </div>
  );
};
