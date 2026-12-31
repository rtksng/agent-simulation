import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { LoginRequestSchema } from '@pixel/shared';
import { APP_CONFIG, type AppConfig } from '../config';
import { createSession, passwordMatches, roleOf, SESSION_COOKIE } from '../common/auth';
import { ApiError, parseBody } from '../common/errors';
import { AuditService } from '../services/audit.service';

@Controller('auth')
export class AuthController {
  private failures = new Map<string, { count: number; until: number }>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly audit: AuditService,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { password } = parseBody(LoginRequestSchema, body);
    const ip = req.ip ?? 'unknown';
    const f = this.failures.get(ip);
    if (f && f.until > Date.now()) throw new ApiError('RATE_LIMITED', 'Too many attempts; try again later', 429);
    if (!passwordMatches(password, this.config.ADMIN_PASSWORD)) {
      const count = (f?.count ?? 0) + 1;
      this.failures.set(ip, { count, until: count >= 5 ? Date.now() + 60_000 : 0 });
      await this.audit.log('anonymous', 'auth.login_failed', null, {}, ip);
      throw new ApiError('UNAUTHORIZED', 'Invalid password', 401);
    }
    this.failures.delete(ip);
    res.cookie(SESSION_COOKIE, createSession(this.config.SESSION_SECRET), { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: 8 * 3600_000, path: '/' });
    await this.audit.log('admin', 'auth.login', null, {}, ip);
    return { role: 'admin' };
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return { role: 'spectator' };
  }

  @Get('me')
  me(@Req() req: Request) {
    return { role: roleOf(req, this.config.SESSION_SECRET) };
  }
}
