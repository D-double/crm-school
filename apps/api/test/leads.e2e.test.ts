/**
 * Лиды: этапы, история, превращение в студента, доступ (SPEC.md, разделы 6.2 и 11).
 * Все данные теста создаются с уникальной меткой и в конце удаляются.
 */
import type { INestApplication } from '@nestjs/common';
import { eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import { addDays, courses, createDb, groups, leads, rooms, students, toLocal, users } from '@crm/db';
import { createApp } from '../src/create-app';

const RUN = `${Date.now().toString(36)}${process.pid}`;
const PASSWORD = `pw-${RUN}`;
const email = (n: string) => `lead-${n}-${RUN}@school.demo`;
const { db, pool } = createDb(process.env.DATABASE_URL, 2);
const today = toLocal(new Date(), 'Asia/Tashkent').date;
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

let app: INestApplication;
const cookie: Record<string, string> = {};
let managerId: string;
let courseId: string;
let roomId: string;
let smallGroup: string; // одно место
let bigGroup: string;

async function login(who: string, address: string, password: string) {
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email: address, password }).expect(200);
  cookie[who] = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0].split(';')[0];
  return res.body;
}
const call = (method: 'get' | 'post' | 'patch', path: string, as = 'manager') =>
  request(app.getHttpServer())[method](`/api${path}`).set('Cookie', cookie[as]);

async function newLead(name: string, stage?: string): Promise<string> {
  const res = await call('post', '/leads')
    .send({ fullName: `${name}-${RUN}`, phone: '+998 90 000-09-99', courseId })
    .expect(201);
  if (stage) await call('patch', `/leads/${res.body.id}/status`).send({ status: stage }).expect(200);
  return res.body.id;
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await Promise.all([
    login('admin', 'admin@school.demo', process.env.DEMO_ADMIN_PASSWORD!),
    login('manager', 'manager@school.demo', process.env.DEMO_MANAGER_PASSWORD!).then((b) => (managerId = b.user.id)),
    login('teacher', 'teacher1@school.demo', process.env.DEMO_TEACHER_PASSWORD!),
    login('student', 'student1@school.demo', process.env.DEMO_STUDENT_PASSWORD!),
  ]);
  const teacher = (await call('get', '/users?role=teacher', 'admin').expect(200)).body[0].id;
  courseId = (await call('post', '/courses', 'admin').send({ name: `Лиды-${RUN}`, level: 'Тест', priceMonth: 1 }).expect(201)).body.id;
  roomId = (await call('post', '/rooms', 'admin').send({ name: `Л-${RUN}`, capacity: 5 }).expect(201)).body.id;
  const group = async (name: string, maxStudents: number, startTime: string, endTime: string) =>
    (
      await call('post', '/groups', 'admin')
        .send({
          name: `${name}-${RUN}`,
          courseId,
          teacherId: teacher,
          startDate: today,
          endDate: addDays(today, 7),
          maxStudents,
          slots: [{ weekday: weekdayOf(addDays(today, 1)), startTime, endTime, roomId }],
        })
        .expect(201)
    ).body.id as string;
  smallGroup = await group('small', 1, '10:00', '11:00');
  bigGroup = await group('big', 5, '12:00', '13:00');
});

afterAll(async () => {
  const ids = (await db.select({ id: leads.id }).from(leads).where(like(leads.fullName, `%-${RUN}`))).map((l) => l.id);
  if (ids.length) {
    await db.delete(students).where(inArray(students.leadId, ids));
    await db.delete(leads).where(inArray(leads.id, ids));
  }
  await db.delete(users).where(like(users.email, `lead-%-${RUN}@school.demo`));
  if (courseId) await db.delete(groups).where(eq(groups.courseId, courseId));
  if (roomId) await db.delete(rooms).where(eq(rooms.id, roomId));
  if (courseId) await db.delete(courses).where(eq(courses.id, courseId));
  await pool.end();
  await app?.close();
});

