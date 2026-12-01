/**
 * Ключи и формат данных, которые страницы хранят в sessionStorage (только в этой вкладке браузера,
 * до её закрытия; на сервер ничего не сохраняется).
 */

/** Черновик формы на главной (R1-26). */
export const DRAFT_KEY = 'homeDraft';
/** Исходный текст резюме для сравнения «было → стало» (R1-14). */
export const SOURCE_KEY = 'sourceResume';
/** Выбранный язык файла: { key: отпечаток pipelineResult, lang } (R2-06). */
export const FILE_LANG_KEY = 'exportFileLang';
/** Правки из редактора: { key: отпечаток pipelineResult, resume } (R1-27). */
export const EDITED_KEY = 'editedResume';

/**
 * Черновик формы: после «Назад» в браузере или «Под другую вакансию» резюме не нужно загружать заново.
 * reuse — форма заполнена кнопкой «Под другую вакансию» ('edited' — вместе с правками из редактора).
 */
export type Draft = {
  inputMode: 'file' | 'text';
  resumeText: string;
  fileName: string;
  jobDescription: string;
  extraFiles: { name: string; text: string }[];
  reuse?: 'plain' | 'edited';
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
