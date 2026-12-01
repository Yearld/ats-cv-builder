// Регрессионные тесты на исправления круга 3 (docs/agent-loop/registry.md: R2-11…R2-15, R3-01…R3-05).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { t } from '../../lib/i18n';
import { applyContactEdits, recordContactEdits, tidySourceText, wordOverlap, SECTION_HEADING_LINES } from '../../lib/resume-format';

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

const noHScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('R2-12: при «Исходном резюме» имя и контакты из редактора переходят в новый результат, подпись честная', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-phone').fill('+7 700 111 22 33');
  await page.getByTestId('contact-fullName').fill('Алия Сейткали-Новая');
  await page.locator('#editor-summary').fill('Специально для SMM вакансии.');

  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await expect(page.getByTestId('reuse-original')).toBeChecked();
  // подпись под выбором по умолчанию: что перенесётся, а что нет
  await expect(page.getByTestId('reuse-notice')).toContainText('Имя и контакты из редактора сохранятся');
  await expect(page.getByTestId('reuse-notice')).toContainText('другие правки (добавленные записи, изменённый текст) не перенесутся');

  await submit(page, 'young-data-intern');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-phone')).toHaveValue('+7 700 111 22 33');
  await expect(page.getByTestId('contact-fullName')).toHaveValue('Алия Сейткали-Новая');
  // остальные правки при исходном резюме не переносятся — как и сказано в подписи
  await expect(page.locator('#editor-summary')).not.toHaveValue('Специально для SMM вакансии.');
  // исходное резюме не перезаписано (R1-26)
  expect(await sourceText(page)).toContain('+7 700 000 00 00');

  // R2-12 (QA R3): третья вакансия без новых правок — исправленные контакты по-прежнему подставляются
  // (раньше здесь закреплялся возврат к «+7 700 000 00 00»: это и был баг)
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await expect(page.getByTestId('reuse-contacts-note')).toContainText('Имя и контакты, исправленные в редакторе, подставятся');
  await submit(page, 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-phone')).toHaveValue('+7 700 111 22 33');
  await expect(page.getByTestId('contact-fullName')).toHaveValue('Алия Сейткали-Новая');

  // четвёртая: ещё одна правка (e-mail) добавляется к прежним, а не заменяет их
  await page.getByTestId('contact-email').fill('aliya.r3@mail.test');
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await submit(page, 'young-data-intern');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-phone')).toHaveValue('+7 700 111 22 33');
  await expect(page.getByTestId('contact-fullName')).toHaveValue('Алия Сейткали-Новая');
  await expect(page.getByTestId('contact-email')).toHaveValue('aliya.r3@mail.test');
  expect(await sourceText(page)).toContain('+7 700 000 00 00');
});

