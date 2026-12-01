/**
 * Подготовка текста к рендеру PDF (R1-16).
 *
 * Во встроенном шрифте (Liberation Sans) нет части символов: ₸, ₽, ✓, ✔, ★, эмодзи и т.д.
 * @react-pdf в таком случае молча печатает чужой глиф («₸» → «¸», «₽» → «½») или пустое место
 * и сбивает ширину строки: символ налезает на соседний текст. Поэтому перед рендером каждый
 * символ, которого нет в шрифте, заменяется читаемым эквивалентом или убирается:
 *  - валютные знаки → общепринятое сокращение («900 000 ₸» → «900 000 тг» / «900 000 KZT»);
 *  - галочки, звёздочки, стрелки-значки → «•», «*», «→» и т.п. (в начале строки — убираются,
 *    перед ними и так стоит маркер списка);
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
  '✓': '•', '✔': '•', '☑': '•', '✅': '•', '🗸': '•',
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
const PICTOGRAPHIC = new RegExp('[\\p{Extended_Pictographic}\\p{Regional_Indicator}]', 'u');
const LETTER_OR_DIGIT_END = new RegExp('[\\p{L}\\p{N}]$', 'u');
const LETTER_OR_DIGIT_START = new RegExp('^[\\p{L}\\p{N}]', 'u');

function hasAllGlyphs(s: string): boolean {
  for (const ch of Array.from(s)) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x20 && !pdfFontHasGlyph(cp)) return false;
  }
  return true;
}

/** Заменить в строке все символы, которых нет во встроенном шрифте PDF. */
export function sanitizePdfText(text: string, lang: Lang = 'en'): string {
  if (!text) return text;
  if (hasAllGlyphs(text)) return text;

  const ru = lang === 'ru';
  const src = text.replace(EMOJI_JOINERS, '');
  let out = '';
  let lineStart = true; // в начале строки (до первого значимого символа)

  const chars = Array.from(src);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cp = ch.codePointAt(0)!;
    let rep: string;
    if (cp < 0x20 || pdfFontHasGlyph(cp)) {
      rep = ch;
    } else if (CURRENCY[ch]) {
      const word = ru ? CURRENCY[ch].ru : CURRENCY[ch].other;
      // «900 000₸» → «900 000 тг», «₽500» → «руб. 500»: сокращение отделяется пробелом от цифр
      const needSpaceBefore = LETTER_OR_DIGIT_END.test(out);
      const needSpaceAfter = LETTER_OR_DIGIT_START.test(chars[i + 1] ?? '');
      rep = (needSpaceBefore ? ' ' : '') + word + (needSpaceAfter ? ' ' : '');
    } else if (ch in DECOR) {
      rep = DECOR[ch];
      if (rep && lineStart && LEADING_MARKERS.has(rep)) rep = '';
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
