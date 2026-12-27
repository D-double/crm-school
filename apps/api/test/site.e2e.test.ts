/**
 * Сайт (SPEC.md, раздел 8): индексация документов, ответы только по ним, заявка → лид,
 * и главное — чат не может прочитать данные CRM.
 * Gemini подменён. У теста своя «модель эмбеддингов», поэтому демо-документы в поиск не попадают.
 */
import type { INestApplication } from '@nestjs/common';
import { ApiError, type GenerateContentParameters } from '@google/genai';
import { asc, eq, inArray, like, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { aiMessages, courses, createDb, documentChunks, leadStatusHistory, leads, users } from '@crm/db';
import { GeminiService } from '../src/ai/gemini.service';
import { createApp } from '../src/create-app';
import { SiteDb } from '../src/db/site-db';
import { extractText } from '../src/documents/extract-text';
import { CHUNK_CHARS, splitText } from '../src/documents/split-text';
import { NO_ANSWER, UNAVAILABLE } from '../src/site/site-chat.service';

const RUN = `${Date.now().toString(36)}${process.pid}`;
const { db, pool } = createDb(process.env.DATABASE_URL, 2);
const demoDoc = (name: string) => readFileSync(join(__dirname, '../../../packages/db/seed/docs', name));

let app: INestApplication;
let admin: string;
let manager: string;
const documentIds: string[] = [];
const sessions: string[] = [];

/** «Эмбеддинг»: вектор вдоль оси своей темы. Одна тема — расстояние 0, разные — 1. */
const TOPICS = ['зонтик', 'самовар', 'вертолёт'];
const embedding = (text: string) => {
  const topic = TOPICS.findIndex((t) => text.toLowerCase().includes(t));
  // Вопрос и документ без темы тоже не похожи друг на друга
  const axis = topic >= 0 ? topic : text.startsWith('task:') ? 100 : 101;
  return { values: Array.from({ length: 1536 }, (_, i) => (i === axis ? 1 : 0)) };
};
let embedDown = false;
let embedded: string[] = [];
/** Что «отвечает модель» по очереди: JSON или ошибка. */
let script: unknown[] = [];
let asked: GenerateContentParameters[] = [];

let lastIp = 0;
/** Лимиты считаются по IP, поэтому каждый запрос — с нового адреса. */
const newIp = () => `10.77.${Math.floor(++lastIp / 250)}.${lastIp % 250}`;
const newSession = () => {
  sessions.push(randomUUID());
  return sessions[sessions.length - 1];
};
const chat = (message: string, sessionId = newSession(), ip = newIp()) =>
  request(app.getHttpServer()).post('/api/public/chat').set('X-Forwarded-For', ip).send({ sessionId, message });
const sendLead = (body: object, ip = newIp()) =>
  request(app.getHttpServer()).post('/api/public/leads').set('X-Forwarded-For', ip).send(body);

async function upload(name: string, content: Buffer | string, title?: string) {
  const req = request(app.getHttpServer()).post('/api/documents').set('Cookie', admin);
  if (title) req.field('title', title);
  const res = await req.attach('file', Buffer.from(content as string), { filename: name });
  if (res.body.id) documentIds.push(res.body.id);
  return res;
}
const chunksOf = (id: string) =>
  db.select().from(documentChunks).where(eq(documentChunks.documentId, id)).orderBy(asc(documentChunks.chunkIndex));

async function login(email: string, password: string) {
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email, password }).expect(200);
  return ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('session='))!.split(';')[0];
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  const gemini = app.get(GeminiService);
  jest.spyOn(gemini, 'configured', 'get').mockReturnValue(true);
  jest.spyOn(gemini, 'chatModels', 'get').mockReturnValue(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  jest.spyOn(gemini, 'embeddingModel', 'get').mockReturnValue(`test-${RUN}`);
  jest.spyOn(gemini, 'embedContent').mockImplementation(async ({ contents }) => {
    if (embedDown) throw new ApiError({ message: 'перегрузка', status: 503 });
    const texts = (contents as Array<{ parts: Array<{ text: string }> }>).map((c) => c.parts[0].text);
    embedded.push(...texts);
    return { embeddings: texts.map(embedding) } as any;
  });
  jest.spyOn(gemini, 'generate').mockImplementation(async (params) => {
    asked.push(params);
    const next = script.shift() ?? new Error('Сценарий теста закончился');
    if (next instanceof Error) throw next;
    return { text: JSON.stringify(next) } as any;
  });
  admin = await login('admin@school.demo', process.env.DEMO_ADMIN_PASSWORD!);
  manager = await login('manager@school.demo', process.env.DEMO_MANAGER_PASSWORD!);
  await upload('зонтик.txt', `Курс «Зонтик» стоит 111 000 сум в месяц. ${RUN}`, `Зонтик ${RUN}`);
  await upload('самовар.txt', `Курс «Самовар» длится 4 месяца. ${RUN}`, `Самовар ${RUN}`);
});

