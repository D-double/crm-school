import { Body, Controller, Logger, Post, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AssistantInput, ROLES, type AssistantEvent } from '@crm/shared';
import type { Response } from 'express';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { describeError } from '../common/describe-error';
import { parse } from '../common/parse';
import { AssistantThrottlerGuard } from './assistant-throttler.guard';
import { AssistantService } from './assistant.service';

@Controller('assistant')
export class AssistantController {
  private readonly logger = new Logger(AssistantController.name);

  constructor(private readonly assistant: AssistantService) {}

  /** Вопрос ассистенту. Ответ — поток событий (SSE). Что ему доступно, решает роль пользователя. */
  @Roles(...ROLES)
  @UseGuards(AssistantThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('chat')
  async chat(@CurrentUser() user: AuthUser, @Body() body: unknown, @Res() res: Response) {
    const events = await this.assistant.start(user, parse(AssistantInput, body));
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform', // no-transform: прокси не сжимает и не копит ответ
      'X-Accel-Buffering': 'no',
    });
    const send = (e: AssistantEvent) => {
      if (!res.destroyed) res.write(`data: ${JSON.stringify(e)}\n\n`);
    };
    try {
      // Если вкладку закрыли, ответ всё равно дописывается: диалог должен попасть в ai_messages целиком
      for await (const event of events) send(event);
    } catch (e) {
      this.logger.error(describeError(e));
      send({ type: 'error', message: 'Что-то пошло не так. Попробуйте ещё раз.' });
    }
    res.end();
  }
}
