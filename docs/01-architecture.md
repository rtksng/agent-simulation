# Pixel Society — Architecture Specification

Status: v1 (implementation baseline) · Last verified against Anthropic API reference: 2026-12-17

## 1. Purpose and guiding principles

Pixel Society is an autonomous multi-agent simulation and elimination tournament. Fourteen agents, each
derived from a consenting human participant's questionnaire, live in a pixel-art society, choose their own
partners, solve fifteen functional challenges, and are progressively eliminated until one winning partnership
remains.

Non-negotiable principles (each is enforced in code, not only in prompts):

| # | Principle | Where it is enforced |
|---|-----------|----------------------|
| P1 | **One agent, one request.** Every intelligent decision is an independently constructed Claude request for exactly one agent. No shared completions. | `agent-harness` builds one `DecisionRequest` per agent; `claude-gateway` rejects multi-agent payloads (one `agentId` per request). |
| P2 | **Claude proposes, the simulation disposes.** Model output is an *intention*; deterministic engines validate and execute it against authoritative state. | `agent-harness` validation pipeline → `challenge-engine` / `tournament-engine` / `communication-engine` executors. |
| P3 | **Nothing is faked.** No scripted conversations, no pre-chosen partners, no hardcoded outcomes, no fabricated object interactions. Ambient animation never implies a decision. | Event log contains only executed actions; ambient animation is client-side only and never emits events. |
| P4 | **Context isolation.** An agent's prompt is built only from data that agent may access. | `context-engine` access policy + isolation tests (secret-canary test). |
| P5 | **Every paid request is budgeted.** Estimate → reserve → execute → reconcile, across hierarchical scopes. | `token-management` ledger; gateway refuses to dispatch without a reservation. |
| P6 | **Event-sourced truth.** All meaningful state changes are events; state is a projection; replay costs zero tokens. | `sim-core` reducer shared by server and browser. |
| P7 | **Deterministic where possible.** Validators, NPCs, puzzles, mazes, physics, pathing, scheduling and scoring are code. Claude is used only where judgment is required. | `challenge-engine`, `evaluation-engine`. |
| P8 | **Honest framing.** Personas are interpretations with evidence, not measurements. Results are not assessments of real people. | Persona schema (`source` per trait), UI disclaimers, published rules. |

## 2. System context

```mermaid
flowchart LR
  Admin((Administrator)) -->|HTTPS| Web[Next.js web app\nPhaser world + HUD]
  Viewer((Spectator)) -->|HTTPS| Web
  Web -->|REST /api| API[NestJS API]
  Web <-->|WebSocket /sim| API
  API --> Sim[Simulation runtime\nharness + engines]
  Sim -->|decision jobs| Q[(BullMQ / Redis)]
  Q --> Worker[Decision workers]
  Worker --> GW[Claude gateway]
  Sim --> GW
  GW -->|Messages / Batches / Models / count_tokens| Anthropic[(Anthropic Claude API)]
  Sim -->|events| ES[(PostgreSQL\nevents · snapshots · usage)]
  Sim -->|fan-out| RS[(Redis Streams)]
  RS --> API
  API --> IMG[Image-generation provider\n(configurable, never Claude)]
  Sim --> MEM[(pgvector / in-process\nmemory index)]
```

The Anthropic API key exists only in the API/worker processes. The browser never receives it, never calls
Anthropic, and never receives raw prompts (only concise rationales and executed actions).

## 3. Monorepo layout

npm workspaces; every package is TypeScript compiled to CommonJS with project references (`tsc -b`).

