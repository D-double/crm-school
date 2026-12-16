import { cookies } from 'next/headers';
import { SESSION_COOKIE, type SessionUser } from '@crm/shared';

const apiUrl = () => process.env.API_URL || 'http://localhost:4000';

/** Запрос к API из серверного компонента с cookie текущего пользователя. */
export async function apiServerFetch(path: string, init?: RequestInit): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return fetch(`${apiUrl()}/api${path}`, {
    ...init,
    headers: { ...(init?.headers || {}), ...(token ? { cookie: `${SESSION_COOKIE}=${token}` } : {}) },
    cache: 'no-store',
  });
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const res = await apiServerFetch('/auth/me');
  if (!res.ok) return null;
  const data = (await res.json()) as { user: SessionUser };
  return data.user;
}