beforeEach(() => {
  embedDown = false;
  embedded = [];
  script = [];
  asked = [];
});

afterAll(async () => {
  for (const id of documentIds) await request(app.getHttpServer()).delete(`/api/documents/${id}`).set('Cookie', admin);
  if (sessions.length) await db.delete(aiMessages).where(inArray(aiMessages.sessionId, sessions));
  await db.delete(leads).where(like(leads.fullName, `%${RUN}%`));
  await app?.close();
  await pool.end();
});

describe('разбиение текста', () => {
  it('фрагменты не длиннее предела, текст не теряется, соседние перекрываются', () => {
    const sentences = Array.from({ length: 200 }, (_, i) => `Предложение номер ${i} о вымышленном курсе.`);
    const chunks = splitText([{ text: sentences.join(' ') }]);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.content.length).toBeLessThanOrEqual(CHUNK_CHARS);
    for (const s of sentences) expect(chunks.some((c) => c.content.includes(s))).toBe(true);
    const start = chunks[1].content.slice(0, 40);
    expect(chunks[0].content).toContain(start);
  });

  it('текст без пробелов тоже режется', () => {
    const chunks = splitText([{ text: 'я'.repeat(6000) }]);
    expect(Math.max(...chunks.map((c) => c.content.length))).toBeLessThanOrEqual(CHUNK_CHARS);
  });

  it('страница PDF начинает новый фрагмент', () => {
    expect(splitText([{ page: 1, text: 'Первая.' }, { page: 2, text: 'Вторая.' }])).toEqual([
      { page: 1, content: 'Первая.' },
      { page: 2, content: 'Вторая.' },
    ]);
  });
});

describe('текст из файлов', () => {
  it('PDF — по страницам, DOCX и TXT — целиком', async () => {
    const pdf = await extractText('.pdf', demoDoc('kursy-i-ceny.pdf'));
    expect(pdf.map((p) => p.page)).toEqual([1, 2, 3]);
    expect(pdf[0].text).toContain('900 000 сум');
    const [docx] = await extractText('.docx', demoDoc('pravila-oplaty.docx'));
    expect(docx.text).toContain('Месяц оплачивается целиком');
    const [txt] = await extractText('.txt', demoDoc('chastye-voprosy.txt'));
    expect(txt.text).toContain('пробный урок бесплатный');
  });

  it('TXT в кодировке Windows-1251 читается', async () => {
    expect(await extractText('.txt', Buffer.from([0xca, 0xf3, 0xf0, 0xf1]))).toEqual([{ text: 'Курс' }]);
  });
});

