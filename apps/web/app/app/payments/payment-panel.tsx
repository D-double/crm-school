'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PaymentInput, type PaymentDto } from '@crm/shared';
import { api } from '@/lib/api-client';

const inputClass = 'h-9 w-full rounded-md border border-border bg-surface px-3';
const primaryButton =
  'h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60';
const plainButton = 'h-9 rounded-md border border-border bg-surface px-4 hover:bg-surface-muted disabled:opacity-60';

type StudentOption = { id: string; fullName: string };

/** Кнопка и боковая панель «Внести оплату». Если студент один, он уже выбран. */
export function PaymentButton({ students, today }: { students: StudentOption[]; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={primaryButton}>
        Внести оплату
      </button>
      {open && <PaymentPanel students={students} today={today} onClose={() => setOpen(false)} />}
    </>
  );
}

function PaymentPanel({
  students,
  today,
  onClose,
}: {
  students: StudentOption[];
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = PaymentInput.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!input.success) return setError(input.error.issues[0].message);
    setBusy(true);
    setError(null);
    try {
      await api<PaymentDto>('/payments', 'POST', input.data);
      router.refresh();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="payment-panel-title"
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-[480px] overflow-y-auto bg-surface p-6 text-text shadow-lg backdrop:bg-black/30"
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <h2 id="payment-panel-title" className="text-lg font-semibold">
            Новая оплата
          </h2>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="px-2 text-text-muted hover:text-text">
            ✕
          </button>
        </div>
        <label className="block space-y-1">
          <span className="block text-xs font-medium">Студент *</span>
          <select name="studentId" defaultValue={students.length === 1 ? students[0].id : ''} className={inputClass}>
            {students.length !== 1 && <option value="">Выберите студента</option>}
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="block text-xs font-medium">Сумма, сум *</span>
          <input name="amount" inputMode="decimal" autoComplete="off" placeholder="500 000" className={inputClass} />
        </label>
        <label className="block space-y-1">
          <span className="block text-xs font-medium">Дата оплаты *</span>
          <input type="date" name="paidAt" defaultValue={today} max={today} className={inputClass} />
        </label>
        <label className="block space-y-1">
          <span className="block text-xs font-medium">Способ *</span>
          <select name="method" defaultValue="cash" className={inputClass}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="block text-xs font-medium">Комментарий</span>
          <textarea
            name="comment"
            rows={3}
            maxLength={500}
            className="w-full rounded-md border border-border bg-surface px-3 py-2"
          />
        </label>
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
            {busy ? 'Сохраняем…' : 'Сохранить'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Начисления создаются сами; кнопка — чтобы не ждать или досчитать прошлый месяц. */
export function ChargeForm({ month }: { month: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; failed?: boolean } | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const period = String(new FormData(e.currentTarget).get('period'));
    setBusy(true);
    setResult(null);
    try {
      const { created } = await api<{ created: number }>(`/charges/run?${new URLSearchParams({ period })}`, 'POST');
      setResult({ text: created > 0 ? `Создано начислений: ${created}` : 'За этот месяц всё уже начислено' });
      router.refresh();
    } catch (err) {
      setResult({ text: (err as Error).message, failed: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <label className="space-y-1">
        <span className="block text-xs font-medium">Месяц начисления</span>
        <input
          type="month"
          name="period"
          required
          defaultValue={month}
          max={month}
          className="h-9 rounded-md border border-border bg-surface px-3"
        />
      </label>
      <button type="submit" disabled={busy} className={plainButton}>
        {busy ? 'Начисляем…' : 'Начислить за месяц'}
      </button>
      <span role="status" className={`self-center ${result?.failed ? 'text-danger' : 'text-text-muted'}`}>
        {result?.text}
      </span>
    </form>
  );
}
