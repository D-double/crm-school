import { BadRequestException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { FunctionDeclaration } from '@google/genai';
import { z, type ZodType } from 'zod';
import { toLocal } from '@crm/db';
import {
  ATTENDANCE_LABELS,
  DatePeriod,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  LessonsQuery,
  PAYMENT_METHOD_LABELS,
  ROOM_GAP_MINUTES,
  attendancePercent,
  checkSlotTime,
  countAttendance,
  formatMoney,
  formatPeriod,
  isMissed,
  isoDate,
  sumMoney,
  weekdayLabel,
  type AttendanceCounts,
  type AttendanceReportDto,
  type Balance,
  type GroupDto,
  type LessonDto,
  type Role,
} from '@crm/shared';
import { AttendanceService } from '../attendance/attendance.service';
import { BillingService } from '../billing/billing.service';
import type { AuthUser } from '../common/auth-user';
import { describeError } from '../common/describe-error';
import { parse } from '../common/parse';
import { DashboardService } from '../dashboard/dashboard.service';
import { timeZone } from '../env';
import { GroupsService } from '../groups/groups.service';
import { LeadsService } from '../leads/leads.service';
import { LessonsService } from '../lessons/lessons.service';
import { RoomsService } from '../rooms/rooms.service';

interface Tool {
  name: string;
  /** Что видит пользователь, пока инструмент работает */
  label: string;
  description: string;
  roles: readonly Role[];
  schema: ZodType;
  run: (actor: AuthUser, args: any) => Promise<Record<string, unknown>>;
}

const STAFF = ['admin', 'manager'] as const;
const WITH_GROUPS = ['admin', 'manager', 'teacher'] as const;
/** Больше строк модели не отдаём: итоги всё равно считает код, а не модель. */
const MAX_ROWS = 50;

const date = (what: string) => isoDate(`${what}: дата в формате ГГГГ-ММ-ДД`).describe(`${what}, ГГГГ-ММ-ДД`);
const period = z.object({ from: date('Начало периода, включительно'), to: date('Конец периода, включительно') });
const group = z.string().min(1).max(200).describe('Название группы, как его назвал пользователь');
const time = (what: string) =>
  z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, `${what}: время в формате ЧЧ:ММ`).describe(`${what}, ЧЧ:ММ`);
const student = z.string().min(1).max(200).describe('Имя и фамилия студента или их часть');

/**
 * Инструменты ассистента и MCP-сервера: только чтение и только через сервисы API.
 * Роль проверяется дважды: модель видит лишь инструменты своей роли, и execute сверяет роль ещё раз.
 * Телефоны и комментарии менеджеров наружу, в Gemini, не отправляются.
 */
@Injectable()
export class AssistantToolsService {
  private readonly logger = new Logger(AssistantToolsService.name);
  private readonly tools: Tool[];

