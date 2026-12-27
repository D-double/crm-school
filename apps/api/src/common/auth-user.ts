import type { Role } from '@crm/shared';

/** Пользователь текущего запроса — «actor» для проверок доступа в сервисах. */
export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  /** Для роли student — id записи в students */
  studentId?: string;
  /** Запрос пришёл по MCP-токену */
  tokenId?: string;
}
