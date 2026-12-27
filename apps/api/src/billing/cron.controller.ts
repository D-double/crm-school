import { Controller, ForbiddenException, Get, Headers } from '@nestjs/common';
import { Public } from '../common/decorators';
import { sameSecret } from '../common/same-secret';
import { BillingService } from './billing.service';

/**
 * Начисления на Vercel: API там не работает постоянно, поэтому вместо часового таймера
 * раз в сутки приходит Vercel Cron (apps/api/vercel.json) с секретом CRON_SECRET.
 */
@Controller('cron')
export class CronController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @Get('charges')
  async charges(@Headers('authorization') authorization: unknown) {
    const secret = process.env.CRON_SECRET;
    if (!sameSecret(authorization, secret && `Bearer ${secret}`)) throw new ForbiddenException('Запрос не от Vercel Cron');
    return { created: await this.billing.chargeMissing() };
  }
}
