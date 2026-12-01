/**
 * Общие правила оформления резюме для экспорта (PDF и DOCX) и редактора.
 * Без зависимостей от React и Node: используется и на сервере, и в браузере.
 */
import type { ContactInfo, EducationEntry, ExperienceEntry, OptimizedResume } from '@/types/cv';
import { EXPORT_HEADINGS, isLang, type Lang } from './i18n';

export function exportLang(lang: unknown): Lang {
  return isLang(lang) ? lang : 'en';
}

export function emptyContacts(): ContactInfo {
  return { fullName: '', location: '', phone: '', email: '', links: [] };
}

/** Привести контакты к полной форме (LLM может вернуть неполный объект или не вернуть его вовсе). */
export function normalizeContacts(c: Partial<ContactInfo> | null | undefined): ContactInfo {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return {
    fullName: str(c?.fullName),
    location: str(c?.location),
    phone: str(c?.phone),
    email: str(c?.email),
    links: Array.isArray(c?.links) ? c!.links.map(str).filter(Boolean) : [],
  };
}

/** Строка контактов под именем: «Алматы · +7 700 … · mail@… · t.me/…». */
export function contactLine(c: ContactInfo | undefined): string {
  if (!c) return '';
  return [c.location, c.phone, c.email, ...c.links].map(s => (s ?? '').trim()).filter(Boolean).join(' · ');
}

/** «Бакалавр, Маркетинг — КазНУ» вместо «Бакалавр in Маркетинг — КазНУ». */
export function educationLine(e: EducationEntry): string {
  const what = [e.degree, e.field].map(s => (s ?? '').trim()).filter(Boolean).join(', ');
  return [what, (e.institution ?? '').trim()].filter(Boolean).join(' — ');
}

export function experienceHeader(e: ExperienceEntry): string {
  return [e.title, e.company].map(s => (s ?? '').trim()).filter(Boolean).join(' — ');
}

export function dateRange(start: string, end: string): string {
  return [start, end].map(s => (s ?? '').trim()).filter(Boolean).join(' – ');
}

const GENERIC_SKILL_LABELS = new Set(
  ['skills', 'навыки', 'ключевые навыки', 'habilidades', 'compétences', 'competences', 'key skills']
);

/**
 * Нужно ли печатать название группы навыков. Не печатаем, если оно пустое или повторяет
 * заголовок раздела («Навыки» под заголовком «Навыки»).
 */
export function showSkillCategory(category: string, lang: Lang): boolean {
  const c = (category ?? '').trim().toLowerCase();
  if (!c) return false;
  return c !== EXPORT_HEADINGS[lang].skills.toLowerCase() && !GENERIC_SKILL_LABELS.has(c);
}

// Кириллица → латиница (упрощённо, как в загранпаспорте), включая казахские и украинские буквы (R2-06)
const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l',
  м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ә: 'a', ғ: 'g', қ: 'q', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i', є: 'ye', ї: 'yi', ґ: 'g',
};

export function transliterate(text: string): string {
  let out = '';
  for (const ch of Array.from(text)) {
    const lower = ch.toLowerCase();
    const t = TRANSLIT[lower];
    if (t === undefined) { out += ch; continue; }
    out += ch !== lower && t ? t[0].toUpperCase() + t.slice(1) : t;
  }
  return out;
}

/**
 * Язык файла по умолчанию (R2-06): русский, если в резюме больше кириллицы, чем латиницы;
 * иначе язык интерфейса (а при русском интерфейсе и латинском резюме — английский).
 */
export function guessResumeLang(resume: OptimizedResume, uiLang: Lang): Lang {
  const strings: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') strings.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(walk);
  };
  walk({ ...resume, missingInfo: [] });
  const text = strings.join(' ');
  const cyr = (text.match(/[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/g) ?? []).length;
  const lat = (text.match(/[A-Za-z]/g) ?? []).length;
  if (cyr > lat) return 'ru';
  return uiLang === 'ru' ? 'en' : uiLang;
}

/** Имя файла: «Виктор_Петренко_резюме.pdf»; без имени — «resume.pdf» на языке резюме. */
export function exportFileName(resume: OptimizedResume, lang: Lang, ext: 'pdf' | 'docx'): string {
  const word = EXPORT_HEADINGS[lang].resumeWord;
  const fullName = resume.contacts?.fullName ?? '';
  // Файл не на русском — имя латиницей: «Viktor_Petrenko_resume.pdf» (R2-06)
  const name = (lang === 'ru' ? fullName : transliterate(fullName))
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .join('_');
  return `${name ? `${name}_${word}` : word}.${ext}`;
}

/** Убрать пустые пункты (пустые строки из textarea редактора). */
export function cleanList(items: string[] | undefined): string[] {
  return (items ?? []).map(s => (s ?? '').trim()).filter(Boolean);
}

const isBlank = (s: unknown) => typeof s !== 'string' || !s.trim();

