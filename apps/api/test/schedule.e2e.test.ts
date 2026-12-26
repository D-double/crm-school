/**
 * Группы, генерация уроков и занятость аудиторий (SPEC.md, разделы 5, 6.2 и 11).
 * Данные создаются в собственных аудиториях теста и в конце удаляются.
 */
import type { INestApplication } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { courses, createDb, groups, groupStudents, lessons, planLessons, rooms, students, users } from '@crm/db';
import { pgErrorCode } from '../src/common/pg-error.filter';
import { createApp } from '../src/create-app';

const TZ = 'Asia/Tashkent';
const RUN = `${Date.now().toString(36)}${process.pid}`;
const { db, pool } = createDb(process.env.DATABASE_URL, 2);
const FROM = '2031-01-06'; // понедельник
const TO = '2031-01-19';
const PERIOD = `from=${FROM}&to=${TO}`;

let app: INestApplication;
const cookie: Record<string, string> = {};
let courseId: string;
let room101: string;
let room102: string;
let teacher1: string;
let teacher2: string;

async function login(name: string, password: string) {
  const res = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email: `${name}@school.demo`, password })
    .expect(200);
  cookie[name] = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0].split(';')[0];
}
const call = (method: 'get' | 'post' | 'put' | 'patch', path: string, as = 'admin') =>
  request(app.getHttpServer())[method](`/api${path}`).set('Cookie', cookie[as]);

const slot = (weekday: number, startTime: string, endTime: string, roomId = room101) => ({ weekday, startTime, endTime, roomId });
const group = (name: string, slots: object[], extra: object = {}) => ({
  name: `${name}-${RUN}`,
  courseId,
  teacherId: teacher1,
  startDate: FROM,
  endDate: TO,
  maxStudents: 10,
  slots,
  ...extra,
});
const countGroups = async (name: string) =>
  (await db.select({ id: groups.id }).from(groups).where(eq(groups.name, `${name}-${RUN}`))).length;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  await Promise.all([
    login('admin', process.env.DEMO_ADMIN_PASSWORD!),
    login('manager', process.env.DEMO_MANAGER_PASSWORD!),
    login('teacher1', process.env.DEMO_TEACHER_PASSWORD!),
    login('teacher2', process.env.DEMO_TEACHER_PASSWORD!),
    login('student1', process.env.DEMO_STUDENT_PASSWORD!),
    login('student2', process.env.DEMO_STUDENT_PASSWORD!),
  ]);
  const course = await call('post', '/courses').send({ name: `Курс-${RUN}`, level: 'Тест', priceMonth: 1000 }).expect(201);
  courseId = course.body.id;
  const room = async (name: string) =>
    (await call('post', '/rooms').send({ name: `${name}-${RUN}`, capacity: 10 }).expect(201)).body.id as string;
  room101 = await room('101');
  room102 = await room('102');
  const teachers = (await call('get', '/users?role=teacher').expect(200)).body as Array<{ id: string; email: string }>;
  teacher1 = teachers.find((t) => t.email === 'teacher1@school.demo')!.id;
  teacher2 = teachers.find((t) => t.email === 'teacher2@school.demo')!.id;
});

afterAll(async () => {
  // Уроки, шаблоны и зачисления удаляются каскадом вместе с группами
  if (courseId) await db.delete(groups).where(eq(groups.courseId, courseId));
  const roomIds = [room101, room102].filter(Boolean);
  if (roomIds.length) await db.delete(rooms).where(inArray(rooms.id, roomIds));
  if (courseId) await db.delete(courses).where(eq(courses.id, courseId));
  await pool.end();
  await app?.close();
});

