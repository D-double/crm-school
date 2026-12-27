import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { hashPassword, students, users, type Db } from '@crm/db';
import { isDemoAccount, type Role, type UserDto, type UserInput, type UserPatch } from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { InjectDb } from '../db/db.module';

/** Хеш пароля наружу не отдаём: в ответах только эти поля. */
const FIELDS = {
  id: users.id,
  fullName: users.fullName,
  email: users.email,
  phone: users.phone,
  role: users.role,
  isActive: users.isActive,
};

@Injectable()
export class UsersService {
  constructor(@InjectDb() private readonly db: Db) {}

  list({ role, withInactive }: { role?: Role; withInactive: boolean }): Promise<UserDto[]> {
    return this.db
      .select(FIELDS)
      .from(users)
      .where(and(withInactive ? undefined : eq(users.isActive, true), role ? eq(users.role, role) : undefined))
      .orderBy(asc(users.fullName));
  }

  async create({ password, ...input }: UserInput): Promise<UserDto> {
    if ((await this.db.$count(users, eq(sql`lower(${users.email})`, input.email))) > 0) {
      throw new ConflictException('Пользователь с таким email уже есть');
    }
    const passwordHash = await hashPassword(password);
    const [row] = await this.db.insert(users).values({ ...input, passwordHash }).returning(FIELDS);
    return row;
  }

  async update(actor: AuthUser, id: string, input: UserPatch): Promise<UserDto> {
    // Иначе в системе может не остаться ни одного админа
    if (input.isActive === false && id === actor.id) throw new BadRequestException('Нельзя заблокировать самого себя');
    if (input.isActive === false) await this.protectDemo(id);
    return this.db.transaction(async (tx) => {
      const [row] = Object.keys(input).length
        ? await tx.update(users).set(input).where(eq(users.id, id)).returning(FIELDS)
        : await tx.select(FIELDS).from(users).where(eq(users.id, id));
      if (!row) throw new NotFoundException('Пользователь не найден');
      // У студента имя и телефон хранятся ещё и в карточке
      const { isActive: _, ...contacts } = input;
      if (row.role === 'student' && Object.keys(contacts).length) {
        await tx.update(students).set(contacts).where(eq(students.userId, id));
      }
      return row;
    });
  }

  async resetPassword(id: string, password: string): Promise<{ ok: true }> {
    await this.protectDemo(id);
    const passwordHash = await hashPassword(password);
    const rows = await this.db.update(users).set({ passwordHash }).where(eq(users.id, id)).returning({ id: users.id });
    if (rows.length === 0) throw new NotFoundException('Пользователь не найден');
    return { ok: true };
  }

  private async protectDemo(id: string): Promise<void> {
    const [user] = await this.db.select({ email: users.email }).from(users).where(eq(users.id, id));
    if (user && isDemoAccount(user.email)) {
      throw new ForbiddenException('Это демо-аккаунт из README: заблокировать его или сменить ему пароль нельзя');
    }
  }
}
