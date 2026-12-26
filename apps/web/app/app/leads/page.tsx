import type { CourseDto, GroupDto, LeadDto } from '@crm/shared';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import { today } from '@/lib/week';
import { LeadsBoard, type ManagerOption } from './leads-board';

async function load<T>(path: string): Promise<T> {
  const res = await apiServerFetch(path);
  if (!res.ok) throw new Error(`API ${path}: ${res.status}`);
  return res.json();
}

export default async function LeadsPage() {
  const [user, leads, managers, courses, groups] = await Promise.all([
    getCurrentUser(),
    load<LeadDto[]>('/leads'),
    load<ManagerOption[]>('/leads/managers'),
    load<CourseDto[]>('/courses'),
    load<GroupDto[]>('/groups'),
  ]);
  const now = today();
  return (
    <LeadsBoard
      initial={leads}
      managers={managers}
      courses={courses.filter((c) => c.isActive)}
      groups={groups.filter((g) => g.status !== 'finished' && (!g.endDate || g.endDate >= now))}
      defaultManagerId={user?.role === 'manager' ? user.id : ''}
    />
  );
}
