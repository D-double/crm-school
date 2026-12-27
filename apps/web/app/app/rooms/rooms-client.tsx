'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { RoomDto } from '@crm/shared';
import { cardClass, headClass } from '@/components/billing';
import { ActiveBadge, ActiveField, Field, PanelForm, SidePanel, inputClass, primaryButton } from '@/components/edit-panel';
import { api } from '@/lib/api-client';

export function RoomsClient({ rooms, canEdit }: { rooms: RoomDto[]; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<RoomDto | 'new' | null>(null);
  const room = open === 'new' ? null : open;
  const close = () => setOpen(null);

  async function save(data: FormData) {
    await api(room ? `/rooms/${room.id}` : '/rooms', room ? 'PATCH' : 'POST', {
      name: data.get('name'),
      capacity: Number(data.get('capacity')),
      isActive: data.has('isActive'),
    });
    router.refresh();
    close();
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Аудитории</h1>
        {canEdit && (
          <button type="button" onClick={() => setOpen('new')} className={primaryButton}>
            + Добавить аудиторию
          </button>
        )}
      </div>
      <div className={cardClass}>
        <table className="w-full">
          <thead className={headClass}>
            <tr>
              <th className="px-4 py-2 font-medium">Аудитория</th>
              <th className="px-4 py-2 text-right font-medium">Мест</th>
              <th className="px-4 py-2 font-medium">Статус</th>
              {canEdit && <th className="px-4 py-2" />}
            </tr>
          </thead>
          <tbody>
            {rooms.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-text-muted">Аудиторий пока нет.</td>
              </tr>
            )}
            {rooms.map((r) => (
              <tr key={r.id} className="h-11 border-t border-border hover:bg-surface-muted">
                <td className="px-4 font-medium">{r.name}</td>
                <td className="px-4 text-right tabular-nums">{r.capacity}</td>
                <td className="px-4"><ActiveBadge active={r.isActive} on="Используется" off="Закрыта" /></td>
                {canEdit && (
                  <td className="px-4 text-right">
                    <button type="button" onClick={() => setOpen(r)} aria-label={`Изменить аудиторию ${r.name}`} className="text-primary hover:underline">
                      Изменить
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <SidePanel title={room ? `Аудитория ${room.name}` : 'Новая аудитория'} onClose={close}>
          <PanelForm onSubmit={save} onClose={close}>
            <Field label="Название *">
              <input name="name" required maxLength={200} defaultValue={room?.name} placeholder="101" className={inputClass} />
            </Field>
            <Field label="Мест *">
              <input name="capacity" type="number" required min={1} max={1000} defaultValue={room?.capacity} className={inputClass} />
            </Field>
            <ActiveField label="Используется: можно выбрать для новой группы" defaultChecked={room?.isActive ?? true} />
            {room && <p className="text-text-muted">Если закрыть аудиторию, уже созданные в ней уроки останутся в расписании.</p>}
          </PanelForm>
        </SidePanel>
      )}
    </section>
  );
}
