'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { CourseDto, DocumentDto, UploadedDocumentDto } from '@crm/shared';
import { api } from '@/lib/api-client';

export function DocumentsClient({ initial, courses }: { initial: DocumentDto[]; courses: CourseDto[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [indexing, setIndexing] = useState<string | null>(null);

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const form = e.currentTarget;
    try {
      const res = await fetch('/api/documents', { method: 'POST', body: new FormData(form) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.message || 'Не удалось загрузить файл');
      if ((data as UploadedDocumentDto).warning) setError(data.warning);
      form.reset();
      router.refresh();
    } catch {
      setError('Сервер недоступен. Попробуйте позже.');
    } finally {
      setBusy(false);
    }
  }

  async function reindex(id: string) {
    setError(null);
    setIndexing(id);
    try {
      const { warning } = await api<UploadedDocumentDto>(`/documents/${id}/index`, 'POST');
      if (warning) setError(warning);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setIndexing(null);
    }
  }

  async function download(id: string) {
    const res = await fetch(`/api/documents/${id}/download`);
    const data = await res.json();
    if (res.ok) window.location.href = data.url;
    else setError(data.message || 'Не удалось получить ссылку');
  }

  async function remove(id: string) {
    if (!confirm('Удалить документ и файл? Это нельзя отменить.')) return;
    const res = await fetch(`/api/documents/${id}`, { method: 'DELETE' });
    if (!res.ok) setError('Не удалось удалить документ');
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <form onSubmit={upload} className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <label className="space-y-1">
          <span className="block text-xs font-medium">Название</span>
          <input name="title" className="h-9 w-64 rounded-md border border-border px-3" placeholder="Например: Python для начинающих" />
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium">Курс</span>
          <select name="courseId" className="h-9 w-56 rounded-md border border-border bg-surface px-3">
            <option value="">Общий документ</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium">Файл (.pdf, .docx, .txt, .md) *</span>
          <input name="file" type="file" required accept=".pdf,.docx,.txt,.md" className="block" />
        </label>
        <button type="submit" disabled={busy} className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60">
          {busy ? 'Загружаем и индексируем…' : 'Загрузить'}
        </button>
      </form>
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">{error}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full">
          <thead className="bg-surface-muted text-left text-xs text-text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Название</th>
              <th className="px-4 py-2 font-medium">Курс</th>
              <th className="px-4 py-2 text-right font-medium">Фрагментов</th>
              <th className="px-4 py-2 font-medium">Загружен</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {initial.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-text-muted">Документов пока нет. Загрузите первый файл выше.</td>
              </tr>
            )}
            {initial.map((d) => (
              <tr key={d.id} className="h-11 border-t border-border hover:bg-surface-muted">
                <td className="px-4">{d.title}</td>
                <td className="px-4">{d.courseName ?? <span className="text-text-muted">Общий</span>}</td>
                <td className="px-4 text-right tabular-nums">
                  {d.chunks || <span className="text-warning">0 — чат его не видит</span>}
                </td>
                <td className="px-4 tabular-nums">{new Date(d.createdAt).toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' })}</td>
                <td className="space-x-3 px-4 text-right whitespace-nowrap">
                  <button
                    type="button"
                    disabled={indexing !== null}
                    onClick={() => reindex(d.id)}
                    className="text-primary hover:underline disabled:opacity-50"
                  >
                    {indexing === d.id ? 'Индексируем…' : 'Проиндексировать'}
                  </button>
                  <button type="button" onClick={() => download(d.id)} className="text-primary hover:underline">Скачать</button>
                  <button type="button" onClick={() => remove(d.id)} className="text-danger hover:underline">Удалить</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
