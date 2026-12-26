import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull, lt, ne, notExists, or, sql, type SQL } from 'drizzle-orm';
import {
  attendance,
  courses,
  groupStudents,
  groups,
  lessons,
  planLessons,
  rooms,
  scheduleSlots,
  students,
  toLocal,
  users,
  type Db,
  type PlannedLesson,
} from '@crm/db';
import {
  ROOM_BUSY,
  ROOM_GAP_MINUTES,
  checkGroupDates,
  weekdayLabel,
  type GroupDto,
  type GroupInput,
  type GroupPatch,
  type RoomConflict,
  type SlotInput,
} from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { InjectDb } from '../db/db.module';
import { timeZone } from '../env';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type GroupRow = typeof groups.$inferSelect;

/** Ключ блокировки: изменения расписания идут строго по одному. */
const SCHEDULE_LOCK = 727001;
const ROOM_GAP_MS = ROOM_GAP_MINUTES * 60_000;

/** Какие группы видит пользователь. Неизвестная роль не видит ничего. */
function groupScope(actor: AuthUser): SQL | undefined {
  if (actor.role === 'admin' || actor.role === 'manager') return undefined;
  if (actor.role === 'teacher') return eq(groups.teacherId, actor.id);
  return sql`false`;
}

@Injectable()
export class GroupsService {
  constructor(@InjectDb() private readonly db: Db) {}

  list(actor: AuthUser): Promise<GroupDto[]> {
    return this.find(actor);
  }

  async get(actor: AuthUser, id: string): Promise<GroupDto> {
    const [group] = await this.find(actor, id);
    if (!group) throw new NotFoundException('Группа не найдена'); // чужая группа — тоже 404
    return group;
  }

  async create(actor: AuthUser, input: GroupInput) {
    const { slots, ...data } = input;
    const { id, lessonsCreated } = await this.changeSchedule(async (tx) => {
      await this.checkRefs(tx, data, slots);
      const today = toLocal(new Date(), timeZone()).date;
      const [group] = await tx
        .insert(groups)
        .values({ ...data, status: data.startDate > today ? 'planned' : 'active' })
        .returning();
      await tx.insert(scheduleSlots).values(slots.map((s) => ({ ...s, groupId: group.id })));
      return { id: group.id, lessonsCreated: await this.addLessons(tx, group) };
    });
    return { ...(await this.get(actor, id)), lessonsCreated };
  }

  /** Меняет группу. Если сдвинулись даты или группа завершена — пересобирает будущие уроки. */
  async update(actor: AuthUser, id: string, patch: GroupPatch) {
    await this.changeSchedule(async (tx) => {
      const before = await this.lockGroup(tx, id);
      if (Object.keys(patch).length === 0) return;
      const datesError = checkGroupDates(patch.startDate ?? before.startDate, patch.endDate ?? before.endDate ?? '9999');
      if ((patch.startDate || patch.endDate) && datesError) throw new BadRequestException(datesError);
      await this.checkRefs(tx, patch, []);

      const [after] = await tx.update(groups).set(patch).where(eq(groups.id, id)).returning();
      const changed =
        after.startDate !== before.startDate || after.endDate !== before.endDate || after.status !== before.status;
      if (changed) await this.rebuildFutureLessons(tx, after);
    });
    return this.get(actor, id);
  }

  /** Новый шаблон: прошедшие уроки остаются, будущие запланированные создаются заново. */
  async setSlots(actor: AuthUser, id: string, slots: SlotInput[]) {
    const lessonsCreated = await this.changeSchedule(async (tx) => {
      const group = await this.lockGroup(tx, id);
      await this.checkRefs(tx, {}, slots);
      await tx.delete(scheduleSlots).where(eq(scheduleSlots.groupId, id));
      await tx.insert(scheduleSlots).values(slots.map((s) => ({ ...s, groupId: id })));
      return this.rebuildFutureLessons(tx, group);
    });
    return { ...(await this.get(actor, id)), lessonsCreated };
  }

  /** Создаёт недостающие уроки по шаблону. Повторный запуск ничего не дублирует. */
  async generate(id: string): Promise<{ lessonsCreated: number }> {
    return this.changeSchedule(async (tx) => {
      const group = await this.lockGroup(tx, id);
      return { lessonsCreated: await this.addLessons(tx, group) };
    });
  }

