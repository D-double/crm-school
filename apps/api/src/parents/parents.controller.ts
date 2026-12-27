import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ParentInput, type StudentParentsDto } from '@crm/shared';
import { Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { TelegramService } from '../telegram/telegram.service';
import { ParentsService } from './parents.service';

/** Родители студента и коды привязки Telegram: админ и менеджер (SPEC.md, 6.2). */
@Controller()
@Roles('admin', 'manager')
export class ParentsController {
  constructor(
    private readonly parents: ParentsService,
    private readonly telegram: TelegramService,
  ) {}

  @Get('students/:id/parents')
  async list(@Param('id', ParseUUIDPipe) id: string): Promise<StudentParentsDto> {
    const [parents, botName] = await Promise.all([this.parents.list(id), this.telegram.botName()]);
    return { parents, botName };
  }

  @Post('students/:id/parents')
  create(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.parents.create(id, parse(ParentInput, body));
  }

  @Post('parents/:id/link-code')
  @HttpCode(200)
  renewCode(@Param('id', ParseUUIDPipe) id: string) {
    return this.parents.renewCode(id);
  }

  @Delete('parents/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.parents.remove(id);
  }
}
