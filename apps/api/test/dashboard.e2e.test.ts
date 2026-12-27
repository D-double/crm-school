/**
 * Дашборд админа: цифры из базы совпадают с данными разделов (SPEC.md, раздел 6.4).
 * Данные теста лежат в марте 2001 года: других записей там нет, поэтому цифры точные.
 */
import type { INestApplication } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import {
  attendance, charges, courses, createDb, fromLocal, groups, groupStudents, leads, lessons, payments, rooms, students, toLocal,
} from '@crm/db';
import { sumMoney, type DashboardDto } from '@crm/shared';
import { createApp } from '../src/create-app';

const RUN = `${Date.now().toString(36)}${process.pid}`;
const { db, pool } = createDb(process.env.DATABASE_URL, 2);
const at = (date: string, time: string) => fromLocal(date, time, 'Asia/Tashkent');
const MARCH = 'from=2001-03-01&to=2001-03-31';

let app: INestApplication;
const cookie: Record<string, string> = {};
let courseId: string;
let roomId: string;
const groupIds: string[] = [];
const studentIds: string[] = [];
const leadIds: string[] = [];

const get = (path: string, as = 'admin') => request(app.getHttpServer()).get(`/api${path}`).set('Cookie', cookie[as]);
const dashboard = async (query: string): Promise<DashboardDto> => (await get(`/dashboard?${query}`).expect(200)).body;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await Promise.all(
    (['admin', 'manager', 'teacher1', 'student1'] as const).map(async (who) => {
      const password = process.env[`DEMO_${who.replace('1', '').toUpperCase()}_PASSWORD`]!;
      const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email: `${who}@school.demo`, password }).expect(200);
      cookie[who] = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0].split(';')[0];
    }),
  );

  // Лиды: 5 в марте (границы — по местному времени), 1 в феврале, 1 в апреле
  const lead = (status: 'new' | 'contacted' | 'trial' | 'paid', date: string, time = '12:00') => ({
    fullName: `Лид ${RUN}`, status, createdAt: at(date, time),
  });
  const leadRows = await db
    .insert(leads)
    .values([
      lead('new', '2001-03-01', '00:00'),
      lead('contacted', '2001-03-10'),
      lead('trial', '2001-03-11'),
      lead('trial', '2001-03-12'),
      lead('paid', '2001-03-31', '23:59'),
      lead('paid', '2001-02-28', '23:59'),
      lead('paid', '2001-04-01', '00:00'),
    ])
    .returning({ id: leads.id });
  leadIds.push(...leadRows.map((l) => l.id));

  [{ id: courseId }] = await db.insert(courses).values({ name: `Даш-${RUN}`, priceMonth: '100' }).returning({ id: courses.id });
  [{ id: roomId }] = await db.insert(rooms).values({ name: `Д-${RUN}`, capacity: 5 }).returning({ id: rooms.id });
  for (const name of ['A', 'B']) {
    const [g] = await db
      .insert(groups)
      .values({ name: `${name}-${RUN}`, courseId, startDate: '2001-01-01', endDate: '2001-12-31', status: 'finished' })
      .returning({ id: groups.id });
    groupIds.push(g.id);
  }
  const studentRows = await db
    .insert(students)
    .values(['Первый', 'Второй'].map((n) => ({ fullName: `${n} ${RUN}` })))
    .returning({ id: students.id });
  studentIds.push(...studentRows.map((s) => s.id));
  const enrollments = await db
    .insert(groupStudents)
    .values(groupIds.flatMap((groupId) => studentIds.map((studentId) => ({ groupId, studentId, joinedAt: '2001-01-01' }))))
    .returning({ id: groupStudents.id, studentId: groupStudents.studentId });
  const [first, second] = studentIds.map((id) => enrollments.find((e) => e.studentId === id)!.id);
  await db.insert(charges).values([
    { enrollmentId: first, period: '2001-02-01', amount: '100' },
    { enrollmentId: first, period: '2001-03-01', amount: '500' },
    { enrollmentId: first, period: '2001-04-01', amount: '1000' },
    { enrollmentId: second, period: '2001-03-01', amount: '100' }, // заплатил 200.20 — переплата, не должник
  ]);

  await db.insert(payments).values([
    { studentId: studentIds[0], amount: '100.10', method: 'cash', paidAt: at('2001-03-01', '00:00') },
    { studentId: studentIds[1], amount: '200.20', method: 'card', paidAt: at('2001-03-31', '23:59') },
    { studentId: studentIds[0], amount: '50', method: 'cash', paidAt: at('2001-02-28', '23:59') },
    { studentId: studentIds[0], amount: '999', method: 'cash', paidAt: at('2001-04-01', '00:00') },
  ]);

  // Уроки: A — 3 часа и ещё отменённый, B — 1 час, всего 4 часа в марте
  const lessonRows = await db
    .insert(lessons)
    .values(
      ([
        [0, '2001-03-05', '10:00', '12:00', 'done'],
        [0, '2001-03-06', '10:00', '11:00', 'done'],
        [0, '2001-03-07', '10:00', '12:00', 'cancelled'],
        [1, '2001-03-08', '10:00', '11:00', 'done'],
        [1, '2001-04-02', '10:00', '11:00', 'done'],
      ] as const).map(([g, date, start, end, status]) => ({
        groupId: groupIds[g], roomId, startsAt: at(date, start), endsAt: at(date, end), status,
      })),
    )
    .returning({ id: lessons.id });
  const mark = (lesson: number, student: number, status: 'present' | 'absent' | 'late' | 'excused') => ({
    lessonId: lessonRows[lesson].id, studentId: studentIds[student], status,
  });
  await db.insert(attendance).values([
    mark(0, 0, 'present'), mark(0, 1, 'late'), mark(1, 0, 'present'), mark(1, 1, 'absent'), // A: 3 из 4
    mark(2, 0, 'absent'), // отменённый урок не считается
    mark(3, 0, 'present'), mark(3, 1, 'present'), // B: 2 из 2
    mark(4, 0, 'absent'), // апрель
  ]);
});

