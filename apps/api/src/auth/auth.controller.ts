import { BadRequestException, Body, Controller, Get, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { LoginThrottlerGuard } from './login-throttler.guard';
import type { Response } from 'express';
import { z } from 'zod';
import { ROLES, ROLE_HOME, SESSION_COOKIE, SESSION_TTL_SECONDS } from '@crm/shared';
import { CurrentUser, Public, Roles } from '../common/decorators';
import type { AuthUser } from '../common/auth-user';
import { AuthService } from './auth.service';

const LoginSchema = z.object({
  email: z.string().trim().email('Введите корректный email').max(200),
  password: z.string().min(1, 'Введите пароль').max(200),
});

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  };
}

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @UseGuards(LoginThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message ?? 'Неверные данные');

    const { token, body: result } = await this.auth.login(parsed.data.email, parsed.data.password);
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_TTL_SECONDS * 1000 });
    return result;
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE, cookieOptions());
    return { ok: true };
  }

  @Roles(...ROLES)
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return { user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role }, home: ROLE_HOME[user.role] };
  }
}
