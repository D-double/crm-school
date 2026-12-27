import { Injectable } from '@nestjs/common';
import { and, asc, eq, gt, lt, ne } from 'drizzle-orm';
import { fromLocal, groups, lessons, rooms, toLocal, type Db } from '@crm/db';
import { ROOM_GAP_MINUTES } from '@crm/shared';
import { InjectDb } from '../db/db.module';
import { timeZone } from '../env';

export interface RoomAvailability {
  name: string;
  capacity: number;
  /** Уроки, которые мешают занять аудиторию; пусто — свободна */
  lessons: Array<{ groupName: string; teacherId: string | null; startTime: string; endTime: string }>;
}

@Injectable()
export class RoomsService {
  constructor(@InjectDb() private readonly db: Db) {}

  /** Аудитории на время в часовом поясе центра. Перерыв до соседних уроков учитывается, как при создании урока. */
  async availability(date: string, startTime: string, endTime: string): Promise<RoomAvailability[]> {
    const tz = timeZone();
    const gap = ROOM_GAP_MINUTES * 60_000;
    const [all, busy] = await Promise.all([
      this.db.select().from(rooms).where(eq(rooms.isActive, true)).orderBy(asc(rooms.name)),
      this.db
        .select({
          roomId: lessons.roomId,
          groupName: groups.name,
          teacherId: groups.teacherId,
          startsAt: lessons.startsAt,
          endsAt: lessons.endsAt,
        })
        .from(lessons)
        .innerJoin(groups, eq(groups.id, lessons.groupId))
        .where(
          and(
            ne(lessons.status, 'cancelled'),
            lt(lessons.startsAt, new Date(fromLocal(date, endTime, tz).getTime() + gap)),
            gt(lessons.endsAt, new Date(fromLocal(date, startTime, tz).getTime() - gap)),
          ),
        )
        .orderBy(asc(lessons.startsAt)),
    ]);
    return all.map((room) => ({
      name: room.name,
      capacity: room.capacity,
      lessons: busy
        .filter((l) => l.roomId === room.id)
        .map((l) => ({
          groupName: l.groupName,
          teacherId: l.teacherId,
          startTime: toLocal(l.startsAt, tz).time,
          endTime: toLocal(l.endsAt, tz).time,
        })),
    }));
  }
}
