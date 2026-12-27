'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { canOpenPage, type LoginResponse } from '@crm/shared';
import { ThemeToggle } from '@/components/theme-toggle';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Не удалось войти');
        return;
      }
      const { user, home } = data as LoginResponse;
      const next = params.get('next');
      // Возвращаем на запрошенную страницу, только если она разрешена роли
      router.replace(next && next.startsWith('/app') && canOpenPage(user.role, next.split('?')[0]) ? next : home);
      router.refresh();
    } catch {
      setError('Сервер недоступен. Попробуйте позже.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm">
      <h1 className="text-2xl font-semibold">Вход в CRM</h1>
      <label className="block space-y-1">
        <span className="text-xs font-medium">Email *</span>
        <input
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-9 w-full rounded-md border border-border px-3"
        />
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-medium">Пароль *</span>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="h-9 w-full rounded-md border border-border px-3"
        />
      </label>
      {error && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={loading}
        className="h-9 w-full rounded-md bg-primary font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60"
      >
        {loading ? 'Входим…' : 'Войти'}
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <ThemeToggle className="absolute top-4 right-4 h-8" />
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
