import { ArgumentsHost, Catch, ConflictException, HttpException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { ROOM_BUSY, ROOM_GAP_MINUTES } from '@crm/shared';

/** Код ошибки Postgres: Drizzle кладёт исходную ошибку драйвера в cause. */
export function pgErrorCode(e: unknown): string | undefined {
  const err = e as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = err?.cause?.code ?? err?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Последний рубеж: если пересечение поймала сама база (EXCLUDE, 23P01),
 * пользователь видит ту же понятную ошибку 409, а не 500.
 */
@Catch()
export class PgErrorFilter extends BaseExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    if (!(exception instanceof HttpException)) {
      const code = pgErrorCode(exception);
      if (code === '23P01') {
        return super.catch(
          new ConflictException({
            message: `Аудитория занята: на это время уже есть урок или до него меньше ${ROOM_GAP_MINUTES} минут`,
            code: ROOM_BUSY,
          }),
          host,
        );
      }
      if (code === '23505') {
        return super.catch(new ConflictException({ message: 'Такая запись уже есть', code: 'DUPLICATE' }), host);
      }
    }
    return super.catch(exception, host);
  }
}
