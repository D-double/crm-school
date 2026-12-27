import type { Metadata } from 'next';
import Link from 'next/link';
import { formatMoney, type SiteCourseDto } from '@crm/shared';
import { SiteChat } from '@/components/site-chat';
import { ThemeToggle } from '@/components/theme-toggle';
import { apiServerFetch } from '@/lib/api-server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Учебный центр — курсы',
  description: 'Курсы, цены и ответы на вопросы будущих студентов',
};

/** Курсы — украшение, а не условие: если API недоступен, страница всё равно открывается. */
async function loadCourses(): Promise<SiteCourseDto[]> {
  const res = await apiServerFetch('/public/courses').catch(() => null);
  return res?.ok ? res.json() : [];
}

export default async function HomePage() {
  const courses = await loadCourses();
  return (
    <>
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <span className="text-base font-semibold">Учебный центр</span>
          <div className="flex items-center gap-3">
            <ThemeToggle className="h-9" />
            <Link href="/login" className="inline-flex h-9 items-center rounded-md border border-border px-4 font-medium whitespace-nowrap hover:bg-surface-muted">
              Войти в CRM
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-12 px-4 pt-12 pb-24 sm:px-6">
        <section className="max-w-2xl space-y-3">
          <h1 className="text-3xl leading-tight font-semibold">Программирование и английский в небольших группах</h1>
          <p className="text-base leading-6 text-text-muted">
            Выберите курс или спросите консультанта о программе, ценах и правилах оплаты. Если ответа не найдётся, оставьте
            заявку в чате — менеджер перезвонит.
          </p>
        </section>
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Курсы</h2>
          {courses.length === 0 ? (
            <p className="text-text-muted">Список курсов сейчас недоступен. Спросите о них в чате.</p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {courses.map((c) => (
                <li key={c.id} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4">
                  <h3 className="text-base font-semibold">{c.name}</h3>
                  {c.level && <p className="text-xs text-text-muted">Уровень: {c.level}</p>}
                  {c.description && <p className="flex-1">{c.description}</p>}
                  <p className="mt-auto font-semibold tabular-nums">{formatMoney(c.priceMonth)} в месяц</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      <SiteChat courses={courses} />
    </>
  );
}