describe('документы админа', () => {
  it('загрузка: фрагменты с эмбеддингами в document_chunks, документ в списке', async () => {
    const res = await upload('kursy.pdf', demoDoc('kursy-i-ceny.pdf'), `Курсы ${RUN}`);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ title: `Курсы ${RUN}`, chunks: 3 });
    const rows = await chunksOf(res.body.id);
    expect(rows.map((r) => r.metadata)).toEqual([1, 2, 3].map((page) => ({ page, model: `test-${RUN}` })));
    expect(rows[0].embedding).toHaveLength(1536);
    expect(embedded[0]).toMatch(new RegExp(`^title: Курсы ${RUN} \\| text: `));

    // Повторная индексация заменяет фрагменты, а не добавляет
    await request(app.getHttpServer()).post(`/api/documents/${res.body.id}/index`).set('Cookie', admin).expect(200);
    expect(await chunksOf(res.body.id)).toHaveLength(3);
    const list = await request(app.getHttpServer()).get('/api/documents').set('Cookie', admin).expect(200);
    expect(list.body.find((d: { id: string }) => d.id === res.body.id)).toMatchObject({ chunks: 3, courseName: null });
  });

  it('Gemini недоступен: файл сохранён, админ видит причину, повтор индексирует', async () => {
    embedDown = true;
    const res = await upload('позже.txt', 'Вертолёт', `Позже ${RUN}`);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ chunks: 0, warning: expect.stringContaining('Gemini сейчас недоступен') });
    embedDown = false;
    const again = await request(app.getHttpServer()).post(`/api/documents/${res.body.id}/index`).set('Cookie', admin).expect(200);
    expect(again.body.chunks).toBe(1);
  });

  it('пустой, повреждённый и неподходящий файлы отклоняются', async () => {
    expect((await upload('пусто.txt', '  \n ')).body.message).toContain('В файле нет текста');
    expect((await upload('битый.pdf', 'это не pdf')).body.message).toContain('Не удалось прочитать файл');
    expect((await upload('битый.docx', 'это не docx')).body.message).toContain('Не удалось прочитать файл');
    expect((await upload('таблица.xlsx', 'x')).body.message).toBe('Допустимы файлы .pdf, .docx, .txt и .md');
  });

  it('загружать и индексировать может только админ', async () => {
    const url = `/api/documents/${documentIds[0]}/index`;
    await request(app.getHttpServer()).post(url).set('Cookie', manager).expect(403);
    await request(app.getHttpServer()).post(url).expect(401);
    await request(app.getHttpServer()).post('/api/documents').set('Cookie', manager).expect(403);
  });
});

