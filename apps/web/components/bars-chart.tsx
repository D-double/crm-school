'use client';

import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface BarRow {
  key: string;
  label: string;
  value: number;
  /** Точное значение с единицами — в подсказке и таблице */
  text: string;
  /** Подпись у конца бара; пусто — без подписи */
  cap?: string;
  /** Пояснение: второй столбец таблицы и вторая строка подсказки */
  detail?: string;
  color?: string;
  href?: string;
}

// DESIGN.md, раздел 7: одна серия — один синий
const SERIES = '#257DE0';
const AXIS = { fontSize: 12, fill: 'var(--color-text-muted)' };
const compact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });

/** Бары одной серии: подсказка при наведении и те же данные таблицей. */
export function BarsChart({
  title,
  note,
  rows,
  direction,
  max,
  columns,
}: {
  title: string;
  note: string;
  rows: BarRow[];
  /** horizontal — бары лежат, vertical — столбцы по времени */
  direction: 'horizontal' | 'vertical';
  max?: number;
  columns: [string, string, string?];
}) {
  const lying = direction === 'horizontal';
  const empty = rows.every((r) => r.value === 0);
  const height = lying ? rows.length * 36 + 8 : 220;

  return (
    <section className="min-w-0 space-y-3 rounded-lg border border-border bg-surface p-4">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-xs text-text-muted">{note}</p>
      </div>
      {empty ? (
        <p className="py-8 text-text-muted">За выбранный период данных нет.</p>
      ) : (
        <div style={{ height }} aria-hidden>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rows}
              layout={lying ? 'vertical' : 'horizontal'}
              margin={lying ? { top: 0, right: 56, bottom: 0, left: 0 } : { top: 20, right: 8, bottom: 0, left: 0 }}
              accessibilityLayer={false}
            >
              {!lying && <CartesianGrid vertical={false} stroke="var(--color-border)" />}
              {lying ? (
                <XAxis type="number" hide domain={[0, max ?? 'dataMax']} />
              ) : (
                <XAxis
                  dataKey="label"
                  tick={AXIS}
                  tickLine={false}
                  axisLine={{ stroke: 'var(--color-border)' }}
                  interval="equidistantPreserveStart"
                />
              )}
              {lying ? (
                <YAxis type="category" dataKey="label" width={116} tick={AXIS} tickLine={false} axisLine={false} interval={0} />
              ) : (
                <YAxis width={64} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => compact.format(v)} />
              )}
              <Tooltip
                cursor={{ fill: 'var(--color-surface-muted)' }}
                isAnimationActive={false}
                content={({ active, payload }) => {
                  const row = active ? (payload?.[0]?.payload as BarRow | undefined) : undefined;
                  if (!row) return null;
                  return (
                    <div className="rounded-md border border-border bg-surface px-3 py-2 shadow-lg">
                      <div className="font-semibold">{row.text}</div>
                      <div className="text-xs text-text-muted">{row.label}</div>
                      {row.detail && <div className="text-xs text-text-muted">{row.detail}</div>}
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="value"
                maxBarSize={lying ? 20 : 24}
                radius={lying ? [0, 4, 4, 0] : [4, 4, 0, 0]}
                isAnimationActive={false}
              >
                {rows.map((r) => (
                  <Cell key={r.key} fill={r.color ?? SERIES} />
                ))}
                <LabelList
                  dataKey="cap"
                  position={lying ? 'right' : 'top'}
                  style={{ fontSize: 12, fontWeight: 500, fill: 'var(--color-text)' }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {rows.length > 0 && (
        <details>
          <summary className="w-fit cursor-pointer text-primary hover:underline">Показать таблицей</summary>
          <table className="mt-2 w-full">
            <thead className="bg-surface-muted text-left text-xs text-text-muted">
              <tr>
                {columns.map((c, i) => (
                  <th key={c} className={`px-3 py-2 font-medium ${i === 1 ? 'text-right' : ''}`}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-border">
                  <td className="px-3 py-2">
                    {r.href ? (
                      <Link href={r.href} className="text-primary hover:underline">
                        {r.label}
                      </Link>
                    ) : (
                      r.label
                    )}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{r.text}</td>
                  {columns[2] && <td className="px-3 py-2">{r.detail}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}
