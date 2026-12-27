import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, isNull, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { addDays, attendance, fromLocal, groupStudents, groups, lessons, students, toLocal, waitUntil, type Db } from '@crm/db';
import {
  attendancePercent,
  countAttendance,
  isMissed,
  type AttendanceInput,
  type AttendanceReportDto,
  type AttendanceReportQuery,
  type LessonAttendanceDto,
  type LessonDto,
  type MyAttendanceDto,
} from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { InjectDb } from '../db/db.module';
import { timeZone } from '../env';
import { GroupsService } from '../groups/groups.service';
import { LessonsService } from '../lessons/lessons.service';
import { AbsenceNotifier } from '../telegram/absence-notifier';

@Injectable()
export class AttendanceService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly lessons: LessonsService,
    private readonly groups: GroupsService,
    private readonly absences: AbsenceNotifier,
  ) {}

  async forLesson(actor: AuthUser, lessonId: string): Promise<LessonAttendanceDto> {
    const lesson = await this.lessons.get(actor, lessonId); // чужой урок — 404
    const lockedReason = actor.role === 'manager' ? 'Менеджер может только смотреть посещаемость' : markingLock(lesson);
    return { lesson, lockedReason, students: await this.roster(lesson) };
  }

  /** Ставит или меняет отметки. На студента за урок — одна: повторная заменяет прежнюю. */
  async mark(actor: AuthUser, lessonId: string, marks: AttendanceInput['marks']): Promise<LessonAttendanceDto> {
    const lesson = await this.lessons.get(actor, lessonId);
    const lock = markingLock(lesson);
    if (lock) throw new ConflictException(lock);

    const allowed = new Set((await this.roster(lesson)).map((s) => s.id));
    if (marks.some((m) => !allowed.has(m.studentId))) {
      throw new BadRequestException('Студент не учился в этой группе в день урока');
    }

    const changed = await this.db
      .insert(attendance)
      .values(marks.map((m) => ({ ...m, lessonId, markedBy: actor.id })))
      .onConflictDoUpdate({
        target: [attendance.lessonId, attendance.studentId],
        set: { status: sql`excluded.status`, markedBy: actor.id, markedAt: sql`now()` },
        // Автора и время меняем, только если изменилась сама отметка
        setWhere: sql`${attendance.status} <> excluded.status`,
      })
      .returning({ studentId: attendance.studentId, status: attendance.status });
    // Вернулись только новые и изменённые отметки, поэтому повторное сохранение родителей не беспокоит.
    // Ответ преподавателю Telegram не ждёт; waitUntil не даёт Vercel остановить функцию раньше отправки
    waitUntil(
      this.absences.notify(
        lesson,
        changed.filter((c) => c.status === 'absent').map((c) => c.studentId),
      ),
    );
    return this.forLesson(actor, lessonId);
  }

  async mine(actor: AuthUser): Promise<MyAttendanceDto> {
    if (!actor.studentId) return { percent: null, counts: countAttendance([]), items: [] };
    return this.marksOf(actor.studentId);
  }

  /** Отметки одного студента за период. Преподаватель видит только отметки в своих группах. */
  forStudent(actor: AuthUser, studentId: string, { from, to }: AttendanceReportQuery): Promise<MyAttendanceDto> {
    const tz = timeZone();
    return this.marksOf(
      studentId,
      gte(lessons.startsAt, fromLocal(from, '00:00', tz)),
      lt(lessons.startsAt, fromLocal(addDays(to, 1), '00:00', tz)),
      actor.role === 'admin' || actor.role === 'manager' ? undefined : eq(groups.teacherId, actor.id),
    );
  }

  private async marksOf(studentId: string, ...conditions: Array<SQL | undefined>): Promise<MyAttendanceDto> {
    const rows = await this.db
      .select({
        lessonId: lessons.id,
        startsAt: lessons.startsAt,
        groupName: groups.name,
        status: attendance.status,
      })
      .from(attendance)
      .innerJoin(lessons, eq(lessons.id, attendance.lessonId))
      .innerJoin(groups, eq(groups.id, lessons.groupId))
      .where(and(eq(attendance.studentId, studentId), ne(lessons.status, 'cancelled'), ...conditions))
      .orderBy(desc(lessons.startsAt));
    const counts = countAttendance(rows.map((r) => r.status));
    return {
      percent: attendancePercent(counts),
      counts,
      items: rows.map(({ startsAt, ...r }) => ({ ...r, ...localStart(startsAt) })),
    };
  }

  async report(actor: AuthUser, groupId: string, { from, to }: AttendanceReportQuery): Promise<AttendanceReportDto> {
    const group = await this.groups.get(actor, groupId);
    const tz = timeZone();
    const inPeriod = and(
      eq(lessons.groupId, groupId),
      ne(lessons.status, 'cancelled'),
      gte(lessons.startsAt, fromLocal(from, '00:00', tz)),
      lt(lessons.startsAt, fromLocal(addDays(to, 1), '00:00', tz)),
    );
    const [lessonsHeld, rows] = await Promise.all([
      this.db.$count(lessons, and(inPeriod, lte(lessons.startsAt, new Date()))),
      this.db
        .select({
          lessonId: lessons.id,
          startsAt: lessons.startsAt,
          studentId: students.id,
          fullName: students.fullName,
          status: attendance.status,
        })
        .from(attendance)
        .innerJoin(lessons, eq(lessons.id, attendance.lessonId))
        .innerJoin(students, eq(students.id, attendance.studentId))
        .where(inPeriod)
        .orderBy(desc(lessons.startsAt), asc(students.fullName)),
    ]);

    // Нынешние студенты видны и без отметок, ушедшие — если отметки за период есть
    const names = new Map(group.students.map((s) => [s.id, s.fullName]));
    for (const r of rows) names.set(r.studentId, r.fullName);
    return {
      groupId,
      groupName: group.name,
      from,
      to,
      lessonsHeld,
      lessonsMarked: new Set(rows.map((r) => r.lessonId)).size,
      percent: attendancePercent(countAttendance(rows.map((r) => r.status))),
      students: [...names]
        .map(([id, fullName]) => {
          const counts = countAttendance(rows.filter((r) => r.studentId === id).map((r) => r.status));
          return { id, fullName, counts, percent: attendancePercent(counts) };
        })
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru')),
      absences: rows.filter((r) => isMissed(r.status)).map(({ startsAt, ...r }) => ({ ...r, ...localStart(startsAt) })),
    };
  }

  /** Кто учился в группе в день урока, плюс те, у кого отметка уже есть. */
  private roster(lesson: LessonDto): Promise<LessonAttendanceDto['students']> {
    return this.db
      .select({ id: students.id, fullName: students.fullName, status: attendance.status })
      .from(groupStudents)
      .innerJoin(students, eq(students.id, groupStudents.studentId))
      .leftJoin(attendance, and(eq(attendance.studentId, students.id), eq(attendance.lessonId, lesson.id)))
      .where(
        and(
          eq(groupStudents.groupId, lesson.groupId),
          or(
            sql`${attendance.id} is not null`,
            and(
              lte(groupStudents.joinedAt, lesson.date),
              or(isNull(groupStudents.leftAt), gte(groupStudents.leftAt, lesson.date)),
            ),
          ),
        ),
      )
      .orderBy(asc(students.fullName));
  }
}

const localStart = (startsAt: Date) => {
  const { date, time } = toLocal(startsAt, timeZone());
  return { date, startTime: time };
};

function markingLock(lesson: LessonDto): string | null {
  if (lesson.status === 'cancelled') return 'Урок отменён, отмечать посещаемость не нужно';
  if (new Date(lesson.startsAt) > new Date()) return 'Урок ещё не начался. Отметить посещаемость можно с его начала';
  return null;
}
