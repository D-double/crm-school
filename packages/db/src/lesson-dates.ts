/**
 * Даты уроков по шаблону расписания. Время в шаблоне — местное (часовой пояс центра),
 * в базе — timestamptz. Используют API (создание групп) и сид.
 */
export interface SlotTemplate {
  weekday: number; // 1 — понедельник … 7 — воскресенье
  startTime: string; // ЧЧ:ММ или ЧЧ:ММ:СС
  endTime: string;
  roomId: string;
}

export interface PlannedLesson {
  roomId: string;
  startsAt: Date;
  endsAt: Date;
}

const DAY = 86_400_000;

function parts(at: Date, timeZone: string): { date: string; time: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
}

/** Момент времени → местные дата и время ЧЧ:ММ. */
export function toLocal(at: Date, timeZone: string): { date: string; time: string } {
  const p = parts(at, timeZone);
  return { date: p.date, time: p.time.slice(0, 5) };
}

/** Местные дата и время → момент времени. */
export function fromLocal(date: string, time: string, timeZone: string): Date {
  const wall = Date.parse(`${date}T${time.length === 5 ? `${time}:00` : time}Z`);
  const offset = (at: number) => {
    const p = parts(new Date(at), timeZone);
    return Date.parse(`${p.date}T${p.time}Z`) - at;
  };
  const guess = wall - offset(wall);
  return new Date(wall - offset(guess)); // второе уточнение нужно около перевода часов
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** Все уроки от startDate до endDate включительно, по возрастанию времени. */
export function planLessons(
  startDate: string,
  endDate: string,
  slots: SlotTemplate[],
  timeZone: string,
): PlannedLesson[] {
  const result: PlannedLesson[] = [];
  for (let date = startDate; date <= endDate; date = addDays(date, 1)) {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
    for (const slot of slots) {
      if (slot.weekday !== weekday) continue;
      result.push({
        roomId: slot.roomId,
        startsAt: fromLocal(date, slot.startTime, timeZone),
        endsAt: fromLocal(date, slot.endTime, timeZone),
      });
    }
  }
  return result.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}
