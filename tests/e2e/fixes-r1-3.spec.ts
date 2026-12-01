// Регрессионные тесты на исправления круга 1, попытка 3 (docs/agent-loop/registry.md: R1-20, R1-21, R1-22).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { t } from '../../lib/i18n';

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

test('R1-22: unit — «N оптимизаций осталось» согласуется с числом во всех языках', () => {
  const ru = (n: number) => `${n} ${t.ru.optimizationsRemaining(n)}`;
  expect(ru(1)).toBe('1 оптимизация осталась');
  expect(ru(2)).toBe('2 оптимизации осталось');
  expect(ru(4)).toBe('4 оптимизации осталось');
  expect(ru(5)).toBe('5 оптимизаций осталось');
  expect(ru(11)).toBe('11 оптимизаций осталось');
  expect(ru(12)).toBe('12 оптимизаций осталось');
  expect(ru(21)).toBe('21 оптимизация осталась');
  expect(ru(22)).toBe('22 оптимизации осталось');
  expect(ru(0)).toBe('0 оптимизаций осталось');
  expect(t.en.optimizationsRemaining(1)).toBe('optimization remaining');
  expect(t.en.optimizationsRemaining(3)).toBe('optimizations remaining');
  expect(t.es.optimizationsRemaining(1)).toBe('optimización restante');
  expect(t.es.optimizationsRemaining(2)).toBe('optimizaciones restantes');
  expect(t.fr.optimizationsRemaining(1)).toBe('optimisation restante');
  expect(t.fr.optimizationsRemaining(2)).toBe('optimisations restantes');
});

test('R1-22: в меню (платный режим) остаток согласован с числом', async ({ page }) => {
  await openRu(page);
  for (const [left, phrase] of [[1, '1 оптимизация осталась'], [2, '2 оптимизации осталось'], [21, '21 оптимизация осталась']] as const) {
    await page.evaluate(n => localStorage.setItem('usage', JSON.stringify({ total: n + 3, used: 3 })), left);
    await page.getByRole('button', { name: 'Открыть меню' }).click();
    const sidebar = page.getByTestId('sidebar');
    await expect(sidebar).toContainText(phrase);
    await sidebar.getByRole('button', { name: /Мои оптимизации/ }).click();
    await expect(page.getByTestId('credits-summary')).toContainText(String(left));
    await expect(page.getByTestId('credits-summary')).toContainText(phrase.replace(/^\d+ /, ''));
    await page.keyboard.press('Escape');
    await expect(sidebar).toBeHidden();
  }
});
