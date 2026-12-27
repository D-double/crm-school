import { z } from 'zod';
import type { Role } from './roles';

export const MAX_QUESTION_LENGTH = 2000;

export const AssistantInput = z.object({
  /** Диалог: его номер придумывает браузер, продолжить можно только свой */
  sessionId: z.uuid('Неверный номер диалога'),
  message: z
    .string({ error: 'Напишите вопрос' })
    .trim()
    .min(1, 'Напишите вопрос')
    .max(MAX_QUESTION_LENGTH, `Вопрос — не длиннее ${MAX_QUESTION_LENGTH} символов`),
});
export type AssistantInput = z.infer<typeof AssistantInput>;

/** События потока (SSE) в ответе POST /assistant/chat. */
export type AssistantEvent =
  /** Ассистент обращается к данным */
  | { type: 'tool'; label: string }
  /** Очередной кусок ответа */
  | { type: 'text'; text: string }
  /** Показанный текст — не ответ, его нужно убрать */
  | { type: 'reset' }
  | { type: 'error'; message: string }
  | { type: 'done' };

/** Подсказки над полем ввода. */
export const ASSISTANT_EXAMPLES: Record<Role, string[]> = {
  admin: ['Кто должен больше всех?', 'Какие пробные уроки на этой неделе?', 'Какая выручка за этот месяц?'],
  manager: ['Кто должен больше всех?', 'Какие пробные уроки на этой неделе?', 'Какие лиды сейчас новые?'],
  teacher: ['Какие у меня уроки на этой неделе?', 'Сколько пропусков в моих группах за месяц?', 'Кто учится в моих группах?'],
  student: ['Когда мой следующий урок?', 'Сколько у меня пропусков за месяц?', 'Есть ли у меня долг?'],
};
