import type { RoomDto } from '@crm/shared';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';
import { RoomsClient } from './rooms-client';

export default async function RoomsPage() {
  const [user, res] = await Promise.all([getCurrentUser(), apiServerFetch('/rooms')]);
  if (!res.ok) throw new Error(`API аудиторий: ${res.status}`);
  return <RoomsClient rooms={(await res.json()) as RoomDto[]} canEdit={user?.role === 'admin'} />;
}
