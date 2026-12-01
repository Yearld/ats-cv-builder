// Регрессионные тесты на исправления круга 2 (docs/agent-loop/registry.md: R1-14, R1-23…R1-31, R2-01…R2-06).
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const mammoth = require('mammoth');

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

async function download(page: Page, fmt: 'pdf' | 'docx', testId = `export-${fmt}`): Promise<{ text: string; name: string }> {
  const dl = page.waitForEvent('download');
  await page.getByTestId(testId).click();
  const d = await dl;
  const buf = fs.readFileSync((await d.path())!);
  const text = fmt === 'pdf' ? (await pdfParse(buf)).text : (await mammoth.extractRawText({ buffer: buf })).value;
  return { text, name: d.suggestedFilename() };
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

  // с правками: по умолчанию исходное резюме, версию с правками можно выбрать явно (R1-26, круг 2)
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-fullName').fill('Алия Сейткали-ПРАВКА');
  await page.getByTestId('new-vacancy').click();
  await page.waitForURL(u => !u.pathname.startsWith('/result'));
  await expect(page.getByTestId('reuse-notice')).toBeVisible();
  await expect(page.getByTestId('reuse-original')).toBeChecked();
  await expect(page.getByTestId('resume-file-name')).toHaveText('aliya-young.docx');
  await page.getByTestId('reuse-edited').check();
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
  await expect(list).toContainText('не добавлять опыт, которого нет в вашем резюме');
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

test('R1-29: обучалка без «99% компаний» и запугивания, по-русски «ИИ», а не «AI»', async ({ page }) => {
  const src = fs.readFileSync(path.resolve('components/Tutorial.tsx'), 'utf8');
  expect(src).not.toMatch(/99\s?%|мгновенно|instantly|al instante|instantanément|ATS-систем/);
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('lang', 'ru'); localStorage.removeItem('tutorialSeen'); });
  await page.reload();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Что такое ATS?');
  await expect(dialog).toContainText('Многие компании сначала пропускают резюме через программу отбора (ATS)');
  const texts: string[] = [];
  for (let i = 0; i < 4; i++) {
    texts.push(await dialog.innerText());
    await dialog.getByRole('button', { name: 'Далее', exact: true }).click();
  }
  texts.push(await dialog.innerText());
  const all = texts.join('\n');
  expect(all).not.toMatch(/\bAI\b/);
  expect(all).toContain('ИИ');
});

