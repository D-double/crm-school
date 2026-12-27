import Link from 'next/link';
import {
  LEAD_STATUS_LABELS,
  ROOM_HOURS_PER_DAY,
  formatMoney,
  formatPeriod,
  type DashboardDto,
  type LeadStatus,
  type PeriodDto,
} from '@crm/shared';
import { percentText } from '@/components/attendance-badge';
import { BarsChart } from '@/components/bars-chart';
import { cardClass, headClass } from '@/components/billing';
import { apiServerFetch } from '@/lib/api-server';
import { addDays, formatDate, formatRange, parsePeriod, today } from '@/lib/week';

type Search = Record<'from' | 'to', string | string[] | undefined>;
const inputClass = 'h-9 rounded-md border border-border bg-surface px-3';
const STAGE_COLOR: Record<LeadStatus, string> = {
  new: 'var(--color-stage-new)',
  contacted: 'var(--color-stage-contacted)',
  trial: 'var(--color-stage-trial)',
  paid: 'var(--color-stage-paid)',
};
const compact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const share = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 100));

function presets(now: string): Array<PeriodDto & { label: string }> {
  const monthStart = `${now.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  const quarterMonth = Math.floor((Number(now.slice(5, 7)) - 1) / 3) * 3 + 1;
  return [
    { label: 'Этот месяц', from: monthStart, to: now },
    { label: 'Прошлый месяц', from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
    { label: 'Квартал', from: `${now.slice(0, 4)}-${String(quarterMonth).padStart(2, '0')}-01`, to: now },
    { label: 'Год', from: `${now.slice(0, 4)}-01-01`, to: now },
  ];
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const options = presets(today());
  const chosen = parsePeriod(params);
  const period: PeriodDto = chosen ?? { from: options[0].from, to: options[0].to };
  const query = new URLSearchParams({ from: period.from, to: period.to });
  const res = await apiServerFetch(`/dashboard?${query}`);
  if (!res.ok) throw new Error(`API дашборда: ${res.status}`);
  const d: DashboardDto = await res.json();

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Дашборд</h1>

      <div className="flex flex-wrap items-end gap-3">
        <nav aria-label="Период" className="flex flex-wrap gap-1">
          {options.map((o) => {
            const active = o.from === period.from && o.to === period.to;
            return (
              <Link
                key={o.label}
                href={`/app?from=${o.from}&to=${o.to}`}
                aria-current={active ? 'true' : undefined}
                className={`flex h-9 items-center rounded-md border px-3 ${
                  active
                    ? 'border-primary bg-primary-soft font-medium text-primary'
                    : 'border-border bg-surface hover:bg-surface-muted'
                }`}
              >
                {o.label}
              </Link>
            );
          })}
        </nav>
        <form className="flex flex-wrap items-end gap-3">
          <label className="space-y-1">
            <span className="block text-xs font-medium">С</span>
            <input key={period.from} type="date" name="from" required defaultValue={period.from} className={inputClass} />
          </label>
          <label className="space-y-1">
            <span className="block text-xs font-medium">По</span>
            <input key={period.to} type="date" name="to" required defaultValue={period.to} className={inputClass} />
          </label>
          <button type="submit" className="h-9 rounded-md bg-primary px-4 font-medium text-on-primary hover:bg-primary-hover">
            Показать
          </button>
        </form>
      </div>
      {(params.from || params.to) && !chosen && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
          Неверный период: конец должен быть не раньше начала, всего не больше двух лет. Показан текущий месяц.
        </p>
      )}
      <p className="text-text-muted tabular-nums">
        Период {formatRange(d.period)}, сравнение с {formatRange(d.previous)}. Долг — на конец периода ({formatDate(debtDate(d))}), активные студенты — на сегодня.
      </p>

      <Cards d={d} query={query.toString()} />

      <div className="grid gap-4 xl:grid-cols-2">
        <Funnel d={d} />
        <Revenue d={d} />
        <Attendance d={d} query={query.toString()} />
        <Rooms d={d} />
      </div>

      <TopDebtors debt={d.debt} date={debtDate(d)} query={query.toString()} />
    </section>
  );
}

// ---------- карточки ----------

function Cards({ d, query }: { d: DashboardDto; query: string }) {
  const { leads, revenue, attendance, debt } = d;
  const paid = leads.funnel[3].reached;
  const points =
    attendance.percent === null || attendance.previousPercent === null
      ? null
      : attendance.percent - attendance.previousPercent;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Card label="Новые лиды" value={String(leads.created)} href={`/app/leads?${query}`}>
        {change(leads.created, leads.previousCreated)}
      </Card>
      <Card label="Конверсия в оплату" value={percentText(share(paid, leads.created))} href={`/app/leads?${query}`}>
        Дошли до оплаты: {paid} из {leads.created}
      </Card>
      <Card label="Активные студенты" value={String(d.activeStudents)}>
        Сейчас в статусе «активен»
      </Card>
      <Card label="Выручка" value={formatMoney(revenue.total)} href={`/app/payments?${query}#payments`}>
        {change(Number(revenue.total), Number(revenue.previousTotal))}
      </Card>
      <Card label={`Общий долг на ${formatDate(debtDate(d))}`} value={formatMoney(debt.total)} href={`/app/payments?${query}`}>
        Должников: {debt.debtors}
      </Card>
      <Card label="Средняя посещаемость" value={percentText(attendance.percent)} href={`/app/attendance?${query}`}>
        {points === null ? 'Сравнить не с чем: в одном из периодов нет отметок' : arrow(points, `${Math.abs(points)} п. п.`)}
      </Card>
    </div>
  );
}

