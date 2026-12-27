/**
 * MCP-токены и данные для MCP-сервера (SPEC.md, раздел 9): выдача, отзыв, срок, права владельца.
 * Данные теста лежат в марте 2003 года.
 */
import type { INestApplication } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { asc, eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import {
  aiMessages, apiTokens, attendance, charges, courses, createDb, fromLocal, groups, groupStudents, leads, lessons, rooms, students, users,
} from '@crm/db';
import { createApp } from '../src/create-app';

const RUN = `${Date.now().toString(36)}${process.pid}`;
const { db, pool } = createDb(process.env.DATABASE_URL, 2);
const at = (time: string) => fromLocal('2003-03-04', time, 'Asia/Tashkent');
const DAY = { from: '2003-03-01', to: '2003-03-31' };
const OWN = `Своя ${RUN}`;
const FOREIGN = `Чужая ${RUN}`;

let app: INestApplication;
const cookie: Record<string, string> = {};
const userIds: Record<string, string> = {};
const token: Record<string, string> = {};
const tokenIds: string[] = [];
const groupIds: string[] = [];
const studentIds: string[] = [];
let roomIds: string[] = [];
let courseId: string;
let leadId: string;

const http = () => request(app.getHttpServer());
const issue = (body: Record<string, unknown>, as = 'admin') => http().post('/api/tokens').set('Cookie', cookie[as] ?? '').send(body);
const me = (value: string) => http().get('/api/mcp/me').set('Authorization', `Bearer ${value}`);
const tool = (as: string, name: string, args: Record<string, unknown>) =>
  http().post(`/api/mcp/tools/${name}`).set('Authorization', `Bearer ${token[as]}`).send(args);

async function newToken(owner: string): Promise<{ id: string; token: string }> {
  const { body } = await issue({ name: `Тест ${RUN}`, userId: userIds[owner], days: 30 }).expect(201);
  tokenIds.push(body.id);
  return body;
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  for (const who of ['admin', 'manager', 'teacher1', 'student1']) {
    const password = process.env[`DEMO_${who.replace('1', '').toUpperCase()}_PASSWORD`]!;
    const res = await http().post('/api/auth/login').send({ email: `${who}@school.demo`, password }).expect(200);
    cookie[who] = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0].split(';')[0];
  }
  const demo = await db.select({ id: users.id, email: users.email }).from(users).where(like(users.email, '%@school.demo'));
  for (const u of demo) userIds[u.email.split('@')[0]] = u.id;
  for (const who of ['admin', 'manager', 'teacher1']) token[who] = (await newToken(who)).token;

  [{ id: courseId }] = await db.insert(courses).values({ name: `MCP-${RUN}`, priceMonth: '100' }).returning({ id: courses.id });
  roomIds = (
    await db
      .insert(rooms)
      .values([{ name: `А ${RUN}`, capacity: 5 }, { name: `Б ${RUN}`, capacity: 7 }, { name: `Закрыта ${RUN}`, capacity: 9, isActive: false }])
      .returning({ id: rooms.id })
  ).map((r) => r.id);
  for (const [i, name] of [OWN, FOREIGN].entries()) {
    const [g] = await db
      .insert(groups)
      .values({ name, courseId, teacherId: userIds[`teacher${i + 1}`], startDate: '2003-01-01', endDate: '2003-12-31', status: 'finished' })
      .returning({ id: groups.id });
    const [s] = await db.insert(students).values({ fullName: `Ученик${i} ${RUN}` }).returning({ id: students.id });
    const [e] = await db.insert(groupStudents).values({ groupId: g.id, studentId: s.id, joinedAt: '2003-01-01' }).returning({ id: groupStudents.id });
    await db.insert(charges).values({ enrollmentId: e.id, period: '2003-03-01', amount: '7000000000' });
    groupIds.push(g.id);
    studentIds.push(s.id);
  }
  // Ученик0 ходит и в чужую группу: преподаватель не должен видеть его отметки там
  await db.insert(groupStudents).values({ groupId: groupIds[1], studentId: studentIds[0], joinedAt: '2003-01-01' });
  const held = await db
    .insert(lessons)
    .values([
      { groupId: groupIds[0], roomId: roomIds[0], startsAt: at('10:00'), endsAt: at('11:00'), status: 'done' },
      { groupId: groupIds[1], roomId: roomIds[1], startsAt: at('10:00'), endsAt: at('11:00'), status: 'done' },
      { groupId: groupIds[1], roomId: roomIds[1], startsAt: at('15:00'), endsAt: at('16:00'), status: 'cancelled' },
    ])
    .returning({ id: lessons.id });
  await db.insert(attendance).values([
    { lessonId: held[0].id, studentId: studentIds[0], status: 'present' },
    { lessonId: held[1].id, studentId: studentIds[0], status: 'absent' },
  ]);
  [{ id: leadId }] = await db.insert(leads).values({ fullName: `Лид ${RUN}`, status: 'trial', phone: '+998 90 000-77-77' }).returning({ id: leads.id });
}, 60_000);

