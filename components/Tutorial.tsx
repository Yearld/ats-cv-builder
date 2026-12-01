'use client';

import { useEffect, useRef, useState } from 'react';
import type { Lang } from '@/lib/i18n';

const STEPS: Record<Lang, { title: string; desc: string }[]> = {
  en: [
    { title: 'What is ATS?', desc: 'Many companies first run resumes through an applicant tracking system (ATS). It looks for the skills and requirements from the job posting in your text. We help you describe your real experience in the words of the job posting.' },
    { title: 'Upload Your Resume', desc: 'Upload your current resume in PDF or DOCX format, or paste the text directly. Our AI reads your real experience — we never invent or fabricate anything.' },
    { title: 'Paste the Full Job Description', desc: 'Copy the entire job posting — requirements, responsibilities, skills, and nice-to-haves. The more detail you provide, the better the AI can tailor your resume to that job.' },
    { title: 'Review Your Results', desc: 'See your first-stage screening chance, the job keywords, what is missing, and your rewritten resume — across 6 tabs. Edit any field before downloading.' },
    { title: 'Download & Apply', desc: 'Download your resume as PDF or Word (DOCX) and apply. For the next job, click “For another job”: no need to upload your resume again.' },
  ],
  es: [
    { title: '¿Qué es un ATS?', desc: 'Muchas empresas pasan primero los currículums por un sistema de seguimiento de candidatos (ATS). Busca en el texto las habilidades y los requisitos de la oferta. Te ayudamos a mostrar tu experiencia real con las palabras de la oferta.' },
    { title: 'Sube tu Currículum', desc: 'Sube tu CV en formato PDF o DOCX, o pega el texto directamente. La IA lee tu experiencia real — nunca inventamos nada.' },
    { title: 'Pega la Descripción del Puesto', desc: 'Copia la oferta completa — requisitos, responsabilidades y habilidades. Cuanto más detalle proporciones, mejor la IA adaptará tu CV a esa oferta.' },
    { title: 'Revisa tus Resultados', desc: 'Ve tu probabilidad de pasar la primera etapa, las palabras clave de la oferta, qué falta y tu CV reescrito — en 6 pestañas. Puedes editar cualquier campo antes de descargar.' },
    { title: 'Descarga y Aplica', desc: 'Descarga tu CV en PDF o Word (DOCX) y postúlate. Para la siguiente oferta, pulsa «Para otra oferta»: no hace falta volver a subir el currículum.' },
  ],
  fr: [
    { title: 'Qu\'est-ce qu\'un ATS?', desc: 'Beaucoup d\'entreprises font d\'abord passer les CV par un logiciel de tri des candidatures (ATS). Il cherche dans le texte les compétences et les exigences de l\'offre. Nous vous aidons à présenter votre expérience réelle avec les mots de l\'offre.' },
    { title: 'Téléchargez votre CV', desc: 'Téléchargez votre CV en PDF ou DOCX, ou collez le texte directement. Notre IA lit votre vraie expérience — nous n\'inventons jamais rien.' },
    { title: 'Collez la Description du Poste', desc: 'Copiez l\'offre complète — exigences, responsabilités et compétences. Plus vous fournissez de détails, mieux l\'IA peut adapter votre CV.' },
    { title: 'Examinez vos Résultats', desc: 'Voyez votre chance de passer la première étape, les mots-clés de l\'offre, ce qui manque et votre CV réécrit — en 6 onglets. Vous pouvez modifier chaque champ avant le téléchargement.' },
    { title: 'Téléchargez et Postulez', desc: 'Téléchargez votre CV en PDF ou Word (DOCX) et postulez. Pour l\'offre suivante, cliquez sur « Pour une autre offre » : inutile de télécharger à nouveau votre CV.' },
  ],
  ru: [
    { title: 'Что такое ATS?', desc: 'Многие компании сначала пропускают резюме через программу отбора (ATS). Она ищет в тексте навыки и требования из вакансии. Мы помогаем показать ваш реальный опыт словами вакансии.' },
    { title: 'Загрузите резюме', desc: 'Загрузите резюме в формате PDF или DOCX, либо вставьте текст вручную. ИИ читает ваш реальный опыт — мы ничего не придумываем.' },
    { title: 'Вставьте описание вакансии', desc: 'Скопируйте полный текст вакансии — требования, обязанности, навыки. Чем больше деталей, тем точнее ИИ подберёт формулировки под эту вакансию.' },
    { title: 'Изучите результаты', desc: 'Узнайте шанс пройти первый этап, ключевые слова вакансии, чего не хватает, и готовое резюме — в 6 вкладках. Перед скачиванием любое поле можно исправить.' },
    { title: 'Скачайте и откликайтесь', desc: 'Скачайте резюме в PDF или Word (DOCX) и откликайтесь. Для следующей вакансии нажмите «Под другую вакансию»: резюме загружать заново не нужно.' },
  ],
};

