import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { asc, eq } from 'drizzle-orm';
import { courses, type Db } from '@crm/db';
import { SiteChatInput, SiteLeadInput, type SiteAnswerDto, type SiteCourseDto } from '@crm/shared';
import { Public } from '../common/decorators';
import { parse } from '../common/parse';
import { InjectDb } from '../db/db.module';
import { LeadsService } from '../leads/leads.service';
import { SiteChatService } from './site-chat.service';
import { SiteThrottlerGuard } from './site-throttler.guard';

/** Публичный сайт: всё здесь доступно без входа. */
@Controller('public')
@Public()
export class SiteController {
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
    return this.chat.ask(parse(SiteChatInput, body));
  }

  /** Заявка с сайта → лид на этапе «новый». Данные лида наружу не возвращаются. */
  @Post('leads')
  @UseGuards(SiteThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60 * 60_000 } })
  async lead(@Body() body: unknown) {
    const { website, ...input } = parse(SiteLeadInput, body);
    if (!website) await this.leads.createFromSite(input); // скрытое поле заполняют только боты
    return { ok: true };
  }
}
