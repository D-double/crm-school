/**
 * Родители и Telegram-бот (SPEC.md, раздел 10): коды привязки, команды, «только свой ребёнок».
 * Telegram не вызывается: тест сам шлёт webhook и читает ответ, а отправка о пропуске подменена.
 */
import type { INestApplication } from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import request from 'supertest';
import {
  addDays, attendance, charges, courses, createDb, fromLocal, groups, groupStudents, lessons, parents, payments, rooms, students, toLocal,
} from '@crm/db';
import { createApp } from '../src/create-app';
import { AbsenceNotifier } from '../src/telegram/absence-notifier';

const RUN = `${Date.now().toString(36)}${process.pid}`;
const TZ = 'Asia/Tashkent';
const SECRET = `test-${RUN}`;
const { db, pool } = createDb(process.env.DATABASE_URL, 2);
const today = toLocal(new Date(), TZ).date;
const short = (date: string) => `${date.slice(8)}.${date.slice(5, 7)}`;

let app: INestApplication;
const cookie: Record<string, string> = {};
const studentIds: string[] = [];
let groupIds: string[] = [];
let roomId: string;
let courseId: string;

const http = () => request(app.getHttpServer());
const as = (who: string, method: 'get' | 'post' | 'put' | 'delete', path: string) => http()[method](`/api${path}`).set('Cookie', cookie[who] ?? '');
const newChat = () => randomInt(10 ** 11, 10 ** 12);
const hook = (body: object, secret: string | null = SECRET) => {
  const req = http().post('/api/telegram/webhook');
  return (secret === null ? req : req.set('X-Telegram-Bot-Api-Secret-Token', secret)).send(body);
};
async function say(chat: number, text: string): Promise<string> {
  const { body } = await hook({ update_id: 1, message: { text, chat: { id: chat, type: 'private' } } }).expect(200);
  expect(body).toMatchObject({ method: 'sendMessage', chat_id: chat });
  return body.text.replace(/\u00a0/g, ' ');
}
const addParent = async (student: number, who = 'manager') =>
  (await as(who, 'post', `/students/${studentIds[student]}/parents`).send({ fullName: `Родитель ${RUN}` }).expect(201)).body;

beforeAll(async () => {
  // Настоящий токен из .env тестам не нужен: в сеть они не ходят
  process.env.TELEGRAM_BOT_TOKEN = '';
  process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  app = await createApp();
  await app.init();
  for (const who of ['admin', 'manager', 'teacher1', 'student1']) {
    const password = process.env[`DEMO_${who.replace('1', '').toUpperCase()}_PASSWORD`]!;
    const res = await http().post('/api/auth/login').send({ email: `${who}@school.demo`, password }).expect(200);
    cookie[who] = ([] as string[]).concat(res.headers['set-cookie'] ?? [])[0].split(';')[0];
  }
  [{ id: courseId }] = await db.insert(courses).values({ name: `ТГ-${RUN}`, priceMonth: '100' }).returning({ id: courses.id });
  [{ id: roomId }] = await db.insert(rooms).values({ name: `ТГ-${RUN}`, capacity: 5 }).returning({ id: rooms.id });
  for (const i of [0, 1, 2]) {
    const [s] = await db.insert(students).values({ fullName: `Ребёнок${i} ${RUN}` }).returning({ id: students.id });
    studentIds.push(s.id);
    if (i === 2) continue; // без группы, оплат и отметок
    const [g] = await db
      .insert(groups)
      .values({ name: `Группа${i} ${RUN}`, courseId, startDate: addDays(today, -60), endDate: addDays(today, 60), status: 'active' })
      .returning({ id: groups.id });
    groupIds.push(g.id);
    const [e] = await db
      .insert(groupStudents)
      .values({ groupId: g.id, studentId: s.id, joinedAt: addDays(today, -60) })
      .returning({ id: groupStudents.id });
    await db.insert(charges).values({ enrollmentId: e.id, period: `${today.slice(0, 7)}-01`, amount: i ? '777000' : '500000' });
    if (i === 0) await db.insert(payments).values({ studentId: s.id, amount: '200000', method: 'cash' });
    const at = (days: number, time: string) => fromLocal(addDays(today, days), time, TZ);
    const h = `0${i * 2 + 1}`; // ночью, чтобы не пересечься
    const rows = await db
      .insert(lessons)
      .values(
        [-40, -5, -3, -2, 2, 6, 7].map((d) => ({
          groupId: g.id, roomId, startsAt: at(d, `${h}:00`), endsAt: at(d, `${h}:45`),
          status: d === 6 ? ('cancelled' as const) : ('planned' as const),
        })),
      )
      .returning({ id: lessons.id });
    await db.insert(attendance).values(
      (['absent', 'absent', 'excused', 'present'] as const).map((status, n) => ({ lessonId: rows[n].id, studentId: s.id, status })),
    );
  }
}, 60_000);

