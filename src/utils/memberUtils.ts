import type {MemberProfile, SchoolRecord} from '../types/atelier';

export const GENDER_OPTIONS = ['男の子', '女の子', '無回答'] as const;
export type MemberGender = (typeof GENDER_OPTIONS)[number] | '';

export const RELATION_PRESETS = [
  '母',
  '父',
  '祖母',
  '祖父',
  '兄',
  '姉',
  '叔母・伯母',
  '叔父・伯父',
  'ファミリーサポート',
] as const;

// よくある日本の苗字と読み（スペースなしフルネーム・ふりがなの自動分割推測用）
export const JAPANESE_SURNAME_READINGS: Record<string, string[]> = {
  // 3文字以上の姓
  佐々木: ['ささき'],
  長谷川: ['はせがわ'],
  五十嵐: ['いがらし'],
  久保田: ['くぼた'],
  大久保: ['おおくぼ'],
  小笠原: ['おがさわら'],
  小野寺: ['おのでら'],
  佐久間: ['さくま'],
  宇都宮: ['うつのみや'],
  海老原: ['えびはら'],
  大和田: ['おおわだ'],
  大河内: ['おおこうち', 'おおかわうち'],
  小早川: ['こばやかわ'],
  二階堂: ['にかいどう'],
  瀬戸口: ['せとぐち'],
  多々良: ['たたら'],
  東郷: ['とうごう'],
  一ノ瀬: ['いちのせ'],
  波多野: ['はたの'],
  日比野: ['ひびの'],
  伊奈: ['いな'],
  // 2文字の姓（頻出）
  佐藤: ['さとう'],
  鈴木: ['すずき'],
  高橋: ['たかはし'],
  田中: ['たなか'],
  伊藤: ['いとう'],
  渡辺: ['わたなべ'],
  渡邊: ['わたなべ'],
  渡邉: ['わたなべ'],
  山本: ['やまもと'],
  中村: ['なかむら'],
  小林: ['こばやし'],
  加藤: ['かとう'],
  吉田: ['よしだ'],
  山田: ['やまだ'],
  山口: ['やまぐち'],
  松本: ['まつもと'],
  井上: ['いのうえ'],
  木村: ['きむら'],
  斎藤: ['さいとう'],
  斉藤: ['さいとう'],
  齋藤: ['さいとう'],
  齊藤: ['さいとう'],
  清水: ['しみず'],
  山崎: ['やまざき', 'やまさき'],
  山﨑: ['やまざき', 'やまさき'],
  池田: ['いけだ'],
  橋本: ['はしもと'],
  阿部: ['あべ'],
  石川: ['いしかわ'],
  山下: ['やました'],
  中島: ['なかじま', 'なかしま'],
  中嶋: ['なかじま', 'なかしま'],
  石井: ['いしい'],
  小川: ['おがわ'],
  前田: ['まえだ'],
  岡田: ['おかだ'],
  藤田: ['ふじた'],
  後藤: ['ごとう'],
  近藤: ['こんどう'],
  村上: ['むらかみ'],
  遠藤: ['えんどう'],
  青木: ['あおき'],
  坂本: ['さかもと'],
  福田: ['ふくだ'],
  太田: ['おおた'],
  西村: ['にしむら'],
  藤井: ['ふじい'],
  金子: ['かねこ'],
  岡本: ['おかもと'],
  藤原: ['ふじわら', 'ふじはら'],
  中野: ['なかの'],
  三浦: ['みうら'],
  原田: ['はらだ'],
  中川: ['なかがわ'],
  松田: ['まつだ'],
  竹内: ['たけうち'],
  小野: ['おの'],
  田村: ['たむら'],
  中山: ['なかやま'],
  和田: ['わだ'],
  石田: ['いしだ'],
  森田: ['もりた'],
  上田: ['うえだ'],
  内田: ['うちだ'],
  柴田: ['しばた'],
  酒井: ['さかい'],
  宮崎: ['みやざき', 'みやさき'],
  横山: ['よこやま'],
  高木: ['たかぎ', 'たかき'],
  髙木: ['たかぎ', 'たかき'],
  安藤: ['あんどう'],
  宮本: ['みやもと'],
  大野: ['おおの'],
  小島: ['こじま', 'おじま'],
  谷口: ['たにぐち'],
  今井: ['いまい'],
  工藤: ['くどう'],
  高田: ['たかだ', 'たかた'],
  増田: ['ますだ'],
  丸山: ['まるやま'],
  杉山: ['すぎやま'],
  村田: ['むらた'],
  大塚: ['おおつか'],
  新井: ['あらい'],
  小山: ['こやま', 'おやま'],
  平野: ['ひらの'],
  藤本: ['ふじもと'],
  河野: ['こうの', 'かわの'],
  上野: ['うえの'],
  野口: ['のぐち'],
  武田: ['たけだ'],
  松井: ['まつい'],
  千葉: ['ちば'],
  岩崎: ['いわさき', 'いわざき'],
  木下: ['きのした'],
  野村: ['のむら'],
  松尾: ['まつお'],
  菊地: ['きくち'],
  菊池: ['きくち'],
  杉本: ['すぎもと'],
  大西: ['おおにし'],
  古川: ['ふるかわ'],
  浜田: ['はまだ'],
  濱田: ['はまだ'],
  久保: ['くぼ'],
  吉川: ['よしかわ', 'きっかわ'],
  山内: ['やまうち', 'やまのうち'],
  西川: ['にしかわ'],
  北村: ['きたむら'],
  安田: ['やすだ'],
  中田: ['なかた', 'なかだ'],
  川口: ['かわぐち'],
  平田: ['ひらた'],
  川崎: ['かわさき'],
  飯田: ['いいだ'],
  吉村: ['よしむら'],
  本田: ['ほんだ'],
  浅野: ['あさの'],
  岩田: ['いわた'],
  黒田: ['くろだ'],
  望月: ['もちづき'],
  菅原: ['すがわら', 'すがはら'],
  永井: ['ながい'],
  片山: ['かたやま'],
  矢野: ['やの'],
  水野: ['みずの'],
  田口: ['たぐち'],
  松岡: ['まつおか'],
  森本: ['もりもと'],
  荒木: ['あらき'],
  秋山: ['あきやま'],
  土屋: ['つちや'],
  樋口: ['ひぐち'],
  中西: ['なかにし'],
  吉岡: ['よしおか'],
  川上: ['かわかみ'],
  石原: ['いしはら'],
  大橋: ['おおはし'],
  松下: ['まつした'],
  馬場: ['ばば'],
  小池: ['こいけ'],
  松永: ['まつなが'],
  小泉: ['こいずみ'],
  大森: ['おおもり'],
  奥村: ['おくむら'],
  熊谷: ['くまがい', 'くまがや'],
  内山: ['うちやま'],
  星野: ['ほしの'],
  島田: ['しまだ'],
  須藤: ['すどう'],
  服部: ['はっとり'],
  小松: ['こまつ'],
  白井: ['しらい'],
  広瀬: ['ひろせ'],
  廣瀬: ['ひろせ'],
  沢田: ['さわだ'],
  澤田: ['さわだ'],
  大島: ['おおしま'],
  三宅: ['みやけ'],
  早川: ['はやかわ'],
  宮田: ['みやた'],
  尾崎: ['おざき'],
  石橋: ['いしばし'],
  篠原: ['しのはら'],
  萩原: ['はぎわら', 'はぎはら'],
  森下: ['もりした'],
  高野: ['たかの', 'こうの'],
  栗原: ['くりはら'],
  大竹: ['おおたけ'],
  小沢: ['おざわ'],
  小澤: ['おざわ'],
  関口: ['せきぐち'],
  市川: ['いちかわ'],
  田辺: ['たなべ'],
  田邊: ['たなべ'],
  神谷: ['かみや'],
  岡崎: ['おかざき'],
  大石: ['おおいし'],
  成田: ['なりた'],
  福島: ['ふくしま'],
  笠原: ['かさはら'],
  根本: ['ねもと'],
  関根: ['せきね'],
  堀内: ['ほりうち'],
  窪田: ['くぼた'],
  鶴田: ['つるた'],
  平井: ['ひらい'],
  長田: ['ながた', 'おさだ'],
  岩本: ['いわもと'],
  片岡: ['かたおか'],
  河合: ['かわい'],
  川村: ['かわむら'],
  北川: ['きたがわ'],
  黒木: ['くろき'],
  坂井: ['さかい'],
  桜井: ['さくらい'],
  櫻井: ['さくらい'],
  重田: ['しげた'],
  下村: ['しもむら'],
  白石: ['しらいし'],
  杉浦: ['すぎうら'],
  瀬川: ['せがわ'],
  相馬: ['そうま'],
  竹田: ['たけだ'],
  立花: ['たちばな'],
  谷本: ['たにもと'],
  塚本: ['つかもと'],
  寺田: ['てらだ'],
  戸田: ['とだ'],
  富田: ['とみた'],
  長尾: ['ながお'],
  永田: ['ながた'],
  西田: ['にしだ'],
  西山: ['にしやま'],
  沼田: ['ぬまた'],
  野田: ['のだ'],
  長谷: ['はせ'],
  花田: ['はなだ'],
  浜口: ['はまぐち'],
  早坂: ['はやさか'],
  原口: ['はらぐち'],
  平山: ['ひらやま'],
  深沢: ['ふかざわ', 'ふかさわ'],
  福井: ['ふくい'],
  福永: ['ふくなが'],
  藤沢: ['ふじさわ'],
  古谷: ['ふるや', 'ふるたに'],
  細川: ['ほそかわ'],
  細谷: ['ほそや'],
  堀田: ['ほった'],
  牧野: ['まきの'],
  増井: ['ますい'],
  町田: ['まちだ'],
  松浦: ['まつうら'],
  松村: ['まつむら'],
  三上: ['みかみ'],
  水谷: ['みずたに'],
  南野: ['みなみの'],
  宮下: ['みやした'],
  村井: ['むらい'],
  村山: ['むらやま'],
  茂木: ['もてぎ', 'もぎ'],
  本橋: ['もとはし'],
  矢口: ['やぐち'],
  柳沢: ['やなぎさわ'],
  柳田: ['やなぎだ', 'やなぎた'],
  山岸: ['やまぎし'],
  山中: ['やまなか'],
  横田: ['よこた'],
  米田: ['よねだ'],
  若林: ['わかばやし'],
  // 1文字の姓（代表的なもの）
  林: ['はやし'],
  森: ['もり'],
  原: ['はら'],
  関: ['せき'],
  辻: ['つじ'],
  堀: ['ほり'],
  菅: ['すが', 'かん'],
  岸: ['きし'],
  泉: ['いずみ'],
  岡: ['おか'],
  谷: ['たに'],
  橘: ['たちばな'],
  堺: ['さかい'],
  堤: ['つつみ'],
  秦: ['はた'],
  梶: ['かじ'],
  柳: ['やなぎ'],
  椿: ['つばき'],
  柴: ['しば'],
  南: ['みなみ'],
  東: ['あずま', 'ひがし'],
  西: ['にし'],
  北: ['きた'],
  星: ['ほし'],
  桂: ['かつら'],
  湊: ['みなと'],
  乾: ['いぬい'],
  伴: ['ばん'],
  佃: ['つくだ'],
  舘: ['たち'],
  館: ['たち'],
  城: ['じょう'],
  滝: ['たき'],
  瀧: ['たき'],
  沢: ['さわ'],
  澤: ['さわ'],
  牧: ['まき'],
  沖: ['おき'],
  巽: ['たつみ'],
};

