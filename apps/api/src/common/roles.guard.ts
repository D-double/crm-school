import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@crm/shared';
import { IS_PUBLIC, ROLES_KEY } from './decorators';
import type { AuthUser } from './auth-user';

/**
 * Грубая проверка роли (SPEC.md, 6.1). Запрет по умолчанию:
 * эндпоинт без @Roles(...) недоступен никому, кроме помеченных @Public().
 * Точная фильтрация «свои/чужие» делается в сервисах.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, targets);
    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!roles || !user || !roles.includes(user.role)) {
      throw new ForbiddenException('Недостаточно прав для этого действия');
    }
    return true;
  }
}
