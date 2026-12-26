/**
 * Посещаемость: отметки, доступ, процент и отчёт (SPEC.md, разделы 6.2 и 11).
 * Данные теста создаются с уникальной меткой и в конце удаляются.
 */
import type { INestApplication } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import { addDays, attendance, courses, createDb, groups, groupStudents, lessons, rooms, students, toLocal, users } from '@crm/db';
import { attendancePercent, countAttendance } from '@crm/shared';
import { createApp } from '../src/create-app';

const RUN = `${Date.now().toString(36)}${process.pid}`;
const { db, pool } = createDb(process.env.DATABASE_URL, 2);
const today = toLocal(new Date(), 'Asia/Tashkent').date;
const START = addDays(today, -28); // 4 недели назад
const YESTERDAY = addDays(today, -1);
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

let app: INestApplication;
const cookie: Record<string, string> = {};
let courseId: string;
let roomId: string;
let group: string; // teacher1, 8 прошедших уроков
let foreignGroup: string; // teacher2
let past: string[] = [];
let future: string;
const pupil: Record<'petya' | 'late' | 'outsider', string> = { petya: '', late: '', outsider: '' };
const userIds: string[] = [];

const call = (method: 'get' | 'put' | 'post', path: string, as: string) =>
  request(app.getHttpServer())[method](`/api${path}`).set('Cookie', cookie[as]);
const mark = (lesson: string, marks: object[], as = 'teacher1') => call('put', `/lessons/${lesson}/attendance`, as).send({ marks });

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
    login('teacher1', 'teacher1@school.demo', process.env.DEMO_TEACHER_PASSWORD!),
    login('teacher2', 'teacher2@school.demo', process.env.DEMO_TEACHER_PASSWORD!),
    login('student1', 'student1@school.demo', process.env.DEMO_STUDENT_PASSWORD!),
  ]);
  const teachers = (await call('get', '/users?role=teacher', 'admin').expect(200)).body as Array<{ id: string; email: string }>;
  const teacher = (n: number) => teachers.find((t) => t.email === `teacher${n}@school.demo`)!.id;
  courseId = (await call('post', '/courses', 'admin').send({ name: `Пос-${RUN}`, level: 'Тест', priceMonth: 1 }).expect(201)).body.id;
  roomId = (await call('post', '/rooms', 'admin').send({ name: `П-${RUN}`, capacity: 5 }).expect(201)).body.id;

  const create = async (name: string, teacherId: string, startTime: string, endTime: string) =>
    (
      await call('post', '/groups', 'admin')
        .send({
          name: `${name}-${RUN}`,
          courseId,
          teacherId,
          startDate: START,
          endDate: addDays(today, 6),
          maxStudents: 5,
          // Два дня в неделю, вчера и позавчера: 8 прошедших уроков
          slots: [-1, -2].map((d) => ({ weekday: weekdayOf(addDays(today, d)), startTime, endTime, roomId })),
        })
        .expect(201)
    ).body.id as string;
  group = await create('own', teacher(1), '10:00', '11:00');
  foreignGroup = await create('foreign', teacher(2), '12:00', '13:00');

  const list = (await call('get', `/lessons?from=${START}&to=${addDays(today, 6)}&groupId=${group}`, 'admin').expect(200)).body;
  past = list.filter((l: any) => l.date < today).map((l: any) => l.id);
  future = list.find((l: any) => l.date > today).id;
  expect(past).toHaveLength(8);

  // Учётная запись для Пети: пароль берём готовым хешем демо-студента
  const [demo] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.email, 'student1@school.demo'));
  const [user] = await db
    .insert(users)
    .values({ email: `petya-${RUN}@school.demo`, fullName: 'Петя Тестов', role: 'student', passwordHash: demo.hash })
    .returning({ id: users.id });
  userIds.push(user.id);
  const add = async (fullName: string, userId?: string) =>
    (await db.insert(students).values({ fullName, userId }).returning({ id: students.id }))[0].id;
  pupil.petya = await add('Петя Тестов', user.id);
  pupil.late = await add('Поздний Тестов');
  pupil.outsider = await add('Чужой Тестов');
  await db.insert(groupStudents).values([
    { groupId: group, studentId: pupil.petya, joinedAt: START },
    { groupId: group, studentId: pupil.late, joinedAt: YESTERDAY }, // пришёл только на последний урок
    { groupId: foreignGroup, studentId: pupil.outsider, joinedAt: START },
  ]);
  await login('petya', `petya-${RUN}@school.demo`, process.env.DEMO_STUDENT_PASSWORD!);
});

afterAll(async () => {
  if (courseId) await db.delete(groups).where(eq(groups.courseId, courseId)); // уроки и отметки — каскадом
  const ids = Object.values(pupil).filter(Boolean);
  if (ids.length) await db.delete(students).where(inArray(students.id, ids));
  if (userIds.length) await db.delete(users).where(inArray(users.id, userIds));
  if (roomId) await db.delete(rooms).where(eq(rooms.id, roomId));
  if (courseId) await db.delete(courses).where(eq(courses.id, courseId));
  await pool.end();
  await app?.close();
});