function toHiragana(str: string): string {
  return String(str || '').replace(/[\u30a1-\u30f6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60),
  );
}

function isKanjiChar(ch: string): boolean {
  return /[\u4e00-\u9faf\u3400-\u4dbf々ヶヵ]/.test(ch);
}

function isKanaOnly(str: string): boolean {
  return /^[\u3040-\u309f\u30a0-\u30ffー]+$/.test(str);
}

/**
 * 生年月日（YYYY-MM-DD / YYYY/MM/DD）から日本の現行年度の学年を算出する。
 * 学校教育法に基づき、4月2日〜翌年4月1日生まれを同一学年として計算。
 */
export function calculateJapaneseGrade(birthDate: string, referenceDate = new Date()): string {
  const m = String(birthDate || '')
    .trim()
    .match(/(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/);
  if (!m) return '';
  const bYear = Number(m[1]);
  const bMonth = Number(m[2]);
  const bDay = Number(m[3]);
  if (!Number.isFinite(bYear) || bYear < 1900 || bMonth < 1 || bMonth > 12 || bDay < 1 || bDay > 31) {
    return '';
  }

  const jstParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(referenceDate)
    .split('-')
    .map(Number);
  const nowYear = jstParts[0];
  const nowMonth = jstParts[1];

  const currentFY = nowMonth >= 4 ? nowYear : nowYear - 1;
  const birthCohortFY = bMonth > 4 || (bMonth === 4 && bDay >= 2) ? bYear : bYear - 1;
  const cohortAge = currentFY - birthCohortFY;

  if (cohortAge <= 1) return '0歳児';
  if (cohortAge === 2) return '1歳児';
  if (cohortAge === 3) return '2歳児';
  if (cohortAge === 4) return '年少';
  if (cohortAge === 5) return '年中';
  if (cohortAge === 6) return '年長';
  if (cohortAge >= 7 && cohortAge <= 12) return `小学${cohortAge - 6}年`;
  if (cohortAge >= 13 && cohortAge <= 15) return `中学${cohortAge - 12}年`;
  if (cohortAge >= 16 && cohortAge <= 18) return `高校${cohortAge - 15}年`;
  return '一般';
}

/**
 * 電話番号・連絡先の正規化:
 * - 全角数字・ハイフンを半角へ変換
 * - Googleスプレッドシート等で先頭の0が欠落した9〜10桁の番号に先頭0を補完
 */
export function normalizeJapanPhone(raw: string): string {
  const s = String(raw || '')
    .trim()
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[－ー―‐]/g, '-')
    .replace(/\s+/g, '');
  if (!s) return '';
  if (s.startsWith('0') || s.startsWith('+')) return s;
  const digits = s.replace(/\D/g, '');
  if (/^[1-9]/.test(s) && (digits.length === 9 || digits.length === 10)) {
    return `0${s}`;
  }
  return s;
}

/**
 * 性別表記を「男の子」「女の子」「無回答」に統一
 */
export function normalizeGender(raw: string): MemberGender {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (v === '男の子' || v === '男' || v === '男性' || v === '男子' || /^boy|male$/i.test(v)) {
    return '男の子';
  }
  if (v === '女の子' || v === '女' || v === '女性' || v === '女子' || /^girl|female$/i.test(v)) {
    return '女の子';
  }
  if (v === '無回答' || v === '未回答' || v === '回答しない' || v === 'その他') {
    return '無回答';
  }
  return '';
}

/**
 * 「お子さまの名前」と「ふりがな」から姓・名（漢字＆ふりがな）を高精度に推測分割する
 */