| Package | Name | Responsibility | Depends on |
|---------|------|----------------|------------|
| `packages/shared` | `@pixel/shared` | Zod schemas and types: ids, domain entities, events, actions, API DTOs, WebSocket messages, tournament structure constants. | zod |
| `packages/sim-core` | `@pixel/sim-core` | Authoritative world model: event reducer/projection (used by server **and** browser), tilemap parsing, navigation grid, A* pathfinding, sim clock, timer scheduler, seeded RNG. | shared |
| `packages/challenge-engine` | `@pixel/challenge-engine` | Shared environment + interactive-object framework, society map, 15 challenge modules (environment, objects, NPC state machines, artifact schema, validators, rubric, mock policy), isolated instance manager. Browser-safe. | shared, sim-core |
| `packages/token-management` | `@pixel/token-management` | Versioned pricing, cost estimation, hierarchical budget ledger with reservations, tournament cost estimator with calibration. | shared |
| `packages/claude-gateway` | `@pixel/claude-gateway` | The only code that talks to Anthropic: model routing, structured outputs, prompt caching, effort, retries/backoff, rate-limit handling, timeouts, cancellation, dedup/idempotency, concurrency, streaming, Batch API, Models API verification, refusal handling, usage accounting, mock provider. | shared, token-management, @anthropic-ai/sdk |
| `packages/memory-engine` | `@pixel/memory-engine` | Working, episodic, semantic and social memory; embedding cache; retrieval scoring; reflection and summarization requests; relationship derivation from events. | shared |
| `packages/context-engine` | `@pixel/context-engine` | Per-agent prompt construction: stable/dynamic sections, token budgets, cache breakpoints, untrusted-data wrapping, access policy. | shared, memory-engine, challenge-engine |
| `packages/communication-engine` | `@pixel/communication-engine` | Channels (public/private/team/announcement), proximity and recipient rules, targeted activation, quotas, anti-loop rules, conversation sessions. | shared, sim-core |
| `packages/tournament-engine` | `@pixel/tournament-engine` | Tournament structure, run phase machine, negotiation protocol, transactional team reservations, dissolution, eliminations, tie-breaking, execution scheduling (parallel/sequential/hybrid), experiment modes. | shared |
| `packages/evaluation-engine` | `@pixel/evaluation-engine` | Rubric scoring: deterministic validators + generic collaboration/efficiency/adaptability metrics + Claude subjective scoring + Opus adjudication. | shared, challenge-engine, claude-gateway |
| `packages/agent-harness` | `@pixel/agent-harness` | Observe → Retrieve → Construct → Decide → Validate → Execute → Record → Reflect cycle; inboxes, coalescing, scheduler, concurrency, checkpoints, pause/resume, deadlock handling, limits. | shared, context-engine, memory-engine, claude-gateway |
| `packages/persona-engine` | `@pixel/persona-engine` | Questionnaire import (CSV/XLSX), consent filtering, persona generation prompt + schema, evidence verification. | shared, claude-gateway |
| `packages/character-assets` | `@pixel/character-assets` | Appearance descriptor, procedural chibi sprite composer (pure RGBA, Node + browser), sprite-sheet spec, image-provider interface, crop helpers. | shared |
| `packages/simulation` | `@pixel/simulation` | Composition root: `SimulationRuntime` wiring every engine with pluggable adapters; headless CLI for mock tournaments. | all engines |
| `packages/game-engine` | `@pixel/game-engine` | Phaser 3 scenes, procedural pixel-art painters (tiles, props, effects), character rendering, speech bubbles, camera, selection, mini-previews. | shared, sim-core, challenge-engine, character-assets, phaser |
| `apps/server` | `@pixel/server` | NestJS: REST API, WebSocket gateway, Prisma persistence, BullMQ workers, Redis Streams fan-out, auth, audit, uploads. | simulation, persona-engine, character-assets |
| `apps/web` | `@pixel/web` | Next.js App Router + Tailwind: world viewport, HUD, secondary pages, Recharts analytics. | shared, sim-core, game-engine, challenge-engine |

Dependency rules: packages never import from apps; only `claude-gateway` imports `@anthropic-ai/sdk`; only
`apps/server` imports Prisma, BullMQ, ioredis, NestJS; `challenge-engine`, `sim-core`, `shared`,
`character-assets` and `game-engine` contain no Node-only APIs (they run in the browser).

## 4. Runtime topology

No containers are used. Every process is a plain Node.js process started with npm scripts.

| Mode | Processes | Storage | Queue / bus | Claude |
|------|-----------|---------|-------------|--------|
| **Dev / demo (default)** | `server` (API + simulation + inline workers), `web` | In-memory stores, or the locally installed PostgreSQL via `DATABASE_URL` | In-process executor and event bus | Mock provider (zero tokens) unless `SIMULATION_MODE=live` |
| **Production (native processes)** | `web` (`next start`), `server` (API + simulation), optional extra `worker` processes | Natively installed PostgreSQL (+ pgvector if the extension is installed) | BullMQ + Redis Streams when a natively installed Redis is configured (`REDIS_URL`), otherwise in-process | Real Claude through gateway |

