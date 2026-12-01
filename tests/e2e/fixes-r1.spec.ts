// Регрессионные тесты на исправления круга 1 цикла агентов (docs/agent-loop/registry.md, R1-xx).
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

async function download(page: Page, fmt: 'pdf' | 'docx'): Promise<{ text: string; name: string }> {
  const dl = page.waitForEvent('download');
  await page.getByTestId(`export-${fmt}`).click();
  const d = await dl;
  const buf = fs.readFileSync((await d.path())!);
  const text = fmt === 'pdf' ? (await pdfParse(buf)).text : (await mammoth.extractRawText({ buffer: buf })).value;
  return { text, name: d.suggestedFilename() };
}

const noHScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('R1-01: повторный экспорт PDF не теряет буквы (латиница и кириллица)', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  for (let i = 0; i < 2; i++) {
    const { text } = await download(page, 'pdf');
    for (const fact of ['Директор по логистике', 'СибТоргДистрибуция', 'KPI', 'Excel', 'MBA', '99,4%']) {
      expect(text, `попытка ${i + 1}`).toContain(fact);
    }
  }
});

test('R1-02: имя и контакты есть в редакторе и в обоих экспортах', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-fullName')).toHaveValue('Алия Сейткали');
  await expect(page.getByTestId('contact-phone')).toHaveValue('+7 700 000 00 00');
  await expect(page.getByTestId('contact-email')).toHaveValue('aliya.example@mail.test');
  for (const fmt of ['pdf', 'docx'] as const) {
    const { text } = await download(page, fmt);
    for (const fact of ['Алия Сейткали', 'Алматы', '+7 700 000 00 00', 'aliya.example@mail.test', 't.me/aliya_example']) {
      expect(text, fmt).toContain(fact);
    }
  }
  // правка в редакторе попадает в файл
  await page.getByTestId('contact-location').fill('Астана');
  const { text } = await download(page, 'docx');
  expect(text).toContain('Астана');
});

test('R1-03: заголовки русского резюме по-русски, без «in» и дубля «Навыки»', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  for (const fmt of ['docx', 'pdf'] as const) {
    const { text } = await download(page, fmt);
    for (const en of ['Professional Summary', 'Experience', 'Education', 'Languages', ' in ']) {
      expect(text, fmt).not.toContain(en);
    }
    expect(text.toLowerCase(), fmt).toContain('опыт работы');
    expect(text, fmt).not.toContain('Навыки:');
    expect(text, fmt).toContain('Инженер, Организация перевозок');
  }
});

test('R1-04: при RU на вкладках результата нет английских подписей', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  const english = ['Fair', 'Weak', 'Structure', 'Readability', 'Strengths', 'Weaknesses', 'Required Skills',
    'Soft Skills', 'Key Responsibilities', 'Strong Matches', 'Partial Matches', 'Weak Sections',
    'Recruiter Appeal', 'Overall Quality', 'Bullets (one per line)', 'You can edit', 'Professional Summary',
    'Missing Information', 'institution', 'Remaining Weaknesses'];
  for (const tab of ['chance', 'analysis', 'ats', 'gap', 'resume', 'scores']) {
    await page.getByTestId(`tab-${tab}`).click();
    const body = await page.locator('main').innerText();
    const placeholders = await page.locator('main input, main textarea')
      .evaluateAll(els => els.map(e => (e as HTMLInputElement).placeholder).join(' '));
    for (const s of english) {
      expect(`${body} ${placeholders}`, `вкладка ${tab}`).not.toContain(s);
    }
  }
});

test.describe('R1-05: язык браузера ru-RU', () => {
  test.use({ locale: 'ru-RU' });
  test('первый визит и обучалка на русском', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Что такое ATS?')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  });
});

test('R1-06/R1-15: ни одна вкладка результата не шире экрана', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-supply-chain-en');
  for (const tab of ['chance', 'analysis', 'ats', 'gap', 'resume', 'scores']) {
    await page.getByTestId(`tab-${tab}`).click();
    expect(await noHScroll(page), `вкладка ${tab}`).toBe(true);
    // все вкладки видны без прокрутки полосы вкладок
    for (const other of ['chance', 'scores']) {
      await expect(page.getByTestId(`tab-${other}`)).toBeInViewport();
    }
  }
  // заголовок не перекрыт кнопками экспорта
  const h1 = await page.locator('h1').boundingBox();
  const pdf = await page.getByTestId('export-pdf').boundingBox();
  expect(h1 && pdf).toBeTruthy();
  const overlap = h1!.x < pdf!.x + pdf!.width && pdf!.x < h1!.x + h1!.width
    && h1!.y < pdf!.y + pdf!.height && pdf!.y < h1!.y + h1!.height;
  expect(overlap).toBe(false);
});

test('R1-07: неподходящий файл — понятная ошибка по-русски прямо под полем', async ({ page }) => {
  await openRu(page);
  const parsed = page.waitForResponse(r => r.url().includes('/api/parse'));
  await page.getByTestId('resume-file').setInputFiles({
    name: 'not-a-resume.png', mimeType: 'image/png', buffer: Buffer.from('89504e470d0a1a0a', 'hex'),
  });
  await parsed;
  const err = page.getByTestId('resume-file-error');
  await expect(err).toBeVisible();
  await expect(err).toContainText('Не удалось прочитать');
  await expect(err).not.toContainText('mock');
  await expect(err).toBeInViewport();
  await expect(page.getByTestId('resume-file-name')).toHaveClass(/text-red/);
});

test('R1-08: поля опыта и образования подписаны', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  for (const label of ['Должность', 'Компания', 'Начало работы', 'Окончание работы', 'Учебное заведение',
    'Степень / уровень', 'Специальность', 'Год окончания']) {
    await expect(page.getByLabel(label, { exact: true }).first()).toBeVisible();
  }
});

test('R1-10/R1-12: после скачивания есть подтверждение, файл назван по имени кандидата', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  const { name } = await download(page, 'docx');
  expect(name).toBe('Алия_Сейткали_резюме.docx');
  await expect(page.getByTestId('export-notice')).toContainText('Алия_Сейткали_резюме.docx');
});

test('R1-11: пустые разделы подписаны, а не пустые', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-ats').click(); // в заглушке «Личные качества» и «Обязанности» пустые
  await expect(page.getByTestId('empty-list').first()).toHaveText('Ничего не найдено');
});
