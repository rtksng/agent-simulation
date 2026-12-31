# Pixel Society — Test Plan

Unit and integration tests use **Vitest** (`npm test`), end-to-end browser tests use **Playwright**
(`npm run test:e2e`). Every test runs in mock mode with zero Claude tokens unless explicitly marked `live`
(skipped without `ANTHROPIC_API_KEY` and `RUN_LIVE_TESTS=1`). Infrastructure tests that need PostgreSQL/Redis are
skipped unless `DATABASE_URL`/`REDIS_URL` are set.

## 1. Coverage matrix

| Area (spec §42) | Package | Tests |
|-----------------|---------|-------|
| Questionnaire import | persona-engine | CSV and XLSX parsing, flexible column mapping, original rows preserved, duplicate aliases, malformed rows reported. |
| Consent enforcement | persona-engine, server | Rows without consent are never imported as activatable; activation requires consent + approved persona; erased participants cannot be activated. |
| Persona generation | persona-engine | Schema validation, evidence quotes must appear verbatim in the cited answer (fabricated evidence dropped and flagged), `self_reported` vs `ai_interpretation` labels, mock generator determinism. |
| Claude gateway | claude-gateway | Request shaping (no sampling params, effort, structured output format, cache markers), typed error classification, bounded retries with backoff and `retry-after`, timeouts, cancellation, refusal handling, fallback accounting from `usage.iterations`, Models API verification. Uses a fake transport. |
| Independent agent decisions | agent-harness | One request per agent per decision; no request contains two agents' identities; triggers coalesced per agent only. |
| Context isolation | context-engine | Secret canary in agent A's private memory/persona never appears in agent B's prompt; private messages only reach recipients; other instances invisible. |
| Structured outputs | shared, claude-gateway | Every action variant round-trips through JSON schema + Zod; malformed output → one repair attempt → failure recorded. |
| Prompt-cache accounting | token-management | Cost math for input / cache write 5m/1h / cache read / output / batch / long-context tiers; cache policy minimum length and reuse rule. |
| Mutual team formation | tournament-engine | Accept requires open proposal addressed to acceptor; both unreserved; counter flow; clarification; withdrawal; invalidation on commitment. |
| Partnership dissolution | tournament-engine, simulation | After each challenge zero teams remain; same partner may be re-chosen; memories persist. |
| Duplicate membership prevention | tournament-engine | Concurrent accepts for the same agent: exactly one succeeds. |
| Parallel environment isolation | challenge-engine, simulation | Identical initial state per instance; actions in one instance never change another; team messages scoped. |
| Tournament elimination | tournament-engine | Checkpoints 3,5,7,9,12,15; survivors 14→12→10→8→6→4→2 winners; tie-break chain order; unresolved pairing rule. |
| Token budgeting | token-management | Estimates, reservation across scopes, reconciliation, indeterminate failures, daily scope. |
| Spending limits | token-management, simulation | Parallel reservations cannot exceed limit; exhaustion pauses paid requests and emits `budget.exhausted`; approval resumes. |
| Request deduplication | claude-gateway | Same idempotency key → single provider call; in-flight dedupe; stored output reused after restart. |
| Agent navigation | sim-core | A* shortest paths, obstacles, unreachable targets, deterministic tie-breaking, duration from path length. |
| Object interactions | challenge-engine | Preconditions, permissions, proximity requirement, resource costs, no fabricated success. |
| Challenge validators | challenge-engine | Each of 15 challenges: valid solution scores high, invalid/partial scores lower, mock policy completes. |
| Maze information restrictions | challenge-engine, context-engine | Navigator view excludes the map; `read_map` denied for navigator. |
| Memory persistence | memory-engine | Dedup by content hash, embedding cache hit, retrieval ranking, relationships only from events. |
| Simulation recovery | simulation | Rebuild projection from events + snapshot; completed requests not re-sent. |
| Event replay | sim-core, simulation | Folding persisted events reproduces the live projection exactly; replay makes zero gateway calls. |
| Privacy and authorization | server | Spectators get redacted private messages; admin-only routes reject anonymous; photos never public; audit entries written. |

## 2. End-to-end scenarios

1. **Full mock tournament (headless)** — `packages/simulation/test/tournament.e2e.test.ts`: 14 demo agents, 15
   challenges, mock provider; asserts structure, eliminations, dissolution after every challenge, two winners,
   zero real tokens, replay equality.
2. **Budget exhaustion** — tiny tournament budget with a priced fake transport; run pauses, approval resumes.
3. **Browser smoke (Playwright)** — world renders a canvas, HUD shows stage and agents, admin can start a mock run,
   events stream, agent inspector opens.

## 3. Live checks (manual / opt-in)
* `npm run live:check` — verifies configured models via the Models API and performs one tiny structured-output
  request per tier (cost < $0.01).
* Calibration run: Challenge 1 only, then compare observed vs estimated cost.

## 4. Quality gates
`npm run typecheck`, `npm test` and `npm run build` must pass before a phase is considered complete.
