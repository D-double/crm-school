import { Injectable } from '@nestjs/common';
import { and, asc, eq, ne, or, sql } from 'drizzle-orm';
import { addDays, attendance, groups, leads, lessons, payments, rooms, students, type Db } from '@crm/db';
import {
  LEAD_STATUSES,
  ROOM_HOURS_PER_DAY,
  attendancePercent,
  countAttendance,
  type AttendanceCounts,
  type DashboardDto,
  type PeriodDto,
} from '@crm/shared';
import { BillingService } from '../billing/billing.service';
import { inPeriod } from '../common/period';
import { InjectDb } from '../db/db.module';
import { timeZone } from '../env';

const TOP_DEBTORS = 5;
const MIN_MONTHS = 12;

const daysIn = ({ from, to }: PeriodDto) => (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
const monthsBefore = (month: string, n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 7);
};
const merge = (all: AttendanceCounts[]) =>
  all.reduce(
    (sum, c) => ({
      present: sum.present + c.present,
      absent: sum.absent + c.absent,
      late: sum.late + c.late,
      excused: sum.excused + c.excused,
    }),
    countAttendance([]),
  );

/** Все цифры считаются из базы при каждом запросе (SPEC.md, раздел 6.4). */
@Injectable()
export class DashboardService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly billing: BillingService,
  ) {}

  async get({ from, to }: PeriodDto): Promise<DashboardDto> {
    const period = { from, to };
    const previous = { from: addDays(from, -daysIn(period)), to: addDays(from, -1) };
    const [stages, previousCreated, activeStudents, total, previousTotal, months, debtors, groupRows, previousGroups, roomRows] =
      await Promise.all([
        this.leadStages(period),
        this.db.$count(leads, inPeriod(leads.createdAt, previous)),
        this.db.$count(students, eq(students.status, 'active')),
        this.paid(period),
        this.paid(previous),
        this.paidByMonth(period),
        this.billing.debtors({ date: to }), // тот же расчёт, что на странице оплат
        this.attendanceByGroup(period),
        this.attendanceByGroup(previous),
        this.roomLoad(period),
      ]);

    return {
      period,
      previous,
      leads: {
        created: [...stages.values()].reduce((a, b) => a + b, 0),
        previousCreated,
        funnel: LEAD_STATUSES.map((status, i) => ({
          status,
          current: stages.get(status) ?? 0,
          reached: LEAD_STATUSES.slice(i).reduce((sum, s) => sum + (stages.get(s) ?? 0), 0),
        })),
      },
      activeStudents,
      revenue: { total, previousTotal, months },
      debt: { total: debtors.totalDebt, debtors: debtors.items.length, top: debtors.items.slice(0, TOP_DEBTORS) },
      attendance: {
        percent: attendancePercent(merge(groupRows.map((g) => g.counts))),
        previousPercent: attendancePercent(merge(previousGroups.map((g) => g.counts))),
        groups: groupRows
          .map(({ counts, ...g }) => ({
            ...g,
            percent: attendancePercent(counts) ?? 0,
            marked: counts.present + counts.late + counts.absent + counts.excused,
            missed: counts.absent + counts.excused,
          }))
          .sort((a, b) => b.percent - a.percent || a.groupName.localeCompare(b.groupName, 'ru')),
      },
      rooms: roomRows,
    };
  }

  private async leadStages(period: PeriodDto) {
    const rows = await this.db
      .select({ status: leads.status, count: sql<number>`count(*)::int` })
      .from(leads)
      .where(inPeriod(leads.createdAt, period))
      .groupBy(leads.status);
    return new Map(rows.map((r) => [r.status, r.count]));
  }

  private async paid(period: PeriodDto): Promise<string> {
    const [row] = await this.db
      .select({ total: sql<string>`coalesce(sum(${payments.amount}), 0)::numeric(14,2)::text` })
      .from(payments)
      .where(inPeriod(payments.paidAt, period));
    return row.total;
  }

  /** Целые месяцы периода; если их меньше 12 — добавляем предыдущие, чтобы была видна динамика. */
  private async paidByMonth({ from, to }: PeriodDto) {
    const last = to.slice(0, 7);
    const yearAgo = monthsBefore(last, MIN_MONTHS - 1);
    const first = from.slice(0, 7) < yearAgo ? from.slice(0, 7) : yearAgo;
    const months: string[] = [];
    for (let m = first; m <= last; m = monthsBefore(m, -1)) months.push(m);

    const month = sql<string>`to_char(${payments.paidAt} at time zone ${sql.raw(`'${timeZone().replace(/'/g, '')}'`)}, 'YYYY-MM')`;
    const rows = await this.db
      .select({ month, amount: sql<string>`sum(${payments.amount})::numeric(14,2)::text` })
      .from(payments)
      .where(inPeriod(payments.paidAt, { from: `${first}-01`, to: addDays(`${monthsBefore(last, -1)}-01`, -1) }))
      .groupBy(month);
    const byMonth = new Map(rows.map((r) => [r.month, r.amount]));
    return months.map((m) => ({ month: m, amount: byMonth.get(m) ?? '0.00' }));
  }

  /** Отметки неотменённых уроков — как в отчёте по группе. */
  private async attendanceByGroup(period: PeriodDto) {
    const rows = await this.db
      .select({
        groupId: groups.id,
        groupName: groups.name,
        status: attendance.status,
        count: sql<number>`count(*)::int`,
      })
      .from(attendance)
      .innerJoin(lessons, eq(lessons.id, attendance.lessonId))
      .innerJoin(groups, eq(groups.id, lessons.groupId))
      .where(and(ne(lessons.status, 'cancelled'), inPeriod(lessons.startsAt, period)))
      .groupBy(groups.id, attendance.status);
    const result = new Map<string, { groupId: string; groupName: string; counts: AttendanceCounts }>();
    for (const { groupId, groupName, status, count } of rows) {
      const group = result.get(groupId) ?? { groupId, groupName, counts: countAttendance([]) };
      group.counts[status] = count;
      result.set(groupId, group);
    }
    return [...result.values()];
  }

  /** Часы неотменённых уроков от рабочих часов. Закрытая аудитория видна, только если в ней были уроки. */
  private async roomLoad(period: PeriodDto): Promise<DashboardDto['rooms']> {
    const count = sql<number>`count(${lessons.id})::int`;
    const rows = await this.db
      .select({
        roomId: rooms.id,
        roomName: rooms.name,
        lessons: count,
        minutes: sql<number>`coalesce(sum(extract(epoch from ${lessons.endsAt} - ${lessons.startsAt}) / 60), 0)::int`,
      })
      .from(rooms)
      .leftJoin(
        lessons,
        and(eq(lessons.roomId, rooms.id), ne(lessons.status, 'cancelled'), inPeriod(lessons.startsAt, period)),
      )
      .groupBy(rooms.id)
      .having(or(eq(rooms.isActive, true), sql`${count} > 0`))
      .orderBy(asc(rooms.name));
    const available = daysIn(period) * ROOM_HOURS_PER_DAY * 60;
    return rows
      .map((r) => ({ ...r, percent: Math.round((r.minutes / available) * 1000) / 10 }))
      .sort((a, b) => b.minutes - a.minutes);
  }
}
