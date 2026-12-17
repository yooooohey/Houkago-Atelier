import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Armchair,
  ArrowUpDown,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  Film,
  Grid2x2,
  Image as ImageIcon,
  Loader2,
  Megaphone,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Ticket,
  Trash2,
  Upload,
  User as UserIcon,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {DriveMedia} from './DriveMedia';
import {LongPressSortableList} from './LongPressSortableList';
import type {
  ConfirmationRequest,
  DriveMediaItem,
  MemberProfile,
  ScheduleSession,
  SessionRecord,
  StaffMember,
  TicketRecord,
  ViewRole,
} from '../types/atelier';
import {
  prewarmDriveMediaObjectUrl,
  reorderSchedules,
  reserveScheduleSlot,
  saveScheduleSession,
  saveSessionRecord,
  setRecordDeleted,
  updateDriveMediaTags,
  uploadDriveMedia,
} from '../services/apiClient';
import {
  calculateJapaneseGrade,
  formatDateMdW,
  formatShortGrade,
} from '../utils/memberUtils';

interface ScheduleViewProps {
  viewMode?: 'schedule' | 'records';
  role: ViewRole;
  isDeveloper?: boolean;
  isMemberAccount?: boolean;
  actorName: string;
  schedules: ScheduleSession[];
  sessionRecords: SessionRecord[];
  members: MemberProfile[];
  tickets: TicketRecord[];
  staff: StaffMember[];
  sessionMedia: DriveMediaItem[];
  onSessionMediaChange?: (nextItems: DriveMediaItem[]) => void;
  onRefreshMedia?: () => Promise<void>;
  calendarEvents: Array<{
    id: string;
    summary?: string;
    start?: {dateTime?: string; date?: string};
    end?: {dateTime?: string; date?: string};
  }>;
  calendarWarning?: string;
  selectedMemberNo: string;
  onSelectMemberNo: (memberNo: string) => void;
  onRefresh: () => Promise<void>;
  requestConfirm: (req: ConfirmationRequest) => void;
  onNotify: (msg: string) => void;
}

const DEFAULT_START_TIME = '16:00';
const DEFAULT_END_TIME = '17:30';

const TIME_OPTIONS_15MIN: string[] = (() => {
  const opts: string[] = [];
  for (let h = 7; h <= 22; h++) {
    for (let m = 0; m < 60; m += 15) {
      opts.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    }
  }
  return opts;
})();

const WEEKDAY_HEADERS = ['日', '月', '火', '水', '木', '金', '土'] as const;

