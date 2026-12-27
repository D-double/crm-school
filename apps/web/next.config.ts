import type { NextConfig } from 'next';

// Переменные окружения: локально — общий .env в корне (скрипты запускаются через dotenv-cli,
// чтобы они были видны и в proxy.ts), на Vercel — настройки проекта.

const apiUrl = process.env.API_URL || 'http://localhost:4000';

/** Типовые имена файлов service worker у других фреймворков (dev-sw.js — Vite PWA в режиме разработки). */
const STALE_SW_FILES = ['sw.js', 'dev-sw.js', 'service-worker.js', 'serviceworker.js', 'ngsw-worker.js', 'firebase-messaging-sw.js'];

const nextConfig: NextConfig = {
  // У CRM нет своего service worker. Но на localhost:3000 (или на домене) раньше мог работать
  // другой сайт и оставить в браузере свой: Vite PWA, Create React App, Angular, Firebase.
  // Браузер сам перепроверяет файл такого service worker — по всем типовым именам отдаём
  // «уборщика» (public/sw.js): он удаляет чужой кеш, снимает регистрацию и перезагружает вкладку.
  async headers() {
    return STALE_SW_FILES.map((file) => ({
      source: `/${file}`,
      headers: [
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
      ],
    }));
  },
  async rewrites() {
    return {
      beforeFiles: STALE_SW_FILES.filter((file) => file !== 'sw.js').map((file) => ({
        source: `/${file}`,
        destination: '/sw.js',
      })),
      afterFiles: [
        // Браузер ходит в API через тот же домен: cookie сессии не становится кросс-доменной (SPEC.md, раздел 1)
        { source: '/api/:path*', destination: `${apiUrl}/api/:path*` },
      ],
      fallback: [],
    };
  },
};

export default nextConfig;
