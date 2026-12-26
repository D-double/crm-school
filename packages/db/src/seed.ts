/**
 * Сид демо-данных. Все люди вымышленные.
 * Пароли берутся только из .env (DEMO_*_PASSWORD), в коде их нет.
 * Повторный запуск безопасен: пользователи обновляются по email.
 */
import './env';
import { eq } from 'drizzle-orm';
import { createDb, type Db } from './client';
import { planLessons } from './lesson-dates';
import { hashPassword } from './password';
import { courses, groupStudents, groups, lessons, rooms, scheduleSlots, students, users } from './schema';

type Role = 'admin' | 'manager' | 'teacher' | 'student';

const DEMO_USERS: Array<{ email: string; fullName: string; phone: string; role: Role; birthDate?: string }> = [
  { email: 'admin@school.demo', fullName: 'Алиса Демидова', phone: '+998 90 000-00-01', role: 'admin' },
  { email: 'manager@school.demo', fullName: 'Марат Вымыслов', phone: '+998 90 000-00-02', role: 'manager' },
  { email: 'teacher1@school.demo', fullName: 'Тимур Примеров', phone: '+998 90 000-00-03', role: 'teacher' },
  { email: 'teacher2@school.demo', fullName: 'Ольга Тестова', phone: '+998 90 000-00-04', role: 'teacher' },
  { email: 'student1@school.demo', fullName: 'Иван Образцов', phone: '+998 90 000-00-11', role: 'student', birthDate: '2008-03-14' },
  { email: 'student2@school.demo', fullName: 'Дильноза Учебная', phone: '+998 90 000-00-12', role: 'student', birthDate: '2009-07-02' },
  { email: 'student3@school.demo', fullName: 'Пётр Шаблонов', phone: '+998 90 000-00-13', role: 'student', birthDate: '2007-11-20' },
  { email: 'student4@school.demo', fullName: 'Камила Демонстрова', phone: '+998 90 000-00-14', role: 'student', birthDate: '2010-01-09' },
  { email: 'student5@school.demo', fullName: 'Рустам Макетов', phone: '+998 90 000-00-15', role: 'student', birthDate: '2008-09-30' },
];

const PASSWORD_ENV: Record<Role, string> = {
  admin: 'DEMO_ADMIN_PASSWORD',
  manager: 'DEMO_MANAGER_PASSWORD',
  teacher: 'DEMO_TEACHER_PASSWORD',
  student: 'DEMO_STUDENT_PASSWORD',
};

function passwordFor(role: Role): string {
  const value = process.env[PASSWORD_ENV[role]];
  if (!value || value.length < 8) {
    throw new Error(`Задайте ${PASSWORD_ENV[role]} в .env (не короче 8 символов)`);
  }
  return value;
}

const DEMO_COURSES = [
  { name: 'Python для начинающих', level: 'Начальный', priceMonth: '900000', description: 'Основы программирования на Python.' },
  { name: 'Веб-разработка', level: 'Средний', priceMonth: '1200000', description: 'HTML, CSS и JavaScript на практике.' },
  { name: 'Разговорный английский', level: 'B1', priceMonth: '700000', description: 'Живая речь в небольших группах.' },
];

const DEMO_ROOMS = [
  { name: '101', capacity: 12 },
  { name: '102', capacity: 10 },
  { name: '201', capacity: 16 },
];

const DEMO_PERIOD = { startDate: '2026-12-07', endDate: '2027-05-30' };

/** Слот: день недели (1 — пн), начало, конец, аудитория. Студенты — номера из email. */
const DEMO_GROUPS: Array<{
  name: string;
  course: string;
  teacher: string;
  maxStudents: number;
  slots: Array<[number, string, string, string]>;
  students: number[];
}> = [
  {
    name: 'Python-1',
    course: 'Python для начинающих',
    teacher: 'teacher1@school.demo',
    maxStudents: 12,
    slots: [[1, '10:00', '11:30', '101'], [3, '10:00', '11:30', '101']],
    students: [1, 2],
  },
  {
    name: 'Python-2',
    course: 'Python для начинающих',
    teacher: 'teacher1@school.demo',
    maxStudents: 10,
    slots: [[2, '18:00', '19:30', '101'], [4, '18:00', '19:30', '101']],
    students: [3],
  },
  {
    name: 'Web-1',
    course: 'Веб-разработка',
    teacher: 'teacher2@school.demo',
    maxStudents: 10,
    slots: [[1, '16:00', '18:00', '102'], [5, '16:00', '18:00', '102']],
    students: [2, 4],
  },
  {
    name: 'English-1',
    course: 'Разговорный английский',
    teacher: 'teacher2@school.demo',
    maxStudents: 14,
    slots: [[2, '10:00', '11:00', '201'], [6, '11:00', '12:30', '201']],
    students: [1, 5],
  },
];

