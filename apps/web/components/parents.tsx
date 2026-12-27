'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ParentDto, StudentParentsDto } from '@crm/shared';
import { api } from '@/lib/api-client';

const inputClass = 'h-9 rounded-md border border-border bg-surface px-3';

/** Родители студента и коды привязки к Telegram-боту. */
export function Parents({ studentId, parents, botName }: StudentParentsDto & { studentId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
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

  function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      await api(`/students/${studentId}/parents`, 'POST', { fullName: data.get('fullName'), phone: data.get('phone') });
      form.reset();
    });
  }

  function renew(p: ParentDto) {
    if (p.linkCode && !confirm('Выдать новый код? Прежний перестанет работать.')) return;
    void run(() => api(`/parents/${p.id}/link-code`, 'POST'));
  }

  function remove(p: ParentDto) {
    const loses = p.linked ? ' Бот перестанет показывать этому человеку данные студента.' : '';
    if (confirm(`Удалить родителя «${p.fullName}»?${loses}`)) void run(() => api(`/parents/${p.id}`, 'DELETE'));
  }

  async function copy(p: ParentDto) {
    const bot = botName ? `Откройте бота https://t.me/${botName} и отправьте ему` : 'Отправьте боту учебного центра';
    try {
      await navigator.clipboard.writeText(`${bot}: /start ${p.linkCode}`);
      setCopied(p.id);
    } catch {
      setError('Браузер не дал скопировать. Выделите код и скопируйте вручную.');
    }
  }

  return (
    <div className="space-y-2">
      <h2 className="text-lg font-semibold">Родители</h2>
      <p className="text-text-muted">
        Родитель отправляет код боту{botName && <> <a href={`https://t.me/${botName}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">@{botName}</a></>} и
        видит расписание, долг и пропуски только этого студента. Код срабатывает один раз.
      </p>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full">
          <thead className="bg-surface-muted text-left text-xs text-text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Родитель</th>
              <th className="px-4 py-2 font-medium">Телефон</th>
              <th className="px-4 py-2 font-medium">Telegram</th>
              <th className="px-4 py-2 font-medium">Код привязки</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {parents.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-text-muted">Родителей пока нет. Добавьте первого ниже.</td>
              </tr>
            )}
            {parents.map((p) => (
              <tr key={p.id} className="h-11 border-t border-border">
                <td className="px-4">{p.fullName}</td>
                <td className="px-4 whitespace-nowrap tabular-nums">{p.phone ?? '—'}</td>
                <td className="px-4">
                  {p.linked ? <span className="text-success">Привязан</span> : <span className="text-text-muted">Не привязан</span>}
                </td>
                <td className="space-x-3 px-4 whitespace-nowrap">
                  {p.linkCode ? (
                    <>
                      <code className="rounded-md bg-surface-muted px-2 py-1">/start {p.linkCode}</code>
                      <button type="button" onClick={() => copy(p)} className="text-primary hover:underline">
                        {copied === p.id ? 'Скопировано' : 'Скопировать'}
                      </button>
                    </>
                  ) : (
                    <span className="text-text-muted">{p.linked ? 'Использован' : '—'}</span>
                  )}
                </td>
                <td className="space-x-3 px-4 text-right whitespace-nowrap">
                  <button type="button" disabled={busy} onClick={() => renew(p)} className="text-primary hover:underline disabled:opacity-50">Новый код</button>
                  <button type="button" disabled={busy} onClick={() => remove(p)} className="text-danger hover:underline disabled:opacity-50">Удалить</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form onSubmit={add} className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <label className="space-y-1">
          <span className="block text-xs font-medium">Имя родителя *</span>
          <input name="fullName" required maxLength={200} className={`${inputClass} w-64`} />
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium">Телефон</span>
          <input name="phone" type="tel" placeholder="+998 90 000-00-00" className={`${inputClass} w-52`} />
        </label>
        <button type="submit" disabled={busy} className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60">
          Добавить и выдать код
        </button>
      </form>
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">{error}</p>}
    </div>
  );
}
