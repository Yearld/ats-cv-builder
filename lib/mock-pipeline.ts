/**
 * Детерминированная заглушка LLM-пайплайна для тестов и цикла агентов (docs/agent-loop).
 * Включается переменной окружения LLM_MOCK=1. Не обращается к внешним API.
 *
 * Результат строится ТОЛЬКО из входного текста резюме и вакансии: ничего не выдумывает,
 * поэтому по нему можно проверять сохранность данных, экспорт и интерфейс.
 * Качество реальной адаптации этой заглушкой НЕ проверяется.
 */
import type {
  PipelineResult, ExperienceEntry, EducationEntry, SkillGroup, LanguageEntry, ContactInfo,
} from '@/types/cv';

export function isMockMode(): boolean {
  return process.env.LLM_MOCK === '1';
}

const MOCK_DELAY_MS = Number(process.env.LLM_MOCK_DELAY_MS ?? 800);

const SECTION_PATTERNS: Record<string, RegExp> = {
  summary: /^(summary|profile|about( me)?|о себе|профиль|цель|резюме)(?![A-Za-zА-Яа-яЁё])/i,
  experience: /^(experience|work experience|employment|опыт( работы)?|трудовая деятельность)(?![A-Za-zА-Яа-яЁё])/i,
  education: /^(education|образование)(?![A-Za-zА-Яа-яЁё])/i,
  skills: /^(skills|key skills|навыки|ключевые навыки|компетенции)(?![A-Za-zА-Яа-яЁё])/i,
  certifications: /^(certifications?|courses|сертификаты|курсы)(?![A-Za-zА-Яа-яЁё])/i,
  languages: /^(languages|языки|знание языков)(?![A-Za-zА-Яа-яЁё])/i,
};

type Sections = Record<keyof typeof SECTION_PATTERNS | 'header', string[]>;

function splitSections(text: string): Sections {
  const out: Sections = {
    header: [], summary: [], experience: [], education: [], skills: [], certifications: [], languages: [],
  };
  let current: keyof Sections = 'header';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const heading = line.replace(/[:：]$/, '');
    const found = (Object.keys(SECTION_PATTERNS) as (keyof typeof SECTION_PATTERNS)[])
      .find(k => SECTION_PATTERNS[k].test(heading) && heading.length < 40);
    if (found) { current = found; continue; }
    out[current].push(line.replace(/^[-•*·]\s*/, ''));
  }
  return out;
}

// Строка вида «Должность — Компания, 2019–2023» / «Title | Company | 2019 - Present»
const JOB_LINE = /^(.+?)(?:\s+[—–-]\s+|\s*[|,]\s*)(.+?)[,|]\s*((?:\d{1,2}[./])?\d{4})\s*[—–-]\s*((?:\d{1,2}[./])?\d{4}|present|now|настоящее время|н\.?\s?в\.?|по наст\.? время)/i;

function parseExperience(lines: string[]): ExperienceEntry[] {
  const entries: ExperienceEntry[] = [];
  for (const line of lines) {
    const m = line.match(JOB_LINE);
    if (m) {
      entries.push({ title: m[1].trim(), company: m[2].trim(), startDate: m[3], endDate: m[4], bullets: [] });
    } else if (entries.length) {
      entries[entries.length - 1].bullets.push(line);
    } else {
      entries.push({ title: '', company: '', startDate: '', endDate: '', bullets: [line] });
    }
  }
  return entries;
}

function parseEducation(lines: string[]): EducationEntry[] {
  return lines.map(line => {
    const year = line.match(/(19|20)\d{2}(?!.*(19|20)\d{2})/)?.[0] ?? '';
    const parts = line.replace(year, '').split(/[—–|,]/).map(s => s.trim()).filter(Boolean);
    return { institution: parts[0] ?? line, degree: parts[1] ?? '', field: parts[2] ?? '', graduationDate: year };
  });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s().-]{7,}$/;
const LINK = /^(https?:\/\/|www\.|t\.me\/|@[\w.]+$)|(linkedin\.com|github\.com|behance\.net|hh\.ru|vk\.com)/i;

/**
 * Шапка резюме: первая строка — имя, дальше строки контактов вида
 * «Город · +7 … · mail@… · t.me/…». Берётся только то, что есть в тексте.
 */
export function parseContacts(headerLines: string[]): { contacts: ContactInfo; rest: string[] } {
  const contacts: ContactInfo = { fullName: '', location: '', phone: '', email: '', links: [] };
  const rest: string[] = [];
  headerLines.forEach((line, idx) => {
    const tokens = line.split(/\s*[·|•]\s*|\s{2,}/).map(t => t.trim()).filter(Boolean);
    const isNameLine = idx === 0 && tokens.length === 1 && !/[\d@/]/.test(line)
      && line.split(/\s+/).length <= 4 && line.length <= 60;
    if (isNameLine) { contacts.fullName = line; return; }
    let used = 0;
    const leftovers: string[] = [];
    for (const tok of tokens) {
      const clean = tok.replace(/^(e-?mail|тел(ефон)?|phone|почта)\s*[:.]?\s*/i, '');
      if (!contacts.email && EMAIL.test(clean)) { contacts.email = clean; used++; }
      else if (!contacts.phone && PHONE.test(clean) && (clean.match(/\d/g) ?? []).length >= 7) { contacts.phone = clean; used++; }
      else if (LINK.test(clean)) { contacts.links.push(clean); used++; }
      else leftovers.push(tok);
    }
    if (used > 0) {
      // Строка контактов: оставшийся короткий фрагмент без цифр — город
      const loc = leftovers.find(t => !/\d/.test(t) && t.length <= 40);
      if (loc && !contacts.location) contacts.location = loc;
    } else {
      rest.push(line);
    }
  });
  return { contacts, rest };
}

