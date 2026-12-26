import Link from 'next/link';
import { WEEKDAYS, type LessonDto } from '@crm/shared';
import { apiServerFetch } from '@/lib/api-server';
import { addDays, formatDate, today, weekStart } from '@/lib/week';

/** Недельное расписание. Какие уроки видны, решает API по роли пользователя. */
export async function WeekSchedule({
  apiPath,
  pagePath,
  week,
}: {
  apiPath: '/lessons' | '/me/schedule';
  pagePath: string;
  week: string | string[] | undefined;
}) {
  const monday = weekStart(week);
  const sunday = addDays(monday, 6);
  const res = await apiServerFetch(`${apiPath}?from=${monday}&to=${sunday}`);
  const lessons: LessonDto[] = res.ok ? await res.json() : [];
  const now = today();
  const navClass = 'inline-flex h-9 items-center rounded-md border border-border bg-surface px-3 hover:bg-surface-muted';

  return (
    <div className="space-y-4">
      <nav aria-label="Выбор недели" className="flex flex-wrap items-center gap-2">
        <Link href={`${pagePath}?week=${addDays(monday, -7)}`} className={navClass}>
          ← Предыдущая
        </Link>
        <Link href={pagePath} className={navClass}>
          Сегодня
        </Link>
        <Link href={`${pagePath}?week=${addDays(monday, 7)}`} className={navClass}>
          Следующая →
        </Link>
        <span className="ml-2 font-medium tabular-nums">
          {formatDate(monday)} – {formatDate(sunday)}
        </span>
      </nav>

      {!res.ok && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
          Не удалось загрузить расписание. Обновите страницу.
        </p>
      )}
      {res.ok && lessons.length === 0 && <p className="text-text-muted">На этой неделе уроков нет.</p>}

      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <div className="grid min-w-[980px] grid-cols-7">
          {WEEKDAYS.map((label, i) => {
            const date = addDays(monday, i);
            return (
              <section key={date} className="min-h-64 border-l border-border first:border-l-0">
                <h2
                  className={`border-b border-border px-3 py-2 text-xs font-medium ${
                    date === now ? 'bg-primary-soft text-primary' : 'bg-surface-muted text-text-muted'
                  }`}
                >
                  {label}, {formatDate(date).slice(0, 5)}
                  {date === now && ' · сегодня'}
                </h2>
                <ul className="space-y-2 p-2">
                  {lessons
                    .filter((l) => l.date === date)
                    .map((l) => (
                      <Lesson key={l.id} lesson={l} href={apiPath === '/lessons' ? `/app/lessons/${l.id}` : undefined} />
                    ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Lesson({ lesson: l, href }: { lesson: LessonDto; href?: string }) {
  const cancelled = l.status === 'cancelled';
  return (
    <li className={`rounded-md p-2 ${cancelled ? 'bg-surface-muted text-text-muted' : 'bg-primary-soft'}`}>
      <div className={cancelled ? 'line-through' : ''}>
        <div className="font-medium tabular-nums">
          {l.startTime}–{l.endTime}
        </div>
        {href ? (
          <Link href={href} className="font-medium text-primary hover:underline">
            {l.groupName}
          </Link>
        ) : (
          <div className="font-medium">{l.groupName}</div>
        )}
        <div className="text-xs">Ауд. {l.roomName}</div>
        <div className="text-xs text-text-muted">{l.teacherName ?? 'Без преподавателя'}</div>
      </div>
      {cancelled && <div className="text-xs">Отменён</div>}
    </li>
  );
}
