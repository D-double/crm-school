import { DEFAULT_TIMEZONE, DatePeriod } from '@crm/shared';

/** Даты здесь — строки ГГГГ-ММ-ДД в часовом поясе центра, время суток не участвует. */
export function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: process.env.APP_TIMEZONE || DEFAULT_TIMEZONE }).format(new Date());
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Понедельник недели из ?week=…; неверное значение — текущая неделя. */
export function weekStart(param: string | string[] | undefined): string {
  const valid =
    typeof param === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(param) && !Number.isNaN(Date.parse(`${param}T00:00:00Z`));
  const date = valid ? param : today();
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
  return addDays(date, 1 - weekday);
}

/** 2027-01-12 → 12.01.2027 */
export function formatDate(date: string): string {
  return date.split('-').reverse().join('.');
}

type Param = string | string[] | undefined;

/** Период из ?from=…&to=…; если его нет или он неверный — null. */
export function parsePeriod(params: { from?: Param; to?: Param }): { from: string; to: string } | null {
  const result = DatePeriod.safeParse({ from: params.from, to: params.to });
  return result.success ? result.data : null;
}

export const formatRange = (p: { from: string; to: string }) => `${formatDate(p.from)} – ${formatDate(p.to)}`;

/** Дата момента времени в часовом поясе центра. */
export function localDate(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: process.env.APP_TIMEZONE || DEFAULT_TIMEZONE }).format(new Date(iso));
}
