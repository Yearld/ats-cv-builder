'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PipelineResult, OptimizedResume, ExperienceEntry, SkillGroup, ContactInfo, EducationEntry, LanguageEntry } from '@/types/cv';
import Sidebar from '@/components/Sidebar';
import Tutorial from '@/components/Tutorial';
import { t, detectLang, isLang, LANGUAGES, type Lang } from '@/lib/i18n';
import { emptyContacts, exportFileName, fingerprint, guessResumeLang, normalizeContacts, recordContactEdits, resumeToPlainText, type ContactEdits, SECTION_HEADING_LINES, tidySourceText } from '@/lib/resume-format';
import { pdfUnsupportedChars } from '@/lib/pdf-text';
import { scoreTone, TONE_STYLE, type Tone } from '@/lib/score';
import { CONTACT_EDITS_KEY, DRAFT_KEY, EDITED_KEY, FILE_LANG_KEY, RESULT_STATE_KEYS, SOURCE_KEY, readJSON, removeKeys, writeJSON, type Draft, type OriginalResume, type SourceData } from '@/lib/session';

type Tab = 'chance' | 'analysis' | 'ats' | 'gap' | 'resume' | 'scores';
/** Где нажали «Скачать»: вверху страницы, под редактором или на закреплённой панели телефона (R3-03). */
type ExportWhere = 'top' | 'bottom' | 'sticky';
type Tr = (typeof t)[Lang];