afterAll(async () => {
  if (leadIds.length) await db.delete(leads).where(inArray(leads.id, leadIds));
  if (studentIds.length) await db.delete(students).where(inArray(students.id, studentIds));
  if (groupIds.length) await db.delete(groups).where(inArray(groups.id, groupIds));
  if (roomId) await db.delete(rooms).where(eq(rooms.id, roomId));
  if (courseId) await db.delete(courses).where(eq(courses.id, courseId));
  await pool.end();
  await app?.close();
});

it('лиды и конверсия по этапам, границы периода по времени центра', async () => {
  const d = await dashboard(MARCH);
  expect(d.leads.created).toBe(5);
  expect(d.leads.previousCreated).toBe(1);
  expect(d.previous).toEqual({ from: '2001-01-29', to: '2001-02-28' });
  expect(d.leads.funnel).toEqual([
    { status: 'new', current: 1, reached: 5 },
    { status: 'contacted', current: 1, reached: 4 },
    { status: 'trial', current: 2, reached: 3 },
    { status: 'paid', current: 1, reached: 1 },
  ]);
});

it('выручка совпадает с оплатами за период, пустые месяцы — нули', async () => {
  const d = await dashboard(MARCH);
  expect(d.revenue).toMatchObject({ total: '300.30', previousTotal: '50.00' });
  const list = (await get(`/payments?${MARCH}`, 'manager').expect(200)).body;
  expect(list).toHaveLength(2);
  expect(sumMoney(list.map((p: any) => p.amount))).toBe(d.revenue.total);

  expect(d.revenue.months).toHaveLength(12);
  expect(d.revenue.months[0]).toEqual({ month: '2000-04', amount: '0.00' });
  expect(d.revenue.months.slice(-2)).toEqual([{ month: '2001-02', amount: '50.00' }, { month: '2001-03', amount: '300.30' }]);
  expect((await dashboard('from=2000-01-10&to=2001-03-31')).revenue.months).toHaveLength(15);
});

it('посещаемость совпадает с отчётом по группе, отменённые уроки не считаются', async () => {
  const d = await dashboard(MARCH);
  expect(d.attendance.percent).toBe(83); // 5 из 6
  expect(d.attendance.previousPercent).toBeNull();
  expect(d.attendance.groups.map((g) => [g.groupId, g.percent, g.marked, g.missed])).toEqual([
    [groupIds[1], 100, 2, 0],
    [groupIds[0], 75, 4, 1],
  ]);
  for (const g of d.attendance.groups) {
    expect((await get(`/groups/${g.groupId}/attendance?${MARCH}`).expect(200)).body.percent).toBe(g.percent);
  }
});

it('загрузка аудитории: 4 часа из 31 × 12', async () => {
  const room = (await dashboard(MARCH)).rooms.find((r) => r.roomId === roomId);
  expect(room).toMatchObject({ lessons: 3, minutes: 240, percent: 1.1 });
});

it('долг — на конец выбранного периода', async () => {
  const debt = async (query: string) => {
    const { total, debtors, top } = (await dashboard(query)).debt;
    return [total, debtors, top.map((s) => s.studentId)];
  };
  const first = [studentIds[0]];
  expect(await debt('from=2001-01-01&to=2001-01-31')).toEqual(['0.00', 0, []]);
  expect(await debt('from=2001-02-01&to=2001-02-28')).toEqual(['50.00', 1, first]); // 100 − 50
  expect(await debt(MARCH)).toEqual(['449.90', 1, first]); // 600 − 150.10
  expect(await debt('from=2001-04-01&to=2001-04-30')).toEqual(['450.90', 1, first]); // 1600 − 1149.10

  // Та же цифра в разделе оплат, в том числе с фильтром по группе
  const page = (await get('/balances/debtors?date=2001-03-31', 'manager').expect(200)).body;
  expect(page).toMatchObject({ totalDebt: '449.90', items: [{ charged: '600.00', paid: '150.10', debt: '449.90' }] });
  const byGroup = (await get(`/balances?date=2001-03-31&groupId=${groupIds[0]}`).expect(200)).body;
  expect(byGroup.map((s: any) => s.debt).sort()).toEqual(['-100.20', '449.90']);
  await get('/balances/debtors?date=2001-02-31').expect(400);
});

it('период по сегодня: долг и активные студенты совпадают с разделом оплат и базой', async () => {
  const today = toLocal(new Date(), 'Asia/Tashkent').date;
  const d = await dashboard(`from=${today.slice(0, 7)}-01&to=${today}`);
  const debtors = (await get('/balances/debtors').expect(200)).body;
  expect(d.debt).toEqual({ total: debtors.totalDebt, debtors: debtors.items.length, top: debtors.items.slice(0, 5) });
  expect(d.activeStudents).toBe(await db.$count(students, eq(students.status, 'active')));
});

it('доступ только админу, неверный период — 400', async () => {
  for (const [who, status] of [['admin', 200], ['manager', 403], ['teacher1', 403], ['student1', 403]] as const) {
    expect([who, (await get(`/dashboard?${MARCH}`, who)).status]).toEqual([who, status]);
  }
  await request(app.getHttpServer()).get(`/api/dashboard?${MARCH}`).expect(401);
  await get('/dashboard').expect(400);
  await get('/dashboard?from=2001-03-31&to=2001-03-01').expect(400);
  await get('/payments?from=2001-03-31').expect(400);
});
