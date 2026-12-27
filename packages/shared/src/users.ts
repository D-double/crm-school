import { z } from 'zod';
import { ConvertLeadInput, LeadInput } from './leads';
import type { Role } from './roles';

/** Кого создаёт админ вручную. Студент появляется только из лида: ему нужны карточка, группа и начисления. */
export const STAFF_ROLES = ['admin', 'manager', 'teacher'] as const satisfies readonly Role[];

const phone = z.union([z.literal('').transform(() => null), z.null(), LeadInput.shape.phone], {
  error: 'Введите телефон в формате +998 90 123-45-67',
});

export const UserInput = z.object({
  fullName: LeadInput.shape.fullName,
  phone: phone.optional(),
  email: ConvertLeadInput.shape.email,
  password: ConvertLeadInput.shape.password,
  role: z.enum(STAFF_ROLES, { error: 'Выберите роль: администратор, менеджер или преподаватель' }),
});
export type UserInput = z.infer<typeof UserInput>;

export const UserPatch = z.object({
  fullName: LeadInput.shape.fullName.optional(),
  phone: phone.optional(),
  isActive: z.boolean({ error: 'Неверный статус' }).optional(),
});
export type UserPatch = z.infer<typeof UserPatch>;

export const ResetPasswordInput = z.object({ password: ConvertLeadInput.shape.password });

/**
 * Демо-аккаунты из сида (packages/db/src/seed.ts). Их пароли опубликованы в README, поэтому войти админом может
 * любой посетитель: сменить этим аккаунтам пароль или заблокировать их через API нельзя, иначе он закроет вход всем.
 */
export const isDemoAccount = (email: string) =>
  /^(admin|manager|teacher[12]|student[1-5])@school\.demo$/i.test(email);

export interface UserDto {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: Role;
  isActive: boolean;
}