export function inferJapaneseNameSplit(
  fullName: string,
  furigana = '',
  hintLastName = '',
): {
  lastName: string;
  firstName: string;
  furiganaLast: string;
  furiganaFirst: string;
} {
  const cleanName = String(fullName || '')
    .trim()
    .replace(/\u3000+/g, ' ')
    .replace(/\s+/g, ' ');
  const cleanKana = String(furigana || '')
    .trim()
    .replace(/\u3000+/g, ' ')
    .replace(/\s+/g, ' ');
  const normKana = toHiragana(cleanKana.replace(/\s+/g, ''));

  let lastName = '';
  let firstName = '';
  let matchedReadingLen = 0;

  // 1. 名前がスペース区切りされている場合はそのまま分割
  if (cleanName.includes(' ')) {
    const parts = cleanName.split(' ').filter(Boolean);
    lastName = parts[0] || '';
    firstName = parts.slice(1).join(' ');
  } else if (cleanName.length >= 2) {
    const hint = String(hintLastName || '').trim();
    // 1a. 親/子など既知の姓ヒントと前方一致する場合
    if (hint && cleanName.startsWith(hint) && cleanName.length > hint.length) {
      lastName = hint;
      firstName = cleanName.slice(hint.length);
    }

    // 1b. 姓辞書とふりがな前方一致の両方で最も確度の高い分割を探索（長い姓から優先）
    if (!lastName) {
      for (const len of [3, 2, 1]) {
        if (cleanName.length <= len) continue;
        const cand = cleanName.slice(0, len);
        const readings = JAPANESE_SURNAME_READINGS[cand];
        if (!readings) continue;
        if (normKana) {
          const hit = readings.find(
            (r) => normKana.startsWith(r) && normKana.length > r.length,
          );
          if (hit) {
            lastName = cand;
            firstName = cleanName.slice(len);
            matchedReadingLen = hit.length;
            break;
          }
        }
      }
    }

    // 1c. 漢字 → ひらがな/カタカナの境界（例: 山田あおい、佐藤リサ）
    if (!lastName) {
      let kanjiPrefixLen = 0;
      while (kanjiPrefixLen < cleanName.length && isKanjiChar(cleanName[kanjiPrefixLen])) {
        kanjiPrefixLen++;
      }
      if (
        kanjiPrefixLen >= 1 &&
        kanjiPrefixLen <= 3 &&
        kanjiPrefixLen < cleanName.length &&
        isKanaOnly(cleanName.slice(kanjiPrefixLen))
      ) {
        lastName = cleanName.slice(0, kanjiPrefixLen);
        firstName = cleanName.slice(kanjiPrefixLen);
      }
    }

    // 1d. ふりがななし（または読み未一致）の場合の姓辞書マッチ（3文字→2文字→1文字）
    if (!lastName) {
      for (const len of [3, 2, 1]) {
        if (cleanName.length <= len) continue;
        const cand = cleanName.slice(0, len);
        if (JAPANESE_SURNAME_READINGS[cand]) {
          lastName = cand;
          firstName = cleanName.slice(len);
          break;
        }
      }
    }

    // 1e. 汎用文字数ヒューリスティック（日本の氏名は2文字姓が最頻）
    if (!lastName) {
      if (cleanName.length === 2) {
        lastName = cleanName.slice(0, 1);
        firstName = cleanName.slice(1);
      } else if (cleanName.length === 3) {
        lastName = cleanName.slice(0, 2);
        firstName = cleanName.slice(2);
      } else if (cleanName.length === 4) {
        lastName = cleanName.slice(0, 2);
        firstName = cleanName.slice(2);
      } else {
        lastName = cleanName.slice(0, 2);
        firstName = cleanName.slice(2);
      }
    }
  } else if (cleanName) {
    lastName = cleanName;
  }

  // 2. ふりがなの分割
  let furiganaLast = '';
  let furiganaFirst = '';

  if (cleanKana.includes(' ')) {
    const kParts = cleanKana.split(' ').filter(Boolean);
    furiganaLast = kParts[0] || '';
    furiganaFirst = kParts.slice(1).join(' ');
  } else if (cleanKana) {
    // 2a. 姓辞書で一致した読み長を使用
    if (matchedReadingLen > 0 && matchedReadingLen < cleanKana.length) {
      furiganaLast = cleanKana.slice(0, matchedReadingLen);
      furiganaFirst = cleanKana.slice(matchedReadingLen);
    }

    // 2b. 確定した姓が辞書にあればその読みで前方一致
    if (!furiganaLast && lastName && JAPANESE_SURNAME_READINGS[lastName]) {
      const hit = JAPANESE_SURNAME_READINGS[lastName].find(
        (r) => normKana.startsWith(r) && normKana.length > r.length,
      );
      if (hit) {
        furiganaLast = cleanKana.slice(0, hit.length);
        furiganaFirst = cleanKana.slice(hit.length);
      }
    }

    // 2c. 名がかな表記（例: あおい / リサ）ならふりがな末尾一致で正確に分割
    if (!furiganaLast && firstName && isKanaOnly(firstName)) {
      const firstHira = toHiragana(firstName);
      if (normKana.endsWith(firstHira) && normKana.length > firstHira.length) {
        const splitPos = cleanKana.length - firstHira.length;
        furiganaLast = cleanKana.slice(0, splitPos);
        furiganaFirst = cleanKana.slice(splitPos);
      }
    }

    // 2d. 姓がかな表記ならふりがな前方一致
    if (!furiganaLast && lastName && isKanaOnly(lastName)) {
      const lastHira = toHiragana(lastName);
      if (normKana.startsWith(lastHira) && normKana.length > lastHira.length) {
        furiganaLast = cleanKana.slice(0, lastHira.length);
        furiganaFirst = cleanKana.slice(lastHira.length);
      }
    }

    // 2e. 漢字文字数比率に基づくフォールバック分割
    if (!furiganaLast && cleanKana.length >= 2) {
      const totalNameLen = lastName.length + firstName.length;
      if (lastName && firstName && totalNameLen > 0) {
        const ratio = lastName.length / totalNameLen;
        const pos = Math.max(1, Math.min(cleanKana.length - 1, Math.round(cleanKana.length * ratio)));
        furiganaLast = cleanKana.slice(0, pos);
        furiganaFirst = cleanKana.slice(pos);
      } else {
        const pos = Math.max(1, Math.floor(cleanKana.length / 2));
        furiganaLast = cleanKana.slice(0, pos);
        furiganaFirst = cleanKana.slice(pos);
      }
    } else if (!furiganaLast) {
      furiganaLast = cleanKana;
    }
  }

  return {lastName, firstName, furiganaLast, furiganaFirst};
}

/**
 * フルネームを姓・名に分割（スペースなしの場合は推測分割）
 */
export function splitFullName(
  fullName: string,
  furigana = '',
  hintLastName = '',
): {lastName: string; firstName: string} {
  const res = inferJapaneseNameSplit(fullName, furigana, hintLastName);
  return {lastName: res.lastName, firstName: res.firstName};
}

/**
 * 姓・名から表示用フルネームを結合
 */
export function combineFullName(lastName: string, firstName: string, fallback = ''): string {
  const l = String(lastName || '').trim();
  const f = String(firstName || '').trim();
  if (l && f) return `${l} ${f}`;
  if (l || f) return l || f;
  return String(fallback || '').trim();
}

// ==========================================
// 学校名 → マスタ「学校」項目への推測置換
// ==========================================
function normalizeSchoolKey(raw: string): string {
  let s = String(raw || '')
    .trim()
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[\s\u3000・･\-ー－―()（）「」]/g, '')
    .replace(/[ヶケヵ]/g, 'ヶ')
    .replace(/[がガ]/g, 'が');

  // 漢数字・アラビア数字の揺れを吸収（第一 / 第1 など）
  const kanjiNums: Record<string, string> = {
    '1': '一',
    '2': '二',
    '3': '三',
    '4': '四',
    '5': '五',
    '6': '六',
    '7': '七',
    '8': '八',
    '9': '九',
    '10': '十',
  };
  s = s.replace(/第(10|[1-9])/g, (_, n) => `第${kanjiNums[n] || n}`);
  s = s.replace(/^(10|[1-9])(小|中|小学校|中学校)$/, (_, n, suf) => `第${kanjiNums[n] || n}${suf}`);

  return s.toLowerCase();
}

function stripSchoolPrefix(norm: string): string {
  return norm
    .replace(/^(神奈川県|神奈川)?(茅ヶ崎市立|平塚市立|藤沢市立|寒川町立|茅ヶ崎市|平塚市|藤沢市|寒川町|市立|町立|私立|学校法人[^学園]*学園|認定こども園|幼保連携型認定こども園|社会福祉法人[^会]*会)/, '')
    .trim();
}

function expandSchoolAbbrev(core: string): string {
  if (/小学校$|中学校$|幼稚園$|保育園$|保育所$|こども園$|学園$/.test(core)) return core;
  if (core.endsWith('小')) return `${core.slice(0, -1)}小学校`;
  if (core.endsWith('中')) return `${core.slice(0, -1)}中学校`;
  if (core.endsWith('幼')) return `${core.slice(0, -1)}幼稚園`;
  if (core.endsWith('保')) return `${core.slice(0, -1)}保育園`;
  return core;
}

