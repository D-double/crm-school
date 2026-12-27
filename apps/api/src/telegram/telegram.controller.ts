import { Body, Controller, ForbiddenException, Headers, HttpCode, Post } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Public } from '../common/decorators';
import { TelegramService, type TelegramUpdate } from './telegram.service';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Webhook Telegram. Ответ уходит прямо в теле ответа на запрос: отдельный вызов Bot API не нужен,
 * и на Vercel ничего не остаётся работать в фоне.
 */
@Controller('telegram')
export class TelegramController {
  constructor(private readonly telegram: TelegramService) {}

  @Public()
  @Post('webhook')
  @HttpCode(200)
  async webhook(@Headers('x-telegram-bot-api-secret-token') secret: unknown, @Body() update: TelegramUpdate) {
    const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
    // Без секрета кто угодно мог бы прислать чужой chat_id, поэтому ненастроенный webhook закрыт
    if (!expected || typeof secret !== 'string' || !timingSafeEqual(digest(secret), digest(expected))) {
      throw new ForbiddenException('Запрос не от Telegram');
    }
    const answer = await this.telegram.reply(update);
    return answer ? { method: 'sendMessage', chat_id: answer.chatId, text: answer.text } : {};
  }
}
