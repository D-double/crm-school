'use client';

import { THEME_KEY } from '@/lib/theme';

/** Подпись выбирает CSS по data-theme: сервер не знает тему, а так текст верный с первого кадра. */
export function ThemeToggle({ className = 'h-8' }: { className?: string }) {
  function toggle() {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Хранилище закрыто: тема сменится только до перезагрузки
    }
  }
  return (
    <button
      type="button"
      onClick={toggle}
      title="Сменить тему"
      className={`rounded-md border border-border bg-surface px-3 whitespace-nowrap hover:bg-surface-muted ${className}`}
    >
      <span className="dark:hidden">
        <span aria-hidden>☾</span> <span className="sr-only sm:not-sr-only">Тёмная</span><span className="sr-only"> тема</span>
      </span>
      <span className="hidden dark:inline">
        <span aria-hidden>☀&#xFE0E;</span> <span className="sr-only sm:not-sr-only">Светлая</span><span className="sr-only"> тема</span>
      </span>
    </button>
  );
}
