import { Controller, Get } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Db } from '@crm/db';
import { Public } from '../common/decorators';
import { InjectDb } from '../db/db.module';
import { StorageService } from '../storage/storage.service';

/** Проверка, что API видит оба сервиса Neon: Postgres и Object Storage. */
@Controller('health')
export class HealthController {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly storage: StorageService,
  ) {}

  @Public()
  @Get()
  async health() {
    let database = false;
    try {
      await this.db.execute(sql`select 1`);
      database = true;
    } catch {
      database = false;
    }
    const storage = await this.storage.isReachable();
    return { ok: database && storage, database, storage };
  }
}