  constructor(
    private readonly groups: GroupsService,
    private readonly lessons: LessonsService,
    private readonly leads: LeadsService,
    private readonly attendance: AttendanceService,
    private readonly billing: BillingService,
    private readonly dashboard: DashboardService,
    private readonly rooms: RoomsService,
  ) {
    this.tools = [
      {
        name: 'list_groups',
        label: 'Смотрю группы',
        description:
          'Группы, доступные пользователю: курс, преподаватель, даты, расписание по дням недели, кто сейчас учится.',
        roles: WITH_GROUPS,
        schema: z.object({}),
        run: async (actor) => limited((await this.groups.list(actor)).map(groupView)),
      },
      {
        name: 'search_students',
        label: 'Ищу студента',
        description:
          'Поиск студента по имени: в каких он группах. Преподаватель находит только студентов своих групп.',
        roles: WITH_GROUPS,
        schema: z.object({ student }),
        run: async (actor, args) =>
          limited(
            match(await this.studentsOf(actor), args.student).map(({ fullName, groups }) => ({ fullName, groups })),
          ),
      },
      {
        name: 'get_schedule',
        label: 'Смотрю расписание',
        description:
          'Уроки групп за период (не больше двух месяцев): дата, время, аудитория, преподаватель, статус. ' +
          'Пробных уроков лидов здесь нет.',
        roles: WITH_GROUPS,
        schema: period.extend({ group: group.optional() }),
        run: async (actor, { from, to, group }) => {
          const groupId = group ? (await this.groupByName(actor, group)).id : undefined;
          return limited((await this.lessons.list(actor, parse(LessonsQuery, { from, to, groupId }))).map(lessonView));
        },
      },
      {
        name: 'get_group_attendance',
        label: 'Считаю посещаемость',
        description:
          'Посещаемость за период: процент, сколько пропусков всего и у каждого студента, даты пропусков. ' +
          'Без group — сразу все доступные группы и общее число пропусков: не вызывай по одной группе.',
        roles: WITH_GROUPS,
        schema: period.extend({ group: group.optional() }),
        run: async (actor, { from, to, group }) => {
          const p = parse(DatePeriod, { from, to });
          if (group) {
            const { id } = await this.groupByName(actor, group);
            return attendanceView(await this.attendance.report(actor, id, p));
          }
          const all = (await this.groups.list(actor)).filter((g) => g.startDate <= to && (!g.endDate || g.endDate >= from));
          const reports = await Promise.all(all.map((g) => this.attendance.report(actor, g.id, p)));
          return {
            missedTotalAllGroups: reports.reduce((sum, r) => sum + r.absences.length, 0),
            ...limited(reports.map(attendanceView)),
          };
        },
      },
      {
        name: 'get_student_attendance',
        label: 'Смотрю посещаемость студента',
        description:
          'Посещаемость одного студента за период: процент, сколько пропусков, все отметки по урокам. ' +
          'Преподаватель видит только отметки в своих группах.',
        roles: WITH_GROUPS,
        schema: period.extend({ student }),
        run: async (actor, { from, to, student }) => {
          const { id, fullName, groups } = await this.studentByName(actor, student);
          const { percent, counts, items } = await this.attendance.forStudent(actor, id, parse(DatePeriod, { from, to }));
          return {
            fullName,
            groups,
            ...(items.length === 0
              ? { note: 'За период у студента нет ни одной отметки' }
              : {
                  percent,
                  ...countsView(counts),
                  marks: limited(items.map((i) => ({ date: i.date, group: i.groupName, mark: ATTENDANCE_LABELS[i.status] }))),
                }),
          };
        },
      },
      {
        name: 'find_free_rooms',
        label: 'Ищу свободные аудитории',
        description:
          `Свободные и занятые аудитории на дату и время. Перерыв ${ROOM_GAP_MINUTES} минут до соседних уроков уже учтён.`,
        roles: WITH_GROUPS,
        schema: z.object({ date: date('Дата'), startTime: time('Начало'), endTime: time('Конец') }),
        run: async (actor, { date, startTime, endTime }) => {
          const wrong = checkSlotTime(startTime, endTime);
          if (wrong) throw new BadRequestException(wrong);
          const all = await this.rooms.availability(date, startTime, endTime);
          return {
            date,
            time: `${startTime}–${endTime}`,
            free: all.filter((r) => r.lessons.length === 0).map((r) => ({ room: r.name, capacity: r.capacity })),
            busy: all
              .filter((r) => r.lessons.length > 0)
              .map((r) => ({
                room: r.name,
                lessons: r.lessons.map((l) => ({
                  time: `${l.startTime}–${l.endTime}`,
                  // Чужие группы преподавателю не показываем: для него аудитория просто занята
                  ...((actor.role !== 'teacher' || l.teacherId === actor.id) && { group: l.groupName }),
                })),
              })),
          };
        },
      },
      {
        name: 'list_leads',
        label: 'Смотрю лиды и пробные уроки',
        description:
          'Лиды (заявки) с этапами воронки. Фильтры: этап, даты создания, даты пробного урока. ' +
          'Для вопроса о пробных уроках за период передай trialFrom и trialTo без этапа.',
        roles: STAFF,
        schema: z.object({
          status: z
            .enum(LEAD_STATUSES)
            .optional()
            .describe('new — новый, contacted — связались, trial — пробный урок, paid — оплатил'),
          createdFrom: date('Лид создан не раньше').optional(),
          createdTo: date('Лид создан не позже').optional(),
          trialFrom: date('Пробный урок не раньше').optional(),
          trialTo: date('Пробный урок не позже').optional(),
        }),
        run: async (_, a) => {
          const within = (day: string | undefined, min?: string, max?: string) =>
            (!min && !max) || (!!day && (!min || day >= min) && (!max || day <= max));
          const found = (await this.leads.list({}))
            .map((l) => ({ ...l, created: toLocal(new Date(l.createdAt), timeZone()).date }))
            .filter(
              (l) =>
                (!a.status || l.status === a.status) &&
                within(l.created, a.createdFrom, a.createdTo) &&
                within(l.trialLessonAt?.slice(0, 10), a.trialFrom, a.trialTo),
            );
          if (a.trialFrom || a.trialTo) found.sort((x, y) => x.trialLessonAt!.localeCompare(y.trialLessonAt!));
          return {
            byStage: Object.fromEntries(
              LEAD_STATUSES.filter((s) => !a.status || s === a.status).map((s) => [
                LEAD_STATUS_LABELS[s],
                found.filter((l) => l.status === s).length,
              ]),
            ),
            ...limited(
              found.map((l) => ({
                fullName: l.fullName,
                stage: LEAD_STATUS_LABELS[l.status],
                course: l.courseName,
                manager: l.managerName,
                source: l.source,
                created: l.created,
                trialLessonAt: l.trialLessonAt?.replace('T', ' ') ?? null,
              })),
            ),
          };
        },
      },
      {
        name: 'list_debtors',
        label: 'Считаю долги',
        description:
          'Должники от большего долга к меньшему и общая сумма долга. Можно по одной группе и на конец прошлой даты.',
        roles: STAFF,
        schema: z.object({
          group: group.optional(),
          date: date('Долг на конец этого дня; без даты — на сегодня').optional(),
        }),
        run: async (actor, { group, date }) => {
          const groupId = group ? (await this.groupByName(actor, group)).id : undefined;
          const { totalDebt, items } = await this.billing.debtors({ groupId, date });
          return {
            totalDebt: formatMoney(totalDebt),
            ...limited(items.map((s) => ({ fullName: s.fullName, groups: s.groups, ...balanceView(s) }))),
          };
        },
      },
      {
        name: 'get_student_billing',
        label: 'Смотрю оплаты студента',
        description:
          'Деньги одного студента: начислено, оплачено, долг на сегодня, начисления по месяцам и история оплат.',
        roles: STAFF,
        schema: z.object({ student }),
        run: async (actor, { student }) => {
          const billing = await this.billing.student((await this.studentByName(actor, student)).id);
          return { fullName: billing.student.fullName, ...billingView(billing) };
        },
      },
      {
        name: 'list_payments',
        label: 'Смотрю оплаты',
        description: 'Оплаты всех студентов за период и их сумма (выручка).',
        roles: STAFF,
        schema: period,
        run: async (_, args) => {
          const rows = await this.billing.payments(parse(DatePeriod, args));
          return {
            total: formatMoney(sumMoney(rows.map((p) => p.amount))),
            ...limited(rows.map((p) => ({ fullName: p.studentName, ...paymentView(p) }))),
          };
        },
      },
      {
        name: 'get_dashboard_stats',
        label: 'Собираю цифры дашборда',
        description:
          'Сводка центра за период: новые лиды и воронка, выручка, активные студенты, долг на конец периода, ' +
          'посещаемость по всем группам, загрузка аудиторий. Подходит для сравнения групп между собой.',
        roles: ['admin'],
        schema: period,
        run: async (_, args) => {
          const d = await this.dashboard.get(parse(DatePeriod, args));
          return {
            newLeads: d.leads.created,
            funnel: d.leads.funnel.map((f) => ({
              stage: LEAD_STATUS_LABELS[f.status],
              now: f.current,
              reached: f.reached,
            })),
            activeStudentsToday: d.activeStudents,
            revenue: formatMoney(d.revenue.total),
            revenueByMonth: d.revenue.months.map((m) => ({ month: formatPeriod(m.month), amount: formatMoney(m.amount) })),
            debtAtPeriodEnd: formatMoney(d.debt.total),
            debtors: d.debt.debtors,
            attendancePercent: d.attendance.percent,
            attendanceByGroup: d.attendance.groups.map(({ groupId: _, ...g }) => g),
            rooms: d.rooms.map((r) => ({
              room: r.roomName,
              lessons: r.lessons,
              hours: r.minutes / 60,
              loadPercent: r.percent,
            })),
            previousPeriod: {
              ...d.previous,
              newLeads: d.leads.previousCreated,
              revenue: formatMoney(d.revenue.previousTotal),
              attendancePercent: d.attendance.previousPercent,
            },
          };
        },
      },
      {
        name: 'get_my_schedule',
        label: 'Смотрю ваше расписание',
        description: 'Уроки самого студента за период (не больше двух месяцев).',
        roles: ['student'],
        schema: period,
        run: async (actor, args) => limited((await this.lessons.list(actor, parse(LessonsQuery, args))).map(lessonView)),
      },
      {
        name: 'get_my_attendance',
        label: 'Смотрю вашу посещаемость',
        description: 'Посещаемость самого студента за период: процент, сколько пропусков и когда.',
        roles: ['student'],
        schema: period,
        run: async (actor, args) => {
          const p = parse(DatePeriod, args);
          const items = (await this.attendance.mine(actor)).items.filter((i) => i.date >= p.from && i.date <= p.to);
          const counts = countAttendance(items.map((i) => i.status));
          return {
            percent: attendancePercent(counts),
            ...countsView(counts),
            absences: limited(
              items
                .filter((i) => isMissed(i.status))
                .map((i) => ({ date: i.date, group: i.groupName, mark: ATTENDANCE_LABELS[i.status] })),
            ),
          };
        },
      },
      {
        name: 'get_my_billing',
        label: 'Смотрю ваши оплаты',
        description:
          'Деньги самого студента: начислено, оплачено, долг на сегодня, начисления по месяцам и история оплат.',
        roles: ['student'],
        schema: z.object({}),
        run: async (actor) => billingView(await this.billing.mine(actor)),
      },
    ];
  }

