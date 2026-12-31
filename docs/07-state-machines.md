# Pixel Society — State Machines

All machines are implemented as explicit transition tables (`packages/tournament-engine/src/machines.ts`,
`packages/agent-harness/src/agent-state.ts`, `packages/claude-gateway/src/request-state.ts`). Illegal transitions
throw and are covered by tests.

## 1. Run

```mermaid
stateDiagram-v2
  [*] --> created
  created --> ready: rules published + agents spawned
  ready --> running: start
  running --> paused: pause / budget exhausted / negotiation stalled / provider failure
  paused --> running: resume (budget approved, stall resolved)
  running --> stopped: stop / emergency stop
  paused --> stopped: stop
  running --> completed: final challenge evaluated (or last configured challenge)
  stopped --> [*]
  completed --> [*]
```

Pause reasons are explicit (`admin`, `budget`, `negotiation_stalled`, `provider`, `step`). While paused the
clock is frozen, no new paid requests start, in-flight requests may finish (their results are persisted and
applied on resume), and the world keeps rendering.

## 2. Challenge cycle (inside `running`)

```mermaid
stateDiagram-v2
  [*] --> society
  society --> announced: announce challenge n
  announced --> negotiating
  negotiating --> teams_locked: every survivor paired
  negotiating --> stalled: budget/rounds exhausted with unpaired agents
  stalled --> negotiating: admin extends negotiation budget
  stalled --> teams_locked: admin records unresolved pairing and proceeds
  teams_locked --> executing: instances created
  executing --> evaluating: all instances completed
  evaluating --> eliminating: checkpoint challenge
  evaluating --> dissolving: non-checkpoint challenge
  eliminating --> dissolving
  dissolving --> society: partnerships dissolved, survivors returned
  dissolving --> [*]: final challenge → winners
```

## 3. Proposal

```mermaid
stateDiagram-v2
  [*] --> open
  open --> accepted: recipient accepts and reservation succeeds
  open --> rejected: recipient rejects
  open --> countered: recipient counters (new proposal opened in reverse direction)
  open --> withdrawn: proposer withdraws
  open --> invalidated: either party committed elsewhere
  open --> expired: negotiation closed
  open --> open: clarification requested (no state change, message only)
```

Acceptance is a transaction over both agents' reservations for the challenge (`UNIQUE(runId, challengeNumber,
agentId)` in the database; a single-writer critical section in memory).

## 4. Team

`forming → locked → executing → evaluated → dissolved` (or `eliminated` at a checkpoint). Teams exist for one
challenge only; a new challenge always starts with zero teams.

## 5. Instance

`pending → running → (submission_pending ⇄ running) → completed(reason) → evaluated`. Completion reasons:
`submitted`, `action_limit`, `time_limit`, `budget`, `stopped`.

## 6. Agent runtime (harness)

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> scheduled: trigger arrives
  scheduled --> deciding: slot + budget available
  deciding --> executing: valid decision
  deciding --> idle: decision failed (recorded)
  executing --> idle: action completed/failed
  executing --> waiting: wait action
  waiting --> scheduled: matching trigger / timeout
  idle --> suspended: run paused / eliminated
  suspended --> idle: resumed
```

Triggers arriving while `deciding` or `executing` are queued and coalesced into the next observation.

## 7. Action

`planned (decision recorded) → executing (action_started) → completed | failed`. Long actions (movement,
reading, assembling) complete on a sim-clock timer.

## 8. Model request

`created → reserved → in_flight → succeeded | refused | failed | canceled | indeterminate`, with
`reserved → rejected_budget` when the ledger refuses. A request whose idempotency key already succeeded short-
circuits to `succeeded` with the stored output (no call).

## 9. Budget reservation

`held → settled` (actual cost applied) or `held → released` (call never sent). Indeterminate requests settle at the
conservative estimate and can be re-settled by an administrator after provider reconciliation.
