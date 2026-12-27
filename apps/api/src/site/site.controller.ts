import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { asc, eq } from 'drizzle-orm';
import { courses, type Db } from '@crm/db';
import { SiteChatInput, SiteLeadInput, type SiteAnswerDto, type SiteCourseDto } from '@crm/shared';
import { Public } from '../common/decorators';
import { parse } from '../common/parse';
import { WindowLimiter } from '../common/window-limiter';
import { InjectDb } from '../db/db.module';
import { LeadsService } from '../leads/leads.service';
import { SiteChatService } from './site-chat.service';
import { SiteThrottlerGuard } from './site-throttler.guard';

const TOO_MANY = 'Сейчас слишком много обращений. Попробуйте позже.';

/** Публичный сайт: всё здесь доступно без входа. */
@Controller('public')
@Public()
export class SiteController {
  /** Общие лимиты на весь сайт: лимит по IP обходится подменой адреса, а каждый вопрос тратит ключ Gemini. */
  private readonly allQuestions = new WindowLimiter(300, 10 * 60_000, TOO_MANY);
  private readonly allLeads = new WindowLimiter(60, 60 * 60_000, TOO_MANY);

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly chat: SiteChatService,
    private readonly leads: LeadsService,
  ) {}

  @Get('courses')
  courses(): Promise<SiteCourseDto[]> {
    return this.db
      .select({
        id: courses.id,
        name: courses.name,
        level: courses.level,
        description: courses.description,
        priceMonth: courses.priceMonth,
      })
      .from(courses)
      .where(eq(courses.isActive, true))
      .orderBy(asc(courses.name));
  }

  @Post('chat')
  @HttpCode(200)
  @UseGuards(SiteThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 10 * 60_000 } })
  ask(@Body() body: unknown): Promise<SiteAnswerDto> {
    const input = parse(SiteChatInput, body);
    this.allQuestions.hit('all');
    return this.chat.ask(input);
  }

  /** Заявка с сайта → лид на этапе «новый». Данные лида наружу не возвращаются. */
  @Post('leads')
  @UseGuards(SiteThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  async lead(@Body() body: unknown) {
    const { website, ...input } = parse(SiteLeadInput, body);
    if (website) return { ok: true }; // скрытое поле заполняют только боты
    this.allLeads.hit('all');
    await this.leads.createFromSite(input);
    return { ok: true };
  }
}
