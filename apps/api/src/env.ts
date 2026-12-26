import { config } from 'dotenv';
import { resolve } from 'node:path';
import { DEFAULT_TIMEZONE } from '@crm/shared';

// Общий .env в корне монорепозитория. На Vercel переменные задаются в настройках проекта.
config({ path: resolve(__dirname, '../../../.env'), quiet: true });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Переменная ${name} не задана: заполните .env (см. .env.example)`);
  return value;
}

/** Часовой пояс учебного центра: в нём задаётся время в шаблоне расписания. */
export function timeZone(): string {
  return process.env.APP_TIMEZONE || DEFAULT_TIMEZONE;
}
