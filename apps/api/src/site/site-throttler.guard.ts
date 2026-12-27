import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Лимит считается по IP: у посетителя сайта нет учётной записи. */
@Injectable()
export class SiteThrottlerGuard extends ThrottlerGuard {
  protected async getErrorMessage(): Promise<string> {
    return 'Слишком много обращений подряд. Попробуйте позже.';
  }
}
