// Загружает демо-документы для чата на сайте через API, как это делает админ.
// Нужен запущенный API (pnpm dev) и .env с DEMO_ADMIN_PASSWORD и GEMINI_API_KEY.
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
if (existsSync(new URL('.env', root))) process.loadEnvFile(new URL('.env', root));
const api = `${process.env.API_URL || 'http://localhost:4000'}/api`;

const DOCS = [
  { file: 'kursy-i-ceny.pdf', title: 'Курсы и цены' },
  { file: 'pravila-oplaty.docx', title: 'Правила оплаты и возврата' },
  { file: 'chastye-voprosy.txt', title: 'Частые вопросы' },
];

async function call(path, init) {
  const res = await fetch(api + path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${data.message ?? ''}`);
  return { res, data };
}

const { res } = await call('/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'admin@school.demo', password: process.env.DEMO_ADMIN_PASSWORD }),
});
const headers = { cookie: res.headers.getSetCookie().find((c) => c.startsWith('session=')).split(';')[0] };

const existing = new Map((await call('/documents', { headers })).data.map((d) => [d.title, d]));
for (const { file, title } of DOCS) {
  const found = existing.get(title);
  let result;
  if (found?.chunks) {
    console.log(`${title}: уже загружен, фрагментов: ${found.chunks}`);
    continue;
  } else if (found) {
    result = (await call(`/documents/${found.id}/index`, { method: 'POST', headers })).data;
  } else {
    const form = new FormData();
    form.set('title', title);
    form.set('file', new Blob([readFileSync(new URL(`packages/db/seed/docs/${file}`, root))]), file);
    result = (await call('/documents', { method: 'POST', headers, body: form })).data;
  }
  console.log(`${title}: ${result.warning ?? `фрагментов: ${result.chunks}`}`);
}
