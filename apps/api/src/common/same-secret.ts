import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Сравнение секретов за одинаковое время. Если секрет не настроен, не подходит ничего. */
export function sameSecret(value: unknown, expected: string | undefined): boolean {
  return !!expected && typeof value === 'string' && timingSafeEqual(digest(value), digest(expected));
}