function detectSchoolKind(norm: string): 'es' | 'jhs' | 'kinder' | 'nursery' | '' {
  if (norm.includes('小学校') || norm.endsWith('小')) return 'es';
  if (norm.includes('中学校') || norm.endsWith('中')) return 'jhs';
  if (norm.includes('幼稚園') || norm.endsWith('幼')) return 'kinder';
  if (norm.includes('保育園') || norm.includes('保育所') || norm.includes('こども園') || norm.endsWith('保')) {
    return 'nursery';
  }
  return '';
}

function detectMunicipalityHint(text: string): string {
  const s = String(text || '');
  if (s.includes('茅ヶ崎') || s.includes('茅ケ崎') || s.includes('茅が崎')) return '茅ヶ崎市';
  if (s.includes('平塚')) return '平塚市';
  if (s.includes('藤沢')) return '藤沢市';
  if (s.includes('寒川')) return '寒川町';
  return '';
}

/**
 * 学校名から標準の呼称（略称）を自動生成する
 * 例: 「茅ヶ崎市立茅ヶ崎小学校」→「茅ヶ崎小」、「茅ヶ崎市立第一中学校」→「第一中」
 */
export function deriveSchoolShortName(fullName: string): string {
  const trimmed = String(fullName || '').trim();
  if (!trimmed) return '';
  let s = trimmed
    .replace(
      /^(神奈川県|神奈川)?(茅ヶ崎市立|平塚市立|藤沢市立|寒川町立|茅ヶ崎市|平塚市|藤沢市|寒川町|市立|町立|私立)/,
      '',
    )
    .replace(/^(幼保連携型認定こども園|認定こども園)\s*/, '')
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

/**
 * 学校名からマスタの「呼称」を優先取得（未設定時は自動短縮）
 */
export function resolveSchoolShortName(schoolName: string, schools: SchoolRecord[]): string {
  const trimmed = String(schoolName || '').trim();
  if (!trimmed) return '';
  if (Array.isArray(schools) && schools.length > 0) {
    const exact = schools.find((s) => s.name === trimmed || (s.shortName && s.shortName === trimmed));
    if (exact) {
      return (exact.shortName || '').trim() || deriveSchoolShortName(exact.name);
    }
    const norm = normalizeSchoolKey(trimmed);
    const byNorm = schools.find(
      (s) =>
        normalizeSchoolKey(s.name) === norm ||
        (s.shortName && normalizeSchoolKey(s.shortName) === norm),
    );
    if (byNorm) {
      return (byNorm.shortName || '').trim() || deriveSchoolShortName(byNorm.name);
    }
  }
  return deriveSchoolShortName(trimmed);
}

/**
 * 学年をコンパクト表記に変換（例: 「小学1年」→「小１」、「中学2年」→「中２」）
 */
export function formatShortGrade(grade: string): string {
  const raw = String(grade || '').trim();
  if (!raw) return '';
  const half = raw.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  const toFullWidthDigit = (d: string) =>
    d.replace(/[0-9]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0xfee0));

  const esMatch = half.match(/^(?:小学|小)([1-6])年?$/);
  if (esMatch) return `小${toFullWidthDigit(esMatch[1])}`;
  const jhsMatch = half.match(/^(?:中学|中)([1-3])年?$/);
  if (jhsMatch) return `中${toFullWidthDigit(jhsMatch[1])}`;
  const hsMatch = half.match(/^(?:高校|高)([1-3])年?$/);
  if (hsMatch) return `高${toFullWidthDigit(hsMatch[1])}`;
  return raw;
}

/**
 * 学年ソート用の数値ランク（小さいほど低年齢・低学年）
 */
export function getGradeSortRank(grade: string, birthDate = ''): number {
  const effective = String(grade || '').trim() || (birthDate ? calculateJapaneseGrade(birthDate) : '');
  const half = effective.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  if (!half) return 99;
  if (half.includes('0歳')) return 0;
  if (half.includes('1歳')) return 1;
  if (half.includes('2歳')) return 2;
  if (half.includes('年少')) return 3;
  if (half.includes('年中')) return 4;
  if (half.includes('年長')) return 5;
  const es = half.match(/^(?:小学|小)([1-6])年?$/);
  if (es) return 5 + Number(es[1]); // 6..11
  const jhs = half.match(/^(?:中学|中)([1-3])年?$/);
  if (jhs) return 11 + Number(jhs[1]); // 12..14
  const hs = half.match(/^(?:高校|高)([1-3])年?$/);
  if (hs) return 14 + Number(hs[1]); // 15..17
  if (half.includes('一般')) return 18;
  return 90;
}

/**
 * 性別シンボル（男の子: ♂️ / 女の子: ♀️ / その他: 空）
 */
export function formatGenderSymbol(gender: string): string {
  const g = normalizeGender(gender);
  if (g === '男の子') return '♂️';
  if (g === '女の子') return '♀️';
  return '';
}

/**
 * 会員の名（下の名前）のふりがなを取得
 */
export function getFirstNameFurigana(member: {
  childName?: string;
  furigana?: string;
  furiganaFirst?: string;
}): string {
  const direct = String(member.furiganaFirst || '').trim();
  if (direct) return direct;
  const inferred = inferJapaneseNameSplit(member.childName || '', member.furigana || '');
  return inferred.furiganaFirst || String(member.furigana || '').trim();
}

/**
 * 会員の名（下の名前）に漢字が含まれているかを判定
 */
export function hasKanjiInFirstName(member: {
  childFirstName?: string;
  childName?: string;
  furigana?: string;
}): boolean {
  const directFirst = String(member.childFirstName || '').trim();
  const firstName =
    directFirst ||
    inferJapaneseNameSplit(member.childName || '', member.furigana || '').firstName;
  if (!firstName) return false;
  return Array.from(firstName).some(isKanjiChar);
}

/**
 * 入力された学校名（略称・呼称・市立省略・表記揺れ含む）をマスタ「学校」シートの正式名称に推測置換する。
 * 確信度の高い一致がない場合は元の値をそのまま返す。
 */
export function matchSchoolFromMaster(
  rawSchoolName: string,
  schools: SchoolRecord[],
  memberAddress = '',
): string {
  const trimmed = String(rawSchoolName || '').trim();
  if (!trimmed || !Array.isArray(schools) || schools.length === 0) return trimmed;

  const activeSchools = schools.filter((s) => !s.deleted);
  const pool = activeSchools.length > 0 ? activeSchools : schools;

  // 1. 正式名称または呼称の完全一致
  const exact = pool.find((s) => s.name === trimmed || (s.shortName && s.shortName === trimmed));
  if (exact) return exact.name;

  const normInput = normalizeSchoolKey(trimmed);
  if (!normInput || normInput.length < 2) return trimmed;

  // 2. 正規化後の完全一致（正式名称または呼称）
  const normExact = pool.find(
    (s) =>
      normalizeSchoolKey(s.name) === normInput ||
      (s.shortName && normalizeSchoolKey(s.shortName) === normInput),
  );
  if (normExact) return normExact.name;

  const cityHint = detectMunicipalityHint(trimmed) || detectMunicipalityHint(memberAddress);
  const inputKind = detectSchoolKind(normInput);
  const inputCore = expandSchoolAbbrev(stripSchoolPrefix(normInput));
  const inputStem = inputCore.replace(/(小学校|中学校|幼稚園|保育園|保育所|認定こども園|こども園)$/, '');

  const pickBest = (candidates: SchoolRecord[]): string | null => {
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0].name;
    if (cityHint) {
      const cityMatched = candidates.filter(
        (c) =>
          c.municipality === cityHint ||
          (c.address || '').includes(cityHint.replace(/[市町]$/, '')) ||
          c.name.includes(cityHint.replace(/[市町]$/, '')),
      );
      if (cityMatched.length === 1) return cityMatched[0].name;
      if (cityMatched.length > 1) return cityMatched[0].name;
    }
    return null;
  };

  // 3. 接頭辞除去＋略称展開後の完全一致（例: 「茅ヶ崎小」→「茅ヶ崎市立茅ヶ崎小学校」、「第一中」→住所から該当市の第一中学校）
  const coreMatches = pool.filter((s) => {
    const sNorm = normalizeSchoolKey(s.name);
    const sCore = stripSchoolPrefix(sNorm);
    const shortNorm = s.shortName ? expandSchoolAbbrev(normalizeSchoolKey(s.shortName)) : '';
    return sCore === inputCore || sNorm === inputCore || (shortNorm && shortNorm === inputCore);
  });
  const bestCore = pickBest(coreMatches);
  if (bestCore) return bestCore;

  // 4. 種別が互換で、語幹（例: 「浜須賀」+「小」や「アレセイア」）が一致する候補を検索
  if (inputStem.length >= 2) {
    const stemMatches = pool.filter((s) => {
      const sNorm = normalizeSchoolKey(s.name);
      const sKind = detectSchoolKind(sNorm);
      if (inputKind && sKind && inputKind !== sKind) {
        const bothPre =
          (inputKind === 'kinder' || inputKind === 'nursery') &&
          (sKind === 'kinder' || sKind === 'nursery');
        if (!bothPre) return false;
      }
      const sCore = stripSchoolPrefix(sNorm);
      const sStem = sCore.replace(/(小学校|中学校|幼稚園|保育園|保育所|認定こども園|こども園)$/, '');
      if (!sStem) return false;
      return sStem === inputStem || sCore.includes(inputCore) || sStem.includes(inputStem);
    });

    const exactStemMatches = stemMatches.filter((s) => {
      const sStem = stripSchoolPrefix(normalizeSchoolKey(s.name)).replace(
        /(小学校|中学校|幼稚園|保育園|保育所|認定こども園|こども園)$/,
        '',
      );
      return sStem === inputStem;
    });

    const bestStem = pickBest(exactStemMatches.length > 0 ? exactStemMatches : stemMatches);
    if (bestStem) return bestStem;
  }

  return trimmed;
}