afterAll(async () => {
  if (tokenIds.length) {
    await db.delete(aiMessages).where(inArray(aiMessages.sessionId, tokenIds));
    await db.delete(apiTokens).where(inArray(apiTokens.id, tokenIds));
  }
  if (leadId) await db.delete(leads).where(eq(leads.id, leadId));
  if (groupIds.length) {
    const own = db.select({ id: lessons.id }).from(lessons).where(inArray(lessons.groupId, groupIds));
    await db.delete(attendance).where(inArray(attendance.lessonId, own));
    await db.delete(lessons).where(inArray(lessons.groupId, groupIds));
    const enrolled = db.select({ id: groupStudents.id }).from(groupStudents).where(inArray(groupStudents.groupId, groupIds));
    await db.delete(charges).where(inArray(charges.enrollmentId, enrolled));
    await db.delete(groupStudents).where(inArray(groupStudents.groupId, groupIds));
    await db.delete(groups).where(inArray(groups.id, groupIds));
  }
  if (studentIds.length) await db.delete(students).where(inArray(students.id, studentIds));
  if (roomIds.length) await db.delete(rooms).where(inArray(rooms.id, roomIds));
  if (courseId) await db.delete(courses).where(eq(courses.id, courseId));
  await pool.end();
  await app.close();
}, 60_000);

it('выдаёт, показывает и отзывает токены только админ', async () => {
  const body = { name: 'x', userId: userIds.manager, days: 30 };
  await issue(body, 'нет входа').expect(401);
  for (const who of ['manager', 'teacher1', 'student1']) {
    await issue(body, who).expect(403);
    await http().get('/api/tokens').set('Cookie', cookie[who]).expect(403);
    await http().delete(`/api/tokens/${randomUUID()}`).set('Cookie', cookie[who]).expect(403);
  }
  // Сам MCP-токен, даже админский, обычные эндпоинты не открывает — в том числе выпуск токенов
  for (const path of ['/api/tokens', '/api/balances/debtors', '/api/auth/me']) {
    await http().get(path).set('Authorization', `Bearer ${token.admin}`).expect(401);
  }

  expect((await issue({ ...body, userId: userIds.student1 }).expect(400)).body.message).toMatch(/Владельцем/);
  expect((await issue({ ...body, name: ' ' }).expect(400)).body.message).toBe('Введите название токена');
  await issue({ ...body, days: 5000 }).expect(400);
});

it('в базе только хеш, в списке токена нет', async () => {
  const created = await newToken('manager');
  expect(created.token).toMatch(/^crm_[\w-]{43}$/);
  const [row] = await db.select().from(apiTokens).where(eq(apiTokens.id, created.id));
  expect(row.tokenHash).toBe(createHash('sha256').update(created.token).digest('hex'));
  expect(JSON.stringify(row)).not.toContain(created.token);
  expect(row.lastUsedAt).toBeNull();

  expect((await me(created.token).expect(200)).body.role).toBe('manager');
  const list = await http().get('/api/tokens').set('Cookie', cookie.admin).expect(200);
  expect(JSON.stringify(list.body)).not.toMatch(new RegExp(`crm_|${row.tokenHash}`));
  const shown = list.body.find((t: any) => t.id === created.id);
  expect(shown).toMatchObject({ ownerRole: 'manager', ownerActive: true });
  expect(shown.lastUsedAt).not.toBeNull();
});

it('без токена, с чужим, отозванным или истёкшим — 401', async () => {
  await http().get('/api/mcp/me').expect(401);
  // Обычная сессия админа вместо токена тоже не подходит
  await http().get('/api/mcp/me').set('Cookie', cookie.admin).expect(401);
  await http().post('/api/mcp/tools/list_debtors').set('Cookie', cookie.admin).send({}).expect(401);
  await me(`crm_${'a'.repeat(43)}`).expect(401);

  const expired = await newToken('admin');
  await db.update(apiTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(apiTokens.id, expired.id));
  expect((await me(expired.token).expect(401)).body.message).toMatch(/истёк/);

  const revoked = await newToken('admin');
  await me(revoked.token).expect(200);
  await http().delete(`/api/tokens/${revoked.id}`).set('Cookie', cookie.admin).expect(200);
  await me(revoked.token).expect(401);
  await http().delete(`/api/tokens/${revoked.id}`).set('Cookie', cookie.admin).expect(404);
});

it('токен заблокированного пользователя не работает', async () => {
  const [u] = await db
    .insert(users)
    .values({ email: `mcp-${RUN}@school.demo`, passwordHash: 'x', fullName: `Временный ${RUN}`, role: 'manager' })
    .returning({ id: users.id });
  try {
    const { body } = await issue({ name: 'x', userId: u.id, days: 30 }).expect(201);
    await me(body.token).expect(200);
    await db.update(users).set({ isActive: false }).where(eq(users.id, u.id));
    await me(body.token).expect(401);
    await issue({ name: 'x', userId: u.id, days: 30 }).expect(400);
  } finally {
    await db.delete(users).where(eq(users.id, u.id)); // токены удаляются вместе с пользователем
  }
});