export default function ResultPage() {
  const router = useRouter();
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('chance');
  const [editableResume, setEditableResume] = useState<OptimizedResume | null>(null);
  const [exporting, setExporting] = useState<'pdf' | 'docx' | null>(null);
  // where — у какой панели кнопок показать уведомление: вверху страницы или под редактором (R2-04)
  const [exportNotice, setExportNotice] = useState<{ ok: boolean; text: string; where: ExportWhere } | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [lang, setLang] = useState<Lang>('en');
  const resultKey = useRef('');
  const [hasEdits, setHasEdits] = useState(false);
  const [sourceText, setSourceText] = useState('');
  const [compareOpen, setCompareOpen] = useState(false);
  // R2-06: язык файла (заголовки разделов и имя файла) отдельно от языка интерфейса
  const [fileLang, setFileLang] = useState<Lang>('en');

  useEffect(() => {
    const stored = sessionStorage.getItem('pipelineResult');
    if (!stored) { router.push('/'); return; }
    const parsed: PipelineResult = JSON.parse(stored);
    setResult(parsed);
    resultKey.current = fingerprint(stored);
    let resume: OptimizedResume = JSON.parse(JSON.stringify(parsed.optimizedResume));
    // R1-27: правки из редактора переживают перезагрузку и выгрузку вкладки браузером.
    // Берём их, только если они сделаны для этого же результата (новая оптимизация их не подхватит).
    const saved = readJSON<{ key: string; resume: OptimizedResume }>(EDITED_KEY);
    if (saved && saved.key === resultKey.current && saved.resume) { resume = saved.resume; setHasEdits(true); }
    // Результаты, сохранённые до появления блока контактов, его не содержат
    resume.contacts = resume.contacts ? normalizeContacts(resume.contacts) : emptyContacts();
    setEditableResume(resume);
    setSourceText(readJSON<{ text: string }>(SOURCE_KEY)?.text ?? '');
    const l = detectLang(sessionStorage.getItem('lang') || localStorage.getItem('lang'), navigator.languages);
    setLang(l);
    const savedFileLang = readJSON<{ key: string; lang: string }>(FILE_LANG_KEY);
    setFileLang(savedFileLang && savedFileLang.key === resultKey.current && isLang(savedFileLang.lang)
      ? savedFileLang.lang : guessResumeLang(resume, l));
    document.documentElement.lang = l;
  }, [router]);

  useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);

  function changeFileLang(l: Lang) {
    setFileLang(l);
    writeJSON(FILE_LANG_KEY, { key: resultKey.current, lang: l });
  }

  /** Правка в редакторе: обновить состояние и сразу сохранить в sessionStorage (R1-27). */
  function editResume(r: OptimizedResume) {
    setEditableResume(r);
    setHasEdits(true);
    writeJSON(EDITED_KEY, { key: resultKey.current, resume: r });
  }

  /**
   * R1-26: «Под другую вакансию» — на главной остаются резюме и дополнительные документы, очищается только вакансия.
   * По умолчанию берётся исходное резюме (то, что пользователь загрузил сам). Если в редакторе были правки,
   * на главной можно выбрать вместо него версию под эту вакансию вместе с правками.
   */
  function forAnotherVacancy() {
    const prev = readJSON<Draft>(DRAFT_KEY);
    const source = readJSON<SourceData>(SOURCE_KEY);
    const fileName = source ? (source.fileName ?? prev?.fileName ?? '') : (prev?.fileName ?? '');
    const mode = source?.inputMode ?? prev?.inputMode ?? 'text';
    const original: OriginalResume = {
      text: source?.text ?? prev?.resumeText ?? '',
      fileName,
      // файл без имени показать нельзя — тогда показываем текст
      inputMode: mode === 'file' && fileName ? 'file' : 'text',
    };
    const extraFiles = prev?.extraFiles ?? [];
    const edited = hasEdits && editableResume ? resumeToPlainText(editableResume, fileLang) : '';
    let draft: Draft;
    if (original.text.trim()) {
      draft = {
        inputMode: original.inputMode, resumeText: original.text, fileName: original.fileName,
        jobDescription: '', extraFiles, reuse: edited ? 'original' : 'plain',
      };
      if (edited) {
        draft.reuseChoice = { original, edited, job: result?.jobAnalysis?.jobTitle ?? '' };
      }
    } else if (edited) {
      // исходный текст недоступен (хранилище очищено) — остаётся только версия с правками
      draft = { inputMode: 'text', resumeText: edited, fileName: '', jobDescription: '', extraFiles, reuse: 'edited' };
    } else {
      draft = { inputMode: original.inputMode, resumeText: '', fileName: '', jobDescription: '', extraFiles };
    }
    writeJSON(DRAFT_KEY, draft);
    // R2-12: правки «Имя и контакты» хранятся отдельно от результата и копятся от вакансии к вакансии:
    // прошлые правки остаются, даже если в этот раз контакты не трогали (они уже подставлены в результат).
    if (editableResume) {
      const edits = recordContactEdits(readJSON<ContactEdits>(CONTACT_EDITS_KEY), result?.optimizedResume?.contacts, editableResume.contacts);
      if (Object.keys(edits).length) writeJSON(CONTACT_EDITS_KEY, edits);
      else removeKeys([CONTACT_EDITS_KEY]);
    }
    router.push('/');
  }

  /** «Начать заново»: пустая форма, правки и выбор языка файла прошлого результата тоже удаляются (R2-07). */
  function startOver() {
    removeKeys([DRAFT_KEY, SOURCE_KEY, CONTACT_EDITS_KEY, ...RESULT_STATE_KEYS]);
    router.push('/');
  }

  // R3-03: на телефоне панель PDF / Word закреплена внизу, когда обе обычные панели кнопок вне экрана
  const topExportRef = useRef<HTMLDivElement>(null);
  const bottomExportRef = useRef<HTMLDivElement>(null);
  const [exportBarsVisible, setExportBarsVisible] = useState(true);
  const ready = !!result && !!editableResume;
  useEffect(() => {
    if (!ready || typeof IntersectionObserver === 'undefined') return;
    const seen = new Map<Element, boolean>();
    const io = new IntersectionObserver(entries => {
      for (const e of entries) seen.set(e.target, e.isIntersecting);
      setExportBarsVisible(Array.from(seen.values()).some(Boolean));
    });
    for (const el of [topExportRef.current, bottomExportRef.current]) if (el) { seen.set(el, false); io.observe(el); }
    return () => io.disconnect();
  }, [ready, activeTab]);
  const showSticky = !exportBarsVisible;

  const tr = t[lang];
  const tabsRef = useRef<HTMLDivElement>(null);
  function openTab(tab: Tab) {
    setActiveTab(tab);
    tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  // R1-20: буквы письменностей, которых нет в шрифте PDF (китайский, грузинский и т.п.), в PDF пропадут —
  // предупреждаем заранее и советуем DOCX (Word подставит шрифт сам)
  // R1-23: проверяем только то, что попадает в PDF (missingInfo в файл не печатается)
  const pdfDropped = useMemo(() => (editableResume ? pdfUnsupportedChars({ ...editableResume, missingInfo: [] }) : []), [editableResume]);

  function showNotice(ok: boolean, text: string, where: ExportWhere) {
    setExportNotice({ ok, text, where });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setExportNotice(null), 8000);
  }

  async function handleExport(format: 'pdf' | 'docx', where: ExportWhere = 'top') {
    if (!editableResume) return;
    setExporting(format);
    setExportNotice(null);
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? ''}/api/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resume: editableResume, format, language: fileLang }),
      });
      if (!res.ok) { showNotice(false, tr.exportFailed, where); return; }
      const blob = await res.blob();
      const fileName = exportFileName(editableResume, fileLang, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Немедленный revoke может сорвать имя файла (Chromium сохраняет как «download»)
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      showNotice(true, `${tr.exportDone} ${fileName}. ${tr.exportDoneHint}`, where);
    } catch {
      showNotice(false, tr.exportFailed, where);
    } finally {
      setExporting(null);
    }
  }

  // R2-09: подпись честно говорит, что меняется (заголовки и имя файла), а что нет (текст не переводится)
  const fileLangHint = (testId: string, cls = '') => (
    <p id={`${testId}-hint`} data-testid={`${testId}-hint`} className={`text-sm text-gray-600 ${cls}`}>{tr.fileLanguageHint}</p>
  );
  // hintBelow — подпись выводится отдельно (под редактором — под кнопками, чтобы они стояли рядом с предупреждением R2-04)
  const fileLangSelect = (testId: string, hintBelow = false) => (
    <div className="flex flex-col gap-1 md:items-end">
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <span>{tr.fileLanguage}</span>
        <select data-testid={testId} value={fileLang} onChange={e => isLang(e.target.value) && changeFileLang(e.target.value)}
          aria-describedby={`${testId}-hint`}
          className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          {LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
        </select>
      </label>
      {!hintBelow && fileLangHint(testId, 'md:text-right')}
    </div>
  );

  const noticeBox = exportNotice && (
    <div data-testid="export-notice" role="status" aria-live="polite"
      className={`mb-4 rounded-xl border px-4 py-3 text-sm flex items-start gap-3 ${
        exportNotice.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'
      }`}>
      <span className="flex-1 break-words">{exportNotice.text}</span>
      <button onClick={() => setExportNotice(null)} aria-label={tr.closeNotice} className="opacity-60 hover:opacity-100"><span aria-hidden="true">×</span></button>
    </div>
  );

  if (!result || !editableResume) {
    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center">
        <p className="text-gray-600">{tr.loadingResults}</p>
      </main>
    );
  }

  const { resumeAnalysis, jobAnalysis, gapAnalysis, scores, passingChance } = result;

  const toneLabel: Record<Tone, string> = {
    Strong: tr.verdictStrong, Good: tr.verdictGood, Fair: tr.verdictFair, Weak: tr.verdictWeak,
  };
  // R2-05: цвет и подпись — по тем же порогам, что и на вкладке «Оценки»
  const chanceTone = scoreTone(passingChance?.percentage ?? 0);
  const vc = { ...TONE_STYLE[chanceTone], label: toneLabel[chanceTone] };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'chance',   label: tr.tabChances },
    { id: 'analysis', label: tr.tabAnalysis },
    { id: 'ats',      label: tr.tabATS },
    { id: 'gap',      label: tr.tabGap },
    { id: 'resume',   label: tr.tabResume },
    { id: 'scores',   label: tr.tabScores },
  ];

  return (
    <>
      <main className="min-h-screen bg-gray-50 p-4 pb-24 md:pb-4">
        <div className="max-w-4xl mx-auto">
          {/* Header: на телефоне кнопки уходят во вторую строку, чтобы не перекрывать заголовок */}
          <div className="flex flex-col gap-3 mb-6 md:flex-row md:items-center">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <button onClick={() => setSidebarOpen(true)} aria-label={tr.openMenu}
                className="w-9 h-9 bg-white rounded-xl shadow-sm border border-gray-200 flex items-center justify-center hover:bg-gray-50 flex-shrink-0">
                <svg className="w-4 h-4 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>
              <div className="flex-1 min-w-0">
                <h1 className="text-lg sm:text-xl font-bold text-gray-900 leading-tight">{tr.resumeOptimized}</h1>
                <p className="text-gray-600 text-sm break-words">
                  {jobAnalysis.jobTitle}{jobAnalysis.industry && ` · ${jobAnalysis.industry}`}{jobAnalysis.seniorityLevel && ` · ${jobAnalysis.seniorityLevel}`}
                </p>
              </div>
            </div>
            <div ref={topExportRef} className="flex flex-wrap gap-2 md:flex-shrink-0">
              <button data-testid="export-pdf" onClick={() => handleExport('pdf')} disabled={!!exporting}
                className="flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white text-sm font-medium px-4 py-2 rounded-lg">
                {exporting === 'pdf' ? tr.generating : 'PDF'}
              </button>
              <button data-testid="export-docx" onClick={() => handleExport('docx')} disabled={!!exporting}
                className="flex-1 sm:flex-none whitespace-nowrap bg-gray-800 hover:bg-gray-900 disabled:bg-gray-400 text-white text-sm font-medium px-4 py-2 rounded-lg">
                {exporting === 'docx' ? tr.generating : tr.wordDocx}
              </button>
              <button data-testid="new-vacancy" onClick={forAnotherVacancy}
                className="flex-1 sm:flex-none whitespace-nowrap border border-blue-300 text-blue-800 bg-white hover:bg-blue-50 text-sm font-medium px-4 py-2 rounded-lg">
                {tr.newVacancy}
              </button>
              <button data-testid="start-over" onClick={startOver}
                className="flex-1 sm:flex-none whitespace-nowrap border border-gray-300 text-gray-700 hover:bg-gray-100 text-sm font-medium px-4 py-2 rounded-lg">
                {tr.startOver}
              </button>
            </div>
          </div>

          <div className="mb-4 -mt-3 flex md:justify-end">{fileLangSelect('export-lang')}</div>

          {pdfDropped.length > 0 && (
            <div data-testid="pdf-unsupported-warning" role="note"
              className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 break-words">
              {tr.pdfUnsupported(pdfDropped.join(' '))}
            </div>
          )}

          {exportNotice?.where === 'top' && noticeBox}

          {/* Tabs: на телефоне сеткой (все вкладки видны сразу), на широком экране в одну строку */}
          <div ref={tabsRef} className="grid grid-cols-2 sm:grid-cols-3 md:flex gap-1 bg-gray-100 rounded-xl p-1 mb-6 md:overflow-x-auto">
            {tabs.map(tab => (
              <button key={tab.id} data-testid={`tab-${tab.id}`} onClick={() => setActiveTab(tab.id)}
                aria-pressed={activeTab === tab.id}
                className={`md:flex-1 md:min-w-max py-2 px-2 md:px-3 rounded-lg text-sm font-medium leading-tight transition-colors md:whitespace-nowrap ${
                  activeTab === tab.id ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-900'
                }`}>
                {tab.label}
              </button>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-6">

            {/* Chances tab */}
            {activeTab === 'chance' && passingChance && (
              <div>
                <h2 className="text-lg font-semibold mb-4">{tr.chancesTitle}</h2>
                <div data-testid="chance-card" data-tone={chanceTone} className={`rounded-2xl border ${vc.bg} ${vc.border} p-6 mb-6 text-center`}>
                  <div className={`text-6xl font-bold ${vc.color} mb-1`}>{passingChance.percentage}%</div>
                  <div className={`text-lg font-semibold ${vc.color} mb-3`}>{vc.label}</div>
                  <div className="w-full bg-white/60 rounded-full h-3 mb-4 max-w-xs mx-auto">
                    <div className={`${vc.bar} rounded-full h-3 transition-all`} style={{ width: `${passingChance.percentage}%` }} />
                  </div>
                  <p className="text-sm text-gray-800 leading-relaxed max-w-md mx-auto">{passingChance.summary}</p>
                </div>
                <div className="grid md:grid-cols-2 gap-4 mb-4">
                  <Section title={tr.keyStrengths} items={passingChance.keyStrengths} color="green" emptyText={tr.emptyList} />
                  <Section title={tr.keyRisks} items={passingChance.keyRisks} color="red" emptyText={tr.emptyList} />
                </div>
                {passingChance.tips.length > 0 && (
                  <Section title={tr.tipsTitle} items={passingChance.tips} color="blue" emptyText={tr.emptyList} />
                )}
                {/* R1-31: следующий шаг — то, ради чего пришёл пользователь */}
                <div className="mt-6 flex justify-center">
                  <button type="button" data-testid="go-to-resume" onClick={() => openTab('resume')}
                    className="w-full sm:w-auto rounded-xl bg-blue-600 px-6 py-3 text-base font-semibold text-white hover:bg-blue-700">
                    {tr.goToResume}
                  </button>
                </div>
              </div>
            )}

            {/* Analysis tab */}
            {activeTab === 'analysis' && (
              <div>
                <h2 className="text-lg font-semibold mb-4">{tr.tabAnalysis}</h2>
                <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 gap-4 mb-6">
                  {([
                    [tr.scoreStructure, resumeAnalysis.structure],
                    [tr.scoreReadability, resumeAnalysis.readability],
                    [tr.scoreAtsCompatibility, resumeAnalysis.atsCompatibility],
                    [tr.scoreKeywordCoverage, resumeAnalysis.keywordCoverage],
                    [tr.scoreCareerProgression, resumeAnalysis.careerProgression],
                    [tr.scoreTechnicalDepth, resumeAnalysis.technicalDepth],
                    [tr.scoreMeasurable, resumeAnalysis.measurableAchievements],
                    [tr.scoreGrammar, resumeAnalysis.grammar],
                    [tr.scoreConsistency, resumeAnalysis.consistency],
                  ] as [string, number][]).map(([label, score]) => (
                    <div key={label} className="bg-gray-50 rounded-xl p-3">
                      <p className="text-sm text-gray-700 mb-1">{label}</p>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 bg-gray-200 rounded-full h-1.5">
                          <div className="bg-blue-500 rounded-full h-1.5" style={{ width: `${score * 10}%` }} />
                        </div>
                        <span className="text-sm font-semibold text-gray-800">{score}/10</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <Section title={tr.strengths} items={resumeAnalysis.strengths} color="green" emptyText={tr.emptyList} />
                  <Section title={tr.weaknesses} items={resumeAnalysis.weaknesses} color="red" emptyText={tr.emptyList} />
                </div>
              </div>
            )}

            {/* ATS tab */}
            {activeTab === 'ats' && (
              <div>
                <h2 className="text-lg font-semibold mb-1">{tr.tabATS}</h2>
                <p className="text-sm text-gray-600 mb-4">{tr.atsIntro}</p>
                <div className="grid md:grid-cols-2 gap-6">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">{tr.requiredSkills}</h3>
                    <TagList items={jobAnalysis.requiredSkills} color="blue" emptyText={tr.emptyList} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">{tr.preferredSkills}</h3>
                    <TagList items={jobAnalysis.preferredSkills} color="purple" emptyText={tr.emptyList} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">{tr.atsKeywords}</h3>
                    <TagList items={jobAnalysis.atsKeywords} color="gray" emptyText={tr.emptyList} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">{tr.softSkills}</h3>
                    <TagList items={jobAnalysis.softSkills} color="yellow" emptyText={tr.emptyList} />
                  </div>
                  <div className="md:col-span-2">
                    <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">{tr.keyResponsibilities}</h3>
                    {jobAnalysis.responsibilities.length === 0 ? (
                      <p data-testid="empty-list" className="text-sm text-gray-600">{tr.emptyList}</p>
                    ) : (
                      <ul className="space-y-1">
                        {jobAnalysis.responsibilities.map((r, i) => (
                          <li key={i} className="text-sm text-gray-800 flex gap-2">
                            <span className="text-gray-500 mt-0.5">•</span>{r}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Gap analysis tab */}
            {activeTab === 'gap' && (
              <div>
                <h2 className="text-lg font-semibold mb-1">{tr.tabGap}</h2>
                <p className="text-sm text-gray-600 mb-4">{tr.gapIntro}</p>
                <div className="grid md:grid-cols-2 gap-4">
                  <Section title={tr.strongMatches} items={gapAnalysis.strongMatches} color="green" emptyText={tr.emptyList} />
                  <Section title={tr.partialMatches} items={gapAnalysis.partialMatches} color="yellow" emptyText={tr.emptyList} />
                  <Section title={tr.missing} items={gapAnalysis.missing} color="red" emptyText={tr.emptyList} />
                  <Section title={tr.weakSections} items={gapAnalysis.weakSections} color="orange" emptyText={tr.emptyList} />
                </div>
                {gapAnalysis.opportunities.length > 0 && (
                  <div className="mt-4">
                    <Section title={tr.opportunities} items={gapAnalysis.opportunities} color="blue" emptyText={tr.emptyList} />
                  </div>
                )}
              </div>
            )}

            {/* Optimized resume tab */}
            {activeTab === 'resume' && (
              <div>
                <h2 className="text-lg font-semibold mb-1">{tr.tabResume}</h2>
                <p className="text-sm text-gray-600 mb-4">{tr.editHint}</p>
                {editableResume.missingInfo && editableResume.missingInfo.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-4">
                    <p className="text-sm font-semibold text-amber-900 mb-1">{tr.missingInfoTitle}</p>
                    <p className="text-sm text-amber-800 mb-2">{tr.missingInfoHint}</p>
                    <ul className="space-y-1">
                      {editableResume.missingInfo.map((m, i) => (
                        <li key={i} className="text-sm text-amber-900 flex gap-2"><span className="text-amber-600">!</span>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {sourceText.trim() && (
                  <div className="mb-4">
                    <button type="button" data-testid="compare-toggle" aria-expanded={compareOpen}
                      onClick={() => setCompareOpen(o => !o)}
                      className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-100">
                      {compareOpen ? tr.compareHide : tr.compareShow}
                    </button>
                    {compareOpen && (
                      <CompareView original={sourceText} current={resumeToPlainText(editableResume, fileLang)} tr={tr} edited={hasEdits} />
                    )}
                  </div>
                )}
                <ResumeEditor resume={editableResume} onChange={editResume} tr={tr} raiseToast={showSticky} />

                {/* R2-04: кнопки скачивания и предупреждение о символах — и под редактором, где заканчивается правка */}
                <div ref={bottomExportRef} data-testid="editor-export-bar" className="mt-6 border-t border-gray-200 pt-4">
                  {pdfDropped.length > 0 && (
                    <div data-testid="pdf-unsupported-warning-inline" role="note"
                      className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 break-words">
                      {tr.pdfUnsupported(pdfDropped.join(' '))}
                    </div>
                  )}
                  {exportNotice?.where === 'bottom' && noticeBox}
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-gray-800">{tr.downloadTitle}</p>
                    {fileLangSelect('export-lang-bottom', true)}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button data-testid="export-pdf-bottom" onClick={() => handleExport('pdf', 'bottom')} disabled={!!exporting}
                      className="flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white text-sm font-medium px-5 py-2.5 rounded-lg">
                      {exporting === 'pdf' ? tr.generating : 'PDF'}
                    </button>
                    <button data-testid="export-docx-bottom" onClick={() => handleExport('docx', 'bottom')} disabled={!!exporting}
                      className="flex-1 sm:flex-none bg-gray-800 hover:bg-gray-900 disabled:bg-gray-400 text-white text-sm font-medium px-5 py-2.5 rounded-lg">
                      {exporting === 'docx' ? tr.generating : tr.wordDocx}
                    </button>
                  </div>
                  {fileLangHint('export-lang-bottom', 'mt-2')}
                </div>
              </div>
            )}

            {/* Scores tab */}
            {activeTab === 'scores' && (
              <div>
                <h2 className="text-lg font-semibold mb-4">{tr.tabScores}</h2>
                <div className="grid grid-cols-2 gap-3 sm:gap-4 mb-6">
                  {([
                    [tr.scoreAtsCompatibility, scores.atsCompatibility],
                    [tr.scoreRecruiterAppeal, scores.recruiterAppeal],
                    [tr.scoreOverallQuality, scores.overallQuality],
                    [tr.scoreCompetitiveness, scores.competitiveness],
                  ] as [string, number][]).map(([label, score]) => (
                    <div key={label} data-testid="score-card" data-tone={scoreTone(score)} className="min-w-0 bg-gray-50 rounded-2xl p-3 min-[360px]:p-4 sm:p-5 text-center">
                      <div className={`text-4xl font-bold ${TONE_STYLE[scoreTone(score)].color}`}>{score}</div>
                      <div className={`text-sm font-semibold mb-1 ${TONE_STYLE[scoreTone(score)].color}`}>{toneLabel[scoreTone(score)]}</div>
                      {/* Длинные слова («Конкурентоспособность») переносятся внутри карточки на узких экранах (R1-17) */}
                      <div className="text-sm text-gray-700 font-medium break-words hyphens-auto [overflow-wrap:anywhere]">{label}</div>
                      <div className="mt-2 bg-gray-200 rounded-full h-1.5">
                        <div className={`rounded-full h-1.5 ${TONE_STYLE[scoreTone(score)].bar}`} style={{ width: `${score}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                {scores.remainingWeaknesses.length > 0 && (
                  <Section title={tr.remainingWeaknesses} items={scores.remainingWeaknesses} color="red" emptyText={tr.emptyList} />
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* R3-03: закреплённая панель скачивания на телефоне */}
      {showSticky && (
        <div data-testid="sticky-export-bar" role="region" aria-label={tr.stickyExportLabel}
          className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-2px_8px_rgba(0,0,0,0.06)]">
          {exportNotice?.where === 'sticky' && noticeBox}
          <div className="flex gap-2">
            <button data-testid="sticky-export-pdf" onClick={() => handleExport('pdf', 'sticky')} disabled={!!exporting}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white text-sm font-medium px-4 py-2.5 rounded-lg">
              {exporting === 'pdf' ? tr.generating : 'PDF'}
            </button>
            <button data-testid="sticky-export-docx" onClick={() => handleExport('docx', 'sticky')} disabled={!!exporting}
              className="flex-1 bg-gray-800 hover:bg-gray-900 disabled:bg-gray-400 text-white text-sm font-medium px-4 py-2.5 rounded-lg">
              {exporting === 'docx' ? tr.generating : tr.wordDocx}
            </button>
          </div>
        </div>
      )}

      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} lang={lang} onShowTutorial={() => setShowTutorial(true)} />
      {showTutorial && <Tutorial onClose={() => setShowTutorial(false)} lang={lang} />}
    </>
  );
}

// Слова и числа (буквы любых алфавитов и цифры): RegExp через конструктор — флаг «u» недоступен литералам при target es5
const WORD_RE = new RegExp('[\\p{L}\\p{N}]+', 'gu');

/**
 * Сравнение «было → стало» (R1-14): исходный текст резюме и текущая версия (с правками из редактора).
 * В «стало» выделены слова и числа, которых не было в исходном тексте, — их стоит проверить.
 */
function CompareView({ original, current, tr, edited }: { original: string; current: string; tr: Tr; edited: boolean }) {
  // R2-15, R3-05: в «Было» без лишних пустых строк и без переносов строк из вёрстки PDF
  const shownOriginal = useMemo(() => tidySourceText(original), [original]);
  const known = useMemo(() => new Set(
    [...(original.match(WORD_RE) ?? []), ...(shownOriginal.match(WORD_RE) ?? [])].map(w => w.toLowerCase()),
  ), [original, shownOriginal]);
  const parts = useMemo(() => {
    const out: { text: string; added: boolean }[] = [];
    for (const line of current.split(/(\n)/)) {
      // R2-15: заголовки разделов ставит само приложение — это не новые факты, не подсвечиваем
      const heading = SECTION_HEADING_LINES.has(line.trim().toLowerCase());
      let last = 0;
      for (const m of Array.from(line.matchAll(WORD_RE))) {
        const i = m.index ?? 0;
        if (i > last) out.push({ text: line.slice(last, i), added: false });
        out.push({ text: m[0], added: !heading && !known.has(m[0].toLowerCase()) });
        last = i + m[0].length;
      }
      if (last < line.length) out.push({ text: line.slice(last), added: false });
    }
    return out;
  }, [current, known]);
  const boxCls = 'max-h-[28rem] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-900';
  return (
    <div data-testid="compare-view" className="mt-3">
      <p className="mb-3 text-sm text-gray-700">{tr.compareLegend}</p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-2 text-sm font-semibold text-gray-800">{tr.compareBefore}</h3>
          <div data-testid="compare-original" className={boxCls}>{shownOriginal}</div>
        </div>
        <div className="min-w-0">
          <h3 data-testid="compare-after-title" className="mb-2 text-sm font-semibold text-gray-800">{edited ? tr.compareAfterEdited : tr.compareAfter}</h3>
          <div data-testid="compare-optimized" className={boxCls}>
            {parts.map((p, i) => (p.added
              ? <mark key={i} data-testid="compare-added" className="rounded bg-yellow-200 px-0.5 text-gray-900">{p.text}</mark>
              : <span key={i}>{p.text}</span>))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, items, color, emptyText }: { title: string; items: string[]; color: string; emptyText: string }) {
  const colors: Record<string, string> = {
    green: 'bg-green-50 border-green-200 text-green-900',
    red: 'bg-red-50 border-red-200 text-red-900',
    yellow: 'bg-yellow-50 border-yellow-200 text-yellow-900',
    orange: 'bg-orange-50 border-orange-200 text-orange-900',
    blue: 'bg-blue-50 border-blue-200 text-blue-900',
    gray: 'bg-gray-50 border-gray-200 text-gray-800',
  };
  return (
    <div className={`rounded-xl border p-4 ${colors[color] ?? colors.gray}`}>
      <p className="text-sm font-semibold uppercase tracking-wide mb-2">{title}</p>
      {items.length === 0 ? <p data-testid="empty-list" className="text-sm opacity-80">{emptyText}</p> : (
        <ul className="space-y-1">
          {items.map((item, i) => (
            <li key={i} className="text-sm flex gap-2 break-words min-w-0"><span className="opacity-50 mt-0.5">•</span><span className="min-w-0">{item}</span></li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TagList({ items, color, emptyText }: { items: string[]; color: string; emptyText: string }) {
  const colors: Record<string, string> = {
    blue: 'bg-blue-100 text-blue-900',
    purple: 'bg-purple-100 text-purple-900',
    gray: 'bg-gray-100 text-gray-800',
    yellow: 'bg-yellow-100 text-yellow-900',
  };
  if (items.length === 0) return <p data-testid="empty-list" className="text-sm text-gray-600">{emptyText}</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item, i) => (
        <span key={i} className={`px-2 py-0.5 rounded-full text-sm font-medium break-all ${colors[color] ?? colors.gray}`}>{item}</span>
      ))}
    </div>
  );
}

const inputCls = 'w-full min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500';
const sectionLabelCls = 'block text-sm font-semibold text-gray-800 uppercase tracking-wide mb-2';

/** Поле с видимой подписью: подсказка-плейсхолдер исчезает при вводе, подпись — нет (R1-08). */
function Field({ label, value, onChange, testId, type = 'text', autoComplete }: {
  label: string; value: string; onChange: (v: string) => void; testId?: string; type?: string; autoComplete?: string;
}) {
  return (
    <label className="block min-w-0">
      <span className="block text-sm text-gray-700 mb-1">{label}</span>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} data-testid={testId}
        autoComplete={autoComplete} className={inputCls} />
    </label>
  );
}

/** Кнопка «+ Добавить …» под разделом редактора (R2-01). */
function AddButton({ label, onClick, testId }: { label: string; onClick: () => void; testId: string }) {
  return (
    <button type="button" data-testid={testId} onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-blue-400 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50">
      <svg className="w-4 h-4" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
      </svg>
      {label}
    </button>
  );
}

/** Кнопка «Удалить» у записи редактора (R2-01). */
function RemoveButton({ label, ariaLabel, onClick, testId }: { label: string; ariaLabel: string; onClick: () => void; testId: string }) {
  return (
    <button type="button" data-testid={testId} onClick={onClick} aria-label={ariaLabel}
      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50">
      <svg className="w-4 h-4" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
      {label}
    </button>
  );
}

/** Кнопка «Выше» / «Ниже» у записи опыта (R3-02). */
function MoveButton({ dir, label, ariaLabel, onClick, disabled, testId }: {
  dir: 'up' | 'down'; label: string; ariaLabel: string; onClick: () => void; disabled: boolean; testId: string;
}) {
  return (
    <button type="button" data-testid={testId} onClick={onClick} disabled={disabled} aria-label={ariaLabel}
      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:text-gray-400 disabled:hover:bg-transparent">
      <svg className="w-4 h-4" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d={dir === 'up' ? 'M5 15l7-7 7 7' : 'M19 9l-7 7-7-7'} />
      </svg>
      {label}
    </button>
  );
}

/**
 * Список через запятую (или с новой строки) из поля редактора. Пробел в конце не обрезается, иначе
 * нельзя допечатать навык из двух слов («Power BI»): лишние пробелы убираются при экспорте (cleanList).
 */
function splitList(v: string): string[] {
  return v.split(/\s*[,\n]\s*/);
}

/**
 * Многострочное поле, которое растёт по содержимому (R2-03): длинный список навыков и все пункты
 * достижений видны целиком, без прокрутки внутри поля.
 */
function AutoTextarea({ value, onChange, minRows = 2, className = '', ...rest }: {
  value: string; onChange: (v: string) => void; minRows?: number; className?: string; id?: string; 'data-testid'?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = 'auto';
      const border = el.offsetHeight - el.clientHeight;
      el.style.height = `${el.scrollHeight + border}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [value]);
  return (
    <textarea ref={ref} value={value} rows={minRows} onChange={e => onChange(e.target.value)} {...rest}
      className={`${inputCls} resize-none overflow-hidden ${className}`} />
  );
}

function ResumeEditor({ resume, onChange, tr, raiseToast = false }: {
  resume: OptimizedResume; onChange: (r: OptimizedResume) => void; tr: Tr; raiseToast?: boolean;
}) {
  // Последнее удаление можно отменить: случайно удалённое место работы не теряется (R2-01).
  // R2-08: запоминаем только удалённую запись и её место, а не снимок всего резюме, —
  // правки в других полях, сделанные после удаления, «Вернуть» не откатывает.
  type ListKey = 'experience' | 'education' | 'skills' | 'languages';
  const [undo, setUndo] = useState<{ key: ListKey; idx: number; item: unknown } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  function updateField<K extends keyof OptimizedResume>(key: K, value: OptimizedResume[K]) {
    onChange({ ...resume, [key]: value });
  }
  function removeAt(key: ListKey, idx: number) {
    const list = resume[key] as unknown[];
    setUndo({ key, idx, item: list[idx] });
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), 10_000);
    onChange({ ...resume, [key]: list.filter((_, i) => i !== idx) });
  }
  function restore() {
    if (!undo) return;
    const list = [...(resume[undo.key] as unknown[])];
    list.splice(Math.min(undo.idx, list.length), 0, undo.item);
    onChange({ ...resume, [undo.key]: list });
    setUndo(null);
    if (undoTimer.current) clearTimeout(undoTimer.current);
  }
  /** R3-02: поменять запись местами с соседней (добавленный проект можно поднять выше). */
  function move(key: 'experience', idx: number, dir: -1 | 1) {
    const list = [...resume[key]];
    const to = idx + dir;
    if (to < 0 || to >= list.length) return;
    [list[idx], list[to]] = [list[to], list[idx]];
    // отмена удаления помнит место записи — после перестановки оно уже не то, поэтому плашку убираем
    setUndo(null);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    onChange({ ...resume, [key]: list });
  }
  function updateContact<K extends keyof ContactInfo>(key: K, value: ContactInfo[K]) {
    updateField('contacts', { ...(resume.contacts ?? emptyContacts()), [key]: value });
  }
  function updateExperience(idx: number, field: keyof ExperienceEntry, value: string | string[]) {
    const exp = [...resume.experience];
    exp[idx] = { ...exp[idx], [field]: value };
    updateField('experience', exp);
  }
  function updateSkillGroup(idx: number, field: keyof SkillGroup, value: string | string[]) {
    const skills = [...resume.skills];
    skills[idx] = { ...skills[idx], [field]: value };
    updateField('skills', skills);
  }
  const contacts = resume.contacts ?? emptyContacts();
  const emptyExp: ExperienceEntry = { title: '', company: '', startDate: '', endDate: '', bullets: [] };
  const emptyEdu: EducationEntry = { institution: '', degree: '', field: '', graduationDate: '' };
  const emptyLang: LanguageEntry = { language: '', proficiency: '' };

  const expLabels: Record<'title' | 'company' | 'startDate' | 'endDate', string> = {
    title: tr.fieldTitle, company: tr.fieldCompany, startDate: tr.fieldStartDate, endDate: tr.fieldEndDate,
  };
  const eduLabels: Record<'institution' | 'degree' | 'field' | 'graduationDate', string> = {
    institution: tr.fieldInstitution, degree: tr.fieldDegree, field: tr.fieldField, graduationDate: tr.fieldGraduation,
  };
  const nth = (name: string, i: number) => (name.trim() ? name.trim() : `#${i + 1}`);

  return (
    <div className="space-y-6">
      <section data-testid="editor-contacts">
        <h3 className={sectionLabelCls}>{tr.sectionContacts}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={tr.fieldFullName} value={contacts.fullName} onChange={v => updateContact('fullName', v)} testId="contact-fullName" autoComplete="name" />
          <Field label={tr.fieldLocation} value={contacts.location} onChange={v => updateContact('location', v)} testId="contact-location" autoComplete="address-level2" />
          <Field label={tr.fieldPhone} value={contacts.phone} onChange={v => updateContact('phone', v)} testId="contact-phone" type="tel" autoComplete="tel" />
          <Field label={tr.fieldEmail} value={contacts.email} onChange={v => updateContact('email', v)} testId="contact-email" type="email" autoComplete="email" />
          <div className="sm:col-span-2">
            <Field label={tr.fieldLinks} value={contacts.links.join(', ')} testId="contact-links"
              onChange={v => updateContact('links', splitList(v))} />
          </div>
        </div>
      </section>

      <div>
        <label className={sectionLabelCls} htmlFor="editor-summary">{tr.sectionSummary}</label>
        <AutoTextarea id="editor-summary" value={resume.professionalSummary} onChange={v => updateField('professionalSummary', v)}
          minRows={3} className="p-3" />
      </div>

      <section data-testid="editor-experience">
        <h3 className={sectionLabelCls}>{tr.sectionExperience}</h3>
        {resume.experience.map((exp, i) => (
          <div key={i} data-testid="experience-entry" className="border border-gray-200 rounded-xl p-3 sm:p-4 mb-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(['title', 'company', 'startDate', 'endDate'] as const).map(f => (
                <Field key={f} label={expLabels[f]} value={exp[f]} onChange={v => updateExperience(i, f, v)} />
              ))}
            </div>
            <label className="block">
              <span className="block text-sm text-gray-700 mb-1">{tr.fieldBullets}</span>
              <AutoTextarea value={exp.bullets.join('\n')} onChange={v => updateExperience(i, 'bullets', v.split('\n'))}
                minRows={3} className="p-3" />
            </label>
            <div className="flex flex-wrap items-center justify-end gap-1">
              {resume.experience.length > 1 && (
                <>
                  <MoveButton dir="up" label={tr.moveUp} ariaLabel={tr.moveUpAria(nth(exp.title || exp.company, i))}
                    disabled={i === 0} onClick={() => move('experience', i, -1)} testId={`move-experience-up-${i}`} />
                  <MoveButton dir="down" label={tr.moveDown} ariaLabel={tr.moveDownAria(nth(exp.title || exp.company, i))}
                    disabled={i === resume.experience.length - 1} onClick={() => move('experience', i, 1)} testId={`move-experience-down-${i}`} />
                </>
              )}
              <RemoveButton label={tr.remove} ariaLabel={`${tr.remove}: ${nth(exp.title || exp.company, i)}`}
                onClick={() => removeAt('experience', i)} testId={`remove-experience-${i}`} />
            </div>
          </div>
        ))}
        {/* R3-04: новичку — что ещё считается опытом. R3-11: только при 0–2 заполненных записях опыта,
            опытному кандидату с длинным стажем подсказка не нужна. */}
        {resume.experience.filter(e => (e.title || e.company || '').trim()).length <= 2 && (
          <p data-testid="experience-hint" className="mb-2 text-sm text-gray-600">{tr.experienceHint}</p>
        )}
        <AddButton label={tr.addExperience} testId="add-experience"
          onClick={() => updateField('experience', [...resume.experience, { ...emptyExp }])} />
      </section>

      <section data-testid="editor-skills">
        <h3 className={sectionLabelCls}>{tr.sectionSkills}</h3>
        {resume.skills.map((group, i) => (
          <div key={i} data-testid="skill-group" className="grid grid-cols-1 sm:grid-cols-[12rem_1fr_auto] gap-3 mb-3 sm:items-end">
            <Field label={tr.fieldSkillCategory} value={group.category} onChange={v => updateSkillGroup(i, 'category', v)} />
            <label className="block min-w-0">
              <span className="block text-sm text-gray-700 mb-1">{tr.fieldSkillList}</span>
              <AutoTextarea value={group.skills.join(', ')} minRows={1} data-testid={`skills-list-${i}`}
                onChange={v => updateSkillGroup(i, 'skills', splitList(v))} />
            </label>
            <div className="flex justify-end sm:pb-1">
              <RemoveButton label={tr.remove} ariaLabel={`${tr.remove}: ${nth(group.category, i)}`}
                onClick={() => removeAt('skills', i)} testId={`remove-skills-${i}`} />
            </div>
          </div>
        ))}
        <AddButton label={tr.addSkillGroup} testId="add-skills"
          onClick={() => updateField('skills', [...resume.skills, { category: '', skills: [] }])} />
      </section>

      <section data-testid="editor-education">
        <h3 className={sectionLabelCls}>{tr.sectionEducation}</h3>
        {resume.education.map((edu, i) => (
          <div key={i} data-testid="education-entry" className="mb-3 border border-gray-200 rounded-xl p-3 sm:p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* R3-01: длинное название учебного заведения видно целиком: поле на всю ширину и растёт по тексту */}
              {/* подпись отдельно от поля: иначе текст поля попадает в доступное имя */}
              <div className="min-w-0 sm:col-span-2">
                <label htmlFor={`education-institution-${i}`} className="block text-sm text-gray-700 mb-1">{eduLabels.institution}</label>
                <AutoTextarea id={`education-institution-${i}`} value={edu.institution} minRows={1} className="block" data-testid={`education-institution-${i}`}
                  onChange={v => {
                    // перенос строки в названии не нужен: Enter не разрывает название в файле
                    const ed = [...resume.education]; ed[i] = { ...ed[i], institution: v.replace(/\s*\n\s*/g, ' ') }; updateField('education', ed);
                  }} />
              </div>
              {(['degree', 'field', 'graduationDate'] as const).map(f => (
                <Field key={f} label={eduLabels[f]} value={edu[f]} onChange={v => {
                  const ed = [...resume.education]; ed[i] = { ...ed[i], [f]: v }; updateField('education', ed);
                }} />
              ))}
            </div>
            <div className="flex justify-end">
              <RemoveButton label={tr.remove} ariaLabel={`${tr.remove}: ${nth(edu.institution, i)}`}
                onClick={() => removeAt('education', i)} testId={`remove-education-${i}`} />
            </div>
          </div>
        ))}
        <AddButton label={tr.addEducation} testId="add-education"
          onClick={() => updateField('education', [...resume.education, { ...emptyEdu }])} />
      </section>

      {/* Раздел показывается всегда, даже пустой: сертификат можно вписать вручную (R2-01) */}
      <div>
        <label className={sectionLabelCls} htmlFor="editor-certs">{tr.sectionCertifications}</label>
        <AutoTextarea id="editor-certs" data-testid="editor-certs" value={resume.certifications.join('\n')}
          onChange={v => updateField('certifications', v.split('\n'))} minRows={2} className="p-3" />
      </div>

      <section data-testid="editor-languages">
        <h3 className={sectionLabelCls}>{tr.sectionLanguages}</h3>
        {resume.languages.map((l, i) => (
          <div key={i} data-testid="language-entry" className="grid grid-cols-1 sm:grid-cols-[12rem_1fr_auto] gap-3 mb-3 sm:items-end">
            <Field label={tr.fieldLanguage} value={l.language}
              onChange={v => { const ls = [...resume.languages]; ls[i] = { ...ls[i], language: v }; updateField('languages', ls); }} />
            <Field label={tr.fieldProficiency} value={l.proficiency}
              onChange={v => { const ls = [...resume.languages]; ls[i] = { ...ls[i], proficiency: v }; updateField('languages', ls); }} />
            <div className="flex justify-end sm:pb-1">
              <RemoveButton label={tr.remove} ariaLabel={`${tr.remove}: ${nth(l.language, i)}`}
                onClick={() => removeAt('languages', i)} testId={`remove-language-${i}`} />
            </div>
          </div>
        ))}
        <AddButton label={tr.addLanguage} testId="add-language"
          onClick={() => updateField('languages', [...resume.languages, { ...emptyLang }])} />
      </section>

      {undo && (
        <div data-testid="undo-remove" role="status" aria-live="polite"
          className={`fixed ${raiseToast ? 'bottom-24 md:bottom-4' : 'bottom-4'} left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-xl bg-gray-900 px-4 py-3 text-sm text-white shadow-lg`}>
          <span className="flex-1">{tr.removedNotice}</span>
          <button type="button" onClick={restore} className="font-semibold text-blue-200 underline hover:text-white">{tr.undo}</button>
        </div>
      )}
    </div>
  );
}