test('R2-12: контакты, которые пользователь сам изменил в тексте резюме на главной, важнее старых правок из редактора', async ({ page }) => {
  await openHome(page, 'ru');
  await page.getByRole('button', { name: t.ru.pasteText }).click();
  await page.getByTestId('resume-text').fill(fs.readFileSync(fx('resumes', 'aliya-young.txt'), 'utf8'));
  await submit(page, 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-email').fill('editor@mail.test');
  await page.getByTestId('contact-phone').fill('+7 700 111 22 33');

  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await expect(page.getByTestId('reuse-original')).toBeChecked();
  const textarea = page.getByTestId('resume-text');
  await textarea.fill((await textarea.inputValue()).replace('aliya.example@mail.test', 'home-typed@mail.test'));
  await expect(page.getByTestId('reuse-original')).toBeChecked();
  await submit(page, 'young-data-intern');
  await page.getByTestId('tab-resume').click();
  // e-mail — тот, что пользователь ввёл последним (в тексте), а не из прошлого редактора
  await expect(page.getByTestId('contact-email')).toHaveValue('home-typed@mail.test');
  // телефон в тексте не трогали — правка из редактора сохраняется
  await expect(page.getByTestId('contact-phone')).toHaveValue('+7 700 111 22 33');

  // и дальше старый e-mail из редактора не возвращается
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await submit(page, 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-email')).not.toHaveValue('editor@mail.test');
  await expect(page.getByTestId('contact-phone')).toHaveValue('+7 700 111 22 33');
});

test('R2-12: новый файл резюме на главной — правки контактов из прошлого редактора не подставляются', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-phone').fill('+7 700 111 22 33');
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await expect(page.getByTestId('reuse-contacts-note')).toBeVisible();
  const parsed = page.waitForResponse(r => r.url().includes('/api/parse'));
  await page.getByTestId('resume-file').setInputFiles(fx('resumes', 'aliya-young.pdf'));
  expect((await parsed).status()).toBe(200);
  await expect(page.getByTestId('reuse-contacts-note')).toHaveCount(0);
  await submit(page, 'young-data-intern');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-phone')).toHaveValue('+7 700 000 00 00');
});

test('R2-12: правки контактов копятся по полям и уступают тексту резюме (unit)', () => {
  const ai = { fullName: 'Алия Сейткали', location: 'Алматы', phone: '+7 700 000 00 00', email: 'aliya.example@mail.test', links: ['t.me/aliya_example'] };
  const text = fs.readFileSync(fx('resumes', 'aliya-young.txt'), 'utf8');
  // круг 1: исправлен телефон
  const e1 = recordContactEdits(null, ai, { ...ai, phone: '+7 700 111 22 33' });
  expect(e1).toEqual({ phone: { from: '+7 700 000 00 00', to: '+7 700 111 22 33' } });
  // круг 2: ИИ снова взял телефон из текста (в другом формате) — правка подставлена и остаётся
  const r2 = applyContactEdits(e1, { ...ai, phone: '+7 (700) 000-00-00' }, text);
  expect(r2.contacts.phone).toBe('+7 700 111 22 33');
  expect(r2.kept).toEqual(e1);
  // круг 2 без новых правок: прежняя правка не теряется (раньше сравнивали с уже подставленным результатом)
  const e2 = recordContactEdits(r2.kept, r2.contacts, r2.contacts);
  expect(e2).toEqual(e1);
  const r3 = applyContactEdits(e2, ai, text);
  expect(r3.contacts.phone).toBe('+7 700 111 22 33');
  // пользователь сам изменил телефон в тексте — его текст важнее, правка забывается
  const typed = text.replace('+7 700 000 00 00', '+7 777 555 44 33');
  const r4 = applyContactEdits(e2, { ...ai, phone: '+7 777 555 44 33' }, typed);
  expect(r4.contacts.phone).toBe('+7 777 555 44 33');
  expect(r4.kept).toEqual({});
  // другое резюме — ничего не подставляется
  const v = fs.readFileSync(fx('resumes', 'viktor-senior.txt'), 'utf8');
  const r5 = applyContactEdits(e2, { ...ai, fullName: 'Виктор Петренко', phone: '+7 900 000 00 00' }, v);
  expect(r5.contacts.phone).toBe('+7 900 000 00 00');
  // поле вернули к исходному значению — правки больше нет
  expect(recordContactEdits(e2, r3.contacts, ai)).toEqual({});
  // версия с правками: ИИ уже вернул исправленное значение — правка сохраняется для следующих кругов
  const r6 = applyContactEdits(e2, { ...ai, phone: '+7 700 111 22 33' }, 'Алия\n+7 700 111 22 33');
  expect(r6.kept).toEqual(e1);
});

test('R2-12: при «Версии с правками» контакты тоже сохраняются', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-email').fill('aliya.new@mail.test');
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await page.getByTestId('reuse-edited').check();
  await submit(page, 'young-data-intern');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('contact-email')).toHaveValue('aliya.new@mail.test');
});

