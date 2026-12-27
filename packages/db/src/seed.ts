/**
 * Сид демо-данных. Все люди вымышленные.
 * Пароли берутся только из .env (DEMO_*_PASSWORD), в коде их нет.
 * Повторный запуск безопасен: пользователи обновляются по email.
 */
import './env';
import { and, asc, eq, gte, inArray, lt } from 'drizzle-orm';
import { chargeMonths } from './billing';
import { createDb, type Db } from './client';
import { addDays, fromLocal, planLessons, toLocal } from './lesson-dates';
import { hashPassword } from './password';
import { attendance, courses, groupStudents, groups, leadStatusHistory, leads, lessons, payments, rooms, scheduleSlots, students, users } from './schema';

type Role = 'admin' | 'manager' | 'teacher' | 'student';

const DEMO_USERS: Array<{ email: string; fullName: string; phone: string; role: Role; birthDate?: string }> = [
  // Новый аккаунт добавьте и в isDemoAccount (packages/shared/src/users.ts)
  { email: 'admin@school.demo', fullName: 'Алиса Демидова', phone: '+998 90 000-00-01', role: 'admin' },
  { email: 'manager@school.demo', fullName: 'Марат Вымыслов', phone: '+998 90 000-00-02', role: 'manager' },
  { email: 'teacher1@school.demo', fullName: 'Тимур Примеров', phone: '+998 90 000-00-03', role: 'teacher' },
  { email: 'teacher2@school.demo', fullName: 'Ольга Тестова', phone: '+998 90 000-00-04', role: 'teacher' },
  { email: 'student1@school.demo', fullName: 'Иван Образцов', phone: '+998 90 000-00-11', role: 'student', birthDate: '2008-03-14' },
  { email: 'student2@school.demo', fullName: 'Дильноза Учебная', phone: '+998 90 000-00-12', role: 'student', birthDate: '2009-07-02' },
  { email: 'student3@school.demo', fullName: 'Пётр Шаблонов', phone: '+998 90 000-00-13', role: 'student', birthDate: '2007-11-20' },
  { email: 'student4@school.demo', fullName: 'Камила Демонстрова', phone: '+998 90 000-00-14', role: 'student', birthDate: '2010-01-09' },
  { email: 'student5@school.demo', fullName: 'Рустам Макетов', phone: '+998 90 000-00-15', role: 'student', birthDate: '2008-09-30' },
];

const PASSWORD_ENV: Record<Role, string> = {
  admin: 'DEMO_ADMIN_PASSWORD',
  manager: 'DEMO_MANAGER_PASSWORD',
  teacher: 'DEMO_TEACHER_PASSWORD',
  student: 'DEMO_STUDENT_PASSWORD',
};

function passwordFor(role: Role): string {
  const value = process.env[PASSWORD_ENV[role]];
  if (!value || value.length < 8) {
    throw new Error(`Задайте ${PASSWORD_ENV[role]} в .env (не короче 8 символов)`);
  }
  return value;
}

const DEMO_COURSES = [
  { name: 'Python для начинающих', level: 'Начальный', priceMonth: '900000', description: 'Основы программирования на Python.' },
  { name: 'Веб-разработка', level: 'Средний', priceMonth: '1200000', description: 'HTML, CSS и JavaScript на практике.' },
  { name: 'Разговорный английский', level: 'B1', priceMonth: '700000', description: 'Живая речь в небольших группах.' },
];

const DEMO_ROOMS = [
  { name: '101', capacity: 12 },
  { name: '102', capacity: 10 },
  { name: '201', capacity: 16 },
];

const DEMO_PERIOD = { startDate: '2026-12-07', endDate: '2027-05-30' };

