'use client';

import { useState } from 'react';
import {
  ATTENDANCE_LABELS,
  ATTENDANCE_STATUSES,
  type AttendanceStatus,
  type LessonAttendanceDto,
} from '@crm/shared';
import { ATTENDANCE_STYLE, AttendanceBadge } from '@/components/attendance-badge';
import { api } from '@/lib/api-client';

type Students = LessonAttendanceDto['students'];

export function AttendanceForm({
  lessonId,
  lockedReason,
  initial,
}: {
  lessonId: string;
  lockedReason: string | null;
  initial: Students;
}) {
  const [saved, setSaved] = useState(initial);
  const [students, setStudents] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const changed = students.filter((s, i) => s.status && s.status !== saved[i]?.status);
  const unmarked = students.filter((s) => !s.status).length;

  function set(id: string | null, status: AttendanceStatus) {
    setMessage(null);
    setStudents((all) => all.map((s) => (id === null || s.id === id ? { ...s, status } : s)));
  }

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const marks = changed.map((s) => ({ studentId: s.id, status: s.status }));
      const result = await api<LessonAttendanceDto>(`/lessons/${lessonId}/attendance`, 'PUT', { marks });
      setSaved(result.students);
      setStudents(result.students);
      setMessage('Посещаемость сохранена');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (students.length === 0) {
    return <p className="rounded-lg border border-border bg-surface p-4 text-text-muted">В группе не было студентов в день урока.</p>;
  }

  return (
    <div className="space-y-4">
      {lockedReason ? (
        <p className="rounded-md bg-surface-muted px-3 py-2 text-text-muted">{lockedReason}</p>
      ) : (
        <button
          type="button"
          onClick={() => set(null, 'present')}
          className="h-9 rounded-md border border-border bg-surface px-4 hover:bg-surface-muted"
        >
          Все были
        </button>
      )}
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
        {students.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="font-medium">{s.fullName}</span>
            {lockedReason ? (
              s.status ? (
                <AttendanceBadge status={s.status} />
              ) : (
                <span className="text-text-muted">Нет отметки</span>
              )
            ) : (
              <fieldset className="flex flex-wrap gap-1">
                <legend className="sr-only">Отметка: {s.fullName}</legend>
                {ATTENDANCE_STATUSES.map((status) => {
                  const active = s.status === status;
                  return (
                    <label
                      key={status}
                      className={`cursor-pointer rounded-md border px-3 py-1.5 has-focus-visible:outline-2 has-focus-visible:outline-primary ${
                        active
                          ? `border-current font-medium ${ATTENDANCE_STYLE[status].className}`
                          : 'border-border hover:bg-surface-muted'
                      }`}
                    >
                      <input
                        type="radio"
                        name={s.id}
                        checked={active}
                        onChange={() => set(s.id, status)}
                        className="sr-only"
                      />
                      <span aria-hidden>{ATTENDANCE_STYLE[status].icon}</span> {ATTENDANCE_LABELS[status]}
                    </label>
                  );
                })}
              </fieldset>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
          {error}
        </p>
      )}
      {!lockedReason && (
        <p className="text-text-muted">После сохранения отметки «Не был» родителю сразу придёт сообщение в Telegram, если он подключил бота.</p>
      )}
      {!lockedReason && (
        <div className="flex items-center justify-end gap-4">
          <span role="status" className={message ? 'text-success' : 'text-text-muted'}>
            {message ?? (unmarked > 0 ? `Без отметки: ${unmarked}` : '')}
          </span>
          <button
            type="button"
            onClick={save}
            disabled={busy || changed.length === 0}
            className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60"
          >
            {busy ? 'Сохраняем…' : 'Сохранить'}
          </button>
        </div>
      )}
    </div>
  );
}
