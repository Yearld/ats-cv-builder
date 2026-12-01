// Типовой путь пользователя через приложение. Используется агентами-персонами (.claude/agents/persona-*.md).
// Делает скриншоты каждого шага, скачивает PDF/DOCX, извлекает из них текст и проверяет сохранность фактов.
//
// node scripts/agent-loop/journey.mjs --resume aliya-young --vacancy young-smm-junior \
//   --format docx --viewport mobile --lang ru --out docs/agent-loop/runs/<id> [--base http://localhost:3000]
//
// Результат: <out>/report.json + <out>/*.png + <out>/export.pdf|docx + <out>/export-*.txt
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium, devices } from 'playwright';

const require = createRequire(import.meta.url);
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]?.startsWith('--') || arr[i + 1] === undefined ? 'true' : arr[i + 1]]);
  return acc;
}, []));
const base = args.base ?? 'http://localhost:3000';
const resumeId = args.resume ?? 'aliya-young';
const vacancyId = args.vacancy ?? 'young-smm-junior';
const format = args.format ?? 'docx'; // docx | pdf | text
const viewport = args.viewport ?? 'desktop'; // desktop | mobile
const lang = args.lang ?? 'ru';
const out = path.resolve(args.out ?? `docs/agent-loop/runs/${resumeId}-${vacancyId}-${viewport}`);
fs.mkdirSync(out, { recursive: true });

const fixtures = path.resolve('tests/fixtures');
const resumeTxt = fs.readFileSync(path.join(fixtures, 'resumes', `${resumeId}.txt`), 'utf8');
const vacancyTxt = fs.readFileSync(path.join(fixtures, 'vacancies', `${vacancyId}.txt`), 'utf8');

const report = { args: { base, resumeId, vacancyId, format, viewport, lang }, steps: [], consoleErrors: [], pageErrors: [], failedRequests: [], checks: {}, ok: true };
// LANG: без UTF-8-локали Chromium сохраняет файлы с кириллическим именем как «download»
const browser = await chromium.launch({
  ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  env: { ...process.env, LANG: process.env.LANG || 'C.UTF-8' },
});
const context = await browser.newContext({
  ...(viewport === 'mobile' ? devices['iPhone 13'] : { viewport: { width: 1366, height: 860 } }),
  acceptDownloads: true,
  locale: lang === 'ru' ? 'ru-RU' : 'en-US',
});
const page = await context.newPage();
page.on('console', m => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
page.on('pageerror', e => report.pageErrors.push(String(e)));
page.on('response', r => { if (r.status() >= 400) report.failedRequests.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
page.on('dialog', d => { report.steps.push({ step: 'dialog', note: d.message() }); d.dismiss(); });

let n = 0;
async function step(name, fn) {
  const t0 = Date.now();
  const entry = { step: name };
  try {
    await fn();
    entry.ok = true;
  } catch (e) {
    entry.ok = false; entry.error = String(e).split('\n')[0]; report.ok = false;
  }
  entry.ms = Date.now() - t0;
  // Горизонтальная прокрутка проверяется на КАЖДОМ шаге (каждой вкладке), а не только в конце (R1-15)
  entry.horizontalScroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1).catch(() => null);
  if (entry.horizontalScroll) {
    entry.scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth).catch(() => null);
  }
  const shot = `${String(++n).padStart(2, '0')}-${name}.png`;
  await page.screenshot({ path: path.join(out, shot), fullPage: true }).catch(() => {});
  entry.screenshot = shot;
  report.steps.push(entry);
  if (!entry.ok) throw new Error(`step ${name} failed: ${entry.error}`);
}

try {
  await step('first-visit', async () => { await page.goto(base, { waitUntil: 'networkidle' }); });
  await step('set-language', async () => {
    await page.evaluate(l => { localStorage.setItem('lang', l); localStorage.setItem('tutorialSeen', '1'); }, lang);
    await page.reload({ waitUntil: 'networkidle' });
  });
  await step('resume-input', async () => {
    if (format === 'text') {
      // переключиться на вкладку «вставить текст» (вторая кнопка режима)
      const textarea = page.getByTestId('resume-text');
      if (!(await textarea.count())) await page.locator('form button[type=button]').nth(1).click();
      await page.getByTestId('resume-text').fill(resumeTxt);
    } else {
      const file = path.join(fixtures, 'resumes', `${resumeId}.${format}`);
      const parse = page.waitForResponse(r => r.url().includes('/api/parse'), { timeout: 30000 });
      await page.getByTestId('resume-file').setInputFiles(file);
      const res = await parse;
      report.checks.parseStatus = res.status();
    }
  });
  await step('job-description', async () => { await page.getByTestId('job-description').fill(vacancyTxt); });
  await step('submit', async () => {
    const opt = page.waitForResponse(r => r.url().includes('/api/optimize'), { timeout: 120000 });
    await page.getByTestId('optimize-submit').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(out, `${String(n + 1).padStart(2, '0')}-loading.png`) }).catch(() => {});
    const res = await opt;
    report.checks.optimizeStatus = res.status();
    await page.waitForURL(/\/result/, { timeout: 30000 });
    await page.waitForLoadState('networkidle');
  });
  const tabs = await page.locator('[data-testid^="tab-"]').evaluateAll(els => els.map(e => e.getAttribute('data-testid')));
  for (const tab of tabs) {
    await step(tab, async () => { await page.getByTestId(tab).click(); await page.waitForTimeout(200); });
  }
  for (const fmt of ['pdf', 'docx']) {
    await step(`export-${fmt}`, async () => {
      const dl = page.waitForEvent('download', { timeout: 60000 });
      await page.getByTestId(`export-${fmt}`).click();
      const file = path.join(out, `export.${fmt}`);
      await (await dl).saveAs(file);
    });
  }
} catch (e) {
  report.fatal = String(e).split('\n')[0];
}

