import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { courses, type Db } from '@crm/db';
import { CourseInput, CoursePatch } from '@crm/shared';
import { Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { InjectDb } from '../db/db.module';

/** Курсы: смотрят сотрудники, меняет только админ (SPEC.md, 6.2). */
@Controller('courses')
export class CoursesController {
  constructor(@InjectDb() private readonly db: Db) {}

  @Roles('admin', 'manager', 'teacher')
  @Get()
  list() {
    return this.db.select().from(courses).orderBy(asc(courses.name));
  }

  @Roles('admin')
  @Post()
  async create(@Body() body: unknown) {
    const [row] = await this.db.insert(courses).values(parse(CourseInput, body)).returning();
    return row;
  }

  @Roles('admin')
  @Patch(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const data = parse(CoursePatch, body);
    const [row] = Object.keys(data).length
      ? await this.db.update(courses).set(data).where(eq(courses.id, id)).returning()
      : await this.db.select().from(courses).where(eq(courses.id, id));
    if (!row) throw new NotFoundException('Курс не найден');
    return row;
  }
}