test('R2-11: вставка другого резюме поверх версии с правками сбрасывает выбор, «исходным» становится вставленное', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-phone').fill('+7 700 111 22 33');
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await page.getByTestId('reuse-edited').check();
  const textarea = page.getByTestId('resume-text');
  await expect(textarea).toBeVisible();

  // небольшая правка — это всё ещё то же резюме, выбор остаётся
  await textarea.fill((await textarea.inputValue()) + '\nВодительские права категории B');
  await expect(page.getByTestId('reuse-edited')).toBeChecked();

  // другое резюме поверх (без очистки поля) — выбор и прошлое исходное забываются
  const other = fs.readFileSync(fx('resumes', 'viktor-senior.txt'), 'utf8');
  await textarea.fill(other);
  await expect(page.getByTestId('reuse-notice')).toHaveCount(0);
  await submit(page, 'senior-logistics-head-ru');
  expect((await sourceText(page))?.trim()).toBe(other.trim());
  await page.getByTestId('tab-resume').click();
  // контакты прошлого кандидата не подставлены
  await expect(page.getByTestId('contact-phone')).not.toHaveValue('+7 700 111 22 33');
  await page.getByTestId('compare-toggle').click();
  await expect(page.getByTestId('compare-original')).toContainText('Петренко');
});

test('R2-11: доля общих слов отличает правку от другого резюме', () => {
  const a = fs.readFileSync(fx('resumes', 'aliya-young.txt'), 'utf8');
  const v = fs.readFileSync(fx('resumes', 'viktor-senior.txt'), 'utf8');
  expect(wordOverlap(a + '\nВодительские права категории B', a)).toBeGreaterThan(0.9);
  expect(wordOverlap(v, a)).toBeLessThan(0.5);
  expect(wordOverlap('', a)).toBe(1);
});

test('R2-13: пока идёт оптимизация — этапы, время, просьба не закрывать вкладку', async ({ page }) => {
  await openHome(page, 'ru');
  await page.getByRole('button', { name: t.ru.pasteText }).click();
  await page.getByTestId('resume-text').fill(fs.readFileSync(fx('resumes', 'aliya-young.txt'), 'utf8'));
  await page.getByTestId('job-description').fill(vacancy('young-smm-junior'));
  // настоящий ответ ИИ идёт долго; в заглушке — придержать ответ, чтобы увидеть экран ожидания
  await page.route('**/api/optimize', async route => {
    await new Promise(r => setTimeout(r, 6500));
    await route.continue();
  });
  await page.getByTestId('optimize-submit').click();
  const progress = page.getByTestId('optimize-progress');
  await expect(progress).toBeVisible();
  await expect(progress).toBeInViewport();
  await expect(progress).toContainText('Не закрывайте вкладку');
  await expect(progress).toContainText('около минуты');
  await expect(progress).toContainText('Этапы показаны примерно');
  await expect(page.getByTestId('optimize-stage')).toHaveCount(t.ru.loadingStages.length);
  await expect(page.getByTestId('optimize-stage').first()).toHaveAttribute('data-state', 'current');
  await expect(page.getByTestId('optimize-elapsed')).toHaveText('Прошло: 0:00');
  // этап сменился по таймеру, время идёт
  await expect(page.getByTestId('optimize-stage').nth(1)).toHaveAttribute('data-state', 'current', { timeout: 8000 });
  await expect(page.getByTestId('optimize-stage').first()).toHaveAttribute('data-state', 'done');
  await expect(page.getByTestId('optimize-elapsed')).not.toHaveText('Прошло: 0:00');
  expect(await noHScroll(page)).toBe(true);
  await page.waitForURL(/\/result/, { timeout: 15_000 });
  for (const l of ['en', 'es', 'fr', 'ru'] as const) {
    expect(t[l].loadingStages).toHaveLength(5);
    expect(t[l].loadingHint.length).toBeGreaterThan(20);
  }
});

