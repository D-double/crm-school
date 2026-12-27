/**
 * Сервисы Neon end-to-end: Postgres (через вход и запросы) и Object Storage (документы).
 * Нужна база из .env с миграциями и сидом и переменные AWS_* от `neon deploy`.
 */
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { GeminiService } from '../src/ai/gemini.service';
import { createApp } from '../src/create-app';

/** Настоящее хранилище есть только там, где заданы AWS_*; в GitHub Actions эти два теста пропускаются. */
const itWithStorage = process.env.AWS_ENDPOINT_URL_S3 ? it : it.skip;

let app: INestApplication;
let admin: string;
let teacher: string;

async function login(email: string, password: string) {
  const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email, password }).expect(200);
  return ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('session='))!.split(';')[0];
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  jest.spyOn(app.get(GeminiService), 'configured', 'get').mockReturnValue(false); // проверяем хранилище, а не Gemini
  admin = await login('admin@school.demo', process.env.DEMO_ADMIN_PASSWORD!);
  teacher = await login('teacher2@school.demo', process.env.DEMO_TEACHER_PASSWORD!);
});

afterAll(async () => {
  await app?.close();
});

itWithStorage('health: API видит Postgres и Object Storage', async () => {
  const res = await request(app.getHttpServer()).get('/api/health').expect(200);
  expect(res.body).toEqual({ ok: true, database: true, storage: true });
});

itWithStorage('документ: загрузка в бакет → запись в базе → скачивание по временной ссылке → удаление', async () => {
  const content = `Курс «Тестовый»: ${Date.now()} — вымышленный документ для проверки хранилища.`;
  const up = await request(app.getHttpServer())
    .post('/api/documents')
    .set('Cookie', admin)
    .field('title', 'Проверка хранилища.txt')
    .attach('file', Buffer.from(content, 'utf8'), { filename: 'проверка.txt', contentType: 'text/plain' })
    .expect(201);
  const id = up.body.id as string;

  const list = await request(app.getHttpServer()).get('/api/documents').set('Cookie', admin).expect(200);
  expect(list.body.map((d: { id: string }) => d.id)).toContain(id);

  const dl = await request(app.getHttpServer()).get(`/api/documents/${id}/download`).set('Cookie', admin).expect(200);
  const fileRes = await fetch(dl.body.url);
  expect(fileRes.status).toBe(200);
  expect(await fileRes.text()).toBe(content);

  await request(app.getHttpServer()).delete(`/api/documents/${id}`).set('Cookie', admin).expect(200);
  const gone = await fetch(dl.body.url);
  expect(gone.status).toBe(404);
});

it('документы: преподавателю запрещено (403), без входа — 401', async () => {
  await request(app.getHttpServer()).get('/api/documents').set('Cookie', teacher).expect(403);
  await request(app.getHttpServer()).get('/api/documents').expect(401);
});

it('неподходящий тип файла отклоняется', async () => {
  const res = await request(app.getHttpServer())
    .post('/api/documents')
    .set('Cookie', admin)
    .attach('file', Buffer.from('x'), { filename: 'virus.exe' })
    .expect(400);
  expect(res.body.message).toBe('Допустимы файлы .pdf, .docx, .txt и .md');
});
