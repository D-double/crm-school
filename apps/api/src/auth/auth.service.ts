import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { eq, sql } from 'drizzle-orm';
import { hashPassword, users, verifyPassword, type Db } from '@crm/db';
import { ROLE_HOME, isRole, type LoginResponse } from '@crm/shared';
import { InjectDb } from '../db/db.module';

const INVALID = 'Неверный email или пароль';

@Injectable()
export class AuthService {
  /** Хеш-заглушка: проверяем пароль даже для несуществующего email, чтобы время ответа не выдавало, есть ли такой пользователь. */
  private dummyHash = hashPassword('dummy-password-for-timing');

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly jwt: JwtService,
  ) {}

  async login(email: string, password: string): Promise<{ token: string; body: LoginResponse }> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.email})`, email.trim().toLowerCase()));

    const ok = await verifyPassword(user?.passwordHash ?? (await this.dummyHash), password);
    if (!user || !ok || !user.isActive || !isRole(user.role)) throw new UnauthorizedException(INVALID);

    const token = await this.jwt.signAsync({ sub: user.id, role: user.role });
    return {
      token,
      body: {
        user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
        home: ROLE_HOME[user.role],
      },
    };
  }
}
