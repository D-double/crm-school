'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** Страницы без своего пункта меню: урок открывают из расписания. */
const PARENT: Record<string, string> = { '/app/lessons': '/app/schedule' };

const inside = (path: string, section: string) => path === section || path.startsWith(`${section}/`);

/** Пункт меню для текущей страницы. Дашборд (/app) — только точное совпадение, иначе он горел бы везде. */
function activeHref(path: string, hrefs: string[]): string | undefined {
  const parent = Object.keys(PARENT).find((p) => inside(path, p));
  if (parent) return PARENT[parent];
  return hrefs.find((href) => (href === '/app' ? path === href : inside(path, href)));
}

export function SideNav({ items }: { items: Array<{ href: string; label: string }> }) {
  const active = activeHref(usePathname(), items.map((i) => i.href));
  return (
    <nav aria-label="Разделы" className="flex flex-col gap-1">
      {items.map((item) => {
        const current = item.href === active;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? 'page' : undefined}
            className={`rounded-md px-3 py-2 ${
              current ? 'bg-primary-soft font-medium text-primary' : 'hover:bg-surface-muted'
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