Adapters are selected by configuration (`STORAGE_DRIVER=memory|prisma`, `QUEUE_DRIVER=inline|bullmq`,
`EVENT_BUS=memory|redis`, `MEMORY_VECTOR_BACKEND=inprocess|pgvector`). Both paths implement the same ports, and
the engines never know which is active. Without Redis, the server runs decision jobs in-process with the same
idempotency, concurrency and budget guarantees; without pgvector, semantic retrieval uses in-process cosine
similarity over the agent's (small) memory set.

## 5. Core runtime model

### 5.1 Event-sourced simulation
* Every meaningful change is a `SimulationEvent` (see `04-event-schema.md`) appended to the run's log with a
  monotonically increasing `seq`.
* `sim-core` exports a pure reducer `project(state, event) → state`. The server uses it for authoritative state;
  the browser uses the same reducer to render live views and replays — so they cannot drift.
* Challenge-specific scenario state lives inside instance state; executors emit `object.state_changed` events
  carrying the resulting public patch, so clients never re-run challenge logic.
* Snapshots of the projection are stored every 500 events for fast seeking and crash recovery.

### 5.2 Simulation clock
`SimClock` advances simulated time as `wallDelta × speed` (speeds 0.5–8×) while running; it stops when paused.
Movement durations, action durations, time limits and NPC timers are expressed in sim-milliseconds and scheduled
on a priority queue. `step()` advances exactly one scheduled unit (timer or queued decision) while paused.
Claude latency is wall-clock time; agents show a *thinking* activity while a decision is in flight.

### 5.3 Authoritative movement
Agents choose destinations (`move_to(locationId | objectId | agentId)`). The engine computes the A* path on the
environment's navigation grid, derives duration from path length and walking speed, emits
`agent.movement_started` (with the full path) and schedules `agent.movement_completed`. Phaser interpolates along
the recorded path. Claude never computes coordinates, paths, collisions or frames.

## 6. Agent decision cycle

```mermaid
sequenceDiagram
  participant E as Engines (events)
  participant H as Harness
  participant M as Memory engine
  participant C as Context engine
  participant G as Claude gateway
  participant L as Budget ledger
  participant X as Executors
  E->>H: relevant event (trigger) for agent A
  H->>H: coalesce inbox → Observation
  H->>M: retrieve(A, observation, budget)
  H->>C: buildDecisionContext(A, phase, observation, memories)
  C-->>H: system blocks (cache markers) + user content + output schema + route
  H->>G: decide(request, idempotencyKey)
  G->>L: estimate + reserve(scopes)
  L-->>G: reservation or BudgetExhausted
  G->>G: Anthropic Messages API (structured output)
  G->>L: reconcile(actual usage)
  G-->>H: validated Decision (persisted before use)
  H->>H: semantic validation (phase, permissions, proximity, limits)
  H->>X: execute(action)
  X-->>E: events (planned → executing → completed/failed)
  H->>M: record episode / maybe schedule reflection
```

Triggers are event-driven only (challenge start, directed message, proposal, action completion/failure,
significant environment change, scheduled reflection checkpoint). Idle agents consume nothing.

## 7. Team formation

```mermaid
sequenceDiagram
  participant T as Tournament engine
  participant A as Agent A
  participant B as Agent B
  T->>A: challenge.announced (trigger)
  T->>B: challenge.announced (trigger)
  A->>T: propose_partnership(to=B, contribution, rationale)
  T->>B: proposal.created (trigger, targeted)
  B->>T: accept_proposal(p1)
  T->>T: transaction: A and B both unreserved? reserve both
  T-->>A: team.formed
  T-->>B: team.formed
  T->>T: withdraw other open proposals involving A or B (notify affected agents)
  T->>T: all survivors paired? → teams locked, negotiation stops immediately
```

If the negotiation budget (rounds, messages, calls, tokens, USD) is exhausted with unpaired agents, the run
pauses with `negotiation.stalled`. The administrator may extend the budget (agents continue autonomously) or
record the unresolved pairing and proceed (published rule §5 in `08-tournament-rules.md`). Teams are never
formed by the engine.

## 8. Challenge execution, evaluation, elimination and dissolution

1. `challenge.instances_created`: one isolated instance per team, all created from the same challenge seed
   (identical requirements, resources, information, constraints and evaluation criteria).