afterAll(async () => {
  if (groupIds.length) {
    const own = db.select({ id: lessons.id }).from(lessons).where(inArray(lessons.groupId, groupIds));
    await db.delete(attendance).where(inArray(attendance.lessonId, own));
    await db.delete(lessons).where(inArray(lessons.groupId, groupIds));
    const enrolled = db.select({ id: groupStudents.id }).from(groupStudents).where(inArray(groupStudents.groupId, groupIds));
    await db.delete(charges).where(inArray(charges.enrollmentId, enrolled));
    await db.delete(groupStudents).where(inArray(groupStudents.groupId, groupIds));
    await db.delete(groups).where(inArray(groups.id, groupIds));
  }
  if (studentIds.length) {
    await db.delete(payments).where(inArray(payments.studentId, studentIds));
    await db.delete(students).where(inArray(students.id, studentIds)); // родители удаляются вместе со студентом
  }
  if (roomId) await db.delete(rooms).where(eq(rooms.id, roomId));
  if (courseId) await db.delete(courses).where(eq(courses.id, courseId));
  await pool.end();
  await app.close();
}, 60_000);

it('родителей и коды ведут только админ и менеджер', async () => {
  const parent = await addParent(2, 'admin');
  const list = `/students/${studentIds[2]}/parents`;
  for (const [who, status] of [['teacher1', 403], ['student1', 403], ['никто', 401]] as const) {
    await as(who, 'get', list).expect(status);
    await as(who, 'post', list).send({ fullName: 'x' }).expect(status);
    await as(who, 'post', `/parents/${parent.id}/link-code`).expect(status);
    await as(who, 'delete', `/parents/${parent.id}`).expect(status);
  }
  expect(parent).toMatchObject({ linked: false, phone: null });
  expect(parent.linkCode).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
  expect((await as('manager', 'get', list).expect(200)).body).toEqual({ botName: null, parents: [parent] });

  expect((await as('manager', 'post', list).send({ fullName: ' ' }).expect(400)).body.message).toBe('Введите имя');
  expect((await as('manager', 'post', list).send({ fullName: 'x', phone: 'abc' }).expect(400)).body.message).toMatch(/телефон/);
  await as('manager', 'post', `/students/${randomUUID()}/parents`).send({ fullName: 'x' }).expect(404);
  await as('manager', 'delete', `/parents/${parent.id}`).expect(200);
  await as('manager', 'delete', `/parents/${parent.id}`).expect(404);
});

it('webhook принимает только запросы с секретом Telegram', async () => {
  const update = { message: { text: '/debt', chat: { id: 1, type: 'private' } } };
  await hook(update, null).expect(403);
  await hook(update, 'wrong').expect(403);
  process.env.TELEGRAM_WEBHOOK_SECRET = '';
  try {
    await hook(update, '').expect(403);
    await hook(update, SECRET).expect(403);
  } finally {
    process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  }
  // Непонятные обновления и группы — 200 без ответа, чтобы Telegram не повторял запрос
  for (const body of [{}, { message: { chat: { id: 'x', type: 'private' } } }, { message: { text: '/debt', chat: { id: -5, type: 'group' } } }]) {
    expect((await hook(body).expect(200)).body).toEqual({});
  }
});

