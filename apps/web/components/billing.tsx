import { formatMoney, formatPeriod, type Balance, type ChargeDto } from '@crm/shared';

export const cardClass = 'overflow-x-auto rounded-lg border border-border bg-surface';
export const headClass = 'bg-surface-muted text-left text-xs text-text-muted';

/** Долг: цвет всегда вместе с текстом (DESIGN.md, раздел 1). */
export function DebtText({ debt }: { debt: string }) {
  if (!/[1-9]/.test(debt)) return <span className="text-success">Долга нет</span>;
  if (debt.startsWith('-')) return <span className="text-success">Переплата {formatMoney(debt.slice(1))}</span>;
  return <span className="text-danger">Долг {formatMoney(debt)}</span>;
}

export function BalanceCard({ balance }: { balance: Balance }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="text-[28px] leading-9 font-semibold tabular-nums">
        <DebtText debt={balance.debt} />
      </div>
      <div className="text-text-muted tabular-nums">
        Начислено {formatMoney(balance.charged)} − оплачено {formatMoney(balance.paid)}
      </div>
    </div>
  );
}

export function ChargesTable({ charges }: { charges: ChargeDto[] }) {
  return (
    <div className="space-y-2">
      <h2 className="text-lg font-semibold">Начисления</h2>
      <div className={cardClass}>
        <table className="w-full">
          <thead className={headClass}>
            <tr>
              <th className="px-4 py-2 font-medium">Месяц</th>
              <th className="px-4 py-2 font-medium">Группа и курс</th>
              <th className="px-4 py-2 text-right font-medium">Сумма</th>
            </tr>
          </thead>
          <tbody>
            {charges.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-text-muted">
                  Начислений пока нет.
                </td>
              </tr>
            )}
            {charges.map((c) => (
              <tr key={c.id} className="h-11 border-t border-border">
                <td className="px-4 whitespace-nowrap">{formatPeriod(c.period)}</td>
                <td className="px-4">
                  {c.groupName} · {c.courseName}
                </td>
                <td className="px-4 text-right whitespace-nowrap tabular-nums">{formatMoney(c.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
