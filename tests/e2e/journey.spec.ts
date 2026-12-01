import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const mammoth = require('mammoth');

const fx = (...p: string[]) => path.resolve('tests/fixtures', ...p);
const vacancy = (id: string) => fs.readFileSync(fx('vacancies', `${id}.txt`), 'utf8');

async function openRu(page: Page) {
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('lang', 'ru'); localStorage.setItem('tutorialSeen', '1'); });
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

async function download(page: Page, fmt: 'pdf' | 'docx'): Promise<string> {
  const dl = page.waitForEvent('download');
  await page.getByTestId(`export-${fmt}`).click();
  const file = await (await dl).path();
  const buf = fs.readFileSync(file!);
  return fmt === 'pdf' ? (await pdfParse(buf)).text : (await mammoth.extractRawText({ buffer: buf })).value;
}

test('главная открывается без ошибок в консоли', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  await openRu(page);
  await expect(page.getByTestId('optimize-submit')).toBeVisible();
  expect(errors).toEqual([]);
});

test('пустая форма показывает ошибку', async ({ page }) => {
  await openRu(page);
  await page.getByTestId('optimize-submit').click();
  await expect(page.getByTestId('form-error')).toBeVisible();
});

test('молодой: DOCX → SMM-вакансия → результат и вкладки', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  for (const tab of ['chance', 'analysis', 'ats', 'gap', 'resume', 'scores']) {
    await page.getByTestId(`tab-${tab}`).click();
  }
  const noHScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(noHScroll).toBe(true);
});

test('взрослый: PDF → экспорт DOCX сохраняет факты', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  const text = await download(page, 'docx');
  for (const fact of ['СибТоргДистрибуция', '99,4%', '17%', '140']) expect(text).toContain(fact);
});

// Известные баги из аудита 2026-12-01. Тесты оставлены падающими намеренно:
// их должен починить программист в цикле агентов (docs/agent-loop/registry.md).
test('экспорт PDF сохраняет кириллицу', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  const text = await download(page, 'pdf');
  expect(text).toContain('Директор по логистике');
});

test('в экспорт попадает имя кандидата', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  const text = await download(page, 'docx');
  expect(text).toContain('Алия Сейткали');
});
