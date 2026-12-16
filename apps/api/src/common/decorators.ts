import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@crm/shared';
import type { AuthUser } from './auth-user';

export const IS_PUBLIC = 'isPublic';
export const ROLES_KEY = 'roles';

/** Эндпоинт без входа (вход, health, публичный чат). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Какие роли пускаются к эндпоинту. Без @Roles эндпоинт закрыт для всех (запрет по умолчанию). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});
