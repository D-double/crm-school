import { Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { parents, students, type Db } from '@crm/db';
import type { LessonDto } from '@crm/shared';
import { describeError } from '../common/describe-error';
import { InjectDb } from '../db/db.module';
import { formatDay } from './format-day';

const TIMEOUT_MS = 5000;

/** Сообщает родителям о пропуске урока (SPEC.md, раздел 10). Пишет только в привязанные чаты и никогда не бросает ошибку. */
@Injectable()
export class AbsenceNotifier {
  private readonly logger = new Logger(AbsenceNotifier.name);

  constructor(@InjectDb() private readonly db: Db) {}

  async notify(lesson: LessonDto, studentIds: string[]): Promise<void> {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token || studentIds.length === 0) return;
    try {
      const rows = await this.db
        .select({ chatId: parents.telegramChatId, studentName: students.fullName })
        .from(parents)
        .innerJoin(students, eq(students.id, parents.studentId))
        .where(and(inArray(parents.studentId, studentIds), isNotNull(parents.telegramChatId)));
      await Promise.all(
        rows.map((r) =>
          this.send(
            token,
            r.chatId!,
            `Пропуск урока: ${r.studentName}\n` +
              `${formatDay(lesson.date)} в ${lesson.startTime}, группа ${lesson.groupName}\n\n` +
              'Все пропуски за 30 дней: /absences',
          ),
        ),
      );
    } catch (e) {
      this.logger.error(`Не удалось сообщить о пропуске: ${describeError(e)}`);
    }
  }

  /** Сбой у одного родителя не мешает остальным. В лог не пишем ни адрес запроса (в нём токен), ни чат, ни имя. */
  private async send(token: string, chatId: number, text: string): Promise<void> {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) this.logger.warn(`Telegram не принял сообщение о пропуске: ${res.status}`);
    } catch {
      this.logger.warn('Telegram не ответил на сообщение о пропуске');
    }
  }
}
