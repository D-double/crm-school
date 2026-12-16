import { Controller, Get } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { payments, students, type Db } from '@crm/db';
import { Roles } from '../common/decorators';
import { InjectDb } from '../db/db.module';

/**
 * Оплаты: только админ и менеджер (SPEC.md, 6.2).
 * Преподаватель и студент получают 403 ещё до обращения к базе.
 * Полный модуль оплат и долга — задача 7 из SPEC.md, раздел 13.
 */
@Controller('payments')
export class PaymentsController {
  constructor(@InjectDb() private readonly db: Db) {}

  @Roles('admin', 'manager')
  @Get()
  async list() {
    return this.db
      .select({
        id: payments.id,
        studentId: payments.studentId,
        studentName: students.fullName,
        amount: payments.amount,
        method: payments.method,
        paidAt: payments.paidAt,
      })
      .from(payments)
      .innerJoin(students, eq(students.id, payments.studentId))
      .orderBy(desc(payments.paidAt))
      .limit(100);
  }
}