it('формула: опоздание — посещение, уважительная — пропуск, без отметок — null', () => {
  expect(attendancePercent({ present: 5, late: 1, absent: 1, excused: 1 })).toBe(75);
  expect(attendancePercent(countAttendance([]))).toBeNull();
  expect(attendancePercent(countAttendance(['present', 'present', 'absent']))).toBe(67);
});

it('8 уроков, 2 пропуска → 75% у студента и в отчёте админа', async () => {
  for (const [i, id] of past.entries()) {
    const status = i === 2 ? 'absent' : i === 5 ? 'excused' : i === 6 ? 'late' : 'present';
    await mark(id, [{ studentId: pupil.petya, status }]).expect(200);
  }
  const mine = (await call('get', '/me/attendance', 'petya').expect(200)).body;
  expect(mine).toMatchObject({ percent: 75, counts: { present: 5, late: 1, absent: 1, excused: 1 } });
  expect(mine.items).toHaveLength(8);

  const report = (await call('get', `/groups/${group}/attendance?from=${START}&to=${today}`, 'admin').expect(200)).body;
  expect(report).toMatchObject({ percent: 75, lessonsHeld: 8, lessonsMarked: 8 });
  expect(report.students.map((s: any) => [s.fullName, s.percent])).toEqual([['Петя Тестов', 75], ['Поздний Тестов', null]]);
  expect(report.absences.map((a: any) => [a.lessonId, a.fullName, a.status])).toEqual([
    [past[5], 'Петя Тестов', 'excused'],
    [past[2], 'Петя Тестов', 'absent'],
  ]);

  // Период режет отчёт: только последняя неделя — уроки 7 и 8, без пропусков
  const week = (await call('get', `/groups/${group}/attendance?from=${addDays(today, -6)}&to=${today}`, 'admin').expect(200)).body;
  expect(week).toMatchObject({ percent: 100, lessonsHeld: 2, absences: [] });
});

it('одна отметка на студента за урок: повторная заменяет прежнюю, дубль в запросе — 400', async () => {
  const marks = (status: string) => [{ studentId: pupil.petya, status }];
  await mark(past[0], marks('absent')).expect(200);
  await Promise.all([mark(past[0], marks('late')).expect(200), mark(past[0], marks('late'), 'admin').expect(200)]);
  const rows = await db
    .select()
    .from(attendance)
    .where(and(eq(attendance.lessonId, past[0]), eq(attendance.studentId, pupil.petya)));
  expect(rows.map((r) => r.status)).toEqual(['late']);
  await mark(past[0], [...marks('late'), ...marks('absent')]).expect(400);
  await mark(past[0], marks('sick')).expect(400);
  await mark(past[0], []).expect(400);
});

it('в списке урока только те, кто учился в группе в этот день', async () => {
  const names = async (id: string) =>
    (await call('get', `/lessons/${id}/attendance`, 'teacher1').expect(200)).body.students.map((s: any) => s.fullName);
  expect(await names(past[0])).toEqual(['Петя Тестов']);
  expect(await names(past[7])).toEqual(['Петя Тестов', 'Поздний Тестов']);
  await mark(past[0], [{ studentId: pupil.late, status: 'present' }]).expect(400);
  await mark(past[7], [{ studentId: pupil.outsider, status: 'present' }]).expect(400);
});

it('будущий и отменённый урок отметить нельзя', async () => {
  const marks = [{ studentId: pupil.petya, status: 'present' }];
  expect((await mark(future, marks).expect(409)).body.message).toMatch(/ещё не начался/);
  await db.update(lessons).set({ status: 'cancelled' }).where(eq(lessons.id, past[1]));
  expect((await mark(past[1], marks).expect(409)).body.message).toMatch(/отменён/);
  await db.update(lessons).set({ status: 'planned' }).where(eq(lessons.id, past[1]));
});

it('чужой урок преподавателю недоступен: 404 и на чтение, и на отметку', async () => {
  await call('get', `/lessons/${past[0]}/attendance`, 'teacher2').expect(404);
  await mark(past[0], [{ studentId: pupil.petya, status: 'absent' }], 'teacher2').expect(404);
  const own = (await call('get', '/me/attendance', 'student1').expect(200)).body;
  expect(own.items.some((i: any) => past.includes(i.lessonId))).toBe(false);
});

it('доступ по ролям', async () => {
  const who = ['admin', 'manager', 'teacher1', 'petya'];
  const statuses = (method: 'get' | 'put', path: string) =>
    Promise.all(who.map(async (w) => (await call(method, path, w).send(method === 'put' ? {} : undefined)).status));
  expect(await statuses('get', `/lessons/${past[0]}/attendance`)).toEqual([200, 200, 200, 403]);
  expect(await statuses('put', `/lessons/${past[0]}/attendance`)).toEqual([400, 403, 400, 403]);
  expect(await statuses('get', '/me/attendance')).toEqual([403, 403, 403, 200]);
  expect(await statuses('get', `/groups/${group}/attendance?from=${START}&to=${today}`)).toEqual([200, 403, 403, 403]);
  await call('get', `/groups/${group}/attendance?from=${today}&to=${START}`, 'admin').expect(400);
  await request(app.getHttpServer()).get(`/api/lessons/${past[0]}/attendance`).expect(401);
  await request(app.getHttpServer()).put(`/api/lessons/${past[0]}/attendance`).expect(401);
});
