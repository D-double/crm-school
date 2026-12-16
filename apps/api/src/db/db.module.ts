import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { createDb, type Db } from '@crm/db';
import type { Pool } from 'pg';
import { requireEnv } from '../env';

export const DB = Symbol('DB');
const POOL = Symbol('POOL');

/** Инжект Drizzle: constructor(@InjectDb() private db: Db) */
export const InjectDb = () => Inject(DB);

@Global()
@Module({
  providers: [
    { provide: POOL, useFactory: () => createDb(requireEnv('DATABASE_URL')) },
    { provide: DB, useFactory: (conn: { db: Db }) => conn.db, inject: [POOL] },
    {
      provide: 'POOL_CLOSER',
      useFactory: (conn: { pool: Pool }) => conn.pool,
      inject: [POOL],
    },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject('POOL_CLOSER') private readonly pool: Pool) {}

  async onApplicationShutdown() {
    await this.pool.end();
  }
}
