/**
 * Начисления, оплаты и долг (SPEC.md, разделы 4, 6.2 и 11).
 * Данные теста создаются с уникальной меткой и в конце удаляются.
 */
import type { INestApplication } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { addDays, chargeMonths, courses, createDb, groupStudents, groups, students, toLocal, users } from '@crm/db';
import { formatMoney } from '@crm/shared';
import { BillingService } from '../src/billing/billing.service';
import { createApp } from '../src/create-app';

const RUN = `${Date.now().toString(36)}${process.pid}`;
const { db, pool } = createDb(process.env.DATABASE_URL, 2);
const today = toLocal(new Date(), 'Asia/Tashkent').date;
const THIS = today.slice(0, 7);
const shift = (month: string, n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const PREV = shift(THIS, -1);
const NEXT = shift(THIS, 1);

let app: INestApplication;
const cookie: Record<string, string> = {};
let courseId: string;
let group: string;
let otherGroup: string;
const pupil: Record<string, string> = {};
let userId: string;

const call = (method: 'get' | 'post', path: string, as: string) =>
  request(app.getHttpServer())[method](`/api${path}`).set('Cookie', cookie[as]);
const pay = (body: object, as = 'manager') =>
  call('post', '/payments', as).send({ studentId: pupil.example, paidAt: today, method: 'cash', ...body });
const billing = async (id: string) => (await call('get', `/students/${id}/billing`, 'manager').expect(200)).body;
/** Начисления только для студента теста: чужие данные не трогаем. */
const charge = (studentId: string, toMonth = THIS, fromMonth?: string) => chargeMonths(db, { fromMonth, toMonth, studentId });

async function login(who: string, email: string, password: string) {
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email, password }).expect(200);
  cookie[who] = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0].split(';')[0];
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await Promise.all([
    login('admin', 'admin@school.demo', process.env.DEMO_ADMIN_PASSWORD!),
    login('manager', 'manager@school.demo', process.env.DEMO_MANAGER_PASSWORD!),
    login('teacher', 'teacher1@school.demo', process.env.DEMO_TEACHER_PASSWORD!),
    login('student1', 'student1@school.demo', process.env.DEMO_STUDENT_PASSWORD!),
  ]);

  [{ id: courseId }] = await db
    .insert(courses)
    .values({ name: `Деньги-${RUN}`, level: 'Тест', priceMonth: '500000' })
    .returning({ id: courses.id });
  const addGroup = async (name: string, startMonth: string, endDate?: string) =>
    (
      await db
        .insert(groups)
        .values({ name: `${name}-${RUN}`, courseId, startDate: `${startMonth}-01`, endDate, status: 'active' })
        .returning({ id: groups.id })
    )[0].id;
  group = await addGroup('main', shift(THIS, -3));
  otherGroup = await addGroup('other', shift(THIS, -3), `${PREV}-15`); // закончилась в прошлом месяце

  const [demo] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.email, 'student1@school.demo'));
  [{ id: userId }] = await db
    .insert(users)
    .values({ email: `billing-${RUN}@school.demo`, fullName: 'Пример Тестов', role: 'student', passwordHash: demo.hash })
    .returning({ id: users.id });
  const add = async (key: string, fullName: string, extra: Partial<typeof students.$inferInsert> = {}) => {
    [{ id: pupil[key] }] = await db.insert(students).values({ fullName, ...extra }).returning({ id: students.id });
  };
  await add('example', 'Пример Тестов', { userId });
  await add('gone', 'Ушедший Тестов');
  await add('left', 'Отчисленный Тестов', { status: 'left' });
  await add('ended', 'Закончивший Тестов');
  await db.insert(groupStudents).values([
    { groupId: group, studentId: pupil.example, joinedAt: `${PREV}-20` }, // два месяца: прошлый и текущий
    { groupId: group, studentId: pupil.gone, joinedAt: `${shift(THIS, -2)}-10`, leftAt: `${PREV}-05` },
    { groupId: group, studentId: pupil.left, joinedAt: `${PREV}-01` },
    { groupId: otherGroup, studentId: pupil.ended, joinedAt: `${PREV}-01` },
  ]);
  await login('example', `billing-${RUN}@school.demo`, process.env.DEMO_STUDENT_PASSWORD!);
});

afterAll(async () => {
  const ids = Object.values(pupil);
  if (ids.length) await db.delete(students).where(inArray(students.id, ids)); // зачисления, начисления, оплаты — каскадом
  if (courseId) await db.delete(groups).where(eq(groups.courseId, courseId));
  if (courseId) await db.delete(courses).where(eq(courses.id, courseId));
  if (userId) await db.delete(users).where(eq(users.id, userId));
  await pool.end();
  await app?.close();
});

it('500 000 в месяц × 2 месяца − оплата 700 000 = долг 300 000', async () => {
  expect(await charge(pupil.example)).toBe(2);
  expect((await billing(pupil.example)).balance).toEqual({ charged: '1000000.00', paid: '0.00', debt: '1000000.00' });

  // Двумя частями: суммы не должны размножиться на число начислений
  const first = await pay({ amount: '500 000', paidAt: `${PREV}-25`, method: 'transfer', comment: ' За первый месяц ' }).expect(201);
  expect(first.body).toMatchObject({ amount: '500000.00', paidAt: `${PREV}-25`, method: 'transfer', comment: 'За первый месяц' });
  expect(first.body.acceptedBy).toBeTruthy();
  await pay({ amount: 200000, method: 'card' }).expect(201);

  const data = await billing(pupil.example);
  expect(data.balance).toEqual({ charged: '1000000.00', paid: '700000.00', debt: '300000.00' });
  expect(data.charges.map((c: any) => [c.period, c.amount])).toEqual([[THIS, '500000.00'], [PREV, '500000.00']]);
  expect(data.payments.map((p: any) => p.paidAt)).toEqual([today, `${PREV}-25`]);
  expect(formatMoney(data.balance.debt)).toBe('300\u00a0000\u00a0сум');
});

