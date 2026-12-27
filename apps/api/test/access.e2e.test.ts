/**
 * Доступ по ролям целиком (SPEC.md, 6.1–6.2): каждый эндпоинт API × каждая роль.
 * Список эндпоинтов берётся из самого приложения: новый эндпоинт без строки в таблице роняет тест.
 */
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { createDb, hashPassword, students, users } from '@crm/db';
import { createApp } from '../src/create-app';

const RUN = `${Date.now().toString(36)}${process.pid}`;
const { db, pool } = createDb(process.env.DATABASE_URL, 1);
const NONE = '00000000-0000-4000-8000-000000000000';
const WHO = { A: 'admin', M: 'manager', T: 'teacher1', S: 'student1' } as const;

/** Кому можно: A — админ, M — менеджер, T — преподаватель, S — студент. */
const ACCESS: Record<string, string> = {
  'GET /auth/me': 'AMTS',
  'POST /assistant/chat': 'AMTS',

  // Деньги: преподавателю и студенту закрыты полностью, студент видит только /me/billing
  'GET /payments': 'AM',
  'POST /payments': 'AM',
  'POST /charges/run': 'AM',
  'GET /balances': 'AM',
  'GET /balances/debtors': 'AM',
  'GET /students/:id/billing': 'AM',

  'GET /me/billing': 'S',
  'GET /me/schedule': 'S',
  'GET /me/attendance': 'S',

  'GET /leads': 'AM',
  'GET /leads/managers': 'AM',
  'POST /leads': 'AM',
  'PATCH /leads/:id': 'AM',
  'PATCH /leads/:id/status': 'AM',
  'GET /leads/:id/history': 'AM',
  'POST /leads/:id/convert': 'AM',

  'GET /students/:id/parents': 'AM',
  'POST /students/:id/parents': 'AM',
  'POST /parents/:id/link-code': 'AM',
  'DELETE /parents/:id': 'AM',

  'GET /courses': 'AMT',
  'POST /courses': 'A',
  'PATCH /courses/:id': 'A',
  'GET /rooms': 'AMT',
  'POST /rooms': 'A',
  'PATCH /rooms/:id': 'A',
  'GET /groups': 'AMT',
  'GET /groups/:id': 'AMT',
  'POST /groups': 'A',
  'PATCH /groups/:id': 'A',
  'PUT /groups/:id/slots': 'A',
  'POST /groups/:id/lessons/generate': 'A',
  'GET /groups/:id/attendance': 'A',
  'GET /lessons': 'AMT',
  'GET /lessons/:id/attendance': 'AMT',
  'PUT /lessons/:id/attendance': 'AT',

  'GET /users': 'A',
  'POST /users': 'A',
  'PATCH /users/:id': 'A',
  'POST /users/:id/reset-password': 'A',
  'GET /dashboard': 'A',
  'GET /documents': 'A',
  'POST /documents': 'A',
  'POST /documents/:id/index': 'A',
  'GET /documents/:id/download': 'A',
  'DELETE /documents/:id': 'A',
  'GET /tokens': 'A',
  'POST /tokens': 'A',
  'DELETE /tokens/:id': 'A',

  // Только по MCP-токену: обычный вход не подходит никому (mcp.e2e.test.ts)
  'GET /mcp/me': '',
  'POST /mcp/tools/:name': '',
};
/** Без входа. Webhook Telegram (telegram.e2e.test.ts) и Vercel Cron (billing.e2e.test.ts) проверяют свой секрет сами. */
const PUBLIC = [
  'GET /health', 'POST /auth/login', 'POST /auth/logout', 'GET /public/courses', 'POST /public/chat', 'POST /public/leads',
  'POST /telegram/webhook', 'GET /cron/charges',
];

let app: INestApplication;
const cookie: Record<string, string> = {};
const call = (route: string, session?: string) => {
  const [method, path] = route.split(' ');
  const url = `/api${path.replace(':id', NONE).replace(':name', 'list_debtors')}`;
  const req = request(app.getHttpServer())[method.toLowerCase() as 'get'](url);
  if (session) req.set('Cookie', session);
  return method === 'GET' || method === 'DELETE' ? req : req.send({});
};
const login = (email: string, password: string) => request(app.getHttpServer()).post('/api/auth/login').send({ email, password });
const sessionOf = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('session='))!.split(';')[0];

beforeAll(async () => {
  app = await createApp();
  await app.init();
  for (const who of [...Object.values(WHO), 'student2']) {
    const password = process.env[`DEMO_${who.replace(/\d/, '').toUpperCase()}_PASSWORD`]!;
    cookie[who] = sessionOf(await login(`${who}@school.demo`, password).expect(200));
  }
});

