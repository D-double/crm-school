import type { CourseDto, GroupDto, RoomDto } from '@crm/shared';
import { apiServerFetch } from '@/lib/api-server';
import { GroupForm, type TeacherOption } from './group-form';

async function load<T>(path: string): Promise<T> {
  const res = await apiServerFetch(path);
  if (!res.ok) throw new Error(`API ${path}: ${res.status}`);
  return res.json();
}

export default async function NewGroupPage() {
  const [courses, rooms, teachers, groups] = await Promise.all([
    load<CourseDto[]>('/courses'),
    load<RoomDto[]>('/rooms'),
    load<TeacherOption[]>('/users?role=teacher'),
    load<GroupDto[]>('/groups'),
  ]);
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Новая группа</h1>
      <GroupForm
        courses={courses.filter((c) => c.isActive)}
        rooms={rooms.filter((r) => r.isActive)}
        teachers={teachers}
        groups={groups.filter((g) => g.status !== 'finished')}
      />
    </section>
  );
}
