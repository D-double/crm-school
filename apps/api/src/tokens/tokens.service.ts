import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { apiTokens, users, type Db } from '@crm/db';
import { TOKEN_ROLES, type CreatedTokenDto, type Role, type TokenDto, type TokenInput } from '@crm/shared';
import { InjectDb } from '../db/db.module';

const DAY_MS = 86_400_000;
const FORMAT = /^crm_[\w-]{43}$/;

/** Токен — 256 случайных бит, перебрать его нельзя, поэтому быстрого SHA-256 достаточно (для паролей — нет). */
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** MCP-токены (SPEC.md, раздел 9). В базе лежит только хеш, сам токен виден один раз — при создании. */
@Injectable()
export class TokensService {
  constructor(@InjectDb() private readonly db: Db) {}

  async list(): Promise<TokenDto[]> {
    const rows = await this.db
      .select({
        id: apiTokens.id,
        name: apiTokens.name,
        ownerName: users.fullName,
        ownerRole: users.role,
        ownerActive: users.isActive,
        expiresAt: apiTokens.expiresAt,
        lastUsedAt: apiTokens.lastUsedAt,
      })
      .from(apiTokens)
      .innerJoin(users, eq(users.id, apiTokens.userId))
      .orderBy(asc(users.fullName), asc(apiTokens.name));
    return rows.map((r) => ({
      ...r,
      ownerRole: r.ownerRole as Role,
      expiresAt: r.expiresAt?.toISOString() ?? null,
      lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    }));
  }

  async create({ name, userId, days }: TokenInput): Promise<CreatedTokenDto> {
    const owner = and(eq(users.id, userId), eq(users.isActive, true), inArray(users.role, [...TOKEN_ROLES]));
    if ((await this.db.$count(users, owner)) === 0) {
      throw new BadRequestException('Владельцем может быть только действующий админ, менеджер или преподаватель');
    }
    const token = `crm_${randomBytes(32).toString('base64url')}`;
    const [{ id }] = await this.db
      .insert(apiTokens)
      .values({ name, userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + days * DAY_MS) })
      .returning({ id: apiTokens.id });
    return { id, token };
  }

  /** Отзыв: запись удаляется, и токен перестаёт работать со следующего запроса. */
  async revoke(id: string) {
    const deleted = await this.db.delete(apiTokens).where(eq(apiTokens.id, id)).returning({ id: apiTokens.id });
    if (deleted.length === 0) throw new NotFoundException('Токен не найден или уже отозван');
    return { ok: true };
  }

  /** Владелец действующего токена или null. */
  async verify(token: string): Promise<{ tokenId: string; userId: string } | null> {
    if (!FORMAT.test(token)) return null;
    const [row] = await this.db
      .select({ id: apiTokens.id, userId: apiTokens.userId, expiresAt: apiTokens.expiresAt })
      .from(apiTokens)
      .where(eq(apiTokens.tokenHash, hashToken(token)));
    if (!row || (row.expiresAt && row.expiresAt <= new Date())) return null;
    // Не чаще раза в минуту: для «когда использовался» точнее не нужно
    await this.db
      .update(apiTokens)
      .set({ lastUsedAt: new Date() })
      .where(
        and(
          eq(apiTokens.id, row.id),
          or(isNull(apiTokens.lastUsedAt), lt(apiTokens.lastUsedAt, sql`now() - interval '1 minute'`)),
        ),
      );
    return { tokenId: row.id, userId: row.userId };
  }
}