function parseList(lines: string[]): string[] {
  return lines.flatMap(l => l.split(/[,;]/)).map(s => s.trim()).filter(Boolean);
}

function parseLanguages(lines: string[]): LanguageEntry[] {
  return parseList(lines).map(item => {
    const [language, ...rest] = item.split(/[—–:(-]/);
    return { language: language.trim(), proficiency: rest.join(' ').replace(/\)/g, '').trim() };
  });
}

const STOP = new Set(('and or the a an of to in for with on at by is are be as we you our your from will ' +
  'и в на с по для к от до из за что как или не мы вы наш ваш будет это опыт работы знание умение требования ' +
  'обязанности условия experience years year work team').split(' '));

function keywords(text: string): string[] {
  const words = text.match(/[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9+#.]{1,}/g) ?? [];
  const seen = new Map<string, string>();
  for (const w of words) {
    const clean = w.replace(/\.$/, '');
    const k = clean.toLowerCase();
    if (k.length < 3 && !/^[A-Z]{2}$/.test(clean)) continue;
    if (STOP.has(k) || seen.has(k)) continue;
    seen.set(k, clean);
  }
  return Array.from(seen.values());
}

function clamp(n: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, Math.round(n))); }

export async function runMockPipeline(
  resumeText: string,
  jobDescription: string,
  language = 'en',
  additionalContext = '',
): Promise<PipelineResult> {
  if (MOCK_DELAY_MS > 0) await new Promise(r => setTimeout(r, MOCK_DELAY_MS));
  const ru = language === 'ru';
  const fullResume = `${resumeText}\n${additionalContext}`;
  const s = splitSections(resumeText);
  const extra = splitSections(additionalContext);

  const jobKeywords = keywords(jobDescription).slice(0, 40);
  const resumeLower = fullResume.toLowerCase();
  const matched = jobKeywords.filter(k => resumeLower.includes(k.toLowerCase()));
  const missing = jobKeywords.filter(k => !resumeLower.includes(k.toLowerCase()));
  const coverage = jobKeywords.length ? matched.length / jobKeywords.length : 0;
  const pct = clamp(15 + coverage * 80, 5, 95);
  const verdict = pct >= 75 ? 'Strong' : pct >= 50 ? 'Good' : pct >= 25 ? 'Fair' : 'Weak';
  const firstJobLine = jobDescription.split(/\r?\n/).map(l => l.trim()).find(Boolean) ?? '';

  const skills: SkillGroup[] = [];
  const skillList = parseList([...s.skills, ...extra.skills]);
  if (skillList.length) skills.push({ category: ru ? 'Навыки' : 'Skills', skills: skillList });

  const { contacts, rest: headerRest } = parseContacts(s.header);
  const summary = s.summary.join(' ') || headerRest.join(' ');
  const missingInfo: string[] = [];
  if (!s.summary.length) missingInfo.push(ru ? 'Нет раздела «О себе»' : 'No summary section');
  if (!s.experience.length) missingInfo.push(ru ? 'Не найден раздел «Опыт работы»' : 'No experience section found');
  if (!/\d+\s?%|\d{2,}/.test(s.experience.join(' '))) {
    missingInfo.push(ru ? 'Нет измеримых достижений (цифр) в опыте' : 'No measurable achievements in experience');
  }

  const score10 = clamp(4 + coverage * 6, 1, 10);
  return {
    resumeAnalysis: {
      structure: score10, readability: score10, atsCompatibility: score10, keywordCoverage: clamp(coverage * 10, 1, 10),
      careerProgression: score10, technicalDepth: score10, measurableAchievements: score10, grammar: 8,
      consistency: 8, overallScore: score10,
      strengths: matched.slice(0, 3).map(k => (ru ? `Есть ключевое слово: ${k}` : `Has keyword: ${k}`)),
      weaknesses: missing.slice(0, 3).map(k => (ru ? `Нет ключевого слова: ${k}` : `Missing keyword: ${k}`)),
    },
    jobAnalysis: {
      requiredSkills: jobKeywords.slice(0, 8), preferredSkills: jobKeywords.slice(8, 14),
      atsKeywords: jobKeywords.slice(0, 20), softSkills: [], responsibilities: [],
      seniorityLevel: '', jobTitle: firstJobLine.slice(0, 80), industry: '',
    },
    gapAnalysis: {
      strongMatches: matched.slice(0, 10), partialMatches: [], missing: missing.slice(0, 10),
      weakSections: missingInfo, opportunities: [],
    },
    optimizedResume: {
      contacts,
      professionalSummary: summary,
      experience: parseExperience(s.experience),
      skills,
      education: parseEducation(s.education),
      certifications: parseList([...s.certifications, ...extra.certifications]),
      languages: parseLanguages(s.languages),
      missingInfo,
    },
    scores: {
      atsCompatibility: pct, recruiterAppeal: clamp(pct - 5, 1, 100), overallQuality: clamp(pct, 1, 100),
      competitiveness: clamp(pct - 10, 1, 100), remainingWeaknesses: missing.slice(0, 5),
    },
    passingChance: {
      percentage: pct, verdict,
      summary: ru
        ? `[MOCK] Совпадение ключевых слов: ${matched.length} из ${jobKeywords.length}.`
        : `[MOCK] Keyword match: ${matched.length} of ${jobKeywords.length}.`,
      keyStrengths: matched.slice(0, 3), keyRisks: missing.slice(0, 3),
      tips: missing.slice(0, 2).map(k => (ru ? `Если у вас есть опыт с «${k}», укажите его` : `If you have experience with "${k}", mention it`)),
    },
  };
}
