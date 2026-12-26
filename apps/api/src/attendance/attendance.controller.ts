import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { AttendanceInput, AttendanceReportQuery } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { AttendanceService } from './attendance.service';

@Controller()
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  /** Список студентов урока с отметками. Менеджер только смотрит, преподаватель — свои уроки. */
  @Roles('admin', 'manager', 'teacher')
  @Get('lessons/:id/attendance')
  forLesson(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.attendance.forLesson(user, id);
  }

  @Roles('admin', 'teacher')
  @Put('lessons/:id/attendance')
  mark(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.attendance.mark(user, id, parse(AttendanceInput, body).marks);
  }

  @Roles('student')
  @Get('me/attendance')
  mine(@CurrentUser() user: AuthUser) {
    return this.attendance.mine(user);
  }

  /** Отчёт по группе за период: процент посещений и пропуски. */
  @Roles('admin')
  @Get('groups/:id/attendance')
  report(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    return this.attendance.report(user, id, parse(AttendanceReportQuery, query));
  }
}
