import { pgErrorCode } from './pg-error-code';

/**
 * Текст ошибки для лога. Ошибка базы содержит весь запрос вместе со значениями (имена, телефоны, хеши паролей),
 * поэтому от неё остаются только код, ограничение и место в коде.
 */
export function describeError(e: unknown): string {
  if (!(e instanceof Error)) return 'Неизвестная ошибка';
  const code = pgErrorCode(e);
  const fromDb = 'params' in e || /^[0-9A-Z]{5}$/.test(code ?? '');
  const stack = e.stack ?? '';
  // Сообщение повторяется в начале стека: вырезаем его целиком
  const at = stack.indexOf(e.message);
  const where = at < 0 ? '' : stack.slice(at + e.message.length).trimEnd();
  if (!fromDb) return `${e.name}: ${e.message}${where}`;
  const { constraint } = ((e.cause ?? e) as { constraint?: string }) ?? {};
  return `Ошибка базы ${code ?? 'без кода'}${constraint ? ` (${constraint})` : ''}${where}`;
}
