import { ArgumentsHost, Catch, ConflictException, HttpException, InternalServerErrorException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { ROOM_BUSY, ROOM_GAP_MINUTES } from '@crm/shared';
import { describeError } from './describe-error';
import { pgErrorCode } from './pg-error-code';

/**
 * Последний рубеж: если пересечение поймала сама база (EXCLUDE, 23P01),
 * пользователь видит ту же понятную ошибку 409, а не 500.
 * Неожиданные ошибки пишутся в лог без данных запроса.
 */
@Catch()
export class PgErrorFilter extends BaseExceptionFilter {
  private readonly log = new Logger('ExceptionsHandler');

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
      // Ошибки разбора запроса (express) уже несут свой код ответа: 400, 413
      if (!(exception as { statusCode?: number } | null)?.statusCode) {
        this.log.error(describeError(exception));
        return super.catch(new InternalServerErrorException(), host);
      }
    }
    return super.catch(exception, host);
  }
}