/** Слот: день недели (1 — пн), начало, конец, аудитория. Студенты — номера из email. */
const DEMO_GROUPS: Array<{
  name: string;
  course: string;
  teacher: string;
  maxStudents: number;
  slots: Array<[number, string, string, string]>;
  students: number[];
}> = [
  {
    name: 'Python-1',
    course: 'Python для начинающих',
    teacher: 'teacher1@school.demo',
    maxStudents: 12,
    slots: [[1, '10:00', '11:30', '101'], [3, '10:00', '11:30', '101']],
    students: [1, 2],
  },
  {
    name: 'Python-2',
    course: 'Python для начинающих',
    teacher: 'teacher1@school.demo',
    maxStudents: 10,
    slots: [[2, '18:00', '19:30', '101'], [4, '18:00', '19:30', '101']],
    students: [3],
  },
  {
    name: 'Web-1',
    course: 'Веб-разработка',
    teacher: 'teacher2@school.demo',
    maxStudents: 10,
    slots: [[1, '16:00', '18:00', '102'], [5, '16:00', '18:00', '102']],
    students: [2, 4],
  },
  {
    name: 'English-1',
    course: 'Разговорный английский',
    teacher: 'teacher2@school.demo',
    maxStudents: 14,
    slots: [[2, '10:00', '11:00', '201'], [6, '11:00', '12:30', '201']],
    students: [1, 5],
  },
];

/** Курсы, аудитории, группы с уроками. Уже существующие записи не меняются. */
async function seedSchedule(db: Db): Promise<number> {
  const timeZone = process.env.APP_TIMEZONE || 'Asia/Tashkent';
  for (const c of DEMO_COURSES) {
    const found = await db.select({ id: courses.id }).from(courses).where(eq(courses.name, c.name));
    if (found.length === 0) await db.insert(courses).values(c);
  }
  await db.insert(rooms).values(DEMO_ROOMS).onConflictDoNothing({ target: rooms.name });

  const courseIds = new Map((await db.select().from(courses)).map((c) => [c.name, c.id]));
  const roomIds = new Map((await db.select().from(rooms)).map((r) => [r.name, r.id]));
  const userIds = new Map((await db.select({ id: users.id, email: users.email }).from(users)).map((u) => [u.email, u.id]));
  const studentIds = new Map((await db.select().from(students)).map((s) => [s.userId, s.id]));

  let created = 0;
  for (const g of DEMO_GROUPS) {
    const found = await db.select({ id: groups.id }).from(groups).where(eq(groups.name, g.name));
    if (found.length > 0) continue;
    await db.transaction(async (tx) => {
      const [group] = await tx
        .insert(groups)
        .values({
          name: g.name,
          courseId: courseIds.get(g.course)!,
          teacherId: userIds.get(g.teacher)!,
          maxStudents: g.maxStudents,
          status: 'active',
          ...DEMO_PERIOD,
        })
        .returning({ id: groups.id });
      const slots = g.slots.map(([weekday, startTime, endTime, room]) => ({
        weekday,
        startTime,
        endTime,
        roomId: roomIds.get(room)!,
      }));
      await tx.insert(scheduleSlots).values(slots.map((s) => ({ ...s, groupId: group.id })));
      const planned = planLessons(DEMO_PERIOD.startDate, DEMO_PERIOD.endDate, slots, timeZone);
      await tx.insert(lessons).values(planned.map((l) => ({ ...l, groupId: group.id })));
      await tx.insert(groupStudents).values(
        g.students.map((n) => ({
          groupId: group.id,
          studentId: studentIds.get(userIds.get(`student${n}@school.demo`)!)!,
          joinedAt: DEMO_PERIOD.startDate,
        })),
      );
    });
    created++;
  }
  return created;
}

const LEAD_STAGES = ['new', 'contacted', 'trial', 'paid'] as const;

