'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ConvertLeadInput,
  LEAD_SOURCES,
  LEAD_STATUS_LABELS,
  LeadInput,
  MIN_PASSWORD_LENGTH,
  type ConvertedLeadDto,
  type CourseDto,
  type GroupDto,
  type LeadDto,
  type LeadHistoryDto,
} from '@crm/shared';
import { api } from '@/lib/api-client';
import { formatDateTime, type ManagerOption } from './leads-board';

const inputClass = 'h-9 w-full rounded-md border border-border bg-surface px-3';
const primaryButton =
  'h-9 rounded-md bg-primary px-4 font-medium text-white hover:bg-primary-hover disabled:opacity-60';
const plainButton = 'h-9 rounded-md border border-border bg-surface px-4 hover:bg-surface-muted';

/** Боковая панель: карточка лида с историей или форма «Сделать студентом». */
export function LeadPanel({
  lead,
  startWithConvert,
  managers,
  courses,
  groups,
  defaultManagerId,
  onClose,
  onSaved,
  onConverted,
}: {
  lead?: LeadDto;
  startWithConvert: boolean;
  managers: ManagerOption[];
  courses: CourseDto[];
  groups: GroupDto[];
  defaultManagerId: string;
  onClose: () => void;
  onSaved: (lead: LeadDto) => void;
  onConverted: (studentId: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="lead-panel-title"
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-[480px] overflow-y-auto bg-surface p-6 text-text shadow-lg backdrop:bg-black/30"
    >
      <div className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="lead-panel-title" className="text-lg font-semibold">
            {!lead ? 'Новый лид' : startWithConvert ? `Сделать студентом: ${lead.fullName}` : lead.fullName}
          </h2>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="px-2 text-text-muted hover:text-text">
            ✕
          </button>
        </div>
        {lead && startWithConvert ? (
          <ConvertForm lead={lead} groups={groups} onClose={onClose} onConverted={onConverted} />
        ) : (
          <LeadForm
            lead={lead}
            managers={managers}
            courses={courses}
            defaultManagerId={defaultManagerId}
            onClose={onClose}
            onSaved={onSaved}
          />
        )}
        {lead && !startWithConvert && <History leadId={lead.id} />}
      </div>
    </dialog>
  );
}

function LeadForm({
  lead,
  managers,
  courses,
  defaultManagerId,
  onClose,
  onSaved,
}: {
  lead?: LeadDto;
  managers: ManagerOption[];
  courses: CourseDto[];
  defaultManagerId: string;
  onClose: () => void;
  onSaved: (lead: LeadDto) => void;
}) {
  const [fields, setFields] = useState({
    fullName: lead?.fullName ?? '',
    phone: lead?.phone ?? '',
    source: lead?.source ?? '',
    courseId: lead?.courseId ?? '',
    managerId: lead ? (lead.managerId ?? '') : defaultManagerId,
    trialLessonAt: lead?.trialLessonAt ?? '',
    comment: lead?.comment ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bind = (key: keyof typeof fields) => ({
    value: fields[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setFields((f) => ({ ...f, [key]: e.target.value })),
  });

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = LeadInput.safeParse(fields);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Проверьте поля формы');
    setError(null);
    setBusy(true);
    try {
      onSaved(await api<LeadDto>(lead ? `/leads/${lead.id}` : '/leads', lead ? 'PATCH' : 'POST', parsed.data));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  // Закрытый курс и отключённый менеджер остаются в списке, если уже выбраны у лида
  const showCourse = lead?.courseId && !courses.some((c) => c.id === lead.courseId);
  const showManager = lead?.managerId && !managers.some((m) => m.id === lead.managerId);

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label="Имя *">
        <input required maxLength={200} className={inputClass} {...bind('fullName')} />
      </Field>
      <Field label="Телефон *">
        <input required type="tel" placeholder="+998 90 123-45-67" className={inputClass} {...bind('phone')} />
      </Field>
      <Field label="Источник">
        <input list="lead-sources" maxLength={100} className={inputClass} {...bind('source')} />
        <datalist id="lead-sources">
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </Field>
      <Field label="Интересующий курс">
        <select className={inputClass} {...bind('courseId')}>
          <option value="">Не выбран</option>
          {showCourse && <option value={lead.courseId!}>{lead.courseName} (закрыт)</option>}
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Ответственный менеджер">
        <select className={inputClass} {...bind('managerId')}>
          <option value="">Не назначен</option>
          {showManager && <option value={lead.managerId!}>{lead.managerName} (отключён)</option>}
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.fullName}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Дата пробного урока">
        <input type="datetime-local" className={inputClass} {...bind('trialLessonAt')} />
      </Field>
      <Field label="Комментарий">
        <textarea
          rows={3}
          maxLength={5000}
          className="w-full rounded-md border border-border bg-surface px-3 py-2"
          {...bind('comment')}
        />
      </Field>
      <ErrorText text={error} />
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onClose} className={plainButton}>
          Отмена
        </button>
        <button type="submit" disabled={busy} className={primaryButton}>
          {busy ? 'Сохраняем…' : 'Сохранить'}
        </button>
      </div>
    </form>
  );
}

function ConvertForm({
  lead,
  groups,
  onClose,
  onConverted,
}: {
  lead: LeadDto;
  groups: GroupDto[];
  onClose: () => void;
  onConverted: (studentId: string) => void;
}) {
  const [groupId, setGroupId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState(generatePassword);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ConvertedLeadDto | null>(null);

  // Группы курса, который интересует лида, — первыми
  const sorted = [...groups].sort(
    (a, b) => Number(b.courseId === lead.courseId) - Number(a.courseId === lead.courseId) || a.name.localeCompare(b.name),
  );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = ConvertLeadInput.safeParse({ groupId, email, password });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Проверьте поля формы');
    setError(null);
    setBusy(true);
    try {
      const result = await api<ConvertedLeadDto>(`/leads/${lead.id}/convert`, 'POST', parsed.data);
      setDone(result);
      onConverted(result.studentId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="space-y-4">
        <p className="rounded-md bg-success-soft px-3 py-2 text-success">
          {lead.fullName} — студент группы «{done.groupName}».
        </p>
        <dl className="space-y-2">
          <div>
            <dt className="text-xs text-text-muted">Логин</dt>
            <dd className="font-medium">{done.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-text-muted">Пароль</dt>
            <dd className="font-mono font-medium">{password}</dd>
          </div>
        </dl>
        <p className="text-text-muted">
          Передайте эти данные студенту. Пароль хранится только в зашифрованном виде, после закрытия посмотреть его будет
          нельзя.
        </p>
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={primaryButton}>
            Готово
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <p className="text-text-muted">Создадим студента, его учётную запись и зачислим в группу с сегодняшнего дня.</p>
      <Field label="Группа *">
        <select required value={groupId} onChange={(e) => setGroupId(e.target.value)} className={inputClass}>
          <option value="">Выберите группу</option>
          {sorted.map((g) => {
            const full = g.students.length >= g.maxStudents;
            return (
              <option key={g.id} value={g.id} disabled={full}>
                {g.name} · {g.courseName} · {full ? 'мест нет' : `занято ${g.students.length} из ${g.maxStudents}`}
              </option>
            );
          })}
        </select>
      </Field>
      <Field label="Email для входа *">
        <input
          required
          type="email"
          maxLength={200}
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
        />
      </Field>
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Field label="Пароль *">
            <input
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={200}
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${inputClass} font-mono`}
            />
          </Field>
        </div>
        <button type="button" onClick={() => setPassword(generatePassword())} className={plainButton}>
          Другой
        </button>
      </div>
      <ErrorText text={error} />
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onClose} className={plainButton}>
          Отмена
        </button>
        <button type="submit" disabled={busy} className={primaryButton}>
          {busy ? 'Создаём…' : 'Сделать студентом'}
        </button>
      </div>
    </form>
  );
}

function History({ leadId }: { leadId: string }) {
  const [rows, setRows] = useState<LeadHistoryDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api<LeadHistoryDto[]>(`/leads/${leadId}/history`).then(
      (r) => active && setRows(r),
      (e: Error) => active && setError(e.message),
    );
    return () => {
      active = false;
    };
  }, [leadId]);

  return (
    <section className="space-y-2 border-t border-border pt-4">
      <h3 className="font-semibold">История этапов</h3>
      <ErrorText text={error} />
      {!rows && !error && <p className="text-text-muted">Загружаем…</p>}
      <ol className="space-y-2">
        {rows?.map((h) => (
          <li key={h.id}>
            <div>
              {h.fromStatus ? `${LEAD_STATUS_LABELS[h.fromStatus]} → ` : 'Создан: '}
              {LEAD_STATUS_LABELS[h.toStatus]}
            </div>
            <div className="text-xs text-text-muted tabular-nums">
              {formatDateTime(h.changedAt)} · {h.changedBy ?? 'пользователь удалён'}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Случайный пароль без похожих символов (0/O, 1/l/I). */
function generatePassword(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint32Array(12)), (n) => alphabet[n % alphabet.length]).join('');
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-xs font-medium">{label}</span>
      {children}
    </label>
  );
}

function ErrorText({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
      {text}
    </p>
  );
}
