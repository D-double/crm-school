'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  CURRENCY,
  GroupInput,
  MIN_LESSON_MINUTES,
  ROOM_GAP_MINUTES,
  WEEKDAYS,
  checkSlotTime,
  slotsOverlap,
  type CourseDto,
  type GroupDto,
  type RoomConflict,
  type RoomDto,
  type SlotInput,
} from '@crm/shared';

export interface TeacherOption {
  id: string;
  fullName: string;
}

const inputClass = 'h-9 w-full rounded-md border border-border bg-surface px-3';
const emptySlot = (): SlotInput => ({ weekday: 1, startTime: '10:00', endTime: '11:30', roomId: '' });

export function GroupForm({
  courses,
  rooms,
  teachers,
  groups,
}: {
  courses: CourseDto[];
  rooms: RoomDto[];
  teachers: TeacherOption[];
  groups: GroupDto[];
}) {
  const router = useRouter();
  const [fields, setFields] = useState({
    name: '',
    courseId: '',
    teacherId: '',
    startDate: '',
    endDate: '',
    maxStudents: '12',
  });
  const [slots, setSlots] = useState<SlotInput[]>([emptySlot()]);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<RoomConflict[]>([]);
  const [busy, setBusy] = useState(false);

  const bind = (key: keyof typeof fields) => ({
    value: fields[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setFields((f) => ({ ...f, [key]: e.target.value })),
  });
  const setSlot = (index: number, patch: Partial<SlotInput>) =>
    setSlots((all) => all.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  /** Подсказка до отправки. Окончательную проверку делают API и база. */
  function slotProblem(slot: SlotInput): { text: string; field: 'time' | 'room' } | null {
    const timeError = slot.startTime && slot.endTime ? checkSlotTime(slot.startTime, slot.endTime) : null;
    if (timeError) return { text: timeError, field: 'time' };
    const { startDate, endDate } = fields;
    if (!slot.roomId || !startDate || !endDate) return null;
    for (const g of groups) {
      if (g.startDate > endDate || (g.endDate && g.endDate < startDate)) continue;
      const hit = g.slots.find((s) => s.roomId === slot.roomId && slotsOverlap(s, slot, ROOM_GAP_MINUTES));
      if (hit) {
        const reason = slotsOverlap(hit, slot) ? '' : `. Между группами нужен перерыв не меньше ${ROOM_GAP_MINUTES} минут`;
        return { text: `Аудитория занята: группа «${g.name}», ${hit.startTime}–${hit.endTime}${reason}`, field: 'room' };
      }
    }
    return null;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setConflicts([]);
    const parsed = GroupInput.safeParse({ ...fields, maxStudents: Number(fields.maxStudents), slots });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Проверьте поля формы');

    setBusy(true);
    try {
      const res = await fetch('/api/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Не удалось создать группу');
        setConflicts(data.conflicts ?? []);
        return;
      }
      router.push('/app/groups');
      router.refresh();
    } catch {
      setError('Сервер недоступен. Попробуйте позже.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="max-w-4xl space-y-6">
      <div className="grid gap-4 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2">
        <Field label="Название *">
          <input required maxLength={200} className={inputClass} placeholder="Например: Python-2" {...bind('name')} />
        </Field>
        <Field label="Курс *">
          <select required className={inputClass} {...bind('courseId')}>
            <option value="">Выберите курс</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.level && ` · ${c.level}`} · {Number(c.priceMonth).toLocaleString('ru-RU')} {CURRENCY}/мес
              </option>
            ))}
          </select>
        </Field>
        <Field label="Преподаватель *">
          <select required className={inputClass} {...bind('teacherId')}>
            <option value="">Выберите преподавателя</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullName}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Максимум студентов *">
          <input required type="number" min={1} max={1000} className={inputClass} {...bind('maxStudents')} />
        </Field>
        <Field label="Дата начала *">
          <input required type="date" className={inputClass} {...bind('startDate')} />
        </Field>
        <Field label="Дата окончания *">
          <input required type="date" min={fields.startDate} className={inputClass} {...bind('endDate')} />
        </Field>
      </div>

      <fieldset className="space-y-3 rounded-lg border border-border bg-surface p-4">
        <legend className="sr-only">Шаблон расписания</legend>
        <div>
          <h2 className="text-lg font-semibold">Расписание на неделю</h2>
          <p className="text-text-muted">
            По этому шаблону создадутся уроки на все даты группы. Занятие — минимум {MIN_LESSON_MINUTES} минут, перерыв между
            разными группами в одной аудитории — минимум {ROOM_GAP_MINUTES} минут.
          </p>
        </div>
        {slots.map((slot, i) => {
          const problem = slotProblem(slot);
          return (
            <div key={i} className="space-y-1">
              <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_2fr_auto]">
                <Field label="День *">
                  <select
                    className={inputClass}
                    value={slot.weekday}
                    onChange={(e) => setSlot(i, { weekday: Number(e.target.value) })}
                  >
                    {WEEKDAYS.map((d, n) => (
                      <option key={d} value={n + 1}>
                        {d}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Начало *">
                  <input
                    required
                    type="time"
                    className={inputClass}
                    value={slot.startTime}
                    onChange={(e) => setSlot(i, { startTime: e.target.value })}
                  />
                </Field>
                <Field label="Конец *">
                  <input
                    required
                    type="time"
                    className={`${inputClass} ${problem?.field === 'time' ? 'border-danger' : ''}`}
                    aria-describedby={problem?.field === 'time' ? `slot-${i}-problem` : undefined}
                    value={slot.endTime}
                    onChange={(e) => setSlot(i, { endTime: e.target.value })}
                  />
                </Field>
                <Field label="Аудитория *">
                  <select
                    required
                    className={`${inputClass} ${problem?.field === 'room' ? 'border-danger' : ''}`}
                    aria-describedby={problem?.field === 'room' ? `slot-${i}-problem` : undefined}
                    value={slot.roomId}
                    onChange={(e) => setSlot(i, { roomId: e.target.value })}
                  >
                    <option value="">Выберите аудиторию</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} · {r.capacity} мест
                      </option>
                    ))}
                  </select>
                </Field>
                <button
                  type="button"
                  disabled={slots.length === 1}
                  onClick={() => setSlots((all) => all.filter((_, n) => n !== i))}
                  className="h-9 px-2 text-danger hover:underline disabled:opacity-40"
                >
                  Убрать
                </button>
              </div>
              {problem && (
                <p id={`slot-${i}-problem`} className="text-danger">
                  {problem.text}
                </p>
              )}
            </div>
          );
        })}
        <button
          type="button"
          disabled={slots.length >= 14}
          onClick={() => setSlots((all) => [...all, emptySlot()])}
          className="text-primary hover:underline"
        >
          + Добавить занятие
        </button>
      </fieldset>

      {error && (
        <div role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
          <p>{error}</p>
          {conflicts.length > 1 && (
            <ul className="mt-1 list-inside list-disc">
              {conflicts.slice(0, 5).map((c) => (
                <li key={`${c.roomName}${c.date}${c.startTime}`}>
                  {c.date.split('-').reverse().join('.')}, {c.startTime}–{c.endTime}, ауд. {c.roomName}, «{c.groupName}»
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="flex justify-end gap-3">
        <Link href="/app/groups" className="inline-flex h-9 items-center rounded-md border border-border bg-surface px-4">
          Отмена
        </Link>
        <button
          type="submit"
          disabled={busy}
          className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover disabled:opacity-60"
        >
          {busy ? 'Создаём…' : 'Создать группу'}
        </button>
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-xs font-medium">{label}</span>
      {children}
    </label>
  );
}
