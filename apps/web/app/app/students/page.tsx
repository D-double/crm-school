import Link from 'next/link';
import type { StudentBalanceDto } from '@crm/shared';
import { DebtText, cardClass, headClass } from '@/components/billing';
import { apiServerFetch } from '@/lib/api-server';

export default async function StudentsPage() {
  const res = await apiServerFetch('/balances');
  if (!res.ok) throw new Error(`API студентов: ${res.status}`);
  const students: StudentBalanceDto[] = await res.json();
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Студенты</h1>
      <p className="text-text-muted">Откройте студента, чтобы посмотреть оплаты или добавить родителя для Telegram-бота.</p>
      <div className={cardClass}>
        <table className="w-full">
          <thead className={headClass}>
            <tr>
              <th className="px-4 py-2 font-medium">Студент</th>
              <th className="px-4 py-2 font-medium">Группы</th>
              <th className="px-4 py-2 font-medium">Телефон</th>
              <th className="px-4 py-2 text-right font-medium">Баланс</th>
            </tr>
          </thead>
          <tbody>
            {students.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-text-muted">Студентов пока нет. Они появляются из лидов.</td>
              </tr>
            )}
            {students.map((s) => (
              <tr key={s.studentId} className="h-11 border-t border-border hover:bg-surface-muted">
                <td className="px-4 font-medium">
                  <Link href={`/app/payments/${s.studentId}`} className="text-primary hover:underline">{s.fullName}</Link>
                </td>
                <td className="px-4">{s.groups.join(', ') || '—'}</td>
                <td className="px-4 whitespace-nowrap tabular-nums">{s.phone ?? '—'}</td>
                <td className="px-4 text-right font-medium whitespace-nowrap tabular-nums"><DebtText debt={s.debt} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
