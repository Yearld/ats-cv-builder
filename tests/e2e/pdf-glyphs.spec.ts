// R1-16: символы, которых нет во встроенном шрифте PDF (₸, ₽, ✓, ★, эмодзи), не портят текст.
import { test, expect } from '@playwright/test';
import { sanitizePdfText, pdfFontHasGlyph, pdfUnsupportedChars } from '../../lib/pdf-text';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse');

test.describe('R1-16: unit sanitizePdfText', () => {
  test('валюты сохраняются читаемо, значки и эмодзи не ломают соседний текст', () => {
    expect(sanitizePdfText('250 000 ₽ / 900 000 ₸', 'ru')).toBe('250 000 руб. / 900 000 тг');
    expect(sanitizePdfText('900 000₸ в месяц', 'ru')).toBe('900 000 тг в месяц');
    expect(sanitizePdfText('Salary 900 000 ₸, 250 000 ₽', 'en')).toBe('Salary 900 000 KZT, 250 000 RUB');
    // одиночная ★ в конце строки — украшение, убирается так же, как маркер в начале (R1-20)
    expect(sanitizePdfText('✓ Сделал отчёт ✔ быстро ★', 'ru')).toBe('Сделал отчёт • быстро');
    expect(sanitizePdfText('Kaspi ★ Bank', 'ru')).toBe('Kaspi * Bank');
    expect(sanitizePdfText('😀 Привет 👍🏽 мир 🇰🇿!', 'ru')).toBe('Привет мир!');
    expect(sanitizePdfText('Line1\n✓ Line2', 'en')).toBe('Line1\nLine2');
  });

  test('поддерживаемый текст не меняется', () => {
    const s = 'Директор по логистике — KPI 99,4% € £ ₴ № «MBA» ә ғ қ ң ө ұ ү һ і  двойной пробел';
    expect(sanitizePdfText(s, 'ru')).toBe(s);
    for (const ch of 'АяЁёәіүұ€£•→–—') expect(pdfFontHasGlyph(ch.codePointAt(0)!), ch).toBe(true);
    for (const ch of '₸₽✓★') expect(pdfFontHasGlyph(ch.codePointAt(0)!), ch).toBe(false);
  });
});

test('R1-16: /api/export PDF с ₸ ₽ ✓ ★ и эмодзи — текст целый', async ({ request }) => {
  const resume = {
    contacts: { fullName: 'Алия Сейткали 🌸', location: 'Алматы', phone: '', email: '', links: [] },
    professionalSummary: 'Ожидания: 900 000 ₸ / 250 000 ₽ в месяц.',
    experience: [{
      company: 'Kaspi ★', title: 'SMM-менеджер', startDate: '2022', endDate: '2024',
      bullets: ['✓ Рост охвата на 40%', '✔ Бюджет 1 500 000 ₸ — без перерасхода', '😀 Запуск 12 кампаний'],
    }],
    skills: [{ category: 'Инструменты', skills: ['Excel', 'Figma ✓'] }],
    education: [], certifications: [], languages: [], missingInfo: [],
  };
  const res = await request.post('/api/export', { data: { resume, format: 'pdf', language: 'ru' } });
  expect(res.status()).toBe(200);
  const text: string = (await pdfParse(await res.body())).text;
  for (const fact of [
    'Алия Сейткали', '900 000 тг / 250 000 руб. в месяц', 'Kaspi', 'Рост охвата на 40%',
    'Бюджет 1 500 000 тг — без перерасхода', 'Запуск 12 кампаний', 'Excel, Figma',
  ]) {
    expect(text).toContain(fact);
  }
  // Признаки порчи из отчёта QA: чужие глифы вместо ₸/₽ и «=» вместо эмодзи
  for (const bad of ['½', '¸', '=', '₸', '₽', '✓', '★']) expect(text).not.toContain(bad);
});