it('лид проходит 4 этапа, становится студентом, появляется в группе и входит в систему', async () => {
  const created = await call('post', '/leads')
    .send({
      fullName: `Путь-${RUN}`,
      phone: '+998 90 000-09-01',
      source: 'Сайт',
      courseId,
      trialLessonAt: '2027-01-05T18:00',
      comment: 'Тест',
    })
    .expect(201);
  const id = created.body.id;
  expect(created.body).toMatchObject({ status: 'new', managerId, source: 'Сайт', trialLessonAt: '2027-01-05T18:00', studentId: null });

  await call('patch', `/leads/${id}/status`).send({ status: 'contacted' }).expect(200);
  await call('patch', `/leads/${id}/status`, 'admin').send({ status: 'trial' }).expect(200);
  await call('post', `/leads/${id}/convert`).send({ groupId: bigGroup, email: email('early'), password: PASSWORD }).expect(409);
  await call('patch', `/leads/${id}/status`).send({ status: 'paid' }).expect(200);
  await call('patch', `/leads/${id}/status`).send({ status: 'paid' }).expect(200); // повтор историю не пишет

  const history = (await call('get', `/leads/${id}/history`).expect(200)).body;
  expect(history.map((h: any) => [h.fromStatus, h.toStatus])).toEqual([
    ['trial', 'paid'],
    ['contacted', 'trial'],
    ['new', 'contacted'],
    [null, 'new'],
  ]);
  expect(history.map((h: any) => h.changedBy)).toEqual(['Марат Вымыслов', 'Алиса Демидова', 'Марат Вымыслов', 'Марат Вымыслов']);
  expect(history.every((h: any) => h.changedAt.startsWith(today))).toBe(true);

  const converted = await call('post', `/leads/${id}/convert`)
    .send({ groupId: bigGroup, email: email('path').toUpperCase(), password: PASSWORD })
    .expect(201);
  expect(JSON.stringify(converted.body)).not.toContain(PASSWORD);

  const group = (await call('get', `/groups/${bigGroup}`).expect(200)).body;
  expect(group.students).toEqual([{ id: converted.body.studentId, fullName: `Путь-${RUN}` }]);

  const session = await login('converted', email('path'), PASSWORD);
  expect(session).toMatchObject({ home: '/app/me', user: { role: 'student', fullName: `Путь-${RUN}` } });
  const schedule = (await call('get', `/me/schedule?from=${today}&to=${addDays(today, 7)}`, 'converted').expect(200)).body;
  expect(schedule).toHaveLength(1);
  expect(schedule[0].groupId).toBe(bigGroup);
  await call('get', '/leads', 'converted').expect(403);

  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.email, email('path')));
  expect(row.hash.startsWith('$argon2id$')).toBe(true);

  // Второй раз нельзя, и этап больше не меняется
  await call('post', `/leads/${id}/convert`).send({ groupId: bigGroup, email: email('again'), password: PASSWORD }).expect(409);
  await call('patch', `/leads/${id}/status`).send({ status: 'new' }).expect(409);
});

it('занятый email → 409, и студент без учётной записи не остаётся', async () => {
  const id = await newLead('Дубль', 'paid');
  const res = await call('post', `/leads/${id}/convert`)
    .send({ groupId: bigGroup, email: 'Student1@school.demo', password: PASSWORD })
    .expect(409);
  expect(res.body.message).toMatch(/email уже есть/);
  expect(await db.$count(students, eq(students.leadId, id))).toBe(0);
});

