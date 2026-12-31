# Pixel Society — API Contract

Base URL: `/api`. JSON unless noted. All request and response bodies are validated with the Zod schemas exported
from `@pixel/shared` (`api.ts`), so client and server share one contract.

## 1. Conventions

* **Auth.** `POST /api/auth/login {password}` sets an httpOnly, SameSite=Strict session cookie (HMAC-signed,
  8 h). Roles: `admin` (everything) and `spectator` (anonymous; read-only public data). Endpoints marked 🔒
  require `admin`. Authorization is enforced server-side on every route and WebSocket subscription.
* **Errors.** `{ "error": { "code": "BUDGET_EXHAUSTED", "message": "…", "details": {…} } }` with an appropriate
  HTTP status. Codes: `VALIDATION_FAILED` 400, `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404,
  `CONFLICT` 409, `BUDGET_EXHAUSTED` 409, `RUN_STATE` 409, `RATE_LIMITED` 429, `INTERNAL` 500.
* **Pagination.** `?cursor=<opaque>&limit=<n>` → `{ items, nextCursor }`. Event pages use `fromSeq`.
* **Idempotency.** Mutating admin endpoints accept `Idempotency-Key`; repeats return the first response.
* **Audit.** Every 🔒 mutation writes an `AuditLog` row and, for run-affecting actions, an `admin.intervention`
  event.

## 2. Participants, questionnaire and personas

| Method | Path | Body / query | Response |
|--------|------|--------------|----------|
| POST 🔒 | `/participants/import` | multipart `file` (`.csv`/`.xlsx`), optional `mapping` JSON | `ImportReport {batchId, rows, imported, skippedNoConsent, duplicates, errors[], participants[]}` |
| GET 🔒 | `/participants` | `status?` | `ParticipantSummary[]` |
| GET 🔒 | `/participants/:id` | | `ParticipantDetail {participant, responses[], persona?, character?}` |
| PATCH 🔒 | `/participants/:id` | `{alias?, photoConsent?}` | `ParticipantDetail` |
| POST 🔒 | `/participants/:id/persona/generate` | `{mode: "sync" \| "batch"}` | `Persona` (sync) or `{batchJobId}` |
| POST 🔒 | `/personas/generate-all` | `{mode: "batch" \| "sync"}` | `{batchJobId?, queued}` |
| GET 🔒 | `/participants/:id/persona` | | `Persona` with evidence verification report |
| PUT 🔒 | `/participants/:id/persona` | `PersonaCorrection` (edited traits/summary) | new `Persona` version (`reviewed`) |
| POST 🔒 | `/participants/:id/persona/approve` | | `Persona` (`approved`) |
| POST 🔒 | `/participants/:id/activate` / `/deactivate` | | `ParticipantDetail` (activation requires consent + approved persona) |
| GET 🔒 | `/participants/:id/export` | | full JSON export of the participant's data |
| DELETE 🔒 | `/participants/:id` | `?confirm=true` | `{erased: true}` (irreversible erasure) |

## 3. Photos and characters

| Method | Path | Body | Response |
|--------|------|------|----------|
| POST 🔒 | `/photos` | multipart `file` (jpeg/png/webp ≤ 15 MB), `kind` | `Photo` |
| GET 🔒 | `/photos/:id/file` | | image bytes (private) |
| POST 🔒 | `/photos/:id/crops` | multipart `{participantId, rect, file (cropped PNG)}` | `PhotoCrop` |
| PUT 🔒 | `/participants/:id/appearance` | `AppearanceDescriptor` | `CharacterAsset` preview (not yet active) |
| POST 🔒 | `/participants/:id/character/generate` | `{provider?: "procedural" \| "http", regenerate?: boolean}` | `CharacterAsset` |
| POST 🔒 | `/participants/:id/character/activate` | `{assetId}` | `CharacterAsset` |
| GET | `/characters/:assetId/sprite.png` | | transparent sprite sheet (public within the app) |
| GET | `/characters/:assetId/meta` | | `SpriteSheetMeta` (frame size, animations, directions) |

## 4. Runs and simulation control

| Method | Path | Body | Response |
|--------|------|------|----------|
| POST 🔒 | `/runs` | `CreateRunRequest {name, mode, preset, simulationMode, executionMode, maxConcurrentInstances, seed?, budget {tournamentUsd, dailyUsd?, perChallengeUsd?, perAgentUsd?, perRequestUsd?}, challengeOrder?, participantIds?}` | `RunDetail` |
| GET | `/runs` | | `RunSummary[]` |
| GET | `/runs/:id` | | `RunDetail {run, projection summary, budgets, estimate}` |
| POST 🔒 | `/runs/:id/start` · `/pause` · `/resume` · `/stop` · `/step` | | `RunStatus` |
| POST 🔒 | `/runs/:id/emergency-stop` | | `RunStatus` (cancels in-flight requests, blocks new ones) |
| POST 🔒 | `/runs/:id/speed` | `{speed: 0.5 \| 1 \| 2 \| 4 \| 8}` | `RunStatus` |
| POST 🔒 | `/runs/:id/concurrency` | `{executionMode, maxConcurrentInstances}` | `RunStatus` |
| POST 🔒 | `/runs/:id/challenges/announce` | `{challengeNumber?}` (next by default) | `RunStatus` |
| POST 🔒 | `/runs/:id/negotiation/extend` | `{extraRounds, extraUsd}` | `RunStatus` |
| POST 🔒 | `/runs/:id/negotiation/proceed-unresolved` | `{confirm: true}` | `RunStatus` |
| POST 🔒 | `/runs/:id/budget/approve` | `{scope, newLimitUsd}` | `BudgetStatus` |
| POST 🔒 | `/runs/:id/memory/reset` | `{agentIds?, toSnapshot: "initial" \| "challengeStart"}` | `RunStatus` |
| POST 🔒 | `/runs/:id/custom-challenges` | `CustomChallengeDefinition` | `ChallengeSummary` |
| GET | `/runs/:id/estimate` | | `CostEstimate {low, expected, high, remaining, assumptions}` |

## 5. Events, replay and inspection

| Method | Path | Query | Response |
|--------|------|-------|----------|
| GET | `/runs/:id/events` | `fromSeq`, `limit ≤ 2000`, `types?`, `instanceId?` | `{events: SimulationEvent[], nextSeq}` (private payloads redacted for spectators) |
| GET | `/runs/:id/snapshot` | `atSeq?` | `{seq, state}` |
| GET | `/runs/:id/agents/:agentId` | | `AgentInspector {identity, publicProfile, persona (🔒 full), currentObjective, activity, memories (🔒), relationships, history}` |
| GET 🔒 | `/runs/:id/conversations/private` | `agentId?` | private messages (inspection is audited) |
| GET | `/runs/:id/artifacts/:artifactId` | | `Artifact` |
| GET | `/runs/:id/evaluations` | `challengeNumber?` | `Evaluation[]` |

## 6. Catalog, rules and settings

| Method | Path | Response |
|--------|------|----------|
| GET | `/rules` | Published tournament rules (version, hash, markdown, structured config). |
| GET | `/challenges` | `ChallengeSummary[]` (15 + custom) |
| GET | `/challenges/:number` | `ChallengeDetail` (brief, environment, objects, rubric) |
| GET 🔒 | `/settings/models` · PUT 🔒 | `ModelSettings {fast, primary, evaluator, presets, effort per route}` |
| POST 🔒 | `/settings/models/verify` | Models API capability report per configured model |
| GET 🔒 | `/pricing` · POST 🔒 `/pricing` | `PricingVersion[]` / new version |

## 7. Usage, analytics and export

| Method | Path | Response |
|--------|------|----------|
| GET | `/runs/:id/usage` | `UsageSummary {totals, byModel, byAgent, byTeam, byChallenge, byPurpose, remainingBudget, estimatedRemaining, savings}` |
| GET 🔒 | `/runs/:id/usage/requests` | paged `ModelRequestRecord[]` |
| GET 🔒 | `/runs/:id/usage/export.csv` | CSV of every request with tokens and cost |
| GET | `/runs/:id/analytics/relationships` | `{nodes, edges}` relationship graph |
| GET | `/runs/:id/analytics/partnerships` | partnership history (previous vs new partners) |
| GET | `/runs/:id/analytics/summary` | volunteer frequency, initiations, negotiation durations, scores |
| GET | `/analytics/compare?runIds=a,b` | experiment comparison report |
| GET 🔒 | `/runs/:id/export` | full experiment export (config, events, evaluations, usage) |
| GET 🔒 | `/audit-logs` | paged audit log |

## 8. WebSocket protocol (Socket.IO namespace `/sim`)

Client → server:

| Event | Payload | Notes |
|-------|---------|-------|
| `run:subscribe` | `{runId, sinceSeq?}` | Server replays missed events from `sinceSeq`, then streams live. |
| `run:unsubscribe` | `{runId}` | |

Server → client:

| Event | Payload | Notes |
|-------|---------|-------|
| `sim:events` | `{runId, events: SimulationEvent[]}` | Batched every ≤ 100 ms; ordered by `seq`; redacted by role. |
| `sim:status` | `RunStatus` | Phase, clock, speed, paused reason. |
| `sim:usage` | `UsageTicker` | Requests, tokens, cost, remaining budget (≤ 1/s). |
| `sim:alert` | `{level, code, message}` | Budget exhaustion, negotiation stall, provider errors. |

Clients are expected to be idempotent on `seq`: duplicates (e.g. after reconnect) are ignored, and rendering
failures never trigger model requests.
