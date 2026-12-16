import { config } from 'dotenv';
import { resolve } from 'node:path';

// Общий .env в корне монорепозитория. На Vercel переменные задаются в настройках проекта.
config({ path: resolve(__dirname, '../../../.env'), quiet: true });

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Переменная ${name} не задана: заполните .env (см. .env.example)`);
  return value;
}
