# Pixel Society — Handoff (paused 2026-12-18 during the deep review)

Work was paused at the user's request. This file records exactly where things stand and what to do next.
Read this first, then `docs/README.md` (the specification index). Resume by saying "continue from docs/HANDOFF.md".

## 1. Verified state at pause

- `npx vitest run` → **38 test files passed, 4 skipped; 348 tests passing, 15 skipped** (mock mode, zero Claude
  tokens). The skipped files only write preview PNGs (`CHAR_PREVIEW=1`, `ART_PREVIEW=1`). Strict HD timing budgets
  are a benchmark: `HD_BENCH=1 npx vitest run packages/game-engine/test/hd.test.ts`.
- Typecheck is **clean everywhere**: every package (`npx tsc -p <dir>/tsconfig.json --noEmit --composite false
  --incremental false`), `apps/server`, and `apps/web` (`npx tsc -p apps/web/tsconfig.json --noEmit`).
- `npx tsc -b tsconfig.build.json` builds all packages and the server cleanly.
- **Seen working in the built-in browser** (mock mode): admin sign-in, demo seed (14 participants imported,
  14 activated, 14 characters composed server-side), run creation (challenges 1–3), the live world:
  society map, props and lighting, characters drawn from their composed sprite sheets with name labels,
  "thinking" bubbles while deciding, teams formed by mutual choice (7 pairs, one tab per pair), challenge rooms,
  progression C1 → C2 → C3 with new partners each time, Standings, agent inspector, Follow camera at 3×.
- **Graphics rework (2026-12-18), seen working in the browser:** smooth, non-pixel rendering; cute vector
  characters (agents and NPCs) with smooth 8-frame animations; HD-smoothed maps and objects; normal fonts for names,
  bubbles and sign text; characters walking with eased movement, bob and breathing; speech bubbles popping in; follow
  camera; replay. No console errors.
- **Agent talk is always casual Hinglish** (user request, 2026-12-18): live agents follow the HOW YOU SPEAK rule in
  `context-engine/src/prompts.ts` (`context-v2`, evaluator `evaluation-v2` judges content, not language); mock lines in
  `simulation/src/mock-policies.ts` and each challenge's `mock.team(...)` are Hinglish. Deliverables, ids and rationales stay
  English. Challenge characters (NPCs) also speak casual Hinglish (255 lines across C1, C3, C4, C6, C8–C13; facts unchanged,
  tests guard facts and no Devanagari). Documents (books, letters, evidence, boards) and the website UI stay English.
- No Docker anywhere (user instruction). Not a git repository.

## 2. Done (implemented + tested)

| Area | Where | Notes |
|------|-------|-------|
| Specification | `docs/01…13` | Architecture, data model, API, events, actions, budgets, state machines, rules, challenges, tests, privacy, roadmap, running. |
| Engines | `packages/{shared,sim-core,token-management,claude-gateway,memory-engine,communication-engine,context-engine,tournament-engine,agent-harness,evaluation-engine,persona-engine}` | As in earlier handoffs. |
| Simulation runtime | `packages/simulation` | Full 15-challenge mock tournament, replay equals live state, live-mode guards. CLI: `node packages/simulation/dist/cli.js --challenges 1,2,3 --seed 9`. |
| **All 15 challenges** | `packages/challenge-engine/src/challenges` | Every challenge has its own module, data and tests (171 challenge-engine tests). |
| Characters | `packages/character-assets` | **Cute vector renderer** (`src/cute/`): `CUTE_FRAME` 40×52 (feet 20,49), `CUTE_ANIMATIONS` (12 animations, 8 frames, same keys as the pixel set), `drawCuteCharacter`, `renderCuteAnimation`, `drawCutePortrait`; tests use `@napi-rs/canvas` (devDependency); previews `preview/cute-*.png`. The classic pixel composer remains (server PNGs). |
| HD smoothing | `packages/game-engine/src/hd/upscale.ts` | xBR-family 2×→4× (→3× by area average), premultiplied alpha, deterministic, Web Worker source (`hdWorkerSource`); `paintProp(prop, theme, { bakedText: false })` returns sign/screen text as `labels`. Previews `preview/hd-*.png`. |
| World art | `packages/game-engine/src/art` | 18 tile kinds × 16 themes with neighbour-aware edges; painters for all 110 prop kinds (unknown kinds → labelled crate); animated frames; 24 tests incl. coverage of every placement in all environments; previews in `packages/game-engine/preview/`. `field_lines` is transparent in the maze. |
| World renderer | `packages/game-engine/src/phaser` | Smooth mode (no pixelArt, antialias, sub-pixel, DPR-aware buffer capped at 2×, animated zoom, vignette). Characters via `src/character-drawing.ts` (cute renderer, falls back to classic frames), drawn lazily per animation+direction with a 4 ms/frame budget and an LRU cache (`characters.ts`); eased movement, walk bob/squash, breathing, turn squash, fade-in, ground shadows; map and props shown at once then cross-faded to HD from a shared Web Worker (`hd-client.ts`); prop animation cross-fades; sign text as real text; bubbles pop/fade; challenge `features` (prop id → state) drive gates fading open and glowing switches/checkpoints with sparkles. Pure logic in `logic.ts` (tested). |
| Web app | `apps/web` (Next 16, Tailwind 4) | World page `/` (run picker + create run + demo seed; HUD with controls, speed, budget meter; interventions for stalled negotiation and budget; Phaser canvas with environment tabs and zoom; sidebar tabs Agent / Feed / Teams / Standings with inspector, conversation feed, team grid with mini-maps and focused team view). Pages: `/participants` (import, personas mock/Claude, correct, approve, activate, export, erase), `/characters` (live editor + preview, randomize, save & activate, photo crop tool — crops only, photo consent only), `/challenges` (painted environment preview, objects, deliverable, scoring), `/results`, `/relationships` (graph + patterns), `/replay` (zero-token replay with seek, speed, challenge markers), `/analytics` (token tiles, budget meters, charts by challenge/purpose/agent, by-model table, run comparison), `/settings` (models, routing per preset, budgets, model check), `/privacy` (principles, rules, audit log). |
| Server | `apps/server` | As before, plus `WEB_ORIGIN` accepts a comma-separated list (HTTP and Socket.IO CORS). Inspector persona type corrected (runtime holds identity summary, public summary and working style only). |

