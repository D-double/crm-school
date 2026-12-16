import { Placeholder } from '@/components/placeholder';
import { apiServerFetch } from '@/lib/api-server';

export const dynamic = 'force-dynamic';

export default async function PaymentsPage() {
  const res = await apiServerFetch('/payments');
  const rows: unknown[] = res.ok ? await res.json() : [];
  return (
    <Placeholder title="Оплаты" step="Начисления, оплаты, долг">
      <p>{res.ok ? `Оплат в базе: ${rows.length}` : 'Нет доступа к оплатам'}</p>
    </Placeholder>
  );
}
