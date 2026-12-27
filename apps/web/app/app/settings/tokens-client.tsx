'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ROLE_LABELS, TOKEN_LIFETIMES, type CreatedTokenDto, type SessionUser, type TokenDto } from '@crm/shared';
import { api } from '@/lib/api-client';

const when = (iso: string) =>
  new Date(iso).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', dateStyle: 'short', timeStyle: 'short' });
const field = 'h-9 rounded-md border border-border bg-surface px-3';

export function TokensClient({ tokens, owners, url }: { tokens: TokenDto[]; owners: SessionUser[]; url: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedTokenDto | null>(null);
  const [copied, setCopied] = useState(false);

  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      setCreated(null);
      setCopied(false);
      setCreated(
        await api<CreatedTokenDto>('/tokens', 'POST', {
          name: data.get('name'),
          userId: data.get('userId'),
          days: Number(data.get('days')),
        }),
      );
      form.reset();
    });
  }

  function revoke(t: TokenDto) {
    if (!confirm(`Отозвать токен «${t.name}»? Claude с этим токеном сразу потеряет доступ. Вернуть токен нельзя.`)) return;
    void run(async () => {
      await api(`/tokens/${t.id}`, 'DELETE');
      if (created?.id === t.id) setCreated(null);
    });
  }

  async function copy(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      setError('Браузер не дал скопировать. Выделите токен и скопируйте вручную.');
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={create} className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <label className="space-y-1">
          <span className="block text-xs font-medium">Название *</span>
          <input name="name" required maxLength={100} className={`${field} w-64`} placeholder="Например: Claude на ноутбуке" />
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium">Владелец *</span>
          <select name="userId" required defaultValue="" className={`${field} w-72`}>
            <option value="" disabled>Чьи права получит Claude</option>
            {owners.map((u) => (
              <option key={u.id} value={u.id}>{u.fullName} — {ROLE_LABELS[u.role]}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium">Действует</span>
          <select name="days" defaultValue={90} className={field}>
            {TOKEN_LIFETIMES.map((d) => <option key={d} value={d}>{d} дней</option>)}
          </select>
        </label>
        <button type="submit" disabled={busy} className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60">
          Создать токен
        </button>
      </form>
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">{error}</p>}
      {created && (
        <div role="status" className="space-y-2 rounded-lg border border-primary bg-surface p-4">
          <p className="font-medium">Скопируйте токен сейчас: больше он не покажется.</p>
          <div className="flex flex-wrap items-center gap-3">
            <code data-testid="new-token" className="rounded-md bg-surface-muted px-3 py-2 break-all">{created.token}</code>
            <button type="button" onClick={() => copy(created.token)} className="text-primary hover:underline">
              {copied ? 'Скопировано' : 'Скопировать'}
            </button>
            <button type="button" onClick={() => setCreated(null)} className="text-text-muted hover:underline">Скрыть</button>
          </div>
          <p className="text-text-muted">Команда для Claude Code (вместо ВАШ_ТОКЕН вставьте токен):</p>
          <code className="block rounded-md bg-surface-muted px-3 py-2 break-all">
            claude mcp add --transport http crm-school {url} --header &quot;Authorization: Bearer ВАШ_ТОКЕН&quot;
          </code>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full">
          <thead className="bg-surface-muted text-left text-xs text-text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Название</th>
              <th className="px-4 py-2 font-medium">Владелец</th>
              <th className="px-4 py-2 font-medium">Действует до</th>
              <th className="px-4 py-2 font-medium">Использовался</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {tokens.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-text-muted">Токенов пока нет. Создайте первый выше.</td>
              </tr>
            )}
            {tokens.map((t) => (
              <tr key={t.id} className="h-11 border-t border-border hover:bg-surface-muted">
                <td className="px-4">{t.name}</td>
                <td className="px-4">
                  {t.ownerName} <span className="text-text-muted">— {ROLE_LABELS[t.ownerRole]}</span>
                  {!t.ownerActive && <span className="text-danger"> (заблокирован)</span>}
                </td>
                <td className="px-4 tabular-nums">
                  {!t.expiresAt ? 'Без срока' : new Date(t.expiresAt) <= new Date() ? <span className="text-danger">Истёк</span> : when(t.expiresAt)}
                </td>
                <td className="px-4 tabular-nums">{t.lastUsedAt ? when(t.lastUsedAt) : <span className="text-text-muted">Ещё нет</span>}</td>
                <td className="px-4 text-right">
                  <button type="button" disabled={busy} onClick={() => revoke(t)} className="text-danger hover:underline disabled:opacity-50">Отозвать</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
