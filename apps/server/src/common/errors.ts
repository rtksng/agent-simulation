import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import type { ApiErrorCode } from '@pixel/shared';

/** Typed API error rendered as `{ error: { code, message, details } }` (docs/03 §1). */
export class ApiError extends HttpException {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    status: number,
    readonly details?: unknown,
  ) {
    super({ error: { code, message, details } }, status);
  }
}

export const notFound = (what: string) => new ApiError('NOT_FOUND', `${what} not found`, HttpStatus.NOT_FOUND);
export const conflict = (message: string, details?: unknown) => new ApiError('CONFLICT', message, HttpStatus.CONFLICT, details);
export const runState = (message: string) => new ApiError('RUN_STATE', message, HttpStatus.CONFLICT);

export function parseBody<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const r = schema.safeParse(body);
  if (!r.success) {
    throw new ApiError(
      'VALIDATION_FAILED',
      'Request validation failed',
      HttpStatus.BAD_REQUEST,
      r.error.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return r.data;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof ApiError) {
      res.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code: ApiErrorCode = status === 401 ? 'UNAUTHORIZED' : status === 403 ? 'FORBIDDEN' : status === 404 ? 'NOT_FOUND' : status === 429 ? 'RATE_LIMITED' : status < 500 ? 'VALIDATION_FAILED' : 'INTERNAL';
      res.status(status).json({ error: { code, message: exception.message } });
      return;
    }
    // Never leak internals (stack traces, keys) to clients.
    console.error('[server] unhandled error', exception);
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
  }
}