test('R2-14: пункты доверия — короткий заголовок и строка, подробности под «Подробнее»', async ({ page }) => {
  for (const l of ['en', 'es', 'fr', 'ru'] as const) {
    expect(t[l].trustTitles).toHaveLength(3);
    expect(t[l].trustLines).toHaveLength(3);
    expect(t[l].trustLines[2]).toContain('Anthropic');
    // без абсолютной гарантии «не выдумываем» (R2-10)
    expect(t[l].trustTitles[0]).not.toMatch(/Не выдумываем|No invented|Sin experiencia inventada|Aucune expérience inventée/i);
  }
  await openHome(page, 'ru');
  const items = page.getByTestId('trust-headline');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText('Новые слова подсвечены');
  await expect(items.nth(1)).toContainText('Вы всё проверяете');
  await expect(items.nth(2)).toContainText('Не храним резюме');
  // подробности (изображения PNG/JPG) свёрнуты, но доступны
  const details = page.getByTestId('trust-details');
  await expect(details).not.toHaveAttribute('open', '');
  await expect(details.getByText('самим изображением')).toBeHidden();
  await details.locator('summary').click();
  await expect(details.getByText('самим изображением')).toBeVisible();
  // на телефоне каждый пункт — не больше трёх строк
  for (let i = 0; i < 3; i++) {
    const h = await items.nth(i).evaluate(el => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
    expect(h).toBeLessThanOrEqual(3.2);
  }
  expect(await noHScroll(page)).toBe(true);
});

test('R2-15: в сравнении заголовки разделов не подсвечены, пустые строки схлопнуты, «с правками» — только при правках', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('compare-toggle').click();
  const added = await page.getByTestId('compare-added').allInnerTexts();
  expect(added).not.toContain('Профиль');
  for (const w of added) expect(SECTION_HEADING_LINES.has(w.toLowerCase())).toBe(false);
  const original = await page.getByTestId('compare-original').innerText();
  expect(original).not.toMatch(/\n\s*\n\s*\n/);
  await expect(page.getByTestId('compare-after-title')).toHaveText(t.ru.compareAfter);
  await page.locator('#editor-summary').fill('Новая строка для проверки.');
  await expect(page.getByTestId('compare-after-title')).toHaveText(t.ru.compareAfterEdited);
  // новое слово в тексте по-прежнему подсвечено
  expect(await page.getByTestId('compare-added').allInnerTexts()).toContain('Новая');
});

test('R2-15 / R3-05: текст «Было» без двойных пустых строк и без переносов строк из PDF', () => {
  expect(tidySourceText('Алия\n\n\n\nО себе\n\n\nСтудентка')).toBe('Алия\n\nО себе\n\nСтудентка');
  // строка, оборванная вёрсткой PDF, склеивается со следующей
  expect(tidySourceText('• Руководил складским комплексом площадью 38 000 м² и\nкомандой из 120 человек'))
    .toBe('• Руководил складским комплексом площадью 38 000 м² и командой из 120 человек');
  // перенос по слогам
  expect(tidySourceText('Внедрил систему управления складом, что обеспечило соответ-\nствующий рост'))
    .toBe('Внедрил систему управления складом, что обеспечило соответствующий рост');
  // заголовок, новый пункт, строка с заглавной и законченная фраза не склеиваются
  expect(tidySourceText('Навыки\nуправление запасами, WMS')).toBe('Навыки\nуправление запасами, WMS');
  expect(tidySourceText('• Сократил издержки логистики на 12% за 2023 год\n• Внедрил WMS')).toBe('• Сократил издержки логистики на 12% за 2023 год\n• Внедрил WMS');
  expect(tidySourceText('Руководитель отдела логистики, ООО «Пример», 2015 – 2020\nМосква')).toBe('Руководитель отдела логистики, ООО «Пример», 2015 – 2020\nМосква');
  expect(tidySourceText('Закончил проект досрочно и в рамках бюджета компании.\nи ещё')).toBe('Закончил проект досрочно и в рамках бюджета компании.\nи ещё');
});

test('R3-05: в «Было» у PDF-резюме нет строк, оборванных на середине фразы перед строчной буквой', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('compare-toggle').click();
  const shown = await page.getByTestId('compare-original').innerText();
  const raw = (await sourceText(page)) ?? '';
  expect(shown).toBe(tidySourceText(raw));
  const lines = shown.split('\n');
  for (let i = 1; i < lines.length; i++) {
    if (new RegExp('^\\s*\\p{Ll}', 'u').test(lines[i]) && lines[i - 1].trim().length >= 40) expect(lines[i - 1]).toMatch(/[.!?:;]$/);
  }
});

