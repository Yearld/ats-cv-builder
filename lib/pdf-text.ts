/**
 * Подготовка текста к рендеру PDF (R1-16).
 *
 * Во встроенном шрифте (Liberation Sans) нет части символов: ₸, ₽, ✓, ✔, ★, эмодзи и т.д.
 * @react-pdf в таком случае молча печатает чужой глиф («₸» → «¸», «₽» → «½») или пустое место
 * и сбивает ширину строки: символ налезает на соседний текст. Поэтому перед рендером каждый
 * символ, которого нет в шрифте, заменяется читаемым эквивалентом или убирается:
 *  - валютные знаки → общепринятое сокращение («900 000 ₸» → «900 000 тг» / «900 000 KZT»);
 *  - галочки, звёздочки, стрелки-значки → «•», «*», «→» и т.п. (в начале и в конце строки — убираются,
 *    перед ними и так стоит маркер списка);
 *  - шкалы из звёзд → «3/5» (заполненные / всего);
 *  - эмодзи (и связанные модификаторы) → убираются;
 *  - стилизованные буквы (𝐁𝐨𝐥𝐝, полноширинные и т.п.) → обычные через NFKC;
 *  - всё остальное без глифа → убирается, чтобы не портить соседний текст.
 * Модуль чистый (без Node/React): покрывается unit-проверкой.
 */
import type { Lang } from './i18n';
import { PDF_FONT_COVERAGE } from './pdf-font-coverage';

export function pdfFontHasGlyph(cp: number): boolean {
  let lo = 0;
  let hi = PDF_FONT_COVERAGE.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [a, b] = PDF_FONT_COVERAGE[mid];
    if (cp < a) hi = mid - 1;
    else if (cp > b) lo = mid + 1;
    else return true;
  }
  return false;
}

/** Валюты без глифа в шрифте: сокращение для русского резюме и код ISO для остальных языков. */
const CURRENCY: Record<string, { ru: string; other: string }> = {
  '₸': { ru: 'тг', other: 'KZT' },
  '₽': { ru: 'руб.', other: 'RUB' },
  '₼': { ru: 'ман.', other: 'AZN' },
  '₾': { ru: 'лари', other: 'GEL' },
  '₺': { ru: 'лир', other: 'TRY' },
  '₹': { ru: 'рупий', other: 'INR' },
  '₩': { ru: 'вон', other: 'KRW' },
  '₱': { ru: 'песо', other: 'PHP' },
  '₿': { ru: 'BTC', other: 'BTC' },
  '֏': { ru: 'драм', other: 'AMD' },
  '₮': { ru: 'тугр.', other: 'MNT' },
  '₦': { ru: 'найр', other: 'NGN' },
};

/** Декоративные значки без глифа → нейтральный символ, который в шрифте есть. */
const DECOR: Record<string, string> = {
  '✓': '•', '✔': '•', '☑': '•', '☐': '•', '✅': '•', '🗸': '•',
  '✗': '×', '✘': '×', '❌': '×', '❎': '×', '☒': '×',
  '★': '*', '☆': '*', '✦': '*', '✧': '*', '✪': '*', '✩': '*', '✫': '*', '✬': '*', '✭': '*', '✮': '*', '✯': '*', '⭐': '*',
  '◆': '•', '◇': '•', '❖': '•', '➢': '•', '✱': '*', '✳': '*', '❗': '!', '❓': '?',
  '▶': '►', '➤': '→', '➔': '→', '➜': '→', '➡': '→', '⇒': '→', '⟶': '→', '⬅': '←', '⟵': '←',
  '☎': 'тел.', '📞': 'тел.', '📱': 'тел.', '✉': '', '📧': '', '🔗': '',
};

/** Знаки, которые служат только маркером списка: в начале строки их убираем целиком. */
const LEADING_MARKERS = new Set(['•', '*', '×', '►', '→']);

// Невидимые части эмодзи: вариационные селекторы, ZWJ, модификаторы тона кожи, keycap, теги.
// RegExp через конструктор: флаг «u» недоступен литералам при target es5 в tsconfig.
const EMOJI_JOINERS = new RegExp('[\\uFE0E\\uFE0F\\u200D\\u20E3]|[\\u{1F3FB}-\\u{1F3FF}]|[\\u{E0020}-\\u{E007F}]', 'gu');
const EMOJI_JOINER_ONE = new RegExp(EMOJI_JOINERS.source, 'u');
const PICTOGRAPHIC = new RegExp('[\\p{Extended_Pictographic}\\p{Regional_Indicator}]', 'u');
const LETTER_OR_DIGIT_END = new RegExp('[\\p{L}\\p{N}]$', 'u');
const LETTER_OR_DIGIT_START = new RegExp('^[\\p{L}\\p{N}]', 'u');
const LETTER_MARK_NUMBER = new RegExp('^[\\p{L}\\p{M}\\p{N}]$', 'u');