// Извлечь текст из экспортов и сверить факты исходного резюме
async function extract(fmt) {
  const file = path.join(out, `export.${fmt}`);
  if (!fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  const text = fmt === 'pdf'
    ? (await require('pdf-parse')(buf)).text
    : (await require('mammoth').extractRawText({ buffer: buf })).value;
  fs.writeFileSync(path.join(out, `export-${fmt}.txt`), text);
  return text;
}
const norm = s => s.toLowerCase().replace(/\s+/g, ' ').replace(/[«»"“”]/g, '');
// Факты: числа, e-mail, телефон, имена собственные (слова с заглавной не в начале строки) из исходного резюме
const facts = Array.from(new Set([
  ...(resumeTxt.match(/\d[\d\s.,%]*\d%?|\d+/g) ?? []).map(s => s.trim()).filter(s => s.length >= 2),
  ...(resumeTxt.match(/\S+@\S+/g) ?? []),
  ...(resumeTxt.match(/(?<=[a-zа-яё,.»"]\s)[A-ZА-ЯЁ][a-zа-яё]{3,}/g) ?? []),
]));
const firstLine = resumeTxt.split('\n')[0].trim();
for (const fmt of ['pdf', 'docx']) {
  const text = await extract(fmt);
  if (text === null) { report.checks[fmt] = { exported: false }; report.ok = false; continue; }
  const t = norm(text);
  const lost = facts.filter(f => !t.includes(norm(f)));
  const hasCyrSource = /[А-Яа-яЁё]/.test(resumeTxt);
  const cyrChars = (text.match(/[А-Яа-яЁё]/g) ?? []).length;
  report.checks[fmt] = {
    exported: true,
    chars: text.length,
    candidateNamePresent: t.includes(norm(firstLine)),
    cyrillicOk: !hasCyrSource || cyrChars > 50,
    factsTotal: facts.length,
    factsPossiblyLost: lost,
  };
}
const hScrollSteps = report.steps.filter(s => s.horizontalScroll).map(s => s.step);
report.checks.horizontalScroll = hScrollSteps.length > 0;
report.checks.horizontalScrollSteps = hScrollSteps;
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
await browser.close();
console.log(JSON.stringify({ out, ok: report.ok, fatal: report.fatal ?? null, checks: report.checks }, null, 2));
