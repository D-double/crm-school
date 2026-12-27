import type { UserDto } from '@crm/shared';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import { UsersClient } from './users-client';

export default async function UsersPage() {
  const [me, res] = await Promise.all([getCurrentUser(), apiServerFetch('/users?all=true')]);
  if (!me || !res.ok) throw new Error(`API пользователей: ${res.status}`);
  return <UsersClient users={(await res.json()) as UserDto[]} meId={me.id} />;
}
