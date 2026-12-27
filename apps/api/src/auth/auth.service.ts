import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { eq, sql } from 'drizzle-orm';
import { hashPassword, users, verifyPassword, type Db } from '@crm/db';
import { ROLE_HOME, isRole, type LoginResponse } from '@crm/shared';
import { WindowLimiter } from '../common/window-limiter';
import { InjectDb } from '../db/db.module';

const INVALID = 'Неверный email или пароль';
/** Неудачных входов на один email, с каких бы адресов они ни шли. */
const MAX_FAILURES = 10;
const FAILURES_MS = 15 * 60_000;

@Injectable()
export class AuthService {
  /** Хеш-заглушка: проверяем пароль даже для несуществующего email, чтобы время ответа не выдавало, есть ли такой пользователь. */
  private dummyHash = hashPassword('dummy-password-for-timing');

  private readonly failures = new WindowLimiter(MAX_FAILURES, FAILURES_MS, 'Слишком много попыток входа. Попробуйте через 15 минут.');

  constructor(
    @InjectDb() private readonly db: Db,
    private readonly jwt: JwtService,
  ) {}

  async login(email: string, password: string): Promise<{ token: string; body: LoginResponse }> {
    // Считаем до проверки пароля: иначе пачка одновременных запросов обошла бы лимит. Для несуществующих email — так же
    const key = email.trim().toLowerCase();
    this.failures.hit(key);
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.email})`, key));

    const ok = await verifyPassword(user?.passwordHash ?? (await this.dummyHash), password);
    if (!user || !ok || !user.isActive || !isRole(user.role)) throw new UnauthorizedException(INVALID);
    this.failures.reset(key);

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
