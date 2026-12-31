import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/errors';
import { loadConfig, webOrigins } from './config';

async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule, { cors: { origin: webOrigins(config.WEB_ORIGIN), credentials: true }, bodyParser: true });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ApiExceptionFilter());
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    next();
  });
  app.enableShutdownHooks();
  await app.listen(config.PORT);
  const mode = config.SIMULATION_MODE === 'mock' ? 'MOCK mode (zero Claude tokens)' : 'LIVE mode (real Claude requests)';
  console.log(`Pixel Society API on http://localhost:${config.PORT}/api — ${mode}, storage=${config.STORAGE_DRIVER}`);
  if (config.ADMIN_PASSWORD === 'change-me') console.warn('ADMIN_PASSWORD is the default "change-me" — set it in .env before sharing this server.');
}

void bootstrap();