test.describe('R1-16 (попытка 3): шкалы из звёзд', () => {
  test('☆ и ★ различаются, уровень не искажается и не пропадает', () => {
    expect(sanitizePdfText('B2 ★★★☆☆', 'ru')).toBe('B2 3/5');
    expect(sanitizePdfText('B2 ★★★★★', 'ru')).toBe('B2 5/5');
    expect(sanitizePdfText('★★★★★', 'ru')).toBe('5/5');
    expect(sanitizePdfText('☆☆☆☆☆', 'en')).toBe('0/5');
    expect(sanitizePdfText('★ ★ ★ ☆ ☆', 'en')).toBe('3/5');
    expect(sanitizePdfText('English★★★★☆ fluent', 'en')).toBe('English 4/5 fluent');
    expect(sanitizePdfText('Excel ⭐⭐⭐⭐✩', 'en')).toBe('Excel 4/5');
    // «★★★☆☆» и «★★★★★» не должны давать одно и то же
    expect(sanitizePdfText('★★★☆☆')).not.toBe(sanitizePdfText('★★★★★'));
  });
});

test.describe('R1-20: санитайзер PDF', () => {
  test('«₽.» не даёт двойную точку, висящий значок в конце строки убирается', () => {
    expect(sanitizePdfText('Оклад 300 000 ₽.', 'ru')).toBe('Оклад 300 000 руб.');
    expect(sanitizePdfText('300 000 ₽. Премия', 'ru')).toBe('300 000 руб. Премия');
    expect(sanitizePdfText('300 000 ₽.', 'en')).toBe('300 000 RUB.');
    expect(sanitizePdfText('• item ✓', 'en')).toBe('• item');
    expect(sanitizePdfText('item ✓\nnext ✔', 'en')).toBe('item\nnext');
  });

  test('pdfUnsupportedChars находит буквы, которые пропадут в PDF', () => {
    const resume = {
      contacts: { fullName: '王小明 Wang' },
      experience: [{ bullets: ['Тбилиси, ქართული', '900 000 ₸ ✓ ★★★☆☆ 😀 𝐁𝐨𝐥𝐝'] }],
    };
    expect(pdfUnsupportedChars(resume)).toEqual(['王', '小', '明', 'ქ', 'ა', 'რ', 'თ', 'უ']);
    expect(pdfUnsupportedChars(resume, 3)).toEqual(['王', '小', '明']);
    // заменяемые символы (валюта, значки, звёзды, эмодзи, стилизованные буквы) не считаются потерей
    expect(pdfUnsupportedChars({ a: '900 000 ₸ ✓ ★★★☆☆ 😀 𝐁𝐨𝐥𝐝 Алия әіңғүұқөһ' })).toEqual([]);
    expect(pdfUnsupportedChars({ a: 'Հայերեն' })).toEqual(['Հ', 'ա', 'յ', 'ե', 'ր', 'ն']); // уникальные
  });
});

test('R1-16: /api/export PDF — шкала «★★★☆☆» становится «3/5», строка из звёзд не пропадает', async ({ request }) => {
  const resume = {
    contacts: { fullName: 'Viktor Petrov', location: '', phone: '', email: '', links: [] },
    professionalSummary: 'Оклад 300 000 ₽.',
    experience: [],
    skills: [],
    education: [], certifications: [],
    languages: [{ language: 'English', proficiency: 'B2 ★★★☆☆' }, { language: 'Русский', proficiency: '★★★★★' }],
    missingInfo: [],
  };
  const res = await request.post('/api/export', { data: { resume, format: 'pdf', language: 'ru' } });
  expect(res.status()).toBe(200);
  const text: string = (await pdfParse(await res.body())).text;
  expect(text).toContain('B2 3/5');
  expect(text).toContain('5/5');
  expect(text).toContain('300 000 руб.');
  expect(text).not.toContain('руб..');
  expect(text).not.toContain('*****');
});
