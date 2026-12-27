import { z } from 'zod';

/** Дни недели как в schedule_slots.weekday: 1 — понедельник, 7 — воскресенье. */
export const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'] as const;
export const weekdayLabel = (weekday: number) => WEEKDAYS[weekday - 1] ?? '?';

export const DEFAULT_TIMEZONE = 'Asia/Tashkent';
export const CURRENCY = 'сум';
/** Код ошибки 409, когда аудитория занята. */
export const ROOM_BUSY = 'ROOM_BUSY';

/** Перерыв между разными группами в одной аудитории. То же число — в ограничении базы lessons_room_gap. */
export const ROOM_GAP_MINUTES = 15;
/** Минимальная длина занятия. То же число — в CHECK таблиц schedule_slots и lessons. */
export const MIN_LESSON_MINUTES = 30;

export const GROUP_STATUS_LABELS = { planned: 'Набор', active: 'Идёт', finished: 'Завершена' } as const;
export type GroupStatus = keyof typeof GROUP_STATUS_LABELS;
export type LessonStatus = 'planned' | 'done' | 'cancelled';

// ---------- входные данные ----------
export const isoDate = (message: string) =>
  z.string({ error: message }).refine((v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  }, message);
const time = z.string({ error: 'Укажите время' }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Время в формате ЧЧ:ММ');
const name = (message: string) => z.string({ error: message }).trim().min(1, message).max(200, 'Слишком длинное название');
const intBetween = (min: number, max: number, message: string) =>
  z.number({ error: message }).int(message).min(min, message).max(max, message);

export const CourseInput = z.object({
  name: name('Введите название курса'),
  description: z.string().trim().max(5000).nullish(),
  level: z.string({ error: 'Укажите уровень' }).trim().min(1, 'Укажите уровень').max(100),
  priceMonth: z
    .union([z.string(), z.number()], { error: 'Укажите цену в месяц' })
    .transform((v) => String(v).trim())
    .pipe(z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Цена в месяц — число не меньше 0')),
  isActive: z.boolean().optional(),
});
export const CoursePatch = CourseInput.partial();

export const RoomInput = z.object({
  name: name('Введите название аудитории'),
  capacity: intBetween(1, 1000, 'Вместимость — целое число от 1 до 1000'),
  isActive: z.boolean().optional(),
});
export const RoomPatch = RoomInput.partial();

export const SlotInput = z
  .object({
    weekday: intBetween(1, 7, 'Выберите день недели'),
    startTime: time,
    endTime: time,
    roomId: z.uuid('Выберите аудиторию'),
  })
  .superRefine((s, ctx) => {
    const message = checkSlotTime(s.startTime, s.endTime);
    if (message) ctx.addIssue({ code: 'custom', message, path: ['endTime'] });
  });
export type SlotInput = z.infer<typeof SlotInput>;

export const SlotsInput = z
  .array(SlotInput, { error: 'Добавьте расписание' })
  .min(1, 'Добавьте хотя бы одно занятие в расписание')
  .max(14, 'Не больше 14 занятий в неделю')
  .refine(
    (slots) => !slots.some((a, i) => slots.slice(i + 1).some((b) => slotsOverlap(a, b))),
    'Занятия группы пересекаются по времени',
  );

const groupFields = {
  name: name('Введите название группы'),
  courseId: z.uuid('Выберите курс'),
  teacherId: z.uuid('Выберите преподавателя'),
  startDate: isoDate('Укажите дату начала'),
  endDate: isoDate('Укажите дату окончания'),
  maxStudents: intBetween(1, 1000, 'Максимум студентов — целое число от 1 до 1000'),
};
export const GroupInput = z.object({ ...groupFields, slots: SlotsInput }).superRefine((g, ctx) => {
  const message = checkGroupDates(g.startDate, g.endDate);
  if (message) ctx.addIssue({ code: 'custom', message, path: ['endDate'] });
});
export type GroupInput = z.infer<typeof GroupInput>;

export const GroupPatch = z
  .object({ ...groupFields, status: z.enum(['planned', 'active', 'finished'], { error: 'Неизвестный статус' }) })
  .partial();
export type GroupPatch = z.infer<typeof GroupPatch>;

/** Период отчёта: обе даты включительно, в часовом поясе центра. */
export const DatePeriod = z
  .object({ from: isoDate('Укажите начало периода'), to: isoDate('Укажите конец периода') })
  .refine((q) => q.to >= q.from, 'Конец периода раньше начала')
  .refine((q) => daysBetween(q.from, q.to) <= 731, 'Период — не больше двух лет');

/** Период запроса расписания, обе даты включительно, в часовом поясе центра. */
export const LessonsQuery = z
  .object({
    from: isoDate('Укажите начало периода (from)'),
    to: isoDate('Укажите конец периода (to)'),
    groupId: z.uuid('Неверная группа').optional(),
    roomId: z.uuid('Неверная аудитория').optional(),
  })
  .refine((q) => q.to >= q.from, 'Конец периода раньше начала')
  .refine((q) => daysBetween(q.from, q.to) <= 62, 'Период — не больше двух месяцев');
export type LessonsQuery = z.infer<typeof LessonsQuery>;

// ---------- правила ----------
const daysBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** Текст ошибки или null. */
export function checkGroupDates(startDate: string, endDate: string): string | null {
  if (endDate < startDate) return 'Дата окончания раньше даты начала';
  if (daysBetween(startDate, endDate) > 731) return 'Группа может длиться не больше двух лет';
  return null;
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Проверка начала и конца занятия (ЧЧ:ММ). Текст ошибки или null. */
export function checkSlotTime(startTime: string, endTime: string): string | null {
  const length = minutes(endTime) - minutes(startTime);
  if (length === 0) return 'Начало и конец занятия не могут совпадать';
  if (length < 0) return 'Конец занятия должен быть позже начала';
  if (length < MIN_LESSON_MINUTES) return `Занятие должно длиться минимум ${MIN_LESSON_MINUTES} минут`;
  return null;
}

type SlotTime = { weekday: number; startTime: string; endTime: string };

/**
 * Пересекаются ли занятия по дню и времени. 10:00–11:00 и 11:00–12:00 не пересекаются,
 * но с перерывом gap = 15 между ними уже не хватает времени.
 */
export function slotsOverlap(a: SlotTime, b: SlotTime, gap = 0): boolean {
  return (
    a.weekday === b.weekday &&
    minutes(a.startTime) < minutes(b.endTime) + gap &&
    minutes(b.startTime) < minutes(a.endTime) + gap
  );
}

// ---------- ответы API ----------
export interface CourseDto {
  id: string;
  name: string;
  description: string | null;
  level: string | null;
  priceMonth: string;
  isActive: boolean;
}

export interface RoomDto {
  id: string;
  name: string;
  capacity: number;
  isActive: boolean;
}

export interface SlotDto extends SlotInput {
  id: string;
  roomName: string;
}

export interface GroupDto {
  id: string;
  name: string;
  status: GroupStatus;
  courseId: string;
  courseName: string;
  courseLevel: string | null;
  teacherId: string | null;
  teacherName: string | null;
  startDate: string;
  endDate: string | null;
  maxStudents: number;
  /** Кто сейчас учится в группе */
  students: Array<{ id: string; fullName: string }>;
  slots: SlotDto[];
}

/** Урок. date, startTime, endTime — уже в часовом поясе центра. */
export interface LessonDto {
  id: string;
  groupId: string;
  groupName: string;
  courseName: string;
  teacherName: string | null;
  roomId: string;
  roomName: string;
  startsAt: string;
  endsAt: string;
  date: string;
  startTime: string;
  endTime: string;
  topic: string | null;
  status: LessonStatus;
}

export interface RoomConflict {
  roomName: string;
  groupName: string;
  /** Занятый урок */
  date: string;
  startTime: string;
  endTime: string;
}
