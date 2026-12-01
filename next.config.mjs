/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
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