/**
 * Убрать из резюме пустые записи, которые остаются после «Добавить» в редакторе (R2-01):
 * место работы без должности, компании, дат и пунктов, пустое образование, язык, группу навыков,
 * пустые строки сертификатов. Иначе в файле появятся пустые заголовки.
 */
export function cleanResume(resume: OptimizedResume): OptimizedResume {
  return {
    ...resume,
    experience: (resume.experience ?? []).filter(e =>
      !(isBlank(e.title) && isBlank(e.company) && isBlank(e.startDate) && isBlank(e.endDate) && cleanList(e.bullets).length === 0)),
    education: (resume.education ?? []).filter(e =>
      !(isBlank(e.institution) && isBlank(e.degree) && isBlank(e.field) && isBlank(e.graduationDate))),
    skills: (resume.skills ?? []).filter(g => cleanList(g.skills).length > 0),
    certifications: cleanList(resume.certifications),
    languages: (resume.languages ?? []).filter(l => !(isBlank(l.language) && isBlank(l.proficiency))),
  };
}

/**
 * Резюме обычным текстом: для сравнения «было → стало» (R1-14) и как исходный текст
 * для следующей вакансии с сохранением правок из редактора (R1-26).
 */
export function resumeToPlainText(input: OptimizedResume, lang: Lang): string {
  const r = cleanResume(input);
  const h = EXPORT_HEADINGS[lang] ?? EXPORT_HEADINGS.en;
  const out: string[] = [];
  const name = (r.contacts?.fullName ?? '').trim();
  if (name) out.push(name);
  const contacts = contactLine(r.contacts);
  if (contacts) out.push(contacts);
  const section = (title: string, lines: string[]) => {
    if (lines.length === 0) return;
    if (out.length) out.push('');
    out.push(title, ...lines);
  };
  section(lang === 'en' ? 'Summary' : h.summary, isBlank(r.professionalSummary) ? [] : [r.professionalSummary.trim()]);
  section(h.experience, r.experience.flatMap(e => {
    const head = experienceHeader(e);
    const dates = dateRange(e.startDate, e.endDate);
    return [[head, dates].filter(Boolean).join(', '), ...cleanList(e.bullets).map(b => `• ${b}`)];
  }));
  section(h.skills, r.skills.map(g => (showSkillCategory(g.category, lang) ? `${g.category.trim()}: ` : '') + cleanList(g.skills).join(', ')));
  section(h.education, r.education.map(e => [educationLine(e), (e.graduationDate ?? '').trim()].filter(Boolean).join(', ')));
  section(h.certifications, r.certifications);
  section(h.languages, r.languages.map(l => [l.language.trim(), (l.proficiency ?? '').trim()].filter(Boolean).join(' — ')));
  return out.join('\n');
}

