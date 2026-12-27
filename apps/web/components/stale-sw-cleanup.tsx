'use client';

import { useEffect } from 'react';

/**
 * У CRM нет своего service worker. Если в браузере остался чужой (от сайта,
 * который раньше работал на этом же адресе), снимаем его и чистим его кеш,
 * чтобы клиенту не приходилось делать это вручную в DevTools.
 */
export function StaleServiceWorkerCleanup() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.getRegistrations().then(async (registrations) => {
      if (registrations.length === 0) return;
      await Promise.all(registrations.map((r) => r.unregister()));
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
    });
  }, []);
  return null;
}
