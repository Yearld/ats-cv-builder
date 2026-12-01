// Регрессионные тесты на исправления круга 2, попытка 2 (docs/agent-loop/registry.md: R1-26, R2-07…R2-10).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { t } from '../../lib/i18n';

const fx = (...p: string[]) => path.resolve('tests/fixtures', ...p);
const vacancy = (id: string) => fs.readFileSync(fx('vacancies', `${id}.txt`), 'utf8');

async function openHome(page: Page, lang = 'ru') {
  await page.goto('/');
  await page.evaluate(l => {
    localStorage.setItem('lang', l);
    localStorage.setItem('tutorialSeen', '1');
  }, lang);
  await page.reload();
}

async function submit(page: Page, vacancyId: string) {
  await page.getByTestId('job-description').fill(vacancy(vacancyId));
  await page.getByTestId('optimize-submit').click();
  await page.waitForURL(/\/result/);
  await expect(page.getByTestId('tab-resume')).toBeVisible();
}

async function optimize(page: Page, resumeFile: string, vacancyId: string, lang = 'ru') {
  await openHome(page, lang);
  const parsed = page.waitForResponse(r => r.url().includes('/api/parse'));
  await page.getByTestId('resume-file').setInputFiles(fx('resumes', resumeFile));
  expect((await parsed).status()).toBe(200);
  await submit(page, vacancyId);
}

const sourceText = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('sourceResume') || 'null')?.text as string | undefined);

test('R1-26 (s1): исходное резюме не перезаписывается, сравнение — с ним; явный выбор «исходное / версия с правками»', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  const original = await sourceText(page);
  expect(original).toBeTruthy();
  const firstJob = (await page.locator('h1 + p').first().innerText()).split(' · ')[0];

  // правки под SMM: телефон и строка в профиле
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-phone').fill('+7 700 111 22 33');
  await page.locator('#editor-summary').fill('Специально для SMM вакансии.');

  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  const notice = page.getByTestId('reuse-notice');
  await expect(notice).toBeVisible();
  // по умолчанию — исходное резюме (файл), подписи понятные
  await expect(page.getByTestId('reuse-original')).toBeChecked();
  await expect(page.getByTestId('reuse-edited')).not.toBeChecked();
  await expect(notice).toContainText('Исходное резюме (aliya-young.docx)');
  await expect(notice).toContainText(`Версия под прошлую вакансию «${firstJob}» с вашими правками`);
  // R3-12: подсказка сокращена до одной фразы, смысл прежний
  await expect(notice).toContainText('сравнение — с исходным');
  await expect(page.getByTestId('resume-file-name')).toHaveText('aliya-young.docx');
  await expect(page.getByTestId('job-description')).toHaveValue('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  // выбор версии с правками: текст подставляется, выбор переживает перезагрузку
  await page.getByTestId('reuse-edited').check();
  await expect(page.getByTestId('resume-text')).toHaveValue(/Специально для SMM вакансии/);
  await page.reload();
  await expect(page.getByTestId('reuse-edited')).toBeChecked();
  // и обратно к исходному
  await page.getByTestId('reuse-original').check();
  await expect(page.getByTestId('resume-file-name')).toHaveText('aliya-young.docx');
  await page.getByTestId('reuse-edited').check();

  await submit(page, 'young-data-intern');
  // исходный текст не перезаписан версией под SMM
  expect(await sourceText(page)).toBe(original);
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('compare-toggle').click();
  await expect(page.getByTestId('compare-view')).toContainText('Было: исходное резюме');
  await expect(page.getByTestId('compare-original')).not.toContainText('Специально для SMM');
  await expect(page.getByTestId('compare-original')).not.toContainText('+7 700 111 22 33');
  // правка, которой не было в исходнике, снова подсвечивается
  expect(await page.getByTestId('compare-added').allInnerTexts()).toContain('Специально');

  // ещё раз «Под другую вакансию» без правок: снова исходный файл, а не адаптация
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await expect(page.getByTestId('reuse-notice')).toBeVisible();
  await expect(page.getByTestId('reuse-original')).toHaveCount(0);
  await expect(page.getByTestId('resume-file-name')).toHaveText('aliya-young.docx');
  await submit(page, 'young-smm-junior');
  expect(await sourceText(page)).toBe(original);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('R1-26: новый файл после «Под другую вакансию» становится исходным', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-phone').fill('+7 700 111 22 33');
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await page.getByTestId('reuse-edited').check();
  await page.getByTestId('resume-text').fill('');
  await expect(page.getByTestId('reuse-notice')).toHaveCount(0);
  await page.getByTestId('resume-text').fill('Иван Иванов\nМенеджер по продажам, 2019–2024, ООО Ромашка');
  await submit(page, 'young-smm-junior');
  expect(await sourceText(page)).toContain('Иван Иванов');
});

test('R2-07: «Начать заново» удаляет правки и язык файла прошлого результата', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-fullName').fill('СТАРАЯ ПРАВКА');
  await page.getByTestId('export-lang').selectOption('fr');
  await page.getByTestId('start-over').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  const keys = await page.evaluate(() => ['editedResume', 'exportFileLang', 'sourceResume'].filter(k => sessionStorage.getItem(k) !== null));
  expect(keys).toEqual([]);
  // главная сразу пишет новый черновик — он пустой
  const draft = await page.evaluate(() => JSON.parse(sessionStorage.getItem('homeDraft') || '{}'));
  expect(draft.resumeText ?? '').toBe('');
  expect(draft.reuseChoice).toBeUndefined();

  // тот же вход → тот же результат (заглушка), но старые правки не возвращаются
  const parsed = page.waitForResponse(r => r.url().includes('/api/parse'));
  await page.getByTestId('resume-file').setInputFiles(fx('resumes', 'aliya-young.docx'));
  expect((await parsed).status()).toBe(200);
  await submit(page, 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-fullName')).toHaveValue('Алия Сейткали');
  await expect(page.getByTestId('export-lang')).toHaveValue('ru');
});

test('R2-07: новая отправка не подхватывает правки прошлого результата, даже если результат совпал', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-fullName').fill('СТАРАЯ ПРАВКА');
  await page.goBack();
  await expect(page.getByTestId('resume-file-name')).toHaveText('aliya-young.docx');
  await page.getByTestId('optimize-submit').click();
  await page.waitForURL(/\/result/);
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-fullName')).toHaveValue('Алия Сейткали');
});

