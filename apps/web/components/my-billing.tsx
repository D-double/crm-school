import { PAYMENT_METHOD_LABELS, formatMoney, type MyBillingDto } from '@crm/shared';
import { BalanceCard, ChargesTable, cardClass, headClass } from '@/components/billing';
import { apiServerFetch } from '@/lib/api-server';
import { formatDate } from '@/lib/week';

export async function MyBilling() {
  const res = await apiServerFetch('/me/billing');
  if (!res.ok) {
    return (
      <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
        Не удалось загрузить оплаты. Обновите страницу.
      </p>
    );
  }
  const data: MyBillingDto = await res.json();
  return (
    <section className="space-y-4">
      <h2 className="text-2xl font-semibold">Мои оплаты</h2>
      <BalanceCard balance={data.balance} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <ChargesTable charges={data.charges} />
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">История оплат</h2>
          <div className={cardClass}>
            <table className="w-full">
              <thead className={headClass}>
                <tr>
                  <th className="px-4 py-2 font-medium">Дата</th>
                  <th className="px-4 py-2 font-medium">Способ</th>
                  <th className="px-4 py-2 text-right font-medium">Сумма</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-text-muted">
                      Оплат пока нет.
                    </td>
                  </tr>
                )}
                {data.payments.map((p) => (
                  <tr key={p.id} className="h-11 border-t border-border">
                    <td className="px-4 tabular-nums">{formatDate(p.paidAt)}</td>
                    <td className="px-4">{PAYMENT_METHOD_LABELS[p.method]}</td>
                    <td className="px-4 text-right whitespace-nowrap tabular-nums">{formatMoney(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
