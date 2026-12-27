import { z } from 'zod';
import { LeadInput } from './leads';

export const MAX_SITE_QUESTION_LENGTH = 1000;
export const SITE_LEAD_SOURCE = 'Чат на сайте';

const question = z
  .string({ error: 'Напишите вопрос' })
  .trim()
  .max(MAX_SITE_QUESTION_LENGTH, `Вопрос — не длиннее ${MAX_SITE_QUESTION_LENGTH} символов`);

export const SiteChatInput = z.object({
  /** Диалог: его номер придумывает браузер */
  sessionId: z.uuid('Неверный номер диалога'),
  message: question.min(1, 'Напишите вопрос'),
});
export type SiteChatInput = z.infer<typeof SiteChatInput>;

export const SiteLeadInput = LeadInput.pick({ fullName: true, phone: true, courseId: true }).extend({
  question: question.optional(),
  /** Ловушка для ботов: человек этого поля не видит */
  website: z.string().max(200).optional(),
});
export type SiteLeadInput = z.infer<typeof SiteLeadInput>;

export interface SiteCourseDto {
  id: string;
  name: string;
  level: string | null;
  description: string | null;
  priceMonth: string;
}

export interface SiteSourceDto {
  /** Номер, которым источник отмечен в ответе: [1] */
  n: number;
  documentId: string;
  title: string;
  chunkIndex: number;
  /** Только у PDF */
  page: number | null;
  /** Текст фрагмента */
  snippet: string;
}

export interface SiteAnswerDto {
  /** false — ответа в документах нет или консультант недоступен: предлагаем заявку */
  answered: boolean;
  answer: string;
  sources: SiteSourceDto[];
}

export const DocumentInput = z.object({
  title: z.string().trim().max(200, 'Название — не длиннее 200 символов').optional(),
  courseId: LeadInput.shape.courseId,
});
export type DocumentInput = z.infer<typeof DocumentInput>;

export interface DocumentDto {
  id: string;
  title: string;
  /** null — документ общий, не про один курс */
  courseName: string | null;
  createdAt: string;
  /** 0 — не проиндексирован, чат его не видит */
  chunks: number;
}

export interface UploadedDocumentDto {
  id: string;
  title: string;
  chunks: number;
  /** Почему документ не попал в поиск */
  warning?: string;
}