/**
 * カンマ・読点・改行区切りまたは配列から重複なしの文字列配列を生成
 */
export function parseStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
      const s = String(item ?? '').trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    }
    return out;
  }
  const str = String(raw ?? '').trim();
  if (!str) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of str.split(/[,、，\n]+/)) {
    const s = part.trim();
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

/**
 * 会員番号の表記揺れ（AT-0001 / 1 / at-1 など）を吸収して一致判定
 */
export function normalizeMemberIdMatch(input: string, candidate: string): boolean {
  const toHalf = (v: string) =>
    String(v || '')
      .trim()
      .replace(/^'+/, '')
      .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/[ー―‐−]/g, '-')
      .toUpperCase();
  const a = toHalf(input);
  const b = toHalf(candidate);
  if (!a || !b) return false;
  if (a === b) return true;
  const digitsA = a.replace(/^(?:AT|MEM|M)-?/i, '');
  const digitsB = b.replace(/^(?:AT|MEM|M)-?/i, '');
  if (/^\d+$/.test(digitsA) && /^\d+$/.test(digitsB)) {
    return Number(digitsA) === Number(digitsB);
  }
  return false;
}

/**
 * 指定された会員番号リスト（seedMemberNos）を起点に、「家族」項目でつながる全家族会員を解決する。
 * - 会員番号指定（AT-0002 等）による双方向リンク
 * - 同じ家族グループ名/ID（例: 稲垣家 など）を共有する会員同士のリンク
 * の両方に対応し、削除済み会員は除外する。
 */
export function resolveFamilyMembers<
  T extends {
    memberNo: string;
    childName?: string;
    familyMemberNos?: string[];
    sortOrder?: number;
    deleted?: boolean;
  },
>(seedMemberNos: string[], allMembers: T[]): T[] {
  const active = allMembers.filter((m) => !m.deleted && Boolean(m.memberNo));
  if (active.length === 0 || seedMemberNos.length === 0) return [];

  const byMemberNo = new Map<string, T>();
  for (const m of active) {
    byMemberNo.set(m.memberNo, m);
  }

  const findMemberByToken = (token: string): T | undefined => {
    const trimmed = token.trim();
    if (!trimmed) return undefined;
    for (const m of active) {
      if (normalizeMemberIdMatch(trimmed, m.memberNo)) return m;
    }
    for (const m of active) {
      if (m.childName && m.childName.trim() === trimmed) return m;
    }
    return undefined;
  };

  // Build undirected adjacency graph among active members
  const adj = new Map<string, Set<string>>();
  for (const m of active) {
    adj.set(m.memberNo, new Set<string>());
  }
  const sharedTokens = new Map<string, string[]>();

  for (const m of active) {
    const tokens = parseStringList(m.familyMemberNos || []);
    for (const tok of tokens) {
      const target = findMemberByToken(tok);
      if (target && target.memberNo !== m.memberNo) {
        adj.get(m.memberNo)?.add(target.memberNo);
        adj.get(target.memberNo)?.add(m.memberNo);
      } else if (!target) {
        const key = tok.toLowerCase();
        const bucket = sharedTokens.get(key) || [];
        if (!bucket.includes(m.memberNo)) bucket.push(m.memberNo);
        sharedTokens.set(key, bucket);
      }
    }
  }

  // Connect members sharing the same custom family label/code
  for (const group of sharedTokens.values()) {
    if (group.length < 2) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        adj.get(group[i])?.add(group[j]);
        adj.get(group[j])?.add(group[i]);
      }
    }
  }

  // BFS starting from seedMemberNos (preserve seed order first)
  const visited = new Set<string>();
  const seedOrdered: T[] = [];
  const queue: string[] = [];

  for (const rawSeed of parseStringList(seedMemberNos)) {
    const matched = findMemberByToken(rawSeed);
    if (matched && !visited.has(matched.memberNo)) {
      visited.add(matched.memberNo);
      seedOrdered.push(matched);
      queue.push(matched.memberNo);
    }
  }

  const extra: T[] = [];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    const neighbors = adj.get(curr);
    if (!neighbors) continue;
    for (const nextNo of neighbors) {
      if (!visited.has(nextNo)) {
        visited.add(nextNo);
        const nextMember = byMemberNo.get(nextNo);
        if (nextMember) {
          extra.push(nextMember);
          queue.push(nextNo);
        }
      }
    }
  }

  extra.sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999));
  return [...seedOrdered, ...extra];
}

// ============================================================
// 3桁会員番号・日時・同姓同名・チケットマスタ・入金残高ヘルパー
// ============================================================

export const TICKET_SLOT_OPTIONS = [
  'クラス１（15:00-16:15）のみ',
  'クラス２（16:30-17:45）のみ',
  '全時間枠（クラス１ 15:00-16:15 / クラス２ 16:30-17:45）',
  '保険料（全クラス共通・年間）',
] as const;

export const LEGACY_DEFAULT_TICKET_MASTER_NAMES = [
  '初回チケット',
  '単日チケット',
  '短日チケット',
  '5回チケット',
  '10回チケット',
  'スタッフ専用チケット',
] as const;

export function isLegacyDefaultTicketMasterSet(list: Array<{name: string}>): boolean {
  if (!list || list.length === 0) return false;
  const legacySet = new Set<string>(LEGACY_DEFAULT_TICKET_MASTER_NAMES);
  return list.every((item) => legacySet.has(String(item.name || '').trim()));
}

