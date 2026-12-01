// Регрессионные тесты на исправления круга 2 (docs/agent-loop/registry.md: R1-14, R1-23…R1-31, R2-01…R2-06).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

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

async function optimize(page: Page, resumeFile: string, vacancyId: string, lang = 'ru') {
  await openHome(page, lang);
  const parsed = page.waitForResponse(r => r.url().includes('/api/parse'));
  await page.getByTestId('resume-file').setInputFiles(fx('resumes', resumeFile));
  expect((await parsed).status()).toBe(200);
  await page.getByTestId('job-description').fill(vacancy(vacancyId));
  await page.getByTestId('optimize-submit').click();
  await page.waitForURL(/\/result/);
  await expect(page.getByTestId('tab-resume')).toBeVisible();
}

test('R1-27: правки в редакторе сохраняются после перезагрузки страницы', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-fullName').fill('Алия Сейткали-ПРАВКА');
  await page.locator('#editor-summary').fill('Новый текст профиля');
  await page.reload();
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-fullName')).toHaveValue('Алия Сейткали-ПРАВКА');
  await expect(page.locator('#editor-summary')).toHaveValue('Новый текст профиля');
  // правки попадают в файл и после перезагрузки
  const dl = page.waitForEvent('download');
  await page.getByTestId('export-docx').click();
  expect((await dl).suggestedFilename()).toBe('Алия_Сейткали-ПРАВКА_резюме.docx');

  // новая оптимизация (другой результат) старые правки не подхватывает
  await page.evaluate(() => {
    const r = JSON.parse(sessionStorage.getItem('pipelineResult')!);
    r.jobAnalysis.jobTitle = 'Другая вакансия';
    sessionStorage.setItem('pipelineResult', JSON.stringify(r));
  });
  await page.reload();
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-fullName')).toHaveValue('Алия Сейткали');
});

test('R1-26: «Под другую вакансию» сохраняет резюме и правки, очищает только вакансию; «Назад» не стирает форму', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');

  // «Назад» в браузере: форма на месте
  await page.goBack();
  await expect(page.getByTestId('resume-file-name')).toHaveText('aliya-young.docx');
  await expect(page.getByTestId('job-description')).not.toHaveValue('');
  await page.goForward();
  await expect(page.getByTestId('tab-resume')).toBeVisible();

  // без правок: файл остаётся, вакансия пустая
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await expect(page.getByTestId('reuse-notice')).toBeVisible();
  await expect(page.getByTestId('resume-file-name')).toHaveText('aliya-young.docx');
  await expect(page.getByTestId('job-description')).toHaveValue('');
  await page.getByTestId('job-description').fill(vacancy('young-data-intern'));
  await page.getByTestId('optimize-submit').click();
  await page.waitForURL(/\/result/);

  // с правками: резюме переносится вместе с ними
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-fullName').fill('Алия Сейткали-ПРАВКА');
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await expect(page.getByTestId('reuse-notice')).toBeVisible();
  await expect(page.getByTestId('resume-text')).toHaveValue(/Алия Сейткали-ПРАВКА/);
  await expect(page.getByTestId('job-description')).toHaveValue('');
  await page.getByTestId('job-description').fill(vacancy('young-smm-junior'));
  await page.getByTestId('optimize-submit').click();
  await page.waitForURL(/\/result/);
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-fullName')).toHaveValue('Алия Сейткали-ПРАВКА');

  // «Начать заново»: пустая форма
  await page.getByTestId('start-over').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await expect(page.getByTestId('resume-file-name')).toHaveCount(0);
  await expect(page.getByTestId('job-description')).toHaveValue('');
  await expect(page.getByTestId('reuse-notice')).toHaveCount(0);
});

test('R1-28: на главной есть причины доверить резюме (во всех языках), и обещание «не храним» соответствует коду', async ({ page }) => {
  const { t } = await import('../../lib/i18n');
  for (const l of ['en', 'es', 'fr', 'ru'] as const) {
    expect(t[l].trustPoints).toHaveLength(3);
    expect(t[l].trustPoints[2]).toContain('Anthropic');
  }
  await openHome(page, 'ru');
  const list = page.getByTestId('trust-points');
  await expect(list).toBeVisible();
  await expect(list).toContainText('Без выдуманного опыта');
  await expect(list).toContainText('Вы проверяете и правите текст');
  await expect(list).toContainText('Резюме не сохраняется на нашем сервере');
  await expect(list).toContainText('Anthropic');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  // Серверный код не пишет резюме на диск и не использует базу данных: если это изменится, текст R1-28 нужно пересмотреть
  const serverFiles = ['app/api/optimize/route.ts', 'app/api/parse/route.ts', 'app/api/export/route.ts', 'lib/pipeline.ts', 'lib/llm.ts', 'lib/docx.ts', 'lib/pdf.tsx'];
  for (const f of serverFiles) {
    const src = fs.readFileSync(path.resolve(f), 'utf8');
    expect(src, f).not.toMatch(/writeFile|appendFile|createWriteStream|prisma|mongodb|redis|@vercel\/kv|supabase|console\.log/);
  }
});
