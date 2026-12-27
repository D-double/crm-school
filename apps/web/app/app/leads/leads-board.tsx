'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  type CourseDto,
  type GroupDto,
  type LeadDto,
  type LeadStatus,
} from '@crm/shared';
import { api } from '@/lib/api-client';
import { LeadPanel } from './lead-panel';

export interface ManagerOption {
  id: string;
  fullName: string;
}

const NO_MANAGER = 'none';
const STAGE_BORDER: Record<LeadStatus, string> = {
  new: 'border-l-stage-new',
  contacted: 'border-l-stage-contacted',
  trial: 'border-l-stage-trial',
  paid: 'border-l-stage-paid',
};
/** 2027-01-05T18:00 → 05.01.2027 18:00 */
export const formatDateTime = (v: string) => `${v.slice(0, 10).split('-').reverse().join('.')} ${v.slice(11, 16)}`;

type Open = { mode: 'new' } | { mode: 'edit' | 'convert'; id: string };

export function LeadsBoard({
  initial,
  managers,
  courses,
  groups,
  defaultManagerId,
}: {
  initial: LeadDto[];
  managers: ManagerOption[];
  courses: CourseDto[];
  groups: GroupDto[];
  defaultManagerId: string;
}) {
  const router = useRouter();
  const [leads, setLeads] = useState(initial);
  const [managerId, setManagerId] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const [over, setOver] = useState<LeadStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const moving = useRef(new Set<string>());

  const visible = leads.filter((l) =>
    managerId === '' ? true : managerId === NO_MANAGER ? !l.managerId : l.managerId === managerId,
  );
  const put = (lead: LeadDto) =>
    setLeads((all) => (all.some((l) => l.id === lead.id) ? all.map((l) => (l.id === lead.id ? lead : l)) : [lead, ...all]));

  /** Карточка переезжает сразу; если API отказал — возвращается назад. */
  async function move(id: string, status: LeadStatus) {
    const lead = leads.find((l) => l.id === id);
    if (!lead || lead.status === status || moving.current.has(id)) return;
    moving.current.add(id);
    setError(null);
    put({ ...lead, status });
    try {
      put(await api<LeadDto>(`/leads/${id}/status`, 'PATCH', { status }));
    } catch (e) {
      put(lead);
      setError(`${lead.fullName}: ${(e as Error).message}`);
    } finally {
      moving.current.delete(id);
    }
  }

  const current = open && open.mode !== 'new' ? leads.find((l) => l.id === open.id) : undefined;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold">Лиды</h1>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <span className="text-xs font-medium">Менеджер</span>
            <select
              value={managerId}
              onChange={(e) => setManagerId(e.target.value)}
              className="h-9 rounded-md border border-border bg-surface px-3"
            >
              <option value="">Все</option>
              <option value={NO_MANAGER}>Без ответственного</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => setOpen({ mode: 'new' })}
            className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover"
          >
            + Добавить лида
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
          {error}
        </p>
      )}

      <div className="overflow-x-auto pb-2">
        <div className="grid min-w-[960px] grid-cols-4 gap-4">
          {LEAD_STATUSES.map((status) => {
            const column = visible.filter((l) => l.status === status);
            return (
              <section
                key={status}
                aria-label={LEAD_STATUS_LABELS[status]}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setOver(status);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(null);
                  void move(e.dataTransfer.getData('text/plain'), status);
                }}
                className={`min-h-96 rounded-lg border p-2 ${
                  over === status ? 'border-primary bg-primary-soft' : 'border-border bg-surface-muted'
                }`}
              >
                <h2 className="flex justify-between px-2 py-1 font-semibold">
                  {LEAD_STATUS_LABELS[status]}
                  <span className="font-normal text-text-muted tabular-nums">{column.length}</span>
                </h2>
                <ul className="mt-2 space-y-2">
                  {column.map((l) => (
                    <LeadCard
                      key={l.id}
                      lead={l}
                      onOpen={() => setOpen({ mode: 'edit', id: l.id })}
                      onConvert={() => setOpen({ mode: 'convert', id: l.id })}
                      onMove={(to) => void move(l.id, to)}
                    />
                  ))}
                  {column.length === 0 && <li className="px-2 py-4 text-text-muted">Лидов нет</li>}
                </ul>
              </section>
            );
          })}
        </div>
      </div>

      {open && (open.mode === 'new' || current) && (
        <LeadPanel
          key={open.mode === 'new' ? 'new' : open.id}
          lead={current}
          startWithConvert={open.mode === 'convert'}
          managers={managers}
          courses={courses}
          groups={groups}
          defaultManagerId={defaultManagerId}
          onClose={() => setOpen(null)}
          onSaved={(lead) => {
            put(lead);
            setOpen(null);
          }}
          onConverted={(studentId) => {
            if (current) put({ ...current, studentId });
            router.refresh(); // обновить свободные места в группах
          }}
        />
      )}
    </section>
  );
}

function LeadCard({
  lead: l,
  onOpen,
  onConvert,
  onMove,
}: {
  lead: LeadDto;
  onOpen: () => void;
  onConvert: () => void;
  onMove: (to: LeadStatus) => void;
}) {
  const converted = !!l.studentId;
  return (
    <li
      draggable={!converted}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', l.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className={`space-y-1 rounded-lg border border-l-4 border-border bg-surface p-3 shadow-sm ${STAGE_BORDER[l.status]} ${
        converted ? '' : 'cursor-grab active:cursor-grabbing'
      }`}
    >
      <button type="button" onClick={onOpen} className="text-left font-medium hover:text-primary hover:underline">
        {l.fullName}
      </button>
      <div className="tabular-nums">{l.phone}</div>
      <div className="text-xs text-text-muted">
        <div>{l.courseName ?? 'Курс не выбран'}</div>
        {l.source && <div>Источник: {l.source}</div>}
        <div>{l.managerName ?? 'Без ответственного'}</div>
        {(l.trialLessonAt || l.status === 'trial') && (
          <div>Пробный: {l.trialLessonAt ? formatDateTime(l.trialLessonAt) : 'дата не назначена'}</div>
        )}
      </div>
      {converted ? (
        <span className="inline-block rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
          ✓ Студент
        </span>
      ) : (
        <div className="space-y-2 pt-1">
          <select
            aria-label={`Этап: ${l.fullName}`}
            value={l.status}
            onChange={(e) => onMove(e.target.value as LeadStatus)}
            className="h-7 w-full rounded-md border border-border bg-surface px-2 text-xs"
          >
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {LEAD_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          {l.status === 'paid' && (
            <button
              type="button"
              onClick={onConvert}
              className="h-8 w-full rounded-md bg-primary font-medium text-on-primary hover:bg-primary-hover"
            >
              Сделать студентом
            </button>
          )}
        </div>
      )}
    </li>
  );
}
