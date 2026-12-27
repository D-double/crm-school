import type { CourseDto, DocumentDto } from '@crm/shared';
import { apiServerFetch } from '@/lib/api-server';
import { DocumentsClient } from './documents-client';

export const dynamic = 'force-dynamic';

export default async function DocumentsPage() {
  const [docs, courses] = await Promise.all([apiServerFetch('/documents'), apiServerFetch('/courses')]);
  const rows: DocumentDto[] = docs.ok ? await docs.json() : [];
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Документы о курсах</h1>
      <p className="text-text-muted">
        По этим документам отвечает чат на сайте. Их текст увидит любой посетитель, поэтому не загружайте сюда личные данные.
      </p>
      <DocumentsClient initial={rows} courses={courses.ok ? ((await courses.json()) as CourseDto[]) : []} />
    </section>
  );
}
