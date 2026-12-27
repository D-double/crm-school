import { sql } from 'drizzle-orm';
import type { Db } from './client';

/**
 * Начисления по цене курса за месяцы до toMonth включительно (ГГГГ-ММ). Используют API и сид.
 *
 * Зачисление активно в месяце, если студент и группа в нём были хотя бы день (SPEC.md, раздел 4).
 * Уже созданные начисления не меняются: повторный запуск безопасен, а новая цена курса
 * действует только на новые месяцы. Без fromMonth досоздаются все пропущенные месяцы.
 * Возвращает число новых начислений.
 */
export async function chargeMonths(
  db: Pick<Db, 'execute'>,
  { fromMonth, toMonth, studentId }: { fromMonth?: string; toMonth: string; studentId?: string },
): Promise<number> {
  const from = fromMonth ? `${fromMonth}-01` : null;
  const result = await db.execute(sql`
    INSERT INTO charges (enrollment_id, period, amount)
    SELECT gs.id, m.month::date, c.price_month
    FROM group_students gs
    JOIN students s ON s.id = gs.student_id
    JOIN groups g ON g.id = gs.group_id
    JOIN courses c ON c.id = g.course_id
    CROSS JOIN LATERAL generate_series(
      date_trunc('month', greatest(gs.joined_at, g.start_date, ${from}::date)::timestamp),
      ${`${toMonth}-01`}::timestamp,
      interval '1 month'
    ) AS m(month)
    WHERE s.status <> 'left'
      AND g.status <> 'finished'
      AND c.price_month > 0
      AND (gs.left_at IS NULL OR gs.left_at >= m.month::date)
      AND (g.end_date IS NULL OR g.end_date >= m.month::date)
      AND (${studentId ?? null}::uuid IS NULL OR s.id = ${studentId ?? null}::uuid)
    ON CONFLICT (enrollment_id, period) DO NOTHING
  `);
  return result.rowCount ?? 0;
}
