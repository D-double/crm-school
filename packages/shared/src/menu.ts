import type { Role } from './roles';
import { canOpenPage } from './roles';

export const MENU: Array<{ href: string; label: string }> = [
  { href: '/app', label: 'Дашборд' },
  { href: '/app/leads', label: 'Лиды' },
  { href: '/app/students', label: 'Студенты' },
  { href: '/app/payments', label: 'Оплаты' },
  { href: '/app/groups', label: 'Группы' },
  { href: '/app/courses', label: 'Курсы' },
  { href: '/app/rooms', label: 'Аудитории' },
  { href: '/app/schedule', label: 'Расписание' },
  { href: '/app/attendance', label: 'Посещаемость' },
  { href: '/app/users', label: 'Пользователи' },
  { href: '/app/documents', label: 'Документы' },
  { href: '/app/settings', label: 'Настройки' },
  { href: '/app/me', label: 'Моя учёба' },
];

export function menuFor(role: Role) {
  return MENU.filter((item) => canOpenPage(role, item.href));
}
