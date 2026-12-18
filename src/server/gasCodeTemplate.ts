import {DEFAULT_TICKET_MASTERS, JAPANESE_SURNAME_READINGS} from '../utils/memberUtils.ts';

/**
 * Generates the complete Google Apps Script (Code.gs) for アトリエさんα.
 * Supports:
 * - Google sign-in-free full Workspace sync from the app server (Sheets, Drive, Calendar, Forms)
 * - Master spreadsheet tabs: 「スタッフ」「学校」「チケット」
 * - 3-digit zero-padded member numbers (001, 002, ...) with linked data cascade
 * - Inferred split member last/first names, school matching against Master 「学校」, auto grade calculation, gender normalization, and leading-0 phone preservation
 * - New-only Google Form import with JST datetime timestamps and same-name duplicate alerts
 * - Member number / Staff ID account lookup, hourly freee sync, and LINE webhook
 */
export function buildGasSourceCode(config: {
  memberSpreadsheetId: string;
  staffSpreadsheetId: string;
  bookingSpreadsheetId: string;
  logSpreadsheetId: string;
  formId: string;
  calendarId: string;
  profileFolderId: string;
  sessionFolderId: string;
  staffFolderId: string;
}): string {
  const surnameMapJson = JSON.stringify(JAPANESE_SURNAME_READINGS);
  const defaultTicketMastersJson = JSON.stringify(DEFAULT_TICKET_MASTERS);

  return `/**
 * アトリエさんα — Google Apps Script 統合バックエンド v2 (Code.gs)
 * ---------------------------------------------------------------
 * 機能一覧:
 * 1. アプリからのGoogleサインイン不要・自動同期API (doPost)
 *    - 会員名簿（姓・名自動推測分割、マスタ「学校」名称置換、生年月日から学年自動計算、0始まり電話番号保持）
 *    - マスタファイル（「スタッフ」タブ・「学校」タブ）の読み書き
 *    - 会員番号・スタッフIDログイン照合
 *    - 予約帳・開室録・操作ログ・Googleドライブメディア・Googleカレンダー予定・初回登録Googleフォーム同期
 * 2. 初回登録Googleフォーム送信時トリガー → 会員名簿(プロフィール)を自動登録・更新
 * 3. 1時間ごとの定時トリガー → freee API(みずほ銀行入金)を取得 → 会員名簿の入金一覧・券売一覧を更新
 * 4. 公式LINE Webhook (doPost)
 *
 * 【初期セットアップ・更新手順】
 * 1. コード貼り付け・保存後、エディタ上部の関数一覧から「authorizeAtelierPermissions」を1回「実行」し、
 *    権限を承認してください。
 * 2. 「デプロイを管理」→鉛筆アイコン→「新バージョン」で再デプロイしてください。
 */

const GAS_BACKEND_VERSION = 23;

/**
 * 権限承認用（コード更新後に1回だけエディタから実行してください）
 * Sheets / Drive（書き込み含む） / Calendar / Forms の全権限を承認します。
 */
function authorizeAtelierPermissions() {
  SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
  SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
  SpreadsheetApp.openById(CONFIG.LOG_SPREADSHEET_ID);

  // Googleドライブ（読み取り＋書き込み権限 https://www.googleapis.com/auth/drive を確実に要求）
  DriveApp.getFolderById(CONFIG.DRIVE_PROFILE_FOLDER_ID);
  DriveApp.getFolderById(CONFIG.DRIVE_STAFF_FOLDER_ID);
  var sessionFolder = DriveApp.getFolderById(CONFIG.DRIVE_SESSION_FOLDER_ID);
  var probeFile = sessionFolder.createFile('.atelier_auth_check.txt', 'ok', MimeType.PLAIN_TEXT);
  probeFile.setTrashed(true);
  Logger.log('Drive write authorized: ' + sessionFolder.getName());

  var cal = resolveCalendar_();
  Logger.log('Calendar authorized: ' + (cal ? cal.getName() : 'not found'));
  try {
    FormApp.openById(CONFIG.FORM_ID);
  } catch (e) {
    Logger.log('FormApp check skipped (response sheet mode): ' + e);
  }
  Logger.log('すべての権限承認が完了しました。次に「デプロイを管理」→「新バージョン」で再デプロイしてください。');
}

const CONFIG = {
  MEMBER_SPREADSHEET_ID: '${config.memberSpreadsheetId}',
  STAFF_SPREADSHEET_ID: '${config.staffSpreadsheetId}', // マスタファイル（スタッフ・学校タブ）
  BOOKING_SPREADSHEET_ID: '${config.bookingSpreadsheetId}',
  LOG_SPREADSHEET_ID: '${config.logSpreadsheetId}',
  FORM_ID: '${config.formId}',
  CALENDAR_ID: '${config.calendarId}',
  DRIVE_PROFILE_FOLDER_ID: '${config.profileFolderId}',
  DRIVE_SESSION_FOLDER_ID: '${config.sessionFolderId}',
  DRIVE_STAFF_FOLDER_ID: '${config.staffFolderId}',
};

const HEADERS = {
  PROFILE: [
    '会員番号',
    'お子さまの姓',
    'お子さまの名',
    '姓ふりがな',
    '名ふりがな',
    '生年月日',
    '性別',
    '顔写真',
    '学校名',
    '学年',
    '住所',
    'お子さんの携帯電話',
    '好きなこと・得意なこと',
    '苦手なこと・気をつけて欲しいこと',
    '健康・アレルギーについて',
    'その他伝達事項',
    'おうちの方の姓',
    'おうちの方の名',
    'おうちの方の氏名',
    'おうちの方の連絡先',
    'メールアドレス',
    'お子さまの帰宅方法について',
    'お迎えに来られる方のお名前①',
    'お迎えに来られる方とお子さまとの続柄①',
    'お迎えに来られる方の電話番号①',
    'お迎えに来られる方のお名前②',
    'お迎えに来られる方とお子さまとの続柄②',
    'お迎えに来られる方の電話番号②',
    'SNS等への写真掲載について',
    '利用手引きの確認',
    '利用手引きの理解と承認',
    '初回参加日',
    '初回登録フォーム提出有無',
    '初回日予約',
    '保険料／初回利用料払い込み',
    '保険登録',
    'LINE ID',
    '一人登所',
    '保険備考',
    'メモ',
    '家族',
    'パスワード',
    '表示順',
    '削除フラグ',
  ],
  PAYMENT: ['記録ID', '会員番号', '日付', '入金返金区分', '入金区分', '振込名', '金額', 'メモ', '削除フラグ'],
  TICKET: ['チケットID', '会員番号', 'チケット種別', '有効期限', '残り回数', '使用日', '金額', 'メモ', '削除フラグ'],
  ATTENDANCE: ['参加ID', '会員番号', '参加日', '参加者名', 'メモ', '削除フラグ'],
  STAFF: ['スタッフID', 'スタッフ区分', 'パスワード', '名前', 'サムネイル', 'スタッフ会員', '表示順', '削除フラグ'],
  SCHOOL: ['学校・園名', '呼称', '住所', '電話番号', '種別', '自治体', '削除フラグ'],
  TICKET_MASTER: ['チケット名', '利用可能時間枠', '使用可能回数', '有効期限', '価格', '削除フラグ'],
  SCHEDULE: [
    'スケジュールID',
    '日時',
    '時間',
    '参加枠',
    '待機枠',
    '参加者氏名',
    '待機者氏名',
    'スタッフ氏名',
    'メディア',
    '告知文',
    '告知リンクURL',
    'メモ',
    'カレンダーID',
    '表示順',
    '削除フラグ',
  ],
  SESSION_RECORD: [
    '記録ID',
    'スケジュールID',
    '日時',
    '時間',
    '参加者氏名',
    'スタッフ氏名',
    'メディア',
    'メモ',
    '削除フラグ',
  ],
  MEDIA_TAG: ['ファイルID', 'タグ', '更新日時'],
  LOG: ['日時', '操作者', 'カテゴリ', '操作', '詳細'],
};

const SURNAME_READINGS = ${surnameMapJson};
const DEFAULT_TICKET_MASTERS = ${defaultTicketMastersJson};

const TICKET_PRICE_RULES = [
  { amount: 1500, type: '初回チケット', count: 1, validDays: 90 },
  { amount: 2500, type: '単日チケット', count: 1, validDays: 30 },
  { amount: 11000, type: '5回チケット', count: 5, validDays: 120 },
  { amount: 20000, type: '10回チケット', count: 10, validDays: 180 },
];

function jsonOut_(obj) {
  return ContentService.createTextOutput(
    JSON.stringify(Object.assign({ gasBackendVersion: GAS_BACKEND_VERSION }, obj)),
  ).setMimeType(ContentService.MimeType.JSON);
}

function parseBoolFlag_(raw) {
  if (raw === true) return true;
  var s = String(raw == null ? '' : raw).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'はい' || s === '○' || s === '削除' || s === '済';
}

function formatMemberNo3Digit_(raw) {
  var s = String(raw == null ? '' : raw)
    .trim()
    .replace(/^'+/, '')
    .replace(/[０-９]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
    })
    .replace(/[ー―‐−]/g, '-');
  if (!s) return '';
  if (/^\\d+$/.test(s)) {
    var n = Number(s);
    if (isFinite(n) && n > 0) return String(n).padStart(3, '0');
  }
  var m = s.match(/^(?:AT|MEM|M)-?0*(\\d+)$/i);
  if (m) {
    var n2 = Number(m[1]);
    if (isFinite(n2) && n2 > 0) return String(n2).padStart(3, '0');
  }
  return s;
}

function toSheetMemberNoCell_(raw) {
  var formatted = formatMemberNo3Digit_(raw);
  if (!formatted) return '';
  return /^\\d+$/.test(formatted) ? "'" + formatted : formatted;
}

function toSheetMemberNoListCell_(list) {
  var formatted = parseStringList_(list)
    .map(function (v) {
      return formatMemberNo3Digit_(v);
    })
    .filter(Boolean);
  if (formatted.length === 0) return '';
  var joined = formatted.join(', ');
  return /^\\d+$/.test(joined) ? "'" + joined : joined;
}

function allocateNextMemberNo3Digit_(existingNos) {
  var maxNum = 0;
  var used = {};
  (existingNos || []).forEach(function (raw) {
    var formatted = formatMemberNo3Digit_(raw);
    if (formatted) used[formatted] = true;
    if (/^\\d+$/.test(formatted)) {
      var n = Number(formatted);
      if (n > maxNum) maxNum = n;
    }
  });
  var candidate = maxNum + 1;
  while (used[String(candidate).padStart(3, '0')]) {
    candidate++;
  }
  return String(candidate).padStart(3, '0');
}

function normalizeNameForDuplicate_(name) {
  return String(name || '')
    .replace(/[\\s\\u3000]+/g, '')
    .trim();
}

function formatDateTimeJst_(raw) {
  if (!raw) return '';
  if (Object.prototype.toString.call(raw) === '[object Date]') {
    if (isNaN(raw.getTime())) return '';
    return Utilities.formatDate(raw, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
  }
  var s = String(raw).trim();
  if (!s) return '';
  var m = s.match(/^(\\d{4})[-\\/](\\d{1,2})[-\\/](\\d{1,2})(?:[T\\s]+(\\d{1,2}):(\\d{1,2})(?::(\\d{1,2}))?)?$/);
  if (m && !/[zZ]$|[+-]\\d{2}:?\\d{2}$/.test(s)) {
    var yyyy = m[1];
    var mm = String(m[2]).padStart(2, '0');
    var dd = String(m[3]).padStart(2, '0');
    if (m[4] !== undefined) {
      var hh = String(m[4]).padStart(2, '0');
      var mi = String(m[5]).padStart(2, '0');
      var ss = String(m[6] || '00').padStart(2, '0');
      return yyyy + '-' + mm + '-' + dd + ' ' + hh + ':' + mi + ':' + ss;
    }
    return yyyy + '-' + mm + '-' + dd;
  }
  var parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
  }
  return s;
}

function deriveSchoolShortName_(fullName) {
  var trimmed = String(fullName || '').trim();
  if (!trimmed) return '';
  var s = trimmed
    .replace(/^(神奈川県|神奈川)?(茅ヶ崎市立|平塚市立|藤沢市立|寒川町立|茅ヶ崎市|平塚市|藤沢市|寒川町|市立|町立|私立)/, '')
    .replace(/^(幼保連携型認定こども園|認定こども園)\\s*/, '')
    .trim();
  if (!s) s = trimmed;
  s = s
    .replace(/小学校$/, '小')
    .replace(/中学校$/, '中')
    .replace(/幼稚園$/, '幼')
    .replace(/保育園$/, '保')
    .replace(/保育所$/, '保');
  return s;
}

function splitMulti_(raw) {
  return String(raw || '')
    .split(/[,、\\n]/)
    .map(function (s) {
      return s.trim();
    })
    .filter(Boolean);
}

function normalizePhone_(raw) {
  var s = String(raw || '')
    .trim()
    .replace(/[０-９]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
    })
    .replace(/[－ー―‐]/g, '-')
    .replace(/\\s+/g, '');
  if (!s) return '';
  if (s.charAt(0) === '0' || s.charAt(0) === '+') return s;
  var digits = s.replace(/\\D/g, '');
  if (/^[1-9]/.test(s) && (digits.length === 9 || digits.length === 10)) {
    return '0' + s;
  }
  return s;
}

function sheetPhoneCell_(raw) {
  var n = normalizePhone_(raw);
  return n ? "'" + n : '';
}

function normalizeGender_(raw) {
  var v = String(raw || '').trim();
  if (!v) return '';
  if (v === '男の子' || v === '男' || v === '男性' || v === '男子' || /^boy|male$/i.test(v)) return '男の子';
  if (v === '女の子' || v === '女' || v === '女性' || v === '女子' || /^girl|female$/i.test(v)) return '女の子';
  if (v === '無回答' || v === '未回答' || v === '回答しない' || v === 'その他') return '無回答';
  return '';
}

function toHiragana_(str) {
  return String(str || '').replace(/[\\u30a1-\\u30f6]/g, function (ch) {
    return String.fromCharCode(ch.charCodeAt(0) - 0x60);
  });
}

function isKanjiChar_(ch) {
  return /[\\u4e00-\\u9faf\\u3400-\\u4dbf々ヶヵ]/.test(ch);
}

function isKanaOnly_(str) {
  return /^[\\u3040-\\u309f\\u30a0-\\u30ffー]+$/.test(str);
}

function inferNameSplit_(fullName, furigana, hintLastName) {
  var cleanName = String(fullName || '').trim().replace(/\\u3000+/g, ' ').replace(/\\s+/g, ' ');
  var cleanKana = String(furigana || '').trim().replace(/\\u3000+/g, ' ').replace(/\\s+/g, ' ');
  var normKana = toHiragana_(cleanKana.replace(/\\s+/g, ''));

  var lastName = '';
  var firstName = '';
  var matchedReadingLen = 0;

  if (cleanName.indexOf(' ') >= 0) {
    var parts = cleanName.split(' ').filter(Boolean);
    lastName = parts[0] || '';
    firstName = parts.slice(1).join(' ');
  } else if (cleanName.length >= 2) {
    var hint = String(hintLastName || '').trim();
    if (hint && cleanName.indexOf(hint) === 0 && cleanName.length > hint.length) {
      lastName = hint;
      firstName = cleanName.slice(hint.length);
    }

    if (!lastName && normKana) {
      var lens = [3, 2, 1];
      for (var li = 0; li < lens.length && !lastName; li++) {
        var len = lens[li];
        if (cleanName.length <= len) continue;
        var cand = cleanName.slice(0, len);
        var readings = SURNAME_READINGS[cand];
        if (!readings) continue;
        for (var ri = 0; ri < readings.length; ri++) {
          var r = readings[ri];
          if (normKana.indexOf(r) === 0 && normKana.length > r.length) {
            lastName = cand;
            firstName = cleanName.slice(len);
            matchedReadingLen = r.length;
            break;
          }
        }
      }
    }

    if (!lastName) {
      var kLen = 0;
      while (kLen < cleanName.length && isKanjiChar_(cleanName.charAt(kLen))) kLen++;
      if (kLen >= 1 && kLen <= 3 && kLen < cleanName.length && isKanaOnly_(cleanName.slice(kLen))) {
        lastName = cleanName.slice(0, kLen);
        firstName = cleanName.slice(kLen);
      }
    }

    if (!lastName) {
      var lens2 = [3, 2, 1];
      for (var li2 = 0; li2 < lens2.length; li2++) {
        var len2 = lens2[li2];
        if (cleanName.length <= len2) continue;
        var cand2 = cleanName.slice(0, len2);
        if (SURNAME_READINGS[cand2]) {
          lastName = cand2;
          firstName = cleanName.slice(len2);
          break;
        }
      }
    }

    if (!lastName) {
      var cut = cleanName.length === 2 ? 1 : 2;
      lastName = cleanName.slice(0, cut);
      firstName = cleanName.slice(cut);
    }
  } else if (cleanName) {
    lastName = cleanName;
  }

  var furiganaLast = '';
  var furiganaFirst = '';

  if (cleanKana.indexOf(' ') >= 0) {
    var kParts = cleanKana.split(' ').filter(Boolean);
    furiganaLast = kParts[0] || '';
    furiganaFirst = kParts.slice(1).join(' ');
  } else if (cleanKana) {
    if (matchedReadingLen > 0 && matchedReadingLen < cleanKana.length) {
      furiganaLast = cleanKana.slice(0, matchedReadingLen);
      furiganaFirst = cleanKana.slice(matchedReadingLen);
    }
    if (!furiganaLast && lastName && SURNAME_READINGS[lastName]) {
      var rList = SURNAME_READINGS[lastName];
      for (var k = 0; k < rList.length; k++) {
        if (normKana.indexOf(rList[k]) === 0 && normKana.length > rList[k].length) {
          furiganaLast = cleanKana.slice(0, rList[k].length);
          furiganaFirst = cleanKana.slice(rList[k].length);
          break;
        }
      }
    }
    if (!furiganaLast && firstName && isKanaOnly_(firstName)) {
      var fHira = toHiragana_(firstName);
      if (normKana.length > fHira.length && normKana.slice(-fHira.length) === fHira) {
        var sp = cleanKana.length - fHira.length;
        furiganaLast = cleanKana.slice(0, sp);
        furiganaFirst = cleanKana.slice(sp);
      }
    }
    if (!furiganaLast && cleanKana.length >= 2) {
      var totalLen = lastName.length + firstName.length;
      var pos = totalLen > 0 && lastName && firstName
        ? Math.max(1, Math.min(cleanKana.length - 1, Math.round(cleanKana.length * (lastName.length / totalLen))))
        : Math.max(1, Math.floor(cleanKana.length / 2));
      furiganaLast = cleanKana.slice(0, pos);
      furiganaFirst = cleanKana.slice(pos);
    } else if (!furiganaLast) {
      furiganaLast = cleanKana;
    }
  }

  return {
    lastName: lastName,
    firstName: firstName,
    furiganaLast: furiganaLast,
    furiganaFirst: furiganaFirst,
  };
}

function combineName_(last, first, fallback) {
  var l = String(last || '').trim();
  var f = String(first || '').trim();
  if (l && f) return l + ' ' + f;
  if (l || f) return l || f;
  return String(fallback || '').trim();
}

function normalizeSchoolKey_(raw) {
  var s = String(raw || '')
    .trim()
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
    })
    .replace(/[\\s\\u3000・･\\-ー－―()（）「」]/g, '')
    .replace(/[ヶケヵ]/g, 'ヶ')
    .replace(/[がガ]/g, 'が');
  var kNums = { '1': '一', '2': '二', '3': '三', '4': '四', '5': '五', '6': '六', '7': '七', '8': '八', '9': '九', '10': '十' };
  s = s.replace(/第(10|[1-9])/g, function (_, n) { return '第' + (kNums[n] || n); });
  s = s.replace(/^(10|[1-9])(小|中|小学校|中学校)$/, function (_, n, suf) { return '第' + (kNums[n] || n) + suf; });
  return s.toLowerCase();
}

function stripSchoolPrefix_(norm) {
  return norm
    .replace(/^(神奈川県|神奈川)?(茅ヶ崎市立|平塚市立|藤沢市立|寒川町立|茅ヶ崎市|平塚市|藤沢市|寒川町|市立|町立|私立|学校法人[^学園]*学園|認定こども園|幼保連携型認定こども園|社会福祉法人[^会]*会)/, '')
    .trim();
}

function expandSchoolAbbrev_(core) {
  if (/小学校$|中学校$|幼稚園$|保育園$|保育所$|こども園$|学園$/.test(core)) return core;
  if (core.slice(-1) === '小') return core.slice(0, -1) + '小学校';
  if (core.slice(-1) === '中') return core.slice(0, -1) + '中学校';
  if (core.slice(-1) === '幼') return core.slice(0, -1) + '幼稚園';
  if (core.slice(-1) === '保') return core.slice(0, -1) + '保育園';
  return core;
}

function detectSchoolKind_(norm) {
  if (norm.indexOf('小学校') >= 0 || norm.slice(-1) === '小') return 'es';
  if (norm.indexOf('中学校') >= 0 || norm.slice(-1) === '中') return 'jhs';
  if (norm.indexOf('幼稚園') >= 0 || norm.slice(-1) === '幼') return 'kinder';
  if (norm.indexOf('保育園') >= 0 || norm.indexOf('保育所') >= 0 || norm.indexOf('こども園') >= 0 || norm.slice(-1) === '保') return 'nursery';
  return '';
}

function detectMunicipalityHint_(text) {
  var s = String(text || '');
  if (s.indexOf('茅ヶ崎') >= 0 || s.indexOf('茅ケ崎') >= 0 || s.indexOf('茅が崎') >= 0) return '茅ヶ崎市';
  if (s.indexOf('平塚') >= 0) return '平塚市';
  if (s.indexOf('藤沢') >= 0) return '藤沢市';
  if (s.indexOf('寒川') >= 0) return '寒川町';
  return '';
}

function matchSchoolFromMaster_(rawSchoolName, schools, memberAddress) {
  var trimmed = String(rawSchoolName || '').trim();
  if (!trimmed || !schools || schools.length === 0) return trimmed;
  for (var i = 0; i < schools.length; i++) {
    if (schools[i].name === trimmed) return schools[i].name;
  }
  var normInput = normalizeSchoolKey_(trimmed);
  if (!normInput || normInput.length < 2) return trimmed;
  for (var j = 0; j < schools.length; j++) {
    if (normalizeSchoolKey_(schools[j].name) === normInput) return schools[j].name;
  }
  var cityHint = detectMunicipalityHint_(trimmed) || detectMunicipalityHint_(memberAddress || '');
  var inputKind = detectSchoolKind_(normInput);
  var inputCore = expandSchoolAbbrev_(stripSchoolPrefix_(normInput));
  var inputStem = inputCore.replace(/(小学校|中学校|幼稚園|保育園|保育所|認定こども園|こども園)$/, '');

  function pickBest(cands) {
    if (cands.length === 0) return null;
    if (cands.length === 1) return cands[0].name;
    if (cityHint) {
      var shortCity = cityHint.replace(/[市町]$/, '');
      var filtered = cands.filter(function (c) {
        return c.municipality === cityHint || String(c.address || '').indexOf(shortCity) >= 0 || c.name.indexOf(shortCity) >= 0;
      });
      if (filtered.length >= 1) return filtered[0].name;
    }
    return null;
  }

  var coreMatches = schools.filter(function (s) {
    var sNorm = normalizeSchoolKey_(s.name);
    var sCore = stripSchoolPrefix_(sNorm);
    return sCore === inputCore || sNorm === inputCore;
  });
  var bestCore = pickBest(coreMatches);
  if (bestCore) return bestCore;

  if (inputStem.length >= 2) {
    var stemMatches = schools.filter(function (s) {
      var sNorm = normalizeSchoolKey_(s.name);
      var sKind = detectSchoolKind_(sNorm);
      if (inputKind && sKind && inputKind !== sKind) {
        var bothPre = (inputKind === 'kinder' || inputKind === 'nursery') && (sKind === 'kinder' || sKind === 'nursery');
        if (!bothPre) return false;
      }
      var sCore = stripSchoolPrefix_(sNorm);
      var sStem = sCore.replace(/(小学校|中学校|幼稚園|保育園|保育所|認定こども園|こども園)$/, '');
      if (!sStem) return false;
      return sStem === inputStem || sCore.indexOf(inputCore) >= 0 || sStem.indexOf(inputStem) >= 0;
    });
    var exactStem = stemMatches.filter(function (s) {
      var sStem = stripSchoolPrefix_(normalizeSchoolKey_(s.name)).replace(/(小学校|中学校|幼稚園|保育園|保育所|認定こども園|こども園)$/, '');
      return sStem === inputStem;
    });
    var bestStem = pickBest(exactStem.length > 0 ? exactStem : stemMatches);
    if (bestStem) return bestStem;
  }
  return trimmed;
}

function calculateGrade_(birthDate) {
  var m = String(birthDate || '').trim().match(/(\\d{4})[\\/\\-年](\\d{1,2})[\\/\\-月](\\d{1,2})/);
  if (!m) return '';
  var bYear = Number(m[1]);
  var bMonth = Number(m[2]);
  var bDay = Number(m[3]);
  if (!bYear || bYear < 1900 || bMonth < 1 || bMonth > 12 || bDay < 1 || bDay > 31) return '';
  var nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  var parts = nowStr.split('-');
  var nowYear = Number(parts[0]);
  var nowMonth = Number(parts[1]);
  var currentFY = nowMonth >= 4 ? nowYear : nowYear - 1;
  var birthCohortFY = bMonth > 4 || (bMonth === 4 && bDay >= 2) ? bYear : bYear - 1;
  var age = currentFY - birthCohortFY;
  if (age <= 1) return '0歳児';
  if (age === 2) return '1歳児';
  if (age === 3) return '2歳児';
  if (age === 4) return '年少';
  if (age === 5) return '年中';
  if (age === 6) return '年長';
  if (age >= 7 && age <= 12) return '小学' + (age - 6) + '年';
  if (age >= 13 && age <= 15) return '中学' + (age - 12) + '年';
  if (age >= 16 && age <= 18) return '高校' + (age - 15) + '年';
  return '一般';
}

var MEMBER_SHEET_NAME = '会員名簿';
var MEMBER_SHEET_LEGACY_NAMES = ['シート1', 'Sheet1', 'プロフィール'];
var PAYMENT_SHEET_NAME = '入金一覧';
var PAYMENT_SHEET_LEGACY_NAMES = ['入金返金履歴', '入金履歴'];
var TICKET_SHEET_NAME = '券売一覧';
var TICKET_SHEET_LEGACY_NAMES = ['チケット購入履歴', 'チケット履歴'];
var BOOKING_SHEET_NAME = '予約帳';
var BOOKING_SHEET_LEGACY_NAMES = ['予約表', 'シート1', 'Sheet1', 'スケジュール'];
var SESSION_RECORD_SHEET_NAME = '開室録';
var SESSION_RECORD_SHEET_LEGACY_NAMES = ['開催記録'];

function findSheetByAliases_(ss, desiredTitle, legacyAliases) {
  var sheet = ss.getSheetByName(desiredTitle);
  if (sheet) return sheet;
  var aliases = legacyAliases || [];
  for (var i = 0; i < aliases.length; i++) {
    var alt = ss.getSheetByName(aliases[i]);
    if (alt) return alt;
  }
  var sheets = ss.getSheets();
  return sheets.length > 0 ? sheets[0] : null;
}

function findOptionalSheetByAliases_(ss, desiredTitle, legacyAliases) {
  var sheet = ss.getSheetByName(desiredTitle);
  if (sheet) return sheet;
  var aliases = legacyAliases || [];
  for (var i = 0; i < aliases.length; i++) {
    var alt = ss.getSheetByName(aliases[i]);
    if (alt) return alt;
  }
  return null;
}

function ensureSheet_(ss, desiredTitle, headers, fallbackFirst, legacyAliases) {
  var sheet = ss.getSheetByName(desiredTitle);
  if (sheet) {
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
    return sheet;
  }
  var candidate = null;
  var aliases = legacyAliases || [];
  for (var i = 0; i < aliases.length; i++) {
    var alt = ss.getSheetByName(aliases[i]);
    if (alt) {
      candidate = alt;
      break;
    }
  }
  var sheets = ss.getSheets();
  if (!candidate && fallbackFirst && sheets.length > 0) {
    var first = sheets[0];
    if (first.getLastRow() === 0) {
      candidate = first;
    } else {
      var firstRow = first.getRange(1, 1, 1, Math.max(1, first.getLastColumn())).getDisplayValues()[0];
      if (firstRow.indexOf(headers[0]) >= 0) {
        candidate = first;
      }
    }
  }
  if (candidate) {
    if (candidate.getName() !== desiredTitle) {
      try {
        candidate.setName(desiredTitle);
      } catch (_renameErr) {
        // Keep existing name if rename fails
      }
    }
    if (candidate.getLastRow() === 0) {
      candidate.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
    return candidate;
  }
  sheet = ss.insertSheet(desiredTitle);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  return sheet;
}

function resolveMemberSheet_(ss) {
  return ensureSheet_(ss, MEMBER_SHEET_NAME, HEADERS.PROFILE, true, MEMBER_SHEET_LEGACY_NAMES);
}

function resolveBookingSheet_(ss) {
  return ensureSheet_(ss, BOOKING_SHEET_NAME, HEADERS.SCHEDULE, true, BOOKING_SHEET_LEGACY_NAMES);
}

function resolvePaymentSheet_(ss) {
  return ensureSheet_(ss, PAYMENT_SHEET_NAME, HEADERS.PAYMENT, false, PAYMENT_SHEET_LEGACY_NAMES);
}

function resolveTicketSheet_(ss) {
  return ensureSheet_(ss, TICKET_SHEET_NAME, HEADERS.TICKET, false, TICKET_SHEET_LEGACY_NAMES);
}

function resolveSessionRecordSheet_(ss) {
  return ensureSheet_(
    ss,
    SESSION_RECORD_SHEET_NAME,
    HEADERS.SESSION_RECORD,
    false,
    SESSION_RECORD_SHEET_LEGACY_NAMES,
  );
}

function readDisplayRows_(sheet) {
  if (!sheet || sheet.getLastRow() === 0) return [];
  return sheet.getDataRange().getDisplayValues();
}

function writeAllRows_(sheet, rows) {
  sheet.clearContents();
  if (rows.length === 0) return;
  var maxCols = 0;
  rows.forEach(function (r) {
    if (r.length > maxCols) maxCols = r.length;
  });
  var normalized = rows.map(function (r) {
    var copy = r.slice();
    while (copy.length < maxCols) copy.push('');
    return copy;
  });
  sheet.getRange(1, 1, normalized.length, maxCols).setValues(normalized);
}

function buildHeaderIndexMap_(headerRow) {
  var map = {};
  (headerRow || []).forEach(function (h, i) {
    var key = String(h || '').trim();
    if (key && map[key] === undefined) map[key] = i;
  });
  return map;
}

function rowToMember_(row, index, headerRow) {
  var hMap = headerRow ? buildHeaderIndexMap_(headerRow) : {};
  var hasSplitHeaders = hMap['お子さまの姓'] !== undefined || hMap['お子さまの名'] !== undefined;

  function gByHeader(names, legacyIdx) {
    for (var i = 0; i < names.length; i++) {
      if (hMap[names[i]] !== undefined) {
        return String(row[hMap[names[i]]] || '').trim();
      }
    }
    if (!hasSplitHeaders && legacyIdx >= 0) {
      return String(row[legacyIdx] || '').trim();
    }
    return '';
  }

  var rawChildFull = gByHeader(['お子さまの名前', 'お子様のお名前'], 1);
  var rawChildLast = gByHeader(['お子さまの姓', '姓'], -1);
  var rawChildFirst = gByHeader(['お子さまの名', '名'], -1);
  var rawKanaFull = gByHeader(['ふりがな'], 2);
  var rawKanaLast = gByHeader(['姓ふりがな', 'ふりがな（せい）', 'せい'], -1);
  var rawKanaFirst = gByHeader(['名ふりがな', 'ふりがな（めい）', 'めい'], -1);

  var inferredChild = inferNameSplit_(rawChildFull, rawKanaFull, '');
  var childLastName = rawChildLast || inferredChild.lastName;
  var childFirstName = rawChildFirst || inferredChild.firstName;
  var childName = combineName_(childLastName, childFirstName, rawChildFull);

  var furiganaLast = rawKanaLast || inferredChild.furiganaLast;
  var furiganaFirst = rawKanaFirst || inferredChild.furiganaFirst;
  var furigana = combineName_(furiganaLast, furiganaFirst, rawKanaFull);

  var rawGuardFull = gByHeader(['おうちの方の氏名', '保護者氏名'], 14);
  var rawGuardLast = gByHeader(['おうちの方の姓'], -1);
  var rawGuardFirst = gByHeader(['おうちの方の名'], -1);
  var inferredGuard = inferNameSplit_(rawGuardFull, '', childLastName);
  var guardianLastName = rawGuardLast || inferredGuard.lastName;
  var guardianFirstName = rawGuardFirst || inferredGuard.firstName;
  var guardianName = combineName_(guardianLastName, guardianFirstName, rawGuardFull);

  var birthDate = gByHeader(['生年月日'], 3);
  var storedGrade = gByHeader(['学年'], 7);
  var computedGrade = calculateGrade_(birthDate) || storedGrade;
  var soloRaw = gByHeader(['一人登所'], 33);

  return {
    memberNo: formatMemberNo3Digit_(gByHeader(['会員番号'], 0)) || String(index + 1).padStart(3, '0'),
    childLastName: childLastName,
    childFirstName: childFirstName,
    childName: childName,
    furiganaLast: furiganaLast,
    furiganaFirst: furiganaFirst,
    furigana: furigana,
    birthDate: birthDate,
    gender: normalizeGender_(gByHeader(['性別'], 4)),
    photoFileId: gByHeader(['顔写真'], 5),
    schoolName: gByHeader(['学校名'], 6),
    grade: computedGrade,
    address: gByHeader(['住所'], 8),
    childPhone: normalizePhone_(gByHeader(['お子さんの携帯電話'], 9)),
    likesStrengths: gByHeader(['好きなこと・得意なこと'], 10),
    dislikesCaution: gByHeader(['苦手なこと・気をつけて欲しいこと'], 11),
    healthAllergy: gByHeader(['健康・アレルギーについて'], 12),
    otherNotes: gByHeader(['その他伝達事項'], 13),
    guardianLastName: guardianLastName,
    guardianFirstName: guardianFirstName,
    guardianName: guardianName,
    guardianPhone: normalizePhone_(gByHeader(['おうちの方の連絡先'], 15)),
    email: gByHeader(['メールアドレス'], 16),
    returnMethod: gByHeader(['お子さまの帰宅方法について'], 17),
    pickup1Name: gByHeader(['お迎えに来られる方のお名前①'], 18),
    pickup1Relation: gByHeader(['お迎えに来られる方とお子さまとの続柄①'], 19),
    pickup1Phone: normalizePhone_(gByHeader(['お迎えに来られる方の電話番号①'], 20)),
    pickup2Name: gByHeader(['お迎えに来られる方のお名前②'], 21),
    pickup2Relation: gByHeader(['お迎えに来られる方とお子さまとの続柄②'], 22),
    pickup2Phone: normalizePhone_(gByHeader(['お迎えに来られる方の電話番号②'], 23)),
    snsConsent: gByHeader(['SNS等への写真掲載について'], 24),
    guideCheckedDate: gByHeader(['利用手引きの確認'], 25),
    guideApprovedDate: gByHeader(['利用手引きの理解と承認'], 26),
    firstAttendanceDate: gByHeader(['初回参加日'], 27),
    initialFormSubmittedDate: formatDateTimeJst_(gByHeader(['初回登録フォーム提出有無'], 28)),
    firstBookingDate: gByHeader(['初回日予約'], 29),
    initialFeePaidDate: gByHeader(['保険料／初回利用料払い込み'], 30),
    insuranceRegisteredDate: gByHeader(['保険登録'], 31),
    lineId: gByHeader(['LINE ID'], 32),
    soloAttendance: soloRaw.toLowerCase() === 'true' || soloRaw === 'はい' || soloRaw === '○',
    insuranceNotes: gByHeader(['保険備考'], 34),
    staffMemo: gByHeader(['メモ', '管理メモ'], 35),
    familyMemberNos: parseStringList_(gByHeader(['家族', '家族会員'], -1))
      .map(function (v) {
        return formatMemberNo3Digit_(v);
      })
      .filter(Boolean),
    storedPassword: gByHeader(['パスワード', 'PW', 'Password'], -1),
    hasPassword: Boolean(gByHeader(['パスワード', 'PW', 'Password'], -1)),
    sortOrder: Number(gByHeader(['表示順'], 36)) || index + 1,
    deleted: parseBoolFlag_(gByHeader(['削除フラグ', '削除'], -1)),
  };
}

function memberToPublic_(m) {
  var copy = Object.assign({}, m);
  copy.hasPassword = Boolean(copy.storedPassword || copy.hasPassword);
  delete copy.storedPassword;
  return copy;
}

function memberToRow_(m) {
  var guardianName = combineName_(m.guardianLastName, m.guardianFirstName, m.guardianName);
  var grade = calculateGrade_(m.birthDate) || m.grade || '';
  return [
    toSheetMemberNoCell_(m.memberNo || ''),
    m.childLastName || '',
    m.childFirstName || '',
    m.furiganaLast || '',
    m.furiganaFirst || '',
    m.birthDate || '',
    normalizeGender_(m.gender || ''),
    m.photoFileId || '',
    m.schoolName || '',
    grade,
    m.address || '',
    sheetPhoneCell_(m.childPhone || ''),
    m.likesStrengths || '',
    m.dislikesCaution || '',
    m.healthAllergy || '',
    m.otherNotes || '',
    m.guardianLastName || '',
    m.guardianFirstName || '',
    guardianName,
    sheetPhoneCell_(m.guardianPhone || ''),
    m.email || '',
    m.returnMethod || '',
    m.pickup1Name || '',
    m.pickup1Relation || '',
    sheetPhoneCell_(m.pickup1Phone || ''),
    m.pickup2Name || '',
    m.pickup2Relation || '',
    sheetPhoneCell_(m.pickup2Phone || ''),
    m.snsConsent || '',
    m.guideCheckedDate || '',
    m.guideApprovedDate || '',
    m.firstAttendanceDate || '',
    formatDateTimeJst_(m.initialFormSubmittedDate || ''),
    m.firstBookingDate || '',
    m.initialFeePaidDate || '',
    m.insuranceRegisteredDate || '',
    m.lineId || '',
    m.soloAttendance ? 'TRUE' : 'FALSE',
    m.insuranceNotes || '',
    m.staffMemo || '',
    toSheetMemberNoListCell_(m.familyMemberNos),
    m.storedPassword || '',
    m.sortOrder || 1,
    m.deleted ? 'TRUE' : 'FALSE',
  ];
}

function parseStringList_(raw) {
  var list = [];
  var seen = {};
  if (Array.isArray(raw)) {
    raw.forEach(function (v) {
      var s = String(v || '').trim();
      if (s && !seen[s]) {
        seen[s] = true;
        list.push(s);
      }
    });
    return list;
  }
  var str = String(raw || '').trim();
  if (!str) return [];
  str.split(/[,、，\\n]+/).forEach(function (part) {
    var s = part.trim();
    if (s && !seen[s]) {
      seen[s] = true;
      list.push(s);
    }
  });
  return list;
}

function normalizeMemberNoMatch_(a, b) {
  var na = normalizeHalfWidthId_(String(a == null ? '' : a).replace(/^'+/, '')).toUpperCase();
  var nb = normalizeHalfWidthId_(String(b == null ? '' : b).replace(/^'+/, '')).toUpperCase();
  if (!na || !nb) return false;
  if (na === nb) return true;
  var da = na.replace(/^(?:AT|MEM|M)-?/i, '');
  var db = nb.replace(/^(?:AT|MEM|M)-?/i, '');
  if (/^\\d+$/.test(da) && /^\\d+$/.test(db)) {
    return Number(da) === Number(db);
  }
  return false;
}

function syncReciprocalFamilyLinks_(list, targetMemberNo, prevFamilyNos, nextFamilyNos) {
  var cleanNext = parseStringList_(nextFamilyNos).filter(function (no) {
    return !normalizeMemberNoMatch_(no, targetMemberNo);
  });
  var cleanPrev = parseStringList_(prevFamilyNos).filter(function (no) {
    return !normalizeMemberNoMatch_(no, targetMemberNo);
  });

  cleanNext.forEach(function (linkedNo) {
    for (var i = 0; i < list.length; i++) {
      if (
        normalizeMemberNoMatch_(linkedNo, list[i].memberNo) &&
        !normalizeMemberNoMatch_(list[i].memberNo, targetMemberNo)
      ) {
        var cur = parseStringList_(list[i].familyMemberNos);
        var exists = cur.some(function (x) {
          return normalizeMemberNoMatch_(x, targetMemberNo);
        });
        if (!exists) {
          list[i].familyMemberNos = cur.concat([targetMemberNo]);
        }
        break;
      }
    }
  });

  cleanPrev.forEach(function (oldNo) {
    var stillLinked = cleanNext.some(function (x) {
      return normalizeMemberNoMatch_(x, oldNo);
    });
    if (stillLinked) return;
    for (var j = 0; j < list.length; j++) {
      if (
        normalizeMemberNoMatch_(oldNo, list[j].memberNo) &&
        !normalizeMemberNoMatch_(list[j].memberNo, targetMemberNo)
      ) {
        list[j].familyMemberNos = parseStringList_(list[j].familyMemberNos).filter(function (x) {
          return !normalizeMemberNoMatch_(x, targetMemberNo);
        });
        break;
      }
    }
  });
}

function parseStaffRowsInternal_(allRows) {
  if (!allRows || allRows.length <= 1) return [];
  var stHMap = buildHeaderIndexMap_(allRows[0] || HEADERS.STAFF);
  var hasMemberNosCol = stHMap['スタッフ会員'] !== undefined || stHMap['会員番号'] !== undefined;
  function pickSt(r, names, idxFallback) {
    for (var k = 0; k < names.length; k++) {
      if (stHMap[names[k]] !== undefined) return String(r[stHMap[names[k]]] || '').trim();
    }
    return idxFallback >= 0 ? String(r[idxFallback] || '').trim() : '';
  }
  return allRows
    .slice(1)
    .filter(function (r) {
      return r.some(function (c) {
        return String(c || '').trim() !== '';
      });
    })
    .map(function (r, i) {
      return {
        staffId: pickSt(r, ['スタッフID', 'スタッフ番号', 'ID'], 0) || 'STF-' + (i + 1),
        role: pickSt(r, ['スタッフ区分', '区分', '権限'], 1) === 'アシスタント' ? 'アシスタント' : '先生',
        storedPassword: pickSt(r, ['パスワード', 'PW', 'Password'], 2),
        name: pickSt(r, ['名前', '氏名', 'スタッフ名'], 3),
        thumbnailFileId: pickSt(r, ['サムネイル'], 4),
        memberNos: parseStringList_(pickSt(r, ['スタッフ会員', '会員番号'], hasMemberNosCol ? 5 : -1))
          .map(function (v) {
            return formatMemberNo3Digit_(v);
          })
          .filter(Boolean),
        sortOrder: Number(pickSt(r, ['表示順'], hasMemberNosCol ? 6 : 5)) || i + 1,
        deleted: parseBoolFlag_(pickSt(r, ['削除フラグ', '削除'], hasMemberNosCol ? 7 : 6)),
      };
    });
}

function staffInternalToRow_(s) {
  return [
    s.staffId || '',
    s.role === 'アシスタント' ? 'アシスタント' : '先生',
    s.storedPassword || '',
    s.name || '',
    s.thumbnailFileId || '',
    toSheetMemberNoListCell_(s.memberNos),
    s.sortOrder || 1,
    s.deleted ? 'TRUE' : 'FALSE',
  ];
}

function readSchoolsFromMaster_(masterSs) {
  var sheet = masterSs.getSheetByName('学校');
  if (!sheet) return [];
  var rows = readDisplayRows_(sheet);
  if (rows.length <= 1) return [];
  var dataRows = rows.slice(1).filter(function (r) {
    return r.some(function (c) {
      return String(c || '').trim() !== '';
    });
  });

  var hMap = buildHeaderIndexMap_(rows[0] || HEADERS.SCHOOL);
  var hasShortCol = hMap['呼称'] !== undefined || hMap['略称'] !== undefined;
  function pickCol(r, names, fallbackIdx) {
    for (var i = 0; i < names.length; i++) {
      if (hMap[names[i]] !== undefined) return String(r[hMap[names[i]]] || '').trim();
    }
    if (fallbackIdx < 0) return '';
    return String(r[fallbackIdx] || '').trim();
  }

  return dataRows
    .map(function (r) {
      var name = pickCol(r, ['学校・園名', '学校名', '名前', '名称'], 0);
      var rawShort = pickCol(r, ['呼称', '略称'], hasShortCol ? 1 : -1);
      return {
        name: name,
        shortName: rawShort || deriveSchoolShortName_(name),
        address: pickCol(r, ['住所', '所在地'], hasShortCol ? 2 : 1),
        phone: normalizePhone_(pickCol(r, ['電話番号', '連絡先', 'TEL'], hasShortCol ? 3 : 2)),
        category: pickCol(r, ['種別', '区分'], hasShortCol ? 4 : 3),
        municipality: pickCol(r, ['自治体', '市区町村'], hasShortCol ? 5 : 4),
        deleted: parseBoolFlag_(pickCol(r, ['削除フラグ', '削除'], -1)),
      };
    })
    .filter(function (s) {
      return Boolean(s.name);
    });
}

function schoolToRow_(s) {
  var name = String(s.name || '').trim();
  return [
    name,
    String(s.shortName || '').trim() || deriveSchoolShortName_(name),
    String(s.address || '').trim(),
    sheetPhoneCell_(s.phone || ''),
    String(s.category || '').trim(),
    String(s.municipality || '').trim(),
    s.deleted ? 'TRUE' : 'FALSE',
  ];
}

function apiAddSchool_(data) {
  var name = String(data.name || '').trim();
  if (!name) return { ok: false, status: 400, error: '学校・園名を入力してください' };
  var shortName = String(data.shortName || '').trim() || deriveSchoolShortName_(name);
  var address = String(data.address || '').trim();
  var phone = normalizePhone_(data.phone || '');
  var category = String(data.category || '').trim();
  var municipality = String(data.municipality || '').trim();

  var ss = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
  var sheet = ensureSheet_(ss, '学校', HEADERS.SCHOOL, false);
  var existing = readSchoolsFromMaster_(ss);
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].name === name) {
      return { ok: true, added: false, school: existing[i] };
    }
  }
  var record = {
    name: name,
    shortName: shortName,
    address: address,
    phone: phone,
    category: category,
    municipality: municipality,
    deleted: false,
  };
  existing.push(record);
  writeAllRows_(sheet, [HEADERS.SCHOOL].concat(existing.map(schoolToRow_)));
  writeLog(data.actor || 'スタッフ', 'マスタ(学校)', '学校追加', name + ' (' + shortName + ')');
  return {
    ok: true,
    added: true,
    school: record,
  };
}

function parseTicketMasterRows_(rows) {
  if (!rows || rows.length <= 1) return [];
  var hMap = buildHeaderIndexMap_(rows[0] || HEADERS.TICKET_MASTER);
  function pick(r, names, idxFallback) {
    for (var i = 0; i < names.length; i++) {
      if (hMap[names[i]] !== undefined) return String(r[hMap[names[i]]] || '').trim();
    }
    return idxFallback >= 0 ? String(r[idxFallback] || '').trim() : '';
  }
  return rows
    .slice(1)
    .filter(function (r) {
      return r.some(function (c) {
        return String(c || '').trim() !== '';
      });
    })
    .map(function (r) {
      var name = pick(r, ['チケット名', 'チケット種別', '名称'], 0);
      var availableSlots = pick(r, ['利用可能時間枠', '時間枠'], 1);
      var rawCountStr = pick(r, ['使用可能回数', '回数'], 2);
      var rawPrice = pick(r, ['価格', '金額', '料金'], 4);
      var defaultMatch = null;
      for (var d = 0; d < DEFAULT_TICKET_MASTERS.length; d++) {
        if (DEFAULT_TICKET_MASTERS[d].name === name) {
          defaultMatch = DEFAULT_TICKET_MASTERS[d];
          break;
        }
      }
      var parsedCount = rawCountStr !== '' ? Number(rawCountStr) : NaN;
      var usableCount =
        isFinite(parsedCount) && parsedCount >= 0
          ? Math.floor(parsedCount)
          : defaultMatch
            ? defaultMatch.usableCount
            : 1;
      var price = rawPrice !== '' ? Number(rawPrice.replace(/[^\\d.-]/g, '')) || 0 : defaultMatch ? defaultMatch.price : 0;
      return {
        name: name,
        availableSlots: availableSlots || (defaultMatch ? defaultMatch.availableSlots : 'クラス１（15:00-16:15）のみ'),
        usableCount: usableCount,
        validityRule: pick(r, ['有効期限', '有効期間'], 3) || (defaultMatch ? defaultMatch.validityRule : ''),
        price: Math.max(0, price),
        deleted: parseBoolFlag_(pick(r, ['削除フラグ', '削除'], 5)),
      };
    })
    .filter(function (t) {
      return Boolean(t.name);
    });
}

function ticketMasterToRow_(t) {
  var cnt = Number(t.usableCount);
  return [
    String(t.name || '').trim(),
    String(t.availableSlots || '').trim(),
    isFinite(cnt) && cnt >= 0 ? Math.floor(cnt) : 0,
    String(t.validityRule || '').trim(),
    Math.max(0, Number(t.price) || 0),
    t.deleted ? 'TRUE' : 'FALSE',
  ];
}

function isLegacyDefaultTicketMasters_(list) {
  if (!list || list.length === 0) return false;
  var legacyNames = {
    '初回チケット': true,
    '単日チケット': true,
    '短日チケット': true,
    '5回チケット': true,
    '10回チケット': true,
    'スタッフ専用チケット': true,
  };
  for (var i = 0; i < list.length; i++) {
    if (!legacyNames[String(list[i].name || '').trim()]) return false;
  }
  return true;
}

function readTicketMastersFromMaster_(masterSs) {
  var sheet = masterSs.getSheetByName('チケット') || masterSs.getSheetByName('チケットマスタ');
  if (!sheet) {
    sheet = ensureSheet_(masterSs, 'チケット', HEADERS.TICKET_MASTER, false);
    var seeded = DEFAULT_TICKET_MASTERS.map(function (t) {
      return Object.assign({}, t);
    });
    writeAllRows_(sheet, [HEADERS.TICKET_MASTER].concat(seeded.map(ticketMasterToRow_)));
    return seeded;
  }
  var parsed = parseTicketMasterRows_(readDisplayRows_(sheet));
  if (parsed.length === 0 || isLegacyDefaultTicketMasters_(parsed)) {
    var seeded2 = DEFAULT_TICKET_MASTERS.map(function (t) {
      return Object.assign({}, t);
    });
    writeAllRows_(sheet, [HEADERS.TICKET_MASTER].concat(seeded2.map(ticketMasterToRow_)));
    return seeded2;
  }
  return parsed;
}

function apiSaveTicketMaster_(data) {
  var tm = data.ticketMaster || data;
  var name = String(tm.name || '').trim();
  if (!name) return { ok: false, status: 400, error: 'チケット名を入力してください' };
  var previousName = String(data.originalName || data.previousName || '').trim();
  var ss = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
  var sheet = ensureSheet_(ss, 'チケット', HEADERS.TICKET_MASTER, false);
  var list = readTicketMastersFromMaster_(ss);
  var lookupName = previousName || name;
  var existingIdx = -1;
  for (var i = 0; i < list.length; i++) {
    if (list[i].name === lookupName) {
      existingIdx = i;
      break;
    }
  }
  if (previousName && previousName !== name) {
    for (var j = 0; j < list.length; j++) {
      if (j !== existingIdx && list[j].name === name) {
        return { ok: false, status: 409, error: '同じチケット名が既に存在します' };
      }
    }
  }
  var rawCnt = Number(tm.usableCount);
  var record = {
    name: name,
    availableSlots:
      String(tm.availableSlots || '').trim() || 'クラス１（15:00-16:15）のみ',
    usableCount: isFinite(rawCnt) && rawCnt >= 0 ? Math.floor(rawCnt) : 0,
    validityRule: String(tm.validityRule || '').trim(),
    price: Math.max(0, Number(tm.price) || 0),
    deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : false,
  };
  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    list.push(record);
  }
  writeAllRows_(sheet, [HEADERS.TICKET_MASTER].concat(list.map(ticketMasterToRow_)));
  writeLog(
    data.actor || 'スタッフ',
    'マスタ(チケット)',
    existingIdx >= 0 ? 'チケットマスタ更新' : 'チケットマスタ追加',
    record.name + ' (' + record.usableCount + '回 / ' + record.validityRule + ' / ¥' + record.price + ')',
  );
  return { ok: true, ticketMaster: record };
}

var FULL_TO_HALF_KANA_MAP_ = {
  'ガ': 'ｶﾞ', 'ギ': 'ｷﾞ', 'グ': 'ｸﾞ', 'ゲ': 'ｹﾞ', 'ゴ': 'ｺﾞ',
  'ザ': 'ｻﾞ', 'ジ': 'ｼﾞ', 'ズ': 'ｽﾞ', 'ゼ': 'ｾﾞ', 'ゾ': 'ｿﾞ',
  'ダ': 'ﾀﾞ', 'ヂ': 'ﾁﾞ', 'ヅ': 'ﾂﾞ', 'デ': 'ﾃﾞ', 'ド': 'ﾄﾞ',
  'バ': 'ﾊﾞ', 'ビ': 'ﾋﾞ', 'ブ': 'ﾌﾞ', 'ベ': 'ﾍﾞ', 'ボ': 'ﾎﾞ',
  'パ': 'ﾊﾟ', 'ピ': 'ﾋﾟ', 'プ': 'ﾌﾟ', 'ペ': 'ﾍﾟ', 'ポ': 'ﾎﾟ',
  'ヴ': 'ｳﾞ', 'ヷ': 'ﾜﾞ', 'ヺ': 'ｦﾞ',
  'ア': 'ｱ', 'イ': 'ｲ', 'ウ': 'ｳ', 'エ': 'ｴ', 'オ': 'ｵ',
  'カ': 'ｶ', 'キ': 'ｷ', 'ク': 'ｸ', 'ケ': 'ｹ', 'コ': 'ｺ',
  'サ': 'ｻ', 'シ': 'ｼ', 'ス': 'ｽ', 'セ': 'ｾ', 'ソ': 'ｿ',
  'タ': 'ﾀ', 'チ': 'ﾁ', 'ツ': 'ﾂ', 'テ': 'ﾃ', 'ト': 'ﾄ',
  'ナ': 'ﾅ', 'ニ': 'ﾆ', 'ヌ': 'ﾇ', 'ネ': 'ﾈ', 'ノ': 'ﾉ',
  'ハ': 'ﾊ', 'ヒ': 'ﾋ', 'フ': 'ﾌ', 'ヘ': 'ﾍ', 'ホ': 'ﾎ',
  'マ': 'ﾏ', 'ミ': 'ﾐ', 'ム': 'ﾑ', 'メ': 'ﾒ', 'モ': 'ﾓ',
  'ヤ': 'ﾔ', 'ユ': 'ﾕ', 'ヨ': 'ﾖ',
  'ラ': 'ﾗ', 'リ': 'ﾘ', 'ル': 'ﾙ', 'レ': 'ﾚ', 'ロ': 'ﾛ',
  'ワ': 'ﾜ', 'ヲ': 'ｦ', 'ン': 'ﾝ',
  'ァ': 'ｧ', 'ィ': 'ｨ', 'ゥ': 'ｩ', 'ェ': 'ｪ', 'ォ': 'ｫ',
  'ッ': 'ｯ', 'ャ': 'ｬ', 'ュ': 'ｭ', 'ョ': 'ｮ',
  '。': '｡', '「': '｢', '」': '｣', '、': '､', '・': '･', 'ー': 'ｰ', '゛': 'ﾞ', '゜': 'ﾟ',
};

function normalizePaymentMethod_(raw) {
  var s = String(raw || '').trim();
  if (!s) return '';
  if (s.indexOf('現金') >= 0) return '現金';
  if (s.indexOf('振込') >= 0 || s.indexOf('銀行') >= 0 || s.indexOf('口座') >= 0) return '銀行振込';
  return '';
}

function toHalfWidthKatakana_(raw) {
  var s = String(raw || '').trim();
  if (!s) return '';
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    var code = s.charCodeAt(i);
    var kanaChar = code >= 0x3041 && code <= 0x3096 ? String.fromCharCode(code + 0x60) : ch;
    if (FULL_TO_HALF_KANA_MAP_[kanaChar]) {
      out += FULL_TO_HALF_KANA_MAP_[kanaChar];
    } else if (kanaChar === '　') {
      out += ' ';
    } else if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0).toUpperCase();
    } else if (code >= 0x61 && code <= 0x7a) {
      out += kanaChar.toUpperCase();
    } else {
      out += kanaChar;
    }
  }
  return out.replace(/\\s+/g, ' ').trim();
}

function parsePaymentRows_(rows) {
  if (!rows || rows.length <= 1) return [];
  var hMap = buildHeaderIndexMap_(rows[0] || HEADERS.PAYMENT);
  var hasMethodOrPayerCol =
    hMap['入金区分'] !== undefined ||
    hMap['振込名'] !== undefined ||
    hMap['振込名（半角カタカナ）'] !== undefined;
  function pick(r, names, idxFallback) {
    for (var i = 0; i < names.length; i++) {
      if (hMap[names[i]] !== undefined) return String(r[hMap[names[i]]] || '').trim();
    }
    return idxFallback >= 0 ? String(r[idxFallback] || '').trim() : '';
  }
  return rows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, i) {
      return {
        recordId: pick(r, ['記録ID', 'ID'], 0) || 'PAY-' + (i + 1),
        memberNo: formatMemberNo3Digit_(pick(r, ['会員番号'], 1)),
        date: pick(r, ['日付'], 2),
        type: pick(r, ['入金返金区分', '区分'], 3) === '返金' ? '返金' : '入金',
        paymentMethod: normalizePaymentMethod_(pick(r, ['入金区分', '支払方法', '決済方法'], hasMethodOrPayerCol ? 4 : -1)),
        payerName: toHalfWidthKatakana_(pick(r, ['振込名', '振込名（半角カタカナ）', '振込名義'], hasMethodOrPayerCol ? 5 : -1)),
        amount: Number(pick(r, ['金額'], hasMethodOrPayerCol ? 6 : 4)) || 0,
        memo: pick(r, ['メモ'], hasMethodOrPayerCol ? 7 : 5),
        deleted: parseBoolFlag_(pick(r, ['削除フラグ', '削除'], hasMethodOrPayerCol ? 8 : 6)),
      };
    });
}

function paymentToRow_(p) {
  return [
    p.recordId || '',
    toSheetMemberNoCell_(p.memberNo || ''),
    p.date || '',
    p.type === '返金' ? '返金' : '入金',
    normalizePaymentMethod_(p.paymentMethod),
    toHalfWidthKatakana_(p.payerName),
    Number(p.amount) || 0,
    p.memo || '',
    p.deleted ? 'TRUE' : 'FALSE',
  ];
}

function parseTicketRows_(rows) {
  if (!rows || rows.length <= 1) return [];
  var hMap = buildHeaderIndexMap_(rows[0] || HEADERS.TICKET);
  var hasPriceCol = hMap['金額'] !== undefined || hMap['価格'] !== undefined;
  function pick(r, names, idxFallback) {
    for (var i = 0; i < names.length; i++) {
      if (hMap[names[i]] !== undefined) return String(r[hMap[names[i]]] || '').trim();
    }
    return idxFallback >= 0 ? String(r[idxFallback] || '').trim() : '';
  }
  return rows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, i) {
      var rawPrice = pick(r, ['金額', '価格'], hasPriceCol ? 6 : -1);
      var parsedPrice = rawPrice !== '' ? Number(rawPrice.replace(/[^\\d.-]/g, '')) : 0;
      return {
        ticketId: pick(r, ['チケットID', 'ID'], 0) || 'TKT-' + (i + 1),
        memberNo: formatMemberNo3Digit_(pick(r, ['会員番号'], 1)),
        ticketType: pick(r, ['チケット種別', '種別'], 2) || '単日チケット',
        expiresAt: pick(r, ['有効期限'], 3),
        remainingCount: Number(pick(r, ['残り回数'], 4)) || 0,
        usedDates: splitMulti_(pick(r, ['使用日'], 5)),
        price: isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 0,
        memo: pick(r, ['メモ'], hasPriceCol ? 7 : 6),
        deleted: parseBoolFlag_(pick(r, ['削除フラグ', '削除'], hasPriceCol ? 8 : 7)),
      };
    });
}

function ticketToRow_(t) {
  return [
    t.ticketId || '',
    toSheetMemberNoCell_(t.memberNo || ''),
    t.ticketType || '単日チケット',
    t.expiresAt || '',
    Number(t.remainingCount != null ? t.remainingCount : 0),
    (t.usedDates || []).join(', '),
    Math.max(0, Number(t.price != null ? t.price : 0) || 0),
    t.memo || '',
    t.deleted ? 'TRUE' : 'FALSE',
  ];
}

function parseAttendanceRows_(rows) {
  if (!rows || rows.length <= 1) return [];
  var hMap = buildHeaderIndexMap_(rows[0] || HEADERS.ATTENDANCE);
  function pick(r, names, idxFallback) {
    for (var i = 0; i < names.length; i++) {
      if (hMap[names[i]] !== undefined) return String(r[hMap[names[i]]] || '').trim();
    }
    return idxFallback >= 0 ? String(r[idxFallback] || '').trim() : '';
  }
  return rows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, i) {
      return {
        attendanceId: pick(r, ['参加ID', 'ID'], 0) || 'ATT-' + (i + 1),
        memberNo: formatMemberNo3Digit_(pick(r, ['会員番号'], 1)),
        date: pick(r, ['参加日', '日付'], 2),
        participantName: pick(r, ['参加者名'], 3),
        memo: pick(r, ['メモ'], 4),
        deleted: parseBoolFlag_(pick(r, ['削除フラグ', '削除'], 5)),
      };
    });
}

function attendanceToRow_(a) {
  return [
    a.attendanceId || '',
    toSheetMemberNoCell_(a.memberNo || ''),
    a.date || '',
    a.participantName || '',
    a.memo || '',
    a.deleted ? 'TRUE' : 'FALSE',
  ];
}

function rowToSchedule_(row, index, headerRow) {
  var hMap = buildHeaderIndexMap_(headerRow || HEADERS.SCHEDULE);
  var hasAnnouncementCol = hMap['告知文'] !== undefined || hMap['告知リンクURL'] !== undefined;
  function pick(names, idxFallback) {
    for (var i = 0; i < names.length; i++) {
      if (hMap[names[i]] !== undefined) return String(row[hMap[names[i]]] || '').trim();
    }
    return idxFallback >= 0 ? String(row[idxFallback] || '').trim() : '';
  }
  return {
    scheduleId: pick(['スケジュールID', 'ID'], 0) || 'SCH-' + (index + 1),
    date: pick(['日時', '日付'], 1),
    time: pick(['時間'], 2),
    capacity: Number(pick(['参加枠'], 3)) || 0,
    waitlistCapacity: Number(pick(['待機枠'], 4)) || 0,
    participants: splitMulti_(pick(['参加者氏名'], 5)),
    waitlist: splitMulti_(pick(['待機者氏名'], 6)),
    staffNames: splitMulti_(pick(['スタッフ氏名'], 7)),
    mediaFileIds: splitMulti_(pick(['メディア'], 8)),
    announcementText: pick(['告知文'], hasAnnouncementCol ? 9 : -1),
    announcementUrl: pick(['告知リンクURL', '告知URL'], hasAnnouncementCol ? 10 : -1),
    memo: pick(['メモ'], hasAnnouncementCol ? 11 : 9),
    calendarEventId: pick(['カレンダーID'], hasAnnouncementCol ? 12 : 10),
    sortOrder: Number(pick(['表示順'], hasAnnouncementCol ? 13 : 11)) || index + 1,
    deleted: parseBoolFlag_(pick(['削除フラグ', '削除'], hasAnnouncementCol ? 14 : 12)),
  };
}

function scheduleToRow_(s) {
  return [
    s.scheduleId || '',
    s.date || '',
    s.time || '',
    Number(s.capacity) || 0,
    Number(s.waitlistCapacity) || 0,
    (s.participants || []).join(', '),
    (s.waitlist || []).join(', '),
    (s.staffNames || []).join(', '),
    (s.mediaFileIds || []).join(', '),
    s.announcementText || '',
    s.announcementUrl || '',
    s.memo || '',
    s.calendarEventId || '',
    s.sortOrder || 1,
    s.deleted ? 'TRUE' : 'FALSE',
  ];
}

function rowToSessionRecord_(row, index, headerRow) {
  var hMap = buildHeaderIndexMap_(headerRow || HEADERS.SESSION_RECORD);
  function pick(names, idxFallback) {
    for (var i = 0; i < names.length; i++) {
      if (hMap[names[i]] !== undefined) return String(row[hMap[names[i]]] || '').trim();
    }
    return idxFallback >= 0 ? String(row[idxFallback] || '').trim() : '';
  }
  return {
    recordId: pick(['記録ID', 'ID'], 0) || 'REC-' + (index + 1),
    scheduleId: pick(['スケジュールID'], 1),
    date: pick(['日時', '日付'], 2),
    time: pick(['時間'], 3),
    participants: splitMulti_(pick(['参加者氏名'], 4)),
    staffNames: splitMulti_(pick(['スタッフ氏名'], 5)),
    mediaFileIds: splitMulti_(pick(['メディア'], 6)),
    memo: pick(['メモ'], 7),
    deleted: parseBoolFlag_(pick(['削除フラグ', '削除'], 8)),
  };
}

function sessionRecordToRow_(r) {
  return [
    r.recordId || '',
    r.scheduleId || '',
    r.date || '',
    r.time || '',
    (r.participants || []).join(', '),
    (r.staffNames || []).join(', '),
    (r.mediaFileIds || []).join(', '),
    r.memo || '',
    r.deleted ? 'TRUE' : 'FALSE',
  ];
}

/**
 * 初期トリガー登録 (初回のみ手動実行)
 */
function setupTriggers() {
  var existing = ScriptApp.getProjectTriggers();
  existing.forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });

  try {
    ScriptApp.newTrigger('onInitialFormSubmit')
      .forForm(CONFIG.FORM_ID)
      .onFormSubmit()
      .create();
  } catch (err) {
    Logger.log('Form trigger skipped: ' + err);
  }

  ScriptApp.newTrigger('syncFreeeDepositsHourly')
    .timeBased()
    .everyHours(1)
    .create();

  writeLog('GAS', 'システム', 'トリガー設定', 'フォーム送信・1時間毎freee同期トリガーを登録しました');
}

/**
 * アプリ向けメインAPI & 公式LINE Webhook (doPost)
 */
function doPost(e) {
  try {
    var raw = e && e.postData ? e.postData.contents : '{}';
    var payload = JSON.parse(raw || '{}');

    if (payload && payload.action) {
      var expectedSecret = PropertiesService.getScriptProperties().getProperty('GAS_API_SECRET');
      if (expectedSecret && payload.secret !== expectedSecret) {
        return jsonOut_({ ok: false, error: 'GAS_API_SECRETが一致しません' });
      }
      return handleAppAction_(payload.action, payload.data || {});
    }

    handleLineWebhook_(payload);
    return jsonOut_({ ok: true });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function handleAppAction_(action, data) {
  switch (action) {
    case 'snapshot':
      return jsonOut_(apiGetSnapshot_());
    case 'saveMember':
      return jsonOut_(apiSaveMember_(data));
    case 'reorderMembers':
      return jsonOut_(apiReorderMembers_(data));
    case 'addPayment':
    case 'savePayment':
      return jsonOut_(apiSavePayment_(data));
    case 'addTicket':
    case 'saveTicket':
      return jsonOut_(apiSaveTicket_(data));
    case 'addAttendance':
    case 'saveAttendance':
      return jsonOut_(apiSaveAttendance_(data));
    case 'setDeletedFlag':
      return jsonOut_(apiSetDeletedFlag_(data));
    case 'saveStaff':
      return jsonOut_(apiSaveStaff_(data));
    case 'reorderStaff':
      return jsonOut_(apiReorderStaff_(data));
    case 'getStaffAuthRow':
      return jsonOut_(apiGetStaffAuthRow_(data));
    case 'lookupAccount':
      return jsonOut_(apiLookupAccount_(data));
    case 'addSchool':
      return jsonOut_(apiAddSchool_(data));
    case 'saveTicketMaster':
      return jsonOut_(apiSaveTicketMaster_(data));
    case 'saveSchedule':
      return jsonOut_(apiSaveSchedule_(data));
    case 'saveSessionRecord':
      return jsonOut_(apiSaveSessionRecord_(data));
    case 'reorderSchedules':
      return jsonOut_(apiReorderSchedules_(data));
    case 'reserveSchedule':
      return jsonOut_(apiReserveSchedule_(data));
    case 'calendarEvents':
      return jsonOut_(apiGetCalendarEvents_());
    case 'previewForms':
      return jsonOut_(apiPreviewForms_());
    case 'syncForms':
      return jsonOut_(apiSyncForms_(data));
    case 'driveList':
      return jsonOut_(apiDriveList_(data));
    case 'driveUpload':
      return jsonOut_(apiDriveUpload_(data));
    case 'driveUpdateTags':
      return jsonOut_(apiDriveUpdateTags_(data));
    case 'driveGetFile':
      return jsonOut_(apiDriveGetFile_(data));
    case 'previewFreee':
      return jsonOut_(apiPreviewFreeeDeposits_());
    case 'importFreee':
      return jsonOut_(apiImportFreeeDeposits_(data));
    case 'syncFreee':
      return jsonOut_(syncFreeeDepositsHourly());
    default:
      return jsonOut_({ ok: false, error: '未対応のアクションです: ' + action });
  }
}

function apiGetSnapshot_() {
  var warnings = [];
  var members = [];
  var payments = [];
  var tickets = [];
  var attendances = [];
  var staff = [];
  var schools = [];
  var ticketMasters = [];
  var schedules = [];
  var sessionRecords = [];
  var logs = [];

  try {
    var masterSs = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
    var stSheet =
      masterSs.getSheetByName('スタッフ') ||
      masterSs.getSheetByName('スタッフマスタ') ||
      masterSs.getSheetByName('スタッフ一覧');
    if (stSheet) {
      var stAll = readDisplayRows_(stSheet);
      var stHMap = buildHeaderIndexMap_(stAll[0] || HEADERS.STAFF);
      var stMemberNoCol = stHMap['スタッフ会員'] !== undefined ? stHMap['スタッフ会員'] : stHMap['会員番号'];
      var stNeedsMigrate = false;
      if (stMemberNoCol !== undefined) {
        for (var si = 1; si < stAll.length; si++) {
          var rawStNos = parseStringList_(stAll[si][stMemberNoCol]);
          for (var sj = 0; sj < rawStNos.length; sj++) {
            if (rawStNos[sj] !== formatMemberNo3Digit_(rawStNos[sj])) {
              stNeedsMigrate = true;
              break;
            }
          }
          if (stNeedsMigrate) break;
        }
      }
      var staffInternal = parseStaffRowsInternal_(stAll);
      if (stNeedsMigrate && staffInternal.length > 0) {
        try {
          writeAllRows_(stSheet, [HEADERS.STAFF].concat(staffInternal.map(staffInternalToRow_)));
        } catch (stMigErr) {
          Logger.log('Staff memberNo migration skipped: ' + stMigErr);
        }
      }
      staff = staffInternal
        .map(function (st) {
          return {
            staffId: st.staffId,
            role: st.role,
            name: st.name,
            thumbnailFileId: st.thumbnailFileId,
            memberNos: st.memberNos,
            sortOrder: st.sortOrder,
            hasPassword: Boolean(st.storedPassword),
            deleted: st.deleted,
          };
        })
        .sort(function (a, b) {
          return a.sortOrder - b.sortOrder;
        });
    }

    schools = readSchoolsFromMaster_(masterSs);
    ticketMasters = readTicketMastersFromMaster_(masterSs);
  } catch (err) {
    warnings.push('マスタ（スタッフ・学校・チケット）の読み込みに失敗しました: ' + err.message);
  }

  try {
    var mSs = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
    var profileSheet = resolveMemberSheet_(mSs);
    var profileRows = readDisplayRows_(profileSheet);
    var profileHeaders = profileRows[0] || [];
    var headerMap = buildHeaderIndexMap_(profileHeaders);
    var missingSplitColumns =
      headerMap['お子さまの姓'] === undefined ||
      headerMap['お子さまの名'] === undefined ||
      headerMap['姓ふりがな'] === undefined ||
      headerMap['名ふりがな'] === undefined;
    var missingPasswordCol = headerMap['パスワード'] === undefined;
    var hasDeprecatedColumns =
      headerMap['お子さまの名前'] !== undefined ||
      headerMap['ふりがな'] !== undefined ||
      headerMap['ふりがな（せい）'] !== undefined ||
      headerMap['ふりがな（めい）'] !== undefined;

    var rawProfileDataRows = profileRows.slice(1).filter(function (r) {
      return r.some(function (c) {
        return String(c || '').trim() !== '';
      });
    });

    var needsProfileMigration =
      (missingSplitColumns || missingPasswordCol || hasDeprecatedColumns) && rawProfileDataRows.length > 0;
    var memberNoCol = headerMap['会員番号'] !== undefined ? headerMap['会員番号'] : 0;
    var familyCol = headerMap['家族'] !== undefined ? headerMap['家族'] : headerMap['家族会員'];

    members = rawProfileDataRows.map(function (r, idx) {
      var m = rowToMember_(r, idx, profileHeaders);
      var rawNoCell = String(r[memberNoCol] || '').trim();
      if (rawNoCell && rawNoCell !== m.memberNo) {
        needsProfileMigration = true;
      }
      if (familyCol !== undefined) {
        var rawFam = parseStringList_(r[familyCol]);
        for (var fi = 0; fi < rawFam.length; fi++) {
          if (rawFam[fi] !== formatMemberNo3Digit_(rawFam[fi])) {
            needsProfileMigration = true;
            break;
          }
        }
      }
      if (!missingSplitColumns) {
        var rawCLast = String(r[headerMap['お子さまの姓']] || '').trim();
        var rawCFirst = String(r[headerMap['お子さまの名']] || '').trim();
        var rawKLast = String(r[headerMap['姓ふりがな']] || '').trim();
        var rawKFirst = String(r[headerMap['名ふりがな']] || '').trim();
        if (
          (m.childLastName && !rawCLast) ||
          (m.childFirstName && !rawCFirst) ||
          (m.furiganaLast && !rawKLast) ||
          (m.furiganaFirst && !rawKFirst)
        ) {
          needsProfileMigration = true;
        }
      }
      if (m.schoolName && schools.length > 0) {
        var matchedSchool = matchSchoolFromMaster_(m.schoolName, schools, m.address);
        if (matchedSchool && matchedSchool !== m.schoolName) {
          m.schoolName = matchedSchool;
          needsProfileMigration = true;
        }
      }
      return m;
    });

    if (needsProfileMigration && members.length > 0) {
      try {
        writeAllRows_(profileSheet, [HEADERS.PROFILE].concat(members.map(memberToRow_)));
        writeLog('システム', '会員名簿', '自動正規化保存', '3桁会員番号・姓・名・学校名の正規化を保存しました');
      } catch (migErr) {
        Logger.log('Profile auto-migration skipped: ' + migErr);
      }
    }

    members.sort(function (a, b) {
      return a.sortOrder - b.sortOrder;
    });

    var paySheet = findOptionalSheetByAliases_(mSs, PAYMENT_SHEET_NAME, PAYMENT_SHEET_LEGACY_NAMES);
    if (paySheet && paySheet.getName() !== PAYMENT_SHEET_NAME) {
      paySheet = resolvePaymentSheet_(mSs);
    }
    if (paySheet) {
      var payRows = readDisplayRows_(paySheet);
      var payHMap = buildHeaderIndexMap_(payRows[0] || HEADERS.PAYMENT);
      var payNoCol = payHMap['会員番号'] !== undefined ? payHMap['会員番号'] : 1;
      var payHeaderMissing =
        payRows.length > 0 && (payHMap['入金区分'] === undefined || payHMap['振込名'] === undefined);
      var payNeedsMig =
        payHeaderMissing ||
        payRows.slice(1).some(function (r) {
          var raw = String(r[payNoCol] || '').trim();
          return Boolean(raw && raw !== formatMemberNo3Digit_(raw));
        });
      payments = parsePaymentRows_(payRows);
      if (payNeedsMig && (payments.length > 0 || payHeaderMissing)) {
        try {
          writeAllRows_(paySheet, [HEADERS.PAYMENT].concat(payments.map(paymentToRow_)));
        } catch (pmErr) {
          Logger.log('Payment migration skipped: ' + pmErr);
        }
      }
    }

    var tktSheet = findOptionalSheetByAliases_(mSs, TICKET_SHEET_NAME, TICKET_SHEET_LEGACY_NAMES);
    if (tktSheet && tktSheet.getName() !== TICKET_SHEET_NAME) {
      tktSheet = resolveTicketSheet_(mSs);
    }
    if (tktSheet) {
      var tktRows = readDisplayRows_(tktSheet);
      var tktHMap = buildHeaderIndexMap_(tktRows[0] || HEADERS.TICKET);
      var tktNoCol = tktHMap['会員番号'] !== undefined ? tktHMap['会員番号'] : 1;
      var tktNeedsMig = tktRows.slice(1).some(function (r) {
        var raw = String(r[tktNoCol] || '').trim();
        return Boolean(raw && raw !== formatMemberNo3Digit_(raw));
      });
      tickets = parseTicketRows_(tktRows);
      if (tktNeedsMig && tickets.length > 0) {
        try {
          writeAllRows_(tktSheet, [HEADERS.TICKET].concat(tickets.map(ticketToRow_)));
        } catch (tmErr) {
          Logger.log('Ticket memberNo migration skipped: ' + tmErr);
        }
      }
    }

    var attSheet = mSs.getSheetByName('参加履歴');
    if (attSheet) {
      var attRows = readDisplayRows_(attSheet);
      var attHMap = buildHeaderIndexMap_(attRows[0] || HEADERS.ATTENDANCE);
      var attNoCol = attHMap['会員番号'] !== undefined ? attHMap['会員番号'] : 1;
      var attNeedsMig = attRows.slice(1).some(function (r) {
        var raw = String(r[attNoCol] || '').trim();
        return Boolean(raw && raw !== formatMemberNo3Digit_(raw));
      });
      attendances = parseAttendanceRows_(attRows);
      if (attNeedsMig && attendances.length > 0) {
        try {
          writeAllRows_(attSheet, [HEADERS.ATTENDANCE].concat(attendances.map(attendanceToRow_)));
        } catch (amErr) {
          Logger.log('Attendance memberNo migration skipped: ' + amErr);
        }
      }
    }
  } catch (err) {
    warnings.push('会員名簿の読み込みに失敗しました: ' + err.message);
  }

  try {
    var bkSs = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
    var bkSheet = resolveBookingSheet_(bkSs);
    var bkAll = readDisplayRows_(bkSheet);
    var bkHeader = bkAll[0] || HEADERS.SCHEDULE;
    schedules = bkAll
      .slice(1)
      .filter(function (r) {
        return r.some(Boolean);
      })
      .map(function (r, idx) {
        return rowToSchedule_(r, idx, bkHeader);
      })
      .sort(function (a, b) {
        return a.sortOrder - b.sortOrder || a.date.localeCompare(b.date);
      });
    var bkHeaderMap = buildHeaderIndexMap_(bkHeader);
    if (bkAll.length > 0 && (bkHeaderMap['告知文'] === undefined || bkHeaderMap['告知リンクURL'] === undefined)) {
      try {
        writeAllRows_(bkSheet, [HEADERS.SCHEDULE].concat(schedules.map(scheduleToRow_)));
      } catch (bkMigErr) {
        Logger.log('Schedule header migration skipped: ' + bkMigErr);
      }
    }
    var recSheet = resolveSessionRecordSheet_(bkSs);
    var recAll = readDisplayRows_(recSheet);
    var recHeader = recAll[0] || HEADERS.SESSION_RECORD;
    sessionRecords = recAll
      .slice(1)
      .filter(function (r) {
        return r.some(Boolean);
      })
      .map(function (r, idx) {
        return rowToSessionRecord_(r, idx, recHeader);
      })
      .sort(function (a, b) {
        return b.date.localeCompare(a.date) || a.time.localeCompare(b.time);
      });
  } catch (err) {
    warnings.push('予約帳の読み込みに失敗しました: ' + err.message);
  }

  try {
    var lgSs = SpreadsheetApp.openById(CONFIG.LOG_SPREADSHEET_ID);
    var lgSheet = lgSs.getSheetByName('操作変更履歴') || lgSs.getSheets()[0];
    logs = readDisplayRows_(lgSheet)
      .slice(1)
      .filter(function (r) {
        return r.some(Boolean);
      })
      .map(function (r) {
        return {
          timestamp: String(r[0] || ''),
          actor: String(r[1] || ''),
          category: String(r[2] || ''),
          action: String(r[3] || ''),
          detail: String(r[4] || ''),
        };
      })
      .reverse()
      .slice(0, 200);
  } catch (err) {
    warnings.push('ログの読み込みに失敗しました: ' + err.message);
  }

  return {
    ok: true,
    members: members.map(memberToPublic_),
    payments: payments,
    tickets: tickets,
    attendances: attendances,
    staff: staff,
    schools: schools,
    ticketMasters: ticketMasters,
    schedules: schedules,
    sessionRecords: sessionRecords,
    logs: logs,
    syncedAt: new Date().toISOString(),
    warnings: warnings,
    needsReauth: false,
  };
}

function cascadeMemberNoChange_(mSs, oldNo, newNo, familyCount, memberSheetName) {
  var summary = {
    familyMembers: Number(familyCount || 0),
    payments: 0,
    tickets: 0,
    attendances: 0,
    staff: 0,
    otherSheets: 0,
  };
  var oldFmt = formatMemberNo3Digit_(oldNo);
  var newFmt = formatMemberNo3Digit_(newNo);
  if (!oldFmt || !newFmt || normalizeMemberNoMatch_(oldFmt, newFmt)) return summary;

  var processedSheetNames = {};
  if (memberSheetName) processedSheetNames[memberSheetName] = true;

  var paymentCandidates = [PAYMENT_SHEET_NAME].concat(PAYMENT_SHEET_LEGACY_NAMES);
  paymentCandidates.forEach(function (sheetName) {
    if (processedSheetNames[sheetName]) return;
    var paySheet = mSs.getSheetByName(sheetName);
    if (!paySheet) return;
    processedSheetNames[sheetName] = true;
    var pays = parsePaymentRows_(readDisplayRows_(paySheet));
    var payChanged = false;
    pays.forEach(function (p) {
      if (normalizeMemberNoMatch_(p.memberNo, oldFmt)) {
        p.memberNo = newFmt;
        payChanged = true;
        summary.payments += 1;
      }
    });
    if (payChanged) {
      writeAllRows_(paySheet, [HEADERS.PAYMENT].concat(pays.map(paymentToRow_)));
    }
  });

  var ticketCandidates = [TICKET_SHEET_NAME].concat(TICKET_SHEET_LEGACY_NAMES);
  ticketCandidates.forEach(function (sheetName) {
    if (processedSheetNames[sheetName]) return;
    var tktSheet = mSs.getSheetByName(sheetName);
    if (!tktSheet) return;
    processedSheetNames[sheetName] = true;
    var tkts = parseTicketRows_(readDisplayRows_(tktSheet));
    var tktChanged = false;
    tkts.forEach(function (t) {
      if (normalizeMemberNoMatch_(t.memberNo, oldFmt)) {
        t.memberNo = newFmt;
        tktChanged = true;
        summary.tickets += 1;
      }
    });
    if (tktChanged) {
      writeAllRows_(tktSheet, [HEADERS.TICKET].concat(tkts.map(ticketToRow_)));
    }
  });

  ['参加履歴', '出席履歴'].forEach(function (sheetName) {
    if (processedSheetNames[sheetName]) return;
    var attSheet = mSs.getSheetByName(sheetName);
    if (!attSheet) return;
    processedSheetNames[sheetName] = true;
    var atts = parseAttendanceRows_(readDisplayRows_(attSheet));
    var attChanged = false;
    atts.forEach(function (a) {
      if (normalizeMemberNoMatch_(a.memberNo, oldFmt)) {
        a.memberNo = newFmt;
        attChanged = true;
        summary.attendances += 1;
      }
    });
    if (attChanged) {
      writeAllRows_(attSheet, [HEADERS.ATTENDANCE].concat(atts.map(attendanceToRow_)));
    }
  });

  // Safety net: cascade any remaining tab in member spreadsheet that has a 「会員番号」 column
  try {
    var allMemberSheets = mSs.getSheets();
    allMemberSheets.forEach(function (otherSheet) {
      var sName = otherSheet.getName();
      if (processedSheetNames[sName]) return;
      var rawRows = readDisplayRows_(otherSheet);
      if (!rawRows || rawRows.length <= 1) return;
      var hMap = buildHeaderIndexMap_(rawRows[0] || []);
      var colIdx = hMap['会員番号'];
      if (colIdx === undefined) return;
      var col1 = colIdx + 1;
      for (var rIdx = 1; rIdx < rawRows.length; rIdx++) {
        var cellVal = rawRows[rIdx][colIdx];
        if (normalizeMemberNoMatch_(cellVal, oldFmt)) {
          otherSheet.getRange(rIdx + 1, col1).setValue(toSheetMemberNoCell_(newFmt));
          summary.otherSheets += 1;
        }
      }
    });
  } catch (otherErr) {
    Logger.log('Cascade memberNo to additional member tabs skipped: ' + otherErr);
  }

  try {
    var masterSs = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
    var stSheet = resolveStaffSheet_(masterSs);
    if (stSheet) {
      var stList = parseStaffRowsInternal_(readDisplayRows_(stSheet));
      var stChanged = false;
      stList.forEach(function (st) {
        var rowMatched = false;
        var updatedNos = parseStringList_(st.memberNos).map(function (no) {
          if (normalizeMemberNoMatch_(no, oldFmt)) {
            stChanged = true;
            rowMatched = true;
            return newFmt;
          }
          return formatMemberNo3Digit_(no);
        });
        if (rowMatched) {
          summary.staff += 1;
        }
        st.memberNos = parseStringList_(updatedNos);
      });
      if (stChanged) {
        writeAllRows_(stSheet, [HEADERS.STAFF].concat(stList.map(staffInternalToRow_)));
      }
    }
  } catch (stErr) {
    Logger.log('Cascade memberNo to staff skipped: ' + stErr);
  }

  return summary;
}

function apiSaveMember_(data) {
  var member = data.member;
  var actor = data.actor || 'スタッフ';
  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var sheet = resolveMemberSheet_(ss);
  var allRows = readDisplayRows_(sheet);
  var headerRow = allRows[0] || [];
  var list = allRows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, idx) {
      return rowToMember_(r, idx, headerRow);
    });

  var previousNo = formatMemberNo3Digit_(data.previousMemberNo || '');
  var requestedNo = formatMemberNo3Digit_(member.memberNo || '');
  var lookupKey = previousNo || requestedNo;

  var existingIdx = -1;
  if (lookupKey) {
    for (var i = 0; i < list.length; i++) {
      if (normalizeMemberNoMatch_(list[i].memberNo, lookupKey)) {
        existingIdx = i;
        break;
      }
    }
  }

  var assignedNo =
    requestedNo ||
    (existingIdx >= 0
      ? list[existingIdx].memberNo
      : allocateNextMemberNo3Digit_(
          list.map(function (m) {
            return m.memberNo;
          }),
        ));

  for (var c = 0; c < list.length; c++) {
    if (c !== existingIdx && normalizeMemberNoMatch_(list[c].memberNo, assignedNo)) {
      return { ok: false, status: 409, error: '会員番号 ' + assignedNo + ' はすでに別の会員に使用されています' };
    }
  }

  var oldNoBeforeChange = existingIdx >= 0 ? list[existingIdx].memberNo : '';
  var memberNoChanged = Boolean(oldNoBeforeChange && !normalizeMemberNoMatch_(oldNoBeforeChange, assignedNo));

  var inferredChild = inferNameSplit_(member.childName || '', member.furigana || '', '');
  var childLastName = String(member.childLastName || '').trim() || inferredChild.lastName;
  var childFirstName = String(member.childFirstName || '').trim() || inferredChild.firstName;
  var childName = combineName_(childLastName, childFirstName, member.childName);

  var furiganaLast = String(member.furiganaLast || '').trim() || inferredChild.furiganaLast;
  var furiganaFirst = String(member.furiganaFirst || '').trim() || inferredChild.furiganaFirst;
  var furigana = combineName_(furiganaLast, furiganaFirst, member.furigana);

  var inferredGuard = inferNameSplit_(member.guardianName || '', '', childLastName);
  var guardianLastName = String(member.guardianLastName || '').trim() || inferredGuard.lastName;
  var guardianFirstName = String(member.guardianFirstName || '').trim() || inferredGuard.firstName;
  var guardianName = combineName_(guardianLastName, guardianFirstName, member.guardianName);

  var resolvedSchool = String(member.schoolName || '').trim();
  if (resolvedSchool) {
    try {
      var masterSs = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
      var masterSchools = readSchoolsFromMaster_(masterSs);
      resolvedSchool = matchSchoolFromMaster_(resolvedSchool, masterSchools, member.address || '');
    } catch (e) {
      Logger.log('School match skipped: ' + e);
    }
  }

  var computedGrade = calculateGrade_(member.birthDate) || member.grade || '';
  var prevFamilyNos = existingIdx >= 0 ? parseStringList_(list[existingIdx].familyMemberNos) : [];
  var nextFamilyNos = parseStringList_(member.familyMemberNos)
    .map(function (no) {
      return formatMemberNo3Digit_(no);
    })
    .filter(function (no) {
      return no && !normalizeMemberNoMatch_(no, assignedNo) && (!oldNoBeforeChange || !normalizeMemberNoMatch_(no, oldNoBeforeChange));
    });

  var familyUpdatedCount = 0;
  if (memberNoChanged) {
    list.forEach(function (other, idx) {
      if (idx === existingIdx) return;
      var curFam = parseStringList_(other.familyMemberNos);
      if (curFam.some(function (no) { return normalizeMemberNoMatch_(no, oldNoBeforeChange); })) {
        familyUpdatedCount += 1;
        other.familyMemberNos = parseStringList_(
          curFam.map(function (no) {
            return normalizeMemberNoMatch_(no, oldNoBeforeChange) ? assignedNo : formatMemberNo3Digit_(no);
          }),
        );
      }
    });
  }

  var preservedStoredPw = existingIdx >= 0 ? String(list[existingIdx].storedPassword || '') : '';
  var incomingHashedPw = String(data.hashedPassword || '').trim();
  var nextStoredPw = incomingHashedPw || preservedStoredPw;

  var record = Object.assign({}, member, {
    memberNo: assignedNo,
    childLastName: childLastName,
    childFirstName: childFirstName,
    childName: childName,
    furiganaLast: furiganaLast,
    furiganaFirst: furiganaFirst,
    furigana: furigana,
    guardianLastName: guardianLastName,
    guardianFirstName: guardianFirstName,
    guardianName: guardianName,
    schoolName: resolvedSchool,
    gender: normalizeGender_(member.gender || ''),
    grade: computedGrade,
    childPhone: normalizePhone_(member.childPhone || ''),
    guardianPhone: normalizePhone_(member.guardianPhone || ''),
    pickup1Phone: normalizePhone_(member.pickup1Phone || ''),
    pickup2Phone: normalizePhone_(member.pickup2Phone || ''),
    initialFormSubmittedDate: formatDateTimeJst_(member.initialFormSubmittedDate || ''),
    familyMemberNos: nextFamilyNos,
    storedPassword: nextStoredPw,
    hasPassword: Boolean(nextStoredPw),
    sortOrder: member.sortOrder || (existingIdx >= 0 ? list[existingIdx].sortOrder : list.length + 1),
    deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : Boolean(member.deleted),
  });
  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    list.push(record);
  }
  if (data.syncFamilyLinks !== false) {
    var cleanedPrevFamilyNos = prevFamilyNos.filter(function (no) {
      return !oldNoBeforeChange || !normalizeMemberNoMatch_(no, oldNoBeforeChange);
    });
    syncReciprocalFamilyLinks_(list, record.memberNo, cleanedPrevFamilyNos, record.familyMemberNos);
  }

  writeAllRows_(sheet, [HEADERS.PROFILE].concat(list.map(memberToRow_)));

  var cascadeSummary = null;
  if (memberNoChanged) {
    cascadeSummary = cascadeMemberNoChange_(ss, oldNoBeforeChange, assignedNo, familyUpdatedCount, sheet.getName());
  }

  var cascadeLogSuffix = '';
  if (cascadeSummary) {
    var parts = [];
    if (cascadeSummary.familyMembers > 0) parts.push('家族:' + cascadeSummary.familyMembers);
    if (cascadeSummary.payments > 0) parts.push('入金:' + cascadeSummary.payments);
    if (cascadeSummary.tickets > 0) parts.push('チケット:' + cascadeSummary.tickets);
    if (cascadeSummary.attendances > 0) parts.push('参加:' + cascadeSummary.attendances);
    if (cascadeSummary.staff > 0) parts.push('スタッフ:' + cascadeSummary.staff);
    if (cascadeSummary.otherSheets > 0) parts.push('その他:' + cascadeSummary.otherSheets);
    if (parts.length > 0) cascadeLogSuffix = '（連動更新: ' + parts.join(' / ') + '）';
  }

  writeLog(
    actor,
    '会員名簿',
    existingIdx >= 0 ? (memberNoChanged ? '会員番号変更・更新' : 'プロフィール更新') : '新規会員登録',
    (memberNoChanged ? oldNoBeforeChange + '→' : '') + record.memberNo + ' ' + record.childName + cascadeLogSuffix,
  );

  // 新規入力された学校名があればマスタの「学校」タブにも自動追記
  if (record.schoolName) {
    try {
      apiAddSchool_({
        name: record.schoolName,
        shortName: data.newSchoolShortName || '',
        address: data.newSchoolAddress || '',
        phone: data.newSchoolPhone || '',
        category: data.newSchoolCategory || '',
        municipality: data.newSchoolMunicipality || '',
        actor: actor,
      });
    } catch (schErr) {
      Logger.log('Auto-add school skipped: ' + schErr);
    }
  }

  return {
    ok: true,
    member: memberToPublic_(record),
    cascaded: memberNoChanged,
    cascadeSummary: cascadeSummary || undefined,
  };
}

function apiReorderMembers_(data) {
  var orderedIds = data.orderedMemberNos || [];
  var actor = data.actor || 'スタッフ';
  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var sheet = resolveMemberSheet_(ss);
  var allRows = readDisplayRows_(sheet);
  var headerRow = allRows[0] || [];
  var list = allRows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, idx) {
      return rowToMember_(r, idx, headerRow);
    });

  var map = {};
  list.forEach(function (m) {
    map[m.memberNo] = m;
  });
  var reordered = [];
  orderedIds.forEach(function (id, idx) {
    if (map[id]) {
      reordered.push(Object.assign({}, map[id], { sortOrder: idx + 1 }));
      delete map[id];
    }
  });
  Object.keys(map).forEach(function (k) {
    reordered.push(Object.assign({}, map[k], { sortOrder: reordered.length + 1 }));
  });

  writeAllRows_(sheet, [HEADERS.PROFILE].concat(reordered.map(memberToRow_)));
  writeLog(actor, '会員名簿', '並び替え', reordered.length + '件の表示順を更新');
  return { ok: true };
}

function apiSavePayment_(data) {
  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var sheet = resolvePaymentSheet_(ss);
  var list = parsePaymentRows_(readDisplayRows_(sheet));
  var targetId = String(data.recordId || '').trim();
  var existingIdx = -1;
  if (targetId) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].recordId === targetId) {
        existingIdx = i;
        break;
      }
    }
  }
  var recordId = existingIdx >= 0 ? list[existingIdx].recordId : targetId || 'PAY-' + Date.now();
  var date = data.date || Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  var type = data.type === '返金' ? '返金' : '入金';
  var paymentMethod = normalizePaymentMethod_(data.paymentMethod);
  var payerName = toHalfWidthKatakana_(data.payerName);
  var record = {
    recordId: recordId,
    memberNo: formatMemberNo3Digit_(data.memberNo || ''),
    date: date,
    type: type,
    paymentMethod: paymentMethod,
    payerName: payerName,
    amount: Number(data.amount) || 0,
    memo: String(data.memo || ''),
    deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : false,
  };
  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    list.push(record);
  }
  writeAllRows_(sheet, [HEADERS.PAYMENT].concat(list.map(paymentToRow_)));
  var extraParts = [];
  if (paymentMethod) extraParts.push(paymentMethod);
  if (payerName) extraParts.push(payerName);
  writeLog(
    data.actor || 'スタッフ',
    '入金一覧',
    existingIdx >= 0 ? type + '更新' : type,
    record.memberNo + ' ¥' + record.amount + (extraParts.length ? ' (' + extraParts.join(' / ') + ')' : ''),
  );
  return { ok: true, recordId: recordId };
}

function apiSaveTicket_(data) {
  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var sheet = resolveTicketSheet_(ss);
  var list = parseTicketRows_(readDisplayRows_(sheet));
  var targetId = String(data.ticketId || '').trim();
  var existingIdx = -1;
  if (targetId) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].ticketId === targetId) {
        existingIdx = i;
        break;
      }
    }
  }
  var ticketId = existingIdx >= 0 ? list[existingIdx].ticketId : targetId || 'TKT-' + Date.now();
  var usedDates = Array.isArray(data.usedDates)
    ? data.usedDates
    : typeof data.usedDates === 'string'
      ? splitMulti_(data.usedDates)
      : existingIdx >= 0
        ? list[existingIdx].usedDates
        : [];
  var rawPrice = data.price != null ? Number(data.price) : existingIdx >= 0 ? Number(list[existingIdx].price || 0) : 0;
  var record = {
    ticketId: ticketId,
    memberNo: formatMemberNo3Digit_(data.memberNo || ''),
    ticketType: String(data.ticketType || '単日チケット'),
    expiresAt: String(data.expiresAt || ''),
    remainingCount: Number(data.remainingCount != null ? data.remainingCount : 1),
    usedDates: usedDates,
    price: isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0,
    memo: String(data.memo || ''),
    deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : false,
  };
  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    list.push(record);
  }
  writeAllRows_(sheet, [HEADERS.TICKET].concat(list.map(ticketToRow_)));
  writeLog(
    data.actor || 'スタッフ',
    '券売一覧',
    existingIdx >= 0 ? 'チケット更新' : 'チケット発行',
    record.memberNo + ' ' + record.ticketType + ' (残' + record.remainingCount + '回 / ¥' + record.price + ')',
  );
  return { ok: true, ticketId: ticketId };
}

function apiSaveAttendance_(data) {
  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var sheet = ensureSheet_(ss, '参加履歴', HEADERS.ATTENDANCE, false);
  var list = parseAttendanceRows_(readDisplayRows_(sheet));
  var targetId = String(data.attendanceId || '').trim();
  var existingIdx = -1;
  if (targetId) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].attendanceId === targetId) {
        existingIdx = i;
        break;
      }
    }
  }
  var attendanceId = existingIdx >= 0 ? list[existingIdx].attendanceId : targetId || 'ATT-' + Date.now();
  var record = {
    attendanceId: attendanceId,
    memberNo: formatMemberNo3Digit_(data.memberNo || ''),
    date: String(data.date || ''),
    participantName: String(data.participantName || ''),
    memo: String(data.memo || ''),
    deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : false,
  };
  if (existingIdx >= 0) {
    list[existingIdx] = record;
  } else {
    list.push(record);
  }
  writeAllRows_(sheet, [HEADERS.ATTENDANCE].concat(list.map(attendanceToRow_)));
  writeLog(
    data.actor || 'スタッフ',
    '参加履歴',
    existingIdx >= 0 ? '記録更新' : '記録追加',
    record.memberNo + ' ' + record.date,
  );
  return { ok: true, attendanceId: attendanceId };
}

function apiSetDeletedFlag_(data) {
  var entity = String(data.entity || '').trim();
  var id = String(data.id || '').trim();
  var deleted = Boolean(data.deleted);
  var actor = data.actor || 'スタッフ';
  var actionLabel = deleted ? '削除（非表示）' : '復元';

  if (entity === 'member') {
    var mSs = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
    var pSheet = resolveMemberSheet_(mSs);
    var pRows = readDisplayRows_(pSheet);
    var pHeaders = pRows[0] || [];
    var members = pRows
      .slice(1)
      .filter(function (r) {
        return r.some(Boolean);
      })
      .map(function (r, idx) {
        return rowToMember_(r, idx, pHeaders);
      });
    var mIdx = -1;
    for (var i = 0; i < members.length; i++) {
      if (normalizeMemberNoMatch_(members[i].memberNo, id)) {
        mIdx = i;
        break;
      }
    }
    if (mIdx < 0) return { ok: false, status: 404, error: '対象の会員が見つかりません' };
    members[mIdx].deleted = deleted;
    writeAllRows_(pSheet, [HEADERS.PROFILE].concat(members.map(memberToRow_)));
    writeLog(actor, '会員名簿', actionLabel, members[mIdx].memberNo + ' ' + members[mIdx].childName);
    return { ok: true, entity: entity, id: id, deleted: deleted };
  }

  if (entity === 'payment') {
    var paySs = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
    var paySheet = resolvePaymentSheet_(paySs);
    var pays = parsePaymentRows_(readDisplayRows_(paySheet));
    var pIdx = -1;
    for (var p = 0; p < pays.length; p++) {
      if (pays[p].recordId === id) {
        pIdx = p;
        break;
      }
    }
    if (pIdx < 0) return { ok: false, status: 404, error: '対象の入金・返金履歴が見つかりません' };
    pays[pIdx].deleted = deleted;
    writeAllRows_(paySheet, [HEADERS.PAYMENT].concat(pays.map(paymentToRow_)));
    writeLog(actor, '入金一覧', actionLabel, pays[pIdx].recordId + ' (' + pays[pIdx].memberNo + ')');
    return { ok: true, entity: entity, id: id, deleted: deleted };
  }

  if (entity === 'ticket') {
    var tSs = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
    var tSheet = resolveTicketSheet_(tSs);
    var tkts = parseTicketRows_(readDisplayRows_(tSheet));
    var tIdx = -1;
    for (var t = 0; t < tkts.length; t++) {
      if (tkts[t].ticketId === id) {
        tIdx = t;
        break;
      }
    }
    if (tIdx < 0) return { ok: false, status: 404, error: '対象のチケットが見つかりません' };
    tkts[tIdx].deleted = deleted;
    writeAllRows_(tSheet, [HEADERS.TICKET].concat(tkts.map(ticketToRow_)));
    writeLog(actor, '券売一覧', actionLabel, tkts[tIdx].ticketId + ' (' + tkts[tIdx].memberNo + ')');
    return { ok: true, entity: entity, id: id, deleted: deleted };
  }

  if (entity === 'attendance') {
    var aSs = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
    var aSheet = ensureSheet_(aSs, '参加履歴', HEADERS.ATTENDANCE, false);
    var atts = parseAttendanceRows_(readDisplayRows_(aSheet));
    var aIdx = -1;
    for (var a = 0; a < atts.length; a++) {
      if (atts[a].attendanceId === id) {
        aIdx = a;
        break;
      }
    }
    if (aIdx < 0) return { ok: false, status: 404, error: '対象の参加履歴が見つかりません' };
    atts[aIdx].deleted = deleted;
    writeAllRows_(aSheet, [HEADERS.ATTENDANCE].concat(atts.map(attendanceToRow_)));
    writeLog(actor, '参加履歴', actionLabel, atts[aIdx].attendanceId + ' (' + atts[aIdx].memberNo + ')');
    return { ok: true, entity: entity, id: id, deleted: deleted };
  }

  if (entity === 'staff') {
    var stSs = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
    var stSheet = resolveStaffSheet_(stSs) || ensureSheet_(stSs, 'スタッフ', HEADERS.STAFF, false);
    var staffList = parseStaffRowsInternal_(readDisplayRows_(stSheet));
    var stIdx = -1;
    for (var s = 0; s < staffList.length; s++) {
      if (String(staffList[s].staffId).trim() === id) {
        stIdx = s;
        break;
      }
    }
    if (stIdx < 0) return { ok: false, status: 404, error: '対象のスタッフが見つかりません' };
    staffList[stIdx].deleted = deleted;
    writeAllRows_(stSheet, [HEADERS.STAFF].concat(staffList.map(staffInternalToRow_)));
    writeLog(actor, 'スタッフ名簿', actionLabel, id + ' ' + (staffList[stIdx].name || ''));
    return { ok: true, entity: entity, id: id, deleted: deleted };
  }

  if (entity === 'school') {
    var scSs = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
    var scSheet = ensureSheet_(scSs, '学校', HEADERS.SCHOOL, false);
    var scs = readSchoolsFromMaster_(scSs);
    var scIdx = -1;
    for (var c = 0; c < scs.length; c++) {
      if (scs[c].name === id) {
        scIdx = c;
        break;
      }
    }
    if (scIdx < 0) return { ok: false, status: 404, error: '対象の学校が見つかりません' };
    scs[scIdx].deleted = deleted;
    writeAllRows_(scSheet, [HEADERS.SCHOOL].concat(scs.map(schoolToRow_)));
    writeLog(actor, 'マスタ(学校)', actionLabel, id);
    return { ok: true, entity: entity, id: id, deleted: deleted };
  }

  if (entity === 'ticketMaster') {
    var tmSs = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
    var tmSheet = ensureSheet_(tmSs, 'チケット', HEADERS.TICKET_MASTER, false);
    var tms = readTicketMastersFromMaster_(tmSs);
    var tmIdx = -1;
    for (var k = 0; k < tms.length; k++) {
      if (tms[k].name === id) {
        tmIdx = k;
        break;
      }
    }
    if (tmIdx < 0) return { ok: false, status: 404, error: '対象のチケットマスタが見つかりません' };
    tms[tmIdx].deleted = deleted;
    writeAllRows_(tmSheet, [HEADERS.TICKET_MASTER].concat(tms.map(ticketMasterToRow_)));
    writeLog(actor, 'マスタ(チケット)', actionLabel, id);
    return { ok: true, entity: entity, id: id, deleted: deleted };
  }

  if (entity === 'schedule') {
    var bkSs = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
    var bkSheet = resolveBookingSheet_(bkSs);
    var bkAll = readDisplayRows_(bkSheet);
    var bkHeader = bkAll[0] || HEADERS.SCHEDULE;
    var scheds = bkAll
      .slice(1)
      .filter(function (r) {
        return r.some(Boolean);
      })
      .map(function (r, idx) {
        return rowToSchedule_(r, idx, bkHeader);
      });
    var schIdx = -1;
    for (var q = 0; q < scheds.length; q++) {
      if (scheds[q].scheduleId === id) {
        schIdx = q;
        break;
      }
    }
    if (schIdx < 0) return { ok: false, status: 404, error: '対象のスケジュールが見つかりません' };
    scheds[schIdx].deleted = deleted;
    writeAllRows_(bkSheet, [HEADERS.SCHEDULE].concat(scheds.map(scheduleToRow_)));
    writeLog(actor, '予約帳', actionLabel, scheds[schIdx].date + ' ' + scheds[schIdx].time);
    return { ok: true, entity: entity, id: id, deleted: deleted };
  }

  if (entity === 'sessionRecord') {
    var recSs = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
    var recSheet = resolveSessionRecordSheet_(recSs);
    var recAll = readDisplayRows_(recSheet);
    var recHeader = recAll[0] || HEADERS.SESSION_RECORD;
    var recs = recAll
      .slice(1)
      .filter(function (r) {
        return r.some(Boolean);
      })
      .map(function (r, idx) {
        return rowToSessionRecord_(r, idx, recHeader);
      });
    var recIdx = -1;
    for (var rIdx = 0; rIdx < recs.length; rIdx++) {
      if (recs[rIdx].recordId === id) {
        recIdx = rIdx;
        break;
      }
    }
    if (recIdx < 0) return { ok: false, status: 404, error: '対象の開室録が見つかりません' };
    recs[recIdx].deleted = deleted;
    writeAllRows_(recSheet, [HEADERS.SESSION_RECORD].concat(recs.map(sessionRecordToRow_)));
    writeLog(actor, '開室録', actionLabel, recs[recIdx].date + ' ' + recs[recIdx].time);
    return { ok: true, entity: entity, id: id, deleted: deleted };
  }

  return { ok: false, status: 400, error: '未対応のデータ種別です: ' + entity };
}

function apiSaveStaff_(data) {
  var ss = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
  var sheet = resolveStaffSheet_(ss) || ensureSheet_(ss, 'スタッフ', HEADERS.STAFF, false);
  var staffList = parseStaffRowsInternal_(readDisplayRows_(sheet));

  var targetIdNorm = normalizeHalfWidthId_(data.staffId || '').toUpperCase();
  var existingIdx = -1;
  if (targetIdNorm) {
    for (var i = 0; i < staffList.length; i++) {
      if (normalizeHalfWidthId_(staffList[i].staffId).toUpperCase() === targetIdNorm) {
        existingIdx = i;
        break;
      }
    }
  }
  var assignedId =
    (existingIdx >= 0 ? staffList[existingIdx].staffId : String(data.staffId || '').trim()) ||
    'STF-' + String(staffList.length + 1).padStart(3, '0');
  var storedPassword = existingIdx >= 0 ? staffList[existingIdx].storedPassword : '';
  if (data.hashedPassword) {
    storedPassword = String(data.hashedPassword);
  }
  var memberNos = data.preserveMemberNos
    ? existingIdx >= 0
      ? staffList[existingIdx].memberNos
      : []
    : parseStringList_(data.memberNos);
  var nextRecord = {
    staffId: assignedId,
    role: data.role === 'アシスタント' ? 'アシスタント' : '先生',
    storedPassword: storedPassword,
    name: String(data.name || ''),
    thumbnailFileId: String(data.thumbnailFileId || ''),
    memberNos: memberNos,
    sortOrder: existingIdx >= 0 ? staffList[existingIdx].sortOrder : staffList.length + 1,
    deleted: existingIdx >= 0 ? Boolean(staffList[existingIdx].deleted) : false,
  };
  if (existingIdx >= 0) {
    staffList[existingIdx] = nextRecord;
  } else {
    staffList.push(nextRecord);
  }
  writeAllRows_(sheet, [HEADERS.STAFF].concat(staffList.map(staffInternalToRow_)));
  writeLog(data.actor || 'スタッフ', 'スタッフ', existingIdx >= 0 ? '更新' : '追加', assignedId + ' ' + data.name);
  return { ok: true, staffId: assignedId };
}

function apiReorderStaff_(data) {
  var orderedIds = data.orderedStaffIds || [];
  var ss = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
  var sheet = resolveStaffSheet_(ss) || ensureSheet_(ss, 'スタッフ', HEADERS.STAFF, false);
  var staffList = parseStaffRowsInternal_(readDisplayRows_(sheet));
  var map = {};
  staffList.forEach(function (st) {
    map[st.staffId] = st;
  });
  var reordered = [];
  orderedIds.forEach(function (id, idx) {
    if (map[id]) {
      var copy = Object.assign({}, map[id], { sortOrder: idx + 1 });
      reordered.push(copy);
      delete map[id];
    }
  });
  Object.keys(map).forEach(function (k) {
    var copy = Object.assign({}, map[k], { sortOrder: reordered.length + 1 });
    reordered.push(copy);
  });
  writeAllRows_(sheet, [HEADERS.STAFF].concat(reordered.map(staffInternalToRow_)));
  writeLog(data.actor || 'スタッフ', 'スタッフ', '並び替え', reordered.length + '名の表示順を更新');
  return { ok: true };
}

function normalizeHalfWidthId_(raw) {
  return String(raw || '')
    .trim()
    .replace(/[！-～]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    })
    .replace(/[ー―‐−]/g, '-')
    .trim();
}

function resolveStaffSheet_(ss) {
  var sheet =
    ss.getSheetByName('スタッフ') ||
    ss.getSheetByName('スタッフマスタ') ||
    ss.getSheetByName('スタッフ一覧');
  if (sheet) return sheet;
  var all = ss.getSheets();
  for (var i = 0; i < all.length; i++) {
    var n = all[i].getName();
    if (n !== '学校' && n !== 'チケット' && n !== 'チケットマスタ') return all[i];
  }
  return null;
}

function parseStaffAuthRows_(sheet) {
  if (!sheet) return [];
  var list = parseStaffRowsInternal_(readDisplayRows_(sheet));
  return list
    .filter(function (st) {
      return !st.deleted;
    })
    .map(function (st) {
      return {
        staffId: st.staffId,
        role: st.role,
        storedPassword: st.storedPassword,
        name: st.name,
        memberNos: st.memberNos,
      };
    });
}

function apiGetStaffAuthRow_(data) {
  var ss = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
  var sheet = resolveStaffSheet_(ss) || ensureSheet_(ss, 'スタッフ', HEADERS.STAFF, false);
  var rows = parseStaffAuthRows_(sheet);
  var needle = normalizeHalfWidthId_(data.staffId || data.accessId || data.identifier || '').toUpperCase();
  var match = null;
  for (var i = 0; i < rows.length; i++) {
    var rowId = normalizeHalfWidthId_(rows[i].staffId).toUpperCase();
    if (rowId && rowId === needle) {
      match = rows[i];
      break;
    }
  }
  return { ok: true, totalCount: rows.length, match: match };
}

function apiLookupAccount_(data) {
  var rawId = normalizeHalfWidthId_(data.accessId || data.identifier || data.staffId || '');
  var needle = rawId.toUpperCase();
  if (!needle) return { ok: true, found: false };

  // 1. Check マスタ「スタッフ」
  try {
    var masterSs = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
    var stSheet = resolveStaffSheet_(masterSs);
    if (stSheet) {
      var stRows = parseStaffAuthRows_(stSheet);
      for (var i = 0; i < stRows.length; i++) {
        var rowId = normalizeHalfWidthId_(stRows[i].staffId).toUpperCase();
        if (rowId && rowId === needle) {
          return {
            ok: true,
            found: true,
            accountType: 'staff',
            staffId: stRows[i].staffId,
            role: stRows[i].role,
            storedPassword: stRows[i].storedPassword,
            name: stRows[i].name,
            staff: stRows[i],
          };
        }
      }
    }
  } catch (e) {
    Logger.log('Staff lookup error: ' + e);
  }

  // 2. Check 会員名簿「プロフィール」
  try {
    var mSs = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
    var profileSheet = findSheetByAliases_(mSs, MEMBER_SHEET_NAME, MEMBER_SHEET_LEGACY_NAMES);
    var pRows = readDisplayRows_(profileSheet);
    var pHeaders = pRows[0] || [];
    for (var j = 1; j < pRows.length; j++) {
      if (!pRows[j].some(Boolean)) continue;
      var m = rowToMember_(pRows[j], j - 1, pHeaders);
      if (m.deleted) continue;
      if (normalizeMemberNoMatch_(m.memberNo, rawId)) {
        return {
          ok: true,
          found: true,
          accountType: 'member',
          memberNo: m.memberNo,
          childName: m.childName,
          storedPassword: m.storedPassword || '',
          member: {
            memberNo: m.memberNo,
            childName: m.childName,
            storedPassword: m.storedPassword || '',
          },
        };
      }
    }
  } catch (e) {
    Logger.log('Member lookup error: ' + e);
  }

  return { ok: true, found: false };
}

function resolveCalendar_() {
  if (!CONFIG.CALENDAR_ID) return CalendarApp.getDefaultCalendar();
  var cal = CalendarApp.getCalendarById(CONFIG.CALENDAR_ID);
  if (!cal) {
    try {
      cal = CalendarApp.subscribeToCalendar(CONFIG.CALENDAR_ID);
    } catch (e) {
      Logger.log('subscribeToCalendar skipped: ' + e);
    }
  }
  return cal;
}

function normalizeDateYmd_(raw) {
  var m = String(raw || '').trim().match(/(\\d{4})[\\/\\-年](\\d{1,2})[\\/\\-月](\\d{1,2})/);
  if (!m) return String(raw || '').trim();
  return m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0');
}

function normalizeTimeHm_(raw, fallback) {
  var m = String(raw || '').trim().match(/(\\d{1,2})[:：](\\d{2})/);
  if (!m) return fallback;
  var h = Math.min(23, Math.max(0, Number(m[1])));
  var min = Math.min(59, Math.max(0, Number(m[2])));
  return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}

function apiSaveSchedule_(data) {
  var session = data.schedule;
  var syncCalendar = Boolean(data.syncCalendar);
  var actor = data.actor || 'スタッフ';
  var ss = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
  var sheet = resolveBookingSheet_(ss);
  var allRows = readDisplayRows_(sheet);
  var headerRow = allRows[0] || HEADERS.SCHEDULE;
  var list = allRows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, idx) {
      return rowToSchedule_(r, idx, headerRow);
    });

  var existingIdx = -1;
  for (var i = 0; i < list.length; i++) {
    if (list[i].scheduleId === session.scheduleId) {
      existingIdx = i;
      break;
    }
  }

  var calendarEventId = session.calendarEventId || '';
  var calendarSynced = false;
  var calendarWarning = '';

  if (syncCalendar) {
    try {
      var cal = resolveCalendar_();
      if (!cal) {
        calendarWarning = 'Googleカレンダーが見つかりません。CALENDAR_IDとGAS実行アカウントの編集権限を確認してください。';
      } else {
        var normDate = normalizeDateYmd_(session.date);
        var timeParts = String(session.time || '16:30-17:45').split(/[-〜~]/);
        var startHm = normalizeTimeHm_(timeParts[0] || '', '16:30');
        var endHm = normalizeTimeHm_(timeParts[1] || '', '17:45');
        var startDt = new Date(normDate + 'T' + startHm + ':00+09:00');
        var endDt = new Date(normDate + 'T' + endHm + ':00+09:00');
        if (endDt.getTime() <= startDt.getTime()) {
          endDt = new Date(startDt.getTime() + 2 * 60 * 60 * 1000);
        }
        var title = '放課後アトリエ 開催 (' + (session.participants || []).length + '/' + session.capacity + '名)';
        var descLines = [
          '先生: ' + ((session.staffNames || []).join(', ') || '未設定'),
          '参加者: ' + ((session.participants || []).join(', ') || 'なし'),
        ];
        if (session.waitlist && session.waitlist.length > 0) {
          descLines.push('待機者: ' + session.waitlist.join(', '));
        }
        if (session.announcementText) {
          descLines.push('告知文: ' + session.announcementText);
        }
        if (session.announcementUrl) {
          descLines.push('告知リンク: ' + session.announcementUrl);
        }
        descLines.push('メモ: ' + (session.memo || ''));
        var desc = descLines.join('\\n');

        var ev = null;
        if (calendarEventId) {
          ev = cal.getEventById(calendarEventId) || cal.getEventById(calendarEventId + '@google.com');
        }
        if (ev) {
          ev.setTitle(title);
          ev.setDescription(desc);
          ev.setTime(startDt, endDt);
          calendarEventId = ev.getId();
        } else {
          var created = cal.createEvent(title, startDt, endDt, { description: desc });
          calendarEventId = created.getId();
        }
        calendarSynced = true;
      }
    } catch (calErr) {
      var rawCalMsg = calErr && calErr.message ? calErr.message : String(calErr);
      if (/Required permissions|auth\\/calendar|authorization/i.test(rawCalMsg)) {
        calendarWarning =
          'GAS側でGoogleカレンダー権限が未承認です。Apps Scriptエディタで「authorizeAtelierPermissions」を1回実行して許可し、ウェブアプリを「新バージョン」で再デプロイしてください。';
      } else {
        calendarWarning = 'Googleカレンダー反映エラー: ' + rawCalMsg;
      }
      Logger.log('Calendar sync warning: ' + calErr);
    }
  }

  var assignedId = session.scheduleId || 'SCH-' + Date.now();
  var saved = Object.assign({}, session, {
    scheduleId: assignedId,
    announcementText: String(session.announcementText || ''),
    announcementUrl: String(session.announcementUrl || ''),
    calendarEventId: calendarEventId,
    sortOrder: session.sortOrder || (existingIdx >= 0 ? list[existingIdx].sortOrder : list.length + 1),
    deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : Boolean(session.deleted),
  });
  if (existingIdx >= 0) {
    list[existingIdx] = saved;
  } else {
    list.push(saved);
  }
  writeAllRows_(sheet, [HEADERS.SCHEDULE].concat(list.map(scheduleToRow_)));
  writeLog(actor, '予約帳', existingIdx >= 0 ? 'スケジュール更新' : 'スケジュール作成', saved.date + ' ' + saved.time);
  return {
    ok: true,
    schedule: saved,
    calendarSynced: calendarSynced,
    calendarWarning: calendarWarning || undefined,
  };
}

function apiSaveSessionRecord_(data) {
  var rec = data.record || {};
  var actor = data.actor || 'スタッフ';
  var ss = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
  var sheet = resolveSessionRecordSheet_(ss);
  var allRows = readDisplayRows_(sheet);
  var headerRow = allRows[0] || HEADERS.SESSION_RECORD;
  var list = allRows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, idx) {
      return rowToSessionRecord_(r, idx, headerRow);
    });

  var existingIdx = -1;
  if (rec.recordId) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].recordId === rec.recordId) {
        existingIdx = i;
        break;
      }
    }
  }

  var assignedId = rec.recordId || 'REC-' + Date.now();
  var saved = {
    recordId: assignedId,
    scheduleId: String(rec.scheduleId || ''),
    date: String(rec.date || '').trim(),
    time: String(rec.time || '').trim(),
    participants: Array.isArray(rec.participants) ? rec.participants : splitMulti_(rec.participants || ''),
    staffNames: Array.isArray(rec.staffNames) ? rec.staffNames : splitMulti_(rec.staffNames || ''),
    mediaFileIds: Array.isArray(rec.mediaFileIds) ? rec.mediaFileIds : splitMulti_(rec.mediaFileIds || ''),
    memo: String(rec.memo || ''),
    deleted: existingIdx >= 0 ? Boolean(list[existingIdx].deleted) : Boolean(rec.deleted),
  };

  if (existingIdx >= 0) {
    list[existingIdx] = saved;
  } else {
    list.push(saved);
  }
  writeAllRows_(sheet, [HEADERS.SESSION_RECORD].concat(list.map(sessionRecordToRow_)));
  writeLog(actor, '開室録', existingIdx >= 0 ? '開室録更新' : '開室録作成', saved.date + ' ' + saved.time);
  return { ok: true, record: saved };
}

function apiReorderSchedules_(data) {
  var orderedIds = data.orderedScheduleIds || [];
  var ss = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
  var sheet = resolveBookingSheet_(ss);
  var allRows = readDisplayRows_(sheet);
  var headerRow = allRows[0] || HEADERS.SCHEDULE;
  var list = allRows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, idx) {
      return rowToSchedule_(r, idx, headerRow);
    });

  var map = {};
  list.forEach(function (s) {
    map[s.scheduleId] = s;
  });
  var reordered = [];
  orderedIds.forEach(function (id, idx) {
    if (map[id]) {
      reordered.push(Object.assign({}, map[id], { sortOrder: idx + 1 }));
      delete map[id];
    }
  });
  Object.keys(map).forEach(function (k) {
    reordered.push(Object.assign({}, map[k], { sortOrder: reordered.length + 1 }));
  });
  writeAllRows_(sheet, [HEADERS.SCHEDULE].concat(reordered.map(scheduleToRow_)));
  writeLog(data.actor || 'スタッフ', '予約帳', '並び替え', reordered.length + '件の表示順を更新');
  return { ok: true };
}

function apiReserveSchedule_(data) {
  var mSs = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var ticketSheet = resolveTicketSheet_(mSs);
  var tickets = parseTicketRows_(readDisplayRows_(ticketSheet));

  var activeIdx = -1;
  for (var i = 0; i < tickets.length; i++) {
    if (!tickets[i].deleted && normalizeMemberNoMatch_(tickets[i].memberNo, data.memberNo) && Number(tickets[i].remainingCount || 0) > 0) {
      activeIdx = i;
      break;
    }
  }
  if (activeIdx < 0) {
    return { ok: false, status: 400, error: '有効なチケット残高がありません。チケットをご購入ください。' };
  }

  var bSs = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
  var schedSheet = resolveBookingSheet_(bSs);
  var bkAll = readDisplayRows_(schedSheet);
  var bkHeader = bkAll[0] || HEADERS.SCHEDULE;
  var schedules = bkAll
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, idx) {
      return rowToSchedule_(r, idx, bkHeader);
    });

  var target = null;
  for (var j = 0; j < schedules.length; j++) {
    if (schedules[j].scheduleId === data.scheduleId) {
      target = schedules[j];
      break;
    }
  }
  if (!target) {
    return { ok: false, status: 404, error: '指定されたスケジュールが見つかりません' };
  }
  if (target.participants.indexOf(data.childName) >= 0 || target.waitlist.indexOf(data.childName) >= 0) {
    return { ok: false, status: 400, error: 'すでに予約またはキャンセル待ち登録済みです' };
  }

  var outcome = 'confirmed';
  var normalizedMemberNo = formatMemberNo3Digit_(data.memberNo);
  if (target.participants.length < target.capacity) {
    target.participants.push(data.childName);
    tickets[activeIdx].remainingCount = Math.max(0, Number(tickets[activeIdx].remainingCount || 0) - 1);
    tickets[activeIdx].usedDates = (tickets[activeIdx].usedDates || []).concat([target.date]);
    writeAllRows_(ticketSheet, [HEADERS.TICKET].concat(tickets.map(ticketToRow_)));

    var attSheet = ensureSheet_(mSs, '参加履歴', HEADERS.ATTENDANCE, false);
    attSheet.appendRow(['ATT-' + Date.now(), toSheetMemberNoCell_(normalizedMemberNo), target.date, data.childName, 'アプリ予約', 'FALSE']);
  } else if (target.waitlist.length < target.waitlistCapacity) {
    outcome = 'waitlist';
    target.waitlist.push(data.childName);
  } else {
    return { ok: false, status: 400, error: '参加枠・待機枠ともに満席です' };
  }

  writeAllRows_(schedSheet, [HEADERS.SCHEDULE].concat(schedules.map(scheduleToRow_)));
  writeLog(
    data.actor || data.childName,
    '予約',
    outcome === 'confirmed' ? '予約完了' : 'キャンセル待ち登録',
    target.date + ' ' + target.time + ' / ' + data.childName,
  );
  return { ok: true, outcome: outcome };
}

function apiGetCalendarEvents_() {
  try {
    var cal = resolveCalendar_();
    if (!cal) return { ok: true, events: [], warning: 'カレンダーが見つかりません（CALENDAR_IDと共有権限を確認してください）' };
    var from = new Date(Date.now() - 1000 * 60 * 60 * 24 * 30);
    var to = new Date(Date.now() + 1000 * 60 * 60 * 24 * 180);
    var rawEvents = cal.getEvents(from, to).slice(0, 50);
    var events = rawEvents.map(function (ev) {
      return {
        id: ev.getId(),
        summary: ev.getTitle(),
        description: ev.getDescription(),
        start: { dateTime: ev.getStartTime().toISOString() },
        end: { dateTime: ev.getEndTime().toISOString() },
      };
    });
    return { ok: true, events: events };
  } catch (err) {
    var rawMsg = err && err.message ? err.message : String(err);
    if (/Required permissions|auth\\/calendar|authorization/i.test(rawMsg)) {
      return {
        ok: true,
        events: [],
        warning:
          'GAS側でGoogleカレンダー権限が未承認です。Apps Scriptエディタで「authorizeAtelierPermissions」を1回実行して許可し、ウェブアプリを「新バージョン」で再デプロイしてください。',
      };
    }
    return { ok: true, events: [], warning: 'カレンダー取得エラー: ' + rawMsg };
  }
}

function apiPreviewForms_() {
  var entries = [];
  try {
    var form = FormApp.openById(CONFIG.FORM_ID);
    var responses = form.getResponses();
    responses.forEach(function (resp) {
      var answerMap = {};
      resp.getItemResponses().forEach(function (ir) {
        var title = String(ir.getItem().getTitle() || '').trim();
        var val = ir.getResponse();
        answerMap[title] = Array.isArray(val) ? val.join(', ').trim() : String(val || '').trim();
      });
      entries.push({
        answerMap: answerMap,
        submittedAt: Utilities.formatDate(resp.getTimestamp(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss'),
        respondentEmail: resp.getRespondentEmail() || '',
      });
    });
  } catch (formErr) {
    try {
      var respSs = SpreadsheetApp.openById(CONFIG.FORM_ID);
      var respSheet = respSs.getSheets()[0];
      var rows = readDisplayRows_(respSheet);
      var headers = rows[0] || [];
      rows.slice(1).forEach(function (row) {
        if (!row.some(Boolean)) return;
        var answerMap = {};
        headers.forEach(function (h, i) {
          if (h) answerMap[String(h).trim()] = String(row[i] || '').trim();
        });
        var rawTs = answerMap['タイムスタンプ'] || answerMap['Timestamp'] || '';
        var parsedTs =
          formatDateTimeJst_(rawTs) ||
          Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
        entries.push({
          answerMap: answerMap,
          submittedAt: parsedTs,
          respondentEmail: '',
        });
      });
    } catch (ssErr) {
      return {
        ok: false,
        status: 404,
        error:
          'Googleフォームまたは回答シートを開けませんでした。FORM_IDがフォーム編集画面のIDになっているかご確認ください。',
      };
    }
  }

  var mSs = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var sheet = resolveMemberSheet_(mSs);
  var allRows = readDisplayRows_(sheet);
  var headerRow = allRows[0] || [];
  var members = allRows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, idx) {
      return rowToMember_(r, idx, headerRow);
    });
  var activeMembers = members.filter(function (m) {
    return !m.deleted;
  });

  var masterSchools = [];
  try {
    var masterSs = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
    masterSchools = readSchoolsFromMaster_(masterSs);
  } catch (e) {
    Logger.log('Schools read skipped during forms preview: ' + e);
  }

  function normCmp_(field, val) {
    var s = String(val || '').replace(/[\\s\\u3000]+/g, ' ').trim();
    if (!s) return '';
    if (field === 'birthDate') return normalizeDateYmd_(s);
    if (
      field === 'childPhone' ||
      field === 'guardianPhone' ||
      field === 'pickup1Phone' ||
      field === 'pickup2Phone'
    ) {
      return normalizePhone_(s).replace(/[^0-9]/g, '');
    }
    if (field === 'childName' || field === 'furigana' || field === 'guardianName') {
      return s.replace(/[\\s\\u3000]+/g, '');
    }
    return s;
  }

  var DIFF_FIELDS = [
    ['childName', 'お子さまの名前'],
    ['furigana', 'ふりがな'],
    ['birthDate', '生年月日'],
    ['gender', '性別'],
    ['schoolName', '学校・園名'],
    ['address', '住所'],
    ['childPhone', 'お子さんの携帯電話'],
    ['returnMethod', '帰宅方法'],
    ['likesStrengths', '好きなこと・得意なこと'],
    ['dislikesCaution', '苦手なこと・気をつけて欲しいこと'],
    ['healthAllergy', '健康・アレルギー'],
    ['otherNotes', 'その他伝達事項'],
    ['guardianName', 'おうちの方の氏名'],
    ['guardianPhone', 'おうちの方の連絡先'],
    ['email', 'メールアドレス'],
    ['pickup1Name', 'お迎え①お名前'],
    ['pickup1Relation', 'お迎え①続柄'],
    ['pickup1Phone', 'お迎え①電話番号'],
    ['pickup2Name', 'お迎え②お名前'],
    ['pickup2Relation', 'お迎え②続柄'],
    ['pickup2Phone', 'お迎え②電話番号'],
  ];

  entries.sort(function (a, b) {
    return String(a.submittedAt || '').localeCompare(String(b.submittedAt || ''));
  });

  var latestNewByKey = {};
  var latestUpdateByMemberNo = {};
  var matchedMemberNos = {};

  entries.forEach(function (entry) {
    var answerMap = entry.answerMap;
    function pick() {
      var keys = Array.prototype.slice.call(arguments);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        if (answerMap[key]) return answerMap[key];
        var mapKeys = Object.keys(answerMap);
        for (var j = 0; j < mapKeys.length; j++) {
          if (mapKeys[j].indexOf(key) >= 0 && answerMap[mapKeys[j]]) {
            return answerMap[mapKeys[j]];
          }
        }
      }
      return '';
    }
    function pickExact() {
      var keys = Array.prototype.slice.call(arguments);
      for (var k = 0; k < keys.length; k++) {
        if (answerMap[keys[k]]) return answerMap[keys[k]];
      }
      return '';
    }

    var childLast = pickExact('お子さまの姓', 'お子様の姓', '姓');
    var childFirst = pickExact('お子さまの名', 'お子様の名', '名');
    var rawChildName = pick('お子さまの名前', 'お子様の名前', 'お子さまのお名前', 'お子様のお名前');
    var rawKana =
      pickExact('ふりがな', 'フリガナ', 'お子さまのふりがな', 'お子様のふりがな') || pick('ふりがな');
    var inferredC = inferNameSplit_(rawChildName, rawKana, '');
    var childLastName = childLast || inferredC.lastName;
    var childFirstName = childFirst || inferredC.firstName;
    var childName = combineName_(childLastName, childFirstName, rawChildName);
    var email = pick('メールアドレス') || entry.respondentEmail || '';
    if (!childName && !email) return;

    var submittedAt = formatDateTimeJst_(entry.submittedAt);
    var normChild = normalizeNameForDuplicate_(childName);
    var kanaLast = pickExact('姓ふりがな', 'ふりがな（せい）', 'せい', 'セイ') || inferredC.furiganaLast;
    var kanaFirst = pickExact('名ふりがな', 'ふりがな（めい）', 'めい', 'メイ') || inferredC.furiganaFirst;
    var furigana = combineName_(kanaLast, kanaFirst, rawKana);
    var rawGuard = pick('おうちの方の氏名', '保護者');
    var inferredG = inferNameSplit_(rawGuard, '', childLastName);
    var guardLast = pickExact('おうちの方の姓', '保護者の姓') || inferredG.lastName;
    var guardFirst = pickExact('おうちの方の名', '保護者の名') || inferredG.firstName;
    var guardianName = combineName_(guardLast, guardFirst, rawGuard);
    var birthDate = normalizeDateYmd_(pick('生年月日'));
    var address = pick('住所');
    var rawSchool = pick('学校名');
    var matchedSchool = matchSchoolFromMaster_(rawSchool, masterSchools, address);

    var parsedData = {
      childLastName: childLastName,
      childFirstName: childFirstName,
      childName: childName,
      furiganaLast: kanaLast,
      furiganaFirst: kanaFirst,
      furigana: furigana,
      birthDate: birthDate,
      gender: normalizeGender_(pick('性別')),
      schoolName: matchedSchool,
      grade: calculateGrade_(birthDate) || pick('学年'),
      address: address,
      childPhone: normalizePhone_(pick('お子さんの携帯電話', '携帯電話')),
      likesStrengths: pick('好きなこと', '得意なこと'),
      dislikesCaution: pick('苦手なこと', '気をつけて'),
      healthAllergy: pick('健康', 'アレルギー'),
      otherNotes: pick('その他伝達事項', '伝達事項'),
      guardianLastName: guardLast,
      guardianFirstName: guardFirst,
      guardianName: guardianName,
      guardianPhone: normalizePhone_(pick('おうちの方の連絡先', '保護者連絡先')),
      email: email,
      returnMethod: pick('帰宅方法'),
      pickup1Name: pick('お迎えに来られる方のお名前①', 'お迎え①'),
      pickup1Relation: pick('続柄①'),
      pickup1Phone: normalizePhone_(pick('電話番号①')),
      pickup2Name: pick('お迎えに来られる方のお名前②', 'お迎え②'),
      pickup2Relation: pick('続柄②'),
      pickup2Phone: normalizePhone_(pick('電話番号②')),
      initialFormSubmittedDate: submittedAt,
    };

    var sameNameMembers = normChild
      ? activeMembers.filter(function (m) {
          return normalizeNameForDuplicate_(m.childName) === normChild;
        })
      : [];

    var matched = null;
    var sameNameHint = '';
    if (sameNameMembers.length > 0) {
      for (var i = 0; i < sameNameMembers.length; i++) {
        var cand = sameNameMembers[i];
        var candBirth = normalizeDateYmd_(cand.birthDate || '');
        var sameBirth = !birthDate || !candBirth || birthDate === candBirth;
        var sameGuard =
          !guardianName ||
          !cand.guardianName ||
          normalizeNameForDuplicate_(cand.guardianName) === normalizeNameForDuplicate_(guardianName);
        var sameEmail = Boolean(email && cand.email && email.toLowerCase() === String(cand.email).toLowerCase());
        if (sameBirth || sameGuard || sameEmail) {
          matched = cand;
          break;
        }
      }
      if (!matched) {
        sameNameHint = '同姓同名の既存会員あり（' + sameNameMembers[0].memberNo + '）';
      }
    } else if (birthDate && email) {
      var byBirthEmail = activeMembers.filter(function (m) {
        return (
          normalizeDateYmd_(m.birthDate || '') === birthDate &&
          String(m.email || '').toLowerCase() === email.toLowerCase()
        );
      });
      if (byBirthEmail.length === 1) {
        matched = byBirthEmail[0];
      }
    }

    var responseKey = (normChild || email) + '|' + submittedAt;
    if (matched) {
      matchedMemberNos[matched.memberNo] = true;
      latestUpdateByMemberNo[matched.memberNo] = {
        responseKey: responseKey,
        submittedAt: submittedAt,
        existingMember: matched,
        parsedData: parsedData,
      };
    } else {
      var dedupeKey = (normChild || email) + '|' + (birthDate || '');
      latestNewByKey[dedupeKey] = {
        responseKey: responseKey,
        submittedAt: submittedAt,
        childName: childName || email,
        furigana: furigana,
        birthDate: birthDate,
        guardianName: guardianName,
        schoolName: matchedSchool,
        email: email,
        sameNameHint: sameNameHint,
        memberData: parsedData,
      };
    }
  });

  var newCandidates = Object.keys(latestNewByKey).map(function (k) {
    return latestNewByKey[k];
  });
  var updateCandidates = [];
  var upToDateCount = 0;

  Object.keys(latestUpdateByMemberNo).forEach(function (mno) {
    var item = latestUpdateByMemberNo[mno];
    var existing = item.existingMember;
    var parsed = item.parsedData;
    var diffs = [];
    var merged = Object.assign({}, existing);

    DIFF_FIELDS.forEach(function (pair) {
      var field = pair[0];
      var label = pair[1];
      var rawAfter = String(parsed[field] || '').trim();
      if (!rawAfter) return;
      var rawBefore = String(existing[field] || '').trim();
      if (normCmp_(field, rawBefore) !== normCmp_(field, rawAfter)) {
        diffs.push({
          field: field,
          label: label,
          before: rawBefore,
          after: rawAfter,
        });
        merged[field] = rawAfter;
        if (field === 'childName') {
          merged.childLastName = parsed.childLastName;
          merged.childFirstName = parsed.childFirstName;
        } else if (field === 'furigana') {
          merged.furiganaLast = parsed.furiganaLast;
          merged.furiganaFirst = parsed.furiganaFirst;
        } else if (field === 'guardianName') {
          merged.guardianLastName = parsed.guardianLastName;
          merged.guardianFirstName = parsed.guardianFirstName;
        } else if (field === 'birthDate' && parsed.grade) {
          merged.grade = parsed.grade;
        }
      }
    });

    if (diffs.length === 0) {
      upToDateCount++;
      return;
    }

    if (
      item.submittedAt &&
      (!existing.initialFormSubmittedDate ||
        String(item.submittedAt) > String(existing.initialFormSubmittedDate))
    ) {
      merged.initialFormSubmittedDate = item.submittedAt;
    }

    updateCandidates.push({
      responseKey: item.responseKey,
      submittedAt: item.submittedAt,
      memberNo: existing.memberNo,
      childName: existing.childName || parsed.childName,
      guardianName: existing.guardianName || parsed.guardianName,
      existingMember: existing,
      mergedMember: merged,
      diffs: diffs,
    });
  });

  newCandidates.sort(function (a, b) {
    return String(b.submittedAt || '').localeCompare(String(a.submittedAt || ''));
  });
  updateCandidates.sort(function (a, b) {
    return String(b.submittedAt || '').localeCompare(String(a.submittedAt || ''));
  });

  return {
    ok: true,
    newCandidates: newCandidates,
    updateCandidates: updateCandidates,
    upToDateCount: upToDateCount,
    totalResponses: entries.length,
  };
}

function apiSyncForms_(data) {
  var actor = data.actor || 'スタッフ';
  var forceAddMap = {};
  if (Array.isArray(data.forceAddKeys)) {
    data.forceAddKeys.forEach(function (k) {
      forceAddMap[String(k || '')] = true;
    });
  }
  var entries = [];

  try {
    var form = FormApp.openById(CONFIG.FORM_ID);
    var responses = form.getResponses();
    responses.forEach(function (resp) {
      var answerMap = {};
      resp.getItemResponses().forEach(function (ir) {
        var title = String(ir.getItem().getTitle() || '').trim();
        var val = ir.getResponse();
        answerMap[title] = Array.isArray(val) ? val.join(', ').trim() : String(val || '').trim();
      });
      entries.push({
        answerMap: answerMap,
        submittedAt: Utilities.formatDate(resp.getTimestamp(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss'),
        respondentEmail: resp.getRespondentEmail() || '',
      });
    });
  } catch (formErr) {
    try {
      var respSs = SpreadsheetApp.openById(CONFIG.FORM_ID);
      var respSheet = respSs.getSheets()[0];
      var rows = readDisplayRows_(respSheet);
      var headers = rows[0] || [];
      rows.slice(1).forEach(function (row) {
        if (!row.some(Boolean)) return;
        var answerMap = {};
        headers.forEach(function (h, i) {
          if (h) answerMap[String(h).trim()] = String(row[i] || '').trim();
        });
        var rawTs = answerMap['タイムスタンプ'] || answerMap['Timestamp'] || '';
        var parsedTs = formatDateTimeJst_(rawTs) || Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
        entries.push({
          answerMap: answerMap,
          submittedAt: parsedTs,
          respondentEmail: '',
        });
      });
    } catch (ssErr) {
      return {
        ok: false,
        status: 404,
        error: 'Googleフォームまたは回答シートを開けませんでした。FORM_IDがフォーム編集画面のIDになっているかご確認ください。',
      };
    }
  }

  var mSs = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var sheet = resolveMemberSheet_(mSs);
  var allRows = readDisplayRows_(sheet);
  var headerRow = allRows[0] || [];
  var members = allRows
    .slice(1)
    .filter(function (r) {
      return r.some(Boolean);
    })
    .map(function (r, idx) {
      return rowToMember_(r, idx, headerRow);
    });

  var masterSchools = [];
  try {
    var masterSs = SpreadsheetApp.openById(CONFIG.STAFF_SPREADSHEET_ID);
    masterSchools = readSchoolsFromMaster_(masterSs);
  } catch (e) {
    Logger.log('Schools read skipped during forms sync: ' + e);
  }

  var addedCount = 0;
  var skippedCount = 0;
  var timestampBackfilled = false;
  var duplicateAlerts = [];

  entries.forEach(function (entry) {
    var answerMap = entry.answerMap;
    function pick() {
      var keys = Array.prototype.slice.call(arguments);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        if (answerMap[key]) return answerMap[key];
        var mapKeys = Object.keys(answerMap);
        for (var j = 0; j < mapKeys.length; j++) {
          if (mapKeys[j].indexOf(key) >= 0 && answerMap[mapKeys[j]]) {
            return answerMap[mapKeys[j]];
          }
        }
      }
      return '';
    }

    function pickExact() {
      var keys = Array.prototype.slice.call(arguments);
      for (var k = 0; k < keys.length; k++) {
        if (answerMap[keys[k]]) return answerMap[keys[k]];
      }
      return '';
    }

    var childLast = pickExact('お子さまの姓', 'お子様の姓', '姓');
    var childFirst = pickExact('お子さまの名', 'お子様の名', '名');
    var rawChildName = pick('お子さまの名前', 'お子様の名前', 'お子さまのお名前', 'お子様のお名前');
    var rawKana = pickExact('ふりがな', 'フリガナ', 'お子さまのふりがな', 'お子様のふりがな') || pick('ふりがな');
    var inferredC = inferNameSplit_(rawChildName, rawKana, '');
    var childLastName = childLast || inferredC.lastName;
    var childFirstName = childFirst || inferredC.firstName;
    var childName = combineName_(childLastName, childFirstName, rawChildName);

    var email = pick('メールアドレス') || entry.respondentEmail || '';
    if (!childName && !email) return;

    var submittedAt = formatDateTimeJst_(entry.submittedAt);
    var submittedDateOnly = submittedAt.slice(0, 10);
    var normChild = normalizeNameForDuplicate_(childName);
    var responseKey = normChild + '|' + submittedAt;

    var kanaLast = pickExact('姓ふりがな', 'ふりがな（せい）', 'せい', 'セイ') || inferredC.furiganaLast;
    var kanaFirst = pickExact('名ふりがな', 'ふりがな（めい）', 'めい', 'メイ') || inferredC.furiganaFirst;
    var rawGuard = pick('おうちの方の氏名', '保護者');
    var inferredG = inferNameSplit_(rawGuard, '', childLastName);
    var guardLast = pickExact('おうちの方の姓', '保護者の姓') || inferredG.lastName;
    var guardFirst = pickExact('おうちの方の名', '保護者の名') || inferredG.firstName;
    var guardianName = combineName_(guardLast, guardFirst, rawGuard);
    var birthDate = pick('生年月日');
    var address = pick('住所');
    var rawSchool = pick('学校名');
    var matchedSchool = matchSchoolFromMaster_(rawSchool, masterSchools, address);

    var sameNameMembers = normChild
      ? members.filter(function (m) {
          return normalizeNameForDuplicate_(m.childName) === normChild;
        })
      : [];

    // 同一タイムスタンプ（取込済み）はスキップ
    var exactImported = sameNameMembers.some(function (m) {
      return Boolean(submittedAt && formatDateTimeJst_(m.initialFormSubmittedDate) === submittedAt);
    });
    if (exactImported) {
      skippedCount++;
      return;
    }

    // 既存が日付のみ(YYYY-MM-DD)で同日の回答なら、タイムスタンプのみ日時型に補完して重複追加しない
    var legacyDateMatch = null;
    for (var lm = 0; lm < sameNameMembers.length; lm++) {
      var existingTs = String(sameNameMembers[lm].initialFormSubmittedDate || '').trim();
      if (existingTs.length === 10 && existingTs === submittedDateOnly) {
        legacyDateMatch = sameNameMembers[lm];
        break;
      }
    }
    if (legacyDateMatch) {
      legacyDateMatch.initialFormSubmittedDate = submittedAt;
      timestampBackfilled = true;
      skippedCount++;
      return;
    }

    // 同姓同名チェック（強制追加指定がなければアラート返却してスキップ）
    if (sameNameMembers.length > 0 && !forceAddMap[responseKey]) {
      duplicateAlerts.push({
        responseKey: responseKey,
        childName: childName,
        furigana: combineName_(kanaLast, kanaFirst, rawKana),
        birthDate: birthDate,
        guardianName: guardianName,
        schoolName: matchedSchool,
        submittedAt: submittedAt,
        existingMembers: sameNameMembers.map(function (m) {
          return {
            memberNo: m.memberNo,
            childName: m.childName,
            birthDate: m.birthDate,
            guardianName: m.guardianName,
            initialFormSubmittedDate: m.initialFormSubmittedDate,
          };
        }),
      });
      return;
    }

    var nextMemberNo = allocateNextMemberNo3Digit_(
      members.map(function (m) {
        return m.memberNo;
      }),
    );
    var base = rowToMember_([nextMemberNo], members.length, HEADERS.PROFILE);
    var newMember = Object.assign({}, base, {
      memberNo: nextMemberNo,
      childLastName: childLastName,
      childFirstName: childFirstName,
      childName: childName,
      furiganaLast: kanaLast,
      furiganaFirst: kanaFirst,
      furigana: combineName_(kanaLast, kanaFirst, rawKana),
      birthDate: birthDate,
      gender: normalizeGender_(pick('性別')),
      schoolName: matchedSchool,
      grade: calculateGrade_(birthDate) || pick('学年'),
      address: address,
      childPhone: normalizePhone_(pick('お子さんの携帯電話', '携帯電話')),
      likesStrengths: pick('好きなこと', '得意なこと'),
      dislikesCaution: pick('苦手なこと', '気をつけて'),
      healthAllergy: pick('健康', 'アレルギー'),
      otherNotes: pick('その他伝達事項', '伝達事項'),
      guardianLastName: guardLast,
      guardianFirstName: guardFirst,
      guardianName: guardianName,
      guardianPhone: normalizePhone_(pick('おうちの方の連絡先', '保護者連絡先')),
      email: email,
      returnMethod: pick('帰宅方法'),
      pickup1Name: pick('お迎えに来られる方のお名前①', 'お迎え①'),
      pickup1Relation: pick('続柄①'),
      pickup1Phone: normalizePhone_(pick('電話番号①')),
      pickup2Name: pick('お迎えに来られる方のお名前②', 'お迎え②'),
      pickup2Relation: pick('続柄②'),
      pickup2Phone: normalizePhone_(pick('電話番号②')),
      initialFormSubmittedDate: submittedAt,
      sortOrder: members.length + 1,
      deleted: false,
    });

    members.push(newMember);
    addedCount++;
  });

  if (addedCount > 0 || timestampBackfilled) {
    writeAllRows_(sheet, [HEADERS.PROFILE].concat(members.map(memberToRow_)));
  }
  writeLog(
    actor,
    'Googleフォーム',
    'フォームから新規取得',
    '新規 ' + addedCount + '件 / 既取込 ' + skippedCount + '件 / 同姓同名保留 ' + duplicateAlerts.length + '件',
  );
  return {
    ok: true,
    addedCount: addedCount,
    updatedCount: 0,
    skippedCount: skippedCount,
    duplicateAlerts: duplicateAlerts,
  };
}

function getDriveFolderId_(folderKey) {
  if (folderKey === 'profile') return CONFIG.DRIVE_PROFILE_FOLDER_ID;
  if (folderKey === 'staff') return CONFIG.DRIVE_STAFF_FOLDER_ID;
  return CONFIG.DRIVE_SESSION_FOLDER_ID;
}

function readMediaTagMap_() {
  var map = {};
  try {
    var bSs = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
    var sheet = bSs.getSheetByName('メディアタグ');
    if (!sheet) return map;
    var rows = readDisplayRows_(sheet).slice(1);
    for (var i = 0; i < rows.length; i++) {
      var fid = String(rows[i][0] || '').trim();
      if (!fid) continue;
      var tags = String(rows[i][1] || '')
        .split(/[,、]/)
        .map(function (t) {
          return t.trim();
        })
        .filter(Boolean);
      if (tags.length > 0) map[fid] = tags;
    }
  } catch (e) {
    Logger.log('readMediaTagMap_ skipped: ' + e);
  }
  return map;
}

function writeMediaTagsBulk_(updates, actor) {
  var bSs = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
  var sheet = ensureSheet_(bSs, 'メディアタグ', HEADERS.MEDIA_TAG, false);
  var existingRows = readDisplayRows_(sheet).slice(1);
  var map = {};
  for (var i = 0; i < existingRows.length; i++) {
    var fid = String(existingRows[i][0] || '').trim();
    if (!fid) continue;
    map[fid] = {
      tags: String(existingRows[i][1] || '').trim(),
      updatedAt: String(existingRows[i][2] || '').trim(),
    };
  }
  var nowStr = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
  var count = 0;
  (updates || []).forEach(function (u) {
    var fid = String((u && u.fileId) || '').trim();
    if (!fid) return;
    var cleanTags = [];
    var seen = {};
    (u.tags || []).forEach(function (raw) {
      var t = String(raw || '').trim();
      if (t && !seen[t]) {
        seen[t] = true;
        cleanTags.push(t);
      }
    });
    if (cleanTags.length > 0) {
      map[fid] = { tags: cleanTags.join(', '), updatedAt: nowStr };
    } else {
      delete map[fid];
    }
    count++;
  });

  var outRows = [HEADERS.MEDIA_TAG];
  Object.keys(map).forEach(function (fid) {
    outRows.push([fid, map[fid].tags, map[fid].updatedAt]);
  });
  writeAllRows_(sheet, outRows);
  if (count > 0) {
    writeLog(actor || 'スタッフ', 'Googleドライブ', 'メディアタグ更新', count + '件のタグを更新');
  }
  return count;
}

function apiDriveUpdateTags_(data) {
  var updates = Array.isArray(data.updates) ? data.updates : [];
  if (updates.length === 0 && data.fileId) {
    updates = [{ fileId: data.fileId, tags: data.tags || [] }];
  }
  var count = writeMediaTagsBulk_(updates, data.actor || 'スタッフ');
  return { ok: true, updatedCount: count };
}

function apiDriveList_(data) {
  var folderKey = data.folder || 'session';
  var folderId = getDriveFolderId_(folderKey);
  var folder = DriveApp.getFolderById(folderId);
  var tagMap = readMediaTagMap_();
  var files = folder.getFiles();
  var items = [];
  while (files.hasNext()) {
    var f = files.next();
    if (f.isTrashed()) continue;
    var mime = f.getMimeType() || '';
    if (mime.indexOf('image/') !== 0 && mime.indexOf('video/') !== 0) continue;
    var fid = f.getId();
    items.push({
      id: fid,
      name: f.getName(),
      mimeType: mime,
      modifiedTime: f.getLastUpdated().toISOString(),
      size: String(f.getSize()),
      folder: folderKey,
      isVideo: mime.indexOf('video/') === 0,
      tags: tagMap[fid] || [],
    });
  }
  items.sort(function (a, b) {
    return b.modifiedTime.localeCompare(a.modifiedTime);
  });
  return { ok: true, items: items.slice(0, 120) };
}

function apiDriveUpload_(data) {
  try {
    var folderKey = data.folder || 'session';
    var folderId = getDriveFolderId_(folderKey);
    var folder = DriveApp.getFolderById(folderId);
    var bytes = Utilities.base64Decode(String(data.base64Data || ''));
    var blob = Utilities.newBlob(bytes, String(data.mimeType || 'image/jpeg'), String(data.fileName || 'upload.jpg'));
    var created = folder.createFile(blob);
    var tags = Array.isArray(data.tags) ? data.tags.map(function (t) { return String(t || '').trim(); }).filter(Boolean) : [];
    if (tags.length > 0) {
      try {
        writeMediaTagsBulk_([{ fileId: created.getId(), tags: tags }], data.actor || 'ユーザー');
      } catch (tagErr) {
        Logger.log('Tag save on upload skipped: ' + tagErr);
      }
    }
    writeLog(data.actor || 'ユーザー', 'Googleドライブ', 'メディア保存', folderKey + ': ' + created.getName());
    return {
      ok: true,
      file: {
        id: created.getId(),
        name: created.getName(),
        mimeType: created.getMimeType(),
        modifiedTime: created.getLastUpdated().toISOString(),
        size: String(created.getSize()),
        folder: folderKey,
        isVideo: created.getMimeType().indexOf('video/') === 0,
        tags: tags,
      },
    };
  } catch (err) {
    var msg = err && err.message ? String(err.message) : String(err);
    if (/権限がありません|Required permissions|auth\\/drive|createFile|authorization/i.test(msg)) {
      return {
        ok: false,
        status: 403,
        error:
          'Googleドライブ書き込み権限が未承認です。設定画面最下部のコードアイコンから最新GASコードをコピーしてApps Scriptへ保存し、「authorizeAtelierPermissions」を1回実行して許可した後、「デプロイを管理」→「新バージョン」で再デプロイしてください。',
      };
    }
    return { ok: false, status: 500, error: 'Googleドライブ保存エラー: ' + msg };
  }
}

function apiDriveGetFile_(data) {
  var file = DriveApp.getFileById(String(data.fileId || ''));
  var wantThumb = String(data.size || '') === 'thumb';
  if (wantThumb) {
    try {
      var thumbBlob = file.getThumbnail();
      if (thumbBlob) {
        var tbBytes = thumbBlob.getBytes();
        if (tbBytes && tbBytes.length > 0) {
          return {
            ok: true,
            mimeType: thumbBlob.getContentType() || 'image/jpeg',
            base64Data: Utilities.base64Encode(tbBytes),
            isThumb: true,
          };
        }
      }
    } catch (thumbErr) {
      Logger.log('getThumbnail fallback: ' + thumbErr);
    }
  }
  if (file.getSize() > 20 * 1024 * 1024) {
    return { ok: false, status: 413, error: 'ファイルサイズが大きすぎます（20MB以下に対応）' };
  }
  var blob = file.getBlob();
  return {
    ok: true,
    mimeType: blob.getContentType() || 'application/octet-stream',
    base64Data: Utilities.base64Encode(blob.getBytes()),
    isThumb: false,
  };
}

/**
 * 2. 初回登録Googleフォーム送信・更新時に会員名簿を更新
 */
function onInitialFormSubmit(e) {
  apiSyncForms_({ actor: 'Googleフォーム自動同期' });
}

/**
 * 3. 1時間毎: みずほ銀行入金データをfreeeから取り込み、入金一覧を更新
 *    - OAuth2 リフレッシュトークン自動更新対応（ローテーションされた新リフレッシュトークンも自動保存）
 *    - 半角カタカナ・小文字カナ・濁点差異・過去紐づけ履歴による高精度マッチング
 *    - 会員未特定でも「会員未紐づけ」として取り込み、アプリ側から後から会員紐づけ可能
 *
 * 【GASスクリプトプロパティ設定項目】
 *   FREEE_CLIENT_ID      : freeeアプリのClient ID（必須）
 *   FREEE_CLIENT_SECRET  : freeeアプリのClient Secret（必須）
 *   FREEE_AUTH_CODE      : 初回セットアップ用の認可コード（exchangeFreeeAuthCode 実行後に自動削除）
 *   FREEE_REDIRECT_URI   : コールバックURL（任意・未設定時は urn:ietf:wg:oauth:2.0:oob）
 *   FREEE_REFRESH_TOKEN  : freeeのRefresh Token（自動取得・更新ごとに自動上書き）
 *   FREEE_COMPANY_ID     : freeeの事業所ID（APIから自動取得して保存）
 *   FREEE_ACCESS_TOKEN   : アクセストークン（自動取得・自動保存）
 *   FREEE_LOOKBACK_DAYS  : 取得対象日数（任意・デフォルト30日）
 *
 * 【初回トークン取得手順（GASエディタから1回だけ実行）】
 *   1. スクリプトプロパティに FREEE_CLIENT_ID / FREEE_CLIENT_SECRET / FREEE_AUTH_CODE を保存
 *      （コールバックURLが urn:ietf:wg:oauth:2.0:oob 以外の場合は FREEE_REDIRECT_URI も設定）
 *   2. GASエディタ上部の関数一覧から「exchangeFreeeAuthCode」を選択して「実行」をクリック
 *   3. FREEE_ACCESS_TOKEN / FREEE_REFRESH_TOKEN / FREEE_COMPANY_ID が自動保存され、
 *      使用済みの FREEE_AUTH_CODE は自動削除されます。
 */
function exchangeFreeeAuthCode() {
  var props = PropertiesService.getScriptProperties();
  var clientId = String(props.getProperty('FREEE_CLIENT_ID') || '').trim();
  var clientSecret = String(props.getProperty('FREEE_CLIENT_SECRET') || '').trim();
  var authCode = String(props.getProperty('FREEE_AUTH_CODE') || '').trim();
  var redirectUri = String(props.getProperty('FREEE_REDIRECT_URI') || '').trim() || 'urn:ietf:wg:oauth:2.0:oob';

  var missing = [];
  if (!clientId) missing.push('FREEE_CLIENT_ID');
  if (!clientSecret) missing.push('FREEE_CLIENT_SECRET');
  if (!authCode) missing.push('FREEE_AUTH_CODE');
  if (missing.length > 0) {
    var missingMsg = 'スクリプトプロパティが未設定です: ' + missing.join(', ');
    Logger.log('[freee初期設定エラー] ' + missingMsg);
    writeLog('GAS', 'freee連携', '初期トークン取得エラー', missingMsg);
    throw new Error(missingMsg);
  }

  var res = UrlFetchApp.fetch('https://accounts.secure.freee.co.jp/public_api/token', {
    method: 'post',
    contentType: 'application/x-www-form-urlencoded',
    payload: {
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code: authCode,
      redirect_uri: redirectUri,
    },
    muteHttpExceptions: true,
  });

  var code = res.getResponseCode();
  var text = res.getContentText() || '';
  if (code !== 200) {
    var errMsg = 'HTTP ' + code;
    try {
      var errObj = JSON.parse(text);
      if (errObj && (errObj.error_description || errObj.error)) {
        errMsg += ' (' + (errObj.error_description || errObj.error) + ')';
      }
    } catch (e) {}
    var hint =
      '認可コードの有効期限切れ（10分以内）・再利用、または FREEE_REDIRECT_URI (' +
      redirectUri +
      ') がfreeeアプリのコールバックURLと一致しているか確認してください。';
    Logger.log('[freee初期設定エラー] ' + errMsg + ' / ' + hint);
    writeLog('GAS', 'freee連携', '初期トークン取得エラー', errMsg);
    throw new Error('freee認可コード交換に失敗しました: ' + errMsg + ' ' + hint);
  }

  var data = JSON.parse(text);
  if (!data || !data.access_token) {
    var invalidMsg = 'freeeからaccess_tokenが返却されませんでした。';
    Logger.log('[freee初期設定エラー] ' + invalidMsg);
    writeLog('GAS', 'freee連携', '初期トークン取得エラー', invalidMsg);
    throw new Error(invalidMsg);
  }

  props.setProperty('FREEE_ACCESS_TOKEN', String(data.access_token));
  var hasRefreshToken = Boolean(data.refresh_token);
  if (data.refresh_token) {
    props.setProperty('FREEE_REFRESH_TOKEN', String(data.refresh_token));
  }
  var expiresInSec = Number(data.expires_in) || 21600;
  var expiresAt = Date.now() + expiresInSec * 1000;
  props.setProperty('FREEE_ACCESS_TOKEN_EXPIRES_AT', String(expiresAt));
  // 認可コードは1回限りのため使用後に自動削除
  props.deleteProperty('FREEE_AUTH_CODE');

  // 既存の FREEE_COMPANY_ID が誤っている（事業所番号など）ケースを防ぐため、必ず API から検証・自動更新する
  var comp = resolveFreeeCompanyId_(props, true);
  var companyId = comp.ok ? String(comp.companyId) : '';
  var expiresLabel = Utilities.formatDate(new Date(expiresAt), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');

  Logger.log('=== freee 初期トークン取得完了 ===');
  Logger.log('FREEE_ACCESS_TOKEN: 保存完了（有効期限: ' + expiresLabel + ' JST）');
  Logger.log('FREEE_REFRESH_TOKEN: ' + (hasRefreshToken ? '保存完了（以降の同期で自動更新されます）' : '未返却'));
  if (comp.ok) {
    var compLabel = companyId + (comp.companyName ? '（' + comp.companyName + '）' : '');
    if (comp.replaced && comp.previousCompanyId) {
      Logger.log(
        'FREEE_COMPANY_ID: ' +
          compLabel +
          ' に自動修正しました（旧設定値 ' +
          comp.previousCompanyId +
          ' はアクセス不可でした）',
      );
    } else {
      Logger.log('FREEE_COMPANY_ID: ' + compLabel + '（保存完了）');
    }
    if (comp.companies && comp.companies.length > 1) {
      Logger.log(
        'アクセス可能な事業所一覧: ' +
          comp.companies
            .map(function (c) {
              return c.id + ':' + (c.display_name || '');
            })
            .join(' / '),
      );
    }
  } else {
    Logger.log('FREEE_COMPANY_ID: 自動取得に失敗しました（' + (comp.message || 'unknown error') + '）');
  }
  Logger.log('FREEE_AUTH_CODE: 使用済みのため自動削除しました');

  var logDetail =
    'トークン保存完了' +
    (hasRefreshToken ? '（リフレッシュトークン取得済）' : '') +
    (comp.ok ? ' / 事業所ID: ' + companyId : ' / 事業所ID取得失敗: ' + (comp.message || ''));
  writeLog('GAS', 'freee連携', '初期トークン取得完了', logDetail);

  return {
    ok: true,
    companyId: companyId,
    companyName: comp.companyName || '',
    hasRefreshToken: hasRefreshToken,
    expiresAt: expiresAt,
    companyResolved: Boolean(comp.ok),
  };
}

function refreshFreeeAccessToken_(props) {
  var clientId = String(props.getProperty('FREEE_CLIENT_ID') || '').trim();
  var clientSecret = String(props.getProperty('FREEE_CLIENT_SECRET') || '').trim();
  var refreshToken = String(props.getProperty('FREEE_REFRESH_TOKEN') || '').trim();
  if (!clientId || !clientSecret || !refreshToken) {
    return {
      ok: false,
      message: 'refresh credentials not configured',
    };
  }

  var res = UrlFetchApp.fetch('https://accounts.secure.freee.co.jp/public_api/token', {
    method: 'post',
    contentType: 'application/x-www-form-urlencoded',
    payload: {
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    },
    muteHttpExceptions: true,
  });

  var code = res.getResponseCode();
  var text = res.getContentText() || '';
  if (code !== 200) {
    var errMsg = 'HTTP ' + code;
    try {
      var errObj = JSON.parse(text);
      if (errObj && (errObj.error_description || errObj.error)) {
        errMsg += ' (' + (errObj.error_description || errObj.error) + ')';
      }
    } catch (e) {}
    writeLog('GAS', 'freee連携', 'トークン更新エラー', errMsg);
    return { ok: false, status: code, message: 'freee token refresh failed: ' + errMsg };
  }

  var data = JSON.parse(text);
  if (!data || !data.access_token) {
    return { ok: false, status: 500, message: 'freee token response missing access_token' };
  }

  props.setProperty('FREEE_ACCESS_TOKEN', String(data.access_token));
  if (data.refresh_token) {
    // freeeはリフレッシュごとに新しいrefresh_tokenを発行するため必ず上書き保存
    props.setProperty('FREEE_REFRESH_TOKEN', String(data.refresh_token));
  }
  var expiresInSec = Number(data.expires_in) || 21600;
  props.setProperty('FREEE_ACCESS_TOKEN_EXPIRES_AT', String(Date.now() + expiresInSec * 1000));
  writeLog('GAS', 'freee連携', 'トークン自動更新', 'freeeアクセストークンを自動更新しました');
  return { ok: true, token: String(data.access_token), refreshed: true };
}

function getFreeeAccessToken_(props, forceRefresh) {
  var hasRefreshCreds = Boolean(
    String(props.getProperty('FREEE_CLIENT_ID') || '').trim() &&
      String(props.getProperty('FREEE_CLIENT_SECRET') || '').trim() &&
      String(props.getProperty('FREEE_REFRESH_TOKEN') || '').trim(),
  );
  var token = String(props.getProperty('FREEE_ACCESS_TOKEN') || '').trim();
  var expiresAt = Number(props.getProperty('FREEE_ACCESS_TOKEN_EXPIRES_AT') || 0);
  var isExpiredOrNear = expiresAt > 0 && Date.now() >= expiresAt - 5 * 60 * 1000;

  if (!forceRefresh && token && !isExpiredOrNear) {
    return { ok: true, token: token, refreshed: false, hasRefreshCreds: hasRefreshCreds };
  }
  if (hasRefreshCreds) {
    var refreshed = refreshFreeeAccessToken_(props);
    if (refreshed.ok) {
      return { ok: true, token: refreshed.token, refreshed: true, hasRefreshCreds: true };
    }
    return refreshed;
  }
  if (token) {
    return { ok: true, token: token, refreshed: false, hasRefreshCreds: false };
  }
  return { ok: false, message: 'freee credentials not configured' };
}

function fetchFreeeJsonWithAutoRefresh_(props, url) {
  var tok = getFreeeAccessToken_(props, false);
  if (!tok.ok) return tok;
  var tokenRefreshed = Boolean(tok.refreshed);

  var res = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: { Authorization: 'Bearer ' + tok.token },
    muteHttpExceptions: true,
  });
  var code = res.getResponseCode();
  var text = res.getContentText() || '';

  // 401 Unauthorized の場合でも「事業所にアクセスする権限がありません」はトークン期限切れではないため無駄にリフレッシュしない
  var isCompanyPermissionError =
    code === 401 && (text.indexOf('この事業所にアクセスする権限がありません') >= 0 || text.indexOf('company_id') >= 0);

  if (code === 401 && !isCompanyPermissionError && tok.hasRefreshCreds && !tokenRefreshed) {
    var retok = getFreeeAccessToken_(props, true);
    if (!retok.ok) return retok;
    tokenRefreshed = true;
    res = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: { Authorization: 'Bearer ' + retok.token },
      muteHttpExceptions: true,
    });
    code = res.getResponseCode();
    text = res.getContentText() || '';
  }

  if (code !== 200) {
    var errMsg = 'HTTP ' + code;
    try {
      var errObj = JSON.parse(text);
      if (errObj && errObj.errors && errObj.errors.length > 0 && errObj.errors[0].messages) {
        errMsg += ' (' + errObj.errors[0].messages.join(', ') + ')';
      } else if (errObj && errObj.message) {
        errMsg += ' (' + errObj.message + ')';
      }
    } catch (e) {}
    return { ok: false, status: code, message: errMsg, tokenRefreshed: tokenRefreshed };
  }

  return {
    ok: true,
    data: JSON.parse(text),
    tokenRefreshed: tokenRefreshed,
  };
}

function resolveFreeeCompanyId_(props, forceRefresh) {
  var existing = String(props.getProperty('FREEE_COMPANY_ID') || '').trim();
  if (existing && !forceRefresh) {
    return { ok: true, companyId: existing, tokenRefreshed: false };
  }

  var res = fetchFreeeJsonWithAutoRefresh_(props, 'https://api.freee.co.jp/api/1/companies');
  if (!res.ok) return res;
  var companies = (res.data && res.data.companies) || [];
  if (!companies.length || !companies[0].id) {
    return { ok: false, message: 'freee company_id not found' };
  }

  var matched = null;
  if (existing) {
    for (var i = 0; i < companies.length; i++) {
      if (String(companies[i].id) === existing) {
        matched = companies[i];
        break;
      }
    }
  }
  var chosen = matched || companies[0];
  var companyId = String(chosen.id);
  var replaced = Boolean(existing && !matched);
  props.setProperty('FREEE_COMPANY_ID', companyId);

  return {
    ok: true,
    companyId: companyId,
    companyName: String(chosen.display_name || ''),
    companies: companies,
    replaced: replaced,
    previousCompanyId: existing,
    tokenRefreshed: Boolean(res.tokenRefreshed),
  };
}

function fetchFreeeWalletTxns_(props) {
  var comp = resolveFreeeCompanyId_(props, false);
  if (!comp.ok) {
    writeLog(
      'GAS',
      'freee連携',
      comp.message === 'freee credentials not configured' ? 'スキップ' : 'エラー',
      comp.message || 'freee認証情報が未設定です',
    );
    return { ok: false, status: comp.status, message: comp.message || 'freee credentials not configured' };
  }

  var lookbackDays = Number(props.getProperty('FREEE_LOOKBACK_DAYS') || 30);
  if (!isFinite(lookbackDays) || lookbackDays < 1 || lookbackDays > 180) {
    lookbackDays = 30;
  }
  var since = Utilities.formatDate(
    new Date(Date.now() - 1000 * 60 * 60 * 24 * lookbackDays),
    'Asia/Tokyo',
    'yyyy-MM-dd',
  );
  var companyId = comp.companyId;
  var buildWalletTxnsUrl_ = function (cid) {
    return (
      'https://api.freee.co.jp/api/1/wallet_txns?company_id=' +
      encodeURIComponent(cid) +
      '&entry_side=income&start_date=' +
      since +
      '&limit=100'
    );
  };

  var apiRes = fetchFreeeJsonWithAutoRefresh_(props, buildWalletTxnsUrl_(companyId));
  var tokenRefreshed = Boolean(comp.tokenRefreshed || apiRes.tokenRefreshed);

  // 既存の FREEE_COMPANY_ID が誤っている（10桁の事業所番号など）場合、/api/1/companies から自動再取得して1回リトライ
  if (
    !apiRes.ok &&
    (apiRes.status === 401 || apiRes.status === 403) &&
    String(apiRes.message || '').indexOf('事業所') >= 0
  ) {
    var refreshedComp = resolveFreeeCompanyId_(props, true);
    if (refreshedComp.tokenRefreshed) tokenRefreshed = true;
    if (refreshedComp.ok && refreshedComp.companyId && refreshedComp.companyId !== companyId) {
      writeLog(
        'GAS',
        'freee連携',
        '事業所ID自動修正',
        'FREEE_COMPANY_ID を ' + companyId + ' → ' + refreshedComp.companyId + ' に修正して再取得しました',
      );
      companyId = refreshedComp.companyId;
      apiRes = fetchFreeeJsonWithAutoRefresh_(props, buildWalletTxnsUrl_(companyId));
      if (apiRes.tokenRefreshed) tokenRefreshed = true;
    }
  }

  if (!apiRes.ok) {
    var finalErrMsg = apiRes.message || 'HTTP ' + apiRes.status;
    if (apiRes.status === 401 || apiRes.status === 403) {
      finalErrMsg += ' [company_id=' + companyId + ']';
    }
    writeLog('GAS', 'freee連携', 'エラー', finalErrMsg);
    return {
      ok: false,
      status: apiRes.status,
      message: finalErrMsg,
      tokenRefreshed: tokenRefreshed,
    };
  }

  return {
    ok: true,
    txns: (apiRes.data && apiRes.data.wallet_txns) || [],
    lookbackDays: lookbackDays,
    tokenRefreshed: tokenRefreshed,
  };
}

/**
 * freee 同期・一覧表示の対象外とする入金を判定
 *   1. 「ﾆｼｶﾜ ﾖｳﾍｲ」（半角/全角カナ・ひらがな・スペース有無を吸収）
 *   2. 「ATM」から始まる入金（全角ＡＴＭ・大文字小文字・先頭スペースを吸収）
 */
function isExcludedFreeeDeposit_(rawDesc) {
  var s = String(rawDesc || '').trim();
  if (!s) return false;
  var half = toHalfWidthKatakana_(s).trim();
  var upper = half
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
    })
    .toUpperCase();
  if (upper.indexOf('ATM') === 0) {
    return true;
  }
  var compact = half.replace(/[\\s　]+/g, '');
  if (compact.indexOf('ﾆｼｶﾜﾖｳﾍｲ') >= 0) {
    return true;
  }
  return false;
}

function apiPreviewFreeeDeposits_() {
  var props = PropertiesService.getScriptProperties();
  var fetched = fetchFreeeWalletTxns_(props);
  if (!fetched.ok) return fetched;

  var txns = fetched.txns || [];
  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var profileSheet = resolveMemberSheet_(ss);
  var paymentSheet = resolvePaymentSheet_(ss);

  var profiles = readDisplayRows_(profileSheet);
  var existingPaymentRows = readDisplayRows_(paymentSheet);
  var existingPayments = parsePaymentRows_(existingPaymentRows);

  var processedIds = {};
  var processedMemos = [];
  existingPayments.forEach(function (p) {
    if (p.recordId) processedIds[String(p.recordId)] = true;
    if (p.memo) processedMemos.push(String(p.memo));
  });

  var items = [];
  var newCount = 0;
  var alreadyImportedCount = 0;

  txns.forEach(function (tx) {
    var txId = String(tx.id || '').trim();
    if (!txId) return;
    var desc = String(tx.description || '').trim();
    if (isExcludedFreeeDeposit_(desc)) return;
    var recordId = 'PAY-' + txId;
    var txnKey = 'freee:' + txId;
    var alreadyImported =
      Boolean(processedIds[recordId]) ||
      processedMemos.some(function (m) {
        return m.indexOf(txnKey) >= 0;
      });
    var matchedMember = findMemberByPayerName_(profiles, existingPayments, desc);
    var amount = Number(tx.amount || 0);
    var txDate = String(tx.date || Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd'));

    if (alreadyImported) {
      alreadyImportedCount++;
    } else {
      newCount++;
    }

    items.push({
      txId: txId,
      recordId: recordId,
      date: txDate,
      amount: amount,
      description: desc,
      payerName: toHalfWidthKatakana_(desc),
      matchedMemberNo: matchedMember ? String(matchedMember.memberNo || '') : '',
      matchedMemberName: matchedMember ? String(matchedMember.childName || '') : '',
      alreadyImported: alreadyImported,
    });
  });

  items.sort(function (a, b) {
    var dCmp = String(b.date || '').localeCompare(String(a.date || ''));
    if (dCmp !== 0) return dCmp;
    return String(b.txId || '').localeCompare(String(a.txId || ''));
  });

  return {
    ok: true,
    items: items,
    totalFetched: items.length,
    newCount: newCount,
    alreadyImportedCount: alreadyImportedCount,
    lookbackDays: fetched.lookbackDays,
    tokenRefreshed: Boolean(fetched.tokenRefreshed),
  };
}

function apiImportFreeeDeposits_(data) {
  var selected = (data && data.items) || [];
  if (!Array.isArray(selected) || selected.length === 0) {
    return { ok: false, message: '取り込む明細が選択されていません' };
  }
  var actor = String((data && data.actor) || 'アプリ').trim() || 'アプリ';

  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var paymentSheet = resolvePaymentSheet_(ss);
  var existingPaymentRows = readDisplayRows_(paymentSheet);
  var existingPayments = parsePaymentRows_(existingPaymentRows);

  var processedIds = {};
  var processedMemos = [];
  existingPayments.forEach(function (p) {
    if (p.recordId) processedIds[String(p.recordId)] = true;
    if (p.memo) processedMemos.push(String(p.memo));
  });

  var imported = 0;
  var matchedCount = 0;
  var unmatchedCount = 0;
  var skippedCount = 0;

  selected.forEach(function (item) {
    var txId = String((item && item.txId) || '').trim();
    if (!txId) return;
    var recordId = 'PAY-' + txId;
    var txnKey = 'freee:' + txId;
    var alreadyDone =
      Boolean(processedIds[recordId]) ||
      processedMemos.some(function (m) {
        return m.indexOf(txnKey) >= 0;
      });
    if (alreadyDone) {
      skippedCount++;
      return;
    }

    var rawPayer = String((item && item.payerName) || '').trim();
    if (isExcludedFreeeDeposit_(rawPayer)) {
      skippedCount++;
      return;
    }

    var rawMemberNo = String((item && item.memberNo) || '').trim();
    var memberNoCell = rawMemberNo ? toSheetMemberNoCell_(rawMemberNo) : '';
    var txDate = String((item && item.date) || Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd')).trim();
    var amount = Number((item && item.amount) || 0);
    var payerName = toHalfWidthKatakana_(rawPayer);
    var memoText = rawMemberNo
      ? 'freee選択取込 ' + txnKey
      : 'freee選択取込（会員未紐づけ） ' + txnKey;

    paymentSheet.appendRow([
      recordId,
      memberNoCell,
      txDate,
      '入金',
      '銀行振込',
      payerName,
      amount,
      memoText,
      'FALSE',
    ]);

    processedIds[recordId] = true;
    processedMemos.push(memoText);
    imported++;
    if (rawMemberNo) {
      matchedCount++;
    } else {
      unmatchedCount++;
    }
  });

  writeLog(
    actor,
    'freee連携',
    '選択入金取込',
    '新規 ' +
      imported +
      '件（会員紐づけ ' +
      matchedCount +
      '件 / 会員未紐づけ ' +
      unmatchedCount +
      '件' +
      (skippedCount > 0 ? ' / 重複スキップ ' + skippedCount + '件' : '') +
      '）',
  );

  return {
    ok: true,
    imported: imported,
    matchedCount: matchedCount,
    unmatchedCount: unmatchedCount,
    skippedCount: skippedCount,
  };
}

function syncFreeeDepositsHourly() {
  var props = PropertiesService.getScriptProperties();
  var fetched = fetchFreeeWalletTxns_(props);
  if (!fetched.ok) return fetched;

  var txns = fetched.txns || [];
  var tokenRefreshed = Boolean(fetched.tokenRefreshed);
  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var profileSheet = resolveMemberSheet_(ss);
  var paymentSheet = resolvePaymentSheet_(ss);

  var profiles = readDisplayRows_(profileSheet);
  var existingPaymentRows = readDisplayRows_(paymentSheet);
  var existingPayments = parsePaymentRows_(existingPaymentRows);

  var processedIds = {};
  var processedMemos = [];
  existingPayments.forEach(function (p) {
    if (p.recordId) processedIds[String(p.recordId)] = true;
    if (p.memo) processedMemos.push(String(p.memo));
  });

  var imported = 0;
  var matchedCount = 0;
  var unmatchedCount = 0;
  var skippedCount = 0;

  txns.forEach(function (tx) {
    var recordId = 'PAY-' + tx.id;
    var txnKey = 'freee:' + tx.id;
    var alreadyDone =
      Boolean(processedIds[recordId]) ||
      processedMemos.some(function (m) {
        return m.indexOf(txnKey) >= 0;
      });
    if (alreadyDone) {
      skippedCount++;
      return;
    }

    var desc = String(tx.description || '').trim();
    if (isExcludedFreeeDeposit_(desc)) {
      skippedCount++;
      return;
    }
    var matchedMember = findMemberByPayerName_(profiles, existingPayments, desc);
    var amount = Number(tx.amount || 0);
    var txDate = String(tx.date || Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd'));
    var memberNoCell = matchedMember ? toSheetMemberNoCell_(matchedMember.memberNo) : '';
    var memoText = matchedMember
      ? 'freee自動取込 ' + txnKey
      : 'freee自動取込（会員未紐づけ） ' + txnKey;

    paymentSheet.appendRow([
      recordId,
      memberNoCell,
      txDate,
      '入金',
      '銀行振込',
      toHalfWidthKatakana_(desc),
      amount,
      memoText,
      'FALSE',
    ]);

    processedIds[recordId] = true;
    processedMemos.push(memoText);
    imported++;
    if (matchedMember) {
      matchedCount++;
    } else {
      unmatchedCount++;
    }
  });

  writeLog(
    'GAS',
    'freee連携',
    '入金同期完了',
    '新規 ' +
      imported +
      '件（自動一致 ' +
      matchedCount +
      '件 / 会員未紐づけ ' +
      unmatchedCount +
      '件 / 取込済 ' +
      skippedCount +
      '件）',
  );
  return {
    ok: true,
    imported: imported,
    matchedCount: matchedCount,
    unmatchedCount: unmatchedCount,
    skippedCount: skippedCount,
    totalFetched: txns.length,
    tokenRefreshed: tokenRefreshed,
  };
}

function normalizeKanaForBankMatch_(raw) {
  var half = toHalfWidthKatakana_(raw || '');
  if (!half) return '';
  // 銀行明細に付与されやすい接頭語・記号を除去し、小書き半角カナを大書きへ統一
  var s = half
    .replace(/(ﾌﾘｺﾐ|振込|ｲﾝﾀｰﾈｯﾄ|ｺｳｻﾞ|ｶ\\)|\\(ｶ|ﾕ\\)|\\(ﾕ|ﾄﾞ\\)|\\(ﾄﾞ)/g, '')
    .replace(/[\\s　・･\\.\\-\\(\\)\\[\\]\\/\\\\_,:：]/g, '');
  var smallMap = {
    'ｧ': 'ｱ',
    'ｨ': 'ｲ',
    'ｩ': 'ｳ',
    'ｪ': 'ｴ',
    'ｫ': 'ｵ',
    'ｯ': 'ﾂ',
    'ｬ': 'ﾔ',
    'ｭ': 'ﾕ',
    'ｮ': 'ﾖ',
  };
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    out += smallMap[ch] || ch;
  }
  return out.toUpperCase();
}

function stripHalfWidthDakuten_(s) {
  return String(s || '').replace(/[ﾞﾟｰ]/g, '');
}

function bankNameMatches_(descNorm, descPlain, targetNorm, targetPlain) {
  if (!targetNorm || targetNorm.length < 2) return false;
  if (descNorm.indexOf(targetNorm) >= 0 || targetNorm.indexOf(descNorm) >= 0) {
    return true;
  }
  if (
    targetPlain &&
    targetPlain.length >= 2 &&
    descPlain &&
    (descPlain.indexOf(targetPlain) >= 0 || targetPlain.indexOf(descPlain) >= 0)
  ) {
    return true;
  }
  return false;
}

function findMemberByPayerName_(profiles, existingPayments, description) {
  var descNorm = normalizeKanaForBankMatch_(description);
  if (!descNorm) return null;
  var descPlain = stripHalfWidthDakuten_(descNorm);

  var headers = profiles[0] || [];
  var activeMembers = [];
  var memberByNo = {};
  for (var i = 1; i < profiles.length; i++) {
    var m = rowToMember_(profiles[i], i - 1, headers);
    if (!m.memberNo || m.deleted) continue;
    activeMembers.push(m);
    memberByNo[m.memberNo] = m;
  }

  // 優先1: 過去の入金履歴で紐づけ済みの振込名と一致（保護者の別名義振込なども自動学習）
  if (existingPayments && existingPayments.length > 0) {
    for (var j = existingPayments.length - 1; j >= 0; j--) {
      var p = existingPayments[j];
      if (!p || p.deleted || !p.memberNo || !p.payerName) continue;
      if (!memberByNo[p.memberNo]) continue;
      var histNorm = normalizeKanaForBankMatch_(p.payerName);
      var histPlain = stripHalfWidthDakuten_(histNorm);
      if (histNorm && (descNorm === histNorm || (descPlain && descPlain === histPlain))) {
        return { memberNo: p.memberNo, childName: memberByNo[p.memberNo].childName };
      }
    }
  }

  // 優先2: 会員名簿のふりがな・お子さま氏名・保護者氏名との一致（半角カナ・小書きカナ・濁点差吸収）
  var fullMatches = [];
  for (var k = 0; k < activeMembers.length; k++) {
    var mem = activeMembers[k];
    var candidates = [mem.furigana, mem.childName, mem.guardianName];
    var hit = false;
    for (var c = 0; c < candidates.length; c++) {
      var candNorm = normalizeKanaForBankMatch_(candidates[c]);
      var candPlain = stripHalfWidthDakuten_(candNorm);
      if (bankNameMatches_(descNorm, descPlain, candNorm, candPlain)) {
        hit = true;
        break;
      }
    }
    if (hit) {
      fullMatches.push(mem);
    }
  }
  if (fullMatches.length === 1) {
    return { memberNo: fullMatches[0].memberNo, childName: fullMatches[0].childName };
  }

  // 優先3: 姓ふりがな（2文字以上）での一意一致（同じ姓の別家族がいない場合のみ）
  var surnameMatches = [];
  for (var sIdx = 0; sIdx < activeMembers.length; sIdx++) {
    var sm = activeMembers[sIdx];
    var lastKana = sm.furiganaLast || (sm.furigana ? String(sm.furigana).split(/[\\s　]+/)[0] : '');
    var lastNorm = normalizeKanaForBankMatch_(lastKana);
    var lastPlain = stripHalfWidthDakuten_(lastNorm);
    if (lastNorm.length >= 2 && (descNorm.indexOf(lastNorm) >= 0 || (lastPlain.length >= 2 && descPlain.indexOf(lastPlain) >= 0))) {
      surnameMatches.push(sm);
    }
  }
  if (surnameMatches.length === 1) {
    return { memberNo: surnameMatches[0].memberNo, childName: surnameMatches[0].childName };
  }

  return null;
}

/**
 * 4. 公式LINE Webhook処理
 */
function handleLineWebhook_(payload) {
  var events = payload.events || [];
  events.forEach(function (ev) {
    if (ev.type !== 'message' || !ev.message || ev.message.type !== 'text') return;
    var userId = ev.source && ev.source.userId ? ev.source.userId : '';
    var text = String(ev.message.text || '').trim();
    var replyToken = ev.replyToken;

    var member = findMemberByLineId_(userId);
    if (!member) {
      replyLine_(replyToken, 'アトリエさんαです。LINE IDが会員名簿に未連携です。スタッフへお名前と会員番号をお伝えください。');
      return;
    }

    if (text.indexOf('チケット') >= 0 || text.indexOf('残高') >= 0) {
      var summary = getTicketSummaryForMember_(member.memberNo);
      replyLine_(replyToken, member.childName + 'さまのチケット残高\\n' + summary);
      return;
    }

    if (text.indexOf('空席') >= 0 || text.indexOf('スケジュール') >= 0 || text.indexOf('予約表') >= 0 || text.indexOf('予約帳') >= 0 || text.indexOf('予定') >= 0) {
      var seats = getUpcomingAvailabilityText_();
      var summary2 = getTicketSummaryForMember_(member.memberNo);
      replyLine_(replyToken, '【空席状況】\\n' + seats + '\\n\\n【チケット残高】\\n' + summary2 + '\\n\\nご予約は「予約 YYYY-MM-DD」と送信してください。');
      return;
    }

    var reserveMatch = text.match(/予約\\s*(\\d{4}-\\d{2}-\\d{2})/);
    if (reserveMatch) {
      var msg = processLineReservation_(member, reserveMatch[1]);
      replyLine_(replyToken, msg);
      return;
    }

    replyLine_(replyToken, '「空席確認」「チケット残高」「予約 YYYY-MM-DD」のいずれかを送信してください。');
  });
}

function findMemberByLineId_(lineId) {
  if (!lineId) return null;
  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var sheet = findSheetByAliases_(ss, MEMBER_SHEET_NAME, MEMBER_SHEET_LEGACY_NAMES);
  var rows = readDisplayRows_(sheet);
  var headers = rows[0] || [];
  for (var i = 1; i < rows.length; i++) {
    var m = rowToMember_(rows[i], i - 1, headers);
    if (m.lineId === lineId) {
      return { memberNo: m.memberNo, childName: m.childName };
    }
  }
  return null;
}

function getTicketSummaryForMember_(memberNo) {
  var ss = SpreadsheetApp.openById(CONFIG.MEMBER_SPREADSHEET_ID);
  var sheet = findOptionalSheetByAliases_(ss, TICKET_SHEET_NAME, TICKET_SHEET_LEGACY_NAMES);
  if (!sheet) return '残り回数: 0回';
  var tickets = parseTicketRows_(readDisplayRows_(sheet));
  var total = 0;
  var lines = [];
  for (var i = 0; i < tickets.length; i++) {
    if (!tickets[i].deleted && normalizeMemberNoMatch_(tickets[i].memberNo, memberNo) && Number(tickets[i].remainingCount || 0) > 0) {
      var rem = Number(tickets[i].remainingCount || 0);
      total += rem;
      lines.push('・' + tickets[i].ticketType + ': 残り' + rem + '回 (期限: ' + (tickets[i].expiresAt || 'なし') + ')');
    }
  }
  return lines.length > 0 ? '合計 残り' + total + '回\\n' + lines.join('\\n') : '有効なチケット残高がありません (0回)';
}

function getUpcomingAvailabilityText_() {
  var ss = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
  var sheet = findSheetByAliases_(ss, BOOKING_SHEET_NAME, BOOKING_SHEET_LEGACY_NAMES);
  var rows = readDisplayRows_(sheet);
  var today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  var lines = [];
  for (var i = 1; i < rows.length; i++) {
    var dateStr = String(rows[i][1] || '');
    if (!dateStr || dateStr < today) continue;
    var time = String(rows[i][2] || '');
    var cap = Number(rows[i][3] || 0);
    var waitCap = Number(rows[i][4] || 0);
    var participants = splitMulti_(rows[i][5]);
    var waitlist = splitMulti_(rows[i][6]);
    var free = Math.max(0, cap - participants.length);
    var status = free > 0 ? '空席 ' + free + '名' : 'キャンセル待ち(残' + Math.max(0, waitCap - waitlist.length) + '名)';
    lines.push(dateStr + ' ' + time + ' : ' + status);
    if (lines.length >= 8) break;
  }
  return lines.length > 0 ? lines.join('\\n') : '現在予定されている開催はありません。';
}

function processLineReservation_(member, targetDate) {
  var bookingSs = SpreadsheetApp.openById(CONFIG.BOOKING_SPREADSHEET_ID);
  var schedSheet = resolveBookingSheet_(bookingSs);
  var sRows = readDisplayRows_(schedSheet);
  for (var i = 1; i < sRows.length; i++) {
    if (String(sRows[i][1]) !== targetDate) continue;
    var scheduleId = String(sRows[i][0] || 'SCH-' + i);
    var res = apiReserveSchedule_({
      scheduleId: scheduleId,
      memberNo: member.memberNo,
      childName: member.childName,
      actor: 'LINE',
    });
    if (!res.ok) return res.error || '予約できませんでした。';
    if (res.outcome === 'confirmed') {
      return member.childName + 'さま、' + targetDate + ' (' + sRows[i][2] + ') のご予約が完了しました！';
    }
    return member.childName + 'さま、' + targetDate + ' は満席のため【キャンセル待ち】で受付いたしました。空きが出次第ご連絡いたします。';
  }
  return targetDate + ' の開催スケジュールが見つかりませんでした。';
}

function replyLine_(replyToken, text) {
  var token = PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN');
  if (!token || !replyToken) return;
  UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({
      replyToken: replyToken,
      messages: [{ type: 'text', text: text }],
    }),
    muteHttpExceptions: true,
  });
}

function writeLog(actor, category, action, detail) {
  try {
    var ss = SpreadsheetApp.openById(CONFIG.LOG_SPREADSHEET_ID);
    var sheet = ensureSheet_(ss, '操作変更履歴', HEADERS.LOG, true);
    var ts = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
    sheet.appendRow([ts, actor, category, action, detail]);
  } catch (err) {
    Logger.log('Log error: ' + err);
  }
}
`;
}