  /** Описания инструментов для модели: только те, что положены роли. */
  declarations(role: Role): FunctionDeclaration[] {
    return this.tools
      .filter((t) => t.roles.includes(role))
      .map(({ name, description, schema }) => {
        const { $schema: _, ...parametersJsonSchema } = z.toJSONSchema(schema);
        return { name, description, parametersJsonSchema };
      });
  }

  label(name: string): string {
    return this.tools.find((t) => t.name === name)?.label ?? 'Смотрю данные';
  }

  /** Выполняет инструмент от имени пользователя. Ошибка возвращается модели текстом, чтобы она её объяснила. */
  async execute(
    actor: AuthUser,
    name: string,
    args: unknown,
  ): Promise<{ ok: boolean; status: number; response: Record<string, unknown> }> {
    try {
      const tool = this.tools.find((t) => t.name === name);
      if (!tool || !tool.roles.includes(actor.role)) throw new ForbiddenException('Нет доступа к этим данным');
      const input = parse(tool.schema, args) as { from?: string; to?: string };
      const response = await tool.run(actor, input);
      // Период возвращаем явно: если модель ошиблась в датах, это будет видно в ответе
      return { ok: true, status: 200, response: input.from ? { period: { from: input.from, to: input.to }, ...response } : response };
    } catch (e) {
      if (e instanceof HttpException) return { ok: false, status: e.getStatus(), response: { error: e.message } };
      this.logger.error(`Инструмент ${name}: ${describeError(e)}`);
      return { ok: false, status: 500, response: { error: 'Не удалось получить данные' } };
    }
  }

