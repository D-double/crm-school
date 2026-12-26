import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { rooms, type Db } from '@crm/db';
import { RoomInput, RoomPatch } from '@crm/shared';
import { Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { InjectDb } from '../db/db.module';

/** Аудитории: смотрят сотрудники, меняет только админ (SPEC.md, 6.2). */
@Controller('rooms')
export class RoomsController {
  constructor(@InjectDb() private readonly db: Db) {}

  @Roles('admin', 'manager', 'teacher')
  @Get()
  list() {
    return this.db.select().from(rooms).orderBy(asc(rooms.name));
  }

  @Roles('admin')
  @Post()
  async create(@Body() body: unknown) {
    const [row] = await this.db.insert(rooms).values(parse(RoomInput, body)).returning();
    return row;
  }

  @Roles('admin')
  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const data = parse(RoomPatch, body);
    const [row] = Object.keys(data).length
      ? await this.db.update(rooms).set(data).where(eq(rooms.id, id)).returning()
      : await this.db.select().from(rooms).where(eq(rooms.id, id));
    if (!row) throw new NotFoundException('Аудитория не найдена');
    return row;
  }
}
