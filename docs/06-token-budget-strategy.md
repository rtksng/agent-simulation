# Pixel Society — Token and Budget Strategy

The goal is authentic autonomous behaviour at a predictable cost. Default full-tournament budget: **$50 USD**.

## 1. Models

| Tier | Env var | Default ID | Role |
|------|---------|-----------|------|
| Fast | `CLAUDE_FAST_MODEL` | `claude-haiku-5-5` | Routine messages, light reflection, summaries, extraction |
| Primary | `CLAUDE_PRIMARY_MODEL` | `claude-sonnet-5-5` | Persona generation, partner choice, negotiation, planning, problem solving, subjective evaluation |
| Evaluator | `CLAUDE_EVALUATOR_MODEL` | `claude-opus-5-5` | Configured adjudication of close/disputed results, exceptional escalation |

IDs come from configuration. At startup (and on demand from *Model settings*) the gateway calls the Models API
(`GET /v1/models/{id}`) to confirm each configured model exists and to read its capabilities (structured outputs,
adaptive thinking, effort levels, context window, max output). A model that is missing or lacks structured
outputs blocks live mode with a clear error; nothing assumes availability permanently.

API behaviours the gateway relies on (verified 2026-12-17 against Anthropic's reference):
* Decisions use **structured outputs** (`output_config.format` with a JSON schema). Forced `tool_choice`
  (`any`/`tool`) is rejected by Sonnet 5.5 and Opus 5.5, so it is not used.
* **Thinking** stays adaptive (the default); depth and spend are controlled with `output_config.effort`
  (`low`…`max`). Effort is pinned per route because changing it invalidates prompt caches. Thinking tokens are
  billed as output and count toward `max_tokens`; thinking text is not requested or shown.
* No sampling parameters (`temperature` etc.) and no assistant prefill (both rejected by current models).
* `stop_reason: "refusal"` is handled before reading content. For Sonnet/Opus routes the gateway can opt into
  server-side fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`), and bills each attempt
  from `usage.iterations`. Haiku 5.5 has no server-side fallback; its refusals are recorded and the agent waits.

## 2. Pricing (configuration, not code)

Prices live in `config/pricing/*.json` (versioned, effective-dated) and are copied into the database as
`PricingVersion` rows; every usage record stores the pricing version used. Snapshot shipped as
`anthropic-2026-11` (source: Anthropic pricing as cached 2026-11-03 — re-verify before budgeting):

| Model | Input /MTok | Output /MTok | Cache write 5m | Cache write 1h | Cache read | Batch |
|-------|------------|-------------|----------------|----------------|-----------|-------|
| `claude-haiku-5-5` (prompt ≤ 100K) | $0.10 | $0.50 | $0.125 | $0.20 | $0.01 | 50% |
| `claude-haiku-5-5` (prompt > 100K) | $0.50 | $2.50 | $0.625 | $1.00 | $0.05 | 50% |
| `claude-sonnet-5-5` | $2.00 | $10.00 | $2.50 | $4.00 | $0.10 | 50% |
| `claude-opus-5-5` | $4.00 | $20.00 | $5.00 | $8.00 | $0.20 | 50% |

## 3. Routing policy

A *route* fixes model tier, effort and output cap. Routing is a pure function of the decision's purpose and
trigger, identical for every agent.

| Route | Purpose / trigger | Economy | **Balanced (default)** | Research |
|-------|-------------------|---------|------------------------|----------|
| `persona_generation` | Onboarding (batch when possible) | Sonnet · low · 6k | Sonnet · medium · 6k | Sonnet · medium · 6k |
| `challenge_assessment` | Challenge announced: suitability + partner evaluation | Haiku · low · 2k | Sonnet · low · 2k | Sonnet · medium · 3k |
| `negotiation` | Proposal / reply / clarification during negotiation | Haiku · low · 1.5k | Sonnet · low · 1.5k | Sonnet · low · 2k |
| `social_routine` | Casual society message, acknowledgement | Haiku · low · 800 | Haiku · low · 800 | Sonnet · low · 1k |
| `challenge_planning` | First decision inside an instance | Haiku · medium · 3k | Sonnet · medium · 3k | Sonnet · medium · 4k |
| `challenge_step` | Action result, environment change, artifact work | Haiku · low · 2.5k | Sonnet · low · 2.5k | Sonnet · medium · 3k |
| `challenge_routine` | Trigger is only a teammate chat line | Haiku · low · 1k | Haiku · low · 1k | Sonnet · low · 1.5k |
| `reflection_light` | Periodic lightweight reflection | Haiku · low · 800 | Haiku · low · 800 | Sonnet · low · 1k |
| `reflection_deep` | After a challenge / elimination | Haiku · low · 1.2k | Sonnet · low · 1.2k | Sonnet · medium · 1.5k |
| `memory_summary` | Summarize many episodic memories | Haiku · low · 800 | Haiku · low · 800 | Haiku · low · 800 |
| `evaluation_subjective` | Rubric scoring of one team's artifact | Sonnet · medium · 4k | Sonnet · high · 4k | Sonnet · high · 4k |
| `adjudication` | Close checkpoint result (margin < 3 pts) | disabled | Opus · high · 6k | Opus · high · 6k |

Escalation (bounded, configurable): a Haiku decision that fails schema/validation twice escalates that agent's
next decision to Sonnet once; at most `maxEscalationsPerAgentPerChallenge = 1`. **Single-model research mode**
forces every primary agent decision onto Sonnet for experimental consistency.

## 4. Event-driven requests

Requests happen only on triggers: challenge start, directed message, partnership invitation or response,
completion or failure of a meaningful action, significant environment change, important decision, scheduled
reflection checkpoint. Idle agents, waiting agents, ambient animation, movement, pathfinding, inventory,
reservations, validation, scheduling and replay consume no tokens. Multiple pending triggers for one agent are
coalesced into one observation; different agents are never combined into one completion.

## 5. Context budgets

| Section | Default target (tokens) | Strategy when over budget |
|---------|------------------------|---------------------------|
| Core rules + action guide (stable, shared) | 900–1,400 | Fixed text; versioned |
| Phase / challenge brief (stable per phase) | 300–800 | Authored, fixed per challenge |
| Compact persona (stable per agent) | 300–600 | Generated once at onboarding |
| Active scenario state | 200–500 | Visible objects only, compact notation |
| Recent relevant conversation | 200–600 | Newest first, relevance-filtered, truncated |
| Retrieved memories | 150–350 | Top-k by relevance × recency × importance |
| Proposals, relationships, limits | 100–300 | Only items involving the agent |
| Output (visible JSON) | 100–300 | Concise fields with hard character limits |

Estimates use a calibrated characters-per-token ratio (default 3.2 for the current tokenizer); requests whose
estimate exceeds `COUNT_TOKENS_THRESHOLD` (default 6,000) are measured with `count_tokens` first. Larger budgets are
allowed only for artifact-heavy routes.

## 6. Prompt caching

Prompt order: `system[0]` core rules (shared by all agents) → `system[1]` phase/challenge brief (shared by all
agents in that phase) → `system[2]` agent identity and compact persona (private) → one user message with the
dynamic observation. Explicit `cache_control` breakpoints sit at the end of each system block (3 of 4 allowed).

Why this order: the shared prefix (core + phase) is written once per phase and read by every agent; each agent's
private block is cached after it, so private content is never part of another agent's prefix. No timestamps, ids
or unsorted data appear in system blocks.

Policy (`CachePolicy`):
* Never mark a prefix shorter than the model's minimum cacheable length (512 tokens on the 5.5 models).
* The shared blocks are always marked during active phases (reused by many agents).
* The agent block is marked only if the agent is expected to make another request within the 5-minute TTL
  (active negotiation or challenge). The 5-minute TTL is used: requests that share a prefix arrive well under
  5 minutes apart during active phases.
* **Warm-up gate**: when many agents are triggered at once, the first request for a new shared prefix runs
  alone; the rest wait for it (bounded wait) so they read the cache instead of each paying a write.
* Usage tracking records `input_tokens`, `cache_creation_input_tokens` (5m/1h split when reported),
  `cache_read_input_tokens` and `output_tokens` per request. A dashboard alarm fires when an active route shows
  zero cache reads across repeated requests (silent invalidator).

## 7. Budget scopes and reservations

Scopes (each optional except tournament): `request`, `agent:<runId>:<agentId>`, `negotiation:<runId>:<n>`,
`team:<runId>:<teamId>`, `challenge:<runId>:<n>`, `tournament:<runId>`, `daily:<date>`.

Algorithm (one ledger transaction):
1. `maxCost` = uncached input estimate × input price + `max_tokens` × output price (+ cache-write premium on
   marked blocks). `expectedCost` uses calibrated averages.
2. Reject if `maxCost > requestLimit`.
3. For each applicable scope: reject if `spent + reserved + maxCost > limit` (reports the binding scope).
4. Add `maxCost` to `reserved` of every scope; persist the reservation; return its id.
5. After the call: remove the reservation, add the **actual** cost (from provider usage × pricing version) to
   `spent` of every scope.

Parallel requests therefore cannot collectively exceed a limit. Failure accounting: client errors before
processing (400/401/403/404/413) cost 0; 429 and 529 cost 0; refusals are billed per `usage`/`usage.iterations`;
timeouts and connection errors after sending are **indeterminate** and charged the full uncached input estimate
until reconciled.

When a tournament, daily or challenge scope cannot reserve: new paid requests pause, state is preserved, the world
keeps animating, `budget.exhausted` is emitted with the remaining work and an estimate of the budget required, and
the run waits for an administrator to approve a new limit (recorded as `budget.limit_changed`). The application
never raises a limit by itself.

Default limits (balanced): tournament $50, daily $50, per challenge $8, per negotiation $1.50, per team per
challenge $1.50, per agent $6, per request $0.30. All are editable before a run starts and, with explicit approval,
during a run.

## 8. Cost estimation and calibration

`TournamentEstimator` multiplies expected request counts by per-route token profiles and current prices:

* Agents per challenge: 14, 14, 14, 12, 12, 10, 10, 8, 8, 6, 6, 6, 4, 4, 4 (132 agent-task participations,
  66 team executions).
* Per agent per challenge: 1 assessment, 1.5 / 2.5 / 5 negotiation decisions (low/expected/high), 1 planning,
  6 / 9 / 14 challenge steps (25 % routine on the fast model), 1 deep reflection, 0.5 summaries.
* Per team: 1 subjective evaluation; adjudication for 2 teams at a checkpoint with probability 0.3.
* Persona generation: 14 (batch at 50 % when enabled).
* Cache behaviour: shared prefix read rate 85 % (expected), 60 % (high); agent-block writes once per agent per
  phase.

`npm run estimate` prints the current table. With the shipped pricing the balanced preset estimates
roughly **$8 (low) · $18 (expected) · $41 (high)** for a full 15-challenge tournament; research mode is roughly
2–3× higher. After each completed challenge the estimator replaces assumptions with observed per-route averages
and recomputes the remaining cost. A **calibration run** (Challenge 1 only) is supported: create a run with
`challengeOrder: [1]`, inspect the observed costs, then approve the rest.

## 9. Batch API

Used where waiting is acceptable: persona generation (default when generating all personas), post-tournament
analysis and offline re-evaluation. Never for live conversations or negotiation. Batch requests carry no
`fallbacks` parameter (unsupported there) and results are matched by `custom_id`.

## 10. Dashboard metrics

Total requests; input, output, cache-write and cache-read tokens; model distribution; cost per agent, team,
challenge and tournament; remaining budget; estimated remaining cost; refusal and failure counts; cache hit rate.
**Savings** are shown only against a defensible baseline: the same recorded requests priced without cache reads
(cache savings) and without batch discount (batch savings). CSV export contains every request.

## 11. Disclosure

Model choice, effort and token limits change simulated behaviour. Runs record their preset and routes, and
comparisons between runs with different presets are labelled as such.
