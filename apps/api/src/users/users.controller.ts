import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ResetPasswordInput, UserInput, UserPatch, isRole } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { UsersService } from './users.service';

/** Учётные записи: только для админа (SPEC.md, 6.2). */
@Controller('users')
@Roles('admin')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  /** По умолчанию — только активные: так их выбирают в формах. ?all=true — вместе с заблокированными. */
  @Get()
  list(@Query('role') role?: string, @Query('all') all?: string) {
    return this.users.list({ role: isRole(role) ? role : undefined, withInactive: all === 'true' });
  }

  @Post()
  create(@Body() body: unknown) {
    return this.users.create(parse(UserInput, body));
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.users.update(user, id, parse(UserPatch, body));
  }

  @HttpCode(200)
  @Post(':id/reset-password')
  resetPassword(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.users.resetPassword(id, parse(ResetPasswordInput, body).password);
  }
}
