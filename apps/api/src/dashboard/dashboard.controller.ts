import { Controller, Get, Query } from '@nestjs/common';
import { DatePeriod } from '@crm/shared';
import { Roles } from '../common/decorators';
import { parse } from '../common/parse';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Roles('admin')
  @Get()
  get(@Query() query: unknown) {
    return this.dashboard.get(parse(DatePeriod, query));
  }
}
