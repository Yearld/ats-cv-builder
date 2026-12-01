/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  // Отдельная папка сборки по переменной окружения (e2e-тесты: playwright.config.ts), чтобы тестовый
  // dev-сервер не перезаписывал .next основного dev-сервера. По умолчанию — обычная .next.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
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
};

export default nextConfig;