## 3. How to run it (native, no Docker)

1. `npx tsc -b tsconfig.build.json` (from the repo root).
2. A local `.env` exists (gitignored) with a **generated admin password** (`ADMIN_PASSWORD`) and session secret;
   `WEB_ORIGIN=http://localhost:3000,http://localhost:3100`. Everything else is mock/in-memory by default.
3. API: `node --env-file-if-exists=.env apps/server/dist/main.js` → http://localhost:4000/api
4. Web: `npm run dev --workspace @pixel/web` → http://localhost:3000 (or `npx next dev apps/web -p 3100`; only one
   dev server per folder). Next generated `apps/web/AGENTS.md` and
   `next-env.d.ts` on first start.
5. `.claude/launch.json` has both as `api` and `web` for the built-in browser (`preview_start`).
6. In the app: Admin sign in → Load demo participants → Create run (mock) → Start.

## 4. Next steps (in order)

0. **Deep review is complete** (`docs/REVIEW-2026-12-18.md`): UI/UX, characters, environments, challenges (6 mock
   tournaments) and token cost, with a recommended order (Batch A correctness/fairness → B live readiness/cost →
   C watchability → D characters/world). Ask the user which batch to build; nothing from it is implemented yet.
1. Check the remaining screens in the browser: Feed/Proposals/Announcements tabs, HUD controls (pause, step, speed,
   emergency stop), Teams tab, `/participants`, `/characters` (cute editor + crop), `/results`, `/relationships`,
   `/analytics`, `/settings`, `/privacy`. In mock mode teams form within seconds, so society walking is brief.
2. Act on the framework notes from the challenge helpers:
   - The runtime should refuse `move_to` for the C14 maze navigator (sprite can drift from maze logic).
   - (Done: the renderer shows C14 gate/switch/checkpoint/exit states from `features`; not yet watched live.)
   - The agent-level `vote` action has no runtime handling (C11 uses `voting_station.call_vote`): implement or remove.
   - On the shared-draft object the runtime reserves `view` and `set_field` (C8 uses `compile` instead) — document.
   - Consider an object flag "no approach needed" instead of C14's whole-maze prop.
3. A Playwright smoke test for the web app (renderer logic is unit-tested).
4. Server follow-ups: automated tests against compiled `dist`; Prisma path with a real PostgreSQL
   (`STORAGE_DRIVER=prisma`, `npm run db:push`); BullMQ with a native Redis.
5. `npm run live:check` with real credentials (tiny cost), then a Challenge 1 calibration run in live mode.
6. Docs: refresh `docs/12-roadmap.md` and `docs/13-running.md` (use §3 above); add to docs/09 the object
   actions of C2–C15 as implemented; note in docs/02 and docs/06 that the Prisma ledger is single-writer and
   write-through.

## 5. Key decisions to keep

- No Docker (user instruction). Native processes; in-memory adapters by default; PostgreSQL/Redis optional.
- Pinned versions: TypeScript 5.9.3, NestJS 11, Prisma 6.19.3, Phaser 3.90.0, Vitest 3.2.7, BullMQ 5, ioredis 5,
  `@anthropic-ai/sdk` 1.22.0, Zod 4, Next 16.5, React 19.3, Tailwind 4, Recharts 3.11. Express 5: no regex params.
- Models via env (`claude-haiku-5-5` / `claude-sonnet-5-5` / `claude-opus-5-5`); structured outputs for decisions
  (forced `tool_choice` is rejected by Sonnet/Opus 5.5); no `temperature`; adaptive thinking with pinned effort.
- Mock mode default; live needs `ant auth login` or `ANTHROPIC_API_KEY` (server only). The browser never talks to Claude.
- Browser-safe packages must not import Node modules. The Phaser renderer is imported lazily from the web app
  (`@pixel/game-engine/dist/phaser/index.js`), never from the package's main index.
- Chart colours on the dark panels were checked with the dataviz palette validator (single hue `#338ced`).

## 6. Demo questionnaire (15 questions, verbatim)

1. A teammate's part of a shared project is late and the deadline is tomorrow. What do you do?
2. You are given a problem nobody on your team has seen before. How do you start?
3. Two colleagues strongly disagree in a meeting and it is getting heated. What do you do?
4. Your team must choose between a safe plan and a risky but exciting one. How do you decide?
5. You are asked to lead a group of people you have never worked with. What are your first steps?
6. A plan you prepared carefully fails right before launch. How do you react?
7. Describe how you prefer to communicate when working closely with one partner.
8. You have a creative idea that most people around you think is unrealistic. What do you do?
9. What kind of tasks make you lose track of time because you enjoy them so much?
10. How do you handle receiving critical feedback on your work?
11. When working with a partner, how do you like to split responsibilities?
12. You notice a shared space at work is messy and nobody takes care of it. What do you do?
13. You must learn a completely new skill in one week. How do you approach it?
14. What motivates you most when working on a team challenge?
15. Describe a time you changed your mind after hearing someone else's view.