it('одного лида одновременно превращают двое: студент и учётная запись появляются один раз', async () => {
  const id = await newLead('Двое', 'paid');
  const results = await Promise.all(
    ['manager', 'admin'].map((who, i) =>
      call('post', `/leads/${id}/convert`, who).send({ groupId: bigGroup, email: email(`twice${i}`), password: PASSWORD }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(await db.$count(students, eq(students.leadId, id))).toBe(1);
  expect(await db.$count(users, like(users.email, `lead-twice%-${RUN}@school.demo`))).toBe(1);
});

it('последнее место в группе: из двух одновременных зачислений проходит одно', async () => {
  const ids = await Promise.all([newLead('Место1', 'paid'), newLead('Место2', 'paid')]);
  const results = await Promise.all(
    ids.map((id, i) =>
      call('post', `/leads/${id}/convert`).send({ groupId: smallGroup, email: email(`seat${i}`), password: PASSWORD }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)!.body.message).toMatch(/нет мест: 1 из 1/);
  expect(await db.$count(users, like(users.email, `lead-seat%-${RUN}@school.demo`))).toBe(1);
});

it('правка меняет только переданные поля, пустое значение очищает; фильтр по менеджеру', async () => {
  const id = await newLead('Правка');
  const a = await call('patch', `/leads/${id}`).send({ comment: 'Позвонить', source: 'Telegram' }).expect(200);
  expect(a.body).toMatchObject({ comment: 'Позвонить', source: 'Telegram', courseId, managerId, phone: '+998 90 000-09-99' });
  const b = await call('patch', `/leads/${id}`).send({ managerId: '', source: '' }).expect(200);
  expect(b.body).toMatchObject({ comment: 'Позвонить', source: null, managerId: null });

  const mine = (await call('get', `/leads?managerId=${managerId}`).expect(200)).body as Array<{ id: string; managerId: string }>;
  expect(mine.length).toBeGreaterThan(0);
  expect(mine.every((l) => l.managerId === managerId)).toBe(true);
  expect(mine.some((l) => l.id === id)).toBe(false);
});

it('неверные данные → 400 с текстом на русском', async () => {
  const id = await newLead('Ошибки', 'paid');
  const student = (await call('get', '/users?role=student', 'admin').expect(200)).body[0].id;
  const bad: Array<['post' | 'patch', string, object]> = [
    ['post', '/leads', { fullName: '', phone: '+998 90 000-00-00' }],
    ['post', '/leads', { fullName: 'Тест', phone: 'нет' }],
    ['post', '/leads', { fullName: 'Тест', phone: '+998 90 000-00-00', trialLessonAt: '2027-02-30T10:00' }],
    ['patch', `/leads/${id}`, { managerId: student }],
    ['patch', `/leads/${id}`, { courseId: '00000000-0000-4000-8000-000000000000' }],
    ['patch', `/leads/${id}/status`, { status: 'lost' }],
    ['post', `/leads/${id}/convert`, { groupId: bigGroup, email: 'не почта', password: PASSWORD }],
    ['post', `/leads/${id}/convert`, { groupId: bigGroup, email: email('short'), password: '123' }],
    ['post', `/leads/${id}/convert`, { email: email('nogroup'), password: PASSWORD }],
  ];
  for (const [method, path, body] of bad) {
    const res = await call(method, path).send(body);
    expect([path, body, res.status]).toEqual([path, body, 400]);
    expect(res.body.message).toMatch(/[а-я]/i);
  }
});

const NONE = '00000000-0000-4000-8000-000000000000';
it.each([
  ['get', '/leads', 200],
  ['get', '/leads/managers', 200],
  ['post', '/leads', 400],
  ['patch', `/leads/${NONE}`, 404],
  ['patch', `/leads/${NONE}/status`, 400],
  ['get', `/leads/${NONE}/history`, 404],
  ['post', `/leads/${NONE}/convert`, 400],
] as const)('%s %s: админ и менеджер %i, преподаватель и студент 403, без входа 401', async (method, path, allowed) => {
  const status = async (who: string) => (await call(method, path, who).send(method === 'get' ? undefined : {})).status;
  expect(await Promise.all(['admin', 'manager', 'teacher', 'student'].map(status))).toEqual([allowed, allowed, 403, 403]);
  await request(app.getHttpServer())[method](`/api${path}`).expect(401);
});
