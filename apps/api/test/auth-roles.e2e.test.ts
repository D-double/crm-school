/**
 * Вход и роли (SPEC.md, 6.1–6.3, раздел 11 «Матрица доступа»).
 * Нужна база из DATABASE_URL с миграциями и сидом: pnpm db:migrate && pnpm db:seed
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createDb, users } from '@crm/db';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/create-app';

const ACCOUNTS = {
  admin: { email: 'admin@school.demo', password: process.env.DEMO_ADMIN_PASSWORD!, home: '/app' },
  manager: { email: 'manager@school.demo', password: process.env.DEMO_MANAGER_PASSWORD!, home: '/app/leads' },
  teacher: { email: 'teacher1@school.demo', password: process.env.DEMO_TEACHER_PASSWORD!, home: '/app/schedule' },
  student: { email: 'student1@school.demo', password: process.env.DEMO_STUDENT_PASSWORD!, home: '/app/me' },
} as const;
type RoleKey = keyof typeof ACCOUNTS;

let app: INestApplication;
const cookies = {} as Record<RoleKey, string>;

beforeAll(async () => {
  app = await createApp();
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

describe('Вход', () => {
  it.each(Object.keys(ACCOUNTS) as RoleKey[])('%s входит и получает свою главную страницу', async (role) => {
    const acc = ACCOUNTS[role];
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: acc.email, password: acc.password })
      .expect(200);

    expect(res.body.user.role).toBe(role);
    expect(res.body.home).toBe(acc.home);
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);

    const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const session = setCookie.find((c) => c.startsWith('session='));
    expect(session).toBeDefined();
    expect(session).toMatch(/HttpOnly/i);
    cookies[role] = session!.split(';')[0];

    const me = await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookies[role]).expect(200);
    expect(me.body.user.email).toBe(acc.email);
  });

  it('неверный пароль → 401 с общим сообщением', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: ACCOUNTS.admin.email, password: 'wrong-password' })
      .expect(401);
    expect(res.body.message).toBe('Неверный email или пароль');
  });

  it('несуществующий email → 401 с тем же сообщением', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'nobody@school.demo', password: 'whatever-123' })
      .expect(401);
    expect(res.body.message).toBe('Неверный email или пароль');
  });

  it('без входа API отвечает 401', async () => {
    await request(app.getHttpServer()).get('/api/auth/me').expect(401);
    await request(app.getHttpServer()).get('/api/payments').expect(401);
  });

  it('поддельная cookie → 401', async () => {
    await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', 'session=abc.def.ghi').expect(401);
  });

  it('пароли в базе хранятся только хешем argon2id', async () => {
    const { db, pool } = createDb(process.env.DATABASE_URL, 1);
    const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.email, ACCOUNTS.admin.email));
    await pool.end();
    expect(row.hash.startsWith('$argon2id$')).toBe(true);
    expect(row.hash).not.toContain(ACCOUNTS.admin.password);
  });
});

describe('API оплат: доступ по ролям', () => {
  it.each([
    ['admin', 200],
    ['manager', 200],
    ['teacher', 403],
    ['student', 403],
  ] as Array<[RoleKey, number]>)('%s → %i', async (role, status) => {
    const res = await request(app.getHttpServer()).get('/api/payments').set('Cookie', cookies[role]);
    expect(res.status).toBe(status);
    if (status === 403) expect(res.body.message).toBe('Недостаточно прав для этого действия');
  });
});
