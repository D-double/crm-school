import { attachDatabasePool } from '@vercel/functions';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

/** Для API: отдельная зависимость там дала бы вторую копию drizzle-orm с несовместимыми типами. */
export { waitUntil } from '@vercel/functions';

export type Db = NodePgDatabase<typeof schema>;

/**
 * Подключение к Neon Postgres драйвером node-postgres (pg).
 * Так рекомендует Neon для Vercel (Fluid compute): приложение использует
 * pooled-строку DATABASE_URL (хост с -pooler), миграции — прямую DATABASE_URL_UNPOOLED.
 */
export function createDb(url: string | undefined, max = 5): { db: Db; pool: Pool } {
  if (!url) throw new Error('DATABASE_URL не задан: заполните .env (см. .env.example)');
  const pool = new Pool({ connectionString: strictSsl(url), max, idleTimeoutMillis: 10_000 });
  // На Vercel держит функцию живой, пока пул закрывает простаивающие соединения; вне Vercel ничего не делает
  attachDatabasePool(pool);
  return { db: drizzle(pool, { schema }), pool };
}

/**
 * Neon выдаёт строки с sslmode=require. Драйвер pg уже трактует его как verify-full
 * (с проверкой сертификата) и предупреждает о будущей смене смысла — фиксируем строгий режим явно.
 */
function strictSsl(url: string): string {
  return url.replace(/([?&])sslmode=(require|prefer|verify-ca)(?=&|$)/, '$1sslmode=verify-full');
}
