import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { TokenInput } from '@crm/shared';
import { Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { TokensService } from './tokens.service';

/** Выдача и отзыв MCP-токенов. Только админ и только через обычный вход: токеном токены не выпустить. */
@Controller('tokens')
@Roles('admin')
export class TokensController {
  constructor(private readonly tokens: TokensService) {}

  @Get()
  list() {
    return this.tokens.list();
  }

  @Post()
  create(@Body() body: unknown) {
    return this.tokens.create(parse(TokenInput, body));
  }

  @Delete(':id')
  revoke(@Param('id', ParseUUIDPipe) id: string) {
    return this.tokens.revoke(id);
  }
}