/** Короткий отпечаток строки (djb2): связать сохранённые правки с конкретным результатом (R1-27). */
export function fingerprint(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${(h >>> 0).toString(36)}-${s.length}`;
}

const SIM_WORD_RE = new RegExp('[\\p{L}\\p{N}]+', 'gu');

/**
 * Доля слов текста `next`, которые встречаются в `base` (0…1). R2-11: отличить правку резюме
 * (почти все слова остаются) от вставки другого резюме поверх (большинство слов новые).
 */
export function wordOverlap(next: string, base: string): number {
  const words = (next.match(SIM_WORD_RE) ?? []).map(w => w.toLowerCase());
  if (words.length === 0) return 1;
  const known = new Set((base.match(SIM_WORD_RE) ?? []).map(w => w.toLowerCase()));
  return words.filter(w => known.has(w)).length / words.length;
}

/**
 * R2-12: правки блока «Имя и контакты» из редактора — отдельно от результата, по полям.
 * from — что стояло в результате до первой правки (то, что взято из резюме), to — что ввёл пользователь.
 */
export type ContactField = keyof ContactInfo;
export type ContactEdit = { from: string; to: string };
export type ContactEdits = Partial<Record<ContactField, ContactEdit>>;

const CONTACT_FIELDS: ContactField[] = ['fullName', 'location', 'phone', 'email', 'links'];

function contactValue(c: ContactInfo, f: ContactField): string {
  return f === 'links' ? c.links.join(', ') : c[f];
}

function splitLinks(v: string): string[] {
  return v.split(/\s*,\s*/).map(x => x.trim()).filter(Boolean);
}

/** Значение для сравнения: телефон — только цифры, остальное — без регистра и лишних пробелов. */
function comparable(f: ContactField, v: string): string {
  if (f === 'phone') return v.replace(/\D/g, '');
  const n = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();
  if (f === 'links') return splitLinks(v).map(n).sort().join('\n');
  return n(v);
}

function sameValue(f: ContactField, a: string, b: string): boolean {
  return comparable(f, a) === comparable(f, b);
}

/** Значение from всё ещё есть в тексте резюме (пользователь его не менял). */
function textHas(text: string, f: ContactField, v: string): boolean {
  if (!comparable(f, v)) return false;
  if (f === 'phone') {
    const digits = comparable(f, v);
    return digits.length >= 7 && text.replace(/\D/g, '').includes(digits);
  }
  const hay = text.toLowerCase().replace(/\s+/g, ' ');
  if (f === 'links') return splitLinks(v).every(l => hay.includes(l.toLowerCase().replace(/\s+/g, ' ').trim()));
  return hay.includes(comparable(f, v));
}

/**
 * Запомнить правки контактов перед «Под другую вакансию». shown — контакты результата (как он пришёл),
 * edited — контакты в редакторе. Прошлые правки сохраняются, пока поле снова не изменят:
 * from остаётся исходным значением из резюме, to — последнее, что ввёл пользователь.
 * Если поле вернули к исходному значению, правка удаляется.
 */
export function recordContactEdits(
  prev: ContactEdits | null | undefined,
  shown: Partial<ContactInfo> | null | undefined,
  edited: Partial<ContactInfo> | null | undefined,
): ContactEdits {
  const s = normalizeContacts(shown);
  const e = normalizeContacts(edited);
  const out: ContactEdits = {};
  for (const f of CONTACT_FIELDS) {
    const old = prev?.[f];
    const sv = contactValue(s, f);
    const ev = contactValue(e, f);
    if (sameValue(f, sv, ev)) {
      if (old) out[f] = old;
      continue;
    }
    const from = old?.from ?? sv;
    if (!sameValue(f, from, ev)) out[f] = { from, to: ev };
  }
  return out;
}

/**
 * Подставить правки контактов в новый результат. Правка поля применяется, только если в резюме, которое
 * отправили, это поле осталось прежним: ИИ вернул прежнее значение (from) или вернул поле пустым,
 * а прежнее значение по-прежнему есть в тексте (R3-09).
 * Если пользователь сам изменил контакт в тексте резюме или загрузил другое резюме, его новый текст важнее:
 * поле не подменяется, а правка забывается. kept — правки, которые остаются для следующих вакансий.
 */
export function applyContactEdits(
  edits: ContactEdits | null | undefined,
  contacts: Partial<ContactInfo> | null | undefined,
  resumeText: string,
): { contacts: ContactInfo; kept: ContactEdits } {
  const c = normalizeContacts(contacts);
  const kept: ContactEdits = {};
  for (const f of CONTACT_FIELDS) {
    const edit = edits?.[f];
    if (!edit || typeof edit.from !== 'string' || typeof edit.to !== 'string') continue;
    const v = contactValue(c, f);
    if (sameValue(f, v, edit.to)) { kept[f] = edit; continue; }
    // R3-09: ИИ вернул третье значение (не from и не to) — пользователь изменил поле в тексте резюме,
    // даже если прежнее значение ещё встречается в другом месте (город в записи опыта). Его текст важнее.
    // Наличие from в тексте проверяется, только если ИИ поле не заполнил.
    const empty = !comparable(f, v);
    if (sameValue(f, v, edit.from) || (empty && textHas(resumeText, f, edit.from))) {
      if (f === 'links') c.links = splitLinks(edit.to);
      else c[f] = edit.to;
      kept[f] = edit;
    }
  }
  return { contacts: c, kept };
}

export function hasContactEdits(edits: ContactEdits | null | undefined): boolean {
  return !!edits && CONTACT_FIELDS.some(f => !!edits[f]);
}

/**
 * Текст исходного резюме для колонки «Было» (R2-15, R3-05): без лишних пустых строк (двойные абзацы из DOCX)
 * и без переносов строк, которые остались от вёрстки PDF: строка, оборванная на середине фразы, склеивается
 * со следующей, если та начинается со строчной буквы, а оборванная строка длинная (не заголовок); перенос слова по слогам («соответ-\nствующий») убирается.
 * Маркеры списков, заголовки и строки с заглавной буквы не трогаются.
 */
export function tidySourceText(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/[ \t ]+$/g, ''));
  const out: string[] = [];
  const lowerStart = new RegExp('^\\s*\\p{Ll}', 'u');
  const letterBeforeHyphen = new RegExp('\\p{L}-$', 'u');
  for (const line of lines) {
    const prev = out.length ? out[out.length - 1] : '';
    // короткая строка — скорее заголовок («Навыки»), а не строка, оборванная вёрсткой PDF
    if (line.trim() && prev.trim().length >= 40 && lowerStart.test(line) && !/[.!?:;]$/.test(prev)) {
      out[out.length - 1] = letterBeforeHyphen.test(prev)
        ? prev.slice(0, -1) + line.trim()
        : `${prev} ${line.trim()}`;
      continue;
    }
    out.push(line);
  }
  return out.join('\n').replace(/\n[ \t]*(\n[ \t]*)+/g, '\n\n').trim();
}

/** Заголовки разделов, которые ставит само приложение (resumeToPlainText): в сравнении их не подсвечиваем (R2-15). */
export const SECTION_HEADING_LINES: ReadonlySet<string> = new Set(
  [...Object.values(EXPORT_HEADINGS).flatMap(h =>
    [h.summary, h.experience, h.skills, h.education, h.certifications, h.languages]), 'Summary']
    .map(s => s.toLowerCase()),
);
