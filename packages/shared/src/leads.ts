import { z } from 'zod';

/** Этапы воронки по порядку. */
export const LEAD_STATUSES = ['new', 'contacted', 'trial', 'paid'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'Новый',
  contacted: 'Связались',
  trial: 'Пробный урок',
  paid: 'Оплатил',
};
/** Подсказки для поля «Источник»; можно ввести и свой. */
export const LEAD_SOURCES = ['Сайт', 'Чат на сайте', 'Instagram', 'Telegram', 'Рекомендация', 'Звонок'];
export const MIN_PASSWORD_LENGTH = 8;

const optionalText = (max: number, message: string) =>
  z
    .string({ error: message })
    .trim()
    .max(max, message)
    .transform((v) => v || null)
    .nullable()
    .optional();
/** Пустая строка из <select> означает «не выбрано». */
const optionalId = (message: string) =>
  z.union([z.literal('').transform(() => null), z.uuid()], { error: message }).nullable().optional();

const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const isLocalDateTime = (v: string) => {
  const d = new Date(`${v}:00Z`);
  return LOCAL_DATE_TIME.test(v) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};

export const LeadInput = z.object({
  fullName: z.string({ error: 'Введите имя' }).trim().min(1, 'Введите имя').max(200, 'Слишком длинное имя'),
  phone: z
    .string({ error: 'Введите телефон' })
    .trim()
    .regex(/^\+?[\d\s()-]{7,24}$/, 'Введите телефон в формате +998 90 123-45-67'),
  source: optionalText(100, 'Источник — не длиннее 100 символов'),
  courseId: optionalId('Неверный курс'),
  managerId: optionalId('Неверный менеджер'),
  /** ГГГГ-ММ-ДДTЧЧ:ММ в часовом поясе центра */
  trialLessonAt: z
    .union([z.literal('').transform(() => null), z.string().refine(isLocalDateTime, 'Неверная дата пробного урока')], {
      error: 'Неверная дата пробного урока',
    })
    .nullable()
    .optional(),
  comment: optionalText(5000, 'Комментарий слишком длинный'),
});
export type LeadInput = z.infer<typeof LeadInput>;
export const LeadPatch = LeadInput.partial();
export type LeadPatch = z.infer<typeof LeadPatch>;

export const LeadStatusInput = z.object({ status: z.enum(LEAD_STATUSES, { error: 'Неизвестный этап' }) });
export const LeadsQuery = z.object({ managerId: z.uuid('Неверный менеджер').optional() });

export const ConvertLeadInput = z.object({
  groupId: z.uuid('Выберите группу'),
  email: z
    .string({ error: 'Введите email' })
    .trim()
    .toLowerCase()
    .max(200, 'Слишком длинный email')
    .pipe(z.email('Введите корректный email')),
  password: z
    .string({ error: 'Введите пароль' })
    .min(MIN_PASSWORD_LENGTH, `Пароль — не короче ${MIN_PASSWORD_LENGTH} символов`)
    .max(200, 'Слишком длинный пароль'),
});
export type ConvertLeadInput = z.infer<typeof ConvertLeadInput>;

export interface LeadDto {
  id: string;
  fullName: string;
  phone: string | null;
  source: string | null;
  courseId: string | null;
  courseName: string | null;
  managerId: string | null;
  managerName: string | null;
  status: LeadStatus;
  /** ГГГГ-ММ-ДДTЧЧ:ММ в часовом поясе центра */
  trialLessonAt: string | null;
  comment: string | null;
  createdAt: string;
  /** Заполнено, если лид уже стал студентом */
  studentId: string | null;
}

export interface LeadHistoryDto {
  id: string;
  fromStatus: LeadStatus | null;
  toStatus: LeadStatus;
  changedBy: string | null;
  /** ГГГГ-ММ-ДДTЧЧ:ММ в часовом поясе центра */
  changedAt: string;
}

export interface ConvertedLeadDto {
  studentId: string;
  email: string;
  groupName: string;
}
