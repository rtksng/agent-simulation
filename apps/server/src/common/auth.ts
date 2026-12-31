import { createHmac, timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, HttpStatus, Injectable, Inject } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../config';
import { ApiError } from './errors';

/**
 * Minimal, dependency-free session auth: an HMAC-signed, httpOnly, SameSite=Strict cookie. Two roles: `admin` (logged
 * in) and `spectator` (anonymous, read-only public data). Enforced server-side on every route and socket.
 */
export const SESSION_COOKIE = 'ps_session';
const SESSION_TTL_MS = 8 * 3600_000;

export type Role = 'admin' | 'spectator';

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function createSession(secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: now + SESSION_TTL_MS })).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

export function verifySession(token: string | undefined, secret: string, now = Date.now()): Role {
  if (!token) return 'spectator';
  const [payload, mac] = token.split('.');
  if (!payload || !mac) return 'spectator';
  const expected = sign(payload, secret);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return 'spectator';
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { role?: string; exp?: number };
    return data.role === 'admin' && typeof data.exp === 'number' && data.exp > now ? 'admin' : 'spectator';
  } catch {
    return 'spectator';
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function passwordMatches(given: string, expected: string): boolean {
  const a = createHmac('sha256', 'pw').update(given).digest();
  const b = createHmac('sha256', 'pw').update(expected).digest();
  return timingSafeEqual(a, b);
}

export function roleOf(req: Request, secret: string): Role {
  return verifySession(parseCookies(req.headers.cookie)[SESSION_COOKIE], secret);
}

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<Request>();
    if (roleOf(req, this.config.SESSION_SECRET) !== 'admin') {
      throw new ApiError('UNAUTHORIZED', 'Administrator login required', HttpStatus.UNAUTHORIZED);
    }
    return true;
  }
}