it('долги и лиды — админу и менеджеру, преподавателю отказ', async () => {
  for (const name of ['list_debtors', 'list_leads']) {
    expect((await tool('teacher1', name, {}).expect(403)).body.message).toBe('Нет доступа к этим данным');
  }
  const { body: debts } = await tool('manager', 'list_debtors', { group: OWN }).expect(200);
  expect(debts.items.map((s: any) => s.fullName)).toEqual([`Ученик0 ${RUN}`]);

  const { body: found } = await tool('admin', 'list_leads', { status: 'trial' }).expect(200);
  expect(found.byStage).toEqual({ 'Пробный урок': found.count });
  expect(JSON.stringify(found)).toContain(`Лид ${RUN}`);
  expect(JSON.stringify(found)).not.toContain('000-77-77');
});

it('расписание и посещаемость: преподаватель видит только свои группы', async () => {
  expect((await tool('teacher1', 'get_schedule', { ...DAY, group: OWN }).expect(200)).body.count).toBe(1);
  expect((await tool('teacher1', 'get_schedule', { ...DAY, group: FOREIGN }).expect(404)).body.message).toMatch(/нет среди доступных/);
  expect((await tool('admin', 'get_schedule', { ...DAY, group: FOREIGN }).expect(200)).body.count).toBe(2);

  const marks = async (as: string) =>
    (await tool(as, 'get_student_attendance', { ...DAY, student: `Ученик0 ${RUN}` }).expect(200)).body;
  expect(await marks('manager')).toMatchObject({ percent: 50, missedTotal: 1, marks: { count: 2 } });
  const own = await marks('teacher1');
  expect(own).toMatchObject({ percent: 100, missedTotal: 0, groups: [OWN], marks: { count: 1 } });
  expect(JSON.stringify(own)).not.toContain(FOREIGN);

  await tool('teacher1', 'get_student_attendance', { ...DAY, student: `Ученик1 ${RUN}` }).expect(404);
  expect((await tool('admin', 'get_student_attendance', { ...DAY, student: RUN }).expect(400)).body.message).toMatch(
    /несколько студентов.*Ученик0.*Ученик1/,
  );
});

it('свободные аудитории: учитывает перерыв, отмену и неактивные', async () => {
  const at = async (as: string, startTime: string, endTime: string) => {
    const { body } = await tool(as, 'find_free_rooms', { date: '2003-03-04', startTime, endTime }).expect(200);
    const mine = (list: any[]) => list.filter((r) => r.room.endsWith(RUN)).map((r) => r.room[0]);
    return { free: mine(body.free), busy: mine(body.busy), text: JSON.stringify(body) };
  };
  expect(await at('admin', '11:15', '12:00')).toMatchObject({ free: ['А', 'Б'], busy: [] });
  expect(await at('admin', '11:14', '12:00')).toMatchObject({ free: [], busy: ['А', 'Б'] });
  expect(await at('admin', '09:00', '09:45')).toMatchObject({ free: ['А', 'Б'] });
  expect(await at('admin', '15:00', '16:00')).toMatchObject({ free: ['А', 'Б'] }); // урок отменён

  // Преподаватель видит, что аудитория занята, но не чужой группой
  const asTeacher = await at('teacher1', '10:00', '11:00');
  expect(asTeacher.busy).toEqual(['А', 'Б']);
  expect(asTeacher.text).toContain(OWN);
  expect(asTeacher.text).not.toContain(FOREIGN);

  const bad = await tool('admin', 'find_free_rooms', { date: '2003-03-04', startTime: '12:00', endTime: '11:00' }).expect(400);
  expect(bad.body.message).toBe('Конец занятия должен быть позже начала');
});

it('другие инструменты ассистента по токену закрыты, запросы пишутся в ai_messages', async () => {
  for (const name of ['get_dashboard_stats', 'list_payments', 'get_student_billing', 'нет такого']) {
    await tool('admin', encodeURIComponent(name), {}).expect(404);
  }
  const own = await newToken('teacher1');
  const send = (name: string) => http().post(`/api/mcp/tools/${name}`).set('Authorization', `Bearer ${own.token}`).send({});
  await send('list_debtors').expect(403);
  const rows = await db.select().from(aiMessages).where(eq(aiMessages.sessionId, own.id)).orderBy(asc(aiMessages.createdAt));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ channel: 'mcp', userId: userIds.teacher1, content: 'list_debtors {}' });
  expect(rows[0].sources).toMatchObject({ error: 'Нет доступа к этим данным' });
  expect(JSON.stringify(rows)).not.toContain(own.token);
});