const NAV: Record<Lang, { step: string; back: string; next: string; start: string; skip: string; of: string }> = {
  en: { step: 'Step', back: 'Back', next: 'Next', start: "Let's Start!", skip: 'Skip tutorial', of: 'of' },
  es: { step: 'Paso', back: 'Atrás', next: 'Siguiente', start: '¡Empecemos!', skip: 'Saltar tutorial', of: 'de' },
  fr: { step: 'Étape', back: 'Retour', next: 'Suivant', start: 'Commençons!', skip: 'Passer le tutoriel', of: 'sur' },
  ru: { step: 'Шаг', back: 'Назад', next: 'Далее', start: 'Начнём!', skip: 'Пропустить', of: 'из' },
};

interface TutorialProps { onClose: () => void; asPanel?: boolean; lang?: Lang; }

export default function Tutorial({ onClose, asPanel, lang = 'en' }: TutorialProps) {
  const [step, setStep] = useState(0);
  const steps = STEPS[lang];
  const nav = NAV[lang];
  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // R1-25: модальное окно — фокус переходит внутрь, Tab не уходит за окно, Escape закрывает,
  // после закрытия фокус возвращается туда, где был (например, на «Открыть меню»).
  useEffect(() => {
    if (asPanel) return;
    const previous = document.activeElement as HTMLElement | null;
    // после закрытия меню фокус сначала возвращается на «Открыть меню» — переводим его в окно следующим тиком
    const timer = setTimeout(() => primaryRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled])'));
      if (items.length === 0) return;
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (!dialogRef.current.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      if (previous && previous !== document.body && document.contains(previous)) previous.focus();
    };
  }, [asPanel]);

  // При переходе между шагами фокус остаётся на основной кнопке
  useEffect(() => {
    if (!asPanel && dialogRef.current?.contains(document.activeElement)) primaryRef.current?.focus();
  }, [step, asPanel]);

  if (asPanel) {
    return (
      <div className="space-y-4">
        {steps.map((s, i) => (
          <div key={i} className="flex gap-3 p-3 bg-gray-50 rounded-xl">
            <span className="w-8 h-8 flex-shrink-0 rounded-full bg-blue-50 text-blue-700 text-sm font-bold flex items-center justify-center">{i + 1}</span>
            <div>
              <p className="font-semibold text-gray-900 text-sm">{nav.step} {i + 1}: {s.title}</p>
              <p className="text-gray-700 text-sm mt-0.5">{s.desc}</p>
            </div>
          </div>
        ))}
      </div>
    );
  }

  const current = steps[step];
  const isLast = step === steps.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="tutorial-title" data-testid="tutorial"
        className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
        <div className="flex gap-1.5 justify-center mb-6">
          {steps.map((_, i) => (
            <div key={i} className={`h-1.5 rounded-full transition-all ${i === step ? 'w-6 bg-blue-600' : 'w-1.5 bg-gray-200'}`} />
          ))}
        </div>
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-blue-50 text-blue-700 text-2xl font-bold flex items-center justify-center">{step + 1}</div>
          <p className="text-xs font-medium text-blue-600 uppercase tracking-wide mb-1">
            {nav.step} {step + 1} {nav.of} {steps.length}
          </p>
          <h2 id="tutorial-title" className="text-xl font-bold text-gray-900 mb-2">{current.title}</h2>
          <p className="text-gray-700 text-sm leading-relaxed">{current.desc}</p>
        </div>
        <div className="flex gap-2">
          {step > 0 && (
            <button onClick={() => setStep(s => s - 1)}
              className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-600 hover:bg-gray-50">
              {nav.back}
            </button>
          )}
          <button ref={primaryRef} onClick={() => isLast ? onClose() : setStep(s => s + 1)}
            className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold">
            {isLast ? nav.start : nav.next}
          </button>
        </div>
        {!isLast && (
          <button onClick={onClose} className="w-full mt-3 text-sm text-gray-600 hover:text-gray-800">
            {nav.skip}
          </button>
        )}
      </div>
    </div>
  );
}
