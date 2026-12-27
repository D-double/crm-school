import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { BalancesQuery, ChargeRunQuery, PaymentInput, PaymentsQuery } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { CurrentUser, Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { BillingService } from './billing.service';

/** Деньги: админ и менеджер — все, студент — только свои (/me/billing), преподаватель — ничего (SPEC.md, 6.2). */
@Controller()
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  /** Последние 100 оплат по всем студентам или все оплаты за период. */
  @Roles('admin', 'manager')
  @Get('payments')
  payments(@Query() query: unknown) {
    return this.billing.payments(parse(PaymentsQuery, query));
  }

  @Roles('admin', 'manager')
  @Post('payments')
  pay(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.billing.pay(user, parse(PaymentInput, body));
  }

  /** Начислить за месяц. Повторный запуск ничего не задваивает. */
  @Roles('admin', 'manager')
  @HttpCode(200)
  @Post('charges/run')
  run(@Query() query: unknown) {
    return this.billing.run(parse(ChargeRunQuery, query).period);
  }

  @Roles('admin', 'manager')
  @Get('balances')
  balances(@Query() query: unknown) {
    return this.billing.balances(parse(BalancesQuery, query));
  }

  @Roles('admin', 'manager')
  @Get('balances/debtors')
  debtors(@Query() query: unknown) {
    return this.billing.debtors(parse(BalancesQuery, query));
  }

  @Roles('admin', 'manager')
  @Get('students/:id/billing')
  student(@Param('id', ParseUUIDPipe) id: string) {
    return this.billing.student(id);
  }

  @Roles('student')
  @Get('me/billing')
  mine(@CurrentUser() user: AuthUser) {
    return this.billing.mine(user);
  }
}
