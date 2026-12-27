import { and, gte, lt, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { addDays, fromLocal } from '@crm/db';
import type { PeriodDto } from '@crm/shared';
import { timeZone } from '../env';

/** Момент попадает в период: обе даты включительно, в часовом поясе центра. */
export function inPeriod(column: AnyPgColumn, { from, to }: PeriodDto): SQL {
  const tz = timeZone();
  return and(gte(column, fromLocal(from, '00:00', tz)), lt(column, fromLocal(addDays(to, 1), '00:00', tz)))!;
}