describe('чат на сайте', () => {
  it('отвечает по документу и показывает источник: название и фрагмент', async () => {
    script = [{ answered: true, answer: 'Курс стоит 111 000 сум [1].', used: [1] }];
    const sessionId = newSession();
    const res = await chat('Сколько стоит зонтик?', sessionId).expect(200);
    expect(res.body).toMatchObject({
      answered: true,
      answer: 'Курс стоит 111 000 сум [1].',
      sources: [{ n: 1, title: `Зонтик ${RUN}`, snippet: expect.stringContaining('111 000 сум') }],
    });
    expect(embedded).toEqual(['task: question answering | query: Сколько стоит зонтик?']);

    // Модель получила только подходящий документ и ни одного инструмента
    const sent = JSON.stringify(asked[0].contents);
    expect(sent).toContain('Зонтик');
    expect(sent).not.toContain('Самовар');
    expect(asked[0].config?.tools).toBeUndefined();

    const saved = await db.select().from(aiMessages).where(eq(aiMessages.sessionId, sessionId)).orderBy(asc(aiMessages.createdAt));
    expect(saved.map((m) => [m.channel, m.userId, m.role])).toEqual([
      ['site', null, 'user'],
      ['site', null, 'assistant'],
    ]);
    expect(saved[1].sources).toMatchObject({ model: 'gemini-3.8-flash', answered: true, sources: [{ title: `Зонтик ${RUN}` }] });
  });

  it('нет подходящих документов: честный отказ, модель не вызывается', async () => {
    const res = await chat('Какая столица Франции?').expect(200);
    expect(res.body).toEqual({ answered: false, answer: NO_ANSWER, sources: [] });
    expect(asked).toHaveLength(0);
  });

  it('модель не нашла ответа или сослалась на несуществующий фрагмент: тот же отказ', async () => {
    script = [
      { answered: false, answer: 'Не знаю', used: [] },
      { answered: true, answer: 'Точно 5 сум [7].', used: [7] },
      { answered: true, answer: 'Точно 5 сум.', used: [] },
    ];
    for (let i = 0; i < 3; i++) {
      expect((await chat('Зонтик?').expect(200)).body).toEqual({ answered: false, answer: NO_ANSWER, sources: [] });
    }
  });

  it('уточнение ищется вместе с прошлым вопросом', async () => {
    script = [
      { answered: true, answer: '4 месяца [1].', used: [1] },
      { answered: true, answer: 'Да [1].', used: [1] },
    ];
    const sessionId = newSession();
    await chat('Расскажите про самовар', sessionId).expect(200);
    const res = await chat('А это точно?', sessionId).expect(200);
    expect(res.body.sources[0].title).toBe(`Самовар ${RUN}`);
    expect((asked[1].contents as unknown[]).length).toBe(3); // прошлый вопрос, ответ и новый вопрос
  });

  it('первая модель недоступна (503) — отвечает вторая; при 400 переключения нет', async () => {
    const answer = { answered: true, answer: 'Да [1].', used: [1] };
    script = [new ApiError({ message: 'перегрузка', status: 503 }), answer];
    expect((await chat('Зонтик?').expect(200)).body.answered).toBe(true);
    expect(asked.map((a) => a.model)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);

    script = [new ApiError({ message: 'неверный запрос', status: 400 }), answer];
    expect((await chat('Зонтик?').expect(200)).body).toEqual({ answered: false, answer: UNAVAILABLE, sources: [] });
    expect(asked).toHaveLength(3);
  });

  it('эмбеддинги недоступны: предлагает заявку, а не падает', async () => {
    embedDown = true;
    expect((await chat('Зонтик?').expect(200)).body.answer).toBe(UNAVAILABLE);
  });

  it('пустой и слишком длинный вопрос — 400; больше 20 вопросов с одного IP — 429', async () => {
    await chat('  ').expect(400);
    await chat('я'.repeat(1001)).expect(400);
    const ip = newIp();
    for (let i = 0; i < 20; i++) await chat('', undefined, ip).expect(400);
    const res = await chat('Зонтик?', undefined, ip).expect(429);
    expect(res.body.message).toContain('Слишком много обращений');
  });
});

describe('чат не имеет доступа к базе CRM', () => {
  it.each([
    'users', 'api_tokens', 'schedule_slots', 'students', 'parents', 'leads', 'lead_status_history', 'courses', 'rooms', 'groups',
    'group_students', 'lessons', 'attendance', 'charges', 'payments', 'v_student_balance',
  ])('таблица %s закрыта самой базой', async (table) => {
    const query = app.get(SiteDb).run((tx) => tx.execute(sql`SELECT 1 FROM ${sql.identifier(table)} LIMIT 1`));
    await expect(query).rejects.toMatchObject({ cause: { code: '42501' } }); // insufficient_privilege
  });

  it('документы нельзя изменить, а кто их загрузил — увидеть', async () => {
    const site = app.get(SiteDb);
    const denied = { cause: { code: '42501' } };
    await expect(site.run((tx) => tx.execute(sql`DELETE FROM documents`))).rejects.toMatchObject(denied);
    await expect(site.run((tx) => tx.execute(sql`SELECT uploaded_by FROM documents`))).rejects.toMatchObject(denied);
  });

  it('в ai_messages видны и пишутся только сообщения сайта', async () => {
    const site = app.get(SiteDb);
    const sessionId = newSession();
    const [{ id: userId }] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'admin@school.demo'));
    await db.insert(aiMessages).values({ userId, channel: 'crm', sessionId, role: 'user', content: 'Кто должен больше всех?' });
    const seen = await site.run((tx) => tx.select().from(aiMessages).where(eq(aiMessages.sessionId, sessionId)));
    expect(seen).toEqual([]);
    const asCrm = site.run((tx) => tx.insert(aiMessages).values({ channel: 'crm', sessionId, role: 'user', content: 'x' }));
    await expect(asCrm).rejects.toMatchObject({ cause: { code: '42501' } });
  });

  it('роль действует только внутри транзакции чата: остальному API права не урезаны', async () => {
    await app.get(SiteDb).run((tx) => tx.execute(sql`SELECT 1`));
    await request(app.getHttpServer()).get('/api/leads').set('Cookie', admin).expect(200);
  });
});