  // ---------- поиск по названию: модель не знает и не придумывает id ----------

  /** Ищет только среди групп, доступных пользователю: чужая группа — «не найдена». */
  private async groupByName(actor: AuthUser, name: string): Promise<GroupDto> {
    const all = await this.groups.list(actor);
    const key = normalize(name);
    const exact = all.filter((g) => normalize(g.name) === key);
    const found = exact.length > 0 ? exact : all.filter((g) => key && normalize(g.name).includes(key));
    if (found.length === 1) return found[0];
    const names = (list: GroupDto[]) => list.slice(0, MAX_ROWS).map((g) => g.name).join(', ') || 'нет';
    throw new NotFoundException(
      found.length > 1
        ? `Подходит несколько групп, уточни у пользователя: ${names(found)}`
        : `Группы «${name}» нет среди доступных. Доступные группы: ${names(all)}`,
    );
  }

  private async studentByName(actor: AuthUser, name: string) {
    const found = match(await this.studentsOf(actor), name);
    if (found.length === 1) return found[0];
    if (found.length === 0) throw new NotFoundException(`Студента «${name}» нет среди доступных`);
    const names = found.slice(0, MAX_ROWS).map((s) => `${s.fullName} (${s.groups.join(', ') || 'без группы'})`);
    throw new BadRequestException(`Подходит несколько студентов, нужно уточнить: ${names.join('; ')}`);
  }

