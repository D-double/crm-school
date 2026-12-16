'use client';

import { useSearchParams } from 'next/navigation';

/** Сообщение после перенаправления с чужой страницы. */
export function DeniedNotice() {
  const denied = useSearchParams().get('denied');
  if (!denied) return null;
  return (
    <p role="alert" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-warning">
      У вашей роли нет доступа к этой странице. Вы перенаправлены на свою главную.
    </p>
  );
}
