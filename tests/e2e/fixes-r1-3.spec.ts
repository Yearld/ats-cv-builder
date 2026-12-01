// Регрессионные тесты на исправления круга 1, попытка 3 (docs/agent-loop/registry.md: R1-20, R1-21, R1-22).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const fx = (...p: string[]) => path.resolve('tests/fixtures', ...p);
const vacancy = (id: string) => fs.readFileSync(fx('vacancies', `${id}.txt`), 'utf8');

async function openRu(page: Page) {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('lang', 'ru');
    localStorage.setItem('tutorialSeen', '1');
  });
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

test('R1-20: предупреждение о символах, которых нет в PDF, и совет скачать DOCX', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await expect(page.getByTestId('export-pdf')).toBeVisible();
  // обычное резюме (кириллица, казахские буквы) — предупреждения нет
  await expect(page.getByTestId('pdf-unsupported-warning')).toHaveCount(0);

  // имя на китайском и строка на грузинском: в шрифте PDF этих букв нет
  await page.evaluate(() => {
    const r = JSON.parse(sessionStorage.getItem('pipelineResult')!);
    r.optimizedResume.contacts = { ...(r.optimizedResume.contacts ?? {}), fullName: '王小明 Wang' };
    r.optimizedResume.professionalSummary = 'Тбилиси, ქართული';
    sessionStorage.setItem('pipelineResult', JSON.stringify(r));
  });
  await page.reload();
  const warn = page.getByTestId('pdf-unsupported-warning');
  await expect(warn).toBeVisible();
  await expect(warn).toContainText('王 小 明');
  await expect(warn).toContainText('ქ');
  await expect(warn).toContainText('DOCX');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('R1-21: меню — фокус внутри при открытии, Escape закрывает, фокус возвращается', async ({ page }) => {
  await openRu(page);
  const opener = page.getByRole('button', { name: 'Открыть меню' });
  await opener.click();
  const sidebar = page.getByTestId('sidebar');
  await expect(sidebar).toBeVisible();
  await expect(sidebar.getByRole('button', { name: 'Закрыть меню' })).toBeFocused();
  expect(await sidebar.evaluate(el => el.contains(document.activeElement))).toBe(true);

  // Tab не уходит за пределы панели
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await sidebar.evaluate(el => el.contains(document.activeElement)), `Tab #${i + 1}`).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect(await sidebar.evaluate(el => el.contains(document.activeElement))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(sidebar).toBeHidden();
  await expect(opener).toBeFocused();

  // и через кнопку «Закрыть меню»
  await opener.click();
  await sidebar.getByRole('button', { name: 'Закрыть меню' }).click();
  await expect(sidebar).toBeHidden();
  await expect(opener).toBeFocused();
});

