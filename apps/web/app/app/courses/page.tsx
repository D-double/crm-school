import type { CourseDto } from '@crm/shared';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import { CoursesClient } from './courses-client';

export default async function CoursesPage() {
  const [user, res] = await Promise.all([getCurrentUser(), apiServerFetch('/courses')]);
  if (!res.ok) throw new Error(`API курсов: ${res.status}`);
  return <CoursesClient courses={(await res.json()) as CourseDto[]} canEdit={user?.role === 'admin'} />;
}
