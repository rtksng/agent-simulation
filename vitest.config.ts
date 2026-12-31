import { defineConfig } from 'vitest/config';
import path from 'node:path';

const packages = [
  'shared',
  'sim-core',
  'challenge-engine',
  'token-management',
  'claude-gateway',
  'memory-engine',
  'communication-engine',
  'context-engine',
  'tournament-engine',
  'evaluation-engine',
  'persona-engine',
  'agent-harness',
  'character-assets',
  'simulation',
];

export default defineConfig({
  resolve: {
    alias: Object.fromEntries(
      packages.map((p) => [`@pixel/${p}`, path.resolve(process.cwd(), `packages/${p}/src/index.ts`)]),
    ),
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/server/test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: 'threads',
  },
});
