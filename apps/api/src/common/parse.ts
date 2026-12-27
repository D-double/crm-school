import { BadRequestException } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Есть ли в данных нулевой символ: Postgres его не хранит, и запрос упал бы с ошибкой 500. */
const hasNul = (v: unknown): boolean =>
  typeof v === 'string' ? v.includes('\0') : !!v && typeof v === 'object' && Object.values(v).some(hasNul);

/** Проверка входных данных zod-схемой: первая ошибка уходит пользователю на русском. */
export function parse<T>(schema: ZodType<T>, input: unknown): T {
  if (hasNul(input)) throw new BadRequestException({ message: 'В тексте есть недопустимый символ', code: 'VALIDATION' });
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    throw new BadRequestException({
      message: result.error.issues[0]?.message ?? 'Неверные данные',
      code: 'VALIDATION',
    });
  }
  return result.data;
}
