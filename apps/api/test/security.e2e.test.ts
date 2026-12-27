/**
 * Исправления после аудита безопасности: лимиты не обойти подменой IP, данные не попадают в логи.
 * Все запросы здесь — с нового X-Forwarded-For, как делал бы взломщик.
 */
import { Logger, type INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createDb, users } from '@crm/db';
import { GeminiService } from '../src/ai/gemini.service';
import { describeError } from '../src/common/describe-error';
import { WindowLimiter } from '../src/common/window-limiter';
import { createApp } from '../src/create-app';
import { LeadsService } from '../src/leads/leads.service';
import { SiteChatService } from '../src/site/site-chat.service';

const { db, pool } = createDb(process.env.DATABASE_URL, 1);
let app: INestApplication;
let lastIp = 0;
const post = (path: string, body: object) =>
  request(app.getHttpServer())
    .post(`/api${path}`)
    .set('X-Forwarded-For', `10.88.${Math.floor(++lastIp / 250)}.${lastIp % 250}`)
    .send(body);

beforeAll(async () => {
  app = await createApp();
  await app.init();
  jest.spyOn(app.get(GeminiService), 'configured', 'get').mockReturnValue(false);
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  await app?.close();
  await pool.end();
});

describe('Подбор пароля', () => {
  const login = (email: string, password: string) => post('/auth/login', { email, password });

  it('после 10 неудач вход по этому email закрыт с любого адреса, остальные входят', async () => {
    const email = `nobody-${randomUUID()}@school.demo`;
    for (let i = 0; i < 10; i++) await login(email, 'wrong').expect(401);
    const res = await login(email.toUpperCase(), 'wrong').expect(429);
    expect(res.body.message).toMatch(/Слишком много попыток/);
    await login('manager@school.demo', process.env.DEMO_MANAGER_PASSWORD!).expect(200);
  });

  it('удачный вход обнуляет счётчик: опечатки за день не складываются', async () => {
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 6; i++) await login('student5@school.demo', 'wrong').expect(401);
      await login('student5@school.demo', process.env.DEMO_STUDENT_PASSWORD!).expect(200);
    }
  });

  it('пачка одновременных запросов лимит не обходит', async () => {
    const email = `burst-${randomUUID()}@school.demo`;
    const all = await Promise.all(Array.from({ length: 15 }, () => login(email, 'wrong')));
    expect(all.filter((r) => r.status === 401)).toHaveLength(10);
    expect(all.filter((r) => r.status === 429)).toHaveLength(5);
  });
});

describe('Общие лимиты сайта', () => {
  it('больше 60 заявок в час со всех адресов — 429, лиды сверх лимита не создаются', async () => {
    const create = jest.spyOn(app.get(LeadsService), 'createFromSite').mockResolvedValue(undefined as never);
    const lead = { fullName: 'Тест Лимитов', phone: '+998 90 000-00-90' };
    for (let i = 0; i < 60; i++) await post('/public/leads', lead).expect(201);
    await post('/public/leads', lead).expect(429);
    expect(create).toHaveBeenCalledTimes(60);
  });

  it('больше 300 вопросов за 10 минут со всех адресов — 429, Gemini не вызывается', async () => {
    const ask = jest.spyOn(app.get(SiteChatService), 'ask').mockResolvedValue({ answered: false, answer: '', sources: [] });
    const question = { sessionId: randomUUID(), message: 'Вопрос' };
    for (let i = 0; i < 300; i++) await post('/public/chat', question).expect(200);
    await post('/public/chat', question).expect(429);
    expect(ask).toHaveBeenCalledTimes(300);
  });
});

it('WindowLimiter: после окна счёт начинается заново', () => {
  jest.spyOn(Date, 'now').mockReturnValue(1000);
  const limiter = new WindowLimiter(1, 500, 'много');
  limiter.hit('a');
  expect(() => limiter.hit('a')).toThrow('много');
  limiter.hit('b');
  jest.spyOn(Date, 'now').mockReturnValue(1500);
  limiter.hit('a');
});

describe('Логи и ответы', () => {
  const SECRET = 'Секретов Секрет';

  it('ошибка базы: в логе код и место, но не данные', async () => {
    const error = await db
      .insert(users)
      .values({ email: `${SECRET}@x`, passwordHash: SECRET, fullName: SECRET, role: SECRET as never })
      .then(() => null, (e: Error) => e);
    expect(error!.message).toContain(SECRET); // сама ошибка данные содержит
    const text = describeError(error);
    expect(text).toMatch(/^Ошибка базы \w{5}/);
    expect(text).toContain('at ');
    expect(text).not.toContain(SECRET);
    expect(describeError(new Error('обычная'))).toContain('обычная');
  });

  it('непредвиденная ошибка API: 500 без подробностей, данные запроса не в логе', async () => {
    const lines: string[] = [];
    jest.spyOn(Logger.prototype, 'error').mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
    const std = jest.spyOn(process.stderr, 'write').mockImplementation((s) => (lines.push(String(s)), true));
    const failure = Object.assign(new Error(`Failed query: insert\nparams: ${SECRET}`), {
      params: [SECRET],
      cause: Object.assign(new Error(SECRET), { code: '22021' }),
    });
    // Общий лимит вопросов этого приложения уже исчерпан — нужно новое
    const other = await createApp();
    try {
      await other.init();
      jest.spyOn(other.get(SiteChatService), 'ask').mockRejectedValue(failure);
      const res = await request(other.getHttpServer())
        .post('/api/public/chat')
        .send({ sessionId: randomUUID(), message: SECRET })
        .expect(500);
      expect(JSON.stringify(res.body)).not.toContain(SECRET);
    } finally {
      std.mockRestore();
      await other.close();
    }
    const log = lines.join('\n');
    expect(log).toContain('Ошибка базы 22021');
    expect(log).not.toContain(SECRET);
  });

  it('нулевой символ — 400, а не 500; битый JSON — 400', async () => {
    const res = await post('/public/chat', { sessionId: randomUUID(), message: 'а\0б' }).expect(400);
    expect(res.body.message).toMatch(/недопустимый символ/);
    await request(app.getHttpServer()).post('/api/public/chat').set('Content-Type', 'application/json').send('{"a":').expect(400);
  });

  it('ответы не раскрывают сервер и запрещают угадывать тип файла', async () => {
    const res = await request(app.getHttpServer()).get('/api/public/courses').expect(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
