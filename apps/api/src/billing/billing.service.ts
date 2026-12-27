import { BadRequestException, Injectable, Logger, NotFoundException, type OnApplicationShutdown } from '@nestjs/common';
import { and, asc, desc, eq, exists, lt, lte, sql, type SQL } from 'drizzle-orm';
import {
  addDays,
  chargeMonths,
  charges,
  courses,
  fromLocal,
  groupStudents,
  groups,
  payments,
  studentBalance,
  students,
  toLocal,
  users,
  type Db,
} from '@crm/db';
import { sumMoney } from '@crm/shared';
import type {
  BalancesQuery,
  ChargeDto,
  DebtorsDto,
  MyBillingDto,
  PaymentDto,
  PaymentInput,
  PaymentsQuery,
  StudentBalanceDto,
  StudentBillingDto,
} from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { describeError } from '../common/describe-error';
import { inPeriod } from '../common/period';
import { InjectDb } from '../db/db.module';
import { timeZone } from '../env';

const HOUR = 3_600_000;
const today = () => toLocal(new Date(), timeZone()).date;
const currentMonth = () => today().slice(0, 7);

@Injectable()
export class BillingService implements OnApplicationShutdown {
  private readonly logger = new Logger(BillingService.name);
  private timer?: NodeJS.Timeout;

  constructor(@InjectDb() private readonly db: Db) {}

  // ---------- начисления ----------

  /** При запуске API и затем раз в час досоздаёт недостающие начисления по текущий месяц включительно. */
  startAutoCharge() {
    const run = () =>
      this.chargeMissing()
        .then((created) => created > 0 && this.logger.log(`Создано начислений: ${created}`))
        .catch((e) => this.logger.error(`Не удалось создать начисления: ${describeError(e)}`));
    void run();
    this.timer = setInterval(run, HOUR);
    this.timer.unref();
  }

