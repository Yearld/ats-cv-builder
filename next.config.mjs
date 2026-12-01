import fs from 'node:fs';
import path from 'node:path';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/**
 * Отдельная папка для dev-сервера по переменной окружения NEXT_DIST_DIR (e2e-тесты и QA: playwright.config.ts),
 * чтобы второй `next dev` не перезаписывал .next основного dev-сервера.
 *
 * R3-08:
 * - Только для `next dev`. При `next build` с `output: 'export'` distDir — это папка статического экспорта,
 *   а сама сборка всё равно идёт в .next, поэтому для сборки переменная не применяется (Vercel и обычная
 *   сборка её не задают).
 * - `next dev` дописывает `<distDir>/types/**\/*.ts` в include своего tsconfig. Чтобы отслеживаемый
 *   tsconfig.json не менялся при любой папке, dev-сервер с NEXT_DIST_DIR берёт свой tsconfig
 *   (`tsconfig.<папка>.json`, наследует tsconfig.json, не коммитится — см. .gitignore).
 */
function devDistDirConfig() {
  const dir = process.env.NEXT_DIST_DIR;
  if (!dir) return {};
  const tsconfigPath = `tsconfig.${path.basename(dir).replace(/^\.+/, '') || 'dist'}.json`;
  const content = JSON.stringify({
    extends: './tsconfig.json',
    include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', `${dir}/types/**/*.ts`],
    exclude: ['node_modules'],
  }, null, 2) + '\n';
  const file = path.resolve(tsconfigPath);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) fs.writeFileSync(file, content);
  return { distDir: dir, typescript: { tsconfigPath } };
}

/** @type {(phase: string) => import('next').NextConfig} */
const nextConfig = (phase) => ({
  output: 'export',
  ...(phase === PHASE_DEVELOPMENT_SERVER ? devDistDirConfig() : {}),
  experimental: {
    serverComponentsExternalPackages: ['pdf-parse', 'mammoth', '@react-pdf/renderer'],
    // Шрифты с кириллицей для экспорта PDF читаются с диска (lib/pdf.tsx): включить их в serverless-функцию.
    outputFileTracingIncludes: {
      '/api/export': ['./lib/fonts/**/*'],
    },
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals = [...(config.externals || []), 'canvas'];
    }
    return config;
  },
});

export default nextConfig;