export const DEFAULT_TICKET_MASTERS = [
  // クラス１専用チケット
  {
    name: 'クラス１ 初回チケット',
    availableSlots: 'クラス１（15:00-16:15）のみ',
    usableCount: 1,
    validityRule: '初回予約日のみ',
    price: 2500,
    deleted: false,
  },
  {
    name: 'クラス１ 短日チケット',
    availableSlots: 'クラス１（15:00-16:15）のみ',
    usableCount: 1,
    validityRule: '1か月',
    price: 3500,
    deleted: false,
  },
  {
    name: 'クラス１ 5回チケット',
    availableSlots: 'クラス１（15:00-16:15）のみ',
    usableCount: 5,
    validityRule: '4か月',
    price: 15000,
    deleted: false,
  },
  {
    name: 'クラス１ スタッフ専用チケット',
    availableSlots: 'クラス１（15:00-16:15）のみ',
    usableCount: 1,
    validityRule: '1年',
    price: 10000,
    deleted: false,
  },
  // クラス２専用チケット
  {
    name: 'クラス２ 初回チケット',
    availableSlots: 'クラス２（16:30-17:45）のみ',
    usableCount: 1,
    validityRule: '初回予約日のみ',
    price: 3000,
    deleted: false,
  },
  {
    name: 'クラス２ 短日チケット',
    availableSlots: 'クラス２（16:30-17:45）のみ',
    usableCount: 1,
    validityRule: '1か月',
    price: 4000,
    deleted: false,
  },
  {
    name: 'クラス２ 5回チケット',
    availableSlots: 'クラス２（16:30-17:45）のみ',
    usableCount: 5,
    validityRule: '4か月',
    price: 18500,
    deleted: false,
  },
  {
    name: 'クラス２ 10回チケット',
    availableSlots: 'クラス２（16:30-17:45）のみ',
    usableCount: 10,
    validityRule: '6か月',
    price: 35000,
    deleted: false,
  },
  {
    name: 'クラス２ スタッフ専用チケット',
    availableSlots: 'クラス２（16:30-17:45）のみ',
    usableCount: 1,
    validityRule: '1年',
    price: 10000,
    deleted: false,
  },
  // 保険料
  {
    name: '保険料',
    availableSlots: '保険料（全クラス共通・年間）',
    usableCount: 0,
    validityRule: '年間（年度末まで有効）',
    price: 1200,
    deleted: false,
  },
];

/**
 * 会員番号を3桁のゼロ埋め数字文字列（001, 002, ...）に正規化する
 */
export function formatMemberNo3Digit(raw: string | number | undefined): string {
  const s = String(raw ?? '')
    .trim()
    .replace(/^'+/, '')
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[ー―‐−]/g, '-');
  if (!s) return '';
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n) && n > 0) return String(n).padStart(3, '0');
  }
  const m = s.match(/^(?:AT|MEM|M)-?0*(\d+)$/i);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 0) return String(n).padStart(3, '0');
  }
  return s;
}

/**
 * 既存の会員番号群から重複しない次の3桁会員番号（001〜）を採番する
 */
export function allocateNextMemberNo3Digit(existingNos: string[]): string {
  let maxNum = 0;
  const used = new Set<string>();
  for (const raw of existingNos) {
    const formatted = formatMemberNo3Digit(raw);
    if (formatted) used.add(formatted);
    if (/^\d+$/.test(formatted)) {
      const n = Number(formatted);
      if (n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(String(candidate).padStart(3, '0'))) {
    candidate++;
  }
  return String(candidate).padStart(3, '0');
}

/**
 * 同姓同名判定用に空白をすべて除去して正規化
 */
export function normalizeNameForDuplicate(name: string | undefined): string {
  return String(name || '')
    .replace(/[\s　]+/g, '')
    .trim();
}

/**
 * 日時文字列 / Date を Asia/Tokyo の "YYYY-MM-DD HH:mm:ss" 形式に整形
 */
export function formatDateTimeJst(raw: string | Date | undefined): string {
  if (!raw) return '';
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(raw);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const hh = get('hour') === '24' ? '00' : get('hour');
    return `${get('year')}-${get('month')}-${get('day')} ${hh}:${get('minute')}:${get('second')}`;
  }
  const s = String(raw).trim();
  if (!s) return '';

  // Already YYYY-MM-DD HH:mm(:ss) or YYYY/M/D H:m(:s)
  const localMatch = s.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/,
  );
  if (localMatch && !/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) {
    const yyyy = localMatch[1];
    const mm = localMatch[2].padStart(2, '0');
    const dd = localMatch[3].padStart(2, '0');
    if (localMatch[4] !== undefined) {
      const hh = localMatch[4].padStart(2, '0');
      const mi = localMatch[5].padStart(2, '0');
      const ss = (localMatch[6] || '00').padStart(2, '0');
      return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
    }
    return `${yyyy}-${mm}-${dd}`;
  }

  // ISO with timezone (e.g. Google Forms lastSubmittedTime "2026-04-12T05:35:08.123Z")
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return formatDateTimeJst(parsed);
  }
  return s;
}

/**
 * "YYYY-MM-DD HH:mm:ss" 等を HTML <input type="datetime-local"> 用の "YYYY-MM-DDTHH:mm" に変換
 */
export function toDatetimeLocalValue(raw: string | undefined): string {
  const formatted = formatDateTimeJst(raw);
  if (!formatted) return '';
  const m = formatted.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}:\d{2}))?/);
  if (!m) return '';
  return `${m[1]}T${m[2] || '00:00'}`;
}

/**
 * HTML <input type="datetime-local"> の "YYYY-MM-DDTHH:mm" を保存用の "YYYY-MM-DD HH:mm:ss" に変換
 */
export function fromDatetimeLocalValue(val: string | undefined): string {
  const s = String(val || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/);
  if (!m) return s;
  return `${m[1]} ${m[2]}:${m[3] || '00'}`;
}

/**
 * チケット種別名（「短日チケット」⇔「単日チケット」の表記揺れ含む）でマスタを検索
 */
export function findTicketMasterByName<
  T extends {name: string; availableSlots: string; usableCount: number; validityRule: string; price: number; deleted?: boolean},
>(name: string, masters: T[]): T | undefined {
  const target = String(name || '').trim();
  if (!target) return undefined;
  const active = masters.filter((m) => !m.deleted);
  const exact = active.find((m) => m.name.trim() === target);
  if (exact) return exact;
  const norm = (v: string) => v.replace(/短日/g, '単日').replace(/\s+/g, '');
  return active.find((m) => norm(m.name) === norm(target));
}

/**
 * マスタの有効期限ルール（「初回予約日のみ」「1か月」「4か月」「6か月」「1年」など）から期限日 YYYY-MM-DD を計算
 */
export function computeTicketExpiryDate(
  validityRule: string,
  baseDateStr?: string,
  firstBookingDate?: string,
): string {
  const rule = String(validityRule || '').trim();
  if (!rule) return '';

  if (rule.includes('初回予約日')) {
    if (firstBookingDate && /^\d{4}-\d{2}-\d{2}/.test(firstBookingDate)) {
      return firstBookingDate.slice(0, 10);
    }
    return '';
  }

  const baseDate =
    baseDateStr && /^\d{4}-\d{2}-\d{2}$/.test(baseDateStr)
      ? new Date(`${baseDateStr}T00:00:00`)
      : new Date();
  if (Number.isNaN(baseDate.getTime())) return '';

  // 年間（年度末まで有効）: 4月〜12月は翌年3月31日、1月〜3月は当年3月31日
  if (rule.includes('年度末')) {
    const fiscalEndYear =
      baseDate.getMonth() + 1 >= 4 ? baseDate.getFullYear() + 1 : baseDate.getFullYear();
    return `${fiscalEndYear}-03-31`;
  }

  const yearMatch = rule.match(/(\d+)\s*年/);
  const monthMatch = rule.match(/(\d+)\s*(?:か月|ヶ月|カ月|箇月|ケ月|ヶ月間|か月間)/);
  const dayMatch = rule.match(/(\d+)\s*日/);

  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  if (yearMatch) {
    d.setFullYear(d.getFullYear() + Number(yearMatch[1]));
  } else if (monthMatch) {
    d.setMonth(d.getMonth() + Number(monthMatch[1]));
  } else if (dayMatch) {
    d.setDate(d.getDate() + Number(dayMatch[1]));
  } else {
    return '';
  }

  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * 会員ごとの入金残高（入金合計 - 返金合計 - 発行済みチケット金額合計）を計算する。
 * 残高不足の場合はマイナス値になる。
 */
export function calculateMemberDepositBalance(
  memberNo: string,
  payments: Array<{memberNo: string; type: '入金' | '返金'; amount: number; deleted?: boolean}>,
  tickets: Array<{memberNo: string; ticketId?: string; price?: number; deleted?: boolean}>,
  excludeTicketId?: string,
): {
  depositTotal: number;
  refundTotal: number;
  ticketSpendTotal: number;
  balance: number;
} {
  let depositTotal = 0;
  let refundTotal = 0;
  let ticketSpendTotal = 0;

  if (memberNo) {
    for (const p of payments) {
      if (p.deleted) continue;
      if (!normalizeMemberIdMatch(p.memberNo, memberNo)) continue;
      const amt = Number(p.amount) || 0;
      if (p.type === '返金') {
        refundTotal += amt;
      } else {
        depositTotal += amt;
      }
    }
    for (const t of tickets) {
      if (t.deleted) continue;
      if (excludeTicketId && t.ticketId === excludeTicketId) continue;
      if (!normalizeMemberIdMatch(t.memberNo, memberNo)) continue;
      const price = Number(t.price ?? 0);
      if (Number.isFinite(price)) {
        ticketSpendTotal += price;
      }
    }
  }

  return {
    depositTotal,
    refundTotal,
    ticketSpendTotal,
    balance: depositTotal - refundTotal - ticketSpendTotal,
  };
}

export const PAYMENT_METHOD_OPTIONS = ['銀行振込', '現金'] as const;

export function normalizePaymentMethod(raw: string | undefined): '銀行振込' | '現金' | '' {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.includes('現金')) return '現金';
  if (s.includes('振込') || s.includes('銀行') || s.includes('口座')) return '銀行振込';
  return '';
}