/** Курсы, аудитории, группы с уроками. Уже существующие записи не меняются. */
async function seedSchedule(db: Db): Promise<number> {
  const timeZone = process.env.APP_TIMEZONE || 'Asia/Tashkent';
  for (const c of DEMO_COURSES) {
    const found = await db.select({ id: courses.id }).from(courses).where(eq(courses.name, c.name));
    if (found.length === 0) await db.insert(courses).values(c);
  }
  await db.insert(rooms).values(DEMO_ROOMS).onConflictDoNothing({ target: rooms.name });

  const courseIds = new Map((await db.select().from(courses)).map((c) => [c.name, c.id]));
  const roomIds = new Map((await db.select().from(rooms)).map((r) => [r.name, r.id]));
  const userIds = new Map((await db.select({ id: users.id, email: users.email }).from(users)).map((u) => [u.email, u.id]));
  const studentIds = new Map((await db.select().from(students)).map((s) => [s.userId, s.id]));

  let created = 0;
  for (const g of DEMO_GROUPS) {
    const found = await db.select({ id: groups.id }).from(groups).where(eq(groups.name, g.name));
    if (found.length > 0) continue;
    await db.transaction(async (tx) => {
      const [group] = await tx
        .insert(groups)
        .values({
          name: g.name,
          courseId: courseIds.get(g.course)!,
          teacherId: userIds.get(g.teacher)!,
          maxStudents: g.maxStudents,
          status: 'active',
          ...DEMO_PERIOD,
        })
        .returning({ id: groups.id });
      const slots = g.slots.map(([weekday, startTime, endTime, room]) => ({
        weekday,
        startTime,
        endTime,
        roomId: roomIds.get(room)!,
      }));
      await tx.insert(scheduleSlots).values(slots.map((s) => ({ ...s, groupId: group.id })));
      const planned = planLessons(DEMO_PERIOD.startDate, DEMO_PERIOD.endDate, slots, timeZone);
      await tx.insert(lessons).values(planned.map((l) => ({ ...l, groupId: group.id })));
      await tx.insert(groupStudents).values(
        g.students.map((n) => ({
          groupId: group.id,
          studentId: studentIds.get(userIds.get(`student${n}@school.demo`)!)!,
          joinedAt: DEMO_PERIOD.startDate,
        })),
      );
    });
    created++;
  }
  return created;
}

async function main() {
  const { db, pool } = createDb(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL, 1);

  // Хешируем один раз на роль
  const hashes = {} as Record<Role, string>;
  for (const role of Object.keys(PASSWORD_ENV) as Role[]) hashes[role] = await hashPassword(passwordFor(role));

  for (const u of DEMO_USERS) {
    const [row] = await db
      .insert(users)
      .values({ email: u.email, fullName: u.fullName, phone: u.phone, role: u.role, passwordHash: hashes[u.role] })
      .onConflictDoUpdate({
        target: users.email,
        set: { fullName: u.fullName, phone: u.phone, role: u.role, passwordHash: hashes[u.role], isActive: true },
      })
      .returning({ id: users.id });

    if (u.role === 'student') {
      const existing = await db.select({ id: students.id }).from(students).where(eq(students.userId, row.id));
      if (existing.length === 0) {
        await db.insert(students).values({
          userId: row.id,
          fullName: u.fullName,
          phone: u.phone,
          birthDate: u.birthDate,
          status: 'active',
        });
      }
    }
  }

  const createdGroups = await seedSchedule(db);

  await pool.end();
  console.log(`Сид выполнен: ${DEMO_USERS.length} демо-пользователей (1 админ, 1 менеджер, 2 преподавателя, 5 студентов)`);
  console.log(`Расписание: ${DEMO_COURSES.length} курса, ${DEMO_ROOMS.length} аудитории, ${DEMO_GROUPS.length} группы (новых групп: ${createdGroups})`);
}

main().catch((e) => {
  console.error('Ошибка сида:', e.message);
  process.exit(1);
});