  // ---------- уроки ----------

  private changeSchedule<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      // Иначе два одновременных запроса не увидят уроки друг друга и ошибку поймает только база
      await tx.execute(sql`select pg_advisory_xact_lock(${SCHEDULE_LOCK})`);
      return work(tx);
    });
  }

  private async rebuildFutureLessons(tx: Tx, group: GroupRow): Promise<number> {
    await tx.delete(lessons).where(
      and(
        eq(lessons.groupId, group.id),
        eq(lessons.status, 'planned'),
        gt(lessons.startsAt, new Date()),
        notExists(tx.select({ x: sql`1` }).from(attendance).where(eq(attendance.lessonId, lessons.id))),
      ),
    );
    return this.addLessons(tx, group);
  }

  private async addLessons(tx: Tx, group: GroupRow): Promise<number> {
    if (group.status === 'finished') return 0;
    if (!group.endDate) throw new BadRequestException('Укажите дату окончания группы, чтобы создать уроки');

    const slots = await tx.select().from(scheduleSlots).where(eq(scheduleSlots.groupId, group.id));
    const own = await tx.select({ startsAt: lessons.startsAt }).from(lessons).where(eq(lessons.groupId, group.id));
    const existing = new Set(own.map((l) => l.startsAt.getTime()));
    const now = new Date();
    // У группы с историей прошлое не дописываем: шаблон мог измениться
    const planned = planLessons(group.startDate, group.endDate, slots, timeZone()).filter(
      (l) => !existing.has(l.startsAt.getTime()) && (existing.size === 0 || l.startsAt > now),
    );
    if (planned.length === 0) return 0;

    const { conflicts, gapOnly } = await this.findConflicts(tx, group.id, planned);
    if (conflicts.length > 0) throw roomBusy(conflicts, gapOnly);

    await tx.insert(lessons).values(planned.map((l) => ({ ...l, groupId: group.id })));
    return planned.length;
  }

  /**
   * Уже стоящие уроки, которые мешают новым в той же аудитории: пересекаются по времени
   * или стоят ближе 15 минут, если это другая группа. gapOnly — не хватает только перерыва.
   */
  private async findConflicts(
    tx: Tx,
    groupId: string,
    planned: PlannedLesson[],
  ): Promise<{ conflicts: RoomConflict[]; gapOnly: boolean }> {
    const from = new Date(planned[0].startsAt.getTime() - ROOM_GAP_MS);
    const to = new Date(Math.max(...planned.map((l) => l.endsAt.getTime())) + ROOM_GAP_MS);
    const busy = await tx
      .select({
        roomId: lessons.roomId,
        groupId: lessons.groupId,
        startsAt: lessons.startsAt,
        endsAt: lessons.endsAt,
        roomName: rooms.name,
        groupName: groups.name,
      })
      .from(lessons)
      .innerJoin(rooms, eq(rooms.id, lessons.roomId))
      .innerJoin(groups, eq(groups.id, lessons.groupId))
      .where(
        and(
          inArray(lessons.roomId, [...new Set(planned.map((l) => l.roomId))]),
          ne(lessons.status, 'cancelled'),
          lt(lessons.startsAt, to),
          gt(lessons.endsAt, from),
        ),
      )
      .orderBy(asc(lessons.startsAt));

    const clashes = (b: (typeof busy)[number], gap: number) =>
      planned.some(
        (p) =>
          p.roomId === b.roomId &&
          p.startsAt.getTime() < b.endsAt.getTime() + gap &&
          b.startsAt.getTime() < p.endsAt.getTime() + gap,
      );
    // Перерыв нужен только между разными группами: своя группа может заниматься подряд
    const found = busy.filter((b) => clashes(b, b.groupId === groupId ? 0 : ROOM_GAP_MS));

    return {
      gapOnly: !found.some((b) => clashes(b, 0)),
      conflicts: found.map((b) => {
        const start = toLocal(b.startsAt, timeZone());
        return {
          roomName: b.roomName,
          groupName: b.groupName,
          date: start.date,
          startTime: start.time,
          endTime: toLocal(b.endsAt, timeZone()).time,
        };
      }),
    };
  }

  // ---------- чтение и проверки ----------

  private async lockGroup(tx: Tx, id: string): Promise<GroupRow> {
    const [group] = await tx.select().from(groups).where(eq(groups.id, id)).for('update');
    if (!group) throw new NotFoundException('Группа не найдена');
    return group;
  }

  private async checkRefs(tx: Tx, data: { courseId?: string; teacherId?: string }, slots: SlotInput[]) {
    if (data.courseId) {
      const [course] = await tx
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, data.courseId), eq(courses.isActive, true)));
      if (!course) throw new BadRequestException('Курс не найден или закрыт');
    }
    if (data.teacherId) {
      const [teacher] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, data.teacherId), eq(users.role, 'teacher'), eq(users.isActive, true)));
      if (!teacher) throw new BadRequestException('Преподаватель не найден');
    }
    const roomIds = [...new Set(slots.map((s) => s.roomId))];
    if (roomIds.length > 0) {
      const found = await tx
        .select({ id: rooms.id })
        .from(rooms)
        .where(and(inArray(rooms.id, roomIds), eq(rooms.isActive, true)));
      if (found.length !== roomIds.length) throw new BadRequestException('Аудитория не найдена или закрыта');
    }
  }

  private async find(actor: AuthUser, id?: string): Promise<GroupDto[]> {
    const rows = await this.db
      .select({
        id: groups.id,
        name: groups.name,
        status: groups.status,
        courseId: groups.courseId,
        courseName: courses.name,
        courseLevel: courses.level,
        teacherId: groups.teacherId,
        teacherName: users.fullName,
        startDate: groups.startDate,
        endDate: groups.endDate,
        maxStudents: groups.maxStudents,
      })
      .from(groups)
      .innerJoin(courses, eq(courses.id, groups.courseId))
      .leftJoin(users, eq(users.id, groups.teacherId))
      .where(and(groupScope(actor), id ? eq(groups.id, id) : undefined))
      .orderBy(asc(groups.name));
    if (rows.length === 0) return [];

    const ids = rows.map((r) => r.id);
    const today = toLocal(new Date(), timeZone()).date;
    const members = await this.db
      .select({ groupId: groupStudents.groupId, id: students.id, fullName: students.fullName })
      .from(groupStudents)
      .innerJoin(students, eq(students.id, groupStudents.studentId))
      .where(
        and(inArray(groupStudents.groupId, ids), or(isNull(groupStudents.leftAt), gt(groupStudents.leftAt, today))),
      )
      .orderBy(asc(students.fullName));

    const slots = await this.db
      .select({
        id: scheduleSlots.id,
        groupId: scheduleSlots.groupId,
        weekday: scheduleSlots.weekday,
        startTime: scheduleSlots.startTime,
        endTime: scheduleSlots.endTime,
        roomId: scheduleSlots.roomId,
        roomName: rooms.name,
      })
      .from(scheduleSlots)
      .innerJoin(rooms, eq(rooms.id, scheduleSlots.roomId))
      .where(inArray(scheduleSlots.groupId, ids))
      .orderBy(asc(scheduleSlots.weekday), asc(scheduleSlots.startTime));

    return rows.map((r) => ({
      ...r,
      students: members.filter((m) => m.groupId === r.id).map(({ id, fullName }) => ({ id, fullName })),
      slots: slots
        .filter((s) => s.groupId === r.id)
        .map(({ groupId: _, ...s }) => ({ ...s, startTime: s.startTime.slice(0, 5), endTime: s.endTime.slice(0, 5) })),
    }));
  }
}

function roomBusy(conflicts: RoomConflict[], gapOnly: boolean): ConflictException {
  const c = conflicts[0];
  const [, month, day] = c.date.split('-');
  const weekday = weekdayLabel(new Date(`${c.date}T00:00:00Z`).getUTCDay() || 7);
  const reason = gapOnly ? ` Между группами нужен перерыв не меньше ${ROOM_GAP_MINUTES} минут.` : '';
  const more = conflicts.length > 1 ? ` Всего пересечений: ${conflicts.length}.` : '';
  return new ConflictException({
    message: `Аудитория занята: ${c.roomName}, ${weekday} ${day}.${month} ${c.startTime}–${c.endTime}, группа «${c.groupName}».${reason}${more}`,
    code: ROOM_BUSY,
    conflicts,
  });
}
