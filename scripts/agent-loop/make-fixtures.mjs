// Генерирует DOCX и PDF резюме персон из tests/fixtures/resumes/*.txt.
// Запуск: node scripts/agent-loop/make-fixtures.mjs
import fs from 'node:fs';
import path from 'node:path';
import { Document, Packer, Paragraph, TextRun } from 'docx';
import { chromium } from 'playwright';

const dir = path.resolve('tests/fixtures/resumes');
const txts = fs.readdirSync(dir).filter(f => f.endsWith('.txt'));
// PW_CHROMIUM_PATH — путь к уже установленному Chromium (если версия браузера Playwright не скачана)
const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
const page = await browser.newPage();

for (const f of txts) {
  const base = path.join(dir, f.replace(/\.txt$/, ''));
  const lines = fs.readFileSync(path.join(dir, f), 'utf8').split('\n');

  const doc = new Document({
    sections: [{ children: lines.map((l, i) => new Paragraph({
      children: [new TextRun({ text: l, bold: i === 0, size: i === 0 ? 32 : 22 })],
    })) }],
  });
  fs.writeFileSync(`${base}.docx`, await Packer.toBuffer(doc));

  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  await page.setContent(`<html><body style="font-family:Arial,sans-serif;font-size:12px">${
    lines.map((l, i) => i === 0 ? `<h1>${esc(l)}</h1>` : `<div>${esc(l) || '&nbsp;'}</div>`).join('')}</body></html>`);
  await page.pdf({ path: `${base}.pdf`, format: 'A4', margin: { top: '15mm', bottom: '15mm', left: '15mm', right: '15mm' } });
  console.log('ok', path.basename(base));
}
await browser.close();
