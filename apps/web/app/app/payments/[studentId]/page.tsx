import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { StudentBillingDto, StudentParentsDto } from '@crm/shared';
import { BalanceCard, ChargesTable } from '@/components/billing';
import { Parents } from '@/components/parents';
import { apiServerFetch } from '@/lib/api-server';
import { today } from '@/lib/week';
import { PaymentButton } from '../payment-panel';
import { PaymentsTable } from '../payments-table';

export default async function StudentPaymentsPage({ params }: { params: Promise<{ studentId: string }> }) {
  const { studentId } = await params;
  const path = `/students/${encodeURIComponent(studentId)}`;
  const [res, parentsRes] = await Promise.all([apiServerFetch(`${path}/billing`), apiServerFetch(`${path}/parents`)]);
  if (res.status === 404 || res.status === 400) notFound();
  if (!res.ok) throw new Error(`API оплат студента: ${res.status}`);
  if (!parentsRes.ok) throw new Error(`API родителей: ${parentsRes.status}`);
  const parents: StudentParentsDto = await parentsRes.json();
  const { student, balance, charges, payments }: StudentBillingDto = await res.json();

  return (
    <section className="space-y-6">
      <Link href="/app/payments" className="text-primary hover:underline">
        ← К оплатам и долгам
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{student.fullName}</h1>
          <p className="text-text-muted tabular-nums">{student.phone ?? 'Телефон не указан'}</p>
        </div>
        <PaymentButton students={[student]} today={today()} />
      </div>
      <BalanceCard balance={balance} />
      <Parents studentId={student.id} {...parents} />
      <div className="space-y-2">
        <h2 className="text-lg font-semibold">История оплат</h2>
        <PaymentsTable payments={payments} />
      </div>
      <ChargesTable charges={charges} />
    </section>
  );
}
