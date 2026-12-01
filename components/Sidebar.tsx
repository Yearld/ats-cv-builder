'use client';

import { useEffect, useRef, useState } from 'react';
import { t, type Lang } from '@/lib/i18n';

const LINKEDIN_URL = 'https://linkedin.com/company/ats-cv-builder';

interface SidebarProps { open: boolean; onClose: () => void; lang: Lang; onShowTutorial?: () => void; }
interface UsageStats { total: number; used: number; }

function getUsage(): UsageStats {
  if (typeof window === 'undefined') return { total: 0, used: 0 };
  try { return JSON.parse(localStorage.getItem('usage') || '{"total":0,"used":0}'); }
  catch { return { total: 0, used: 0 }; }
}

const PACKAGES = [
  { count: 1, price: '$2', save: 0 },
  { count: 5, price: '$8', save: 20 },
  { count: 10, price: '$14', save: 30 },
];

// Значки пунктов меню: простые контурные SVG вместо эмодзи (R1-18)
const ICON_PATHS = {
  tutorial: 'M12 6.253v13M12 6.253C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253',
  credits: 'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
  about: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  email: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
  link: 'M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1',
} as const;

function Icon({ name }: { name: keyof typeof ICON_PATHS }) {
  return (
    <svg className="w-5 h-5 text-blue-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d={ICON_PATHS[name]} />
    </svg>
  );
}

export default function Sidebar({ open, onClose, lang, onShowTutorial }: SidebarProps) {
  const [section, setSection] = useState<'menu' | 'tutorial' | 'about' | 'credits'>('menu');
  const [usage, setUsage] = useState<UsageStats>({ total: 0, used: 0 });
  const tr = t[lang];

  const panelRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) { setUsage(getUsage()); setSection('menu'); }
  }, [open]);

  // R1-21: диалог (aria-modal) — фокус переходит в панель, Escape закрывает, Tab не уходит за панель,
  // после закрытия фокус возвращается туда, где был (кнопка «Открыть меню»).
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current(); return; }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'));
      if (items.length === 0) return;
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (!panelRef.current.contains(active)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [open]);

  if (!open) return null;
  const remaining = Math.max(0, usage.total - usage.used);
  // Оплата не подключена и лимит не применяется: вместо «0 оптимизаций осталось» честно пишем,
  // что сейчас бесплатно (R1-18). Если покупки появятся (total > 0), показывается остаток.
  const paidMode = usage.total > 0;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div ref={panelRef} data-testid="sidebar" role="dialog" aria-modal="true" aria-label={tr.appName}
        className="fixed left-0 top-0 bottom-0 z-50 w-72 max-w-[85vw] bg-white shadow-2xl flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-gray-100">
          {section === 'menu' ? (
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 bg-blue-600 rounded-lg flex items-center justify-center">
                <span className="text-white text-xs font-bold">CV</span>
              </div>
              <span className="font-bold text-gray-900">{tr.appName}</span>
            </div>
          ) : (
            <button onClick={() => setSection('menu')} className="flex items-center gap-2 text-gray-600 hover:text-gray-900">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
              <span className="text-sm font-medium">{tr.back}</span>
            </button>
          )}
          <button ref={closeBtnRef} onClick={onClose} aria-label={tr.closeMenu} className="text-gray-500 hover:text-gray-700">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {section === 'menu' && (
            <div className="space-y-1">
              {([
                { id: 'tutorial', label: tr.howToUse, sub: tr.menuTutorialSub },
                { id: 'credits', label: tr.myOptimizations, sub: paidMode ? `${remaining} ${tr.optimizationsRemaining(remaining)}` : tr.freeNow },
                { id: 'about', label: tr.about, sub: tr.menuAboutSub },
              ] as const).map(item => (
                <button key={item.id} onClick={() => {
                  if (item.id === 'tutorial') { onClose(); onShowTutorial?.(); }
                  else setSection(item.id);
                }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-gray-50 transition-colors text-left">
                  <Icon name={item.id} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900">{item.label}</p>
                    <p className="text-sm text-gray-600">{item.sub}</p>
                  </div>
                  <svg className="w-4 h-4 text-gray-500 ml-auto flex-shrink-0" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              ))}
            </div>
          )}

          {section === 'credits' && (
            <div>
              <h2 className="text-base font-bold text-gray-900 mb-1">{tr.myOptimizations}</h2>
              <div data-testid="credits-summary" className="bg-blue-50 rounded-2xl p-4 mb-4 text-center">
                {paidMode ? (
                  <>
                    <p className="text-4xl font-bold text-blue-700">{remaining}</p>
                    <p className="text-sm text-blue-800 mt-1">{tr.optimizationsRemaining(remaining)}</p>
                  </>
                ) : (
                  <>
                    <p className="text-base font-bold text-blue-800">{tr.freeNow}</p>
                    <p className="text-sm text-blue-800 mt-1">{tr.freeNowHint}</p>
                  </>
                )}
                <div className="flex justify-between gap-2 text-sm text-blue-800 mt-3">
                  <span>{tr.used}: {usage.used}</span>
                  {paidMode && <span>{tr.totalPurchased}: {usage.total}</span>}
                </div>
              </div>

              <p className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-2">{tr.buyMore}</p>
              {PACKAGES.map(pkg => (
                <div key={pkg.count} className="flex items-center justify-between p-3 border border-gray-200 rounded-xl mb-2">
                  <div>
                    <p className="text-sm font-semibold text-gray-900">{tr.pkgOptimizations(pkg.count)}</p>
                    {pkg.save > 0 && <span className="text-sm text-green-700 font-medium">{tr.pkgSave(pkg.save)}</span>}
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-gray-900">{pkg.price}</p>
                    <button className="text-sm text-blue-700 font-medium mt-0.5">{tr.comingSoon}</button>
                  </div>
                </div>
              ))}
              <p className="text-sm text-gray-600 text-center mt-3">{tr.inAppPurchase}</p>
            </div>
          )}

          {section === 'about' && (
            <div>
              <div className="text-center mb-5">
                <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-3">
                  <span className="text-white text-2xl font-bold">CV</span>
                </div>
                <h2 className="text-lg font-bold text-gray-900">{tr.appName}</h2>
                <p className="text-sm text-gray-600">{tr.version} 1.0.0</p>
              </div>
              <p className="text-sm text-gray-700 leading-relaxed mb-5">{tr.aboutText}</p>
              <p className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-2">{tr.contactSocial}</p>
              <div className="space-y-2">
                <a href="mailto:erlanlukpanov94@gmail.com" className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl">
                  <Icon name="email" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900">Email</p>
                    <p className="text-sm text-gray-600 break-all">erlanlukpanov94@gmail.com</p>
                  </div>
                </a>
                <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl">
                  <Icon name="link" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900">LinkedIn</p>
                    <p className="text-sm text-gray-600">ATS CV Builder</p>
                  </div>
                </a>
              </div>
              <p className="text-sm text-gray-600 text-center mt-6">© 2026 ATS CV Builder. {tr.rightsReserved}</p>
            </div>
          )}
        </div>
      </div>

    </>
  );
}
