import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { ROLE_LABELS, menuFor } from '@crm/shared';
import { getCurrentUser } from '@/lib/api-server';
import { LogoutButton } from '@/components/logout-button';
import { DeniedNotice } from '@/components/denied-notice';

export const dynamic = 'force-dynamic';

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  // Пользователя подтверждает API (сессия + активность), а не только cookie
  const user = await getCurrentUser();
  if (!user) redirect('/login?expired=1');

  return (
    <div className="flex min-h-screen">
      <aside className="w-60 shrink-0 border-r border-border bg-surface p-4">
        <div className="mb-6 text-lg font-semibold">CRM центра</div>
        <nav className="flex flex-col gap-1">
          {menuFor(user.role).map((item) => (
            <Link key={item.href} href={item.href} className="rounded-md px-3 py-2 hover:bg-primary-soft">
              {item.label}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-end gap-4 border-b border-border bg-surface px-6">
          <span>
            {user.fullName} · <span className="text-text-muted">{ROLE_LABELS[user.role]}</span>
          </span>
          <LogoutButton />
        </header>
        <main className="mx-auto w-full max-w-[1440px] p-6">
          <Suspense>
            <DeniedNotice />
          </Suspense>
          {children}
        </main>
      </div>
    </div>
  );
}