describe('заявка с сайта', () => {
  it('создаёт лид на этапе «новый» с историей; наружу данные не возвращаются', async () => {
    const [course] = await db.select().from(courses).where(eq(courses.isActive, true)).limit(1);
    const fullName = `Заявкина ${RUN}`;
    const res = await sendLead({ fullName, phone: '+998 90 000-00-77', courseId: course.id, question: 'Есть вечерние группы?' }).expect(201);
    expect(res.body).toEqual({ ok: true });

    const [lead] = await db.select().from(leads).where(eq(leads.fullName, fullName));
    expect(lead).toMatchObject({
      status: 'new', phone: '+998 90 000-00-77', courseId: course.id, managerId: null,
      source: 'Чат на сайте', comment: 'Вопрос с сайта: Есть вечерние группы?',
    });
    const history = await db.select().from(leadStatusHistory).where(eq(leadStatusHistory.leadId, lead.id));
    expect(history).toMatchObject([{ fromStatus: null, toStatus: 'new', changedBy: null }]);
    const board = await request(app.getHttpServer()).get('/api/leads').set('Cookie', manager).expect(200);
    expect(board.body.find((l: { id: string }) => l.id === lead.id)).toMatchObject({ status: 'new', fullName });
  });

  it('этап, менеджера и источник посетитель задать не может', async () => {
    const fullName = `Хитров ${RUN}`;
    const [{ id }] = await db.select({ id: users.id }).from(users).where(eq(users.email, 'manager@school.demo'));
    await sendLead({ fullName, phone: '+998 90 000-00-78', courseId: '', status: 'paid', managerId: id, source: 'x' }).expect(201);
    const [lead] = await db.select().from(leads).where(eq(leads.fullName, fullName));
    expect(lead).toMatchObject({ status: 'new', managerId: null, source: 'Чат на сайте', courseId: null });
  });

  it('неверные данные — 400, бот с заполненным скрытым полем лид не создаёт, лимит 5 в час', async () => {
    await sendLead({ fullName: '', phone: '+998 90 000-00-79' }).expect(400);
    await sendLead({ fullName: `Без телефона ${RUN}`, phone: 'нет' }).expect(400);
    await sendLead({ fullName: `Бот ${RUN}`, phone: '+998 90 000-00-79', website: 'http://spam' }).expect(201);
    expect(await db.$count(leads, eq(leads.fullName, `Бот ${RUN}`))).toBe(0);
    const ip = newIp();
    for (let i = 0; i < 5; i++) await sendLead({}, ip).expect(400);
    await sendLead({}, ip).expect(429);
  });
});

it('курсы для сайта: без входа, только открытые и только нужные поля', async () => {
  const [closed] = await db.insert(courses).values({ name: `Закрытый ${RUN}`, level: 'x', priceMonth: '1', isActive: false }).returning();
  try {
    const res = await request(app.getHttpServer()).get('/api/public/courses').expect(200);
    expect(res.body.map((c: { id: string }) => c.id)).not.toContain(closed.id);
    expect(Object.keys(res.body[0]).sort()).toEqual(['description', 'id', 'level', 'name', 'priceMonth']);
  } finally {
    await db.delete(courses).where(eq(courses.id, closed.id));
  }
});
