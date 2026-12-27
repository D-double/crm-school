import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { ROLE_LABELS, menuFor } from '@crm/shared';
import { getCurrentUser } from '@/lib/api-server';
import { AssistantPanel } from '@/components/assistant-panel';
import { LogoutButton } from '@/components/logout-button';
import { SideNav } from '@/components/side-nav';
import { DeniedNotice } from '@/components/denied-notice';
import { ThemeToggle } from '@/components/theme-toggle';

export const dynamic = 'force-dynamic';

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  // Пользователя подтверждает API (сессия + активность), а не только cookie
  const user = await getCurrentUser();
  if (!user) redirect('/login?expired=1');

  return (
    <div className="flex min-h-screen">
      <aside className="w-60 shrink-0 border-r border-border bg-surface p-4">
        <div className="mb-6 text-lg font-semibold">CRM центра</div>
        <SideNav items={menuFor(user.role)} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-end gap-4 border-b border-border bg-surface px-6">
          <AssistantPanel role={user.role} />
          <span>
            {user.fullName} · <span className="text-text-muted">{ROLE_LABELS[user.role]}</span>
          </span>
          <ThemeToggle />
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
