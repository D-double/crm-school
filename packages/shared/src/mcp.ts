import { z } from 'zod';
import type { Role } from './roles';

/** Кому можно выдать MCP-токен. Студентам — нет: инструментов для них в MCP нет. */
export const TOKEN_ROLES = ['admin', 'manager', 'teacher'] as const satisfies readonly Role[];
/** Срок действия токена в днях. */
export const TOKEN_LIFETIMES = [30, 90, 365] as const;

/** Инструменты API, которые можно вызвать по MCP-токену. Всё остальное токену недоступно. */
export const MCP_API_TOOLS = [
  'get_schedule',
  'list_debtors',
  'get_student_attendance',
  'list_leads',
  'find_free_rooms',
] as const;
export type McpApiTool = (typeof MCP_API_TOOLS)[number];

export const TokenInput = z.object({
  name: z
    .string({ error: 'Введите название токена' })
    .trim()
    .min(1, 'Введите название токена')
    .max(100, 'Название — не длиннее 100 символов'),
  userId: z.uuid('Выберите владельца'),
  days: z.literal(TOKEN_LIFETIMES, { error: 'Выберите срок действия' }),
});
export type TokenInput = z.infer<typeof TokenInput>;

export interface TokenDto {
  id: string;
  name: string;
  ownerName: string;
  ownerRole: Role;
  /** Заблокированный владелец теряет доступ сразу, вместе со всеми своими токенами */
  ownerActive: boolean;
  expiresAt: string | null;
  lastUsedAt: string | null;
}

/** Ответ на создание — единственное место, где токен виден целиком. */
export interface CreatedTokenDto {
  id: string;
  token: string;
}

/** Кто обращается по токену. */
export interface McpUserDto {
  fullName: string;
  role: Role;
}
