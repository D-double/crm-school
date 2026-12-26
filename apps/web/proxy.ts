import { NextResponse, type NextRequest } from 'next/server';
import { ROLE_HOME, SESSION_COOKIE, canOpenPage } from '@crm/shared';
import { readSessionRole } from './lib/session';

/**
 * Навигация по ролям: без входа — на /login, чужая страница — на свою главную.
 * Данные при этом защищает API (RolesGuard), а не этот файл.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const role = await readSessionRole(request.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === '/login') {
    // API не признал сессию (пользователь заблокирован или удалён): сбрасываем cookie,
    // иначе /login и главная роли перенаправляли бы друг на друга бесконечно
    if (request.nextUrl.searchParams.has('expired')) {
      const res = NextResponse.next();
      res.cookies.delete(SESSION_COOKIE);
      return res;
    }
    return role ? NextResponse.redirect(new URL(ROLE_HOME[role], request.url)) : NextResponse.next();
  }

  if (!role) {
    const url = new URL('/login', request.url);
    url.searchParams.set('next', pathname + search);
    return NextResponse.redirect(url);
  }

  if (!canOpenPage(role, pathname)) {
    const url = new URL(ROLE_HOME[role], request.url);
    url.searchParams.set('denied', '1');
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/app', '/app/:path*', '/login'],
};