  private async studentsOf(actor: AuthUser): Promise<Array<{ id: string; fullName: string; groups: string[] }>> {
    if (actor.role === 'admin' || actor.role === 'manager') {
      const all = await this.billing.balances({});
      return all.map((s) => ({ id: s.studentId, fullName: s.fullName, groups: s.groups }));
    }
    const found = new Map<string, { id: string; fullName: string; groups: string[] }>();
    for (const g of await this.groups.list(actor)) {
      for (const s of g.students) {
        const known = found.get(s.id) ?? { ...s, groups: [] };
        known.groups.push(g.name);
        found.set(s.id, known);
      }
    }
    return [...found.values()];
  }
}

// ---------- вспомогательное ----------

/** Одинаковые на вид русские и латинские буквы: «Группа А» и «Группа A» — одно и то же. */
const LOOKALIKE: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
};
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[авеёкмнорстух]/g, (c) => LOOKALIKE[c])
    .replace(/[^\p{L}\p{N}]/gu, '');

function match<T extends { fullName: string }>(items: T[], query: string): T[] {
  const words = query.split(/\s+/).map(normalize).filter(Boolean);
  if (words.length === 0) return [];
  return items.filter((i) => words.every((w) => normalize(i.fullName).includes(w)));
}

/** Сколько строк всего и первые из них: модель знает настоящее количество, даже если показаны не все. */
const limited = <T>(items: T[]) => ({
  count: items.length,
  shown: Math.min(items.length, MAX_ROWS),
  items: items.slice(0, MAX_ROWS),
});

const groupView = (g: GroupDto) => ({
  name: g.name,
  status: { planned: 'набор', active: 'идёт', finished: 'завершена' }[g.status],
  course: g.courseName,
  teacher: g.teacherName,
  startDate: g.startDate,
  endDate: g.endDate,
  schedule: g.slots.map((s) => `${weekdayLabel(s.weekday)} ${s.startTime}–${s.endTime}, ${s.roomName}`),
  studentsCount: g.students.length,
  maxStudents: g.maxStudents,
  students: g.students.map((s) => s.fullName),
});

const lessonView = (l: LessonDto) => ({
  date: l.date,
  weekday: weekdayLabel(new Date(`${l.date}T00:00:00Z`).getUTCDay() || 7),
  time: `${l.startTime}–${l.endTime}`,
  group: l.groupName,
  course: l.courseName,
  room: l.roomName,
  teacher: l.teacherName,
  topic: l.topic,
  status: { planned: 'по плану', done: 'проведён', cancelled: 'отменён' }[l.status],
});

const attendanceView = (r: AttendanceReportDto) => ({
  group: r.groupName,
  lessonsHeld: r.lessonsHeld,
  lessonsMarked: r.lessonsMarked,
  // Без отметок «0 пропусков» прозвучало бы как «все ходили»
  ...(r.lessonsMarked === 0
    ? { note: r.lessonsHeld === 0 ? 'За период уроков не было' : 'Уроки были, но посещаемость не отмечена' }
    : {
        percent: r.percent,
        missedTotal: r.absences.length,
        missedExcused: r.absences.filter((a) => a.status === 'excused').length,
        students: r.students.map((s) => ({ fullName: s.fullName, percent: s.percent, ...countsView(s.counts) })),
        absences: limited(
          r.absences.map((a) => ({ date: a.date, fullName: a.fullName, mark: ATTENDANCE_LABELS[a.status] })),
        ),
      }),
});

const countsView = (c: AttendanceCounts) => ({
  attended: c.present,
  late: c.late,
  missedTotal: c.absent + c.excused,
  missedExcused: c.excused,
});

const balanceView = (b: Balance) => ({
  charged: formatMoney(b.charged),
  paid: formatMoney(b.paid),
  ...(b.debt.startsWith('-')
    ? { debt: formatMoney('0'), overpaid: formatMoney(b.debt.slice(1)) }
    : { debt: formatMoney(b.debt) }),
});

type PaymentRow = { amount: string; paidAt: string; method: keyof typeof PAYMENT_METHOD_LABELS };
const paymentView = (p: PaymentRow) => ({
  date: p.paidAt,
  amount: formatMoney(p.amount),
  method: PAYMENT_METHOD_LABELS[p.method],
});

const billingView = (b: {
  balance: Balance;
  charges: Array<{ period: string; groupName: string; amount: string }>;
  payments: PaymentRow[];
}) => ({
  ...balanceView(b.balance),
  charges: limited(
    b.charges.map((c) => ({ month: formatPeriod(c.period), group: c.groupName, amount: formatMoney(c.amount) })),
  ),
  payments: limited(b.payments.map(paymentView)),
});
