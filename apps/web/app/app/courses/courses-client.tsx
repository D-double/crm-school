'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatMoney, type CourseDto } from '@crm/shared';
import { cardClass, headClass } from '@/components/billing';
import { ActiveBadge, ActiveField, Field, PanelForm, SidePanel, inputClass, primaryButton } from '@/components/edit-panel';
import { api } from '@/lib/api-client';

export function CoursesClient({ courses, canEdit }: { courses: CourseDto[]; canEdit: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<CourseDto | 'new' | null>(null);
  const course = open === 'new' ? null : open;
  const close = () => setOpen(null);

  async function save(data: FormData) {
    await api(course ? `/courses/${course.id}` : '/courses', course ? 'PATCH' : 'POST', {
      name: data.get('name'),
      level: data.get('level'),
      // «900 000» и «900000,50» — тоже цена
      priceMonth: String(data.get('priceMonth')).replace(/\s/g, '').replace(',', '.'),
      description: String(data.get('description')).trim() || null,
      isActive: data.has('isActive'),
    });
    router.refresh();
    close();
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Курсы</h1>
        {canEdit && (
          <button type="button" onClick={() => setOpen('new')} className={primaryButton}>
            + Добавить курс
          </button>
        )}
      </div>
      <div className={cardClass}>
        <table className="w-full">
          <thead className={headClass}>
            <tr>
              <th className="px-4 py-2 font-medium">Курс</th>
              <th className="px-4 py-2 font-medium">Уровень</th>
              <th className="px-4 py-2 text-right font-medium">Цена в месяц</th>
              <th className="px-4 py-2 font-medium">Статус</th>
              {canEdit && <th className="px-4 py-2" />}
            </tr>
          </thead>
          <tbody>
            {courses.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-text-muted">Курсов пока нет.</td>
              </tr>
            )}
            {courses.map((c) => (
              <tr key={c.id} className="border-t border-border hover:bg-surface-muted">
                <td className="px-4 py-3">
                  <div className="font-medium">{c.name}</div>
                  {c.description && <div className="text-xs text-text-muted">{c.description}</div>}
                </td>
                <td className="px-4 py-3">{c.level ?? '—'}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{formatMoney(c.priceMonth)}</td>
                <td className="px-4 py-3"><ActiveBadge active={c.isActive} on="Открыт" off="Закрыт" /></td>
                {canEdit && (
                  <td className="px-4 py-3 text-right">
                    <button type="button" onClick={() => setOpen(c)} aria-label={`Изменить курс ${c.name}`} className="text-primary hover:underline">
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
        <SidePanel title={course ? course.name : 'Новый курс'} onClose={close}>
          <PanelForm onSubmit={save} onClose={close}>
            <Field label="Название *">
              <input name="name" required maxLength={200} defaultValue={course?.name} className={inputClass} />
            </Field>
            <Field label="Уровень *">
              <input name="level" required maxLength={100} defaultValue={course?.level ?? ''} placeholder="Начальный" className={inputClass} />
            </Field>
            <Field label="Цена в месяц, сум *">
              <input
                name="priceMonth"
                required
                inputMode="decimal"
                autoComplete="off"
                defaultValue={course?.priceMonth.replace(/\.00$/, '')}
                placeholder="900 000"
                className={inputClass}
              />
            </Field>
            <Field label="Описание">
              <textarea
                name="description"
                rows={4}
                maxLength={5000}
                defaultValue={course?.description ?? ''}
                className="w-full rounded-md border border-border bg-surface px-3 py-2"
              />
            </Field>
            <ActiveField label="Курс открыт: виден на сайте и в форме новой группы" defaultChecked={course?.isActive ?? true} />
            {course && <p className="text-text-muted">Новая цена действует только на будущие начисления, прежние не меняются.</p>}
          </PanelForm>
        </SidePanel>
      )}
    </section>
  );
}
