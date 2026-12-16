import type { Role } from './roles';

export interface LoginRequest {
  email: string;
  password: string;
}

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
}

export interface LoginResponse {
  user: SessionUser;
  home: string;
}

export const SESSION_COOKIE = 'session';
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

/** Бакет Neon Object Storage для файлов (объявлен в neon.ts). */
export const UPLOADS_BUCKET = 'uploads';