describe('Даты уроков по шаблону', () => {
  it('границы периода включены, время — в часовом поясе центра', () => {
    const plan = planLessons('2031-01-06', '2031-01-13', [{ weekday: 1, startTime: '10:00', endTime: '11:30', roomId: 'r' }], TZ);
    expect(plan.map((l) => l.startsAt.toISOString())).toEqual(['2031-01-06T05:00:00.000Z', '2031-01-13T05:00:00.000Z']);
    expect(plan[0].endsAt.toISOString()).toBe('2031-01-06T06:30:00.000Z');
  });
  it('воскресенье — день 7; перевод часов учитывается', () => {
    const plan = planLessons('2026-03-22', '2026-03-29', [{ weekday: 7, startTime: '10:00', endTime: '11:00', roomId: 'r' }], 'Europe/Berlin');
    expect(plan.map((l) => l.startsAt.toISOString())).toEqual(['2026-03-22T09:00:00.000Z', '2026-03-29T08:00:00.000Z']);
  });
});

describe('Занятость аудитории', () => {
  let groupA: string;

  it('группа A в 101 по понедельникам 10:00–11:30 создаётся вместе с уроками', async () => {
    const res = await call('post', '/groups').send(group('A', [slot(1, '10:00', '11:30')])).expect(201);
    groupA = res.body.id;
    expect(res.body.lessonsCreated).toBe(2);
    const list = await call('get', `/lessons?${PERIOD}&groupId=${groupA}`).expect(200);
    expect(list.body.map((l: any) => [l.date, l.startTime, l.endTime])).toEqual([
      ['2031-01-06', '10:00', '11:30'],
      ['2031-01-13', '10:00', '11:30'],
    ]);
  });

  it('группа B в 101 в понедельник 11:00–12:00 → 409 «Аудитория занята», группа не создана', async () => {
    const res = await call('post', '/groups').send(group('B', [slot(3, '11:00', '12:00'), slot(1, '11:00', '12:00')])).expect(409);
    expect(res.body.message).toMatch(/^Аудитория занята/);
    expect(res.body.code).toBe('ROOM_BUSY');
    expect(res.body.conflicts).toHaveLength(2);
    expect(res.body.conflicts[0]).toMatchObject({ groupName: `A-${RUN}`, startTime: '10:00', endTime: '11:30' });
    expect(await countGroups('B')).toBe(0);
  });

  it.each([
    ['встык после', '11:30', '12:30'],
    ['через 14 минут после', '11:44', '12:30'],
    ['встык до', '09:00', '10:00'],
    ['за 14 минут до', '09:00', '09:46'],
  ])('другая группа %s → 409, нужен перерыв 15 минут', async (_, start, end) => {
    const res = await call('post', '/groups').send(group('gap', [slot(1, start, end)])).expect(409);
    expect(res.body.message).toMatch(/^Аудитория занята.*перерыв не меньше 15 минут/);
    expect(await countGroups('gap')).toBe(0);
  });

  it('ровно за 15 минут до, через 15 после и в другой аудитории — можно', async () => {
    await call('post', '/groups').send(group('before', [slot(1, '09:00', '09:45')])).expect(201);
    await call('post', '/groups').send(group('C', [slot(1, '11:45', '12:45')])).expect(201);
    await call('post', '/groups').send(group('D', [slot(1, '11:00', '12:00', room102)], { teacherId: teacher2 })).expect(201);
  });

  it('база сама не даёт вставить пересекающийся урок (EXCLUDE), отменённый урок не мешает', async () => {
    const overlapping = {
      groupId: groupA,
      roomId: room101,
      startsAt: new Date('2031-01-06T06:00:00Z'),
      endsAt: new Date('2031-01-06T06:30:00Z'),
    };
    const error = await db.insert(lessons).values(overlapping).then(() => null, (e) => e);
    expect(pgErrorCode(error)).toBe('23P01');
    const [row] = await db.insert(lessons).values({ ...overlapping, status: 'cancelled' }).returning();
    await db.delete(lessons).where(eq(lessons.id, row.id));
  });

  it('перерыв 15 минут держит и сама база, но своя группа может заниматься подряд', async () => {
    const at = { roomId: room101, startsAt: new Date('2031-01-06T04:46:00Z'), endsAt: new Date('2031-01-06T05:00:00Z') };
    const next = { roomId: room102, startsAt: new Date('2031-01-06T07:00:00Z'), endsAt: new Date('2031-01-06T07:30:00Z') };
    const code = (values: typeof lessons.$inferInsert) => db.insert(lessons).values(values).then(() => null, pgErrorCode);
    expect(await code({ ...at, groupId: groupA })).toBe('23514'); // короче 30 минут

    // Группа D стоит в 102 с 11:00 до 12:00 (06:00–07:00 UTC)
    expect(await code({ ...next, groupId: groupA })).toBe('23P01');
    const [d] = await db.select({ id: groups.id }).from(groups).where(eq(groups.name, `D-${RUN}`));
    expect(await code({ ...next, groupId: d.id })).toBeNull();

    const res = await call('post', '/groups').send(group('own-row', [slot(7, '10:00', '10:30'), slot(7, '10:30', '11:00')]));
    expect(res.status).toBe(201);
  });

  it('два одновременных запроса на одно время: проходит ровно один', async () => {
    const results = await Promise.all(
      ['E', 'F'].map((n) => call('post', '/groups').send(group(n, [slot(5, '10:00', '11:00')]))),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.message).toMatch(/^Аудитория занята/);
  });

  it('повторная генерация ничего не дублирует, новый шаблон переносит уроки', async () => {
    const again = await call('post', `/groups/${groupA}/lessons/generate`).expect(200);
    expect(again.body.lessonsCreated).toBe(0);

    await call('put', `/groups/${groupA}/slots`).send({ slots: [slot(1, '11:00', '12:00')] }).expect(409); // занято группой C
    const unchanged = await call('get', `/groups/${groupA}`).expect(200);
    expect(unchanged.body.slots[0].startTime).toBe('10:00');

    const moved = await call('put', `/groups/${groupA}/slots`).send({ slots: [slot(2, '10:00', '11:00')] }).expect(200);
    expect(moved.body.lessonsCreated).toBe(2);
    const list = await call('get', `/lessons?${PERIOD}&groupId=${groupA}`).expect(200);
    expect(list.body.map((l: any) => l.date)).toEqual(['2031-01-07', '2031-01-14']);
  });

  it('завершение группы освобождает аудиторию', async () => {
    await call('patch', `/groups/${groupA}`).send({ status: 'finished' }).expect(200);
    const list = await call('get', `/lessons?${PERIOD}&groupId=${groupA}`).expect(200);
    expect(list.body).toEqual([]);
  });

  it.each([
    ['конец раньше начала', { slots: [{ weekday: 1, startTime: '12:00', endTime: '11:00' }] }],
    ['начало и конец совпадают', { slots: [{ weekday: 4, startTime: '10:00', endTime: '10:00' }] }],
    ['короче 30 минут', { slots: [{ weekday: 4, startTime: '10:00', endTime: '10:29' }] }],
    ['группа пересекается сама с собой', { slots: [{ weekday: 4, startTime: '10:00', endTime: '11:00' }, { weekday: 4, startTime: '10:30', endTime: '12:00' }] }],
    ['нет расписания', { slots: [] }],
    ['дата окончания раньше начала', { endDate: '2030-01-01' }],
    ['несуществующая дата', { startDate: '2031-02-30' }],
  ])('неверные данные: %s → 400', async (_, bad: any) => {
    const slots = (bad.slots ?? [slot(4, '10:00', '11:00')]).map((s: object) => ({ roomId: room101, ...s }));
    const res = await call('post', '/groups').send(group('bad', slots, { ...bad, slots })).expect(400);
    expect(res.body.message).toMatch(/[а-я]/i);
  });

  it('преподавателем группы нельзя назначить менеджера', async () => {
    const [manager] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'manager@school.demo'));
    await call('post', '/groups').send(group('bad', [slot(4, '10:00', '11:00')], { teacherId: manager.id })).expect(400);
  });
});

