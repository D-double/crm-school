import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ConvertLeadInput, LeadInput, LeadPatch, LeadStatusInput, LeadsQuery } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { LeadsService } from './leads.service';

/** Лиды: только админ и менеджер, оба видят всех лидов (SPEC.md, 6.2). */
@Controller('leads')
@Roles('admin', 'manager')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  list(@Query() query: unknown) {
    return this.leads.list(parse(LeadsQuery, query));
  }

  /** Менеджеры для выбора ответственного: /users открыт только админу. */
  @Get('managers')
  managers() {
    return this.leads.managers();
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.leads.create(user, parse(LeadInput, body));
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.leads.update(id, parse(LeadPatch, body));
  }

  @Patch(':id/status')
  setStatus(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.leads.setStatus(user, id, parse(LeadStatusInput, body).status);
  }

  @Get(':id/history')
  history(@Param('id', ParseUUIDPipe) id: string) {
    return this.leads.history(id);
  }

  @Post(':id/convert')
  @HttpCode(201)
  convert(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.leads.convert(id, parse(ConvertLeadInput, body));
  }
}
