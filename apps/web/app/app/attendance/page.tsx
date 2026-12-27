import Link from 'next/link';
import type { AttendanceReportDto, GroupDto } from '@crm/shared';
import { AttendanceBadge, percentText } from '@/components/attendance-badge';
import { apiServerFetch } from '@/lib/api-server';
import { addDays, formatDate, today } from '@/lib/week';

type Search = Record<'groupId' | 'from' | 'to', string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : '');
const inputClass = 'h-9 rounded-md border border-border bg-surface px-3';
const cardClass = 'overflow-x-auto rounded-lg border border-border bg-surface';
const headClass = 'bg-surface-muted text-left text-xs text-text-muted';

export default async function AttendanceReportPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const groupsRes = await apiServerFetch('/groups');
  if (!groupsRes.ok) throw new Error(`API групп: ${groupsRes.status}`);
  const groups: GroupDto[] = await groupsRes.json();

  const groupId = one(params.groupId) || groups[0]?.id || '';
  const to = one(params.to) || today();
  const from = one(params.from) || addDays(today(), -29);

  let report: AttendanceReportDto | null = null;
  let error: string | null = null;
  if (groupId) {
    const res = await apiServerFetch(
      `/groups/${encodeURIComponent(groupId)}/attendance?${new URLSearchParams({ from, to })}`,
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok) report = data;
    else error = data.message || 'Не удалось построить отчёт';
  }

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Посещаемость по группе</h1>
      <form className="flex flex-wrap items-end gap-3">
        <label className="space-y-1">
          <span className="block text-xs font-medium">Группа</span>
          <select key={groupId} name="groupId" defaultValue={groupId} className={inputClass}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium">С</span>
          <input key={from} type="date" name="from" required defaultValue={from} className={inputClass} />
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium">По</span>
          <input key={to} type="date" name="to" required defaultValue={to} className={inputClass} />
        </label>
        <button type="submit" className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover">
          Показать
        </button>
      </form>

      {groups.length === 0 && <p className="text-text-muted">Групп пока нет.</p>}
      {error && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
          {error}
        </p>
      )}
      {report && <Report report={report} />}
    </section>
  );
}

function Report({ report: r }: { report: AttendanceReportDto }) {
  return (
    <>
      <div className="rounded-lg border border-border bg-surface p-4">
        <div className="text-xs text-text-muted">
          Посещаемость группы {r.groupName}, {formatDate(r.from)} – {formatDate(r.to)}
        </div>
        <div className="text-[28px] leading-9 font-semibold tabular-nums">{percentText(r.percent)}</div>
        <div className="text-text-muted">
          Прошло уроков: {r.lessonsHeld}, с отметками: {r.lessonsMarked}. Считаются только отмеченные уроки; опоздание —
          посещение, уважительная причина — пропуск.
        </div>
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-semibold">Студенты</h2>
        <div className={cardClass}>
          <table className="w-full">
            <thead className={headClass}>
              <tr>
                <th className="px-4 py-2 font-medium">Студент</th>
                {['Был', 'Опоздал', 'Не был', 'Уважительная', 'Посещаемость'].map((h) => (
                  <th key={h} className="px-4 py-2 text-right font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {r.students.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-text-muted">
                    В группе нет студентов.
                  </td>
                </tr>
              )}
              {r.students.map((s) => (
                <tr key={s.id} className="h-11 border-t border-border">
                  <td className="px-4 font-medium">{s.fullName}</td>
                  <td className="px-4 text-right">{s.counts.present}</td>
                  <td className="px-4 text-right">{s.counts.late}</td>
                  <td className="px-4 text-right">{s.counts.absent}</td>
                  <td className="px-4 text-right">{s.counts.excused}</td>
                  <td className="px-4 text-right font-medium">{percentText(s.percent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-semibold">Пропуски: {r.absences.length}</h2>
        <div className={cardClass}>
          <table className="w-full">
            <thead className={headClass}>
              <tr>
                <th className="px-4 py-2 font-medium">Урок</th>
                <th className="px-4 py-2 font-medium">Студент</th>
                <th className="px-4 py-2 font-medium">Причина</th>
              </tr>
            </thead>
            <tbody>
              {r.absences.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-text-muted">
                    Пропусков за период нет.
                  </td>
                </tr>
              )}
              {r.absences.map((a) => (
                <tr key={`${a.lessonId}${a.studentId}`} className="h-11 border-t border-border">
                  <td className="px-4 tabular-nums">
                    <Link href={`/app/lessons/${a.lessonId}`} className="text-primary hover:underline">
                      {formatDate(a.date)} {a.startTime}
                    </Link>
                  </td>
                  <td className="px-4">{a.fullName}</td>
                  <td className="px-4">
                    <AttendanceBadge status={a.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
