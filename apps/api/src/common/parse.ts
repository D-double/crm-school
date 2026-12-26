import { BadRequestException } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Проверка входных данных zod-схемой: первая ошибка уходит пользователю на русском. */
export function parse<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    throw new BadRequestException({
      message: result.error.issues[0]?.message ?? 'Неверные данные',
      code: 'VALIDATION',
    });
  }
  return result.data;
}
