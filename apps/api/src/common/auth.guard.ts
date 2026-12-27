import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import { students, users, type Db } from '@crm/db';
import { SESSION_COOKIE, isRole } from '@crm/shared';
import type { Request } from 'express';
import { InjectDb } from '../db/db.module';
import { TokensService } from '../tokens/tokens.service';
import { IS_PUBLIC, TOKEN_ACCESS } from './decorators';
import type { AuthUser } from './auth-user';

/**
 * Проверяет сессию в каждом запросе: подпись JWT из httpOnly-cookie
 * и то, что пользователь существует и активен (заблокированный теряет доступ сразу).
 * Эндпоинты с @TokenAccess() вместо сессии требуют MCP-токен.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @InjectDb() private readonly db: Db,
    private readonly tokens: TokensService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    if (this.reflector.getAllAndOverride<boolean>(TOKEN_ACCESS, targets)) {
      const found = await this.tokens.verify(/^Bearer +(\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '');
      const owner = found && (await this.loadUser(found.userId));
      if (!owner) throw new UnauthorizedException('Токен не подходит: он неверный, отозван или истёк');
      req.user = { ...owner, tokenId: found.tokenId };
      return true;
    }

    const token: string | undefined = req.cookies?.[SESSION_COOKIE];
    if (!token) throw new UnauthorizedException('Требуется вход');

    let payload: { sub?: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Сессия истекла, войдите снова');
    }
    if (!payload.sub) throw new UnauthorizedException('Требуется вход');

    const user = await this.loadUser(payload.sub);
    if (!user) throw new UnauthorizedException('Требуется вход');
    req.user = user;
    return true;
  }

  /** Действующий пользователь или null. */
  private async loadUser(id: string): Promise<AuthUser | null> {
    const [user] = await this.db
      .select({ id: users.id, email: users.email, fullName: users.fullName, role: users.role, isActive: users.isActive })
      .from(users)
      .where(eq(users.id, id));
    if (!user || !user.isActive || !isRole(user.role)) return null;

    const authUser: AuthUser = { id: user.id, email: user.email, fullName: user.fullName, role: user.role };
    if (user.role === 'student') {
      const [s] = await this.db.select({ id: students.id }).from(students).where(eq(students.userId, user.id));
      authUser.studentId = s?.id;
    }
    return authUser;
  }
}
