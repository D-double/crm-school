'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

export const inputClass = 'h-9 w-full rounded-md border border-border bg-surface px-3';
export const primaryButton =
  'h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60';
export const plainButton = 'h-9 rounded-md border border-border bg-surface px-4 hover:bg-surface-muted';

/** Боковая панель справочников: заголовок, содержимое, закрытие по Esc и крестику. */
export function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="side-panel-title"
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-[480px] overflow-y-auto bg-surface p-6 text-text shadow-lg backdrop:bg-black/30"
    >
      <div className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="side-panel-title" className="text-lg font-semibold">
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="px-2 text-text-muted hover:text-text">
            ✕
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Форма панели: блокирует кнопку на время запроса и показывает ошибку API. onSubmit получает поля формы. */
export function PanelForm({
  submitLabel = 'Сохранить',
  onSubmit,
  onClose,
  children,
}: {
  submitLabel?: string;
  onSubmit: (data: FormData) => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setError(null);
    setBusy(true);
    try {
      await onSubmit(data);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {children}
      {error && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onClose} className={plainButton}>
          Отмена
        </button>
        <button type="submit" disabled={busy} className={primaryButton}>
          {busy ? 'Сохраняем…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-xs font-medium">{label}</span>
      {children}
    </label>
  );
}

export function ActiveField({ label, defaultChecked }: { label: string; defaultChecked: boolean }) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" name="isActive" defaultChecked={defaultChecked} className="size-4" />
      {label}
    </label>
  );
}

export function ActiveBadge({ active, on, off }: { active: boolean; on: string; off: string }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${
        active ? 'bg-success-soft text-success' : 'bg-surface-muted text-text-muted'
      }`}
    >
      {active ? on : off}
    </span>
  );
}
