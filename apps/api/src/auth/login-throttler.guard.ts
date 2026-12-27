import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Лимит попыток входа считается по паре «IP + email» (SPEC.md, 6.3). */
@Injectable()
export class LoginThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return `${req.ip}|${email}`;
  }

  protected async getErrorMessage(): Promise<string> {
    return 'Слишком много попыток входа. Подождите минуту.';
  }
}
