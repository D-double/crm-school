import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gte, lt, sql, type SQL } from 'drizzle-orm';
import { addDays, courses, fromLocal, groups, lessons, rooms, toLocal, users, type Db } from '@crm/db';
import type { LessonDto, LessonsQuery } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { InjectDb } from '../db/db.module';
import { timeZone } from '../env';

/** Какие уроки видит пользователь. Неизвестная роль не видит ничего. */
function lessonScope(actor: AuthUser): SQL | undefined {
  switch (actor.role) {
    case 'admin':
    case 'manager':
      return undefined;
    case 'teacher':
      return eq(groups.teacherId, actor.id);
    case 'student':
      if (!actor.studentId) return sql`false`;
      // Только уроки своих групп и только за время учёбы в группе
      return sql`exists (
        select 1 from group_students gs
        where gs.group_id = ${lessons.groupId} and gs.student_id = ${actor.studentId}
          and (${lessons.startsAt} at time zone ${timeZone()})::date >= gs.joined_at
          and (gs.left_at is null or (${lessons.startsAt} at time zone ${timeZone()})::date <= gs.left_at))`;
    default:
      return sql`false`;
  }
}

@Injectable()
export class LessonsService {
  constructor(@InjectDb() private readonly db: Db) {}

  list(actor: AuthUser, q: LessonsQuery): Promise<LessonDto[]> {
    const tz = timeZone();
    return this.find(
      actor,
      gte(lessons.startsAt, fromLocal(q.from, '00:00', tz)),
      lt(lessons.startsAt, fromLocal(addDays(q.to, 1), '00:00', tz)),
      q.groupId ? eq(lessons.groupId, q.groupId) : undefined,
      q.roomId ? eq(lessons.roomId, q.roomId) : undefined,
    );
  }

  /** Чужой урок — 404, как и несуществующий. */
  async get(actor: AuthUser, id: string): Promise<LessonDto> {
    const [lesson] = await this.find(actor, eq(lessons.id, id));
    if (!lesson) throw new NotFoundException('Урок не найден');
    return lesson;
  }

  private async find(actor: AuthUser, ...conditions: Array<SQL | undefined>): Promise<LessonDto[]> {
    const tz = timeZone();
    const rows = await this.db
      .select({
        id: lessons.id,
        groupId: lessons.groupId,
        groupName: groups.name,
        courseName: courses.name,
        teacherName: users.fullName,
        roomId: lessons.roomId,
        roomName: rooms.name,
        startsAt: lessons.startsAt,
        endsAt: lessons.endsAt,
        topic: lessons.topic,
        status: lessons.status,
      })
      .from(lessons)
      .innerJoin(groups, eq(groups.id, lessons.groupId))
      .innerJoin(courses, eq(courses.id, groups.courseId))
      .innerJoin(rooms, eq(rooms.id, lessons.roomId))
      .leftJoin(users, eq(users.id, groups.teacherId))
      .where(and(lessonScope(actor), ...conditions))
      .orderBy(asc(lessons.startsAt), asc(rooms.name));

    return rows.map((r) => {
      const start = toLocal(r.startsAt, tz);
      return {
        ...r,
        startsAt: r.startsAt.toISOString(),
        endsAt: r.endsAt.toISOString(),
        date: start.date,
        startTime: start.time,
        endTime: toLocal(r.endsAt, tz).time,
      };
    });
  }
}