afterAll(async () => {
  await pool.end();
  await app?.close();
});

it('в таблице доступа есть все эндпоинты приложения и нет лишних', () => {
  const stack = (app.getHttpAdapter().getInstance() as any).router.stack as any[];
  const routes = stack
    .filter((l) => l.route)
    .flatMap((l) => Object.keys(l.route.methods).map((m) => `${m.toUpperCase()} ${l.route.path.replace(/^\/api/, '')}`));
  expect([...new Set(routes)].sort()).toEqual([...Object.keys(ACCESS), ...PUBLIC].sort());
});

it.each(Object.entries(ACCESS))('%s — только %s', async (route, allowed) => {
  const letters = Object.keys(WHO) as Array<keyof typeof WHO>;
  const [anonymous, ...statuses] = await Promise.all(
    [undefined, ...letters.map((l) => cookie[WHO[l]])].map(async (session) => (await call(route, session)).status),
  );
  expect(anonymous).toBe(401);
  letters.forEach((letter, i) => {
    // Пустой запрос к несуществующей записи: кому можно, получает 200, 400 или 404, но не отказ
    if (allowed.includes(letter)) expect([letter, [200, 400, 404].includes(statuses[i]), statuses[i]]).toEqual([letter, true, statuses[i]]);
    else expect([letter, statuses[i]]).toEqual([letter, route.includes('/mcp/') ? 401 : 403]);
  });
});

it('студент не увидит чужие данные, подставив чужой id', async () => {
  const [other] = await db
    .select({ id: students.id })
    .from(students)
    .innerJoin(users, eq(users.id, students.userId))
    .where(eq(users.email, 'student2@school.demo'));
  const get = async (path: string, who = 'student1') =>
    (await request(app.getHttpServer()).get(`/api${path}`).set('Cookie', cookie[who]).expect(200)).body;
  const month = 'from=2026-12-01&to=2026-12-31';
  for (const path of ['/me/billing?', '/me/attendance?', `/me/schedule?${month}`]) {
    const mine = await get(path);
    expect(await get(`${path}&studentId=${other.id}&userId=${other.id}`)).toEqual(mine);
  }
  // Данные двух студентов действительно разные, иначе сравнение выше ничего не доказывает
  expect(await get('/me/billing')).not.toEqual(await get('/me/billing', 'student2'));
  for (const path of [`/students/${other.id}/billing`, `/students/${other.id}/parents`]) {
    await request(app.getHttpServer()).get(`/api${path}`).set('Cookie', cookie.student1).expect(403);
  }
});

describe('Сессия', () => {
  const me = (session: string) => request(app.getHttpServer()).get('/api/auth/me').set('Cookie', session);
  let userId: string;
  const email = `access-${RUN}@school.demo`;
  const password = `Пароль-${RUN}`;

  beforeAll(async () => {
    const [u] = await db
      .insert(users)
      .values({ email, passwordHash: await hashPassword(password), fullName: `Доступ ${RUN}`, role: 'teacher' })
      .returning({ id: users.id });
    userId = u.id;
  });
  afterAll(async () => {
    if (userId) await db.delete(users).where(eq(users.id, userId));
  });

  it('заблокированный пользователь теряет доступ сразу и не может войти', async () => {
    const session = sessionOf(await login(email, password).expect(200));
    await me(session).expect(200);
    await db.update(users).set({ isActive: false }).where(eq(users.id, userId));
    await me(session).expect(401);
    expect((await login(email, password).expect(401)).body.message).toBe('Неверный email или пароль');
    await db.update(users).set({ isActive: true }).where(eq(users.id, userId));
  });

  it('роль берётся из базы, а не из токена; чужая подпись и истёкший срок — 401', async () => {
    const jwt = app.get(JwtService);
    const inflated = `session=${await jwt.signAsync({ sub: userId, role: 'admin' })}`;
    expect((await me(inflated).expect(200)).body.user.role).toBe('teacher');
    await request(app.getHttpServer()).get('/api/payments').set('Cookie', inflated).expect(403);

    await me(`session=${await new JwtService({ secret: 'другой секрет' }).signAsync({ sub: userId })}`).expect(401);
    await me(`session=${await jwt.signAsync({ sub: userId }, { expiresIn: -1 })}`).expect(401);
    await me(`session=${await jwt.signAsync({ sub: NONE })}`).expect(401);
  });

  it('выход удаляет cookie', async () => {
    const res = await request(app.getHttpServer()).post('/api/auth/logout').expect(200);
    expect(String(res.headers['set-cookie'])).toMatch(/session=;.*Expires=Thu, 01 Jan 1970/);
  });
});
