
/**
 * Ключи и формат данных, которые страницы хранят в sessionStorage (только в этой вкладке браузера,
 * до её закрытия; на сервер ничего не сохраняется).
 */

/** Черновик формы на главной (R1-26). */
export const DRAFT_KEY = 'homeDraft';
/**
 * Исходное резюме — то, что пользователь загрузил или вставил сам (R1-14, R1-26).
 * Сравнение «было → стало» всегда идёт с ним. Когда новую вакансию отправляют с версией
 * под прошлую вакансию, этот ключ не перезаписывается.
 */
export const SOURCE_KEY = 'sourceResume';
/** Выбранный язык файла: { key: отпечаток pipelineResult, lang } (R2-06). */
export const FILE_LANG_KEY = 'exportFileLang';
/** Правки из редактора: { key: отпечаток pipelineResult, resume } (R1-27). */
export const EDITED_KEY = 'editedResume';
/**
 * R2-12: имя и контакты, исправленные в редакторе (ContactEdits из lib/resume-format), — отдельно от результата.
 * Подставляются в каждый следующий результат, пока пользователь не изменит эти контакты в тексте резюме
 * или не загрузит другое резюме. Очищаются при «Начать заново» и при замене резюме.
 */
export const CONTACT_EDITS_KEY = 'contactEdits';

/** Исходное резюме: текст и откуда он взят (файл или вставленный текст). */
export type OriginalResume = {
  text: string;
  fileName: string;
  inputMode: 'file' | 'text';
};

/** Содержимое SOURCE_KEY. extra — текст дополнительных документов. */
export type SourceData = Partial<OriginalResume> & { text: string; extra?: string };

/**
 * Выбор при «Под другую вакансию», если в редакторе были правки (R1-26):
 * исходное резюме или версия под прошлую вакансию (job) вместе с правками (edited — её текст).
 */
export type ReuseChoice = {
  original: OriginalResume;
  edited: string;
  job: string;
};

/**
 * Черновик формы: после «Назад» в браузере или «Под другую вакансию» резюме не нужно загружать заново.
 * reuse — форма заполнена кнопкой «Под другую вакансию»: 'plain' — исходное резюме, выбора нет;
 * 'original' / 'edited' — что выбрано в reuseChoice.
 */
export type Draft = {
  inputMode: 'file' | 'text';
  resumeText: string;
  fileName: string;
  jobDescription: string;
  extraFiles: { name: string; text: string }[];
  reuse?: 'plain' | 'original' | 'edited';
  reuseChoice?: ReuseChoice;
};

/** Ключи результата прошлой оптимизации (R2-07): очищаются при «Начать заново» и новой отправке. */
export const RESULT_STATE_KEYS = [EDITED_KEY, FILE_LANG_KEY] as const;

export function removeKeys(keys: readonly string[]): void {
  for (const k of keys) {
    try { sessionStorage.removeItem(k); } catch { /* недоступно */ }
  }
}

export function readJSON<T>(key: string): T | null {
  try { return JSON.parse(sessionStorage.getItem(key) || 'null') as T | null; } catch { return null; }
}

export function writeJSON(key: string, value: unknown): void {
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* хранилище переполнено или недоступно */ }
}