/** Лиды: created — дата заявки, каждый следующий этап в истории — через два дня. trial — дата пробного урока. */
const DEMO_LEADS: Array<{
  fullName: string;
  phone: string;
  source: string;
  course: string;
  status: (typeof LEAD_STAGES)[number];
  created: string;
  trial?: string;
  comment?: string;
  noManager?: boolean;
}> = [
  { fullName: 'Глеб Черновиков', phone: '+998 90 000-01-01', source: 'Сайт', course: 'Python для начинающих', status: 'new', created: '2026-12-25', noManager: true },
  { fullName: 'Зарина Пробникова', phone: '+998 90 000-01-02', source: 'Instagram', course: 'Разговорный английский', status: 'new', created: '2026-12-24' },
  { fullName: 'Семён Набросков', phone: '+998 90 000-01-03', source: 'Звонок', course: 'Веб-разработка', status: 'new', created: '2026-12-23', noManager: true },
  { fullName: 'Нигора Заявкина', phone: '+998 90 000-01-04', source: 'Telegram', course: 'Python для начинающих', status: 'contacted', created: '2026-12-20', comment: 'Удобно заниматься вечером.' },
  { fullName: 'Лев Условный', phone: '+998 90 000-01-05', source: 'Рекомендация', course: 'Веб-разработка', status: 'contacted', created: '2026-12-19', comment: 'Просит перезвонить после праздников.' },
  { fullName: 'Мадина Эскизова', phone: '+998 90 000-01-06', source: 'Сайт', course: 'Разговорный английский', status: 'contacted', created: '2026-12-18' },
  { fullName: 'Фёдор Прототипов', phone: '+998 90 000-01-07', source: 'Instagram', course: 'Python для начинающих', status: 'trial', created: '2026-12-16', trial: '2027-01-05T18:00' },
  { fullName: 'Севара Моделева', phone: '+998 90 000-01-08', source: 'Telegram', course: 'Разговорный английский', status: 'trial', created: '2026-12-15', trial: '2027-01-09T11:00', comment: 'Хочет проверить уровень.' },
  { fullName: 'Артём Болванкин', phone: '+998 90 000-01-09', source: 'Рекомендация', course: 'Python для начинающих', status: 'paid', created: '2026-12-10', trial: '2026-12-15T18:00' },
  { fullName: 'Лола Заготовкина', phone: '+998 90 000-01-10', source: 'Сайт', course: 'Веб-разработка', status: 'paid', created: '2026-12-09', trial: '2026-12-14T16:00', comment: 'Оплатила первый месяц.' },
];

/** Лиды с историей этапов. Лид с таким телефоном уже есть — не трогаем. */
async function seedLeads(db: Db): Promise<number> {
  const timeZone = process.env.APP_TIMEZONE || 'Asia/Tashkent';
  const courseIds = new Map((await db.select().from(courses)).map((c) => [c.name, c.id]));
  const [manager] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'manager@school.demo'));

  let created = 0;
  for (const l of DEMO_LEADS) {
    const found = await db.select({ id: leads.id }).from(leads).where(eq(leads.phone, l.phone));
    if (found.length > 0) continue;
    await db.transaction(async (tx) => {
      const createdAt = fromLocal(l.created, '10:00', timeZone);
      const [trialDate, trialTime] = l.trial?.split('T') ?? [];
      const [lead] = await tx
        .insert(leads)
        .values({
          fullName: l.fullName,
          phone: l.phone,
          source: l.source,
          courseId: courseIds.get(l.course)!,
          managerId: l.noManager ? null : manager.id,
          status: l.status,
          trialLessonAt: trialDate ? fromLocal(trialDate, trialTime, timeZone) : null,
          comment: l.comment,
          createdAt,
        })
        .returning({ id: leads.id });
      const passed = LEAD_STAGES.slice(0, LEAD_STAGES.indexOf(l.status) + 1);
      await tx.insert(leadStatusHistory).values(
        passed.map((toStatus, i) => ({
          leadId: lead.id,
          fromStatus: i > 0 ? passed[i - 1] : null,
          toStatus,
          changedBy: manager.id,
          changedAt: new Date(createdAt.getTime() + i * 2 * 86_400_000),
        })),
      );
    });
    created++;
  }
  return created;
}