test('R3-01: название учебного заведения видно целиком и не разрывается Enter', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  const field = page.getByTestId('education-institution-0');
  await expect(field).toBeVisible();
  const long = 'Московский государственный университет путей сообщения Императора Николая II (МИИТ), Институт управления и цифровых технологий';
  await field.fill(long);
  await expect(field).toHaveValue(long);
  // без прокрутки внутри поля: высота по тексту
  expect(await field.evaluate(el => el.scrollHeight <= el.clientHeight + 2)).toBe(true);
  await field.press('End');
  await field.press('Enter');
  await expect(field).not.toHaveValue(/\n/);
  await expect(page.getByLabel(t.ru.fieldInstitution, { exact: true }).first()).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
});

test('R3-02: запись опыта можно поднять выше и опустить ниже, порядок сохраняется', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  const entries = page.getByTestId('experience-entry');
  const n = await entries.count();
  await page.getByTestId('add-experience').click();
  await expect(entries).toHaveCount(n + 1);
  await entries.nth(n).getByLabel(t.ru.fieldTitle, { exact: true }).fill('Учебный проект SMM');
  const titles = () => entries.evaluateAll(els => els.map(e => (e.querySelector('input') as HTMLInputElement).value));
  // первая запись не поднимается, последняя не опускается
  await expect(page.getByTestId('move-experience-up-0')).toBeDisabled();
  await expect(page.getByTestId(`move-experience-down-${n}`)).toBeDisabled();
  await expect(page.getByTestId(`move-experience-up-${n}`)).toHaveAccessibleName('Переместить выше: Учебный проект SMM');
  for (let i = n; i > 0; i--) await page.getByTestId(`move-experience-up-${i}`).click();
  expect((await titles())[0]).toBe('Учебный проект SMM');
  await page.getByTestId('move-experience-down-0').click();
  expect((await titles())[1]).toBe('Учебный проект SMM');
  const before = await titles();
  await page.reload();
  await page.getByTestId('tab-resume').click();
  expect(await titles()).toEqual(before);
});

test('R3-03: на телефоне при прокрутке внизу закреплена панель PDF / Word', async ({ page, isMobile }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  // вверху страницы обычные кнопки видны — панели нет
  await expect(page.getByTestId('sticky-export-bar')).toHaveCount(0);
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('editor-experience').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 200));
  if (!isMobile) {
    // на широком экране панель не показывается
    await expect(page.getByTestId('sticky-export-bar')).toBeHidden();
    return;
  }
  const bar = page.getByTestId('sticky-export-bar');
  await expect(bar).toBeVisible();
  await expect(bar).toBeInViewport();
  const dl = page.waitForEvent('download');
  await page.getByTestId('sticky-export-pdf').click();
  expect((await dl).suggestedFilename()).toBe('Алия_Сейткали_резюме.pdf');
  await expect(bar.getByTestId('export-notice')).toContainText('Алия_Сейткали_резюме.pdf');
  // у нижней панели под редактором закреплённая не нужна
  await page.getByTestId('editor-export-bar').scrollIntoViewIfNeeded();
  await expect(bar).toHaveCount(0);
  expect(await noHScroll(page)).toBe(true);
});

test('R3-04: рядом с «Добавить опыт» подсказка новичку', async ({ page }) => {
  for (const l of ['en', 'es', 'fr', 'ru'] as const) expect(t[l].experienceHint.length).toBeGreaterThan(30);
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.getByTestId('tab-resume').click();
  const hint = page.getByTestId('experience-hint');
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('Учебные проекты, волонтёрство, стажировки и курсы');
  // подсказка стоит прямо над кнопкой
  const [hb, bb] = await Promise.all([hint.boundingBox(), page.getByTestId('add-experience').boundingBox()]);
  expect(bb!.y - (hb!.y + hb!.height)).toBeLessThan(24);
});
