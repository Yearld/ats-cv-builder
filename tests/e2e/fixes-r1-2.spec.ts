// Регрессионные тесты на исправления круга 1, попытка 2 (docs/agent-loop/registry.md: R1-17, R1-18, R1-19).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const fx = (...p: string[]) => path.resolve('tests/fixtures', ...p);
const vacancy = (id: string) => fs.readFileSync(fx('vacancies', `${id}.txt`), 'utf8');

async function openRu(page: Page, tutorialSeen = true) {
  await page.goto('/');
  await page.evaluate(seen => {
    localStorage.setItem('lang', 'ru');
    if (seen) localStorage.setItem('tutorialSeen', '1'); else localStorage.removeItem('tutorialSeen');
  }, tutorialSeen);
  await page.reload();
}

async function optimize(page: Page, resumeFile: string, vacancyId: string) {
  await openRu(page);
  const parsed = page.waitForResponse(r => r.url().includes('/api/parse'));
  await page.getByTestId('resume-file').setInputFiles(fx('resumes', resumeFile));
  expect((await parsed).status()).toBe(200);
  await page.getByTestId('job-description').fill(vacancy(vacancyId));
  await page.getByTestId('optimize-submit').click();
  await page.waitForURL(/\/result/);
}

const noHScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

/** Эмодзи в видимом тексте (флаги языков из региональных индикаторов и знаки ©®™ не считаются). */
async function emojiIn(page: Page, selector = 'body'): Promise<string[]> {
  const text = await page.locator(selector).first().innerText();
  // RegExp через конструктор: флаг «u» недоступен литералам при target es5 в tsconfig
  const cleaned = text.replace(new RegExp('[\\u{1F1E6}-\\u{1F1FF}]', 'gu'), '');
  return cleaned.match(new RegExp('\\p{Emoji_Presentation}|\\p{Extended_Pictographic}\\uFE0F', 'gu')) ?? [];
}

/**
 * Проверка читаемости (R1-09): у видимого текста в `root` контраст с фоном не ниже 4.5:1
 * (WCAG AA), размер не меньше 12 px, а серый вспомогательный текст — не меньше 14 px.
 * Возвращает список нарушений.
 */
async function readabilityViolations(page: Page, root: string): Promise<string[]> {
  return page.locator(root).first().evaluate(rootEl => {
    const parse = (c: string) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r, g, b, a };
    };
    const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
      const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const bgOf = (el: Element | null) => {
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c.a > 0.5) return c;
      }
      return { r: 255, g: 255, b: 255, a: 1 };
    };
    const out: string[] = [];
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? '').trim();
      const el = n.parentElement;
      if (!text || !el || text === '×' || text === '•') continue;
      const rect = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (rect.width === 0 || rect.height === 0 || st.visibility === 'hidden' || el.closest('[disabled],[aria-hidden="true"]')) continue;
      const fg = parse(st.color);
      if (!fg) continue;
      const bg = bgOf(el);
      const [l1, l2] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      const contrast = (l1 + 0.05) / (l2 + 0.05);
      const size = parseFloat(st.fontSize);
      const gray = Math.max(fg.r, fg.g, fg.b) - Math.min(fg.r, fg.g, fg.b) < 30 && lum(fg) > 0.02 && lum(fg) < 0.6;
      const label = `«${text.slice(0, 40)}» ${size}px ${st.color} contrast ${contrast.toFixed(2)}`;
      if (contrast < 4.5) out.push(`контраст: ${label}`);
      if (size < 12) out.push(`размер: ${label}`);
      if (gray && size < 14) out.push(`мелкий серый: ${label}`);
    }
    return out;
  });
}

