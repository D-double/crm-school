import { z } from 'zod';
import { DatePeriod } from './schedule';
import type { LessonDto } from './schedule';

export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: 'Был',
  absent: 'Не был',
  late: 'Опоздал',
  excused: 'Уважительная',
};

export type AttendanceCounts = Record<AttendanceStatus, number>;

export function countAttendance(statuses: AttendanceStatus[]): AttendanceCounts {
  const counts: AttendanceCounts = { present: 0, absent: 0, late: 0, excused: 0 };
  for (const s of statuses) counts[s]++;
  return counts;
}

/**
 * Посещаемость, %: (был + опоздал) / все отмеченные уроки.
 * Пропуск по уважительной причине — тоже пропуск. Уроки без отметки не считаются.
 * null — отметок ещё нет.
 */
export function attendancePercent(c: AttendanceCounts): number | null {
  const total = c.present + c.late + c.absent + c.excused;
  return total === 0 ? null : Math.round(((c.present + c.late) / total) * 100);
}

export const isMissed = (s: AttendanceStatus) => s === 'absent' || s === 'excused';

export const AttendanceInput = z.object({
  marks: z
    .array(
      z.object({
        studentId: z.uuid('Неверный студент'),
        status: z.enum(ATTENDANCE_STATUSES, { error: 'Неизвестная отметка' }),
      }),
      { error: 'Отметьте студентов' },
    )
    .min(1, 'Отметьте хотя бы одного студента')
    .max(1000, 'Слишком много отметок')
    .refine((m) => new Set(m.map((x) => x.studentId)).size === m.length, 'Студент отмечен дважды'),
});
export type AttendanceInput = z.infer<typeof AttendanceInput>;

export const AttendanceReportQuery = DatePeriod;
export type AttendanceReportQuery = z.infer<typeof AttendanceReportQuery>;

export interface LessonAttendanceDto {
  lesson: LessonDto;
  /** null — отмечать можно; иначе причина, почему нельзя */
  lockedReason: string | null;
  students: Array<{ id: string; fullName: string; status: AttendanceStatus | null }>;
}

export interface MyAttendanceDto {
  percent: number | null;
  counts: AttendanceCounts;
  items: Array<{ lessonId: string; date: string; startTime: string; groupName: string; status: AttendanceStatus }>;
}

export interface AttendanceReportDto {
  groupId: string;
  groupName: string;
  from: string;
  to: string;
  /** Прошедшие неотменённые уроки за период и сколько из них с отметками */
  lessonsHeld: number;
  lessonsMarked: number;
  percent: number | null;
  students: Array<{ id: string; fullName: string; counts: AttendanceCounts; percent: number | null }>;
  absences: Array<{
    lessonId: string;
    date: string;
    startTime: string;
    studentId: string;
    fullName: string;
    status: AttendanceStatus;
  }>;
}
