import type { McpApiTool, McpUserDto } from '@crm/shared';

const TIMEOUT_MS = 20_000;

/** Ошибка с текстом, который можно показать человеку как есть. */
export class McpApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Запрос к API Nest с токеном владельца: роль и «свои/чужие» проверяет API. */
async function call<T>(token: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${process.env.API_URL || 'http://localhost:4000'}/api/mcp${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new McpApiError(
      (e as Error).name === 'TimeoutError'
        ? 'CRM не ответила вовремя. Попробуйте ещё раз через минуту.'
        : 'CRM сейчас недоступна: сервер API не отвечает. Проверьте, что он запущен, и попробуйте ещё раз.',
      503,
    );
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) {
    const known = res.status < 500 && typeof data?.message === 'string';
    throw new McpApiError(
      known ? data.message : 'В CRM произошла ошибка, данные получить не удалось. Попробуйте ещё раз позже.',
      res.ok ? 502 : res.status,
    );
  }
  return data as T;
}

export const mcpUser = (token: string) => call<McpUserDto>(token, '/me');

export const mcpTool = (token: string, name: McpApiTool, args: Record<string, unknown>) =>
  call<Record<string, unknown>>(token, `/tools/${name}`, args);
