import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Db } from '@crm/db';
import { InjectDb } from './db.module';

export type SiteTx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * База глазами чата на сайте. Запросы идут под ролью site_chat (миграция 0005): она видит только
 * документы и сообщения сайта, а к лидам, студентам и оплатам не пускает сама база.
 * Обычное подключение (InjectDb) чату не передаётся.
 */
@Injectable()
export class SiteDb {
  constructor(@InjectDb() private readonly db: Db) {}

  run<T>(query: (tx: SiteTx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE site_chat`); // действует до конца транзакции
      return query(tx);
    });
  }
}
