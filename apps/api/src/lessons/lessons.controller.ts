import { Controller, Get, Query } from '@nestjs/common';
import { LessonsQuery } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { LessonsService } from './lessons.service';

@Controller()
export class LessonsController {
  constructor(private readonly lessons: LessonsService) {}

  /** Админ и менеджер — все уроки, преподаватель — только своих групп. */
  @Roles('admin', 'manager', 'teacher')
  @Get('lessons')
  list(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    return this.lessons.list(user, parse(LessonsQuery, query));
  }

  /** Студент — только свои уроки. */
  @Roles('student')
  @Get('me/schedule')
  mySchedule(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    return this.lessons.list(user, parse(LessonsQuery, query));
  }
}
