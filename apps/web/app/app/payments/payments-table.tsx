import Link from 'next/link';
import { PAYMENT_METHOD_LABELS, formatMoney, type PaymentDto } from '@crm/shared';
import { cardClass, headClass } from '@/components/billing';
import { formatDate } from '@/lib/week';

/** История оплат для админа и менеджера. withStudent — общий список по всем студентам. */
export function PaymentsTable({ payments, withStudent }: { payments: PaymentDto[]; withStudent?: boolean }) {
  return (
    <div className={cardClass}>
      <table className="w-full">
        <thead className={headClass}>
          <tr>
            <th className="px-4 py-2 font-medium">Дата</th>
            {withStudent && <th className="px-4 py-2 font-medium">Студент</th>}
            <th className="px-4 py-2 text-right font-medium">Сумма</th>
            <th className="px-4 py-2 font-medium">Способ</th>
            <th className="px-4 py-2 font-medium">Принял</th>
            <th className="px-4 py-2 font-medium">Комментарий</th>
          </tr>
        </thead>
        <tbody>
          {payments.length === 0 && (
            <tr>
              <td colSpan={6} className="px-4 py-6 text-text-muted">
                Оплат пока нет.
              </td>
            </tr>
          )}
          {payments.map((p) => (
            <tr key={p.id} className="h-11 border-t border-border">
              <td className="px-4 tabular-nums">{formatDate(p.paidAt)}</td>
              {withStudent && (
                <td className="px-4">
                  <Link href={`/app/payments/${p.studentId}`} className="text-primary hover:underline">
                    {p.studentName}
                  </Link>
                </td>
              )}
              <td className="px-4 text-right font-medium whitespace-nowrap tabular-nums">{formatMoney(p.amount)}</td>
              <td className="px-4">{PAYMENT_METHOD_LABELS[p.method]}</td>
              <td className="px-4">{p.acceptedBy ?? '—'}</td>
              <td className="px-4 break-words">{p.comment ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
