import './env';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { resolve } from 'node:path';
import { createDb } from './client';

async function main() {
  const { db, pool } = createDb(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL, 1);
  await migrate(db, { migrationsFolder: resolve(__dirname, '../migrations') });
  await pool.end();
  console.log('Миграции применены');
}

main().catch((e) => {
  console.error('Ошибка миграции:', e.message);
  process.exit(1);
});
