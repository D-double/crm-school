import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { StudentBillingDto } from '@crm/shared';
import { BalanceCard, ChargesTable } from '@/components/billing';
import { apiServerFetch } from '@/lib/api-server';
import { today } from '@/lib/week';
import { PaymentButton } from '../payment-panel';
import { PaymentsTable } from '../payments-table';

export default async function StudentPaymentsPage({ params }: { params: Promise<{ studentId: string }> }) {
  const { studentId } = await params;
  const res = await apiServerFetch(`/students/${encodeURIComponent(studentId)}/billing`);
  if (res.status === 404 || res.status === 400) notFound();
  if (!res.ok) throw new Error(`API оплат студента: ${res.status}`);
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
      <div className="space-y-2">
        <h2 className="text-lg font-semibold">История оплат</h2>
        <PaymentsTable payments={payments} />
      </div>
      <ChargesTable charges={charges} />
    </section>
  );
}
