import { jwtVerify } from 'jose';
import { isRole, type Role } from '@crm/shared';

/**
 * Читает роль из cookie сессии для навигации в интерфейсе.
 * Это не защита данных: каждый запрос к API проверяет сессию и роль сам.
 */
export async function readSessionRole(token: string | undefined): Promise<Role | null> {
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ['HS256'] });
    return isRole(payload.role) ? payload.role : null;
  } catch {
    return null;
  }
}