test('R1-25: обучалка — диалог, фокус внутри, Tab не уходит наружу, Escape закрывает', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.setItem('lang', 'ru'); localStorage.removeItem('tutorialSeen'); });
  await page.reload();
  const dialog = page.getByRole('dialog', { name: 'Что такое ATS?' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog.getByRole('button', { name: 'Далее', exact: true })).toBeFocused();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect(await dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tutorial')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('tutorialSeen'))).toBe('1');

  // из меню «Как пользоваться»: фокус в обучалке, после Escape — на «Открыть меню», затемнения нет
  const opener = page.getByRole('button', { name: 'Открыть меню' });
  await opener.click();
  await page.getByTestId('sidebar').getByRole('button', { name: /Как пользоваться/ }).click();
  await expect(page.getByTestId('tutorial')).toBeVisible();
  await expect(page.getByTestId('tutorial').getByRole('button', { name: 'Далее', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tutorial')).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('R2-01: в редакторе можно добавить и удалить опыт, образование, навыки, язык; сертификаты видны всегда', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  const exp = page.getByTestId('experience-entry');
  const before = await exp.count();
  expect(before).toBeGreaterThan(1);

  // раздел «Сертификаты» есть, хотя в исходном резюме он пуст
  await expect(page.getByTestId('editor-certs')).toBeVisible();
  await page.getByTestId('editor-certs').fill('Lean Six Sigma Green Belt, 2019');

  // новое место работы / проект
  await page.getByTestId('add-experience').click();
  await expect(exp).toHaveCount(before + 1);
  const added = exp.last();
  await added.getByLabel('Должность').fill('Наставник');
  await added.getByLabel('Компания').fill('Волонтёрский проект «Логистика для НКО»');
  await added.getByLabel('Достижения и обязанности (по одному на строку)').fill('Провёл 5 бесплатных консультаций');

  // удалить первое место работы и вернуть его
  const firstTitle = await exp.first().getByLabel('Должность').inputValue();
  await page.getByTestId('remove-experience-0').click();
  await expect(exp).toHaveCount(before);
  await page.getByTestId('undo-remove').getByRole('button').click();
  await expect(exp).toHaveCount(before + 1);
  await expect(exp.first().getByLabel('Должность')).toHaveValue(firstTitle);

  // язык: добавить новый, удалить «Английский»
  const langs = page.getByTestId('language-entry');
  const langCount = await langs.count();
  await page.getByTestId('add-language').click();
  await langs.last().getByLabel('Язык', { exact: true }).fill('Казахский');
  await langs.last().getByLabel('Уровень').fill('A1');
  const engIdx = await langs.evaluateAll(els => els.findIndex(el => (el.querySelector('input') as HTMLInputElement).value.includes('Английский')));
  expect(engIdx).toBeGreaterThanOrEqual(0);
  await page.getByTestId(`remove-language-${engIdx}`).click();
  await expect(langs).toHaveCount(langCount);

  // пустое образование и пустая группа навыков в файл не попадают
  await page.getByTestId('add-education').click();
  await page.getByTestId('add-skills').click();

  const docx = await download(page, 'docx');
  expect(docx.text).toContain('Lean Six Sigma Green Belt, 2019');
  expect(docx.text).toContain('Наставник — Волонтёрский проект «Логистика для НКО»');
  expect(docx.text).toContain('Провёл 5 бесплатных консультаций');
  expect(docx.text).toContain(firstTitle);
  expect(docx.text).toContain('Казахский');
  expect(docx.text).not.toContain('Английский');
  const pdf = await download(page, 'pdf');
  expect(pdf.text).toContain('Lean Six Sigma');
  expect(pdf.text).toContain('Наставник');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('R1-14: сравнение «было → стало» с выделением новых слов', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('contact-fullName').fill('Петренко Виктор Иванович');
  await page.getByTestId('compare-toggle').click();
  await expect(page.getByTestId('compare-view')).toBeVisible();
  await expect(page.getByTestId('compare-original')).toContainText('38 000 м²');
  await expect(page.getByTestId('compare-optimized')).toContainText('Петренко Виктор Иванович');
  const added = await page.getByTestId('compare-added').allInnerTexts();
  expect(added).toContain('Иванович');
  expect(added).not.toContain('Новосибирск');
  expect(added).not.toContain('38');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  // после перезагрузки сравнение по-прежнему доступно (исходный текст в sessionStorage этой вкладки)
  await page.reload();
  await page.getByTestId('tab-resume').click();
  await page.getByTestId('compare-toggle').click();
  await expect(page.getByTestId('compare-original')).toContainText('Виктор Петренко');
});

test.describe('R1-23/R1-24: санитайзер PDF', () => {
  test('R1-23: невидимые и служебные символы, U+FFFD, PUA и ☐ не попадают в предупреждение', async () => {
    const { pdfUnsupportedChars, sanitizePdfText } = await import('../../lib/pdf-text');
    expect(pdfUnsupportedChars({ a: '﻿Алия⁠ Сейткали Алматы �  пункт ☐ задача' })).toEqual([]);
    // настоящие буквы вне шрифта по-прежнему находятся
    expect(pdfUnsupportedChars({ a: '﻿王 ☐' })).toEqual(['王']);
    // разделитель строк не склеивает слова
    expect(sanitizePdfText('Алматы Астана', 'ru')).toBe('Алматы\nАстана');
    expect(sanitizePdfText('☐ задача', 'ru')).toBe('задача');
  });

  test('R1-23: missingInfo (его нет в PDF) не вызывает плашку на странице результата', async ({ page }) => {
    await optimize(page, 'aliya-young.docx', 'young-smm-junior');
    await page.evaluate(() => {
      const r = JSON.parse(sessionStorage.getItem('pipelineResult')!);
      r.optimizedResume.missingInfo = ['Нет раздела 王'];
      r.optimizedResume.professionalSummary = '﻿Профиль⁠  текст';
      sessionStorage.setItem('pipelineResult', JSON.stringify(r));
    });
    await page.reload();
    await expect(page.getByTestId('tab-resume')).toBeVisible();
    await expect(page.getByTestId('pdf-unsupported-warning')).toHaveCount(0);
  });

  test('R1-24: звезда после числа, две шкалы подряд, полузвезда', async () => {
    const { sanitizePdfText } = await import('../../lib/pdf-text');
    expect(sanitizePdfText('Отель 5★', 'ru')).toBe('Отель 5*');
    expect(sanitizePdfText('Рейтинг 4.9 ★', 'ru')).toBe('Рейтинг 4.9*');
    expect(sanitizePdfText('★★★★☆ ★★', 'en')).toBe('4/5 2/2');
    expect(sanitizePdfText('★★★½', 'en')).toBe('3.5/4');
    expect(sanitizePdfText('★★★½☆', 'ru')).toBe('3,5/5');
    // прежнее поведение не изменилось
    expect(sanitizePdfText('B2 ★★★☆☆', 'ru')).toBe('B2 3/5');
    expect(sanitizePdfText('★ ★ ★ ☆ ☆', 'en')).toBe('3/5');
    expect(sanitizePdfText('• item ✓', 'en')).toBe('• item');
  });
});

test('R1-30: подзаголовок на «вы», без «ATS-систем»; в RU-текстах нет обращения на «ты»', async ({ page }) => {
  const { t } = await import('../../lib/i18n');
  const ruStrings = Object.values(t.ru).flatMap(v => (typeof v === 'string' ? [v] : Array.isArray(v) ? v : []));
  for (const str of ruStrings) expect(str).not.toMatch(/ATS-систем|Оптимизируй|\bты\b|\bтвой|\bтебе/i);
  const tutorial = fs.readFileSync(path.resolve('components/Tutorial.tsx'), 'utf8');
  expect(tutorial).not.toMatch(/ATS-систем|\bты\b|\bтвой/);
  await openHome(page, 'ru');
  await expect(page.getByText('Адаптируйте резюме под вакансию — честно и с учётом систем отбора (ATS).')).toBeVisible();
});

test('R1-31: на «Шансах» кнопка перехода к резюме, вкладки без жаргона, DOCX подписан как Word', async ({ page }) => {
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await expect(page.getByTestId('tab-ats')).toHaveText('Ключевые слова');
  await expect(page.getByTestId('tab-gap')).toHaveText('Чего не хватает');
  await expect(page.getByTestId('export-docx')).toHaveText('Word (DOCX)');
  await page.getByTestId('go-to-resume').click();
  await expect(page.getByTestId('tab-resume')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('contact-fullName')).toBeVisible();
  const { t } = await import('../../lib/i18n');
  for (const l of ['en', 'es', 'fr', 'ru'] as const) {
    expect(t[l].tabATS).not.toBe('ATS');
    expect(t[l].wordDocx).toContain('Word');
  }
});

test('R2-02: крестик удаления доп. файла заметный и подписан', async ({ page }) => {
  await openHome(page, 'ru');
  const parsed = page.waitForResponse(r => r.url().includes('/api/parse'));
  await page.getByTestId('extra-files').setInputFiles(fx('resumes', 'viktor-senior.docx'));
  expect((await parsed).status()).toBe(200);
  const btn = page.getByTestId('extra-file-remove-0');
  await expect(btn).toHaveAttribute('aria-label', 'Убрать файл: viktor-senior.docx');
  const ratio = await btn.evaluate(el => {
    const parse = (c: string) => c.match(/[\d.]+/g)!.map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    // фон — первый предок с непрозрачным цветом (rgb или rgba с альфой > 0.5)
    let bg = [255, 255, 255];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c.length === 3 || c[3] > 0.5) { bg = c; break; }
    }
    const fg = parse(getComputedStyle(el).color);
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
  await btn.click();
  await expect(btn).toHaveCount(0);
});

test('R2-03: навыки и достижения видны целиком (поля растут по тексту), навык из двух слов допечатывается', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  const skills = page.getByTestId('skills-list-0');
  await expect(skills).toHaveValue(/Excel/);
  const fits = (sel: string) => page.locator(sel).evaluateAll(els =>
    els.every(el => (el as HTMLTextAreaElement).scrollHeight <= (el as HTMLTextAreaElement).clientHeight + 1));
  expect(await fits('[data-testid="skills-list-0"]')).toBe(true);
  expect(await fits('[data-testid="experience-entry"] textarea')).toBe(true);
  expect(await fits('#editor-summary')).toBe(true);
  // длинный список пунктов: поле растёт
  const bullets = page.getByTestId('experience-entry').first().locator('textarea');
  const h1 = (await bullets.boundingBox())!.height;
  await bullets.fill(Array.from({ length: 20 }, (_, i) => `Пункт достижения номер ${i + 1}`).join('\n'));
  expect((await bullets.boundingBox())!.height).toBeGreaterThan(h1);
  expect(await fits('[data-testid="experience-entry"] textarea')).toBe(true);
  // навык из двух слов в конце списка
  await skills.click();
  await skills.press('ControlOrMeta+End');
  await skills.pressSequentially(', Power BI');
  await expect(skills).toHaveValue(/Excel, Power BI$/);
});

test('R2-04: предупреждение о символах вне PDF и кнопки скачивания есть и под редактором', async ({ page }) => {
  await optimize(page, 'viktor-senior.pdf', 'senior-logistics-head-ru');
  await page.getByTestId('tab-resume').click();
  await expect(page.getByTestId('pdf-unsupported-warning-inline')).toHaveCount(0);
  await page.getByTestId('contact-location').fill('Новосибирск 王');
  const bar = page.getByTestId('editor-export-bar');
  await bar.scrollIntoViewIfNeeded();
  const inline = page.getByTestId('pdf-unsupported-warning-inline');
  await expect(inline).toBeVisible();
  await expect(inline).toContainText('王');
  await expect(inline).toContainText('Word (DOCX)');
  // кнопка PDF рядом с предупреждением
  const [w, b] = [await inline.boundingBox(), await page.getByTestId('export-pdf-bottom').boundingBox()];
  expect(b!.y - (w!.y + w!.height)).toBeLessThan(120);
  const dl = page.waitForEvent('download');
  await page.getByTestId('export-docx-bottom').click();
  expect((await dl).suggestedFilename()).toBe('Виктор_Петренко_резюме.docx');
  await expect(bar.getByTestId('export-notice')).toContainText('Виктор_Петренко_резюме.docx');
  await expect(bar.getByTestId('export-notice')).toBeInViewport();
});

test('R2-05: одна и та же оценка одного цвета на «Шансах» и «Оценках»', async ({ page }) => {
  const { scoreTone } = await import('../../lib/score');
  expect([scoreTone(80), scoreTone(60), scoreTone(39), scoreTone(10)]).toEqual(['Strong', 'Good', 'Fair', 'Weak']);
  await optimize(page, 'aliya-young.docx', 'young-smm-junior');
  await page.evaluate(() => {
    const r = JSON.parse(sessionStorage.getItem('pipelineResult')!);
    r.passingChance.percentage = 39;
    r.passingChance.verdict = 'Fair';
    r.scores.atsCompatibility = 39;
    sessionStorage.setItem('pipelineResult', JSON.stringify(r));
  });
  await page.reload();
  const chance = page.getByTestId('chance-card');
  await expect(chance).toHaveAttribute('data-tone', 'Fair');
  await expect(chance).toContainText('Средний');
  const chanceColor = await chance.locator('div').first().evaluate(el => getComputedStyle(el).color);
  expect(chanceColor).toBe('rgb(161, 98, 7)'); // text-yellow-700: класс действительно попал в CSS
  await page.getByTestId('tab-scores').click();
  const card = page.getByTestId('score-card').first();
  await expect(card).toContainText('39');
  await expect(card).toHaveAttribute('data-tone', 'Fair');
  await expect(card).toContainText('Средний');
  expect(await card.locator('div').first().evaluate(el => getComputedStyle(el).color)).toBe(chanceColor);
});

test('R2-06: язык файла выбирается отдельно от интерфейса; для английского имя файла латиницей', async ({ page }) => {
  const { transliterate, exportFileName } = await import('../../lib/resume-format');
  expect(transliterate('Алия Сейткали')).toBe('Aliya Seytkali');
  expect(transliterate('Щукин Ёжик Әлібек')).toBe('Shchukin Ezhik Alibek');
  expect(exportFileName({ contacts: { fullName: 'Виктор Петренко', location: '', phone: '', email: '', links: [] } } as never, 'en', 'pdf'))
    .toBe('Viktor_Petrenko_resume.pdf');

  // интерфейс на английском, резюме русское: по умолчанию файл на русском
  await optimize(page, 'viktor-senior.docx', 'senior-supply-chain-en', 'en');
  await expect(page.getByTestId('export-lang')).toHaveValue('ru');
  let docx = await download(page, 'docx');
  expect(docx.name).toBe('Виктор_Петренко_резюме.docx');
  expect(docx.text).toContain('Опыт работы');
  expect(docx.text).not.toContain('Professional Summary');

  // выбрали английский: заголовки и имя файла на английском, выбор переживает перезагрузку
  await page.getByTestId('export-lang').selectOption('en');
  docx = await download(page, 'docx');
  expect(docx.name).toBe('Viktor_Petrenko_resume.docx');
  expect(docx.text).toContain('Experience');
  expect(docx.text).toContain('Виктор Петренко'); // текст резюме не меняется
  await page.reload();
  await expect(page.getByTestId('export-lang')).toHaveValue('en');
  const pdf = await download(page, 'pdf');
  expect(pdf.name).toBe('Viktor_Petrenko_resume.pdf');
  // в интерфейсе по-прежнему английский
  await expect(page.getByTestId('tab-resume')).toHaveText('Optimized Resume');
});
