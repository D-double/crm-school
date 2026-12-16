import { apiServerFetch } from '@/lib/api-server';
import { DocumentsClient, type DocumentRow } from './documents-client';

export const dynamic = 'force-dynamic';

export default async function DocumentsPage() {
  const res = await apiServerFetch('/documents');
  const rows: DocumentRow[] = res.ok ? await res.json() : [];
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Документы о курсах</h1>
      <p className="text-text-muted">
        Файлы хранятся в Neon Object Storage. По ним будет отвечать чат-консультант на сайте (индексация — следующий шаг).
      </p>
      <DocumentsClient initial={rows} />
    </section>
  );
}
