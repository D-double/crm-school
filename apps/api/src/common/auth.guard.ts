import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import { students, users, type Db } from '@crm/db';
import { SESSION_COOKIE, isRole } from '@crm/shared';
import type { Request } from 'express';
import { InjectDb } from '../db/db.module';
import { IS_PUBLIC } from './decorators';
import type { AuthUser } from './auth-user';

/**
 * Проверяет сессию в каждом запросе: подпись JWT из httpOnly-cookie
 * и то, что пользователь существует и активен (заблокированный теряет доступ сразу).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @InjectDb() private readonly db: Db,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token: string | undefined = req.cookies?.[SESSION_COOKIE];
    if (!token) throw new UnauthorizedException('Требуется вход');

    let payload: { sub?: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('Сессия истекла, войдите снова');
    }
    if (!payload.sub) throw new UnauthorizedException('Требуется вход');

    const [user] = await this.db
      .select({ id: users.id, email: users.email, fullName: users.fullName, role: users.role, isActive: users.isActive })
      .from(users)
      .where(eq(users.id, payload.sub));
    if (!user || !user.isActive || !isRole(user.role)) throw new UnauthorizedException('Требуется вход');

    const authUser: AuthUser = { id: user.id, email: user.email, fullName: user.fullName, role: user.role };
    if (user.role === 'student') {
      const [s] = await this.db.select({ id: students.id }).from(students).where(eq(students.userId, user.id));
      authUser.studentId = s?.id;
    }
    req.user = authUser;
    return true;
  }
}