function hasAllGlyphs(s: string): boolean {
  for (const ch of Array.from(s)) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x20 && !pdfFontHasGlyph(cp)) return false;
  }
  return true;
}

// Шкалы из звёзд («★★★☆☆», «★ ★ ★ ☆ ☆»): заполненные и пустые звёзды различаются (R1-16).
const STAR_FILLED = new Set(['★', '⭐', '✪', '✫', '✬', '✭', '✮', '✯', '✦']);
const STAR_EMPTY = new Set(['☆', '✩', '✧']);
const isStar = (ch: string | undefined) => !!ch && (STAR_FILLED.has(ch) || STAR_EMPTY.has(ch));

// Половина звезды в шкале «★★★½» / «★★★⯪☆» (R1-24)
const STAR_HALF = new Set(['½', '⯨', '⯩', '⯪', '⯫']);

/**
 * Серия из двух и более звёзд, начиная с позиции i (между звёздами допускается одиночный пробел).
 * Шкала — сначала заполненные, потом (полузвезда и) пустые: заполненная звезда после пустой начинает
 * новую шкалу («★★★★☆ ★★» → «4/5 2/2», R1-24). Возвращает число заполненных (с половинками),
 * общее число и индекс после серии; null — если это одиночная звезда.
 */
function readStarRun(chars: string[], i: number): { filled: number; total: number; end: number } | null {
  let j = i, filled = 0, total = 0, seenEmpty = false;
  while (j < chars.length) {
    const ch = chars[j];
    if (isStar(ch)) {
      if (STAR_FILLED.has(ch)) {
        if (seenEmpty) break;
        filled++;
      } else seenEmpty = true;
      total++;
      j++;
    } else if (STAR_HALF.has(ch) && total > 0 && !seenEmpty) {
      filled += 0.5;
      total++;
      seenEmpty = true;
      j++;
    } else if (ch === ' ' && total > 0 && (isStar(chars[j + 1]) || (STAR_HALF.has(chars[j + 1]) && !seenEmpty))
      && !(seenEmpty && STAR_FILLED.has(chars[j + 1]))) {
      j++;
    } else break;
  }
  return total >= 2 ? { filled, total, end: j } : null;
}

/** Только пробелы до конца строки (или до конца текста). */
function restOfLineBlank(chars: string[], from: number): boolean {
  for (let k = from; k < chars.length; k++) {
    if (chars[k] === '\n') return true;
    if (chars[k].trim()) return false;
  }
  return true;
}

/**
 * Символ, который санитайзер просто удалит без замены: буквы и знаки письменностей,
 * которых нет во встроенном шрифте (китайский, грузинский, армянский и т.п.).
 * Валюты, значки, звёзды, эмодзи и стилизованные буквы сюда не входят — для них есть замена
 * или их удаление не теряет смысла.
 */
function isDroppedChar(ch: string): boolean {
  const cp = ch.codePointAt(0)!;
  if (cp < 0x20 || pdfFontHasGlyph(cp)) return false;
  // Предупреждаем только о буквах, цифрах и диакритике. Невидимые и служебные символы (U+FEFF, U+2060,
  // U+2028, маркеры Word из области PUA), U+FFFD и значки вроде ☐ пропадают без потери смысла (R1-23).
  if (!LETTER_MARK_NUMBER.test(ch)) return false;
  if (CURRENCY[ch] || ch in DECOR || isStar(ch)) return false;
  if (PICTOGRAPHIC.test(ch) || EMOJI_JOINER_ONE.test(ch)) return false;
  const nfkc = ch.normalize('NFKC');
  if (nfkc !== ch && hasAllGlyphs(nfkc)) return false;
  return true;
}

/**
 * Символы из резюме, которые пропадут в PDF (R1-20): уникальные, в порядке появления, не больше limit.
 * Нужны, чтобы предупредить пользователя до экспорта и предложить DOCX.
 */