type Mark = (typeof attendance.$inferInsert)['status'];
/** Отметки по кругу. У Ивана Образцова 8 уроков за две недели и 2 пропуска — посещаемость 75%. */
const DEMO_MARKS: Record<string, Mark[]> = {
  'student1@school.demo': ['present', 'present', 'absent', 'present', 'late', 'present', 'absent', 'present'],
  'student2@school.demo': ['present', 'late', 'present', 'present', 'excused'],
  'student3@school.demo': ['present', 'absent', 'present', 'present'],
  'student4@school.demo': ['present', 'present', 'present', 'late'],
  'student5@school.demo': ['absent', 'present', 'excused', 'present'],
};

/** Отметки за последние две недели. Если в демо-группах отметки уже есть — ничего не меняем. */
async function seedAttendance(db: Db): Promise<number> {
  const timeZone = process.env.APP_TIMEZONE || 'Asia/Tashkent';
  const names = DEMO_GROUPS.map((g) => g.name);
  const existing = await db
    .select({ id: attendance.id })
    .from(attendance)
    .innerJoin(lessons, eq(lessons.id, attendance.lessonId))
    .innerJoin(groups, eq(groups.id, lessons.groupId))
    .where(inArray(groups.name, names))
    .limit(1);
  if (existing.length > 0) return 0;

  const now = new Date();
  const from = fromLocal(addDays(toLocal(now, timeZone).date, -13), '00:00', timeZone);
  const rows = await db
    .select({
      email: users.email,
      studentId: students.id,
      joinedAt: groupStudents.joinedAt,
      lessonId: lessons.id,
      startsAt: lessons.startsAt,
      endsAt: lessons.endsAt,
      status: lessons.status,
      teacherId: groups.teacherId,
    })
    .from(lessons)
    .innerJoin(groups, eq(groups.id, lessons.groupId))
    .innerJoin(groupStudents, eq(groupStudents.groupId, groups.id))
    .innerJoin(students, eq(students.id, groupStudents.studentId))
    .innerJoin(users, eq(users.id, students.userId))
    .where(and(inArray(groups.name, names), gte(lessons.startsAt, from), lt(lessons.endsAt, now)))
    .orderBy(asc(lessons.startsAt));

  const seen = new Map<string, number>();
  const marks: Array<typeof attendance.$inferInsert> = [];
  for (const r of rows) {
    const pattern = DEMO_MARKS[r.email];
    if (!pattern || r.status === 'cancelled' || toLocal(r.startsAt, timeZone).date < r.joinedAt) continue;
    const n = seen.get(r.email) ?? 0;
    seen.set(r.email, n + 1);
    marks.push({
      lessonId: r.lessonId,
      studentId: r.studentId,
      status: pattern[n % pattern.length],
      markedBy: r.teacherId,
      markedAt: r.endsAt,
    });
  }
  if (marks.length > 0) await db.insert(attendance).values(marks);
  return marks.length;
}

/**
 * Пример для проверки долга: курс 500 000 в месяц, учёба ноябрь–декабрь 2026, оплачено 700 000 → долг 300 000.
 * Группа заканчивается в декабре, поэтому сумма со временем не меняется.
 */
const DEBT_EXAMPLE = {
  course: { name: 'Математика', level: 'Базовый', priceMonth: '500000', description: 'Школьная математика с нуля.' },
  group: { name: 'Math-1', startDate: '2026-11-02', endDate: '2026-12-31', maxStudents: 10 },
  student: { fullName: 'Расчёт Примеров', phone: '+998 90 000-02-01' },
};

type DemoPayment = [amount: string, date: string, method: (typeof payments.$inferInsert)['method'], comment?: string];
/** У студентов разное состояние: долг, полная оплата, ни одной оплаты, переплата. */
const DEMO_PAYMENTS: Record<string, DemoPayment[]> = {
  '+998 90 000-02-01': [['500000', '2026-11-05', 'cash', 'За ноябрь'], ['200000', '2026-12-10', 'card', 'Часть за декабрь']],
  'student1@school.demo': [['900000', '2026-12-08', 'card', 'Python за декабрь']],
  'student2@school.demo': [['900000', '2026-12-08', 'cash'], ['1200000', '2026-12-14', 'transfer']],
  'student4@school.demo': [['1500000', '2026-12-09', 'transfer', 'С авансом за январь']],
  'student5@school.demo': [['700000', '2026-12-12', 'cash']],
};

