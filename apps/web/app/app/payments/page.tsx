import Link from 'next/link';
import { formatMoney, sumMoney, type DebtorsDto, type GroupDto, type PaymentDto, type StudentBalanceDto } from '@crm/shared';
import { DebtText, cardClass, headClass } from '@/components/billing';
import { apiServerFetch } from '@/lib/api-server';
import { formatDate, formatRange, parsePeriod, today } from '@/lib/week';
import { ChargeForm, PaymentButton } from './payment-panel';
import { PaymentsTable } from './payments-table';

type Search = Record<'groupId' | 'show' | 'from' | 'to', string | string[] | undefined>;
const inputClass = 'h-9 rounded-md border border-border bg-surface px-3';

async function load<T>(path: string): Promise<T> {
  const res = await apiServerFetch(path);
  if (!res.ok) throw new Error(`API ${path}: ${res.status}`);
  return res.json();
}

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const showAll = params.show === 'all';
  const period = parsePeriod(params); // переход с дашборда: оплаты за период, долг на его конец
  const [groups, everyone, payments] = await Promise.all([
    load<GroupDto[]>('/groups'),
    load<StudentBalanceDto[]>('/balances'),
    load<PaymentDto[]>(period ? `/payments?${new URLSearchParams(period)}` : '/payments'),
  ]);
  // Незнакомая группа в адресе — показываем всех
  const groupId = groups.find((g) => g.id === params.groupId)?.id ?? '';
  const query = `?${new URLSearchParams({ ...(groupId && { groupId }), ...(period && { date: period.to }) })}`;
  const past = period && period.to < today() ? ` на ${formatDate(period.to)}` : '';
  const [debtors, rows] = await Promise.all([
    load<DebtorsDto>(`/balances/debtors${query}`),
    showAll ? load<StudentBalanceDto[]>(`/balances${query}`) : null,
  ]);
  const items = rows ?? debtors.items;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Оплаты и долги</h1>
        <PaymentButton students={everyone.map((s) => ({ id: s.studentId, fullName: s.fullName }))} today={today()} />
      </div>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <form className="flex flex-wrap items-end gap-3">
          {period && <input type="hidden" name="from" value={period.from} />}
          {period && <input type="hidden" name="to" value={period.to} />}
          <label className="space-y-1">
            <span className="block text-xs font-medium">Группа</span>
            <select key={groupId} name="groupId" defaultValue={groupId} className={inputClass}>
              <option value="">Все группы</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-xs font-medium">Показать</span>
            <select key={String(showAll)} name="show" defaultValue={showAll ? 'all' : ''} className={inputClass}>
              <option value="">Только должников</option>
              <option value="all">Всех студентов</option>
            </select>
          </label>
          <button type="submit" className="h-9 rounded-md border border-border bg-surface px-4 hover:bg-surface-muted">
            Показать
          </button>
        </form>
        <ChargeForm month={today().slice(0, 7)} />
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-semibold">{showAll ? 'Студенты' : 'Должники'}{past}</h2>
        <p className="text-text-muted tabular-nums">
          Должников: {debtors.items.length}, общий долг: {formatMoney(debtors.totalDebt)}.
          {groupId && ' Долг студента показан целиком, по всем его группам.'}
        </p>
        <div className={cardClass}>
          <table className="w-full">
            <thead className={headClass}>
              <tr>
                <th className="px-4 py-2 font-medium">Студент</th>
                <th className="px-4 py-2 font-medium">Группы</th>
                <th className="px-4 py-2 font-medium">Телефон</th>
                <th className="px-4 py-2 text-right font-medium">Начислено</th>
                <th className="px-4 py-2 text-right font-medium">Оплачено</th>
                <th className="px-4 py-2 text-right font-medium">Баланс</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-text-muted">
                    {showAll ? 'Студентов нет.' : 'Должников нет.'}
                  </td>
                </tr>
              )}
              {items.map((s) => (
                <tr key={s.studentId} className="h-11 border-t border-border">
                  <td className="px-4 font-medium">
                    <Link href={`/app/payments/${s.studentId}`} className="text-primary hover:underline">
                      {s.fullName}
                    </Link>
                  </td>
                  <td className="px-4">{s.groups.join(', ') || '—'}</td>
                  <td className="px-4 whitespace-nowrap tabular-nums">{s.phone ?? '—'}</td>
                  <td className="px-4 text-right whitespace-nowrap tabular-nums">{formatMoney(s.charged)}</td>
                  <td className="px-4 text-right whitespace-nowrap tabular-nums">{formatMoney(s.paid)}</td>
                  <td className="px-4 text-right font-medium whitespace-nowrap tabular-nums">
                    <DebtText debt={s.debt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div id="payments" className="space-y-2">
        <h2 className="text-lg font-semibold">
          {period ? `Оплаты за ${formatRange(period)}` : 'Последние оплаты'}
        </h2>
        {period && (
          <p className="text-text-muted tabular-nums">
            Оплат: {payments.length}, сумма: {formatMoney(sumMoney(payments.map((p) => p.amount)))}.{' '}
            <Link href="/app/payments" className="text-primary hover:underline">
              Сбросить период
            </Link>
          </p>
        )}
        <PaymentsTable payments={payments} withStudent />
      </div>
    </section>
  );
}
