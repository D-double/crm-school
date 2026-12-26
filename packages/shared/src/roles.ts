export const ROLES = ['admin', 'manager', 'teacher', 'student'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Администратор',
  manager: 'Менеджер',
  teacher: 'Преподаватель',
  student: 'Студент',
};

/** Главная страница каждой роли после входа. */
export const ROLE_HOME: Record<Role, string> = {
  admin: '/app',
  manager: '/app/leads',
  teacher: '/app/schedule',
  student: '/app/me',
};

/**
 * Доступ к страницам CRM по ролям (SPEC.md, раздел 3).
 * Ключ — префикс пути; '/app' проверяется только как точное совпадение.
 * Это удобство для интерфейса: настоящую защиту даёт API.
 */
export const PAGE_ACCESS: Array<{ prefix: string; roles: readonly Role[]; exact?: boolean }> = [
  { prefix: '/app', roles: ['admin'], exact: true },
  { prefix: '/app/leads', roles: ['admin', 'manager'] },
  { prefix: '/app/students', roles: ['admin', 'manager'] },
  { prefix: '/app/payments', roles: ['admin', 'manager'] },
  { prefix: '/app/courses', roles: ['admin', 'manager'] },
  { prefix: '/app/rooms', roles: ['admin', 'manager'] },
  { prefix: '/app/groups', roles: ['admin', 'manager', 'teacher'] },
  { prefix: '/app/groups/new', roles: ['admin'] },
  { prefix: '/app/schedule', roles: ['admin', 'manager', 'teacher'] },
  { prefix: '/app/lessons', roles: ['admin', 'manager', 'teacher'] },
  { prefix: '/app/attendance', roles: ['admin'] },
  { prefix: '/app/users', roles: ['admin'] },
  { prefix: '/app/documents', roles: ['admin'] },
  { prefix: '/app/tokens', roles: ['admin', 'manager', 'teacher'] },
  { prefix: '/app/me', roles: ['student'] },
];

/** Может ли роль открыть страницу. Неизвестные страницы /app/* закрыты. */
export function canOpenPage(role: Role, path: string): boolean {
  const clean = path.replace(/\/+$/, '') || '/';
  let best: (typeof PAGE_ACCESS)[number] | undefined;
  for (const rule of PAGE_ACCESS) {
    const match = rule.exact
      ? clean === rule.prefix
      : clean === rule.prefix || clean.startsWith(rule.prefix + '/');
    if (match && (!best || rule.prefix.length > best.prefix.length)) best = rule;
  }
  return !!best && best.roles.includes(role);
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