/** Пример долга, начисления по текущий месяц и оплаты. Студентов, у которых оплаты уже есть, не трогаем. */
async function seedBilling(db: Db): Promise<{ charged: number; paid: number }> {
  const timeZone = process.env.APP_TIMEZONE || 'Asia/Tashkent';
  const { course, group, student } = DEBT_EXAMPLE;
  const found = await db.select({ id: students.id }).from(students).where(eq(students.phone, student.phone));
  if (found.length === 0) {
    await db.transaction(async (tx) => {
      const [{ courseId }] = await tx.insert(courses).values(course).returning({ courseId: courses.id });
      const [{ groupId }] = await tx
        .insert(groups)
        .values({ ...group, courseId, status: 'active' })
        .returning({ groupId: groups.id });
      const [{ studentId }] = await tx.insert(students).values(student).returning({ studentId: students.id });
      await tx.insert(groupStudents).values({ groupId, studentId, joinedAt: group.startDate });
    });
  }

  const charged = await chargeMonths(db, { toMonth: toLocal(new Date(), timeZone).date.slice(0, 7) });

  const [manager] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'manager@school.demo'));
  const people = await db
    .select({ id: students.id, phone: students.phone, email: users.email })
    .from(students)
    .leftJoin(users, eq(users.id, students.userId));
  let paid = 0;
  for (const [key, list] of Object.entries(DEMO_PAYMENTS)) {
    const person = people.find((p) => p.email === key || p.phone === key);
    if (!person || (await db.$count(payments, eq(payments.studentId, person.id))) > 0) continue;
    await db.insert(payments).values(
      list.map(([amount, date, method, comment]) => ({
        studentId: person.id,
        amount,
        paidAt: fromLocal(date, '12:00', timeZone),
        method,
        comment,
        acceptedBy: manager.id,
      })),
    );
    paid += list.length;
  }
  return { charged, paid };
}

async function main() {
  const { db, pool } = createDb(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL, 1);

  // Хешируем один раз на роль
  const hashes = {} as Record<Role, string>;
  for (const role of Object.keys(PASSWORD_ENV) as Role[]) hashes[role] = await hashPassword(passwordFor(role));

  for (const u of DEMO_USERS) {
    const [row] = await db
      .insert(users)
      .values({ email: u.email, fullName: u.fullName, phone: u.phone, role: u.role, passwordHash: hashes[u.role] })
      .onConflictDoUpdate({
        target: users.email,
        set: { fullName: u.fullName, phone: u.phone, role: u.role, passwordHash: hashes[u.role], isActive: true },
      })
      .returning({ id: users.id });

    if (u.role === 'student') {
      const existing = await db.select({ id: students.id }).from(students).where(eq(students.userId, row.id));
      if (existing.length === 0) {
        await db.insert(students).values({
          userId: row.id,
          fullName: u.fullName,
          phone: u.phone,
          birthDate: u.birthDate,
          status: 'active',
        });
      }
    }
  }

  const createdGroups = await seedSchedule(db);
  const createdLeads = await seedLeads(db);
  const createdMarks = await seedAttendance(db);
  const billing = await seedBilling(db);

  await pool.end();
  console.log(`Сид выполнен: ${DEMO_USERS.length} демо-пользователей (1 админ, 1 менеджер, 2 преподавателя, 5 студентов)`);
  console.log(`Расписание: ${DEMO_COURSES.length} курса, ${DEMO_ROOMS.length} аудитории, ${DEMO_GROUPS.length} группы (новых групп: ${createdGroups})`);
  console.log(`Лиды: ${DEMO_LEADS.length} (новых: ${createdLeads})`);
  console.log(`Посещаемость за две недели: новых отметок ${createdMarks}`);
  console.log(`Деньги: новых начислений ${billing.charged}, новых оплат ${billing.paid}`);
}

main().catch((e) => {
  console.error('Ошибка сида:', e.message);
  process.exit(1);
});
