import { Injectable, NotFoundException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { and, asc, eq, ne } from 'drizzle-orm';
import { parents, students, type Db } from '@crm/db';
import { LINK_CODE_ALPHABET, LINK_CODE_LENGTH, type ParentDto, type ParentInput } from '@crm/shared';
import { InjectDb } from '../db/db.module';

/** Родитель, привязанный к чату Telegram, и его единственный студент. */
export interface LinkedParent {
  id: string;
  fullName: string;
  studentId: string;
  studentName: string;
}

const newCode = () =>
  Array.from({ length: LINK_CODE_LENGTH }, () => LINK_CODE_ALPHABET[randomInt(LINK_CODE_ALPHABET.length)]).join('');

const toDto = (p: typeof parents.$inferSelect): ParentDto => ({
  id: p.id,
  fullName: p.fullName,
  phone: p.phone,
  linked: p.telegramChatId !== null,
  linkCode: p.linkCode,
});

@Injectable()
export class ParentsService {
  constructor(@InjectDb() private readonly db: Db) {}

  // ---------- для админа и менеджера ----------

  async list(studentId: string): Promise<ParentDto[]> {
    await this.checkStudent(studentId);
    const rows = await this.db.select().from(parents).where(eq(parents.studentId, studentId)).orderBy(asc(parents.fullName));
    return rows.map(toDto);
  }

  async create(studentId: string, { fullName, phone }: ParentInput): Promise<ParentDto> {
    await this.checkStudent(studentId);
    const [row] = await this.db
      .insert(parents)
      .values({ studentId, fullName, phone: phone ?? null, linkCode: newCode() })
      .returning();
    return toDto(row);
  }

  /** Новый код: прежний неиспользованный сразу перестаёт работать. Уже привязанный чат работает, пока новый код не введут. */
  async renewCode(id: string): Promise<ParentDto> {
    const [row] = await this.db.update(parents).set({ linkCode: newCode() }).where(eq(parents.id, id)).returning();
    if (!row) throw new NotFoundException('Родитель не найден');
    return toDto(row);
  }

  /** Вместе с записью пропадает и привязка: бот больше ничего не покажет этому чату. */
  async remove(id: string) {
    const deleted = await this.db.delete(parents).where(eq(parents.id, id)).returning({ id: parents.id });
    if (deleted.length === 0) throw new NotFoundException('Родитель не найден');
    return { ok: true };
  }

  // ---------- для бота ----------

  async byChat(chatId: number): Promise<LinkedParent | null> {
    const [row] = await this.db
      .select({ id: parents.id, fullName: parents.fullName, studentId: parents.studentId, studentName: students.fullName })
      .from(parents)
      .innerJoin(students, eq(students.id, parents.studentId))
      .where(eq(parents.telegramChatId, chatId));
    return row ?? null;
  }

  /**
   * Привязка по коду. Код гасится тем же запросом, который его проверяет, поэтому дважды он не сработает.
   * Один чат — один родитель (telegram_chat_id уникален): новый код переключает чат на другого ребёнка.
   */
  async link(chatId: number, code: string): Promise<LinkedParent | null> {
    try {
      await this.db.transaction(async (tx) => {
        const [found] = await tx.select({ id: parents.id }).from(parents).where(eq(parents.linkCode, code)).for('update');
        if (!found) throw new CodeNotFound();
        await tx
          .update(parents)
          .set({ telegramChatId: null })
          .where(and(eq(parents.telegramChatId, chatId), ne(parents.id, found.id)));
        await tx.update(parents).set({ telegramChatId: chatId, linkCode: null }).where(eq(parents.id, found.id));
      });
    } catch (e) {
      if (e instanceof CodeNotFound) return null;
      throw e;
    }
    return this.byChat(chatId);
  }

  private async checkStudent(id: string) {
    if ((await this.db.$count(students, eq(students.id, id))) === 0) throw new NotFoundException('Студент не найден');
  }
}

class CodeNotFound extends Error {}