function toYmdKey(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    return `${m[1]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[3])).padStart(2, '0')}`;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getTodayYmd(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function addMinutesToTime(hhmm: string, deltaMinutes: number): string {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return DEFAULT_END_TIME;
  const total = Math.min(22 * 60 + 45, Math.max(0, Number(m[1]) * 60 + Number(m[2]) + deltaMinutes));
  const h = Math.floor(total / 60);
  const min = total % 60;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

const emptySchedule = (dateOverride?: string): ScheduleSession => ({
  scheduleId: '',
  date: dateOverride || getTodayYmd(),
  time: `${DEFAULT_START_TIME}-${DEFAULT_END_TIME}`,
  capacity: 8,
  waitlistCapacity: 2,
  participants: [],
  waitlist: [],
  staffNames: [],
  mediaFileIds: [],
  announcementText: '',
  announcementUrl: '',
  memo: '',
  calendarEventId: '',
  sortOrder: 0,
  deleted: false,
});

const STORAGE_RECORD_MEDIA_COLS = 'atelier_record_media_columns_v1';
const STORAGE_LOCAL_TAGS = 'atelier_media_local_tags_v1';
const PRESET_MEDIA_TAGS = ['作品', '制作中', '集合写真', 'お気に入り', '展示用'];

const RECORD_MEDIA_GRID_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
};

interface StagedRecordUploadFile {
  id: string;
  file: File;
  previewUrl: string;
  isVideo: boolean;
}

interface RecordUploadProgress {
  active: boolean;
  total: number;
  completed: number;
  failed: number;
  currentFileName: string;
  stage: 'compressing' | 'uploading' | 'done';
  cancelled: boolean;
}

interface PreviewMediaContext {
  ids: string[];
  currentId: string;
  participantNames: string[];
}

function readLocalTagFallback(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(STORAGE_LOCAL_TAGS);
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

function writeLocalTagFallback(map: Record<string, string[]>): void {
  try {
    localStorage.setItem(STORAGE_LOCAL_TAGS, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

async function prepareMediaFileForUpload(
  file: File,
): Promise<{base64Data: string; mimeType: string; blob: Blob; fileName: string}> {
  const isImage = file.type.startsWith('image/') && !file.type.includes('gif');
  if (isImage && file.size > 320 * 1024) {
    try {
      const bitmapUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = bitmapUrl;
      });
      URL.revokeObjectURL(bitmapUrl);

      const maxEdge = 1920;
      const ratio = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
      const targetW = Math.max(1, Math.round(img.naturalWidth * ratio));
      const targetH = Math.max(1, Math.round(img.naturalHeight * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.84),
        );
        if (blob && blob.size < file.size) {
          const base64Data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          });
          const outName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
          return {base64Data, mimeType: 'image/jpeg', blob, fileName: outName};
        }
      }
    } catch {
      // Fallback to raw file
    }
  }

  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return {
    base64Data,
    mimeType: file.type || 'image/jpeg',
    blob: file,
    fileName: file.name,
  };
}

const emptySessionRecord = (
  source?: ScheduleSession,
  excludedMediaIds?: Set<string>,
): SessionRecord => ({
  recordId: '',
  scheduleId: source?.scheduleId || '',
  date: source?.date || getTodayYmd(),
  time: source?.time || `${DEFAULT_START_TIME}-${DEFAULT_END_TIME}`,
  participants: source ? [...source.participants] : [],
  staffNames: source ? [...source.staffNames] : [],
  mediaFileIds: source
    ? source.mediaFileIds.filter((fid) => !excludedMediaIds?.has(fid))
    : [],
  memo: source?.memo || '',
  deleted: false,
});

function sanitizeHttpUrl(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

function normalizeTimeValue(raw: string, fallback: string): string {
  const m = String(raw || '')
    .trim()
    .match(/(\d{1,2})[:：](\d{2})/);
  if (!m) return fallback;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function parseTimeRange(timeStr: string): {start: string; end: string} {
  const parts = String(timeStr || `${DEFAULT_START_TIME}-${DEFAULT_END_TIME}`)
    .split(/[-〜~]/)
    .map((s) => s.trim());
  return {
    start: normalizeTimeValue(parts[0] || '', DEFAULT_START_TIME),
    end: normalizeTimeValue(parts[1] || '', DEFAULT_END_TIME),
  };
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  viewMode = 'schedule',
  role,
  isDeveloper = false,
  isMemberAccount = false,
  actorName,
  schedules,
  sessionRecords,
  members,
  tickets,
  staff,
  sessionMedia,
  onSessionMediaChange,
  onRefreshMedia,
  calendarEvents,
  calendarWarning,
  selectedMemberNo,
  onSelectMemberNo,
  onRefresh,
  requestConfirm,
  onNotify,
}) => {
  const isDevMode = role === 'developer';
  const isStaffView = role === 'developer' || role === 'staff';
  const [reorderMode, setReorderMode] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const [showDeletedRecords, setShowDeletedRecords] = useState(false);
  const [localOrder, setLocalOrder] = useState<ScheduleSession[] | null>(null);
  const [editing, setEditing] = useState<ScheduleSession | null>(null);
  const [detailScheduleId, setDetailScheduleId] = useState<string | null>(null);
  const [startTime, setStartTime] = useState(DEFAULT_START_TIME);
  const [endTime, setEndTime] = useState(DEFAULT_END_TIME);
  const [syncCalendar, setSyncCalendar] = useState(true);
  const [participantSearch, setParticipantSearch] = useState('');
  const [waitlistSearch, setWaitlistSearch] = useState('');
  const [editingRecord, setEditingRecord] = useState<SessionRecord | null>(null);
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null);
  const detailSchedule = useMemo(
    () => (detailScheduleId ? schedules.find((s) => s.scheduleId === detailScheduleId) || null : null),
    [detailScheduleId, schedules],
  );
  const detailRecord = useMemo(
    () =>
      detailRecordId
        ? sessionRecords.find((r) => r.recordId === detailRecordId) || null
        : null,
    [detailRecordId, sessionRecords],
  );
  const [recordStartTime, setRecordStartTime] = useState(DEFAULT_START_TIME);
  const [recordEndTime, setRecordEndTime] = useState(DEFAULT_END_TIME);
  const [recordParticipantSearch, setRecordParticipantSearch] = useState('');
  const [expandedMediaRecordIds, setExpandedMediaRecordIds] = useState<Record<string, boolean>>({});
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [mediaPickerDraftIds, setMediaPickerDraftIds] = useState<string[]>([]);

  // 開催記録メディア: ピンチイン・ピンチアウト列数変更 / 拡大表示 / タグ付け（会員名選択含む） / D&Dアップロード
  const [mediaColumns, setMediaColumns] = useState<number>(() => {
    const saved = Number(localStorage.getItem(STORAGE_RECORD_MEDIA_COLS));
    if (Number.isInteger(saved) && saved >= 1 && saved <= 6) return saved;
    return typeof window !== 'undefined' && window.innerWidth >= 768 ? 4 : 3;
  });
  const [pinchToast, setPinchToast] = useState<string | null>(null);
  const pinchStartDistRef = useRef<number | null>(null);

  const [localTagMap, setLocalTagMap] = useState<Record<string, string[]>>(() =>
    readLocalTagFallback(),
  );
  const [savingTags, setSavingTags] = useState(false);

  const [previewContext, setPreviewContext] = useState<PreviewMediaContext | null>(null);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);
  const [lightboxTagInput, setLightboxTagInput] = useState('');
  const [lightboxMemberSearch, setLightboxMemberSearch] = useState('');
  const [showAllMembersInLightbox, setShowAllMembersInLightbox] = useState(false);
  const lightboxSwipeStartXRef = useRef<number | null>(null);

  const [taggingMediaId, setTaggingMediaId] = useState<string | null>(null);
  const [tagModalInput, setTagModalInput] = useState('');
  const [tagModalMemberSearch, setTagModalMemberSearch] = useState('');

  const recordFileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelRecordUploadRef = useRef(false);
  const recordDragDepthRef = useRef(0);
  const [isDraggingRecordFiles, setIsDraggingRecordFiles] = useState(false);
  const [stagedUploadFiles, setStagedUploadFiles] = useState<StagedRecordUploadFile[]>([]);
  const [stagedUploadTags, setStagedUploadTags] = useState<string[]>([]);
  const [stagedUploadTagInput, setStagedUploadTagInput] = useState('');
  const [stagedUploadMemberSearch, setStagedUploadMemberSearch] = useState('');
  const [recordUploadProgress, setRecordUploadProgress] = useState<RecordUploadProgress | null>(null);

  const [showMonthCalendar, setShowMonthCalendar] = useState(true);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return {year: now.getFullYear(), month: now.getMonth()};
  });
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string | null>(null);
  const [selectedRecordCalendarDate, setSelectedRecordCalendarDate] = useState<string | null>(null);
  const [saveCalendarWarn, setSaveCalendarWarn] = useState<string | null>(null);

  const todayYmd = useMemo(() => getTodayYmd(), []);
  const activeMembers = useMemo(() => members.filter((m) => !m.deleted), [members]);
  const activeStaff = useMemo(() => staff.filter((s) => !s.deleted), [staff]);

  const deletedScheduleCount = useMemo(
    () => schedules.filter((s) => Boolean(s.deleted)).length,
    [schedules],
  );

  const deletedRecordCount = useMemo(
    () => sessionRecords.filter((r) => Boolean(r.deleted)).length,
    [sessionRecords],
  );

  const sortedSessionRecords = useMemo(() => {
    const filtered = isDevMode && showDeletedRecords
      ? sessionRecords
      : sessionRecords.filter((r) => !r.deleted);
    return [...filtered].sort((a, b) => {
      const da = toYmdKey(a.date);
      const db = toYmdKey(b.date);
      if (da !== db) return db.localeCompare(da);
      return parseTimeRange(a.time).start.localeCompare(parseTimeRange(b.time).start);
    });
  }, [sessionRecords, isDevMode, showDeletedRecords]);

  const activeRecordsByScheduleId = useMemo(() => {
    const map = new Map<string, SessionRecord>();
    for (const rec of sessionRecords) {
      if (!rec.deleted && rec.scheduleId) {
        map.set(rec.scheduleId, rec);
      }
    }
    return map;
  }, [sessionRecords]);

  // All media IDs currently used in any active (non-deleted) session record
  const usedMediaInAllRecords = useMemo(() => {
    const set = new Set<string>();
    for (const rec of sessionRecords) {
      if (rec.deleted) continue;
      for (const fid of rec.mediaFileIds || []) {
        const clean = String(fid || '').trim();
        if (clean) set.add(clean);
      }
    }
    return set;
  }, [sessionRecords]);

  // Media IDs used in OTHER active session records (excluding the record currently being edited)
  const usedInOtherRecordsMediaIds = useMemo(() => {
    const set = new Set<string>();
    const currentRecId = editingRecord?.recordId || '';
    for (const rec of sessionRecords) {
      if (rec.deleted) continue;
      if (currentRecId && rec.recordId === currentRecId) continue;
      for (const fid of rec.mediaFileIds || []) {
        const clean = String(fid || '').trim();
        if (clean) set.add(clean);
      }
    }
    return set;
  }, [sessionRecords, editingRecord?.recordId]);

  const enrichedSessionMedia = useMemo(() => {
    return sessionMedia.map((item) => {
      const serverTags = Array.isArray(item.tags) ? item.tags : [];
      const fallback = localTagMap[item.id];
      const merged = serverTags.length > 0 ? serverTags : fallback || [];
      return {...item, tags: merged};
    });
  }, [sessionMedia, localTagMap]);

  const availableMediaForRecord = useMemo(
    () => enrichedSessionMedia.filter((m) => !usedInOtherRecordsMediaIds.has(m.id)),
    [enrichedSessionMedia, usedInOtherRecordsMediaIds],
  );

  const excludedMediaCount = Math.max(0, enrichedSessionMedia.length - availableMediaForRecord.length);

  const activeSchedulesDesc = useMemo(() => {
    return [...schedules]
      .filter((s) => !s.deleted)
      .sort((a, b) => {
        const da = toYmdKey(a.date);
        const db = toYmdKey(b.date);
        if (da !== db) return db.localeCompare(da);
        return parseTimeRange(a.time).start.localeCompare(parseTimeRange(b.time).start);
      });
  }, [schedules]);

  const filteredRecordParticipantMembers = useMemo(() => {
    const q = recordParticipantSearch.trim().toLowerCase();
    if (!q) return activeMembers;
    return activeMembers.filter(
      (m) =>
        m.childName.toLowerCase().includes(q) ||
        m.furigana.toLowerCase().includes(q) ||
        m.memberNo.toLowerCase().includes(q) ||
        m.schoolName.toLowerCase().includes(q),
    );
  }, [activeMembers, recordParticipantSearch]);

  const mediaById = useMemo(() => {
    const map = new Map<string, DriveMediaItem>();
    for (const item of enrichedSessionMedia) {
      map.set(item.id, item);
    }
    return map;
  }, [enrichedSessionMedia]);

  const suggestedMediaTags = useMemo(() => {
    const set = new Set<string>(PRESET_MEDIA_TAGS);
    for (const item of enrichedSessionMedia) {
      for (const t of item.tags || []) {
        if (t) set.add(t);
      }
    }
    return Array.from(set);
  }, [enrichedSessionMedia]);

  const activeMemberNames = useMemo(
    () => activeMembers.map((m) => m.childName).filter(Boolean),
    [activeMembers],
  );

  const updateMediaColumns = useCallback((nextCols: number) => {
    const clamped = Math.max(1, Math.min(6, nextCols));
    setMediaColumns(clamped);
    localStorage.setItem(STORAGE_RECORD_MEDIA_COLS, String(clamped));
    setPinchToast(`${clamped}列表示`);
    window.setTimeout(() => {
      setPinchToast((curr) => (curr === `${clamped}列表示` ? null : curr));
    }, 1100);
  }, []);

  const handleRecordMediaTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
    }
  };

  const handleRecordMediaTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 2 || pinchStartDistRef.current === null) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    const ratio = dist / Math.max(1, pinchStartDistRef.current);
    if (ratio > 1.24) {
      updateMediaColumns(mediaColumns - 1);
      pinchStartDistRef.current = dist;
    } else if (ratio < 0.8) {
      updateMediaColumns(mediaColumns + 1);
      pinchStartDistRef.current = dist;
    }
  };

  const handleRecordMediaTouchEnd = () => {
    pinchStartDistRef.current = null;
  };

  const handleRecordMediaWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    if (e.deltaY < 0) {
      updateMediaColumns(mediaColumns - 1);
    } else if (e.deltaY > 0) {
      updateMediaColumns(mediaColumns + 1);
    }
  };

  const openMediaLightbox = (ids: string[], currentId: string, participantNames: string[] = []) => {
    const list = ids.includes(currentId) ? ids : [currentId];
    setPreviewContext({ids: list, currentId, participantNames});
    setLightboxZoomed(false);
    setLightboxTagInput('');
    setLightboxMemberSearch('');
    setShowAllMembersInLightbox(false);
  };

  const previewIndex = useMemo(() => {
    if (!previewContext) return -1;
    return previewContext.ids.indexOf(previewContext.currentId);
  }, [previewContext]);

  const previewMediaItem = useMemo(() => {
    if (!previewContext) return null;
    const found = mediaById.get(previewContext.currentId);
    if (found) return found;
    return {
      id: previewContext.currentId,
      name: '開催の様子',
      mimeType: '',
      modifiedTime: '',
      folder: 'session' as const,
      isVideo: false,
      tags: localTagMap[previewContext.currentId] || [],
    };
  }, [previewContext, mediaById, localTagMap]);

  useEffect(() => {
    if (!previewContext) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewContext(null);
        setLightboxZoomed(false);
      } else if (e.key === 'ArrowLeft' && previewIndex > 0) {
        setPreviewContext((prev) =>
          prev ? {...prev, currentId: prev.ids[previewIndex - 1]} : prev,
        );
        setLightboxZoomed(false);
      } else if (e.key === 'ArrowRight' && previewIndex >= 0 && previewIndex < previewContext.ids.length - 1) {
        setPreviewContext((prev) =>
          prev ? {...prev, currentId: prev.ids[previewIndex + 1]} : prev,
        );
        setLightboxZoomed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewContext, previewIndex]);

  const commitMediaTagUpdates = async (updates: Array<{fileId: string; tags: string[]}>) => {
    setSavingTags(true);
    try {
      const updateMap = new Map(updates.map((u) => [u.fileId, u.tags]));
      const nextLocal = {...localTagMap};
      updates.forEach((u) => {
        if (u.tags.length > 0) nextLocal[u.fileId] = u.tags;
        else delete nextLocal[u.fileId];
      });
      setLocalTagMap(nextLocal);
      writeLocalTagFallback(nextLocal);

      if (onSessionMediaChange) {
        onSessionMediaChange(
          sessionMedia.map((item) =>
            updateMap.has(item.id) ? {...item, tags: updateMap.get(item.id) || []} : item,
          ),
        );
      }

      const res = await updateDriveMediaTags(updates, actorName);
      if (res.needsGasUpdate) {
        onNotify('タグを保存しました（GASを最新版へ更新するとシートにも永続化されます）');
      } else {
        onNotify('タグを保存しました');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'タグの保存に失敗しました');
    } finally {
      setSavingTags(false);
    }
  };

  const handleToggleMediaTag = async (fileId: string, rawTag: string) => {
    const clean = rawTag.trim();
    if (!clean) return;
    const current = mediaById.get(fileId)?.tags || localTagMap[fileId] || [];
    const next = current.includes(clean)
      ? current.filter((t) => t !== clean)
      : [...current, clean];
    await commitMediaTagUpdates([{fileId, tags: next}]);
  };

  const clearStagedUploadFiles = useCallback(() => {
    setStagedUploadFiles((prev) => {
      prev.forEach((s) => URL.revokeObjectURL(s.previewUrl));
      return [];
    });
    setStagedUploadTags([]);
    setStagedUploadTagInput('');
    setStagedUploadMemberSearch('');
  }, []);

  const stageRecordIncomingFiles = useCallback(
    (incoming: File[]) => {
      const valid = incoming.filter(
        (f) => f.type.startsWith('image/') || f.type.startsWith('video/'),
      );
      if (valid.length === 0) {
        onNotify('画像または動画ファイルを選択してください');
        return;
      }
      const nextStaged: StagedRecordUploadFile[] = valid.map((file, idx) => ({
        id: `${Date.now()}-${idx}-${file.name}`,
        file,
        previewUrl: URL.createObjectURL(file),
        isVideo: file.type.startsWith('video/'),
      }));
      setStagedUploadFiles((prev) => [...prev, ...nextStaged]);
    },
    [onNotify],
  );

  const handleRecordEditorDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isStaffView) return;
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    recordDragDepthRef.current += 1;
    setIsDraggingRecordFiles(true);
  };

  const handleRecordEditorDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isStaffView) return;
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleRecordEditorDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isStaffView) return;
    e.preventDefault();
    recordDragDepthRef.current = Math.max(0, recordDragDepthRef.current - 1);
    if (recordDragDepthRef.current === 0) {
      setIsDraggingRecordFiles(false);
    }
  };

  const handleRecordEditorDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isStaffView) return;
    e.preventDefault();
    recordDragDepthRef.current = 0;
    setIsDraggingRecordFiles(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      stageRecordIncomingFiles(files);
    }
  };

  const handleStartRecordUpload = async () => {
    if (stagedUploadFiles.length === 0) return;
    const filesToUpload = [...stagedUploadFiles];
    const tagsToApply = [...stagedUploadTags];
    clearStagedUploadFiles();

    cancelRecordUploadRef.current = false;
    setRecordUploadProgress({
      active: true,
      total: filesToUpload.length,
      completed: 0,
      failed: 0,
      currentFileName: filesToUpload[0].file.name,
      stage: 'compressing',
      cancelled: false,
    });

    const newlyCreated: DriveMediaItem[] = [];
    let completed = 0;
    let failed = 0;
    let lastError = '';

    for (const entry of filesToUpload) {
      if (cancelRecordUploadRef.current) break;
      try {
        setRecordUploadProgress({
          active: true,
          total: filesToUpload.length,
          completed,
          failed,
          currentFileName: entry.file.name,
          stage: 'compressing',
          cancelled: false,
        });
        const prepared = await prepareMediaFileForUpload(entry.file);

        if (cancelRecordUploadRef.current) break;
        setRecordUploadProgress({
          active: true,
          total: filesToUpload.length,
          completed,
          failed,
          currentFileName: entry.file.name,
          stage: 'uploading',
          cancelled: false,
        });

        const res = await uploadDriveMedia({
          folder: 'session',
          fileName: prepared.fileName,
          mimeType: prepared.mimeType,
          base64Data: prepared.base64Data,
          actor: actorName,
          tags: tagsToApply,
        });

        if (res.file?.id) {
          prewarmDriveMediaObjectUrl(res.file.id, prepared.blob, 'full');
          newlyCreated.push({...res.file, tags: tagsToApply});
          if (tagsToApply.length > 0) {
            setLocalTagMap((prev) => {
              const next = {...prev, [res.file.id]: tagsToApply};
              writeLocalTagFallback(next);
              return next;
            });
          }
        }
        completed++;
      } catch (err) {
        failed++;
        lastError = err instanceof Error ? err.message : 'アップロードに失敗しました';
      }

      setRecordUploadProgress({
        active: true,
        total: filesToUpload.length,
        completed,
        failed,
        currentFileName: entry.file.name,
        stage: 'uploading',
        cancelled: cancelRecordUploadRef.current,
      });
    }

    if (newlyCreated.length > 0) {
      const existingIds = new Set(newlyCreated.map((f) => f.id));
      const merged = [...newlyCreated, ...sessionMedia.filter((i) => !existingIds.has(i.id))];
      onSessionMediaChange?.(merged);
      const uploadedIds = newlyCreated.map((f) => f.id);
      setEditingRecord((prev) => {
        if (!prev) return prev;
        const curSet = new Set(prev.mediaFileIds);
        const toAdd = uploadedIds.filter((id) => !curSet.has(id));
        return {...prev, mediaFileIds: [...prev.mediaFileIds, ...toAdd]};
      });
    }

    setRecordUploadProgress({
      active: false,
      total: filesToUpload.length,
      completed,
      failed,
      currentFileName: '',
      stage: 'done',
      cancelled: cancelRecordUploadRef.current,
    });

    if (failed > 0 && completed === 0) {
      onNotify(lastError || 'メディアのアップロードに失敗しました');
    } else if (failed > 0) {
      onNotify(`${completed}件追加完了 / ${failed}件失敗しました`);
    } else if (cancelRecordUploadRef.current) {
      onNotify(`${completed}件を追加して残りを中止しました`);
    } else {
      onNotify(`${completed}件のメディアをアップロードして開室録へ追加しました`);
    }

    window.setTimeout(() => {
      setRecordUploadProgress((curr) => (curr && !curr.active ? null : curr));
    }, 3500);

    onRefreshMedia?.().catch(() => undefined);
  };

  // Date descending order (newest dates at top; same-day sessions in chronological order)
  const sortedSchedulesDesc = useMemo(() => {
    const filtered = isDevMode && showDeleted
      ? schedules
      : schedules.filter((s) => !s.deleted);
    return [...filtered].sort((a, b) => {
      const da = toYmdKey(a.date);
      const db = toYmdKey(b.date);
      if (da !== db) return db.localeCompare(da);
      return parseTimeRange(a.time).start.localeCompare(parseTimeRange(b.time).start);
    });
  }, [schedules, isDevMode, showDeleted]);

  const schedulesByDate = useMemo(() => {
    const map = new Map<string, ScheduleSession[]>();
    for (const s of sortedSchedulesDesc) {
      const key = toYmdKey(s.date);
      if (!key) continue;
      const arr = map.get(key) || [];
      arr.push(s);
      map.set(key, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => parseTimeRange(a.time).start.localeCompare(parseTimeRange(b.time).start));
    }
    return map;
  }, [sortedSchedulesDesc]);

  const calendarCells = useMemo(() => {
    const {year, month} = calendarMonth;
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7;
    const cells: Array<{ymd: string; day: number; inMonth: boolean; dow: number}> = [];
    for (let i = 0; i < totalCells; i++) {
      const d = new Date(year, month, 1 - firstDow + i);
      const y = d.getFullYear();
      const m = d.getMonth();
      const day = d.getDate();
      cells.push({
        ymd: `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        day,
        inMonth: y === year && m === month,
        dow: d.getDay(),
      });
    }
    return cells;
  }, [calendarMonth]);

  const monthScheduleCount = useMemo(() => {
    const prefix = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, '0')}-`;
    return sortedSchedulesDesc.filter((s) => toYmdKey(s.date).startsWith(prefix)).length;
  }, [sortedSchedulesDesc, calendarMonth]);

  const displayedSchedules = useMemo(() => {
    if (reorderMode) {
      return (localOrder ?? sortedSchedulesDesc).filter((s) => !s.deleted);
    }
    if (selectedCalendarDate) {
      return sortedSchedulesDesc.filter((s) => toYmdKey(s.date) === selectedCalendarDate);
    }
    return sortedSchedulesDesc;
  }, [localOrder, sortedSchedulesDesc, reorderMode, selectedCalendarDate]);

  const recordsByDate = useMemo(() => {
    const map = new Map<string, SessionRecord[]>();
    for (const r of sortedSessionRecords) {
      const key = toYmdKey(r.date);
      if (!key) continue;
      const arr = map.get(key) || [];
      arr.push(r);
      map.set(key, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => parseTimeRange(a.time).start.localeCompare(parseTimeRange(b.time).start));
    }
    return map;
  }, [sortedSessionRecords]);

  const monthRecordCount = useMemo(() => {
    const prefix = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, '0')}-`;
    return sortedSessionRecords.filter((r) => toYmdKey(r.date).startsWith(prefix)).length;
  }, [sortedSessionRecords, calendarMonth]);

  const displayedSessionRecords = useMemo(() => {
    if (selectedRecordCalendarDate) {
      return sortedSessionRecords.filter((r) => toYmdKey(r.date) === selectedRecordCalendarDate);
    }
    return sortedSessionRecords;
  }, [sortedSessionRecords, selectedRecordCalendarDate]);

  const filteredParticipantMembers = useMemo(() => {
    const q = participantSearch.trim().toLowerCase();
    if (!q) return activeMembers;
    return activeMembers.filter(
      (m) =>
        m.childName.toLowerCase().includes(q) ||
        m.furigana.toLowerCase().includes(q) ||
        m.memberNo.toLowerCase().includes(q) ||
        m.schoolName.toLowerCase().includes(q),
    );
  }, [activeMembers, participantSearch]);

  const filteredWaitlistMembers = useMemo(() => {
    const q = waitlistSearch.trim().toLowerCase();
    if (!q) return activeMembers;
    return activeMembers.filter(
      (m) =>
        m.childName.toLowerCase().includes(q) ||
        m.furigana.toLowerCase().includes(q) ||
        m.memberNo.toLowerCase().includes(q) ||
        m.schoolName.toLowerCase().includes(q),
    );
  }, [activeMembers, waitlistSearch]);

  const activeMember = useMemo(
    () => activeMembers.find((m) => m.memberNo === selectedMemberNo) || activeMembers[0] || null,
    [activeMembers, selectedMemberNo],
  );

  const memberTicketBalance = useMemo(() => {
    if (!activeMember) return 0;
    return tickets
      .filter((t) => t.memberNo === activeMember.memberNo && !t.deleted)
      .reduce((sum, t) => sum + Math.max(0, t.remainingCount), 0);
  }, [tickets, activeMember]);

  const openEditor = (session: ScheduleSession) => {
    const parsed = parseTimeRange(session.time);
    setStartTime(parsed.start);
    setEndTime(parsed.end);
    setParticipantSearch('');
    setWaitlistSearch('');
    setSyncCalendar(true);
    setEditing({
      ...session,
      announcementText: session.announcementText || '',
      announcementUrl: session.announcementUrl || '',
      time: `${parsed.start}-${parsed.end}`,
    });
  };

  const openRecordEditor = (record: SessionRecord) => {
    const parsed = parseTimeRange(record.time);
    setRecordStartTime(parsed.start);
    setRecordEndTime(parsed.end);
    setRecordParticipantSearch('');
    setMediaPickerOpen(false);
    clearStagedUploadFiles();
    setTaggingMediaId(null);
    setEditingRecord({
      ...record,
      participants: [...record.participants],
      staffNames: [...record.staffNames],
      mediaFileIds: [...record.mediaFileIds],
      time: `${parsed.start}-${parsed.end}`,
    });
  };

  const applyScheduleCopyToRecord = (scheduleId: string) => {
    if (!scheduleId) {
      setEditingRecord((prev) => (prev ? {...prev, scheduleId: ''} : prev));
      return;
    }
    // Block selecting schedules that already have an active 開催記録
    if (activeRecordsByScheduleId.has(scheduleId)) {
      return;
    }
    const source = activeSchedulesDesc.find((s) => s.scheduleId === scheduleId);
    if (!source) {
      setEditingRecord((prev) => (prev ? {...prev, scheduleId: ''} : prev));
      return;
    }
    const parsed = parseTimeRange(source.time);
    setRecordStartTime(parsed.start);
    setRecordEndTime(parsed.end);
    setEditingRecord((prev) =>
      prev
        ? {
            ...prev,
            scheduleId: source.scheduleId,
            date: source.date || prev.date,
            time: `${parsed.start}-${parsed.end}`,
            participants: [...source.participants],
            staffNames: [...source.staffNames],
            mediaFileIds: source.mediaFileIds.filter((fid) => !usedInOtherRecordsMediaIds.has(fid)),
            memo: source.memo || '',
          }
        : prev,
    );
  };

  const handleToggleRecordDeleted = (record: SessionRecord, nextDeleted: boolean) => {
    const dateLabel = formatDateMdW(record.date);
    requestConfirm({
      title: nextDeleted
        ? 'この開室録を削除（非表示）にしますか？'
        : 'この開室録を復元しますか？',
      description: nextDeleted
        ? `${dateLabel} ${record.time} の開室録を一覧から非表示にします。開発者モードからいつでも復元できます。`
        : `${dateLabel} ${record.time} の開室録を一覧に復元します。`,
      confirmLabel: nextDeleted ? '削除する' : '復元する',
      destructive: nextDeleted,
      onConfirm: async () => {
        await setRecordDeleted({
          entity: 'sessionRecord',
          id: record.recordId,
          deleted: nextDeleted,
          actor: actorName,
        });
        setEditingRecord(null);
        await onRefresh();
        onNotify(
          nextDeleted
            ? `${dateLabel} の開室録を削除（非表示）にしました`
            : `${dateLabel} の開室録を復元しました`,
        );
      },
    });
  };

  const handleSaveSessionRecord = () => {
    if (!editingRecord || !editingRecord.date) return;
    if (recordEndTime <= recordStartTime) {
      onNotify('終了時間は開始時間より後に設定してください');
      return;
    }
    const payload: SessionRecord = {
      ...editingRecord,
      time: `${recordStartTime}-${recordEndTime}`,
    };
    requestConfirm({
      title: '開室録を保存しますか？',
      description: `${formatDateMdW(payload.date)} ${payload.time} の開室録を予約帳スプレッドシートの「開室録」シートへ保存します。`,
      confirmLabel: '保存する',
      onConfirm: async () => {
        await saveSessionRecord(payload, actorName);
        setEditingRecord(null);
        await onRefresh();
        onNotify('開室録を保存しました');
      },
    });
  };

  const handleToggleScheduleDeleted = (session: ScheduleSession, nextDeleted: boolean) => {
    const dateLabel = formatDateMdW(session.date);
    requestConfirm({
      title: nextDeleted
        ? 'このスケジュールを削除（非表示）にしますか？'
        : 'このスケジュールを復元しますか？',
      description: nextDeleted
        ? `${dateLabel} ${session.time} の削除フラグを有効にします。一覧から非表示になりますが、開発者モードからいつでも復元できます。`
        : `${dateLabel} ${session.time} の削除フラグを解除して一覧に復元します。`,
      confirmLabel: nextDeleted ? '削除する' : '復元する',
      destructive: nextDeleted,
      onConfirm: async () => {
        await setRecordDeleted({
          entity: 'schedule',
          id: session.scheduleId,
          deleted: nextDeleted,
          actor: actorName,
        });
        setEditing(null);
        await onRefresh();
        onNotify(
          nextDeleted
            ? `${dateLabel} のスケジュールを削除（非表示）にしました`
            : `${dateLabel} のスケジュールを復元しました`,
        );
      },
    });
  };

  const handleSaveSchedule = () => {
    if (!editing || !editing.date) return;
    if (endTime <= startTime) {
      onNotify('終了時間は開始時間より後に設定してください');
      return;
    }
    const trimmedUrl = String(editing.announcementUrl || '').trim();
    if (trimmedUrl && !sanitizeHttpUrl(trimmedUrl)) {
      onNotify('告知リンクURLは https:// または http:// から始まるURLを入力してください');
      return;
    }
    const payload: ScheduleSession = {
      ...editing,
      announcementText: String(editing.announcementText || '').trim(),
      announcementUrl: trimmedUrl,
      time: `${startTime}-${endTime}`,
    };
    requestConfirm({
      title: 'スケジュールを保存しますか？',
      description: `${formatDateMdW(payload.date)} ${payload.time} の開催情報を予約帳スプレッドシートへ書き込みます。${
        syncCalendar ? '\nGoogleカレンダーにも自動で反映されます。' : ''
      }`,
      confirmLabel: '保存する',
      onConfirm: async () => {
        const res = await saveScheduleSession(payload, syncCalendar, actorName);
        setEditing(null);
        await onRefresh();
        if (syncCalendar && res.calendarWarning) {
          setSaveCalendarWarn(res.calendarWarning);
          onNotify('スケジュールを保存しました（カレンダー同期に注意あり）');
        } else {
          setSaveCalendarWarn(null);
          onNotify(
            syncCalendar && res.calendarSynced
              ? 'スケジュールを保存し、Googleカレンダーに反映しました'
              : 'スケジュールを保存しました',
          );
        }
      },
    });
  };

  const handleCommitReorder = () => {
    if (!localOrder) {
      setReorderMode(false);
      return;
    }
    const ids = localOrder.map((s) => s.scheduleId);
    requestConfirm({
      title: 'スケジュールの並び順を保存しますか？',
      description: `${ids.length}件の開催スケジュールの表示順を予約帳スプレッドシートへ反映します。`,
      confirmLabel: '並び順を保存',
      onConfirm: async () => {
        await reorderSchedules(ids, actorName);
        setLocalOrder(null);
        setReorderMode(false);
        await onRefresh();
        onNotify('スケジュールの並び順を保存しました');
      },
    });
  };

  const handleMemberReserve = (session: ScheduleSession) => {
    if (!activeMember) {
      onNotify('予約する会員プロフィールを選択してください');
      return;
    }
    const free = Math.max(0, session.capacity - session.participants.length);
    const isWaitlist = free === 0;
    const dateLabel = formatDateMdW(session.date);
    requestConfirm({
      title: isWaitlist ? 'キャンセル待ちに登録しますか？' : 'この日程を予約しますか？',
      description: isWaitlist
        ? `${activeMember.childName}さまを ${dateLabel} ${session.time} のキャンセル待ちに登録します（この時点ではチケットは消費されません）。`
        : `${activeMember.childName}さまの ${dateLabel} ${session.time} の参加枠を予約します。\n有効チケットを1回消費し、予約帳と会員名簿を同時に更新します。`,
      confirmLabel: isWaitlist ? 'キャンセル待ち登録' : '予約を確定する',
      onConfirm: async () => {
        const res = await reserveScheduleSlot({
          scheduleId: session.scheduleId,
          memberNo: activeMember.memberNo,
          childName: activeMember.childName,
          actor: activeMember.childName,
        });
        await onRefresh();
        onNotify(
          res.outcome === 'confirmed'
            ? `${dateLabel} の予約が完了しました`
            : `${dateLabel} のキャンセル待ちを受け付けました`,
        );
      },
    });
  };

  return (
    <div className="space-y-3 min-w-0">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-end md:justify-between gap-2">
        <div className="hidden md:block min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-[#3A2930] dark:text-[#F7EDF0]">
            {viewMode === 'records'
              ? isStaffView
                ? '開室録'
                : '参加記録'
              : isStaffView
                ? '予約帳'
                : '予約'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {viewMode === 'schedule' ? (
            <>
              {isDevMode && deletedScheduleCount > 0 && (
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
                    {showDeleted ? '削除済みを隠す' : `削除済みを表示 (${deletedScheduleCount}件)`}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowMonthCalendar((v) => !v)}
                title="月カレンダー"
                aria-label="月カレンダー"
                className={`relative group min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded border transition-colors ${
                  showMonthCalendar
                    ? 'border-[#F5C6D4] bg-[#FDEBF0] text-[#9E3651] dark:border-[#633C49] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                    : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]'
                }`}
              >
                <Calendar className="w-4 h-4" />
                <span className="pointer-events-none absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-30 whitespace-nowrap rounded bg-[#3A2930] dark:bg-[#F7EDF0] px-2 py-1 text-[11px] font-medium text-white dark:text-[#261D21] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shadow-sm">
                  月カレンダー
                </span>
              </button>

              {isStaffView && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (reorderMode) {
                        handleCommitReorder();
                      } else {
                        setSelectedCalendarDate(null);
                        setLocalOrder(sortedSchedulesDesc.filter((s) => !s.deleted));
                        setReorderMode(true);
                      }
                    }}
                    title={reorderMode ? '並替を保存' : '並替'}
                    aria-label={reorderMode ? '並替を保存' : '並替'}
                    className={`relative group min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded transition-colors ${
                      reorderMode
                        ? 'bg-[#D45D79] dark:bg-[#C85A75] text-white'
                        : 'border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]'
                    }`}
                  >
                    {reorderMode ? (
                      <Check className="w-4 h-4" />
                    ) : (
                      <ArrowUpDown className="w-4 h-4" />
                    )}
                    <span className="pointer-events-none absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-30 whitespace-nowrap rounded bg-[#3A2930] dark:bg-[#F7EDF0] px-2 py-1 text-[11px] font-medium text-white dark:text-[#261D21] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shadow-sm">
                      {reorderMode ? '並替を保存' : '並替'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditor(emptySchedule(selectedCalendarDate || undefined))}
                    title="開催を追加"
                    aria-label="開催を追加"
                    className="relative group min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] text-white transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span className="pointer-events-none absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-30 whitespace-nowrap rounded bg-[#3A2930] dark:bg-[#F7EDF0] px-2 py-1 text-[11px] font-medium text-white dark:text-[#261D21] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shadow-sm">
                      開催を追加
                    </span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              {isDevMode && deletedRecordCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDeletedRecords((v) => !v)}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 rounded border px-2.5 text-xs font-semibold whitespace-nowrap ${
                    showDeletedRecords
                      ? 'border-[#C9B3E3] bg-[#F5EFFB] text-[#7C58A6] dark:border-[#6A518B] dark:bg-[#312442] dark:text-[#D1B7F0]'
                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>
                    {showDeletedRecords ? '削除済みを隠す' : `削除済みを表示 (${deletedRecordCount}件)`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowMonthCalendar((v) => !v)}
                title="月カレンダー"
                aria-label="月カレンダー"
                className={`relative group min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded border transition-colors ${
                  showMonthCalendar
                    ? 'border-[#F5C6D4] bg-[#FDEBF0] text-[#9E3651] dark:border-[#633C49] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                    : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]'
                }`}
              >
                <Calendar className="w-4 h-4" />
                <span className="pointer-events-none absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-30 whitespace-nowrap rounded bg-[#3A2930] dark:bg-[#F7EDF0] px-2 py-1 text-[11px] font-medium text-white dark:text-[#261D21] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shadow-sm">
                  月カレンダー
                </span>
              </button>
              <div
                className="inline-flex items-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] overflow-hidden"
                title="ピンチ操作またはボタンでメディアの列数を変更"
              >
                <button
                  type="button"
                  onClick={() => updateMediaColumns(mediaColumns - 1)}
                  disabled={mediaColumns <= 1}
                  aria-label="メディアを大きく表示（列数を減らす）"
                  className="min-h-[34px] px-2 text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] disabled:opacity-35 transition-colors"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="inline-flex items-center gap-1 px-2 text-xs font-mono-num font-semibold text-[#3A2930] dark:text-[#F7EDF0] border-x border-[#F1D6DF] dark:border-[#44343C]">
                  <Grid2x2 className="w-3 h-3 text-[#B94462] dark:text-[#F29EB2]" />
                  {mediaColumns}列
                </span>
                <button
                  type="button"
                  onClick={() => updateMediaColumns(mediaColumns + 1)}
                  disabled={mediaColumns >= 6}
                  aria-label="メディアを小さく表示（列数を増やす）"
                  className="min-h-[34px] px-2 text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] disabled:opacity-35 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {isStaffView && (
                <button
                  type="button"
                  onClick={() => {
                    const targetDate = selectedRecordCalendarDate;
                    const matchedUnrecorded = targetDate
                      ? activeSchedulesDesc.find(
                          (s) =>
                            toYmdKey(s.date) === targetDate &&
                            !activeRecordsByScheduleId.has(s.scheduleId),
                        )
                      : activeSchedulesDesc.find(
                          (s) => !activeRecordsByScheduleId.has(s.scheduleId),
                        );
                    const draft = emptySessionRecord(matchedUnrecorded, usedMediaInAllRecords);
                    if (targetDate && !matchedUnrecorded) {
                      draft.date = targetDate;
                    }
                    openRecordEditor(draft);
                  }}
                  title="開室録を追加"
                  aria-label="開室録を追加"
                  className="relative group min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] text-white transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span className="pointer-events-none absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-30 whitespace-nowrap rounded bg-[#3A2930] dark:bg-[#F7EDF0] px-2 py-1 text-[11px] font-medium text-white dark:text-[#261D21] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shadow-sm">
                    開室録を追加
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Pinch Column Change Toast */}
      {pinchToast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 rounded-full bg-[#3A2930]/90 dark:bg-[#F7EDF0]/95 px-3.5 py-1.5 text-xs font-semibold text-white dark:text-[#261D21] shadow-md pointer-events-none">
          {pinchToast}
        </div>
      )}

      {/* Calendar Sync Warning Banner */}
      {saveCalendarWarn && (
        <div className="flex items-start justify-between gap-3 rounded-md border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-3 py-2 text-xs text-[#B93A48] dark:text-[#F2909A]">
          <p>{saveCalendarWarn}</p>
          <button
            type="button"
            onClick={() => setSaveCalendarWarn(null)}
            className="shrink-0 p-0.5 hover:opacity-75"
            aria-label="閉じる"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {viewMode === 'schedule' ? (
        <>
          {/* Member Perspective Selector & Ticket Balance Bar */}
          {role === 'member' && (
            <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-3">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  {activeMember ? (
                    <DriveMedia
                      fileId={activeMember.photoFileId}
                      alt={activeMember.childName}
                      fallbackKind="avatar"
                      className="w-10 h-10 rounded-full shrink-0 border border-[#F1D6DF] dark:border-[#44343C]"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <label className="block text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                      利用者プロフィール
                    </label>
                    {activeMembers.length > 0 && activeMember ? (
                      activeMembers.length > 1 ? (
                        <select
                          value={activeMember.memberNo}
                          onChange={(e) => onSelectMemberNo(e.target.value)}
                          className="mt-0.5 w-full sm:w-auto rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#1C1518] px-2.5 py-1 text-sm font-semibold text-[#3A2930] dark:text-[#F7EDF0]"
                        >
                          {activeMembers.map((m) => (
                            <option key={m.memberNo} value={m.memberNo}>
                              {m.childName}（{m.memberNo}）
                            </option>
                          ))}
                        </select>
                      ) : (
                        <p className="mt-0.5 text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                          {activeMember.childName}
                          <span className="ml-1.5 font-mono-num text-xs font-normal text-[#8C727D] dark:text-[#A48E96]">
                            （{activeMember.memberNo}）
                          </span>
                        </p>
                      )
                    ) : (
                      <p className="text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                        会員情報がまだ登録されていません
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-4 border-t sm:border-t-0 pt-2 sm:pt-0 border-[#F7E5EC] dark:border-[#382B31]">
                  <div>
                    <span className="block text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                      有効チケット残高
                    </span>
                    <div className="flex items-baseline gap-1">
                      <Ticket className="w-3.5 h-3.5 text-[#B94462] dark:text-[#F29EB2] self-center mr-0.5" />
                      <span className="font-mono-num text-xl font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                        {memberTicketBalance}
                      </span>
                      <span className="text-xs text-[#8C727D] dark:text-[#A48E96]">回</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Reorder instruction bar */}
          {reorderMode && (
        <div className="flex items-center justify-between rounded border border-[#F5C6D4] bg-[#FDEBF0] dark:border-[#633C49] dark:bg-[#3A232B] px-3 py-2 text-xs text-[#9E3651] dark:text-[#F5B8C7]">
          <span>
            長押しして上下にドラッグすると順番を並べ替えられます。完了したら「並替を保存」を押してください。
          </span>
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

      <div
        className={
          showMonthCalendar
            ? 'grid grid-cols-1 lg:grid-cols-12 gap-3 items-start'
            : 'space-y-3'
        }
      >
        {/* Interactive Month Calendar */}
        {showMonthCalendar && (
          <div className="lg:col-span-5 lg:sticky lg:top-16 min-w-0 rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F7E5EC] dark:border-[#382B31] px-3 py-2 bg-[#FFF7F9] dark:bg-[#20181C]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setCalendarMonth((prev) =>
                    prev.month === 0
                      ? {year: prev.year - 1, month: 11}
                      : {year: prev.year, month: prev.month - 1},
                  )
                }
                className="w-7 h-7 inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                aria-label="前月"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono-num text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] px-1.5">
                {calendarMonth.year}年{calendarMonth.month + 1}月
              </span>
              <button
                type="button"
                onClick={() =>
                  setCalendarMonth((prev) =>
                    prev.month === 11
                      ? {year: prev.year + 1, month: 0}
                      : {year: prev.year, month: prev.month + 1},
                  )
                }
                className="w-7 h-7 inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                aria-label="翌月"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setCalendarMonth({year: now.getFullYear(), month: now.getMonth()});
                  setSelectedCalendarDate(null);
                }}
                className="ml-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2 py-1 text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
              >
                今月
              </button>
            </div>
            <span className="font-mono-num text-[11px] font-medium text-[#8C727D] dark:text-[#A48E96]">
              開催 {monthScheduleCount}件
            </span>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-[#F7E5EC] dark:border-[#382B31] bg-[#FFFBFD] dark:bg-[#221A1E]">
            {WEEKDAY_HEADERS.map((label, idx) => (
              <div
                key={label}
                className={`py-1.5 text-center text-[11px] font-semibold ${
                  idx === 0
                    ? 'text-[#B94462] dark:text-[#F29EB2]'
                    : idx === 6
                      ? 'text-[#4B6A8E] dark:text-[#8CAED6]'
                      : 'text-[#8C727D] dark:text-[#A48E96]'
                }`}
              >
                {label}
              </div>
            ))}
          </div>

          {/* Month Day Cells */}
          <div className="grid grid-cols-7 divide-x divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
            {calendarCells.map((cell) => {
              const daySessions = schedulesByDate.get(cell.ymd) || [];
              const isToday = cell.ymd === todayYmd;
              const isSelected = selectedCalendarDate === cell.ymd;
              return (
                <button
                  key={cell.ymd}
                  type="button"
                  onClick={() =>
                    setSelectedCalendarDate((prev) => (prev === cell.ymd ? null : cell.ymd))
                  }
                  className={`min-w-0 overflow-hidden min-h-[54px] sm:min-h-[74px] p-1 flex flex-col items-stretch justify-start gap-0.5 text-left transition-colors ${
                    !cell.inMonth ? 'opacity-40 bg-[#FDF9FB] dark:bg-[#1E171A]' : ''
                  } ${
                    isSelected
                      ? 'bg-[#FDEBF0] dark:bg-[#3A232B] ring-1 ring-inset ring-[#D45D79]'
                      : 'hover:bg-[#FFF7F9] dark:hover:bg-[#2C2126]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-0.5">
                    <span
                      className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-mono-num text-[11px] font-semibold ${
                        isToday
                          ? 'bg-[#D45D79] text-white'
                          : cell.dow === 0
                            ? 'text-[#B94462] dark:text-[#F29EB2]'
                            : cell.dow === 6
                              ? 'text-[#4B6A8E] dark:text-[#8CAED6]'
                              : 'text-[#3A2930] dark:text-[#EFE1E6]'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {daySessions.length > 0 && (
                      <span className="sm:hidden font-mono-num text-[10px] font-bold text-[#B94462] dark:text-[#F29EB2]">
                        {daySessions.length}
                      </span>
                    )}
                  </div>

                  {/* Mobile compact indicators */}
                  {daySessions.length > 0 && (
                    <div className="flex sm:hidden flex-wrap gap-0.5 mt-0.5">
                      {daySessions.slice(0, 3).map((s) => {
                        const free = Math.max(0, s.capacity - s.participants.length);
                        const waitFree = Math.max(0, s.waitlistCapacity - s.waitlist.length);
                        return (
                          <span
                            key={s.scheduleId}
                            className={`h-1.5 w-full rounded-sm ${
                              s.deleted
                                ? 'bg-[#D4A4AB]'
                                : free > 0
                                  ? 'bg-[#5FA881]'
                                  : waitFree > 0
                                    ? 'bg-[#D69E4B]'
                                    : 'bg-[#D45D79]'
                            }`}
                          />
                        );
                      })}
                    </div>
                  )}

                  {/* Desktop/Tablet session chips */}
                  {daySessions.length > 0 && (
                    <div className="hidden sm:flex flex-col gap-0.5 min-w-0">
                      {daySessions.slice(0, 2).map((s) => {
                        const free = Math.max(0, s.capacity - s.participants.length);
                        const waitFree = Math.max(0, s.waitlistCapacity - s.waitlist.length);
                        const startLabel = parseTimeRange(s.time).start;
                        return (
                          <span
                            key={s.scheduleId}
                            className={`truncate rounded px-1 py-0.5 font-mono-num text-[10px] leading-tight font-semibold ${
                              s.deleted
                                ? 'bg-[#FDF0F1] text-[#B93A48] line-through dark:bg-[#3A2024] dark:text-[#F2909A]'
                                : free > 0
                                  ? 'bg-[#EAF6EF] text-[#2F6D4F] dark:bg-[#1E3529] dark:text-[#86CFA9]'
                                  : waitFree > 0
                                    ? 'bg-[#FDF6E8] text-[#9A631B] dark:bg-[#352A18] dark:text-[#E8B76F]'
                                    : 'bg-[#FDF0F1] text-[#B93A48] dark:bg-[#3A2024] dark:text-[#F2909A]'
                            }`}
                          >
                            {startLabel} {free > 0 ? `残${free}` : waitFree > 0 ? '待機' : '満席'}
                          </span>
                        );
                      })}
                      {daySessions.length > 2 && (
                        <span className="font-mono-num text-[10px] text-[#8C727D] dark:text-[#A48E96] pl-0.5">
                          +{daySessions.length - 2}件
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Date Filter Bar */}
          {selectedCalendarDate && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F7E5EC] dark:border-[#382B31] bg-[#FFF7F9] dark:bg-[#20181C] px-3 py-2 text-xs">
              <span className="font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                {formatDateMdW(selectedCalendarDate)} の開催（{displayedSchedules.length}件）
              </span>
              <div className="flex items-center gap-2">
                {isStaffView && (
                  <button
                    type="button"
                    onClick={() => openEditor(emptySchedule(selectedCalendarDate))}
                    className="inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    <Plus className="w-3 h-3" />
                    <span>この日に追加</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedCalendarDate(null)}
                  className="inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2.5 py-1 text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE]"
                >
                  <X className="w-3 h-3" />
                  <span>すべて表示</span>
                </button>
              </div>
            </div>
          )}
          </div>
        )}

        {/* Schedule List */}
        <div className={showMonthCalendar ? 'lg:col-span-7 min-w-0' : 'min-w-0'}>
      {displayedSchedules.length === 0 ? (
        <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-6 text-center">
          <p className="text-sm font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
            {selectedCalendarDate
              ? `${formatDateMdW(selectedCalendarDate)} の開催スケジュールはありません`
              : '開催スケジュールがまだ登録されていません'}
          </p>
          <p className="mt-1 text-xs text-[#8C727D] dark:text-[#A48E96]">
            {selectedCalendarDate
              ? '「すべて表示」を押すと全日程の一覧に戻ります。'
              : isStaffView
                ? '右上の「開催を追加」から最初のアトリエ日程を登録できます。'
                : '管理スタッフがスケジュールを登録するとここに空席状況が表示されます。'}
          </p>
        </div>
      ) : (
        <LongPressSortableList
          items={displayedSchedules}
          getId={(s) => s.scheduleId}
          reorderEnabled={reorderMode && isStaffView}
          onReorder={(next) => setLocalOrder(next)}
          renderItem={(session) => {
            const free = Math.max(0, session.capacity - session.participants.length);
            const waitFree = Math.max(0, session.waitlistCapacity - session.waitlist.length);
            const alreadyBooked =
              activeMember && session.participants.includes(activeMember.childName);
            const alreadyWaitlisted =
              activeMember && session.waitlist.includes(activeMember.childName);

            return (
              <div
                onClick={() => {
                  if (reorderMode) return;
                  setDetailScheduleId(session.scheduleId);
                }}
                className={`rounded-md border p-3 transition-colors ${
                  reorderMode ? '' : 'cursor-pointer'
                } ${
                  session.deleted
                    ? 'border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1]/70 dark:bg-[#3A2024]/40 opacity-80'
                    : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] hover:border-[#E4AEBF] dark:hover:border-[#6B4F5C]'
                }`}
              >
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-mono-num text-base font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                        {formatDateMdW(session.date)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] font-mono-num">
                        <Clock className="w-3.5 h-3.5" />
                        {session.time}
                      </span>
                      <span className="text-[#E6C2CE] dark:text-[#54404A]" aria-hidden="true">
                        ·
                      </span>
                      <span
                        title={
                          free > 0
                            ? `空席 ${free}名`
                            : waitFree > 0
                              ? `満席 / キャンセル待ち可（残${waitFree}枠）`
                              : '満席・待機枠終了'
                        }
                        aria-label={
                          free > 0
                            ? `空席 ${free}名`
                            : waitFree > 0
                              ? `満席 / キャンセル待ち可（残${waitFree}枠）`
                              : '満席・待機枠終了'
                        }
                        className={`inline-flex items-center gap-1 text-xs font-semibold font-mono-num ${
                          free > 0
                            ? 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                            : waitFree > 0
                              ? 'text-[#9A631B] dark:text-[#E8B76F]'
                              : 'text-[#B93A48] dark:text-[#F2909A]'
                        }`}
                      >
                        {free > 0 ? (
                          <>
                            <Armchair className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{free}</span>
                          </>
                        ) : waitFree > 0 ? (
                          `満席 / キャンセル待ち可（残${waitFree}枠）`
                        ) : (
                          '満席・待機枠終了'
                        )}
                      </span>
                      {session.deleted && (
                        <span className="text-[11px] font-semibold text-[#B93A48] dark:text-[#F2909A]">
                          削除済
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#8C727D] dark:text-[#A48E96]">
                      <span className="font-mono-num">
                        参加枠 {session.participants.length}/{session.capacity}名
                      </span>
                      <span>·</span>
                      <span className="font-mono-num">
                        待機枠 {session.waitlist.length}/{session.waitlistCapacity}名
                      </span>
                      {session.staffNames.length > 0 && (
                        <>
                          <span>·</span>
                          <span>先生: {session.staffNames.join('、')}</span>
                        </>
                      )}
                    </div>

                    {isStaffView && session.participants.length > 0 && (
                      <div className="pt-0.5 text-xs text-[#3A2930] dark:text-[#EFE1E6]">
                        <span className="font-semibold text-[#8C727D] dark:text-[#A48E96] mr-1.5">
                          参加者:
                        </span>
                        {session.participants.join('、')}
                      </div>
                    )}

                    {isStaffView && session.waitlist.length > 0 && (
                      <div className="text-xs text-[#9A631B] dark:text-[#E8B76F]">
                        <span className="font-semibold mr-1.5">キャンセル待ち:</span>
                        {session.waitlist.join('、')}
                      </div>
                    )}

                    {(session.announcementText?.trim() || sanitizeHttpUrl(session.announcementUrl)) && (
                      <div className="mt-1 rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#1E161A] px-2.5 py-2 space-y-1 text-xs">
                        <div className="inline-flex items-center gap-1 font-semibold text-[#B94462] dark:text-[#F29EB2]">
                          <Megaphone className="w-3.5 h-3.5 shrink-0" />
                          <span>お知らせ</span>
                        </div>
                        {session.announcementText?.trim() && (
                          <p className="text-[#3A2930] dark:text-[#EFE1E6] whitespace-pre-line leading-relaxed">
                            {session.announcementText.trim()}
                          </p>
                        )}
                        {sanitizeHttpUrl(session.announcementUrl) && (
                          <div>
                            <a
                              href={sanitizeHttpUrl(session.announcementUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 font-semibold text-[#B94462] dark:text-[#F29EB2] hover:underline underline-offset-2 break-all"
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              <span>{sanitizeHttpUrl(session.announcementUrl)}</span>
                            </a>
                          </div>
                        )}
                      </div>
                    )}

                    {session.memo && (
                      <p className="text-xs text-[#6E5660] dark:text-[#CBB6BE] leading-relaxed">
                        {session.memo}
                      </p>
                    )}

                    {session.mediaFileIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {session.mediaFileIds.slice(0, 4).map((fid) => (
                          <button
                            key={fid}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openMediaLightbox(session.mediaFileIds, fid, session.participants);
                            }}
                            className="rounded overflow-hidden border border-[#F1D6DF] dark:border-[#44343C] focus:outline-none focus:ring-2 focus:ring-[#D45D79]"
                            aria-label="メディアを拡大表示"
                          >
                            <DriveMedia
                              fileId={fid}
                              alt="開催の様子"
                              isVideo={mediaById.get(fid)?.isVideo}
                              className="w-12 h-12"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right Actions */}
                  {((isStaffView && session.deleted && isDevMode) || !isStaffView) && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {isStaffView ? (
                        session.deleted &&
                        isDevMode && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleScheduleDeleted(session, false);
                            }}
                            className="min-h-[36px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2.5 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0] whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>復元</span>
                          </button>
                        )
                      ) : alreadyBooked ? (
                        <span className="text-xs font-semibold text-[#3F7D5E] dark:text-[#7DC7A3]">
                          予約済み
                        </span>
                      ) : alreadyWaitlisted ? (
                        <span className="text-xs font-semibold text-[#9A631B] dark:text-[#E8B76F]">
                          キャンセル待ち中
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!activeMember || (free === 0 && waitFree === 0)}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleMemberReserve(session);
                          }}
                          className="min-h-[36px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-4 text-xs font-semibold text-white disabled:opacity-40 transition-colors whitespace-nowrap"
                        >
                          {free > 0 ? '予約する' : 'キャンセル待ち'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          }}
        />
      )}
        </div>
      </div>
        </>
      ) : (
        /* 開催記録（スタッフ・開発者） / 参加記録（会員） */
        <>
          <div
            className={
              showMonthCalendar
                ? 'grid grid-cols-1 lg:grid-cols-12 gap-3 items-start'
                : 'space-y-3'
            }
          >
            {/* Interactive Month Calendar for 開催記録 / 参加記録 */}
            {showMonthCalendar && (
              <div className="lg:col-span-5 lg:sticky lg:top-16 min-w-0 rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F7E5EC] dark:border-[#382B31] px-3 py-2 bg-[#FFF7F9] dark:bg-[#20181C]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setCalendarMonth((prev) =>
                        prev.month === 0
                          ? {year: prev.year - 1, month: 11}
                          : {year: prev.year, month: prev.month - 1},
                      )
                    }
                    className="w-7 h-7 inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                    aria-label="前月"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="font-mono-num text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] px-1.5">
                    {calendarMonth.year}年{calendarMonth.month + 1}月
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCalendarMonth((prev) =>
                        prev.month === 11
                          ? {year: prev.year + 1, month: 0}
                          : {year: prev.year, month: prev.month + 1},
                      )
                    }
                    className="w-7 h-7 inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                    aria-label="翌月"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      setCalendarMonth({year: now.getFullYear(), month: now.getMonth()});
                      setSelectedRecordCalendarDate(null);
                    }}
                    className="ml-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2 py-1 text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]"
                  >
                    今月
                  </button>
                </div>
                <span className="font-mono-num text-[11px] font-medium text-[#8C727D] dark:text-[#A48E96]">
                  記録 {monthRecordCount}件
                </span>
              </div>

              {/* Weekday Headers */}
              <div className="grid grid-cols-7 border-b border-[#F7E5EC] dark:border-[#382B31] bg-[#FFFBFD] dark:bg-[#221A1E]">
                {WEEKDAY_HEADERS.map((label, idx) => (
                  <div
                    key={label}
                    className={`py-1.5 text-center text-[11px] font-semibold ${
                      idx === 0
                        ? 'text-[#B94462] dark:text-[#F29EB2]'
                        : idx === 6
                          ? 'text-[#4B6A8E] dark:text-[#8CAED6]'
                          : 'text-[#8C727D] dark:text-[#A48E96]'
                    }`}
                  >
                    {label}
                  </div>
                ))}
              </div>

              {/* Month Day Cells */}
              <div className="grid grid-cols-7 divide-x divide-y divide-[#F7E5EC] dark:divide-[#382B31]">
                {calendarCells.map((cell) => {
                  const dayRecords = recordsByDate.get(cell.ymd) || [];
                  const isToday = cell.ymd === todayYmd;
                  const isSelected = selectedRecordCalendarDate === cell.ymd;
                  return (
                    <button
                      key={cell.ymd}
                      type="button"
                      onClick={() =>
                        setSelectedRecordCalendarDate((prev) =>
                          prev === cell.ymd ? null : cell.ymd,
                        )
                      }
                      className={`min-w-0 overflow-hidden min-h-[54px] sm:min-h-[74px] p-1 flex flex-col items-stretch justify-start gap-0.5 text-left transition-colors ${
                        !cell.inMonth ? 'opacity-40 bg-[#FDF9FB] dark:bg-[#1E171A]' : ''
                      } ${
                        isSelected
                          ? 'bg-[#FDEBF0] dark:bg-[#3A232B] ring-1 ring-inset ring-[#D45D79]'
                          : 'hover:bg-[#FFF7F9] dark:hover:bg-[#2C2126]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-0.5">
                        <span
                          className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-mono-num text-[11px] font-semibold ${
                            isToday
                              ? 'bg-[#D45D79] text-white'
                              : cell.dow === 0
                                ? 'text-[#B94462] dark:text-[#F29EB2]'
                                : cell.dow === 6
                                  ? 'text-[#4B6A8E] dark:text-[#8CAED6]'
                                  : 'text-[#3A2930] dark:text-[#EFE1E6]'
                          }`}
                        >
                          {cell.day}
                        </span>
                        {dayRecords.length > 0 && (
                          <span className="sm:hidden font-mono-num text-[10px] font-bold text-[#B94462] dark:text-[#F29EB2]">
                            {dayRecords.length}
                          </span>
                        )}
                      </div>

                      {/* Mobile compact indicators */}
                      {dayRecords.length > 0 && (
                        <div className="flex sm:hidden flex-wrap gap-0.5 mt-0.5">
                          {dayRecords.slice(0, 3).map((r) => (
                            <span
                              key={r.recordId}
                              className={`h-1.5 w-full rounded-sm ${
                                r.deleted ? 'bg-[#D4A4AB]' : 'bg-[#D45D79]'
                              }`}
                            />
                          ))}
                        </div>
                      )}

                      {/* Desktop/Tablet record chips */}
                      {dayRecords.length > 0 && (
                        <div className="hidden sm:flex flex-col gap-0.5 min-w-0">
                          {dayRecords.slice(0, 2).map((r) => {
                            const startLabel = parseTimeRange(r.time).start;
                            return (
                              <span
                                key={r.recordId}
                                className={`truncate rounded px-1 py-0.5 font-mono-num text-[10px] leading-tight font-semibold ${
                                  r.deleted
                                    ? 'bg-[#FDF0F1] text-[#B93A48] line-through dark:bg-[#3A2024] dark:text-[#F2909A]'
                                    : 'bg-[#FDEBF0] text-[#9E3651] dark:bg-[#3A232B] dark:text-[#F29EB2]'
                                }`}
                              >
                                {startLabel} {r.participants.length}名
                              </span>
                            );
                          })}
                          {dayRecords.length > 2 && (
                            <span className="font-mono-num text-[10px] text-[#8C727D] dark:text-[#A48E96] pl-0.5">
                              +{dayRecords.length - 2}件
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Selected Date Filter Bar */}
              {selectedRecordCalendarDate && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F7E5EC] dark:border-[#382B31] bg-[#FFF7F9] dark:bg-[#20181C] px-3 py-2 text-xs">
                  <span className="font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                    {formatDateMdW(selectedRecordCalendarDate)} の
                    {isStaffView ? '開室録' : '参加記録'}（{displayedSessionRecords.length}件）
                  </span>
                  <div className="flex items-center gap-2">
                    {isStaffView && (
                      <button
                        type="button"
                        onClick={() => {
                          const matchedUnrecorded = activeSchedulesDesc.find(
                            (s) =>
                              toYmdKey(s.date) === selectedRecordCalendarDate &&
                              !activeRecordsByScheduleId.has(s.scheduleId),
                          );
                          const draft = emptySessionRecord(
                            matchedUnrecorded,
                            usedMediaInAllRecords,
                          );
                          if (!matchedUnrecorded) {
                            draft.date = selectedRecordCalendarDate;
                          }
                          openRecordEditor(draft);
                        }}
                        className="inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        <Plus className="w-3 h-3" />
                        <span>この日に追加</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedRecordCalendarDate(null)}
                      className="inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] px-2.5 py-1 text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE]"
                    >
                      <X className="w-3 h-3" />
                      <span>すべて表示</span>
                    </button>
                  </div>
                </div>
              )}
              </div>
            )}

            <div
              className={
                showMonthCalendar
                  ? 'lg:col-span-7 min-w-0 space-y-2.5'
                  : 'min-w-0 space-y-2.5'
              }
            >
            {displayedSessionRecords.length === 0 ? (
              <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] p-6 text-center">
                <p className="text-sm font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                  {selectedRecordCalendarDate
                    ? `${formatDateMdW(selectedRecordCalendarDate)} の${isStaffView ? '開室録' : '参加記録'}はありません`
                    : isStaffView
                      ? '開室録がまだ登録されていません'
                      : '参加記録がまだありません'}
                </p>
                <p className="mt-1 text-xs text-[#8C727D] dark:text-[#A48E96]">
                  {selectedRecordCalendarDate
                    ? '「すべて表示」を押すと全日程の記録一覧に戻ります。'
                    : isStaffView
                      ? '右上の「+」ボタンまたは各予約の「開室録」ボタンから実績を登録できます。'
                      : 'ご家族が参加した回の記録が登録されると、こちらで写真やメモをご覧いただけます。'}
                </p>
              </div>
            ) : (
              displayedSessionRecords.map((rec) => (
              <div
                key={rec.recordId}
                onClick={() => setDetailRecordId(rec.recordId)}
                className={`rounded-md border p-3 transition-colors cursor-pointer ${
                  rec.deleted
                    ? 'border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1]/70 dark:bg-[#3A2024]/40 opacity-80'
                    : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] hover:border-[#E4AEBF] dark:hover:border-[#6B4F5C]'
                }`}
              >
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-mono-num text-base font-bold text-[#3A2930] dark:text-[#F7EDF0]">
                        {formatDateMdW(rec.date)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE] font-mono-num">
                        <Clock className="w-3.5 h-3.5" />
                        {rec.time}
                      </span>
                      <span className="text-[#E6C2CE] dark:text-[#54404A]" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono-num text-xs font-semibold text-[#B94462] dark:text-[#F29EB2]">
                        参加 {rec.participants.length}名
                      </span>
                      {rec.deleted && (
                        <span className="text-[11px] font-semibold text-[#B93A48] dark:text-[#F2909A]">
                          削除済
                        </span>
                      )}
                    </div>

                    {rec.participants.length > 0 && (
                      <div className="text-xs text-[#3A2930] dark:text-[#EFE1E6] break-words">
                        <span className="font-semibold text-[#8C727D] dark:text-[#A48E96] mr-1.5">
                          {isStaffView ? '参加者:' : '参加メンバー:'}
                        </span>
                        {rec.participants.join('、')}
                      </div>
                    )}

                    {rec.staffNames.length > 0 && (
                      <div className="text-xs text-[#6E5660] dark:text-[#CBB6BE] break-words">
                        <span className="font-semibold text-[#8C727D] dark:text-[#A48E96] mr-1.5">
                          先生:
                        </span>
                        {rec.staffNames.join('、')}
                      </div>
                    )}

                    {rec.memo && (
                      <p className="rounded border border-[#F7E5EC] dark:border-[#382B31] bg-[#FFFBFD] dark:bg-[#1E161A] px-2.5 py-2 text-xs text-[#3A2930] dark:text-[#EFE1E6] whitespace-pre-line leading-relaxed break-words">
                        {rec.memo}
                      </p>
                    )}

                    {rec.mediaFileIds.length > 0 && (() => {
                      const isExpanded = Boolean(expandedMediaRecordIds[rec.recordId]);
                      const firstRowCount = Math.max(1, mediaColumns);
                      const hasMore = rec.mediaFileIds.length > firstRowCount;
                      const visibleIds =
                        isExpanded || !hasMore
                          ? rec.mediaFileIds
                          : rec.mediaFileIds.slice(0, firstRowCount);
                      const hiddenCount = rec.mediaFileIds.length - firstRowCount;
                      const gridColsClass = RECORD_MEDIA_GRID_COLS[mediaColumns] || 'grid-cols-4';
                      return (
                        <div className="pt-1 space-y-1.5">
                          <div
                            onTouchStart={handleRecordMediaTouchStart}
                            onTouchMove={handleRecordMediaTouchMove}
                            onTouchEnd={handleRecordMediaTouchEnd}
                            onWheel={handleRecordMediaWheel}
                            data-no-swipe="true"
                            className={`grid ${gridColsClass} gap-1.5 sm:gap-2 touch-pan-y`}
                          >
                            {visibleIds.map((fid) => {
                              const mediaItem = mediaById.get(fid);
                              const itemTags = mediaItem?.tags || [];
                              return (
                                <div
                                  key={fid}
                                  className="group relative flex flex-col rounded overflow-hidden border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFBFD] dark:bg-[#1E161A]"
                                >
                                  <div className="relative aspect-square w-full overflow-hidden">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openMediaLightbox(rec.mediaFileIds, fid, rec.participants);
                                      }}
                                      className="w-full h-full block focus:outline-none focus:ring-2 focus:ring-[#D45D79]"
                                      aria-label="メディアを拡大表示"
                                    >
                                      <DriveMedia
                                        fileId={fid}
                                        alt={mediaItem?.name || '開催の様子'}
                                        isVideo={mediaItem?.isVideo}
                                        className="w-full h-full"
                                      />
                                    </button>
                                    {mediaItem?.isVideo && (
                                      <span className="pointer-events-none absolute top-1 left-1 inline-flex items-center gap-0.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
                                        <Film className="w-2.5 h-2.5" />
                                        {mediaColumns <= 3 && <span>動画</span>}
                                      </span>
                                    )}
                                    {isStaffView && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setTaggingMediaId(fid);
                                          setTagModalInput('');
                                          setTagModalMemberSearch('');
                                        }}
                                        title="タグを編集"
                                        aria-label="タグを編集"
                                        className={`absolute top-1 right-1 min-h-[24px] min-w-[24px] inline-flex items-center justify-center gap-0.5 rounded px-1 text-[10px] font-semibold transition-colors ${
                                          itemTags.length > 0
                                            ? 'bg-[#D45D79]/90 text-white hover:bg-[#BF4A66]'
                                            : 'bg-black/55 text-white/90 hover:bg-black/75'
                                        }`}
                                      >
                                        <Tag className="w-2.5 h-2.5" />
                                        {itemTags.length > 0 && (
                                          <span className="font-mono-num">{itemTags.length}</span>
                                        )}
                                      </button>
                                    )}
                                  </div>
                                  {itemTags.length > 0 && mediaColumns <= 4 && (
                                    <div className="flex flex-wrap gap-1 px-1.5 py-1 border-t border-[#F7E5EC] dark:border-[#382B31]">
                                      {itemTags.slice(0, mediaColumns <= 2 ? 4 : 2).map((tag) => (
                                        <span
                                          key={tag}
                                          className="inline-flex items-center rounded bg-[#FDEBF0] dark:bg-[#3A232B] px-1.5 py-0.5 text-[10px] font-medium text-[#9E3651] dark:text-[#F29EB2] max-w-full truncate"
                                        >
                                          #{tag}
                                        </span>
                                      ))}
                                      {itemTags.length > (mediaColumns <= 2 ? 4 : 2) && (
                                        <span className="text-[10px] font-mono-num text-[#8C727D] dark:text-[#A48E96] self-center">
                                          +{itemTags.length - (mediaColumns <= 2 ? 4 : 2)}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          {hasMore && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedMediaRecordIds((prev) => ({
                                  ...prev,
                                  [rec.recordId]: !prev[rec.recordId],
                                }));
                              }}
                              className="min-h-[30px] inline-flex items-center gap-1 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#1E161A] px-2.5 text-xs font-medium text-[#9E3651] dark:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] transition-colors"
                            >
                              {isExpanded ? (
                                <>
                                  <ChevronUp className="w-3.5 h-3.5" />
                                  <span>メディアを折りたたむ</span>
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="w-3.5 h-3.5" />
                                  <span>残り {hiddenCount}件のメディアを表示</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {isStaffView && rec.deleted && isDevMode && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleRecordDeleted(rec, false);
                        }}
                        className="min-h-[36px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2.5 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0] whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>復元</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
            </div>
          </div>
        </>
      )}

      {/* 予約帳 詳細モーダル */}
      {detailSchedule && (() => {
        const free = Math.max(0, detailSchedule.capacity - detailSchedule.participants.length);
        const waitFree = Math.max(
          0,
          detailSchedule.waitlistCapacity - detailSchedule.waitlist.length,
        );
        const alreadyBooked =
          activeMember && detailSchedule.participants.includes(activeMember.childName);
        const alreadyWaitlisted =
          activeMember && detailSchedule.waitlist.includes(activeMember.childName);
        const hasLinkedRecord = activeRecordsByScheduleId.has(detailSchedule.scheduleId);

        return (
          <div
            onClick={() => setDetailScheduleId(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
            data-no-swipe="true"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden"
            >
              {/* Top Action Header */}
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3 sm:px-4 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] font-mono-num truncate">
                    {formatDateMdW(detailSchedule.date)} {detailSchedule.time}
                  </h2>
                  {detailSchedule.deleted && (
                    <span className="text-[11px] font-semibold text-[#B93A48] dark:text-[#F2909A] shrink-0">
                      削除済
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isStaffView && (
                    <>
                      {detailSchedule.deleted && isDevMode && (
                        <button
                          type="button"
                          onClick={() => handleToggleScheduleDeleted(detailSchedule, false)}
                          title="復元"
                          aria-label="復元"
                          className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2.5 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>復元</span>
                        </button>
                      )}
                      {!detailSchedule.deleted && (
                        <button
                          type="button"
                          onClick={() => {
                            const existingRec = activeRecordsByScheduleId.get(
                              detailSchedule.scheduleId,
                            );
                            setDetailScheduleId(null);
                            openRecordEditor(
                              existingRec
                                ? {...existingRec}
                                : emptySessionRecord(detailSchedule, usedMediaInAllRecords),
                            );
                          }}
                          title={hasLinkedRecord ? '開室録を編集' : '開室録'}
                          aria-label={hasLinkedRecord ? '開室録を編集' : '開室録'}
                          className={`min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded border transition-colors ${
                            hasLinkedRecord
                              ? 'border-[#C7E2D2] dark:border-[#375A46] bg-[#EAF6EF] dark:bg-[#1E3529] text-[#2F6D4F] dark:text-[#86CFA9]'
                              : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1E161A] text-[#9E3651] dark:text-[#F29EB2] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C]'
                          }`}
                        >
                          <ClipboardList className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setDetailScheduleId(null);
                          openEditor({...detailSchedule});
                        }}
                        title="編集"
                        aria-label="編集"
                        className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1E161A] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] transition-colors"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setDetailScheduleId(null)}
                    title="閉じる"
                    aria-label="閉じる"
                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable Detail Content */}
              <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span
                    className={`inline-flex items-center gap-1 font-semibold font-mono-num ${
                      free > 0
                        ? 'text-[#3F7D5E] dark:text-[#7DC7A3]'
                        : waitFree > 0
                          ? 'text-[#9A631B] dark:text-[#E8B76F]'
                          : 'text-[#B93A48] dark:text-[#F2909A]'
                    }`}
                  >
                    {free > 0 ? (
                      <>
                        <Armchair className="w-3.5 h-3.5 shrink-0" />
                        <span>空席 {free}名</span>
                      </>
                    ) : waitFree > 0 ? (
                      `満席 / キャンセル待ち可（残${waitFree}枠）`
                    ) : (
                      '満席・待機枠終了'
                    )}
                  </span>
                  <span className="text-[#8C727D] dark:text-[#A48E96] font-mono-num">
                    参加枠 {detailSchedule.participants.length}/{detailSchedule.capacity}名
                  </span>
                  <span className="text-[#8C727D] dark:text-[#A48E96] font-mono-num">
                    待機枠 {detailSchedule.waitlist.length}/{detailSchedule.waitlistCapacity}名
                  </span>
                </div>

                {detailSchedule.staffNames.length > 0 && (
                  <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 text-xs">
                    <div className="font-semibold text-[#8C727D] dark:text-[#A48E96] mb-1">
                      先生
                    </div>
                    <div className="text-[#3A2930] dark:text-[#EFE1E6]">
                      {detailSchedule.staffNames.join('、')}
                    </div>
                  </div>
                )}

                {isStaffView && (
                  <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 text-xs space-y-2">
                    <div>
                      <div className="font-semibold text-[#8C727D] dark:text-[#A48E96] mb-1">
                        参加者（{detailSchedule.participants.length}名）
                      </div>
                      {detailSchedule.participants.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {detailSchedule.participants.map((name) => (
                            <span
                              key={name}
                              className="inline-flex items-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#2B2025] px-2 py-0.5 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0]"
                            >
                              {name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[#8C727D] dark:text-[#A48E96]">まだ参加者はいません</p>
                      )}
                    </div>

                    {detailSchedule.waitlist.length > 0 && (
                      <div className="pt-2 border-t border-[#F7E5EC] dark:border-[#382B31]">
                        <div className="font-semibold text-[#9A631B] dark:text-[#E8B76F] mb-1">
                          キャンセル待ち（{detailSchedule.waitlist.length}名）
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {detailSchedule.waitlist.map((name) => (
                            <span
                              key={name}
                              className="inline-flex items-center rounded border border-[#F0D5AC] dark:border-[#6B502A] bg-[#FDF4E6] dark:bg-[#3A2B18] px-2 py-0.5 text-xs font-medium text-[#9A631B] dark:text-[#F0BE78]"
                            >
                              {name}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {(detailSchedule.announcementText?.trim() ||
                  sanitizeHttpUrl(detailSchedule.announcementUrl)) && (
                  <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 space-y-1.5 text-xs">
                    <div className="inline-flex items-center gap-1 font-semibold text-[#B94462] dark:text-[#F29EB2]">
                      <Megaphone className="w-3.5 h-3.5 shrink-0" />
                      <span>お知らせ</span>
                    </div>
                    {detailSchedule.announcementText?.trim() && (
                      <p className="text-[#3A2930] dark:text-[#EFE1E6] whitespace-pre-line leading-relaxed">
                        {detailSchedule.announcementText.trim()}
                      </p>
                    )}
                    {sanitizeHttpUrl(detailSchedule.announcementUrl) && (
                      <div>
                        <a
                          href={sanitizeHttpUrl(detailSchedule.announcementUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#B94462] dark:text-[#F29EB2] hover:underline underline-offset-2 break-all"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>{sanitizeHttpUrl(detailSchedule.announcementUrl)}</span>
                        </a>
                      </div>
                    )}
                  </div>
                )}

                {detailSchedule.memo && (
                  <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 text-xs">
                    <div className="font-semibold text-[#8C727D] dark:text-[#A48E96] mb-1">
                      メモ
                    </div>
                    <p className="text-[#3A2930] dark:text-[#EFE1E6] whitespace-pre-line leading-relaxed">
                      {detailSchedule.memo}
                    </p>
                  </div>
                )}

                {detailSchedule.mediaFileIds.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
                      メディア（{detailSchedule.mediaFileIds.length}件）
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {detailSchedule.mediaFileIds.map((fid) => (
                        <button
                          key={fid}
                          type="button"
                          onClick={() =>
                            openMediaLightbox(
                              detailSchedule.mediaFileIds,
                              fid,
                              detailSchedule.participants,
                            )
                          }
                          className="aspect-square rounded overflow-hidden border border-[#F1D6DF] dark:border-[#44343C] focus:outline-none focus:ring-2 focus:ring-[#D45D79]"
                          aria-label="メディアを拡大表示"
                        >
                          <DriveMedia
                            fileId={fid}
                            alt="開催の様子"
                            isVideo={mediaById.get(fid)?.isVideo}
                            className="w-full h-full"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {!isStaffView && (
                  <div className="pt-2 border-t border-[#F1D6DF] dark:border-[#44343C] flex items-center justify-end">
                    {alreadyBooked ? (
                      <span className="text-xs font-semibold text-[#3F7D5E] dark:text-[#7DC7A3]">
                        予約済み
                      </span>
                    ) : alreadyWaitlisted ? (
                      <span className="text-xs font-semibold text-[#9A631B] dark:text-[#E8B76F]">
                        キャンセル待ち中
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={!activeMember || (free === 0 && waitFree === 0)}
                        onClick={() => handleMemberReserve(detailSchedule)}
                        className="min-h-[36px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-4 text-xs font-semibold text-white disabled:opacity-40 transition-colors"
                      >
                        {free > 0 ? '予約する' : 'キャンセル待ち'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* 開室録 詳細モーダル */}
      {detailRecord && (
        <div
          onClick={() => setDetailRecordId(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
          data-no-swipe="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden"
          >
            {/* Top Action Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3 sm:px-4 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] font-mono-num truncate">
                  {formatDateMdW(detailRecord.date)} {detailRecord.time}
                </h2>
                {detailRecord.deleted && (
                  <span className="text-[11px] font-semibold text-[#B93A48] dark:text-[#F2909A] shrink-0">
                    削除済
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isStaffView && (
                  <>
                    {detailRecord.deleted && isDevMode && (
                      <button
                        type="button"
                        onClick={() => handleToggleRecordDeleted(detailRecord, false)}
                        title="復元"
                        aria-label="復元"
                        className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2.5 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>復元</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDetailRecordId(null);
                        openRecordEditor({...detailRecord});
                      }}
                      title="編集"
                      aria-label="編集"
                      className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1E161A] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FCEEF2] dark:hover:bg-[#32262C] transition-colors"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setDetailRecordId(null)}
                  title="閉じる"
                  aria-label="閉じる"
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] text-[#6E5660] dark:text-[#CBB6BE] hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Detail Content */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="font-mono-num font-semibold text-[#B94462] dark:text-[#F29EB2]">
                  参加 {detailRecord.participants.length}名
                </span>
                {detailRecord.mediaFileIds.length > 0 && (
                  <span className="font-mono-num text-[#8C727D] dark:text-[#A48E96]">
                    メディア {detailRecord.mediaFileIds.length}件
                  </span>
                )}
              </div>

              {detailRecord.participants.length > 0 && (
                <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 text-xs">
                  <div className="font-semibold text-[#8C727D] dark:text-[#A48E96] mb-1">
                    {isStaffView ? '参加者' : '参加メンバー'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {detailRecord.participants.map((name) => (
                      <span
                        key={name}
                        className="inline-flex items-center rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#2B2025] px-2 py-0.5 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0]"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {detailRecord.staffNames.length > 0 && (
                <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 text-xs">
                  <div className="font-semibold text-[#8C727D] dark:text-[#A48E96] mb-1">
                    先生
                  </div>
                  <div className="text-[#3A2930] dark:text-[#EFE1E6]">
                    {detailRecord.staffNames.join('、')}
                  </div>
                </div>
              )}

              {detailRecord.memo && (
                <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 text-xs">
                  <div className="font-semibold text-[#8C727D] dark:text-[#A48E96] mb-1">
                    開催メモ
                  </div>
                  <p className="text-[#3A2930] dark:text-[#EFE1E6] whitespace-pre-line leading-relaxed break-words">
                    {detailRecord.memo}
                  </p>
                </div>
              )}

              {detailRecord.mediaFileIds.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#8C727D] dark:text-[#A48E96]">
                    写真・動画（{detailRecord.mediaFileIds.length}件）
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {detailRecord.mediaFileIds.map((fid) => {
                      const mediaItem = mediaById.get(fid);
                      const itemTags = mediaItem?.tags || [];
                      return (
                        <div
                          key={fid}
                          className="relative flex flex-col rounded overflow-hidden border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFBFD] dark:bg-[#1E161A]"
                        >
                          <div className="relative aspect-square w-full overflow-hidden">
                            <button
                              type="button"
                              onClick={() =>
                                openMediaLightbox(
                                  detailRecord.mediaFileIds,
                                  fid,
                                  detailRecord.participants,
                                )
                              }
                              className="w-full h-full block focus:outline-none focus:ring-2 focus:ring-[#D45D79]"
                              aria-label="メディアを拡大表示"
                            >
                              <DriveMedia
                                fileId={fid}
                                alt={mediaItem?.name || '開催の様子'}
                                isVideo={mediaItem?.isVideo}
                                className="w-full h-full"
                              />
                            </button>
                            {mediaItem?.isVideo && (
                              <span className="pointer-events-none absolute top-1 left-1 inline-flex items-center gap-0.5 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
                                <Film className="w-2.5 h-2.5" />
                                <span>動画</span>
                              </span>
                            )}
                            {isStaffView && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setTaggingMediaId(fid);
                                  setTagModalInput('');
                                  setTagModalMemberSearch('');
                                }}
                                title="タグを編集"
                                aria-label="タグを編集"
                                className={`absolute top-1 right-1 min-h-[24px] min-w-[24px] inline-flex items-center justify-center gap-0.5 rounded px-1 text-[10px] font-semibold transition-colors ${
                                  itemTags.length > 0
                                    ? 'bg-[#D45D79]/90 text-white hover:bg-[#BF4A66]'
                                    : 'bg-black/55 text-white/90 hover:bg-black/75'
                                }`}
                              >
                                <Tag className="w-2.5 h-2.5" />
                                {itemTags.length > 0 && (
                                  <span className="font-mono-num">{itemTags.length}</span>
                                )}
                              </button>
                            )}
                          </div>
                          {itemTags.length > 0 && (
                            <div className="flex flex-wrap gap-1 px-1.5 py-1 border-t border-[#F7E5EC] dark:border-[#382B31]">
                              {itemTags.slice(0, 3).map((tag) => (
                                <span
                                  key={tag}
                                  className="inline-flex items-center rounded bg-[#FDEBF0] dark:bg-[#3A232B] px-1.5 py-0.5 text-[10px] font-medium text-[#9E3651] dark:text-[#F29EB2] max-w-full truncate"
                                >
                                  #{tag}
                                </span>
                              ))}
                              {itemTags.length > 3 && (
                                <span className="text-[10px] font-mono-num text-[#8C727D] dark:text-[#A48E96] self-center">
                                  +{itemTags.length - 3}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Staff Schedule Editor Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
          data-no-swipe="true"
        >
          <div className="w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
            {/* Sticky Top Action Header */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3 sm:px-3.5 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
              <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                {editing.scheduleId ? 'スケジュール編集' : '新規開催スケジュール登録'}
              </h2>
              <div className="flex items-center gap-1.5 shrink-0">
                {editing.scheduleId && (
                  editing.deleted ? (
                    isDevMode && (
                      <button
                        type="button"
                        onClick={() => handleToggleScheduleDeleted(editing, false)}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2.5 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>復元</span>
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleToggleScheduleDeleted(editing, true)}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-2.5 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>削除</span>
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleSaveSchedule}
                  className="min-h-[34px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3.5 text-xs font-semibold text-white"
                >
                  保存する
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
              {/* Date & Start/End Time (15-minute increments, default 16:00-17:30, +1h autofill) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    日時（開催日）
                    {editing.date && (
                      <span className="ml-1.5 font-mono-num font-semibold text-[#B94462] dark:text-[#F29EB2]">
                        {formatDateMdW(editing.date)}
                      </span>
                    )}
                  </label>
                  <input
                    type="date"
                    value={editing.date}
                    onChange={(e) => setEditing({...editing, date: e.target.value})}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    開始時間（15分刻み）
                  </label>
                  <select
                    value={startTime}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      const autoEnd = addMinutesToTime(nextStart, 60);
                      setStartTime(nextStart);
                      setEndTime(autoEnd);
                      setEditing((prev) =>
                        prev ? {...prev, time: `${nextStart}-${autoEnd}`} : prev,
                      );
                    }}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  >
                    {!TIME_OPTIONS_15MIN.includes(startTime) && (
                      <option value={startTime}>{startTime}</option>
                    )}
                    {TIME_OPTIONS_15MIN.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    終了時間（15分刻み）
                  </label>
                  <select
                    value={endTime}
                    onChange={(e) => {
                      const next = e.target.value;
                      setEndTime(next);
                      setEditing((prev) => (prev ? {...prev, time: `${startTime}-${next}`} : prev));
                    }}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  >
                    {!TIME_OPTIONS_15MIN.includes(endTime) && (
                      <option value={endTime}>{endTime}</option>
                    )}
                    {TIME_OPTIONS_15MIN.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {endTime <= startTime && (
                <p className="text-xs text-[#B93A48] dark:text-[#F2909A]">
                  終了時間は開始時間より後に設定してください。
                </p>
              )}

              {/* Capacity & Waitlist */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    参加枠（人数）
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={editing.capacity}
                    onChange={(e) => setEditing({...editing, capacity: Number(e.target.value)})}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    待機枠（人数）
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editing.waitlistCapacity}
                    onChange={(e) =>
                      setEditing({...editing, waitlistCapacity: Number(e.target.value)})
                    }
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  />
                </div>
              </div>

              {/* Multiple Participants Selection (compact checkbox + name + grade, no line wrap) */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    参加者氏名（会員一覧から選択）
                  </label>
                  <span className="font-mono-num text-xs font-semibold text-[#B94462] dark:text-[#F29EB2]">
                    選択中 {editing.participants.length} / {editing.capacity}名
                  </span>
                </div>

                {editing.participants.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {editing.participants.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            participants: editing.participants.filter((p) => p !== name),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded border border-[#F5C6D4] dark:border-[#633C49] bg-[#FDEBF0] dark:bg-[#3A232B] px-2 py-0.5 text-xs font-medium text-[#9E3651] dark:text-[#F29EB2] whitespace-nowrap"
                      >
                        <span>{name}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] overflow-hidden">
                  <div className="relative border-b border-[#F7E5EC] dark:border-[#382B31]">
                    <Search className="w-3.5 h-3.5 text-[#8C727D] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={participantSearch}
                      onChange={(e) => setParticipantSearch(e.target.value)}
                      placeholder="参加者を絞り込み..."
                      className="w-full min-h-[34px] bg-transparent pl-8 pr-2.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div className="max-h-40 overflow-y-auto p-2">
                    {activeMembers.length === 0 ? (
                      <p className="p-2 text-center text-xs text-[#8C727D]">
                        会員名簿に会員が登録されると一覧から選択できます
                      </p>
                    ) : filteredParticipantMembers.length === 0 ? (
                      <p className="p-2 text-center text-xs text-[#8C727D]">
                        一致する会員が見つかりません
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {filteredParticipantMembers.map((m) => {
                          const selected = editing.participants.includes(m.childName);
                          const rawGrade = calculateJapaneseGrade(m.birthDate) || m.grade;
                          const shortGrade = formatShortGrade(rawGrade) || rawGrade;
                          return (
                            <button
                              key={m.memberNo}
                              type="button"
                              onClick={() =>
                                setEditing({
                                  ...editing,
                                  participants: selected
                                    ? editing.participants.filter((p) => p !== m.childName)
                                    : [...editing.participants, m.childName],
                                  waitlist: selected
                                    ? editing.waitlist
                                    : editing.waitlist.filter((w) => w !== m.childName),
                                })
                              }
                              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1 text-xs transition-colors ${
                                selected
                                  ? 'border-[#D45D79] bg-[#FDEBF0] dark:border-[#C85A75] dark:bg-[#3A232B] text-[#3A2930] dark:text-[#F7EDF0]'
                                  : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FFF7F9] dark:hover:bg-[#32262C]'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 ${
                                  selected
                                    ? 'border-[#D45D79] bg-[#D45D79] dark:border-[#C85A75] dark:bg-[#C85A75] text-white'
                                    : 'border-[#E6C2CE] dark:border-[#54404A] bg-transparent'
                                }`}
                              >
                                {selected && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="font-semibold">{m.childName}</span>
                              {shortGrade && (
                                <span className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                                  {shortGrade}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Multiple Waitlist Selection (compact checkbox + name + grade, no line wrap) */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    待機者氏名（キャンセル待ち）
                  </label>
                  <span className="font-mono-num text-xs font-semibold text-[#9A631B] dark:text-[#E8B76F]">
                    選択中 {editing.waitlist.length} / {editing.waitlistCapacity}名
                  </span>
                </div>

                {editing.waitlist.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {editing.waitlist.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            waitlist: editing.waitlist.filter((w) => w !== name),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded border border-[#E7CFA7] dark:border-[#6A522B] bg-[#FDF6E8] dark:bg-[#352A18] px-2 py-0.5 text-xs font-medium text-[#9A631B] dark:text-[#E8B76F] whitespace-nowrap"
                      >
                        <span>{name}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] overflow-hidden">
                  <div className="relative border-b border-[#F7E5EC] dark:border-[#382B31]">
                    <Search className="w-3.5 h-3.5 text-[#8C727D] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={waitlistSearch}
                      onChange={(e) => setWaitlistSearch(e.target.value)}
                      placeholder="待機者を絞り込み..."
                      className="w-full min-h-[34px] bg-transparent pl-8 pr-2.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div className="max-h-40 overflow-y-auto p-2">
                    {activeMembers.length === 0 ? (
                      <p className="p-2 text-center text-xs text-[#8C727D]">
                        会員名簿に会員が登録されると一覧から選択できます
                      </p>
                    ) : filteredWaitlistMembers.length === 0 ? (
                      <p className="p-2 text-center text-xs text-[#8C727D]">
                        一致する会員が見つかりません
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {filteredWaitlistMembers.map((m) => {
                          const selected = editing.waitlist.includes(m.childName);
                          const rawGrade = calculateJapaneseGrade(m.birthDate) || m.grade;
                          const shortGrade = formatShortGrade(rawGrade) || rawGrade;
                          return (
                            <button
                              key={m.memberNo}
                              type="button"
                              onClick={() =>
                                setEditing({
                                  ...editing,
                                  waitlist: selected
                                    ? editing.waitlist.filter((w) => w !== m.childName)
                                    : [...editing.waitlist, m.childName],
                                  participants: selected
                                    ? editing.participants
                                    : editing.participants.filter((p) => p !== m.childName),
                                })
                              }
                              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1 text-xs transition-colors ${
                                selected
                                  ? 'border-[#C99642] bg-[#FDF6E8] dark:border-[#9E7835] dark:bg-[#352A18] text-[#3A2930] dark:text-[#F7EDF0]'
                                  : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FFF7F9] dark:hover:bg-[#32262C]'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 ${
                                  selected
                                    ? 'border-[#C99642] bg-[#C99642] dark:border-[#B68938] dark:bg-[#B68938] text-white'
                                    : 'border-[#E6C2CE] dark:border-[#54404A] bg-transparent'
                                }`}
                              >
                                {selected && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="font-semibold">{m.childName}</span>
                              {shortGrade && (
                                <span className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                                  {shortGrade}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Multiple Staff Selection */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  先生（複数選択）
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {activeStaff.length === 0 ? (
                    <span className="text-xs text-[#8C727D]">
                      スタッフ名簿にスタッフが登録されると選択できます
                    </span>
                  ) : (
                    activeStaff.map((st) => {
                      const active = editing.staffNames.includes(st.name);
                      return (
                        <button
                          key={st.staffId}
                          type="button"
                          onClick={() =>
                            setEditing({
                              ...editing,
                              staffNames: active
                                ? editing.staffNames.filter((n) => n !== st.name)
                                : [...editing.staffNames, st.name],
                            })
                          }
                          className={`min-h-[32px] rounded px-2.5 text-xs font-medium border transition-colors ${
                            active
                              ? 'border-[#D45D79] bg-[#D45D79] text-white dark:bg-[#C85A75] dark:border-[#C85A75]'
                              : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#3A2930] dark:text-[#F7EDF0]'
                          }`}
                        >
                          <Users className="w-3 h-3 inline mr-1" />
                          {st.name}（{st.role}）
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Multiple Media Attachment from Drive 開催の様子 */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  開催の様子メディア（Googleドライブから複数選択）
                </label>
                <div className="mt-1.5 grid grid-cols-4 sm:grid-cols-6 gap-1.5 max-h-28 overflow-y-auto p-0.5">
                  {sessionMedia.length === 0 ? (
                    <p className="col-span-full text-xs text-[#8C727D]">
                      「開室録」編集画面から写真・動画をアップロードすると紐づけできます
                    </p>
                  ) : (
                    sessionMedia.map((media) => {
                      const selected = editing.mediaFileIds.includes(media.id);
                      return (
                        <button
                          key={media.id}
                          type="button"
                          onClick={() =>
                            setEditing({
                              ...editing,
                              mediaFileIds: selected
                                ? editing.mediaFileIds.filter((id) => id !== media.id)
                                : [...editing.mediaFileIds, media.id],
                            })
                          }
                          className={`relative rounded overflow-hidden border-2 aspect-square ${
                            selected
                              ? 'border-[#D45D79] dark:border-[#F29EB2]'
                              : 'border-transparent'
                          }`}
                        >
                          <DriveMedia
                            fileId={media.id}
                            alt={media.name}
                            isVideo={media.isVideo}
                            className="w-full h-full"
                          />
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Announcement Text & URL */}
              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    告知文
                  </label>
                  <textarea
                    rows={3}
                    value={editing.announcementText || ''}
                    onChange={(e) => setEditing({...editing, announcementText: e.target.value})}
                    placeholder="開催内容のお知らせや持ち物などを入力"
                    className="mt-1 w-full rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] p-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    告知リンクURL
                  </label>
                  <input
                    type="url"
                    value={editing.announcementUrl || ''}
                    onChange={(e) => setEditing({...editing, announcementUrl: e.target.value})}
                    placeholder="https://..."
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm"
                  />
                  {editing.announcementUrl?.trim() && !sanitizeHttpUrl(editing.announcementUrl) && (
                    <p className="mt-1 text-[11px] text-[#B93A48] dark:text-[#F2909A]">
                      https:// または http:// から始まるURLを入力してください。
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  メモ
                </label>
                <textarea
                  rows={2}
                  value={editing.memo}
                  onChange={(e) => setEditing({...editing, memo: e.target.value})}
                  className="mt-1 w-full rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] p-2 text-sm"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[#3A2930] dark:text-[#EFE1E6] cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncCalendar}
                  onChange={(e) => setSyncCalendar(e.target.checked)}
                  className="w-4 h-4 accent-[#D45D79]"
                />
                <span>Googleカレンダーにも予定を作成・同期する</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Staff Session Record (開催記録) Editor Modal */}
      {editingRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
          data-no-swipe="true"
        >
          <div
            onDragEnter={handleRecordEditorDragEnter}
            onDragOver={handleRecordEditorDragOver}
            onDragLeave={handleRecordEditorDragLeave}
            onDrop={handleRecordEditorDrop}
            className="relative w-full max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden"
          >
            {isDraggingRecordFiles && (
              <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-[#FFF7F9]/92 dark:bg-[#261D21]/92 border-2 border-dashed border-[#D45D79] dark:border-[#F29EB2] rounded-md">
                <Upload className="w-8 h-8 text-[#D45D79] dark:text-[#F29EB2]" />
                <p className="text-sm font-bold text-[#9E3651] dark:text-[#F29EB2]">
                  ここにドロップしてメディアを追加
                </p>
                <p className="text-xs text-[#6E5660] dark:text-[#CBB6BE]">
                  ドロップ後に会員名などのタグを付けてアップロードできます
                </p>
              </div>
            )}
            {/* Sticky Top Action Header */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3 sm:px-3.5 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
              <h2 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                {editingRecord.recordId ? '開室録の編集' : '開室録を新規作成'}
              </h2>
              <div className="flex items-center gap-1.5 shrink-0">
                {editingRecord.recordId &&
                  (editingRecord.deleted ? (
                    isDevMode && (
                      <button
                        type="button"
                        onClick={() => handleToggleRecordDeleted(editingRecord, false)}
                        className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#C9B3E3] dark:border-[#6A518B] bg-[#F5EFFB] dark:bg-[#312442] px-2.5 text-xs font-semibold text-[#7C58A6] dark:text-[#D1B7F0]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>復元</span>
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleToggleRecordDeleted(editingRecord, true)}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded border border-[#F0BFC5] dark:border-[#6E363E] bg-[#FDF0F1] dark:bg-[#3A2024] px-2.5 text-xs font-semibold text-[#B93A48] dark:text-[#F2909A]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>削除</span>
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => setEditingRecord(null)}
                  className="min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-2.5 sm:px-3 text-xs font-medium hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleSaveSessionRecord}
                  className="min-h-[34px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3 sm:px-3.5 text-xs font-semibold text-white"
                >
                  保存する
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-3 space-y-3">
              {/* Copy initial values from Reservation Schedule */}
              {!editingRecord.recordId && activeSchedulesDesc.length > 0 && (
                <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 space-y-1">
                  <label className="block text-xs font-semibold text-[#9E3651] dark:text-[#F29EB2]">
                    予約帳から初期値をコピー
                  </label>
                  <select
                    value={editingRecord.scheduleId || ''}
                    onChange={(e) => applyScheduleCopyToRecord(e.target.value)}
                    className="w-full min-h-[36px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#1C1518] px-2.5 text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0]"
                  >
                    <option value="">（予約を選択せず手入力）</option>
                    {activeSchedulesDesc.map((s) => {
                      const hasRecord = activeRecordsByScheduleId.has(s.scheduleId);
                      return (
                        <option
                          key={s.scheduleId}
                          value={s.scheduleId}
                          disabled={hasRecord}
                          className={
                            hasRecord
                              ? 'text-[#A8969E] bg-[#F3EAEE] dark:text-[#6E5C64] dark:bg-[#2B2226]'
                              : ''
                          }
                        >
                          {formatDateMdW(s.date)} {s.time}（参加者 {s.participants.length}名）
                          {hasRecord ? ' 【開室録済・選択不可】' : ''}
                        </option>
                      );
                    })}
                  </select>
                  {activeSchedulesDesc.some((s) => activeRecordsByScheduleId.has(s.scheduleId)) && (
                    <p className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                      ※開室録を作成済みの予約はグレーアウトされ選択できません。
                    </p>
                  )}
                </div>
              )}

              {/* Date & Time */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    日時
                    {editingRecord.date && (
                      <span className="ml-1.5 font-mono-num font-semibold text-[#B94462] dark:text-[#F29EB2]">
                        {formatDateMdW(editingRecord.date)}
                      </span>
                    )}
                  </label>
                  <input
                    type="date"
                    value={editingRecord.date}
                    onChange={(e) => setEditingRecord({...editingRecord, date: e.target.value})}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    開始時間
                  </label>
                  <select
                    value={recordStartTime}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      const autoEnd = addMinutesToTime(nextStart, 60);
                      setRecordStartTime(nextStart);
                      setRecordEndTime(autoEnd);
                      setEditingRecord((prev) =>
                        prev ? {...prev, time: `${nextStart}-${autoEnd}`} : prev,
                      );
                    }}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  >
                    {!TIME_OPTIONS_15MIN.includes(recordStartTime) && (
                      <option value={recordStartTime}>{recordStartTime}</option>
                    )}
                    {TIME_OPTIONS_15MIN.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    終了時間
                  </label>
                  <select
                    value={recordEndTime}
                    onChange={(e) => {
                      const next = e.target.value;
                      setRecordEndTime(next);
                      setEditingRecord((prev) =>
                        prev ? {...prev, time: `${recordStartTime}-${next}`} : prev,
                      );
                    }}
                    className="mt-1 w-full min-h-[38px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-sm font-mono-num"
                  >
                    {!TIME_OPTIONS_15MIN.includes(recordEndTime) && (
                      <option value={recordEndTime}>{recordEndTime}</option>
                    )}
                    {TIME_OPTIONS_15MIN.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {recordEndTime <= recordStartTime && (
                <p className="text-xs text-[#B93A48] dark:text-[#F2909A]">
                  終了時間は開始時間より後に設定してください。
                </p>
              )}

              {/* Participants Multi-Select */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    参加者氏名（複数登録）
                  </label>
                  <span className="font-mono-num text-xs font-semibold text-[#B94462] dark:text-[#F29EB2]">
                    実績 {editingRecord.participants.length}名
                  </span>
                </div>

                {editingRecord.participants.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {editingRecord.participants.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() =>
                          setEditingRecord({
                            ...editingRecord,
                            participants: editingRecord.participants.filter((p) => p !== name),
                          })
                        }
                        className="inline-flex items-center gap-1 rounded border border-[#F5C6D4] dark:border-[#633C49] bg-[#FDEBF0] dark:bg-[#3A232B] px-2 py-0.5 text-xs font-medium text-[#9E3651] dark:text-[#F29EB2] whitespace-nowrap"
                      >
                        <span>{name}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="mt-1.5 rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] overflow-hidden">
                  <div className="relative border-b border-[#F7E5EC] dark:border-[#382B31]">
                    <Search className="w-3.5 h-3.5 text-[#8C727D] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={recordParticipantSearch}
                      onChange={(e) => setRecordParticipantSearch(e.target.value)}
                      placeholder="参加者を絞り込み..."
                      className="w-full min-h-[34px] bg-transparent pl-8 pr-2.5 text-xs focus:outline-none"
                    />
                  </div>
                  <div className="max-h-40 overflow-y-auto p-2">
                    {activeMembers.length === 0 ? (
                      <p className="p-2 text-center text-xs text-[#8C727D]">
                        会員名簿に会員が登録されると一覧から選択できます
                      </p>
                    ) : filteredRecordParticipantMembers.length === 0 ? (
                      <p className="p-2 text-center text-xs text-[#8C727D]">
                        一致する会員が見つかりません
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {filteredRecordParticipantMembers.map((m) => {
                          const selected = editingRecord.participants.includes(m.childName);
                          const rawGrade = calculateJapaneseGrade(m.birthDate) || m.grade;
                          const shortGrade = formatShortGrade(rawGrade) || rawGrade;
                          return (
                            <button
                              key={m.memberNo}
                              type="button"
                              onClick={() =>
                                setEditingRecord({
                                  ...editingRecord,
                                  participants: selected
                                    ? editingRecord.participants.filter((p) => p !== m.childName)
                                    : [...editingRecord.participants, m.childName],
                                })
                              }
                              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded border px-2 py-1 text-xs transition-colors ${
                                selected
                                  ? 'border-[#D45D79] bg-[#FDEBF0] dark:border-[#C85A75] dark:bg-[#3A232B] text-[#3A2930] dark:text-[#F7EDF0]'
                                  : 'border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#F7EDF0] hover:bg-[#FFF7F9] dark:hover:bg-[#32262C]'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center shrink-0 ${
                                  selected
                                    ? 'border-[#D45D79] bg-[#D45D79] dark:border-[#C85A75] dark:bg-[#C85A75] text-white'
                                    : 'border-[#E6C2CE] dark:border-[#54404A] bg-transparent'
                                }`}
                              >
                                {selected && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="font-semibold">{m.childName}</span>
                              {shortGrade && (
                                <span className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                                  {shortGrade}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Staff Multi-Select */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  先生（複数登録）
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {activeStaff.length === 0 ? (
                    <span className="text-xs text-[#8C727D]">
                      スタッフ名簿にスタッフが登録されると選択できます
                    </span>
                  ) : (
                    activeStaff.map((st) => {
                      const active = editingRecord.staffNames.includes(st.name);
                      return (
                        <button
                          key={st.staffId}
                          type="button"
                          onClick={() =>
                            setEditingRecord({
                              ...editingRecord,
                              staffNames: active
                                ? editingRecord.staffNames.filter((n) => n !== st.name)
                                : [...editingRecord.staffNames, st.name],
                            })
                          }
                          className={`min-h-[32px] rounded px-2.5 text-xs font-medium border transition-colors ${
                            active
                              ? 'border-[#D45D79] bg-[#D45D79] text-white dark:bg-[#C85A75] dark:border-[#C85A75]'
                              : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] text-[#3A2930] dark:text-[#F7EDF0]'
                          }`}
                        >
                          <Users className="w-3 h-3 inline mr-1" />
                          {st.name}（{st.role}）
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Media Multi-Select + Drag & Drop Upload + Tagging */}
              <div className="space-y-2">
                <input
                  ref={recordFileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    if (files.length > 0) stageRecordIncomingFiles(files);
                    e.target.value = '';
                  }}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                    メディア（複数登録・ドラッグ＆ドロップ対応）
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => recordFileInputRef.current?.click()}
                      disabled={Boolean(recordUploadProgress?.active)}
                      className="min-h-[32px] inline-flex items-center gap-1.5 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] dark:hover:bg-[#D46B85] px-2.5 text-xs font-semibold text-white disabled:opacity-50 transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>アップロード</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMediaPickerDraftIds([...editingRecord.mediaFileIds]);
                        setMediaPickerOpen(true);
                      }}
                      className="min-h-[32px] inline-flex items-center gap-1.5 rounded border border-[#D45D79] dark:border-[#C85A75] bg-[#FFF7F9] dark:bg-[#322229] px-2.5 text-xs font-semibold text-[#B94462] dark:text-[#F29EB2] hover:bg-[#FDEBF0] dark:hover:bg-[#3E2832] transition-colors"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>ドライブから選択（{editingRecord.mediaFileIds.length}件）</span>
                    </button>
                  </div>
                </div>

                {/* Drag & Drop Dropzone */}
                <button
                  type="button"
                  onClick={() => recordFileInputRef.current?.click()}
                  disabled={Boolean(recordUploadProgress?.active)}
                  className="w-full rounded border border-dashed border-[#D45D79]/60 dark:border-[#C85A75]/60 bg-[#FFFFFF] dark:bg-[#1E161A] hover:bg-[#FFFBFD] dark:hover:bg-[#2A2025] px-3 py-3 text-center transition-colors disabled:opacity-50"
                >
                  <div className="flex flex-col items-center justify-center gap-1">
                    <Upload className="w-4 h-4 text-[#D45D79] dark:text-[#F29EB2]" />
                    <span className="text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0]">
                      ここに写真・動画をドラッグ＆ドロップ、またはクリックして追加
                    </span>
                    <span className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                      追加前に会員名・定番タグをまとめて設定できます
                    </span>
                  </div>
                </button>

                {/* Live Upload Progress Bar */}
                {recordUploadProgress && (
                  <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#3A2930] dark:text-[#F7EDF0] min-w-0">
                        {recordUploadProgress.active && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D45D79] shrink-0" />
                        )}
                        <span className="truncate">
                          {recordUploadProgress.active
                            ? recordUploadProgress.stage === 'compressing'
                              ? `最適化中: ${recordUploadProgress.currentFileName}`
                              : `アップロード中: ${recordUploadProgress.currentFileName}`
                            : 'アップロード完了'}
                        </span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-num text-[11px] font-semibold text-[#B94462] dark:text-[#F29EB2]">
                          {recordUploadProgress.completed + recordUploadProgress.failed} /{' '}
                          {recordUploadProgress.total}
                        </span>
                        {recordUploadProgress.active && (
                          <button
                            type="button"
                            onClick={() => {
                              cancelRecordUploadRef.current = true;
                            }}
                            className="rounded border border-[#E6C2CE] dark:border-[#54404A] px-2 py-0.5 text-[11px] font-medium text-[#6E5660] dark:text-[#CBB6BE]"
                          >
                            中止
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#F7E5EC] dark:bg-[#382B31] overflow-hidden">
                      <div
                        className="h-full bg-[#D45D79] dark:bg-[#E0738D] transition-all duration-300"
                        style={{
                          width: `${Math.round(
                            ((recordUploadProgress.completed + recordUploadProgress.failed) /
                              Math.max(1, recordUploadProgress.total)) *
                              100,
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Staged Files Panel (Pre-upload Tagging with Member Names) */}
                {stagedUploadFiles.length > 0 && (() => {
                  const q = stagedUploadMemberSearch.trim().toLowerCase();
                  const participantSet = new Set(editingRecord.participants);
                  const participantList = editingRecord.participants.filter(
                    (n) => !q || n.toLowerCase().includes(q),
                  );
                  const otherMembers = activeMemberNames.filter(
                    (n) => !participantSet.has(n) && (!q || n.toLowerCase().includes(q)),
                  );
                  const addStagedTag = (raw: string) => {
                    const clean = raw.trim();
                    if (!clean) return;
                    setStagedUploadTags((prev) =>
                      prev.includes(clean) ? prev : [...prev, clean],
                    );
                  };
                  const toggleStagedTag = (tag: string) => {
                    setStagedUploadTags((prev) =>
                      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
                    );
                  };
                  return (
                    <div className="rounded-md border border-[#D45D79] dark:border-[#C85A75] bg-[#FFFFFF] dark:bg-[#1E161A] p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#9E3651] dark:text-[#F29EB2]">
                          アップロード待機中（{stagedUploadFiles.length}件）
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={clearStagedUploadFiles}
                            className="min-h-[30px] rounded border border-[#E6C2CE] dark:border-[#54404A] px-2.5 text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]"
                          >
                            キャンセル
                          </button>
                          <button
                            type="button"
                            onClick={handleStartRecordUpload}
                            className="min-h-[30px] inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3 text-xs font-semibold text-white"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>アップロードして追加（{stagedUploadFiles.length}件）</span>
                          </button>
                        </div>
                      </div>

                      {/* Staged Previews */}
                      <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                        {stagedUploadFiles.map((item) => (
                          <div
                            key={item.id}
                            className="relative aspect-square rounded overflow-hidden border border-[#F1D6DF] dark:border-[#44343C] bg-black/5"
                          >
                            {item.isVideo ? (
                              <video
                                src={item.previewUrl}
                                muted
                                playsInline
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <img
                                src={item.previewUrl}
                                alt={item.file.name}
                                className="w-full h-full object-cover"
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                URL.revokeObjectURL(item.previewUrl);
                                setStagedUploadFiles((prev) => prev.filter((s) => s.id !== item.id));
                              }}
                              aria-label="待機から削除"
                              className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/65 text-white flex items-center justify-center"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Selected Tags */}
                      <div className="space-y-1.5 border-t border-[#F7E5EC] dark:border-[#382B31] pt-2">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6E5660] dark:text-[#CBB6BE] mr-1">
                            <Tag className="w-3 h-3" />
                            付与するタグ:
                          </span>
                          {stagedUploadTags.length === 0 ? (
                            <span className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                              未設定（任意）
                            </span>
                          ) : (
                            stagedUploadTags.map((tag) => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() => toggleStagedTag(tag)}
                                className="inline-flex items-center gap-1 rounded bg-[#D45D79] text-white px-2 py-0.5 text-[11px] font-medium"
                              >
                                <span>#{tag}</span>
                                <X className="w-2.5 h-2.5" />
                              </button>
                            ))
                          )}
                        </div>

                        {/* Member Name Tag Picker */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6E5660] dark:text-[#CBB6BE]">
                              <UserIcon className="w-3 h-3" />
                              会員名から選択
                            </span>
                            <input
                              type="search"
                              value={stagedUploadMemberSearch}
                              onChange={(e) => setStagedUploadMemberSearch(e.target.value)}
                              placeholder="会員名を検索..."
                              className="w-36 sm:w-44 min-h-[26px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#140F12] px-2 text-[11px]"
                            />
                          </div>
                          <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                            {participantList.map((name) => {
                              const active = stagedUploadTags.includes(name);
                              return (
                                <button
                                  key={`p-${name}`}
                                  type="button"
                                  onClick={() => toggleStagedTag(name)}
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                    active
                                      ? 'border-[#D45D79] bg-[#D45D79] text-white'
                                      : 'border-[#F5C6D4] dark:border-[#633C49] bg-[#FDEBF0] dark:bg-[#3A232B] text-[#9E3651] dark:text-[#F29EB2]'
                                  }`}
                                >
                                  <UserIcon className="w-2.5 h-2.5" />
                                  <span>{name}</span>
                                </button>
                              );
                            })}
                            {otherMembers.map((name) => {
                              const active = stagedUploadTags.includes(name);
                              return (
                                <button
                                  key={`m-${name}`}
                                  type="button"
                                  onClick={() => toggleStagedTag(name)}
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition-colors ${
                                    active
                                      ? 'border-[#D45D79] bg-[#D45D79] text-white'
                                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#261D21] text-[#3A2930] dark:text-[#EFE1E6]'
                                  }`}
                                >
                                  <UserIcon className="w-2.5 h-2.5 opacity-60" />
                                  <span>{name}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Preset / Existing Tags & Custom Input */}
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {suggestedMediaTags
                            .filter((t) => !activeMemberNames.includes(t))
                            .slice(0, 12)
                            .map((tag) => {
                              const active = stagedUploadTags.includes(tag);
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() => toggleStagedTag(tag)}
                                  className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
                                    active
                                      ? 'border-[#D45D79] bg-[#D45D79] text-white'
                                      : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#261D21] text-[#6E5660] dark:text-[#CBB6BE]'
                                  }`}
                                >
                                  #{tag}
                                </button>
                              );
                            })}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={stagedUploadTagInput}
                            onChange={(e) => setStagedUploadTagInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addStagedTag(stagedUploadTagInput);
                                setStagedUploadTagInput('');
                              }
                            }}
                            placeholder="自由タグを入力してEnter..."
                            className="flex-1 min-h-[30px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#140F12] px-2 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              addStagedTag(stagedUploadTagInput);
                              setStagedUploadTagInput('');
                            }}
                            className="min-h-[30px] rounded border border-[#D45D79] px-2.5 text-xs font-semibold text-[#B94462] dark:text-[#F29EB2]"
                          >
                            追加
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Attached Media Thumbnails with Tagging & Enlarge */}
                {editingRecord.mediaFileIds.length === 0 ? (
                  <p className="text-[11px] text-[#8C727D] dark:text-[#A48E96]">
                    登録済みのメディアはまだありません（「ドライブから選択」では他の開室録で使用済みのメディアを自動で除外します）。
                  </p>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {editingRecord.mediaFileIds.map((fid) => {
                      const mediaItem = mediaById.get(fid);
                      const itemTags = mediaItem?.tags || [];
                      return (
                        <div
                          key={fid}
                          className="flex flex-col rounded overflow-hidden border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A]"
                        >
                          <div className="relative aspect-square w-full overflow-hidden">
                            <button
                              type="button"
                              onClick={() =>
                                openMediaLightbox(
                                  editingRecord.mediaFileIds,
                                  fid,
                                  editingRecord.participants,
                                )
                              }
                              className="w-full h-full block"
                              aria-label="メディアを拡大表示"
                            >
                              <DriveMedia
                                fileId={fid}
                                alt={mediaItem?.name || '開催の様子'}
                                isVideo={mediaItem?.isVideo}
                                className="w-full h-full"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setTaggingMediaId(fid);
                                setTagModalInput('');
                                setTagModalMemberSearch('');
                              }}
                              title="タグを編集"
                              aria-label="タグを編集"
                              className={`absolute top-1 left-1 min-h-[22px] min-w-[22px] inline-flex items-center justify-center gap-0.5 rounded px-1 text-[10px] font-semibold ${
                                itemTags.length > 0
                                  ? 'bg-[#D45D79] text-white'
                                  : 'bg-black/60 hover:bg-black/80 text-white'
                              }`}
                            >
                              <Tag className="w-2.5 h-2.5" />
                              {itemTags.length > 0 && (
                                <span className="font-mono-num">{itemTags.length}</span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingRecord({
                                  ...editingRecord,
                                  mediaFileIds: editingRecord.mediaFileIds.filter(
                                    (id) => id !== fid,
                                  ),
                                })
                              }
                              aria-label="選択を解除"
                              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 hover:bg-black/80 text-white flex items-center justify-center"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setTaggingMediaId(fid);
                              setTagModalInput('');
                              setTagModalMemberSearch('');
                            }}
                            className="px-1.5 py-1 text-left border-t border-[#F7E5EC] dark:border-[#382B31] hover:bg-[#FFF7F9] dark:hover:bg-[#2A2025] transition-colors"
                          >
                            {itemTags.length > 0 ? (
                              <div className="flex flex-wrap gap-0.5">
                                {itemTags.slice(0, 2).map((t) => (
                                  <span
                                    key={t}
                                    className="rounded bg-[#FDEBF0] dark:bg-[#3A232B] px-1 py-0.5 text-[9px] font-medium text-[#9E3651] dark:text-[#F29EB2] truncate max-w-full"
                                  >
                                    #{t}
                                  </span>
                                ))}
                                {itemTags.length > 2 && (
                                  <span className="text-[9px] font-mono-num text-[#8C727D]">
                                    +{itemTags.length - 2}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 text-[10px] text-[#8C727D] dark:text-[#A48E96]">
                                <Tag className="w-2.5 h-2.5" />
                                タグ追加
                              </span>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Memo */}
              <div>
                <label className="block text-xs font-medium text-[#6E5660] dark:text-[#CBB6BE]">
                  メモ
                </label>
                <textarea
                  rows={3}
                  value={editingRecord.memo}
                  onChange={(e) => setEditingRecord({...editingRecord, memo: e.target.value})}
                  placeholder="当日の様子や振り返りメモを入力"
                  className="mt-1 w-full rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] p-2 text-sm"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Media Picker Modal (Excludes Media Already Used in Other 開催記録) */}
      {editingRecord && mediaPickerOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-2 sm:p-4"
          data-no-swipe="true"
        >
          <div className="w-full max-w-3xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden">
            {/* Sticky Top Action Header */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3 sm:px-4 py-2.5 bg-[#FFF7F9] dark:bg-[#261D21]">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                  メディアを選択
                </h3>
                <span className="font-mono-num text-xs font-semibold text-[#B94462] dark:text-[#F29EB2] shrink-0">
                  選択中 {mediaPickerDraftIds.length}件
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setMediaPickerOpen(false)}
                  className="min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#32262C] px-3 text-xs font-medium hover:bg-[#FCEEF2] dark:hover:bg-[#3D2F36]"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingRecord((prev) =>
                      prev ? {...prev, mediaFileIds: [...mediaPickerDraftIds]} : prev,
                    );
                    setMediaPickerOpen(false);
                  }}
                  className="min-h-[34px] rounded bg-[#D45D79] hover:bg-[#BF4A66] dark:bg-[#C85A75] px-3.5 text-xs font-semibold text-white"
                >
                  決定する
                </button>
              </div>
            </div>

            {/* Info / Filter Summary Row */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-[#F7E5EC] dark:border-[#382B31] bg-[#FFFFFF] dark:bg-[#1E161A] px-3 sm:px-4 py-2 text-xs">
              <span className="text-[#6E5660] dark:text-[#CBB6BE]">
                選択可能{' '}
                <span className="font-mono-num font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                  {availableMediaForRecord.length}件
                </span>
                {excludedMediaCount > 0 && (
                  <span className="ml-1.5 text-[#8C727D] dark:text-[#A48E96]">
                    （別の開室録で使用済みの {excludedMediaCount}件は除外）
                  </span>
                )}
              </span>
              {mediaPickerDraftIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMediaPickerDraftIds([])}
                  className="text-xs font-semibold text-[#B94462] dark:text-[#F29EB2] underline underline-offset-2"
                >
                  選択をすべて解除
                </button>
              )}
            </div>

            {/* Scrollable Media Grid */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
              {availableMediaForRecord.length === 0 ? (
                <div className="rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-6 text-center space-y-1">
                  <p className="text-sm font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                    選択できるメディアがありません
                  </p>
                  <p className="text-xs text-[#8C727D] dark:text-[#A48E96]">
                    {enrichedSessionMedia.length === 0
                      ? '編集画面から写真・動画をドラッグ＆ドロップまたはファイル選択でアップロードできます。'
                      : 'アップロード済みのメディアはすべて他の開室録で使用済みです。'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                  {availableMediaForRecord.map((media) => {
                    const selectedIdx = mediaPickerDraftIds.indexOf(media.id);
                    const selected = selectedIdx >= 0;
                    const mediaTags = media.tags || [];
                    return (
                      <button
                        key={media.id}
                        type="button"
                        onClick={() =>
                          setMediaPickerDraftIds((prev) =>
                            selected ? prev.filter((id) => id !== media.id) : [...prev, media.id],
                          )
                        }
                        className={`group flex flex-col rounded overflow-hidden border-2 bg-[#FFFFFF] dark:bg-[#1C1518] text-left transition-colors ${
                          selected
                            ? 'border-[#D45D79] dark:border-[#F29EB2]'
                            : 'border-[#F1D6DF] dark:border-[#44343C] hover:border-[#E4AEBF]'
                        }`}
                      >
                        <div className="relative aspect-square w-full overflow-hidden">
                          <DriveMedia
                            fileId={media.id}
                            alt={media.name}
                            isVideo={media.isVideo}
                            className="w-full h-full"
                          />
                          <span
                            className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center font-mono-num text-[11px] font-bold border ${
                              selected
                                ? 'border-white bg-[#D45D79] text-white'
                                : 'border-white/80 bg-black/35 text-transparent'
                            }`}
                          >
                            {selected ? selectedIdx + 1 : ''}
                          </span>
                        </div>
                        <div className="px-1.5 py-1 space-y-0.5 w-full">
                          <span className="block text-[10px] text-[#6E5660] dark:text-[#CBB6BE] truncate">
                            {media.name}
                          </span>
                          {mediaTags.length > 0 && (
                            <div className="flex flex-wrap gap-0.5">
                              {mediaTags.slice(0, 2).map((t) => (
                                <span
                                  key={t}
                                  className="rounded bg-[#FDEBF0] dark:bg-[#3A232B] px-1 text-[9px] text-[#9E3651] dark:text-[#F29EB2] truncate max-w-full"
                                >
                                  #{t}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Media Lightbox Preview with Zoom & Member-Name Tagging */}
      {previewContext && previewMediaItem && (() => {
        const currentTags = previewMediaItem.tags || [];
        const hasPrev = previewIndex > 0;
        const hasNext = previewIndex >= 0 && previewIndex < previewContext.ids.length - 1;
        const goPrev = () => {
          if (!hasPrev) return;
          setPreviewContext((prev) =>
            prev ? {...prev, currentId: prev.ids[previewIndex - 1]} : prev,
          );
          setLightboxZoomed(false);
        };
        const goNext = () => {
          if (!hasNext) return;
          setPreviewContext((prev) =>
            prev ? {...prev, currentId: prev.ids[previewIndex + 1]} : prev,
          );
          setLightboxZoomed(false);
        };
        const participantSet = new Set(previewContext.participantNames);
        const memberQuery = lightboxMemberSearch.trim().toLowerCase();
        const filteredOtherMembers = activeMemberNames.filter(
          (n) => !participantSet.has(n) && (!memberQuery || n.toLowerCase().includes(memberQuery)),
        );
        return (
          <div
            className="fixed inset-0 z-[70] flex flex-col bg-black/92 text-white"
            data-no-swipe="true"
            onClick={() => {
              setPreviewContext(null);
              setLightboxZoomed(false);
            }}
          >
            {/* Top Bar */}
            <div
              className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 bg-black/60 border-b border-white/10"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono-num text-xs font-semibold text-white/80 shrink-0">
                  {previewIndex + 1} / {previewContext.ids.length}
                </span>
                <span className="text-xs text-white/90 truncate">{previewMediaItem.name}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!previewMediaItem.isVideo && (
                  <button
                    type="button"
                    onClick={() => setLightboxZoomed((v) => !v)}
                    aria-label={lightboxZoomed ? '縮小表示' : '拡大表示'}
                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded bg-white/15 hover:bg-white/25 text-white"
                  >
                    {lightboxZoomed ? (
                      <ZoomOut className="w-4 h-4" />
                    ) : (
                      <ZoomIn className="w-4 h-4" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPreviewContext(null);
                    setLightboxZoomed(false);
                  }}
                  aria-label="閉じる"
                  className="min-h-[34px] inline-flex items-center gap-1 rounded bg-white/15 hover:bg-white/25 px-3 text-xs font-semibold text-white"
                >
                  <X className="w-4 h-4" />
                  <span>閉じる</span>
                </button>
              </div>
            </div>

            {/* Main Media Viewport */}
            <div
              className="relative flex-1 min-h-0 flex items-center justify-center overflow-auto p-2 sm:p-4"
              onClick={(e) => e.stopPropagation()}
              onTouchStart={(e) => {
                if (e.touches.length === 1) {
                  lightboxSwipeStartXRef.current = e.touches[0].clientX;
                }
              }}
              onTouchEnd={(e) => {
                if (lightboxSwipeStartXRef.current === null || e.changedTouches.length !== 1) return;
                const dx = e.changedTouches[0].clientX - lightboxSwipeStartXRef.current;
                lightboxSwipeStartXRef.current = null;
                if (dx > 55 && hasPrev) goPrev();
                else if (dx < -55 && hasNext) goNext();
              }}
            >
              {hasPrev && (
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="前のメディア"
                  className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center border border-white/15"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              <div
                onDoubleClick={() => {
                  if (!previewMediaItem.isVideo) setLightboxZoomed((v) => !v);
                }}
                className={`transition-transform duration-200 flex items-center justify-center ${
                  lightboxZoomed
                    ? 'scale-150 sm:scale-[1.75] cursor-zoom-out'
                    : 'max-w-full max-h-full cursor-zoom-in'
                }`}
              >
                <DriveMedia
                  fileId={previewMediaItem.id}
                  alt={previewMediaItem.name}
                  isVideo={previewMediaItem.isVideo}
                  size="full"
                  eager
                  className="max-w-[92vw] max-h-[60dvh] sm:max-h-[66dvh] rounded"
                />
              </div>

              {hasNext && (
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="次のメディア"
                  className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center border border-white/15"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* Bottom Tag Strip & Staff Tag Editor (with Member Name Selection) */}
            <div
              className="shrink-0 max-h-[34dvh] overflow-y-auto border-t border-white/15 bg-black/75 px-3 sm:px-4 py-2.5 space-y-2"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Current Tags */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/75 mr-1">
                  <Tag className="w-3 h-3" />
                  タグ:
                </span>
                {currentTags.length === 0 ? (
                  <span className="text-[11px] text-white/50">タグなし</span>
                ) : (
                  currentTags.map((tag) =>
                    isStaffView ? (
                      <button
                        key={tag}
                        type="button"
                        disabled={savingTags}
                        onClick={() => handleToggleMediaTag(previewMediaItem.id, tag)}
                        className="inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] px-2 py-0.5 text-[11px] font-medium text-white disabled:opacity-50"
                      >
                        <span>#{tag}</span>
                        <X className="w-2.5 h-2.5" />
                      </button>
                    ) : (
                      <span
                        key={tag}
                        className="inline-flex items-center rounded bg-white/15 px-2 py-0.5 text-[11px] font-medium text-white"
                      >
                        #{tag}
                      </span>
                    ),
                  )
                )}
              </div>

              {isStaffView && (
                <div className="space-y-2 pt-1 border-t border-white/10">
                  {/* Participating Members Quick Picker */}
                  {(previewContext.participantNames.length > 0 || activeMemberNames.length > 0) && (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white/80">
                          <UserIcon className="w-3 h-3" />
                          会員名タグ
                        </span>
                        {activeMemberNames.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowAllMembersInLightbox((v) => !v)}
                            className="text-[11px] font-medium text-[#F29EB2] underline underline-offset-2"
                          >
                            {showAllMembersInLightbox ? '全会員を閉じる' : '全会員から選ぶ'}
                          </button>
                        )}
                      </div>
                      {previewContext.participantNames.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {previewContext.participantNames.map((name) => {
                            const active = currentTags.includes(name);
                            return (
                              <button
                                key={`lb-p-${name}`}
                                type="button"
                                disabled={savingTags}
                                onClick={() => handleToggleMediaTag(previewMediaItem.id, name)}
                                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                                  active
                                    ? 'border-[#F29EB2] bg-[#D45D79] text-white'
                                    : 'border-white/25 bg-white/10 text-white/90 hover:bg-white/20'
                                }`}
                              >
                                <UserIcon className="w-2.5 h-2.5" />
                                <span>{name}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {showAllMembersInLightbox && (
                        <div className="space-y-1.5 pt-1">
                          <input
                            type="search"
                            value={lightboxMemberSearch}
                            onChange={(e) => setLightboxMemberSearch(e.target.value)}
                            placeholder="会員名で絞り込み..."
                            className="w-full sm:w-56 min-h-[28px] rounded border border-white/25 bg-white/10 px-2 text-xs text-white placeholder:text-white/50"
                          />
                          <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                            {filteredOtherMembers.map((name) => {
                              const active = currentTags.includes(name);
                              return (
                                <button
                                  key={`lb-m-${name}`}
                                  type="button"
                                  disabled={savingTags}
                                  onClick={() => handleToggleMediaTag(previewMediaItem.id, name)}
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition-colors disabled:opacity-50 ${
                                    active
                                      ? 'border-[#F29EB2] bg-[#D45D79] text-white'
                                      : 'border-white/20 bg-white/5 text-white/80 hover:bg-white/15'
                                  }`}
                                >
                                  <UserIcon className="w-2.5 h-2.5 opacity-70" />
                                  <span>{name}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Preset Tags & Custom Input */}
                  <div className="flex flex-wrap gap-1">
                    {suggestedMediaTags
                      .filter((t) => !activeMemberNames.includes(t))
                      .slice(0, 10)
                      .map((tag) => {
                        const active = currentTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            disabled={savingTags}
                            onClick={() => handleToggleMediaTag(previewMediaItem.id, tag)}
                            className={`rounded border px-2 py-0.5 text-[11px] transition-colors disabled:opacity-50 ${
                              active
                                ? 'border-[#F29EB2] bg-[#D45D79] text-white'
                                : 'border-white/20 bg-white/10 text-white/85 hover:bg-white/20'
                            }`}
                          >
                            #{tag}
                          </button>
                        );
                      })}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={lightboxTagInput}
                      onChange={(e) => setLightboxTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const clean = lightboxTagInput.trim();
                          if (clean && !currentTags.includes(clean)) {
                            handleToggleMediaTag(previewMediaItem.id, clean);
                          }
                          setLightboxTagInput('');
                        }
                      }}
                      placeholder="新しいタグを入力してEnter..."
                      className="flex-1 min-h-[32px] rounded border border-white/25 bg-white/10 px-2.5 text-xs text-white placeholder:text-white/50"
                    />
                    <button
                      type="button"
                      disabled={savingTags || !lightboxTagInput.trim()}
                      onClick={() => {
                        const clean = lightboxTagInput.trim();
                        if (clean && !currentTags.includes(clean)) {
                          handleToggleMediaTag(previewMediaItem.id, clean);
                        }
                        setLightboxTagInput('');
                      }}
                      className="min-h-[32px] rounded bg-[#D45D79] hover:bg-[#BF4A66] px-3 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      追加
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Dedicated Per-Media Tagging Modal (Member Names + Preset & Custom Tags) */}
      {taggingMediaId && isStaffView && (() => {
        const mediaItem = mediaById.get(taggingMediaId);
        const currentTags = mediaItem?.tags || localTagMap[taggingMediaId] || [];
        const matchedRecord =
          editingRecord && editingRecord.mediaFileIds.includes(taggingMediaId)
            ? editingRecord
            : sessionRecords.find((r) => !r.deleted && r.mediaFileIds.includes(taggingMediaId));
        const recParticipants = matchedRecord?.participants || [];
        const participantSet = new Set(recParticipants);
        const q = tagModalMemberSearch.trim().toLowerCase();
        const filteredParticipants = recParticipants.filter(
          (n) => !q || n.toLowerCase().includes(q),
        );
        const filteredOthers = activeMemberNames.filter(
          (n) => !participantSet.has(n) && (!q || n.toLowerCase().includes(q)),
        );
        return (
          <div
            className="fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-2 sm:p-4"
            data-no-swipe="true"
            onClick={() => setTaggingMediaId(null)}
          >
            <div
              className="w-full max-w-lg max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-md border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFF7F9] dark:bg-[#261D21] overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Sticky Header */}
              <div className="shrink-0 flex items-center justify-between gap-2 border-b border-[#F1D6DF] dark:border-[#44343C] px-3.5 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Tag className="w-4 h-4 text-[#D45D79] shrink-0" />
                  <h3 className="text-sm font-bold text-[#3A2930] dark:text-[#F7EDF0] truncate">
                    メディアのタグ編集
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setTaggingMediaId(null)}
                  className="min-h-[32px] rounded bg-[#D45D79] hover:bg-[#BF4A66] px-3 text-xs font-semibold text-white"
                >
                  完了
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3">
                {/* Preview & Current Tags */}
                <div className="flex items-start gap-3">
                  <div className="w-16 h-16 rounded overflow-hidden border border-[#F1D6DF] dark:border-[#44343C] shrink-0">
                    <DriveMedia
                      fileId={taggingMediaId}
                      alt={mediaItem?.name || '開催の様子'}
                      isVideo={mediaItem?.isVideo}
                      className="w-full h-full"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-xs font-medium text-[#3A2930] dark:text-[#F7EDF0] truncate">
                      {mediaItem?.name || '開催の様子'}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {currentTags.length === 0 ? (
                        <span className="text-xs text-[#8C727D] dark:text-[#A48E96]">
                          設定されているタグはありません
                        </span>
                      ) : (
                        currentTags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            disabled={savingTags}
                            onClick={() => handleToggleMediaTag(taggingMediaId, tag)}
                            className="inline-flex items-center gap-1 rounded bg-[#D45D79] hover:bg-[#BF4A66] px-2 py-0.5 text-xs font-medium text-white disabled:opacity-50"
                          >
                            <span>#{tag}</span>
                            <X className="w-3 h-3" />
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Member Name Picker */}
                <div className="rounded border border-[#F1D6DF] dark:border-[#44343C] bg-[#FFFFFF] dark:bg-[#1E161A] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#3A2930] dark:text-[#F7EDF0]">
                      <UserIcon className="w-3.5 h-3.5 text-[#D45D79]" />
                      会員名からタグ選択
                    </span>
                    <input
                      type="search"
                      value={tagModalMemberSearch}
                      onChange={(e) => setTagModalMemberSearch(e.target.value)}
                      placeholder="会員名を検索..."
                      className="w-36 sm:w-44 min-h-[28px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#140F12] px-2 text-xs"
                    />
                  </div>
                  {filteredParticipants.length > 0 && (
                    <div className="space-y-1">
                      <span className="block text-[10px] font-semibold text-[#9E3651] dark:text-[#F29EB2]">
                        この回の参加者
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {filteredParticipants.map((name) => {
                          const active = currentTags.includes(name);
                          return (
                            <button
                              key={`tm-p-${name}`}
                              type="button"
                              disabled={savingTags}
                              onClick={() => handleToggleMediaTag(taggingMediaId, name)}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                                active
                                  ? 'border-[#D45D79] bg-[#D45D79] text-white'
                                  : 'border-[#F5C6D4] dark:border-[#633C49] bg-[#FDEBF0] dark:bg-[#3A232B] text-[#9E3651] dark:text-[#F29EB2]'
                              }`}
                            >
                              <UserIcon className="w-3 h-3" />
                              <span>{name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {filteredOthers.length > 0 && (
                    <div className="space-y-1">
                      <span className="block text-[10px] font-semibold text-[#8C727D] dark:text-[#A48E96]">
                        その他の会員
                      </span>
                      <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
                        {filteredOthers.map((name) => {
                          const active = currentTags.includes(name);
                          return (
                            <button
                              key={`tm-o-${name}`}
                              type="button"
                              disabled={savingTags}
                              onClick={() => handleToggleMediaTag(taggingMediaId, name)}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs transition-colors disabled:opacity-50 ${
                                active
                                  ? 'border-[#D45D79] bg-[#D45D79] text-white'
                                  : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFF7F9] dark:bg-[#261D21] text-[#3A2930] dark:text-[#EFE1E6]'
                              }`}
                            >
                              <UserIcon className="w-3 h-3 opacity-60" />
                              <span>{name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Preset & Custom Tags */}
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-[#6E5660] dark:text-[#CBB6BE]">
                    定番・既存タグ
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {suggestedMediaTags
                      .filter((t) => !activeMemberNames.includes(t))
                      .map((tag) => {
                        const active = currentTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            disabled={savingTags}
                            onClick={() => handleToggleMediaTag(taggingMediaId, tag)}
                            className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                              active
                                ? 'border-[#D45D79] bg-[#D45D79] text-white'
                                : 'border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1E161A] text-[#3A2930] dark:text-[#EFE1E6]'
                            }`}
                          >
                            #{tag}
                          </button>
                        );
                      })}
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      value={tagModalInput}
                      onChange={(e) => setTagModalInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const clean = tagModalInput.trim();
                          if (clean && !currentTags.includes(clean)) {
                            handleToggleMediaTag(taggingMediaId, clean);
                          }
                          setTagModalInput('');
                        }
                      }}
                      placeholder="自由タグを入力してEnter..."
                      className="flex-1 min-h-[34px] rounded border border-[#E6C2CE] dark:border-[#54404A] bg-[#FFFFFF] dark:bg-[#1C1518] px-2.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={savingTags || !tagModalInput.trim()}
                      onClick={() => {
                        const clean = tagModalInput.trim();
                        if (clean && !currentTags.includes(clean)) {
                          handleToggleMediaTag(taggingMediaId, clean);
                        }
                        setTagModalInput('');
                      }}
                      className="min-h-[34px] rounded bg-[#D45D79] hover:bg-[#BF4A66] px-3 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      追加
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
