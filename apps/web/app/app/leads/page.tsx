import Link from 'next/link';
import type { CourseDto, GroupDto, LeadDto } from '@crm/shared';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import { formatRange, localDate, parsePeriod, today } from '@/lib/week';
import { LeadsBoard, type ManagerOption } from './leads-board';

async function load<T>(path: string): Promise<T> {
  const res = await apiServerFetch(path);
  if (!res.ok) throw new Error(`API ${path}: ${res.status}`);
  return res.json();
}

type Search = Record<'from' | 'to', string | string[] | undefined>;

/** С ?from&to (переход с дашборда) — только лиды, созданные за период. */
export default async function LeadsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const period = parsePeriod(await searchParams);
  const [user, leads, managers, courses, groups] = await Promise.all([
    getCurrentUser(),
    load<LeadDto[]>('/leads'),
    load<ManagerOption[]>('/leads/managers'),
    load<CourseDto[]>('/courses'),
    load<GroupDto[]>('/groups'),
  ]);
  const now = today();
  const shown = period
    ? leads.filter((l) => localDate(l.createdAt) >= period.from && localDate(l.createdAt) <= period.to)
    : leads;
  return (
    <div className="space-y-4">
      {period && (
        <p className="rounded-md bg-primary-soft px-3 py-2">
          Лиды, созданные за {formatRange(period)}: <b>{shown.length}</b>.{' '}
          <Link href="/app/leads" className="text-primary hover:underline">
            Показать всех
          </Link>
        </p>
      )}
      <LeadsBoard
        key={period ? `${period.from}${period.to}` : 'all'}
        initial={shown}
        managers={managers}
        courses={courses.filter((c) => c.isActive)}
        groups={groups.filter((g) => g.status !== 'finished' && (!g.endDate || g.endDate >= now))}
        defaultManagerId={user?.role === 'manager' ? user.id : ''}
      />
    </div>
  );
}