const FULL_TO_HALF_KANA_MAP: Record<string, string> = {
  ガ: 'ｶﾞ', ギ: 'ｷﾞ', グ: 'ｸﾞ', ゲ: 'ｹﾞ', ゴ: 'ｺﾞ',
  ザ: 'ｻﾞ', ジ: 'ｼﾞ', ズ: 'ｽﾞ', ゼ: 'ｾﾞ', ゾ: 'ｿﾞ',
  ダ: 'ﾀﾞ', ヂ: 'ﾁﾞ', ヅ: 'ﾂﾞ', デ: 'ﾃﾞ', ド: 'ﾄﾞ',
  バ: 'ﾊﾞ', ビ: 'ﾋﾞ', ブ: 'ﾌﾞ', ベ: 'ﾍﾞ', ボ: 'ﾎﾞ',
  パ: 'ﾊﾟ', ピ: 'ﾋﾟ', プ: 'ﾌﾟ', ペ: 'ﾍﾟ', ポ: 'ﾎﾟ',
  ヴ: 'ｳﾞ', ヷ: 'ﾜﾞ', ヺ: 'ｦﾞ',
  ア: 'ｱ', イ: 'ｲ', ウ: 'ｳ', エ: 'ｴ', オ: 'ｵ',
  カ: 'ｶ', キ: 'ｷ', ク: 'ｸ', ケ: 'ｹ', コ: 'ｺ',
  サ: 'ｻ', シ: 'ｼ', ス: 'ｽ', セ: 'ｾ', ソ: 'ｿ',
  タ: 'ﾀ', チ: 'ﾁ', ツ: 'ﾂ', テ: 'ﾃ', ト: 'ﾄ',
  ナ: 'ﾅ', ニ: 'ﾆ', ヌ: 'ﾇ', ネ: 'ﾈ', ノ: 'ﾉ',
  ハ: 'ﾊ', ヒ: 'ﾋ', フ: 'ﾌ', ヘ: 'ﾍ', ホ: 'ﾎ',
  マ: 'ﾏ', ミ: 'ﾐ', ム: 'ﾑ', メ: 'ﾒ', モ: 'ﾓ',
  ヤ: 'ﾔ', ユ: 'ﾕ', ヨ: 'ﾖ',
  ラ: 'ﾗ', リ: 'ﾘ', ル: 'ﾙ', レ: 'ﾚ', ロ: 'ﾛ',
  ワ: 'ﾜ', ヲ: 'ｦ', ン: 'ﾝ',
  ァ: 'ｧ', ィ: 'ｨ', ゥ: 'ｩ', ェ: 'ｪ', ォ: 'ｫ',
  ッ: 'ｯ', ャ: 'ｬ', ュ: 'ｭ', ョ: 'ｮ',
  '。': '｡', '「': '｢', '」': '｣', '、': '､', '・': '･', 'ー': 'ｰ', '゛': 'ﾞ', '゜': 'ﾟ',
};

/**
 * 振込名を半角カタカナ（ひらがな・全角カナ・全角英数・全角スペースも自動変換）へ正規化
 */