export function pdfUnsupportedChars(value: unknown, limit = 8): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const walk = (v: unknown) => {
    if (found.length >= limit) return;
    if (typeof v === 'string') {
      if (hasAllGlyphs(v)) return;
      for (const ch of Array.from(v)) {
        if (found.length >= limit) return;
        if (!seen.has(ch) && isDroppedChar(ch)) { seen.add(ch); found.push(ch); }
      }
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(walk);
  };
  walk(value);
  return found;
}

/** Заменить в строке все символы, которых нет во встроенном шрифте PDF. */
export function sanitizePdfText(text: string, lang: Lang = 'en'): string {
  if (!text) return text;
  if (hasAllGlyphs(text)) return text;

  const ru = lang === 'ru';
  // Разделители строк и абзацев Unicode (U+2028/U+2029) — обычный перенос строки, а не склейка слов
  const src = text.replace(EMOJI_JOINERS, '').replace(/[\u2028\u2029]/g, '\n');
  let out = '';
  let lineStart = true; // в начале строки (до первого значимого символа)

  const chars = Array.from(src);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cp = ch.codePointAt(0)!;
    let rep: string;
    const stars = isStar(ch) ? readStarRun(chars, i) : null;
    if (stars) {
      // «B2 ★★★☆☆» → «B2 3/5», «★★★★★» → «5/5»: уровень не искажается и не пропадает
      const needSpaceBefore = LETTER_OR_DIGIT_END.test(out);
      const needSpaceAfter = LETTER_OR_DIGIT_START.test(chars[stars.end] ?? '');
      const filled = Number.isInteger(stars.filled) ? String(stars.filled) : stars.filled.toFixed(1).replace('.', ru ? ',' : '.');
      rep = (needSpaceBefore ? ' ' : '') + `${filled}/${stars.total}` + (needSpaceAfter ? ' ' : '');
      i = stars.end - 1;
    } else if (cp < 0x20 || pdfFontHasGlyph(cp)) {
      rep = ch;
    } else if (CURRENCY[ch]) {
      const word = ru ? CURRENCY[ch].ru : CURRENCY[ch].other;
      // «900 000₸» → «900 000 тг», «₽500» → «руб. 500»: сокращение отделяется пробелом от цифр
      const needSpaceBefore = LETTER_OR_DIGIT_END.test(out);
      const needSpaceAfter = LETTER_OR_DIGIT_START.test(chars[i + 1] ?? '');
      rep = (needSpaceBefore ? ' ' : '') + word + (needSpaceAfter ? ' ' : '');
      // «300 000 ₽.» → «300 000 руб.», а не «руб..» (R1-20)
      if (word.endsWith('.') && chars[i + 1] === '.' && chars[i + 2] !== '.') i++;
    } else if (isStar(ch) && /\d ?$/.test(out)) {
      // Звезда после числа — это «звёздность»: «Отель 5★» → «Отель 5*», «4.9 ★» → «4.9*» (R1-24)
      out = out.replace(/ $/, '');
      rep = '*';
    } else if (ch in DECOR) {
      rep = DECOR[ch];
      // Маркер в начале или в конце строки только украшает текст: «✓ Сделал» / «Сделал ✓» → «Сделал»
      if (rep && LEADING_MARKERS.has(rep) && (lineStart || restOfLineBlank(chars, i + 1))) rep = '';
    } else if (PICTOGRAPHIC.test(ch)) {
      rep = '';
    } else {
      const nfkc = ch.normalize('NFKC');
      rep = nfkc !== ch && hasAllGlyphs(nfkc) ? nfkc : '';
    }
    out += rep;
    if (ch === '\n') lineStart = true;
    else if (rep.trim()) lineStart = false;
  }

  // Убрать пробелы, оставшиеся от удалённых символов: двойные, перед знаками препинания и по краям строк.
  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.;:!?)])/g, '$1')
    .split('\n')
    .map(l => l.trim())
    .join('\n')
    .trim();
}

/** Применить sanitizePdfText ко всем строкам объекта (резюме) с сохранением структуры. */
export function sanitizeForPdf<T>(value: T, lang: Lang = 'en'): T {
  if (typeof value === 'string') return sanitizePdfText(value, lang) as unknown as T;
  if (Array.isArray(value)) return value.map(v => sanitizeForPdf(v, lang)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = sanitizeForPdf(v, lang);
    return out as T;
  }
  return value;
}
