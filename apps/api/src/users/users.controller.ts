import { Controller, Get, Query } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { users, type Db } from '@crm/db';
import { isRole } from '@crm/shared';
import { Roles } from '../common/decorators';
import { InjectDb } from '../db/db.module';

/** Активные пользователи, только для админа. Нужны для выбора преподавателя группы. */
@Controller('users')
@Roles('admin')
export class UsersController {
  constructor(@InjectDb() private readonly db: Db) {}

  @Get()
  list(@Query('role') role?: string) {
    return this.db
      .select({ id: users.id, fullName: users.fullName, email: users.email, role: users.role })
      .from(users)
      .where(and(eq(users.isActive, true), isRole(role) ? eq(users.role, role) : undefined))
      .orderBy(asc(users.fullName));
  }
}