it('без привязки бот не отдаёт данных', async () => {
  const chat = newChat();
  for (const text of ['/start', '/schedule', '/debt', '/absences', 'привет', '']) {
    const answer = await say(chat, text);
    expect(answer).toMatch(/код привязки/);
    expect(answer).not.toContain('Ребёнок');
  }
  expect(await say(chat, '/start ABCD2345')).toMatch(/Код не подошёл/);
  expect(await say(chat, "/start ' or 1=1 --")).toMatch(/Код не подошёл/);
});

it('код срабатывает один раз, родитель видит только своего ребёнка', async () => {
  const [mom, stranger] = [newChat(), newChat()];
  const parent = await addParent(0);
  expect(await say(mom, `/start ${parent.linkCode.toLowerCase()}`)).toContain(`Ребёнок0 ${RUN}`);
  expect(await say(stranger, `/start ${parent.linkCode}`)).toMatch(/Код не подошёл/);
  expect(await say(stranger, '/debt')).toMatch(/код привязки/);

  const [row] = await db.select().from(parents).where(eq(parents.id, parent.id));
  expect(row).toMatchObject({ telegramChatId: mom, linkCode: null });
  const shown = (await as('manager', 'get', `/students/${studentIds[0]}/parents`).expect(200)).body;
  expect(shown.parents).toMatchObject([{ linked: true, linkCode: null }]);
  expect(JSON.stringify(shown)).not.toContain(String(mom));

  const schedule = await say(mom, '/schedule');
  expect(schedule).toContain(`${short(addDays(today, 2))}, 01:00–01:45 — Группа0 ${RUN}`);
  expect(schedule).toMatch(new RegExp(`${short(addDays(today, 6))}.*отменён`));
  expect(schedule).not.toContain(short(addDays(today, 7)));

  expect(await say(mom, '/debt@school_bot')).toMatch(/Долг: 300 000 сум\nНачислено: 500 000 сум\nОплачено: 200 000 сум/);

  const absences = await say(mom, '/absences');
  expect(absences).toContain('Пропущено 2 из 3');
  expect(absences).toMatch(new RegExp(`${short(addDays(today, -5))}.*не был`));
  expect(absences).toMatch(new RegExp(`${short(addDays(today, -3))}.*уважительная`));
  expect(absences).not.toContain(short(addDays(today, -40)));

  for (const text of [schedule, absences]) expect(text).not.toMatch(/Группа1|Ребёнок1|777/);
});

it('один код два чата одновременно не займут', async () => {
  const { linkCode } = await addParent(1);
  const answers = await Promise.all([newChat(), newChat()].map((chat) => say(chat, linkCode)));
  expect(answers.filter((a) => a.startsWith('Готово'))).toHaveLength(1);
  expect(answers.filter((a) => a.startsWith('Код не подошёл'))).toHaveLength(1);
});

it('новый код отменяет прежний и переключает чат, удаление закрывает доступ', async () => {
  const chat = newChat();
  const parent = await addParent(1);
  const renewed = (await as('manager', 'post', `/parents/${parent.id}/link-code`).expect(200)).body;
  expect(renewed.linkCode).not.toBe(parent.linkCode);
  expect(await say(chat, parent.linkCode)).toMatch(/Код не подошёл/);
  expect(await say(chat, renewed.linkCode)).toContain('Ребёнок1');

  const other = await addParent(2);
  expect(await say(chat, `/start ${other.linkCode}`)).toContain('Ребёнок2');
  const debt = await say(chat, '/debt');
  expect(debt).toContain('Долга нет');
  expect(debt).not.toContain('Ребёнок1');
  expect(await say(chat, '/schedule')).toMatch(/уроков нет/);
  expect(await say(chat, '/absences')).toMatch(/ещё не отмечена/);
  // Неверный код уже привязанный чат не отвязывает
  expect(await say(chat, '/start ABCD2345')).toMatch(/Сейчас вы видите данные студента: Ребёнок2/);

  await as('admin', 'delete', `/parents/${other.id}`).expect(200);
  expect(await say(chat, '/debt')).toMatch(/код привязки/);
});

