// Генерирует lib/pdf-font-coverage.ts: диапазоны кодовых точек, для которых есть глифы
// и в обычном, и в полужирном начертании встроенного шрифта PDF (lib/fonts/LiberationSans-*.ttf).
// Нужен для замены неподдерживаемых символов перед рендером PDF (R1-16).
// Запуск после смены шрифта: node scripts/gen-pdf-font-coverage.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fontkit = require('fontkit'); // транзитивная зависимость @react-pdf/renderer
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fonts = ['LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf']
  .map(f => fontkit.openSync(path.join(root, 'lib', 'fonts', f)));

const ranges = [];
let start = -1;
for (let cp = 0; cp <= 0x10ffff + 1; cp++) {
  const ok = cp <= 0x10ffff && fonts.every(f => f.hasGlyphForCodePoint(cp));
  if (ok && start < 0) start = cp;
  if (!ok && start >= 0) { ranges.push([start, cp - 1]); start = -1; }
}
const hex = n => `0x${n.toString(16)}`;
const body = ranges.map(([a, b]) => `[${hex(a)}, ${hex(b)}]`).join(',\n  ');
const out = `// Сгенерировано scripts/gen-pdf-font-coverage.mjs — не править вручную.
// Кодовые точки с глифами в LiberationSans-Regular и LiberationSans-Bold (оба начертания).
export const PDF_FONT_COVERAGE: ReadonlyArray<readonly [number, number]> = [
  ${body},
];
`;
fs.writeFileSync(path.join(root, 'lib', 'pdf-font-coverage.ts'), out);
console.log(`ranges: ${ranges.length}`);
