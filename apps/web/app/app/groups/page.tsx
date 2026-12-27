import Link from 'next/link';
import { GROUP_STATUS_LABELS, canOpenPage, weekdayLabel, type GroupDto } from '@crm/shared';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import { formatDate } from '@/lib/week';

const STATUS_CLASS = {
  planned: 'bg-primary-soft text-primary-hover',
  active: 'bg-success-soft text-success',
  finished: 'bg-surface-muted text-text-muted',
};

export default async function GroupsPage() {
  const [user, res] = await Promise.all([getCurrentUser(), apiServerFetch('/groups')]);
  const groups: GroupDto[] = res.ok ? await res.json() : [];
  const canCreate = !!user && canOpenPage(user.role, '/app/groups/new');

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{user?.role === 'teacher' ? 'Мои группы' : 'Группы'}</h1>
        {canCreate && (
          <Link
            href="/app/groups/new"
            className="inline-flex h-9 items-center rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover"
          >
            + Создать группу
          </Link>
        )}
      </div>
      {!res.ok && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
          Не удалось загрузить группы. Обновите страницу.
        </p>
      )}
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full">
          <thead className="bg-surface-muted text-left text-xs text-text-muted">
            <tr>
              {['Группа', 'Курс', 'Преподаватель', 'Расписание', 'Даты'].map((h) => (
                <th key={h} className="px-4 py-2 font-medium">
                  {h}
                </th>
              ))}
              <th className="px-4 py-2 text-right font-medium">Студенты</th>
              <th className="px-4 py-2 font-medium">Статус</th>
            </tr>
          </thead>
          <tbody>
            {res.ok && groups.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-text-muted">
                  Групп пока нет.
                </td>
              </tr>
            )}
            {groups.map((g) => (
              <tr key={g.id} className="border-t border-border align-top hover:bg-surface-muted">
                <td className="px-4 py-3 font-medium">{g.name}</td>
                <td className="px-4 py-3">
                  {g.courseName}
                  {g.courseLevel && <div className="text-xs text-text-muted">{g.courseLevel}</div>}
                </td>
                <td className="px-4 py-3">{g.teacherName ?? '—'}</td>
                <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                  {g.slots.map((s) => (
                    <div key={s.id}>
                      {weekdayLabel(s.weekday)} {s.startTime}–{s.endTime}, ауд. {s.roomName}
                    </div>
                  ))}
                </td>
                <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                  {formatDate(g.startDate)}
                  {g.endDate && ` – ${formatDate(g.endDate)}`}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {g.students.length === 0 ? (
                    `0 / ${g.maxStudents}`
                  ) : (
                    <details>
                      <summary className="cursor-pointer">
                        {g.students.length} / {g.maxStudents}
                      </summary>
                      <ul className="mt-1 text-xs">
                        {g.students.map((s) => (
                          <li key={s.id}>{s.fullName}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[g.status]}`}>
                    {GROUP_STATUS_LABELS[g.status]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
