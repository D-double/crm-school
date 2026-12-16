/**
 * Сид демо-данных. Все люди вымышленные.
 * Пароли берутся только из .env (DEMO_*_PASSWORD), в коде их нет.
 * Повторный запуск безопасен: пользователи обновляются по email.
 */
import './env';
import { eq } from 'drizzle-orm';
import { createDb } from './client';
import { hashPassword } from './password';
import { students, users } from './schema';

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

  await pool.end();
  console.log(`Сид выполнен: ${DEMO_USERS.length} демо-пользователей (1 админ, 1 менеджер, 2 преподавателя, 5 студентов)`);
}

main().catch((e) => {
  console.error('Ошибка сида:', e.message);
  process.exit(1);
});