export function toHalfWidthKatakana(raw: string | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const code = ch.charCodeAt(0);
    // Hiragana -> Katakana first
    const kanaChar = code >= 0x3041 && code <= 0x3096 ? String.fromCharCode(code + 0x60) : ch;
    if (FULL_TO_HALF_KANA_MAP[kanaChar]) {
      out += FULL_TO_HALF_KANA_MAP[kanaChar];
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
  return out.replace(/\s+/g, ' ').trim();
}

const JAPANESE_WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const;

/**
 * 日付文字列を「m月d日(曜日)」形式にフォーマット（例: 2026-04-05 -> 4月5日(日)）
 * 日付として解釈できない場合は元の文字列をそのまま返す
 */
export function formatDateMdW(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';

  // ISO datetime with explicit Z (UTC) -> convert to Asia/Tokyo date
  if (/^\d{4}-\d{2}-\d{2}T.*Z$/i.test(s)) {
    const dt = new Date(s);
    if (!Number.isNaN(dt.getTime())) {
      const parts = new Intl.DateTimeFormat('ja-JP', {
        timeZone: 'Asia/Tokyo',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        weekday: 'short',
      }).formatToParts(dt);
      const month = parts.find((p) => p.type === 'month')?.value;
      const day = parts.find((p) => p.type === 'day')?.value;
      const weekday = parts.find((p) => p.type === 'weekday')?.value;
      if (month && day && weekday) {
        return `${Number(month)}月${Number(day)}日(${weekday})`;
      }
    }
  }

  const m = s.match(/(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/);
  if (!m) return s;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return s;
  const d = new Date(year, month - 1, day);
  if (Number.isNaN(d.getTime())) return s;
  return `${month}月${day}日(${JAPANESE_WEEKDAYS[d.getDay()]})`;
}

/**
 * 日時文字列を「m月d日(曜日) HH:MM」形式にフォーマット（時刻がなければ「m月d日(曜日)」）
 */
export function formatDateTimeMdW(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';

  // ISO datetime with explicit Z (UTC) -> convert to Asia/Tokyo
  if (/^\d{4}-\d{2}-\d{2}T.*Z$/i.test(s)) {
    const dt = new Date(s);
    if (!Number.isNaN(dt.getTime())) {
      const parts = new Intl.DateTimeFormat('ja-JP', {
        timeZone: 'Asia/Tokyo',
        month: 'numeric',
        day: 'numeric',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(dt);
      const month = parts.find((p) => p.type === 'month')?.value;
      const day = parts.find((p) => p.type === 'day')?.value;
      const weekday = parts.find((p) => p.type === 'weekday')?.value;
      const hour = parts.find((p) => p.type === 'hour')?.value;
      const minute = parts.find((p) => p.type === 'minute')?.value;
      if (month && day && weekday) {
        return hour && minute
          ? `${Number(month)}月${Number(day)}日(${weekday}) ${hour}:${minute}`
          : `${Number(month)}月${Number(day)}日(${weekday})`;
      }
    }
  }

  const dateLabel = formatDateMdW(s);
  if (dateLabel === s) return s;
  const timeMatch = s.match(/[T\s](\d{1,2}):(\d{2})/);
  if (!timeMatch) return dateLabel;
  return `${dateLabel} ${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
}

/**
 * 複数日付配列を「m月d日(曜日)」の区切り文字列にフォーマット
 */
export function formatDateListMdW(dates: string[]): string {
  return dates.map((d) => formatDateMdW(d)).filter(Boolean).join('、');
}

function normalizeKanaForSort(raw: string): string {
  const s = String(raw || '')
    .replace(/[\s　]+/g, '')
    .trim();
  if (!s) return '';
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += s[i];
    }
  }
  return out;
}

/**
 * 会員名簿のふりがな並び替えキー（姓ふりがな + 名ふりがな）
 */
export function getMemberFullFurigana(m: MemberProfile): string {
  const splitCombined = `${(m.furiganaLast || '').trim()}${(m.furiganaFirst || '').trim()}`;
  if (splitCombined) return normalizeKanaForSort(splitCombined);
  return normalizeKanaForSort(m.furigana || m.childName || '');
}

function normalizeBirthDateKey(raw?: string): string {
  const m = String(raw || '')
    .trim()
    .match(/(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function compareBirthDateAsc(a: MemberProfile, b: MemberProfile): number {
  const ba = normalizeBirthDateKey(a.birthDate);
  const bb = normalizeBirthDateKey(b.birthDate);
  if (ba && bb && ba !== bb) return ba.localeCompare(bb);
  if (ba && !bb) return -1;
  if (!ba && bb) return 1;
  const ka = getMemberFullFurigana(a);
  const kb = getMemberFullFurigana(b);
  const kCmp = ka.localeCompare(kb, 'ja');
  if (kCmp !== 0) return kCmp;
  return (a.memberNo || '').localeCompare(b.memberNo || '', 'ja');
}

/**
 * 会員一覧の並び替え（ふりがなは「姓ふりがな+名ふりがな」、家族は例外的に生年月日順で連続配置）
 */
export function sortMembersWithFamilyGrouping(
  list: MemberProfile[],
  sortKey: 'sortOrder' | 'furigana' | 'school' | 'grade',
  sortDir: 'asc' | 'desc',
  schools: SchoolRecord[],
): MemberProfile[] {
  if (sortKey === 'sortOrder') {
    return sortDir === 'asc' ? list : [...list].reverse();
  }

  // 1. Build connected family components across the visible list (symmetric familyMemberNos links)
  const visited = new Set<number>();
  const groups: MemberProfile[][] = [];

  for (let i = 0; i < list.length; i++) {
    if (visited.has(i)) continue;
    const componentIndices: number[] = [];
    const queue: number[] = [i];
    visited.add(i);

    while (queue.length > 0) {
      const curIdx = queue.shift()!;
      componentIndices.push(curIdx);
      const cur = list[curIdx];
      const curFamily = parseStringList(cur.familyMemberNos);

      for (let j = 0; j < list.length; j++) {
        if (visited.has(j)) continue;
        const cand = list[j];
        const candFamily = parseStringList(cand.familyMemberNos);
        const linked =
          curFamily.some((no) => normalizeMemberIdMatch(no, cand.memberNo)) ||
          candFamily.some((no) => normalizeMemberIdMatch(no, cur.memberNo));
        if (linked) {
          visited.add(j);
          queue.push(j);
        }
      }
    }

    const groupMembers = componentIndices.map((idx) => list[idx]);
    if (groupMembers.length > 1) {
      // Family members are always ordered consecutively by birthdate (oldest -> youngest)
      groupMembers.sort(compareBirthDateAsc);
    }
    groups.push(groupMembers);
  }

  // 2. Sort groups by their head (representative / oldest family member)
  const dir = sortDir === 'asc' ? 1 : -1;
  groups.sort((ga, gb) => {
    const a = ga[0];
    const b = gb[0];
    if (sortKey === 'furigana') {
      const ka = getMemberFullFurigana(a);
      const kb = getMemberFullFurigana(b);
      const cmp = ka.localeCompare(kb, 'ja');
      if (cmp !== 0) return cmp * dir;
      return compareBirthDateAsc(a, b) * dir;
    }
    if (sortKey === 'school') {
      const sa = resolveSchoolShortName(a.schoolName, schools) || 'んんん';
      const sb = resolveSchoolShortName(b.schoolName, schools) || 'んんん';
      const cmp = sa.localeCompare(sb, 'ja');
      if (cmp !== 0) return cmp * dir;
      return getMemberFullFurigana(a).localeCompare(getMemberFullFurigana(b), 'ja');
    }
    // grade
    const rankA = getGradeSortRank(calculateJapaneseGrade(a.birthDate) || a.grade, a.birthDate);
    const rankB = getGradeSortRank(calculateJapaneseGrade(b.birthDate) || b.grade, b.birthDate);
    if (rankA !== rankB) return (rankA - rankB) * dir;
    return getMemberFullFurigana(a).localeCompare(getMemberFullFurigana(b), 'ja');
  });

  // 3. Flatten groups back into a single list
  const result: MemberProfile[] = [];
  for (const g of groups) {
    result.push(...g);
  }
  return result;
}

/**
 * 健康・アレルギー欄に実際の注意事項が記載されているか判定（「特になし」等の否定・無記入表現を除外）
 */
export function hasMeaningfulAllergy(raw?: string): boolean {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[\s　。．.、,！!？?・：:；;（）()「」『』【】\[\]]+/g, '')
    .toLowerCase();
  if (!cleaned) return false;
  if (/^[-ー―−—_~～×✕✖0]+$/.test(cleaned)) return false;
  if (
    /^(none|no|n\/a|na|nothing|nil|null|ok)$/.test(cleaned) ||
    /^(特に|とくに)?(アレルギー(は|等|など)?|健康(面|上)?の?(問題|心配|懸念)(は)?|持病(等|など)?(は)?|配慮(事項)?(は)?|問題(は)?)?(特になし|特に無し|とくになし|なし|無し|ナシ|ない|無い|ないです|無いです|ありません|ございません|無|該当なし|問題なし|問題ありません|大丈夫|大丈夫です|平気|平気です|健康|健康です|元気|元気です|無記入|未記入|不明)$/.test(
      cleaned,
    )
  ) {
    return false;
  }
  return true;
}

export type BirthdayBadgeKind = 'today' | 'thisMonth' | 'nextMonth';

export interface BirthdayBadgeInfo {
  kind: BirthdayBadgeKind;
  month: number;
  day: number;
}

/**
 * 生年月日から「今日誕生日」「今月誕生日」「来月誕生日」をJST基準で判定
 */
export function getBirthdayBadgeInfo(
  birthDate?: string,
  referenceDate = new Date(),
): BirthdayBadgeInfo | null {
  const m = String(birthDate || '')
    .trim()
    .match(/(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/);
  if (!m) return null;
  const bMonth = Number(m[2]);
  const bDay = Number(m[3]);
  if (bMonth < 1 || bMonth > 12 || bDay < 1 || bDay > 31) return null;

  const jstParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(referenceDate)
    .split('-')
    .map(Number);
  const nowMonth = jstParts[1];
  const nowDay = jstParts[2];
  const nextMonth = nowMonth === 12 ? 1 : nowMonth + 1;

  if (bMonth === nowMonth && bDay === nowDay) {
    return {kind: 'today', month: bMonth, day: bDay};
  }
  if (bMonth === nowMonth) {
    return {kind: 'thisMonth', month: bMonth, day: bDay};
  }
  if (bMonth === nextMonth) {
    return {kind: 'nextMonth', month: bMonth, day: bDay};
  }
  return null;
}

/**
 * 生年月日からJST基準の満年齢を計算し、丸数字＋「歳」（例: ⑦歳）で返す
 */
export function formatCircledAge(
  birthDate?: string,
  referenceDate = new Date(),
): string {
  const m = String(birthDate || '')
    .trim()
    .match(/(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/);
  if (!m) return '';
  const bYear = Number(m[1]);
  const bMonth = Number(m[2]);
  const bDay = Number(m[3]);
  if (bMonth < 1 || bMonth > 12 || bDay < 1 || bDay > 31) return '';

  const jstParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(referenceDate)
    .split('-')
    .map(Number);
  const [nowYear, nowMonth, nowDay] = jstParts;

  let age = nowYear - bYear;
  if (nowMonth < bMonth || (nowMonth === bMonth && nowDay < bDay)) {
    age -= 1;
  }
  if (age < 0 || age > 120) return '';

  let circled: string;
  if (age === 0) {
    circled = '\u24EA'; // ⓪
  } else if (age >= 1 && age <= 20) {
    circled = String.fromCharCode(0x2460 + age - 1); // ①..⑳
  } else if (age >= 21 && age <= 35) {
    circled = String.fromCharCode(0x3251 + age - 21); // ㉑..㉟
  } else if (age >= 36 && age <= 50) {
    circled = String.fromCharCode(0x32b1 + age - 36); // ㊱..㊿
  } else {
    circled = String(age);
  }
  return `${circled}歳`;
}



