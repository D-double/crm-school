// Service worker-«уборщик». У CRM нет своего service worker. Отдаётся по всем типовым
// именам (sw.js, dev-sw.js, service-worker.js и др.) — список в next.config.ts.
// Если на этом адресе раньше работал другой сайт (например, Vite PWA) и оставил
// в браузере свой service worker, браузер при проверке обновления скачает этот файл,
// и он сам: удалит старый кеш, снимет регистрацию и перезагрузит открытые вкладки.
// Пользователю ничего чистить вручную не нужно.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.registration.unregister();
      const clients = await self.clients.matchAll({ type: 'window' });
      await Promise.all(clients.map((client) => client.navigate(client.url).catch(() => undefined)));
    })(),
  );
});