2. Instances run in parallel, sequentially, or hybrid (`maxConcurrentInstances`). Agents only see their
   instance; team channels are instance-scoped.
3. An instance ends on confirmed artifact submission, action/time limit, or stop.
4. Evaluation: deterministic validators + generic metrics + Claude subjective scoring with an identical
   prompt, rubric and model for every team; optional Opus adjudication for close checkpoint results.
5. Checkpoint challenges apply elimination (lowest-scoring partnership of that challenge, published tie-break).
6. Dissolution: every partnership is dissolved, temporary commitments cleared, survivors return to the society,
   eliminated agents move to the spectator lounge, memories and relationships are kept, next challenge is
   announced.

## 9. Budget-guarded request flow

`estimate (count_tokens or calibrated heuristic) → check request cap → reserve across scopes
(request, agent, negotiation, team, challenge, tournament, daily) → acquire concurrency slot → call →
persist output → reconcile with provider-reported usage → release`. Indeterminate failures (timeouts after
send) keep a conservative charge until reconciled. Budget exhaustion pauses new paid requests only; the
world keeps rendering.

## 10. Replay

Replay reads the persisted event log (paged) and feeds it through the same reducer at the selected speed. It
never calls Claude. A *fresh experiment* is a new run with its own seed and new model decisions.

## 11. Ports and adapters

| Port | Memory adapter (dev/tests) | Production adapter |
|------|---------------------------|--------------------|
| `EventStore` | `InMemoryEventStore` | Prisma `SimEvent` + `Snapshot` |
| `RequestStore` (idempotency + outputs + usage) | `InMemoryRequestStore` | Prisma `ModelRequest` |
| `LedgerStore` | `InMemoryLedgerStore` | Prisma `BudgetScope`/`BudgetReservation` (row locks) |
| `MemoryStore` | `InMemoryMemoryStore` (cosine in process) | Prisma `MemoryRecord` (+ pgvector when enabled) |
| `EmbeddingProvider` | `HashingEmbedder` (local, deterministic) | `HashingEmbedder` or optional local transformer model |
| `DecisionExecutor` | `InlineDecisionExecutor` (semaphore) | `BullMqDecisionExecutor` (jobId = idempotency key) |
| `EventBus` | `InMemoryEventBus` | Redis Streams publisher/consumer |
| `ImageProvider` | `ProceduralImageProvider` | `HttpImageProvider` (configurable endpoint) |
| `ClaudeTransport` | `MockClaudeProvider` (labelled, zero tokens) | `AnthropicTransport` (official SDK) |

## 12. Determinism and reproducibility

* Run seed recorded in `run.created`; per-challenge seed = hash(runSeed, challengeNumber); all instances of a
  challenge share it.
* Recorded per run: model IDs (verified through the Models API), prompt template versions and hashes, context
  configuration, budgets, environment versions, pricing version, preset.
* Exact replay is guaranteed for recorded runs. Fresh Claude runs are not deterministic and are never presented
  as such.

## 13. Pinned technology versions

| Concern | Choice | Note |
|---------|--------|------|
| Language | TypeScript 5.9 | TS 7 (native) exists; 5.9 kept for NestJS decorator metadata. |
| Runtime | Node.js ≥ 22 (tested on 24) | |
| AI SDK | `@anthropic-ai/sdk` 1.22 | Structured outputs via `output_config.format`. |
| Validation | Zod 4 | Same schemas validate model output, API DTOs and events. |
| Frontend | Next.js 16, React 19, Tailwind CSS 4, Recharts 3 | |
| Game engine | Phaser 3.90 | Final v3 release; Phaser 4 migration is a later option. |
| Backend | NestJS 11, Socket.IO 4 | |
| ORM / DB | Prisma 6, PostgreSQL 16+ with pgvector | |
| Queue / bus | BullMQ 5, ioredis 5, Redis Streams | |
| Tests | Vitest 3, Playwright | |

## 14. Known limitations (by design)

* Photo-to-pixel conversion depends on an external image provider; the built-in provider composes original
  chibi sprites from an editable appearance descriptor (it does not analyze photos). See `05`/`09`.
* The application budget is an internal safeguard, not a provider-side billing cap.
* Persona traits are AI interpretations of self-reported answers and are labelled as such.