it('повторный запуск не задваивает, новая цена не меняет старые начисления', async () => {
  await db.update(courses).set({ priceMonth: '900000' }).where(eq(courses.id, courseId));
  const created = await Promise.all([charge(pupil.example), charge(pupil.example)]);
  expect(created).toEqual([0, 0]);
  await call('post', `/charges/run?period=${THIS}`, 'manager').expect(200);
  await db.update(courses).set({ priceMonth: '500000' }).where(eq(courses.id, courseId));
  expect((await billing(pupil.example)).balance.debt).toBe('300000.00');
});

it('начисляется только за месяцы учёбы', async () => {
  const periods = async (id: string) => (await billing(id)).charges.map((c: any) => c.period);
  await Promise.all(['gone', 'left', 'ended'].map((k) => charge(pupil[k])));
  expect(await periods(pupil.gone)).toEqual([PREV, shift(THIS, -2)]);
  expect(await periods(pupil.left)).toEqual([]);
  expect(await periods(pupil.ended)).toEqual([PREV]);
  expect(await charge(pupil.example, shift(THIS, -2), shift(THIS, -2))).toBe(0); // ещё не пришёл
});

it('должники: фильтр по группе, переплата — не долг', async () => {
  const names = async (groupId: string) => {
    const { body } = await call('get', `/balances/debtors?groupId=${groupId}`, 'manager').expect(200);
    return [body.totalDebt, body.items.map((s: any) => [s.fullName, s.debt])];
  };
  expect(await names(group)).toEqual(['1300000.00', [['Ушедший Тестов', '1000000.00'], ['Пример Тестов', '300000.00']]]);
  expect(await names(otherGroup)).toEqual(['500000.00', [['Закончивший Тестов', '500000.00']]]);

  await pay({ studentId: pupil.ended, amount: '600000.50' }).expect(201);
  expect((await billing(pupil.ended)).balance.debt).toBe('-100000.50');
  expect(await names(otherGroup)).toEqual(['0.00', []]);
  const all = (await call('get', `/balances?groupId=${otherGroup}`, 'admin').expect(200)).body;
  expect(all).toHaveLength(1);
});

it('неверные оплаты и месяцы — 400', async () => {
  for (const bad of [
    { amount: '0' },
    { amount: '-5' },
    { amount: '10.555' },
    { amount: 'много' },
    { amount: undefined },
    { amount: '100', method: 'crypto' },
    { amount: '100', paidAt: addDays(today, 1) },
    { amount: '100', paidAt: '2026-02-31' },
    { amount: '100', studentId: courseId }, // такого студента нет
  ]) {
    await pay(bad).expect(400);
  }
  await call('post', `/charges/run?period=${NEXT}`, 'manager').expect(400);
  await call('post', '/charges/run?period=2026-13', 'manager').expect(400);
  await call('post', '/charges/run', 'manager').expect(400);
  await call('get', `/students/${courseId}/billing`, 'manager').expect(404);
  expect((await billing(pupil.example)).payments).toHaveLength(2);
});

it('студент видит только свои деньги, без служебных полей', async () => {
  const mine = (await call('get', `/me/billing?studentId=${pupil.gone}`, 'example').expect(200)).body;
  expect(mine.balance.debt).toBe('300000.00');
  expect(Object.keys(mine.payments[0]).sort()).toEqual(['amount', 'id', 'method', 'paidAt']);
  const other = (await call('get', '/me/billing', 'student1').expect(200)).body;
  const own = new Set(mine.payments.map((p: any) => p.id));
  expect(other.payments.some((p: any) => own.has(p.id))).toBe(false);
});

it('доступ по ролям: преподаватель не видит оплат совсем', async () => {
  const who = ['admin', 'manager', 'teacher', 'example'];
  const statuses = (method: 'get' | 'post', path: string) =>
    Promise.all(who.map(async (w) => (await call(method, path, w)).status));
  for (const path of ['/payments', '/balances', '/balances/debtors', `/students/${pupil.example}/billing`]) {
    expect([path, await statuses('get', path)]).toEqual([path, [200, 200, 403, 403]]);
    await request(app.getHttpServer()).get(`/api${path}`).expect(401);
  }
  expect(await statuses('get', '/me/billing')).toEqual([403, 403, 403, 200]);
  expect(await statuses('post', '/payments')).toEqual([400, 400, 403, 403]);
  expect(await statuses('post', '/charges/run')).toEqual([400, 400, 403, 403]);
});

it('Vercel Cron начисляет только со своим секретом; без настроенного секрета закрыт', async () => {
  const run = jest.spyOn(app.get(BillingService), 'chargeMissing').mockResolvedValue(3);
  const cron = (authorization?: string) => {
    const req = request(app.getHttpServer()).get('/api/cron/charges');
    return authorization ? req.set('Authorization', authorization) : req;
  };
  const before = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    await cron('Bearer undefined').expect(403);
    process.env.CRON_SECRET = 'cron-test';
    await cron().expect(403);
    await cron('Bearer x').expect(403);
    expect(run).not.toHaveBeenCalled();
    process.env.CRON_SECRET = 'cron-test';
    expect((await cron('Bearer cron-test').expect(200)).body).toEqual({ created: 3 });
  } finally {
    run.mockRestore();
    if (before === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = before;
  }
});
