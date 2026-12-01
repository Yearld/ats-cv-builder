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

/** Имя файла: «Виктор_Петренко_резюме.pdf»; без имени — «resume.pdf» на языке резюме. */
export function exportFileName(resume: OptimizedResume, lang: Lang, ext: 'pdf' | 'docx'): string {
  const word = EXPORT_HEADINGS[lang].resumeWord;
  const name = (resume.contacts?.fullName ?? '')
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
