import path from 'node:path';
import { z } from 'zod';

/** Server configuration from environment variables (see .env.example). Secrets never reach the browser. */
const Env = z.object({
  PORT: z.coerce.number().int().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  ADMIN_PASSWORD: z.string().default('change-me'),
  SESSION_SECRET: z.string().default('dev-only-session-secret-change-me'),
  STORAGE_DRIVER: z.enum(['memory', 'prisma']).default('memory'),
  DATABASE_URL: z.string().optional(),
  QUEUE_DRIVER: z.enum(['inline', 'bullmq']).default('inline'),
  EVENT_BUS: z.enum(['memory', 'redis']).default('memory'),
  REDIS_URL: z.string().optional(),
  MEMORY_VECTOR_BACKEND: z.enum(['inprocess', 'pgvector']).default('inprocess'),
  STORAGE_DIR: z.string().default('./storage'),
  SIMULATION_MODE: z.enum(['mock', 'live']).default('mock'),
  EXECUTION_PRESET: z.enum(['economy', 'balanced', 'research']).default('balanced'),
  ANTHROPIC_API_KEY: z.string().optional(),
  CLAUDE_FAST_MODEL: z.string().default('claude-haiku-5-5'),
  CLAUDE_PRIMARY_MODEL: z.string().default('claude-sonnet-5-5'),
  CLAUDE_EVALUATOR_MODEL: z.string().default('claude-opus-5-5'),
  CLAUDE_MAX_CONCURRENT_REQUESTS: z.coerce.number().int().min(1).max(64).default(4),
  CLAUDE_MAX_REQUEST_TOKENS: z.coerce.number().int().min(1000).default(24_000),
  CLAUDE_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).default(90_000),
  CLAUDE_MAX_RETRIES: z.coerce.number().int().min(0).max(8).default(3),
  CLAUDE_REFUSAL_FALLBACK: z.enum(['default', 'off']).default('default'),
  CLAUDE_COUNT_TOKENS_THRESHOLD: z.coerce.number().int().default(6000),
  CLAUDE_PER_REQUEST_USD: z.coerce.number().positive().default(0.3),
  TOURNAMENT_BUDGET_USD: z.coerce.number().positive().default(50),
  DAILY_BUDGET_USD: z.coerce.number().positive().default(50),
  IMAGE_PROVIDER: z.enum(['procedural', 'http']).default('procedural'),
  IMAGE_PROVIDER_URL: z.string().optional(),
  IMAGE_PROVIDER_API_KEY: z.string().optional(),
});

export type AppConfig = z.infer<typeof Env> & { storageRoot: string; repoRoot: string };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = Env.parse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== '')));
  // The server runs from apps/server; resolve repo-relative paths from the monorepo root.
  const repoRoot = path.resolve(__dirname, '..', '..', '..');
  const storageRoot = path.isAbsolute(parsed.STORAGE_DIR) ? parsed.STORAGE_DIR : path.resolve(repoRoot, parsed.STORAGE_DIR);
  if (parsed.STORAGE_DRIVER === 'prisma' && !parsed.DATABASE_URL) throw new Error('STORAGE_DRIVER=prisma requires DATABASE_URL');
  if ((parsed.QUEUE_DRIVER === 'bullmq' || parsed.EVENT_BUS === 'redis') && !parsed.REDIS_URL) throw new Error('QUEUE_DRIVER=bullmq / EVENT_BUS=redis require REDIS_URL');
  return { ...parsed, storageRoot, repoRoot };
}

/** WEB_ORIGIN may list several allowed browser origins, separated by commas. */
export function webOrigins(value: string | undefined): string[] {
  return (value ?? 'http://localhost:3000').split(',').map((s) => s.trim()).filter(Boolean);
}

export const APP_CONFIG = Symbol('APP_CONFIG');
