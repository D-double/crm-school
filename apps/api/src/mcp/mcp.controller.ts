import { Body, Controller, Get, HttpCode, HttpException, Injectable, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { aiMessages, type Db } from '@crm/db';
import { MCP_API_TOOLS, TOKEN_ROLES, type McpUserDto } from '@crm/shared';
import { AssistantToolsService } from '../assistant/assistant-tools.service';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles, TokenAccess } from '../common/decorators';
import { InjectDb } from '../db/db.module';

/** Лимит считается на токен: все запросы приходят с одного адреса — от apps/web. */
@Injectable()
export class McpThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    return `mcp:${req.user.tokenId}`;
  }

  protected async getErrorMessage(): Promise<string> {
    return 'Слишком много запросов по этому токену. Подождите минуту.';
  }
}

/**
 * Данные для MCP-сервера (apps/web/app/mcp). Единственное место, куда пускает MCP-токен.
 * Инструменты те же, что у ассистента: только чтение, с правами владельца токена.
 */
@Controller('mcp')
@TokenAccess()
@Roles(...TOKEN_ROLES)
export class McpController {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly tools: AssistantToolsService,
  ) {}

  @Get('me')
  me(@CurrentUser() { fullName, role }: AuthUser): McpUserDto {
    return { fullName, role };
  }

  @Post('tools/:name')
  @HttpCode(200)
  @UseGuards(McpThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async call(@CurrentUser() user: AuthUser, @Param('name') name: string, @Body() args: unknown) {
    if (!(MCP_API_TOOLS as readonly string[]).includes(name)) throw new NotFoundException('Такого инструмента нет');
    const { ok, status, response } = await this.tools.execute(user, name, args);
    await this.db.insert(aiMessages).values({
      userId: user.id,
      channel: 'mcp',
      sessionId: user.tokenId!, // «диалог» MCP — это все запросы одного токена
      role: 'user',
      content: `${name} ${JSON.stringify(args ?? {})}`,
      sources: { tools: [{ name, args, ok }], ...(!ok && { error: response.error }) },
    });
    if (!ok) throw new HttpException({ message: response.error }, status);
    return response;
  }
}