describe('Кто что видит', () => {
  let own: string; // группа teacher1
  let foreign: string; // группа teacher2

  beforeAll(async () => {
    own = (await call('post', '/groups').send(group('own', [slot(6, '10:00', '11:00')])).expect(201)).body.id;
    foreign = (
      await call('post', '/groups').send(group('foreign', [slot(6, '12:00', '13:00')], { teacherId: teacher2 })).expect(201)
    ).body.id;
    const [s1] = await db
      .select({ id: students.id })
      .from(students)
      .innerJoin(users, eq(users.id, students.userId))
      .where(eq(users.email, 'student1@school.demo'));
    // Пришёл в группу после первого урока — первый урок (11.01) видеть не должен
    await db.insert(groupStudents).values({ groupId: own, studentId: s1.id, joinedAt: '2031-01-12' });
  });

  it('преподаватель видит только свои группы и уроки, чужая группа — 404', async () => {
    const list = (await call('get', '/groups', 'teacher1').expect(200)).body as Array<{ id: string; teacherId: string }>;
    expect(list.some((g) => g.id === own)).toBe(true);
    expect(list.every((g) => g.teacherId === teacher1)).toBe(true);
    await call('get', `/groups/${own}`, 'teacher1').expect(200);
    await call('get', `/groups/${foreign}`, 'teacher1').expect(404);

    const seen = (await call('get', `/lessons?${PERIOD}`, 'teacher1').expect(200)).body as Array<{ groupId: string }>;
    expect(seen.some((l) => l.groupId === own)).toBe(true);
    expect(seen.some((l) => l.groupId === foreign)).toBe(false);
    const byId = await call('get', `/lessons?${PERIOD}&groupId=${foreign}`, 'teacher1').expect(200);
    expect(byId.body).toEqual([]);
  });

  it('студент видит только свои уроки и только со дня зачисления', async () => {
    const mine = (await call('get', `/me/schedule?${PERIOD}`, 'student1').expect(200)).body;
    expect(mine.map((l: any) => [l.groupId, l.date])).toEqual([[own, '2031-01-18']]);
    const other = (await call('get', `/me/schedule?${PERIOD}`, 'student2').expect(200)).body;
    expect(other).toEqual([]);
    const probe = await call('get', `/me/schedule?${PERIOD}&groupId=${foreign}`, 'student1').expect(200);
    expect(probe.body).toEqual([]);
  });

  const NONE = '00000000-0000-4000-8000-000000000000';
  it.each([
    ['get', '/courses', 200, 200, 200, 403],
    ['get', '/rooms', 200, 200, 200, 403],
    ['get', '/groups', 200, 200, 200, 403],
    ['get', `/lessons?${PERIOD}`, 200, 200, 200, 403],
    ['get', `/me/schedule?${PERIOD}`, 403, 403, 403, 200],
    ['get', '/users?role=teacher', 200, 403, 403, 403],
    ['post', '/courses', 400, 403, 403, 403],
    ['post', '/rooms', 400, 403, 403, 403],
    ['post', '/groups', 400, 403, 403, 403],
    ['patch', `/courses/${NONE}`, 404, 403, 403, 403],
    ['patch', `/rooms/${NONE}`, 404, 403, 403, 403],
    ['patch', `/groups/${NONE}`, 404, 403, 403, 403],
    ['put', `/groups/${NONE}/slots`, 400, 403, 403, 403],
    ['post', `/groups/${NONE}/lessons/generate`, 404, 403, 403, 403],
  ] as const)('%s %s: админ %i, менеджер %i, преподаватель %i, студент %i', async (method, path, ...expected) => {
    const got = await Promise.all(
      ['admin', 'manager', 'teacher1', 'student1'].map(async (who) => (await call(method, path, who).send(method === 'get' ? undefined : {})).status),
    );
    expect(got).toEqual(expected);
    await request(app.getHttpServer())[method](`/api${path}`).expect(401);
  });
});
