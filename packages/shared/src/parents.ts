import { z } from 'zod';
import { LeadInput } from './leads';

/** Код привязки Telegram: без похожих друг на друга символов (0/O, 1/I/L), чтобы его можно было продиктовать. */
export const LINK_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const LINK_CODE_LENGTH = 8;

export const ParentInput = z.object({
  fullName: LeadInput.shape.fullName,
  phone: z.union([z.literal('').transform(() => null), LeadInput.shape.phone]).nullish(),
});
export type ParentInput = z.infer<typeof ParentInput>;

export interface ParentDto {
  id: string;
  fullName: string;
  phone: string | null;
  /** Telegram привязан. Сам chat_id наружу не отдаём */
  linked: boolean;
  /** Неиспользованный код; после привязки его нет */
  linkCode: string | null;
}

export interface StudentParentsDto {
  /** Имя бота без @; null — бот не настроен или Telegram не ответил */
  botName: string | null;
  parents: ParentDto[];
}
