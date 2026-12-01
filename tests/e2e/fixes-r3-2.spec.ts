// Регрессионные тесты круга 3, попытка 2 (docs/agent-loop/registry.md: R3-06, R3-07, R3-08).
// R2-12 (перенос контактов в 3-ю и следующие вакансии, приоритет текста резюме) — в fixes-r3.spec.ts.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { t } from '../../lib/i18n';

const fx = (...p: string[]) => path.resolve('tests/fixtures', ...p);
const vacancy = (id: string) => fs.readFileSync(fx('vacancies', `${id}.txt`), 'utf8');

test('R3-06: заголовок пункта доверия не обещает «всё новое на виду»', () => {
  for (const l of ['en', 'es', 'fr', 'ru'] as const) {
    expect(t[l].trustTitles[0]).not.toMatch(/всё новое|everything new|todo lo nuevo|tout ce qui est nouveau/i);
    // обещание — ровно то, что делает код: подсвечиваются новые слова, и сказано где
    expect(t[l].trustTitles[0]).toMatch(/слова|words|palabras|mots/i);
    expect(t[l].trustLines[0]).toMatch(/→/);
  }
});

/** Относительная яркость по WCAG 2.x. */
function luminance([r, g, b]: number[]): number {
  const c = [r, g, b].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

test('R3-07: ещё не начатые этапы на экране ожидания — контраст не ниже 4.5:1', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('lang', 'ru');
    localStorage.setItem('tutorialSeen', '1');
  });
  await page.reload();
  await page.getByRole('button', { name: t.ru.pasteText }).click();
  await page.getByTestId('resume-text').fill(fs.readFileSync(fx('resumes', 'aliya-young.txt'), 'utf8'));
  await page.getByTestId('job-description').fill(vacancy('young-smm-junior'));
  await page.route('**/api/optimize', async route => {
    await new Promise(r => setTimeout(r, 3000));
    await route.continue();
  });
  await page.getByTestId('optimize-submit').click();
  const pending = page.locator('[data-testid="optimize-stage"][data-state="pending"]').last();
  await expect(pending).toBeVisible();
  const colors = await pending.evaluate(el => {
    const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    let bg = el as HTMLElement | null;
    while (bg && parse(getComputedStyle(bg).backgroundColor)[3] === 0) bg = bg.parentElement;
    return { fg: parse(getComputedStyle(el).color), bg: parse(getComputedStyle(bg ?? document.body).backgroundColor) };
  });
  // цвет текста непрозрачный (без /70), иначе контраст считается по смешанному цвету
  expect(colors.fg[3] ?? 1).toBe(1);
  const [l1, l2] = [luminance(colors.fg), luminance(colors.bg)].sort((a, b) => b - a);
  expect((l1 + 0.05) / (l2 + 0.05)).toBeGreaterThanOrEqual(4.5);
  await page.waitForURL(/\/result/, { timeout: 15_000 });
});

test('R3-08: NEXT_DIST_DIR — только для next dev и со своим tsconfig, tsconfig.json не трогается', async () => {
  const tsconfigBefore = fs.readFileSync('tsconfig.json', 'utf8');
  const { default: config } = await import('../../next.config.mjs');
  const { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } = await import('next/constants.js');
  const prev = process.env.NEXT_DIST_DIR;
  const generated = path.resolve('tsconfig.next-unit-r308.json');
  try {
    delete process.env.NEXT_DIST_DIR;
    // обычная сборка и обычный dev — как раньше: .next и tsconfig.json
    expect(config(PHASE_PRODUCTION_BUILD).distDir).toBeUndefined();
    expect(config(PHASE_DEVELOPMENT_SERVER).distDir).toBeUndefined();
    expect(config(PHASE_DEVELOPMENT_SERVER).typescript).toBeUndefined();

    process.env.NEXT_DIST_DIR = '.next-unit-r308';
    // next build + output: export: distDir был бы папкой экспорта — переменная не применяется
    expect(config(PHASE_PRODUCTION_BUILD).output).toBe('export');
    expect(config(PHASE_PRODUCTION_BUILD).distDir).toBeUndefined();
    // next dev: своя папка и свой tsconfig, в котором уже есть типы этой папки — next dev ничего не дописывает
    const dev = config(PHASE_DEVELOPMENT_SERVER);
    expect(dev.distDir).toBe('.next-unit-r308');
    expect(dev.typescript?.tsconfigPath).toBe('tsconfig.next-unit-r308.json');
    const own = JSON.parse(fs.readFileSync(generated, 'utf8'));
    expect(own.extends).toBe('./tsconfig.json');
    expect(own.include).toContain('.next-unit-r308/types/**/*.ts');
    // файл не попадёт в git
    expect(fs.readFileSync('.gitignore', 'utf8')).toContain('/tsconfig.next-*.json');
  } finally {
    if (prev === undefined) delete process.env.NEXT_DIST_DIR;
    else process.env.NEXT_DIST_DIR = prev;
    fs.rmSync(generated, { force: true });
  }
  expect(fs.readFileSync('tsconfig.json', 'utf8')).toBe(tsconfigBefore);
});
