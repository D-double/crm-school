/** Код ошибки Postgres: Drizzle кладёт исходную ошибку драйвера в cause. */
export function pgErrorCode(e: unknown): string | undefined {
  const err = e as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = err?.cause?.code ?? err?.code;
  return typeof code === 'string' ? code : undefined;
}