describe('Сообщение о пропуске', () => {
  const TOKEN = `fake-${RUN}`;
  const sent: Array<{ chat_id: number; text: string }> = [];
  let answer: () => Promise<Response>;
  let lessonOf: string[]; // прошедший урок каждой группы
  let notify: jest.SpyInstance;

  /** Отмечает урок и ждёт, пока закончится отправка. Возвращает, что ушло в Telegram. */
  async function mark(student: number, status: string) {
    sent.length = 0;
    await as('admin', 'put', `/lessons/${lessonOf[student]}/attendance`)
      .send({ marks: [{ studentId: studentIds[student], status }] })
      .expect(200);
    await Promise.all(notify.mock.results.map((r) => r.value));
    return [...sent];
  }

  beforeAll(async () => {
    process.env.TELEGRAM_BOT_TOKEN = TOKEN;
    notify = jest.spyOn(app.get(AbsenceNotifier), 'notify');
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
      sent.push(JSON.parse(String(init!.body)));
      return answer();
    });
    const day = fromLocal(addDays(today, -2), '00:00', TZ);
    lessonOf = await Promise.all(
      groupIds.map(async (id) => {
        const rows = await db.select({ id: lessons.id, at: lessons.startsAt }).from(lessons).where(eq(lessons.groupId, id));
        return rows.find((l) => l.at >= day && l.at < fromLocal(addDays(today, -1), '00:00', TZ))!.id;
      }),
    );
    await db.delete(parents).where(inArray(parents.studentId, studentIds));
  });
  beforeEach(() => {
    answer = async () => new Response('{"ok":true}');
  });
  afterAll(() => {
    process.env.TELEGRAM_BOT_TOKEN = '';
    jest.restoreAllMocks();
  });

  it('приходит всем привязанным родителям этого ребёнка и только один раз', async () => {
    const [mom, dad, stranger] = [newChat(), newChat(), newChat()];
    await say(mom, (await addParent(0)).linkCode);
    await say(dad, (await addParent(0)).linkCode);
    await say(stranger, (await addParent(1)).linkCode);
    await addParent(0); // код выдан, но бот не подключён

    const messages = await mark(0, 'absent');
    expect(messages.map((m) => m.chat_id).sort()).toEqual([mom, dad].sort());
    expect(messages[0].text).toContain(`Пропуск урока: Ребёнок0 ${RUN}`);
    expect(messages[0].text).toContain(`${short(addDays(today, -2))} в 01:00, группа Группа0 ${RUN}`);

    expect(await mark(0, 'absent')).toEqual([]); // сохранили ещё раз
    for (const status of ['present', 'late', 'excused']) expect(await mark(0, status)).toEqual([]);
  });

  it('сбой Telegram не мешает сохранить отметку', async () => {
    const errors = [async () => new Response('{"ok":false}', { status: 403 }), async () => Promise.reject(new Error('нет сети'))];
    for (const error of errors) {
      await mark(0, 'present');
      answer = error;
      expect(await mark(0, 'absent')).toHaveLength(2);
      const [row] = await db.select().from(attendance).where(eq(attendance.lessonId, lessonOf[0]));
      expect(row.status).toBe('absent');
    }
  });

  it('без токена бота ничего не отправляется', async () => {
    await mark(0, 'present');
    process.env.TELEGRAM_BOT_TOKEN = '';
    try {
      expect(await mark(0, 'absent')).toEqual([]);
    } finally {
      process.env.TELEGRAM_BOT_TOKEN = TOKEN;
    }
  });
});
