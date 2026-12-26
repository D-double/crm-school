/** Запрос к API из браузера. Ошибка API становится Error с русским текстом. */
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Сервер недоступен. Попробуйте позже.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error('Сессия истекла, войдите снова');
  if (!res.ok) throw new Error(data.message || 'Что-то пошло не так. Попробуйте ещё раз.');
  return data as T;
}