  /** Недостающие начисления по текущий месяц включительно. Повторный запуск ничего не задваивает. */
  chargeMissing(): Promise<number> {
    return chargeMonths(this.db, { toMonth: currentMonth() });
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async run(period: string): Promise<{ created: number }> {
    if (period > currentMonth()) throw new BadRequestException('Начислить за будущий месяц нельзя');
    return { created: await chargeMonths(this.db, { fromMonth: period, toMonth: period }) };
  }

  // ---------- оплаты ----------

  payments({ from, to }: PaymentsQuery): Promise<PaymentDto[]> {
    if (!from || !to) return this.findPayments(undefined, 100);
    return this.findPayments(inPeriod(payments.paidAt, { from, to }));
  }

  async pay(actor: AuthUser, { paidAt, ...input }: PaymentInput): Promise<PaymentDto> {
    if (paidAt > today()) throw new BadRequestException('Дата оплаты не может быть в будущем');
    if ((await this.db.$count(students, eq(students.id, input.studentId))) === 0) {
      throw new BadRequestException('Студент не найден');
    }
    const [row] = await this.db
      .insert(payments)
      .values({
        ...input,
        acceptedBy: actor.id,
        // Менеджер вводит только дату; за сегодня пишем точное время, за прошлые дни — полдень
        paidAt: paidAt === today() ? new Date() : fromLocal(paidAt, '12:00', timeZone()),
      })
      .returning({ id: payments.id });
    return (await this.findPayments(eq(payments.id, row.id)))[0];
  }

  // ---------- долг: v_student_balance, на прошлую дату — та же формула с отсечкой ----------

  balances({ groupId, date }: BalancesQuery): Promise<StudentBalanceDto[]> {
    return this.findBalances(this.balanceOn(date), this.inGroup(groupId), asc(students.fullName));
  }

  /** Должники, самый большой долг сверху. */
  async debtors({ groupId, date }: BalancesQuery): Promise<DebtorsDto> {
    const balance = this.balanceOn(date);
    const items = await this.findBalances(
      balance,
      and(sql`${balance.debt} > 0`, this.inGroup(groupId)),
      desc(balance.debt),
      asc(students.fullName),
    );
    return { totalDebt: sumMoney(items.map((s) => s.debt)), items };
  }

  async student(id: string): Promise<StudentBillingDto> {
    const [[row], chargeRows, paymentRows] = await Promise.all([
      this.findBalances(this.balanceOn(), eq(students.id, id)),
      this.findCharges(id),
      this.findPayments(eq(payments.studentId, id)),
    ]);
    if (!row) throw new NotFoundException('Студент не найден');
    const { fullName, phone, charged, paid, debt } = row;
    return {
      student: { id, fullName, phone },
      balance: { charged, paid, debt },
      charges: chargeRows,
      payments: paymentRows,
    };
  }

  /** Студент берётся только из сессии, поэтому чужие оплаты запросить нельзя. */
  async mine(actor: AuthUser): Promise<MyBillingDto> {
    if (!actor.studentId) return { balance: { charged: '0', paid: '0', debt: '0' }, charges: [], payments: [] };
    const all = await this.student(actor.studentId);
    return {
      balance: all.balance,
      charges: all.charges,
      payments: all.payments.map(({ id, amount, paidAt, method }) => ({ id, amount, paidAt, method })),
    };
  }

  // ---------- внутреннее ----------

  /** Студенты, которые учатся или учились в группе: долг ушедших тоже нужно видеть. */
  private inGroup(groupId?: string): SQL | undefined {
    if (!groupId) return undefined;
    return exists(
      this.db
        .select({ x: sql`1` })
        .from(groupStudents)
        .where(and(eq(groupStudents.studentId, students.id), eq(groupStudents.groupId, groupId))),
    );
  }

  /**
   * Начислено, оплачено и долг каждого студента. На сегодня — представление v_student_balance.
   * На прошлую дату — та же формула, но только начисления за месяцы и оплаты по эту дату включительно.
   */
  private balanceOn(date?: string) {
    if (!date || date >= today()) return this.db.select().from(studentBalance).as('balance');
    const charged = this.db
      .select({ studentId: groupStudents.studentId, sum: sql<string>`sum(${charges.amount})`.as('charged_sum') })
      .from(charges)
      .innerJoin(groupStudents, eq(groupStudents.id, charges.enrollmentId))
      .where(lte(charges.period, date))
      .groupBy(groupStudents.studentId)
      .as('charged_on');
    const paid = this.db
      .select({ studentId: payments.studentId, sum: sql<string>`sum(${payments.amount})`.as('paid_sum') })
      .from(payments)
      .where(lt(payments.paidAt, fromLocal(addDays(date, 1), '00:00', timeZone())))
      .groupBy(payments.studentId)
      .as('paid_on');
    const zero = (v: SQL.Aliased<string>) => sql`coalesce(${v}, 0)`;
    return this.db
      .select({
        studentId: sql<string>`${students.id}`.as('student_id'),
        charged: sql<string>`${zero(charged.sum)}::numeric(12,2)`.as('charged'),
        paid: sql<string>`${zero(paid.sum)}::numeric(12,2)`.as('paid'),
        debt: sql<string>`(${zero(charged.sum)} - ${zero(paid.sum)})::numeric(12,2)`.as('debt'),
      })
      .from(students)
      .leftJoin(charged, eq(charged.studentId, students.id))
      .leftJoin(paid, eq(paid.studentId, students.id))
      .as('balance');
  }

  private findBalances(balance: ReturnType<BillingService['balanceOn']>, where: SQL | undefined, ...order: SQL[]): Promise<StudentBalanceDto[]> {
    return this.db
      .select({
        studentId: students.id,
        fullName: students.fullName,
        phone: students.phone,
        groups: sql<string[]>`array(
          select g.name from group_students gs join groups g on g.id = gs.group_id
          where gs.student_id = ${students.id} order by g.name
        )`,
        charged: balance.charged,
        paid: balance.paid,
        debt: balance.debt,
      })
      .from(balance)
      .innerJoin(students, eq(students.id, balance.studentId))
      .where(where)
      .orderBy(...order);
  }

  private async findCharges(studentId: string): Promise<ChargeDto[]> {
    const rows = await this.db
      .select({
        id: charges.id,
        period: charges.period,
        groupName: groups.name,
        courseName: courses.name,
        amount: charges.amount,
      })
      .from(charges)
      .innerJoin(groupStudents, eq(groupStudents.id, charges.enrollmentId))
      .innerJoin(groups, eq(groups.id, groupStudents.groupId))
      .innerJoin(courses, eq(courses.id, groups.courseId))
      .where(eq(groupStudents.studentId, studentId))
      .orderBy(desc(charges.period), asc(groups.name));
    return rows.map((r) => ({ ...r, period: r.period.slice(0, 7) }));
  }

  private async findPayments(where: SQL | undefined, limit?: number): Promise<PaymentDto[]> {
    const query = this.db
      .select({
        id: payments.id,
        studentId: payments.studentId,
        studentName: students.fullName,
        amount: payments.amount,
        paidAt: payments.paidAt,
        method: payments.method,
        acceptedBy: users.fullName,
        comment: payments.comment,
      })
      .from(payments)
      .innerJoin(students, eq(students.id, payments.studentId))
      .leftJoin(users, eq(users.id, payments.acceptedBy))
      .where(where)
      .orderBy(desc(payments.paidAt), desc(payments.id));
    const rows = await (limit ? query.limit(limit) : query);
    return rows.map((r) => ({ ...r, paidAt: toLocal(r.paidAt, timeZone()).date }));
  }
}
