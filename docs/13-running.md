# Pixel Society — Running (no containers)

Everything runs as native processes. Defaults: mock decisions (zero Claude tokens), in-memory storage, inline queue.

## Prerequisites
- Node.js ≥ 22 (developed on 24) and npm 11.
- Optional: PostgreSQL 16+ (pgvector optional) for `STORAGE_DRIVER=prisma`; Redis for `QUEUE_DRIVER=bullmq`.
- For live Claude runs: `ant auth login` on this machine, or set `ANTHROPIC_API_KEY` in `.env` (server only; the
  browser never talks to Claude).

## First-time setup
```powershell
npm install
```
Copy `.env.example` to `.env`, then set `ADMIN_PASSWORD` and `SESSION_SECRET`. `WEB_ORIGIN` accepts a comma-separated
list of allowed web addresses (for example `http://localhost:3000,http://localhost:3100`).

## Start the app (two terminals, from the repository root)
1. Build all packages and the server (again after code changes):
```powershell
npx tsc -b tsconfig.build.json
```
2. API (http://localhost:4000/api):
```powershell
node --env-file-if-exists=.env apps/server/dist/main.js
```
3. Web app (http://localhost:3000):
```powershell
npm run dev --workspace @pixel/web
```
If port 3000 is busy, use `npx next dev apps/web -p 3100` (only one dev server per folder can run).

In the browser: **Admin sign in** (password from `.env`) → **Load demo participants** → **Create run** (Mock) → **Start**.
There is no separate admin site: admin pages appear in the same app after signing in. Everything is in memory, so
restarting the API clears participants and runs.

## Headless runs and tests
```powershell
node packages/simulation/dist/cli.js --challenges 1,2,3 --seed 9
```
```powershell
npx vitest run
```
```powershell
node packages/token-management/dist/cli.js
```

## Graphics pipeline (browser)
- Characters are drawn smoothly from each participant's appearance (`@pixel/character-assets` cute renderer), per
  animation and direction, only when needed, and cached with a size limit.
- Maps and objects are painted procedurally, then smoothed to HD (×3) in a Web Worker and cross-faded in.
- Sign and screen text is drawn with a normal font; speech bubbles pop in and fade out.
- The canvas follows the screen density (capped at 2×), and zoom changes animate smoothly.

## Typecheck one package without touching others
```powershell
npx tsc -p packages/simulation/tsconfig.json --noEmit --composite false --incremental false
```

## Database (optional)
Create a database, set `STORAGE_DRIVER=prisma` and `DATABASE_URL`, then `npm run db:push`. Optionally apply
`apps/server/prisma/sql/pgvector.sql` and set `MEMORY_VECTOR_BACKEND=pgvector`.
