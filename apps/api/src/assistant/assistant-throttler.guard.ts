import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/** Лимит вопросов считается на пользователя, а не на IP: весь офис может сидеть за одним адресом. */
@Injectable()
export class AssistantThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    return `assistant:${req.user.id}`;
  }

  protected async getErrorMessage(): Promise<string> {
    return 'Слишком много вопросов подряд. Подождите минуту.';
  }
}
