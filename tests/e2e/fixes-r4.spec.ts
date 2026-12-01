// Регрессионные тесты на исправления круга 4 (docs/agent-loop/registry.md: R3-09…R3-12).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { t } from '../../lib/i18n';
import { applyContactEdits } from '../../lib/resume-format';

const fx = (...p: string[]) => path.resolve('tests/fixtures', ...p);
const vacancy = (id: string) => fs.readFileSync(fx('vacancies', `${id}.txt`), 'utf8');
const aliyaText = () => fs.readFileSync(fx('resumes', 'aliya-young.txt'), 'utf8');
const viktorText = () => fs.readFileSync(fx('resumes', 'viktor-senior.txt'), 'utf8');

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

async function optimizeText(page: Page, text: string, vacancyId: string) {
  await openHome(page, 'ru');
  await page.getByRole('button', { name: t.ru.pasteText }).click();
  await page.getByTestId('resume-text').fill(text);
  await submit(page, vacancyId);
}

async function newVacancy(page: Page) {
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
}

test('R3-09: город изменён в тексте резюме, хотя прежний ещё есть в опыте — берём новый текст, а не старую правку', async ({ page }) => {
  // прежний город встречается не только в шапке, но и в тексте ниже
  const text = aliyaText().replace('люблю делать контент', 'живу в городе Алматы, люблю делать контент');
  expect(text.match(/Алматы/g)?.length).toBe(2);
  await optimizeText(page, text, 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-location')).toHaveValue('Алматы');
  await page.getByTestId('contact-location').fill('Астана');

  await newVacancy(page);
  await expect(page.getByTestId('reuse-original')).toBeChecked();
  const textarea = page.getByTestId('resume-text');
  await textarea.fill((await textarea.inputValue()).replace('Алматы ·', 'Шымкент ·'));
  await submit(page, 'young-data-intern');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-location')).toHaveValue('Шымкент');

  // и старая правка («Астана») больше не возвращается
  await newVacancy(page);
  await submit(page, 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-location')).toHaveValue('Шымкент');
});

test('R3-09: правка применяется, только если ИИ вернул прежнее значение или пустое поле (unit)', () => {
  const ai = { fullName: 'Алия Сейткали', location: 'Алматы', phone: '+7 700 000 00 00', email: 'aliya.example@mail.test', links: [] };
  const edits = { location: { from: 'Алматы', to: 'Астана' } };
  const text = 'Алия Сейткали\nШымкент · +7 700 000 00 00\n\nОпыт работы\nSMM-стажёр, Алматы';
  // ИИ вернул третье значение — пользователь изменил город в тексте: правку не применяем и забываем
  const third = applyContactEdits(edits, { ...ai, location: 'Шымкент' }, text);
  expect(third.contacts.location).toBe('Шымкент');
  expect(third.kept).toEqual({});
  // ИИ вернул прежнее значение — правка применяется
  const same = applyContactEdits(edits, ai, text);
  expect(same.contacts.location).toBe('Астана');
  expect(same.kept).toEqual(edits);
  // ИИ поле не заполнил, а прежнее значение есть в тексте — правка применяется
  const empty = applyContactEdits(edits, { ...ai, location: '' }, text);
  expect(empty.contacts.location).toBe('Астана');
  // ИИ поле не заполнил и прежнего значения в тексте нет — ничего не подставляем
  const gone = applyContactEdits(edits, { ...ai, location: '' }, 'Алия Сейткали\n+7 700 000 00 00');
  expect(gone.contacts.location).toBe('');
  expect(gone.kept).toEqual({});
});

test('R3-10: другое резюме поверх на 3-й вакансии — подпись о переносе контактов исчезает', async ({ page }) => {
  await optimizeText(page, aliyaText(), 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-phone').fill('+7 700 111 22 33');
  await newVacancy(page);
  await submit(page, 'young-data-intern');
  // 3-я вакансия без новых правок: выбора нет, но подпись о контактах есть
  await newVacancy(page);
  await expect(page.getByTestId('reuse-original')).toHaveCount(0);
  await expect(page.getByTestId('reuse-notice')).toBeVisible();
  const note = page.getByTestId('reuse-contacts-note');
  await expect(note).toContainText('Имя и контакты, исправленные в редакторе, подставятся');

  const textarea = page.getByTestId('resume-text');
  // небольшая правка того же резюме — подпись остаётся
  await textarea.fill((await textarea.inputValue()) + '\nВодительские права категории B');
  await expect(note).toBeVisible();

  // резюме другого человека поверх — подпись и «резюме уже загружено» больше не относятся к делу
  await textarea.fill(viktorText());
  await expect(note).toHaveCount(0);
  await expect(page.getByTestId('reuse-notice')).toHaveCount(0);
  // переживает перезагрузку
  await page.reload();
  await expect(page.getByTestId('resume-text')).toHaveValue(/Петренко/);
  await expect(page.getByTestId('reuse-contacts-note')).toHaveCount(0);
  await submit(page, 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-phone')).not.toHaveValue('+7 700 111 22 33');
});

test('R3-11: подсказка про учебные проекты — только при 0–2 записях опыта и без «Мало опыта?»', async ({ page }) => {
  for (const l of ['en', 'es', 'fr', 'ru'] as const) {
    expect(t[l].experienceHint).not.toMatch(/\?/);
    expect(t[l].experienceHint.length).toBeGreaterThan(30);
  }
  expect(t.ru.experienceHint).not.toContain('Мало опыта');

  // Виктор: три должности, 22 года стажа — подсказки нет
  await optimizeText(page, viktorText(), 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('add-experience')).toBeVisible();
  await expect(page.getByTestId('experience-hint')).toHaveCount(0);
  // осталось две записи — подсказка снова видна
  await page.getByTestId('remove-experience-2').click();
  await expect(page.getByTestId('experience-hint')).toBeVisible();
  await expect(page.getByTestId('experience-hint')).toContainText('тоже можно добавить как опыт');
});

test('R3-12: блок выбора резюме — про контакты одна фраза, подсказки короткие', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); // iPhone 13
  await optimizeText(page, aliyaText(), 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-phone').fill('+7 700 111 22 33');
  await page.locator('#editor-summary').fill('Специально для SMM вакансии.');
  await newVacancy(page);

  const notice = page.getByTestId('reuse-notice');
  await expect(page.getByTestId('reuse-original')).toBeChecked();
  const text = await notice.innerText();
  // про контакты сказано один раз
  expect(text.match(/контакт/gi)?.length).toBe(1);
  await expect(page.getByTestId('reuse-contacts-note')).toHaveCount(1);
  await expect(page.getByTestId('reuse-contacts-note')).toHaveText(t.ru.reuseOriginalHintContacts);
  // подсказка к «Исходному резюме» — не длиннее двух строк на iPhone 13
  const hint = page.getByTestId('reuse-contacts-note');
  const lh = await hint.evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
  const box = await hint.boundingBox();
  expect(box!.height).toBeLessThanOrEqual(lh * 2 + 1);
  // подсказка к версии с правками — тоже не длиннее двух строк
  const editedHint = page.getByText(t.ru.reuseEditedHint);
  expect((await editedHint.boundingBox())!.height).toBeLessThanOrEqual(lh * 2 + 1);
  // весь блок заметно короче прежних ~20 строк (вместе с отступами)
  const nb = await notice.boundingBox();
  expect(nb!.height / lh).toBeLessThan(15.5);
  console.log(`R3-12 reuse-notice: ${Math.round(nb!.height)}px ≈ ${(nb!.height / lh).toFixed(1)} строк`);

  // без правок контактов подсказка про контакты не говорит
  for (const l of ['en', 'es', 'fr', 'ru'] as const) {
    expect(t[l].reuseOriginalHint.length).toBeLessThan(t[l].reuseOriginalHintContacts.length + 10);
    expect(t[l].reuseOriginalHintContacts.length).toBeLessThan(90);
  }
});
