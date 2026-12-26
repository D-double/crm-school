import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { GroupInput, GroupPatch, SlotsInput } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { GroupsService } from './groups.service';

/** Группы: админ меняет, менеджер смотрит, преподаватель видит только свои (SPEC.md, 6.2). */
@Controller('groups')
export class GroupsController {
  constructor(private readonly groups: GroupsService) {}

  @Roles('admin', 'manager', 'teacher')
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.groups.list(user);
  }

  @Roles('admin', 'manager', 'teacher')
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.groups.get(user, id);
  }

  /** Группа, шаблон и уроки создаются вместе: при занятой аудитории не создаётся ничего. */
  @Roles('admin')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.groups.create(user, parse(GroupInput, body));
  }

  @Roles('admin')
  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.groups.update(user, id, parse(GroupPatch, body));
  }

  @Roles('admin')
  @Put(':id/slots')
  setSlots(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.groups.setSlots(user, id, parse(z.object({ slots: SlotsInput }), body).slots);
  }

  @Roles('admin')
  @Post(':id/lessons/generate')
  @HttpCode(200)
  generate(@Param('id', ParseUUIDPipe) id: string) {
    return this.groups.generate(id);
  }
}
