import type { NextConfig } from 'next';

// Переменные окружения: локально — общий .env в корне (скрипты запускаются через dotenv-cli,
// чтобы они были видны и в proxy.ts), на Vercel — настройки проекта.

const apiUrl = process.env.API_URL || 'http://localhost:4000';

const nextConfig: NextConfig = {
  // Браузер ходит в API через тот же домен: cookie сессии не становится кросс-доменной (SPEC.md, раздел 1)
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
  },
};

export default nextConfig;