test('R2-08: «Вернуть» восстанавливает только удалённую запись, другие правки остаются', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  const entries = page.getByTestId('experience-entry');
  const count = await entries.count();
  expect(count).toBeGreaterThan(1);
  const firstTitle = await entries.first().locator('input').first().inputValue();
  const secondTitle = await entries.nth(1).locator('input').first().inputValue();

  await page.getByTestId('remove-experience-0').click();
  await expect(entries).toHaveCount(count - 1);
  await expect(entries.first().locator('input').first()).toHaveValue(secondTitle);
  // правки после удаления
  await page.locator('#editor-summary').fill('ПРОМЕЖУТОЧНАЯ ПРАВКА');
  await entries.first().locator('input').first().fill(`${secondTitle} (изменено)`);

  await page.getByTestId('undo-remove').getByRole('button').click();
  await expect(page.getByTestId('undo-remove')).toHaveCount(0);
  await expect(entries).toHaveCount(count);
  await expect(entries.first().locator('input').first()).toHaveValue(firstTitle);
  await expect(entries.nth(1).locator('input').first()).toHaveValue(`${secondTitle} (изменено)`);
  await expect(page.locator('#editor-summary')).toHaveValue('ПРОМЕЖУТОЧНАЯ ПРАВКА');
  // и после перезагрузки (правки сохраняются в sessionStorage)
  await page.reload();
  await page.getByTestId('tab-resume').click();
  await expect(page.locator('#editor-summary')).toHaveValue('ПРОМЕЖУТОЧНАЯ ПРАВКА');
  await expect(page.getByTestId('experience-entry')).toHaveCount(count);
});

test('R2-09: у «Языка файла» подпись, что текст не переводится (4 языка)', async ({ page }) => {
  for (const l of ['en', 'es', 'fr', 'ru'] as const) {
    expect(t[l].fileLanguageHint.length).toBeGreaterThan(20);
  }
  expect(t.ru.fileLanguageHint).toContain('не переводится');
  expect(t.en.fileLanguageHint).toContain('not translated');
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await expect(page.getByTestId('export-lang-hint')).toHaveText(t.ru.fileLanguageHint);
  await expect(page.getByTestId('export-lang')).toHaveAttribute('aria-describedby', 'export-lang-hint');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('export-lang-bottom-hint')).toHaveText(t.ru.fileLanguageHint);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('R2-10: пункты доверия без абсолютной гарантии и честно про изображения (4 языка)', async ({ page }) => {
  for (const l of ['en', 'es', 'fr', 'ru'] as const) {
    const [p1, , p3] = t[l].trustPoints;
    // нет обещаний «только факты» / «без выдуманного опыта» — это указание ИИ, а не гарантия
    expect(p1).not.toMatch(/only rewrites|solo reescribe|ne reformule que|только факты|Без выдуманного|No invented|Aucune expérience inventée|Sin experiencia inventada/i);
    expect(p3).toContain('Anthropic');
    expect(p3).toMatch(/PNG/);
  }
  expect(t.ru.trustPoints[0]).toContain('указание');
  expect(t.ru.trustPoints[0]).toContain('сравнении');
  await openHome(page, 'ru');
  const list = page.getByTestId('trust-points');
  await expect(list).toContainText('ИИ получает указание не добавлять опыт');
  await expect(list).toContainText('для файлов PNG и JPG — самим изображением');
});