test('R1-17: экран 320 px, RU — ни одна вкладка результата не шире экрана', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  for (const tab of ['chance', 'analysis', 'ats', 'gap', 'resume', 'scores']) {
    await page.getByTestId(`tab-${tab}`).click();
    expect(await noHScroll(page), `вкладка ${tab}`).toBe(true);
  }
  // на «Оценках» подписи не выходят за карточки
  await page.getByTestId('tab-scores').click();
  await expect(page.getByText('Конкурентоспособность', { exact: true })).toBeVisible();
  const overflow = await page.locator('main .grid > div').evaluateAll(cards =>
    cards.filter(c => c.scrollWidth > c.clientWidth + 1).length);
  expect(overflow).toBe(0);
});

test('R1-18: боковое меню на русском, без эмодзи, читаемое, с подписями кнопок', async ({ page }) => {
  await openRu(page);
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  const sidebar = page.getByTestId('sidebar');
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Закрыть меню' })).toBeVisible();
  const english = ['Step-by-step', 'App info', 'Contact & Social', 'Optimization', 'Save ', 'All rights reserved', 'AI-powered'];
  const check = async (where: string) => {
    const text = await sidebar.innerText();
    for (const s of english) expect(text, `${where}: ${s}`).not.toContain(s);
    expect(await emojiIn(page, '[data-testid="sidebar"]'), where).toEqual([]);
    expect(await readabilityViolations(page, '[data-testid="sidebar"]'), where).toEqual([]);
  };
  await check('меню');
  // оплата не подключена: вместо «0 оптимизаций осталось» — «бесплатно»
  await expect(sidebar).toContainText('Сейчас бесплатно');
  await expect(sidebar).not.toContainText('0 оптимизаций осталось');

  await sidebar.getByRole('button', { name: /Мои оптимизации/ }).click();
  await expect(page.getByTestId('credits-summary')).toContainText('Сейчас бесплатно');
  await expect(sidebar).toContainText('5 оптимизаций');
  await expect(sidebar).toContainText('Выгода 20%');
  await check('мои оптимизации');

  await sidebar.getByRole('button', { name: 'Назад' }).click();
  await sidebar.getByRole('button', { name: /О приложении/ }).click();
  await expect(sidebar).toContainText('Контакты');
  await check('о приложении');

  await sidebar.getByRole('button', { name: 'Закрыть меню' }).click();
  await expect(sidebar).toBeHidden();
});

test('R1-18: кнопка закрытия уведомления об экспорте подписана', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await expect(page.getByRole('button', { name: 'Открыть меню' })).toBeVisible();
  const dl = page.waitForEvent('download');
  await page.getByTestId('export-docx').click();
  await dl;
  const close = page.getByTestId('export-notice').getByRole('button', { name: 'Закрыть уведомление' });
  await expect(close).toBeVisible();
  await close.click();
  await expect(page.getByTestId('export-notice')).toBeHidden();
});

test('R1-19 (R1-09): подсказки на главной, в редакторе и в обучалке крупные и контрастные', async ({ page }) => {
  await openRu(page, false);
  await expect(page.getByText('Что такое ATS?')).toBeVisible();
  // обучалка открыта поверх главной: проверяем весь видимый слой
  expect(await readabilityViolations(page, 'body'), 'обучалка').toEqual([]);

  await openRu(page);
  expect(await readabilityViolations(page, 'main'), 'главная').toEqual([]);

  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  expect(await readabilityViolations(page, 'main'), 'редактор').toEqual([]);
});

test('R1-19 (R1-13): нет эмодзи на экране результата и в обучалке', async ({ page }) => {
  await openRu(page, false);
  await expect(page.getByText('Что такое ATS?')).toBeVisible();
  // пройти все шаги обучалки
  for (let i = 0; i < 6; i++) {
    expect(await emojiIn(page), `обучалка, шаг ${i + 1}`).toEqual([]);
    const next = page.getByRole('button', { name: 'Далее', exact: true });
    if (!(await next.count())) break;
    await next.first().click();
  }

  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  for (const tab of ['chance', 'analysis', 'ats', 'gap', 'resume', 'scores']) {
    await page.getByTestId(`tab-${tab}`).click();
    expect(await emojiIn(page, 'main'), `вкладка ${tab}`).toEqual([]);
  }
});
