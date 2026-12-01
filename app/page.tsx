'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import Tutorial from '@/components/Tutorial';
import { t, LANGUAGES, detectLang, type Lang } from '@/lib/i18n';
import { applyContactEdits, hasContactEdits, wordOverlap, type ContactEdits } from '@/lib/resume-format';
import { CONTACT_EDITS_KEY, DRAFT_KEY, RESULT_STATE_KEYS, SOURCE_KEY, readJSON, removeKeys, writeJSON, type Draft, type ReuseChoice, type SourceData } from '@/lib/session';

const MAX_EXTRA_FILES = 3;
const ACCEPT = '.pdf,.docx,.png,.jpg,.jpeg';
/**
 * R2-13: примерные моменты (в секундах) смены этапов на экране ожидания. Ответ сервера один, настоящего
 * прогресса нет: пайплайн делает 6 вызовов ИИ подряд, поэтому этапы идут по таймеру, а последний
 * остаётся активным до ответа. На экране так и написано: «этапы показаны примерно».
 */
const STAGE_AT_SEC = [0, 5, 10, 16, 35];
/** R2-11: если в поле резюме меньше этой доли слов из выбранного резюме — вставлено другое резюме. */
const SAME_RESUME_OVERLAP = 0.5;

function formatElapsed(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export default function HomePage() {
  const router = useRouter();
  const [lang, setLang] = useState<Lang>('en');
  const [resumeText, setResumeText] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState(false);
  const [fileLoading, setFileLoading] = useState(false);
  const [extraError, setExtraError] = useState('');
  const [inputMode, setInputMode] = useState<'file' | 'text'>('file');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [extraFiles, setExtraFiles] = useState<{ name: string; text: string }[]>([]);
  const [extraLoading, setExtraLoading] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [reuse, setReuse] = useState<Draft['reuse']>(undefined);
  // R1-26: выбор «исходное резюме / версия под прошлую вакансию с правками»
  const [reuseChoice, setReuseChoice] = useState<ReuseChoice | null>(null);
  // R2-12: есть ли сохранённые правки контактов из редактора (подставятся в следующий результат)
  const [contactEditsSaved, setContactEditsSaved] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  // R3-10: резюме, которое подставила кнопка «Под другую вакансию», когда выбора нет (reuse без reuseChoice)
  const reuseBaseRef = useRef('');
  // R2-13: сколько секунд идёт оптимизация
  const [elapsed, setElapsed] = useState(0);
  const progressRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const extraRef = useRef<HTMLInputElement>(null);
  const langRef = useRef<HTMLDivElement>(null);
  const tr = t[lang];

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (langRef.current && !langRef.current.contains(e.target as Node)) setLangOpen(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => {
    // Первый визит: язык браузера (ru-RU → русский), дальше — сохранённый выбор (R1-05)
    setLang(detectLang(localStorage.getItem('lang'), navigator.languages));
    if (!localStorage.getItem('tutorialSeen')) setShowTutorial(true);
    // R1-26: восстановить черновик формы (резюме, вакансию, доп. файлы)
    {
      const d = readJSON<Draft>(DRAFT_KEY);
      if (d) {
        setInputMode(d.inputMode === 'text' ? 'text' : 'file');
        setResumeText(d.resumeText ?? '');
        setFileName(d.fileName ?? '');
        setJobDescription(d.jobDescription ?? '');
        setExtraFiles(Array.isArray(d.extraFiles) ? d.extraFiles : []);
        setReuse(d.reuse);
        setReuseChoice(d.reuseChoice?.original && typeof d.reuseChoice.edited === 'string' ? d.reuseChoice : null);
        reuseBaseRef.current = d.reuse ? (d.resumeText ?? '') : '';
      }
    }
    setContactEditsSaved(hasContactEdits(readJSON<ContactEdits>(CONTACT_EDITS_KEY)));
    setDraftReady(true);
  }, []);

  useEffect(() => {
    if (!draftReady) return;
    const draft: Draft = {
      inputMode, resumeText, jobDescription, extraFiles, reuse,
      // имя файла, который не удалось прочитать, не сохраняем
      fileName: fileError ? '' : fileName,
      ...(reuseChoice ? { reuseChoice } : {}),
    };
    writeJSON(DRAFT_KEY, draft);
  }, [draftReady, inputMode, resumeText, fileName, fileError, jobDescription, extraFiles, reuse, reuseChoice]);

  /** R1-26: какое резюме взять для новой вакансии. */
  function chooseReuse(which: 'original' | 'edited') {
    if (!reuseChoice) return;
    setFileError(false);
    if (which === 'original') {
      const o = reuseChoice.original;
      setInputMode(o.inputMode === 'file' && o.fileName ? 'file' : 'text');
      setResumeText(o.text);
      setFileName(o.fileName);
    } else {
      setInputMode('text');
      setResumeText(reuseChoice.edited);
      setFileName('');
    }
    setReuse(which);
  }

  /** Резюме заменено новым (другой файл или пустое поле) — прошлое «исходное» больше не относится к делу. */
  function forgetReuse() {
    reuseBaseRef.current = '';
    setReuse(undefined);
    setReuseChoice(null);
    // R2-12: правки контактов относились к прошлому резюме
    removeKeys([CONTACT_EDITS_KEY]);
    setContactEditsSaved(false);
  }

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  // R2-13: пока идёт оптимизация — таймер, панель этапов в поле зрения и предупреждение при закрытии вкладки
  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    progressRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => { clearInterval(timer); window.removeEventListener('beforeunload', warn); };
  }, [loading]);

  /**
   * R2-11: поле резюме изменили вручную. Если вместо резюме, выбранного при «Под другую вакансию»,
   * вставлено другое (большинство слов новые), прошлый выбор и прошлое «исходное» больше не относятся к делу.
   * R3-10: то же, когда выбора нет (3-я вакансия без новых правок): сравниваем с резюме, которое подставила кнопка.
   */
  function changeResumeText(value: string) {
    setResumeText(value);
    if (!value.trim()) { forgetReuse(); return; }
    const bases = (reuseChoice
      ? [reuseChoice.edited, reuseChoice.original.text]
      : reuse ? [reuseBaseRef.current] : []
    ).filter(b => b.trim());
    if (bases.length && bases.every(b => wordOverlap(value, b) < SAME_RESUME_OVERLAP)) forgetReuse();
  }

  function changeLang(l: Lang) {
    setLang(l);
    localStorage.setItem('lang', l);
  }

  function closeTutorial() {
    localStorage.setItem('tutorialSeen', '1');
    setShowTutorial(false);
  }

  async function parseFile(file: File): Promise<string> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? ''}/api/parse`, { method: 'POST', body: fd });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    return data.text;
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setFileError(false);
    setFileLoading(true);
    forgetReuse();
    setError('');
    try {
      const text = await parseFile(file);
      if (!text.trim()) throw new Error('empty text');
      setResumeText(text);
    } catch (err) {
      // Ошибку показываем прямо под полем загрузки и на языке интерфейса (R1-07);
      // текст предыдущего файла не оставляем, чтобы не отправить не то резюме.
      console.warn('Resume parse failed:', err);
      setResumeText('');
      setFileError(true);
    } finally {
      setFileLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleExtraFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    const remaining = MAX_EXTRA_FILES - extraFiles.length;
    const toProcess = files.slice(0, remaining);
    setExtraLoading(true);
    setExtraError('');
    try {
      const results = await Promise.all(toProcess.map(async f => ({
        name: f.name,
        text: await parseFile(f),
      })));
      setExtraFiles(prev => [...prev, ...results]);
    } catch (err) {
      console.warn('Additional file parse failed:', err);
      setExtraError(tr.extraFileParseError);
    } finally {
      setExtraLoading(false);
      if (extraRef.current) extraRef.current.value = '';
    }
  }

  function removeExtra(idx: number) {
    setExtraFiles(prev => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!resumeText.trim()) { setError(tr.errorNoResume); return; }
    if (!jobDescription.trim()) { setError(tr.errorNoJob); return; }
    setLoading(true);
    setError('');
    try {
      const additionalContext = extraFiles.map(f => `[${f.name}]\n${f.text}`).join('\n\n');
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? ''}/api/optimize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resumeText, jobDescription, language: lang, additionalContext }),
      });
      const data = await res.json();
      if (data.error) { setError(data.error); return; }
      // R2-12: имя и контакты, исправленные в редакторе прошлых результатов, переходят в каждый следующий
      // (ИИ контакты не адаптирует, а копирует из резюме). Поле не подменяется, если пользователь сам изменил
      // его в тексте резюме или загрузил другое резюме: тогда его новый текст важнее, а правка забывается.
      const contactEdits = readJSON<ContactEdits>(CONTACT_EDITS_KEY);
      if (hasContactEdits(contactEdits) && data.optimizedResume) {
        const applied = applyContactEdits(contactEdits, data.optimizedResume.contacts, resumeText);
        data.optimizedResume.contacts = applied.contacts;
        if (hasContactEdits(applied.kept)) writeJSON(CONTACT_EDITS_KEY, applied.kept);
        else removeKeys([CONTACT_EDITS_KEY]);
      }
      try {
        const usage = JSON.parse(localStorage.getItem('usage') || '{"total":0,"used":0}');
        usage.used += 1;
        localStorage.setItem('usage', JSON.stringify(usage));
      } catch {}
      sessionStorage.setItem('pipelineResult', JSON.stringify(data));
      sessionStorage.setItem('lang', lang);
      // Исходное резюме — для сравнения «было → стало» на странице результата (R1-14).
      // R1-26: если отправлена версия под прошлую вакансию, исходным остаётся то, что пользователь загрузил сам.
      // Хранится только в этой вкладке браузера.
      const original = reuse === 'edited' && reuseChoice
        ? reuseChoice.original
        : { text: resumeText, fileName: inputMode === 'file' ? fileName : '', inputMode };
      const source: SourceData = { ...original, extra: additionalContext };
      writeJSON(SOURCE_KEY, source);
      // R2-07: правки и язык файла прошлого результата к новому не относятся
      removeKeys(RESULT_STATE_KEYS);
      router.push('/result');
    } catch {
      setError(tr.errorUnexpected);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <main className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
        {/* Top bar */}
        <div className="fixed top-4 left-4 right-4 z-30 flex items-center justify-between">
          <button
            onClick={() => setSidebarOpen(true)}
            aria-label={tr.openMenu}
            className="w-10 h-10 bg-white rounded-xl shadow-sm border border-gray-200 flex items-center justify-center hover:bg-gray-50"
          >
            <svg className="w-5 h-5 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          {/* Language selector */}
          <div ref={langRef} className="relative">
            <button
              onClick={() => setLangOpen(o => !o)}
              className="flex items-center gap-1.5 px-3 py-2 bg-white rounded-xl shadow-sm border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
            >
              {lang.toUpperCase()}
              <svg className={`w-3.5 h-3.5 text-gray-400 transition-transform ${langOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {langOpen && (
              <div className="absolute right-0 top-full mt-1 bg-white rounded-xl shadow-lg border border-gray-200 overflow-hidden z-50 w-36">
                {LANGUAGES.map(l => (
                  <button
                    key={l.code}
                    onClick={() => { changeLang(l.code); setLangOpen(false); }}
                    className={`w-full flex items-center gap-2.5 px-4 py-2.5 text-sm transition-colors text-left ${
                      lang === l.code ? 'bg-blue-50 text-blue-600 font-semibold' : 'text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <span>{l.flag}</span>
                    <span>{l.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="w-full max-w-2xl mt-16">
          <h1 className="text-3xl font-bold text-gray-900 mb-2 text-center">{tr.appName}</h1>
          <p className="text-gray-600 text-center mb-4 text-base">{tr.appTagline}</p>
          {/* R1-28: короткие причины доверить резюме — только то, что действительно делает приложение */}
          {/* R2-14: короткий заголовок и одна строка пояснения; точные подробности (R2-10) — под «Подробнее» */}
          <div data-testid="trust-points" className="mx-auto mb-8 max-w-xl">
            <ul className="space-y-2">
              {tr.trustTitles.map((title, i) => (
                <li key={title} data-testid="trust-headline" className="flex items-start gap-2 text-sm text-gray-700">
                  <svg className="w-4 h-4 mt-0.5 flex-shrink-0 text-green-700" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span><strong className="font-semibold text-gray-900">{title}.</strong> {tr.trustLines[i]}</span>
                </li>
              ))}
            </ul>
            <details data-testid="trust-details" className="mt-2 ml-6 text-sm text-gray-700">
              <summary className="cursor-pointer text-blue-700 hover:underline">{tr.trustMore}</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {tr.trustPoints.map(point => <li key={point}>{point}</li>)}
              </ul>
            </details>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6 bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
            {/* Resume */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">{tr.yourResume}</label>
              {reuseChoice ? (
                <fieldset data-testid="reuse-notice" className="mb-3 bg-blue-50 border border-blue-200 rounded-lg p-3 text-blue-900 text-sm">
                  <legend className="sr-only">{tr.reuseChoiceTitle}</legend>
                  <p aria-hidden="true" className="font-semibold mb-2">{tr.reuseChoiceTitle}</p>
                  {(['original', 'edited'] as const).map(which => (
                    <label key={which} className="flex items-start gap-2 py-1 cursor-pointer">
                      <input type="radio" name="reuse-choice" data-testid={`reuse-${which}`} className="mt-1 flex-shrink-0"
                        checked={(reuse === 'edited' ? 'edited' : 'original') === which} onChange={() => chooseReuse(which)} />
                      <span className="min-w-0 break-words">
                        <span className="block font-medium">
                          {which === 'original'
                            ? tr.reuseOriginal(reuseChoice.original.fileName)
                            : tr.reuseEdited(reuseChoice.job)}
                        </span>
                        {/* R3-12: про контакты — одна фраза, прямо в подсказке к «Исходному резюме» */}
                        {which === 'original' && contactEditsSaved ? (
                          <span data-testid="reuse-contacts-note" className="block text-blue-800">{tr.reuseOriginalHintContacts}</span>
                        ) : (
                          <span className="block text-blue-800">
                            {which === 'original' ? tr.reuseOriginalHint : tr.reuseEditedHint}
                          </span>
                        )}
                      </span>
                    </label>
                  ))}
                  <p className="mt-1">{tr.reuseNext}</p>
                </fieldset>
              ) : reuse && resumeText.trim() && (
                <div data-testid="reuse-notice" role="status"
                  className="mb-3 bg-blue-50 border border-blue-200 rounded-lg p-3 text-blue-900 text-sm">
                  {reuse === 'edited' ? tr.reuseNoticeEdited : tr.reuseNotice}
                  {contactEditsSaved && <p data-testid="reuse-contacts-note" className="mt-1">{tr.reuseContactsKept}</p>}
                </div>
              )}
              <div className="flex gap-2 mb-3">
                <button type="button" onClick={() => setInputMode('file')}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${inputMode === 'file' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                  {tr.uploadFile}
                </button>
                <button type="button" onClick={() => setInputMode('text')}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${inputMode === 'text' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                  {tr.pasteText}
                </button>
              </div>

              {inputMode === 'file' ? (
                <div onClick={() => fileRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer hover:border-blue-400 hover:bg-blue-50 transition-colors ${fileError ? 'border-red-300' : 'border-gray-300'}`}>
                  <input ref={fileRef} data-testid="resume-file" type="file" accept={ACCEPT} className="hidden" onChange={handleFileUpload} />
                  {fileName ? (
                    <>
                      <p data-testid="resume-file-name"
                        className={`font-medium break-all ${fileError ? 'text-red-700 line-through' : fileLoading ? 'text-gray-600' : 'text-blue-700'}`}>
                        {fileName}
                      </p>
                      <p className="text-gray-600 text-sm mt-1">{fileLoading ? tr.fileReading : tr.fileChange}</p>
                    </>
                  ) : (
                    <>
                      <p className="text-gray-700 text-sm">{tr.uploadHint}</p>
                      <p className="text-gray-600 text-sm mt-1">{tr.uploadSize}</p>
                    </>
                  )}
                </div>
              ) : null}
              {inputMode === 'file' && fileError && (
                <div data-testid="resume-file-error" role="alert"
                  className="mt-2 bg-red-50 border border-red-200 rounded-lg p-3 text-red-800 text-sm">
                  {tr.fileParseError}
                </div>
              )}
              {inputMode === 'text' && (
                <textarea data-testid="resume-text" value={resumeText} onChange={e => changeResumeText(e.target.value)}
                  placeholder={tr.pasteResumePlaceholder} rows={8}
                  className="w-full border border-gray-300 rounded-xl p-3 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none" />
              )}
            </div>

            {/* Job description */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">{tr.jobDescription}</label>
              <p className="text-sm text-gray-600 mb-2">{tr.jobDescHint}</p>
              <textarea data-testid="job-description" value={jobDescription} onChange={e => setJobDescription(e.target.value)}
                placeholder={tr.jobDescPlaceholder} rows={8}
                className="w-full border border-gray-300 rounded-xl p-3 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none" />
            </div>

            {/* Additional files */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">{tr.additionalFiles}</label>
              <p className="text-sm text-gray-600 mb-3">{tr.additionalFilesHint}</p>

              {extraFiles.map((f, i) => (
                <div key={i} className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2 mb-2">
                  <span className="text-sm flex-1 truncate text-gray-700">{f.name}</span>
                  {/* R2-02: заметный крестик (контраст ≥ 4.5:1) с подписью для экранного диктора */}
                  <button type="button" onClick={() => removeExtra(i)} data-testid={`extra-file-remove-${i}`}
                    aria-label={`${tr.removeFile}: ${f.name}`} title={tr.removeFile}
                    className="-m-1 p-1.5 rounded-md text-gray-700 hover:text-red-700 hover:bg-red-50 transition-colors flex-shrink-0">
                    <svg className="w-5 h-5" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              ))}

              {extraFiles.length < MAX_EXTRA_FILES && (
                <button type="button" onClick={() => extraRef.current?.click()}
                  disabled={extraLoading}
                  className="w-full border-2 border-dashed border-gray-200 rounded-xl py-3 text-sm text-gray-500 hover:border-blue-400 hover:text-blue-600 transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
                  <input ref={extraRef} data-testid="extra-files" type="file" accept={ACCEPT} multiple className="hidden" onChange={handleExtraFiles} />
                  {extraLoading ? (
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                    </svg>
                  ) : (
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                    </svg>
                  )}
                  {tr.addFile} ({extraFiles.length}/{MAX_EXTRA_FILES})
                </button>
              )}
              {extraError && (
                <div data-testid="extra-file-error" role="alert"
                  className="mt-2 bg-red-50 border border-red-200 rounded-lg p-3 text-red-800 text-sm">
                  {extraError}
                </div>
              )}
            </div>

            {error && (
              <div data-testid="form-error" className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-700 text-sm">{error}</div>
            )}

            <button type="submit" data-testid="optimize-submit" disabled={loading}
              className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white font-semibold py-3 rounded-xl transition-colors">
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                  </svg>
                  {tr.optimizing}
                </span>
              ) : tr.optimizeBtn}
            </button>
            {loading && (
              <div ref={progressRef} data-testid="optimize-progress" role="status" aria-live="polite"
                className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
                <p className="font-medium">{tr.loadingHint}</p>
                <ol className="mt-3 space-y-1.5">
                  {tr.loadingStages.map((stage, i) => {
                    const current = STAGE_AT_SEC.filter(at => elapsed >= at).length - 1;
                    const state = i < current ? 'done' : i === current ? 'current' : 'pending';
                    return (
                      <li key={stage} data-testid="optimize-stage" data-state={state} aria-current={state === 'current' ? 'step' : undefined}
                        className={`flex items-center gap-2 ${state === 'pending' ? 'text-blue-800' : ''} ${state === 'current' ? 'font-semibold' : ''}`}>
                        <span aria-hidden="true" className="inline-flex w-4 justify-center">
                          {state === 'done' ? '✓' : state === 'current' ? (
                            <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24" fill="none">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                            </svg>
                          ) : '•'}
                        </span>
                        {stage}
                      </li>
                    );
                  })}
                </ol>
                <p className="mt-3 text-blue-800" aria-live="off">
                  <span data-testid="optimize-elapsed">{tr.loadingElapsed(formatElapsed(elapsed))}</span>
                  {' · '}{tr.loadingStagesNote}
                </p>
              </div>
            )}
          </form>
        </div>
      </main>

      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} lang={lang} onShowTutorial={() => setShowTutorial(true)} />
      {showTutorial && <Tutorial onClose={closeTutorial} lang={lang} />}
    </>
  );
}
