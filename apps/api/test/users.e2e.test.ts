/** Учётные записи (SPEC.md, 6.2): создаёт и меняет только админ, пароль — только хеш. */
import type { INestApplication } from '@nestjs/common';
import { eq, inArray, like } from 'drizzle-orm';
import request from 'supertest';
import { createDb, hashPassword, students, users } from '@crm/db';
import { isDemoAccount } from '@crm/shared';
import { createApp } from '../src/create-app';

const RUN = `${Date.now().toString(36)}${process.pid}`;
const { db, pool } = createDb(process.env.DATABASE_URL, 1);
const password = `Пароль-${RUN}`;
const email = (name: string) => `${name}-${RUN}@school.demo`;

let app: INestApplication;
let admin: string;
let adminId: string;

const login = (e: string, p: string) => request(app.getHttpServer()).post('/api/auth/login').send({ email: e, password: p });
const sessionOf = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('session='))!.split(';')[0];
const call = (method: 'get' | 'post' | 'patch', path: string, session = admin) =>
  request(app.getHttpServer())[method](`/api${path}`).set('Cookie', session);
const create = (name: string, extra = {}) =>
  call('post', '/users').send({ fullName: `Тест ${RUN}`, email: email(name), password, role: 'teacher', ...extra });

beforeAll(async () => {
  app = await createApp();
  await app.init();
  // Свой админ: демо-админа тест не трогает
  const [row] = await db
    .insert(users)
    .values({ email: email('admin'), passwordHash: await hashPassword(password), fullName: `Админ ${RUN}`, role: 'admin' })
    .returning({ id: users.id });
  adminId = row.id;
  admin = sessionOf(await login(email('admin'), password).expect(200));
});

afterAll(async () => {
  await db.delete(students).where(inArray(students.fullName, [`Студент ${RUN}`, `Новое имя ${RUN}`]));
  await db.delete(users).where(like(users.email, `%-${RUN}@school.demo`));
  await pool.end();
  await app?.close();
});

it('админ создаёт преподавателя: тот входит, в ответе нет хеша, в базе нет пароля', async () => {
  const { body } = await create('Teacher', { phone: '+998 90 000-00-01' }).expect(201);
  expect(body).toEqual({
    id: expect.any(String),
    fullName: `Тест ${RUN}`,
    email: email('teacher'),
    phone: '+998 90 000-00-01',
    role: 'teacher',
    isActive: true,
  });
  expect((await login(email('teacher'), password).expect(200)).body.user.role).toBe('teacher');
  const [row] = await db.select().from(users).where(eq(users.id, body.id));
  expect(row.passwordHash).toMatch(/^\$argon2id\$/);
  expect(JSON.stringify((await call('get', '/users?all=true').expect(200)).body)).not.toContain('argon2');
});

it('занятый email — 409; роль студента, короткий пароль и неверный телефон — 400', async () => {
  await create('dup').expect(201);
  expect((await create('DUP').expect(409)).body.message).toBe('Пользователь с таким email уже есть');
  await create('student', { role: 'student' }).expect(400);
  await create('short', { password: '1234567' }).expect(400);
  await create('phone', { phone: 'abc' }).expect(400);
});

it('блокировка закрывает доступ сразу, заблокированный виден только с all=true', async () => {
  const { id } = (await create('block').expect(201)).body;
  const session = sessionOf(await login(email('block'), password).expect(200));
  await call('patch', `/users/${id}`).send({ isActive: false }).expect(200);
  await call('get', '/auth/me', session).expect(401);
  await login(email('block'), password).expect(401);
  const ids = async (query: string) => (await call('get', `/users${query}`).expect(200)).body.map((u: { id: string }) => u.id);
  expect(await ids('')).not.toContain(id);
  expect(await ids('?all=true')).toContain(id);
  await call('patch', `/users/${id}`).send({ isActive: true }).expect(200);
  await login(email('block'), password).expect(200);
});

it('себя заблокировать нельзя; роль, email и пароль через правку не меняются', async () => {
  await call('patch', `/users/${adminId}`).send({ isActive: false }).expect(400);
  const { id } = (await create('patch').expect(201)).body;
  const { body } = await call('patch', `/users/${id}`)
    .send({ role: 'admin', email: 'x@school.demo', passwordHash: 'x', phone: '' })
    .expect(200);
  expect(body).toMatchObject({ role: 'teacher', email: email('patch'), phone: null });
  await login(email('patch'), password).expect(200);
});

it('имя студента меняется и в его карточке', async () => {
  const [u] = await db
    .insert(users)
    .values({ email: email('card'), passwordHash: 'нет входа', fullName: `Студент ${RUN}`, role: 'student' })
    .returning({ id: users.id });
  await db.insert(students).values({ userId: u.id, fullName: `Студент ${RUN}` });
  await call('patch', `/users/${u.id}`).send({ fullName: `Новое имя ${RUN}` }).expect(200);
  const [card] = await db.select().from(students).where(eq(students.userId, u.id));
  expect(card.fullName).toBe(`Новое имя ${RUN}`);
});

it('демо-аккаунты из README защищены от блокировки и сброса пароля', async () => {
  const demo = ((await call('get', '/users?all=true').expect(200)).body as Array<{ id: string; email: string }>).filter((u) =>
    isDemoAccount(u.email),
  );
  expect(demo).toHaveLength(9);
  const hashes = () =>
    db.select({ id: users.id, hash: users.passwordHash, isActive: users.isActive }).from(users)
      .where(inArray(users.id, demo.map((u) => u.id))).orderBy(users.id);
  const before = await hashes();
  for (const { id } of demo) {
    await call('patch', `/users/${id}`).send({ isActive: false }).expect(403);
    await call('post', `/users/${id}/reset-password`).send({ password: `взлом-${RUN}` }).expect(403);
  }
  expect(await hashes()).toEqual(before);
});

it('сброс пароля: старый не подходит, новый подходит', async () => {
  const { id } = (await create('reset').expect(201)).body;
  await call('post', `/users/${id}/reset-password`).send({ password: `новый-${RUN}` }).expect(200, { ok: true });
  await login(email('reset'), password).expect(401);
  await login(email('reset'), `новый-${RUN}`).expect(200);
});
