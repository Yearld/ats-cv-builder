import { defineConfig, devices } from '@playwright/test';

// E2E-тесты идут против dev-сервера в режиме заглушек LLM (LLM_MOCK=1): без ключа API и без расходов.
const PORT = Number(process.env.E2E_PORT ?? 3100);
// Без UTF-8-локали Chromium не может сохранить файл с кириллическим именем и называет его «download».
const browserEnv = { ...process.env, LANG: process.env.LANG || 'C.UTF-8' } as Record<string, string>;
const launchOptions = {
  ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  env: browserEnv,
};

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, trace: 'off', launchOptions },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
    { name: 'mobile', use: { ...devices['Pixel 7'], launchOptions } },
  ],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 120_000,
    // Своя папка dev-сервера (.next-e2e): тестовый сервер не мешает основному dev-серверу с его .next.
    // E2E_DIST_DIR=.next-<имя> — другая папка (например, для QA параллельно с тестами). Отслеживаемый
    // tsconfig.json при этом не меняется: next.config.mjs даёт такому серверу свой tsconfig.next-<имя>.json (R3-08).
    env: { LLM_MOCK: '1', LLM_MOCK_DELAY_MS: '200', NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? '.next-e2e' },
  },
});