function Card({ label, value, href, children }: { label: string; value: string; href?: string; children: React.ReactNode }) {
  const body = (
    <>
      <div className="text-xs text-text-muted">{label}</div>
      <div className="text-[28px] leading-9 font-semibold">{value}</div>
      <div className="text-xs text-text-muted">{children}</div>
    </>
  );
  const className = 'block rounded-lg border border-border bg-surface p-4';
  return href ? (
    <Link href={href} className={`${className} hover:border-primary`}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

const arrow = (diff: number, text: string) =>
  diff === 0 ? 'Без изменений к прошлому периоду' : `${diff > 0 ? '▲' : '▼'} ${text} к прошлому периоду`;

function change(now: number, before: number): string {
  if (before === 0) return now === 0 ? 'В прошлом периоде тоже 0' : 'В прошлом периоде было 0';
  const diff = Math.round(((now - before) / before) * 100);
  return arrow(diff, `${number.format(Math.abs(diff))}%`);
}

// ---------- графики ----------

function Funnel({ d: { leads } }: { d: DashboardDto }) {
  const { created, funnel } = leads;
  return (
    <BarsChart
      title={created === 0 ? 'Лиды по этапам' : `До оплаты дошли ${funnel[3].reached} из ${created} лидов`}
      note="Лиды, созданные за период: сколько дошло до этапа или дальше"
      direction="horizontal"
      columns={['Этап', 'Дошли', 'Конверсия и сколько сейчас на этапе']}
      rows={funnel.map((s, i) => ({
        key: s.status,
        label: LEAD_STATUS_LABELS[s.status],
        value: s.reached,
        text: String(s.reached),
        cap: percentText(share(s.reached, created)),
        detail:
          `${percentText(share(s.reached, created))} от всех` +
          (i > 0 ? `, ${percentText(share(s.reached, funnel[i - 1].reached))} от прошлого этапа` : '') +
          `, сейчас на этапе: ${s.current}`,
        color: STAGE_COLOR[s.status],
      }))}
    />
  );
}

function Revenue({ d: { revenue } }: { d: DashboardDto }) {
  const { months } = revenue;
  const best = months.reduce((a, b) => (Number(b.amount) > Number(a.amount) ? b : a));
  const last = months[months.length - 1];
  return (
    <BarsChart
      title={Number(best.amount) === 0 ? 'Выручка по месяцам' : `Больше всего оплат: ${formatPeriod(best.month)}`}
      note={`Выручка по целым месяцам, ${formatPeriod(months[0].month)} – ${formatPeriod(last.month)}, сум`}
      direction="vertical"
      columns={['Месяц', 'Оплачено']}
      rows={months.map((m) => ({
        key: m.month,
        label: `${m.month.slice(5)}.${m.month.slice(2, 4)}`,
        value: Number(m.amount), // только для высоты столбца; сумма показывается из строки
        text: formatMoney(m.amount),
        cap: (m === best || m === last) && Number(m.amount) > 0 ? compact.format(Number(m.amount)) : undefined,
        href: `/app/payments?from=${m.month}-01&to=${lastDay(m.month)}#payments`,
      }))}
    />
  );
}
const lastDay = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

function Attendance({ d: { attendance }, query }: { d: DashboardDto; query: string }) {
  const { groups } = attendance;
  const worst = groups[groups.length - 1];
  return (
    <BarsChart
      title={
        !worst
          ? 'Посещаемость по группам'
          : worst.percent === groups[0].percent
            ? `Посещаемость по группам: ${worst.percent}%`
            : groups.filter((g) => g.percent === worst.percent).length > 1
              ? `Самая низкая посещаемость в группах: ${worst.percent}%`
              : `Ниже всего посещаемость в группе ${worst.groupName}: ${worst.percent}%`
      }
      note="Средняя посещаемость группы за период, только группы с отметками"
      direction="horizontal"
      max={100}
      columns={['Группа', 'Посещаемость', 'Отметки']}
      rows={groups.map((g) => ({
        key: g.groupId,
        label: g.groupName,
        value: g.percent,
        text: `${g.percent}%`,
        cap: `${g.percent}%`,
        detail: `Отметок: ${g.marked}, пропусков: ${g.missed}`,
        href: `/app/attendance?groupId=${g.groupId}&${query}`,
      }))}
    />
  );
}

function Rooms({ d: { rooms } }: { d: DashboardDto }) {
  const top = rooms[0];
  return (
    <BarsChart
      title={top?.minutes ? `Больше всего занята аудитория ${top.roomName}: ${number.format(top.percent)}%` : 'Загрузка аудиторий'}
      note={`Часы уроков от рабочих часов за период (${ROOM_HOURS_PER_DAY} ч в день, без отменённых уроков)`}
      direction="horizontal"
      max={Math.max(100, top?.percent ?? 0)}
      columns={['Аудитория', 'Загрузка', 'Уроки']}
      rows={rooms.map((r) => ({
        key: r.roomId,
        label: r.roomName,
        value: r.percent,
        text: `${number.format(r.percent)}%`,
        cap: `${number.format(r.percent)}%`,
        detail: `Уроков: ${r.lessons}, часов: ${number.format(r.minutes / 60)}`,
      }))}
    />
  );
}

/** Долг считается на конец периода, но не позже сегодняшнего дня. */
const debtDate = ({ period }: DashboardDto) => (period.to < today() ? period.to : today());

function TopDebtors({ debt, date, query }: { debt: DashboardDto['debt']; date: string; query: string }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">Топ-5 должников на {formatDate(date)}</h2>
        <Link href={`/app/payments?${query}`} className="text-primary hover:underline">
          Все должники: {debt.debtors}
        </Link>
      </div>
      <div className={cardClass}>
        <table className="w-full">
          <thead className={headClass}>
            <tr>
              <th className="px-4 py-2 font-medium">Студент</th>
              <th className="px-4 py-2 font-medium">Группы</th>
              <th className="px-4 py-2 font-medium">Телефон</th>
              <th className="px-4 py-2 text-right font-medium">Долг</th>
            </tr>
          </thead>
          <tbody>
            {debt.top.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-text-muted">
                  Должников нет.
                </td>
              </tr>
            )}
            {debt.top.map((s) => (
              <tr key={s.studentId} className="h-11 border-t border-border">
                <td className="px-4 font-medium">
                  <Link href={`/app/payments/${s.studentId}`} className="text-primary hover:underline">
                    {s.fullName}
                  </Link>
                </td>
                <td className="px-4">{s.groups.join(', ') || '—'}</td>
                <td className="px-4 whitespace-nowrap tabular-nums">{s.phone ?? '—'}</td>
                <td className="px-4 text-right font-medium whitespace-nowrap tabular-nums">{formatMoney(s.debt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
