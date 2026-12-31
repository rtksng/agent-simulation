# Pixel Society — Event Schema

Events are the single source of truth for everything observable. They are defined as a Zod discriminated union in
`packages/shared/src/events.ts`; the reducer in `packages/sim-core/src/projection.ts` folds them into the world
projection used by the server, the live UI and replay.

## 1. Envelope

```ts
interface SimulationEvent<T extends EventType = EventType> {
  id: string;            // uuid v4
  runId: string;
  seq: number;           // 1-based, gap-free, strictly increasing per run
  simTime: number;       // simulated ms since run start
  wallTime: string;      // ISO-8601
  type: T;
  actor: { kind: 'system' | 'agent' | 'admin' | 'npc' | 'evaluator'; id?: string };
  visibility: {
    scope: 'public' | 'instance' | 'private' | 'admin';
    instanceId?: string; // for instance-scoped events
    agentIds?: string[]; // for private events: the agents who may perceive it
  };
  causationId?: string;  // id of the event or decision that caused this event
  correlationId?: string;// groups events of one decision/action
  schemaVersion: 1;
  payload: PayloadOf<T>;
}
```

### Visibility semantics
| Scope | Spectators | Administrators | Agents (context building) |
|-------|-----------|----------------|---------------------------|
| `public` | ✔ | ✔ | Agents who could perceive it (location / announcement rules) |
| `instance` | ✔ (team view) | ✔ | Only members of that instance |
| `private` | Redacted (metadata only) | ✔ (audited inspection) | Only `agentIds` |
| `admin` | ✘ | ✔ | ✘ |

Agents never read the event log directly. The context engine derives each agent's observations from events using
these rules plus physical perception rules (same location, proximity).

### Ordering, idempotency and delivery
* `seq` is assigned by the run's single writer (the simulation runtime). Persisting events and publishing them is
  done in that order; consumers deduplicate by `(runId, seq)`.
* WebSocket clients may receive duplicates after reconnect; they ignore any `seq ≤ lastApplied`.
* Rendering failures never cause re-execution; the event log is immutable.

## 2. Event catalogue

### Run lifecycle
| Type | Actor | Visibility | Payload |
|------|-------|-----------|---------|
| `run.created` | admin | public | `name, mode, preset, simulationMode, executionMode, seed, configSummary` |
| `run.rules_published` | system | public | `rulesVersion, rulesHash` |
| `run.status_changed` | system/admin | public | `status ('idle'│'running'│'paused'│'stopped'│'completed'), reason?` |
| `run.speed_changed` | admin | public | `speed` |
| `run.completed` | system | public | `winnerAgentIds, finalChallengeNumber` |
| `admin.intervention` | admin | public | `kind, details` (every administrative change is recorded) |

### Agents and world
| Type | Actor | Visibility | Payload |
|------|-------|-----------|---------|
| `agent.spawned` | system | public | `agentId, displayName, spriteKey, environmentId, position, facing, status, publicSummary` |
| `agent.environment_changed` | system | public | `agentId, fromEnvironmentId, toEnvironmentId, position` |
| `agent.movement_started` | agent | public/instance | `agentId, environmentId, path [[x,y]…], durationMs, destination {kind, id, label}` |
| `agent.movement_completed` | system | public/instance | `agentId, environmentId, position, facing` |
| `agent.activity_changed` | system | public/instance | `agentId, activity, label?, targetId?` |
| `agent.status_changed` | system | public | `agentId, status ('active'│'eliminated'│'winner'), reason?` |
| `agent.decision_started` | agent | public/instance | `agentId, decisionId, purpose, model, triggerSummary` |
| `agent.decision_completed` | agent | public/instance | `agentId, decisionId, actionType, rationale (≤ 200 chars), mock, modelRequestId` |
| `agent.decision_failed` | system | public/instance | `agentId, decisionId, reason ('budget'│'refusal'│'schema'│'timeout'│'provider'│'canceled')` |
| `agent.action_started` | agent | public/instance | `agentId, actionId, decisionId, actionType, params` (status *executing*) |
| `agent.action_completed` | system | public/instance | `agentId, actionId, actionType, resultSummary` |
| `agent.action_failed` | system | public/instance | `agentId, actionId, actionType, stage ('validation'│'execution'), reason` |

A decision whose `agent.decision_completed` has no matching `action_started` is *planned*; `action_started` →
*executing*; `action_completed` / `action_failed` → terminal. The UI uses exactly these four states.

### Communication
| Type | Actor | Visibility | Payload |
|------|-------|-----------|---------|
| `message.sent` | agent | public (`public`/`announcement`), instance (`team`), private (`private`) | `messageId, from, channel, to[], environmentId, instanceId?, locationId?, text, kind ('chat'│'question'│'answer'│'volunteer'│'recommendation'│'clarification'│'help_request'), replyTo?` |
| `conversation.started` | agent | public | `conversationId, participants, environmentId` |
| `conversation.ended` | system | public | `conversationId, reason` |

### Tournament and team formation
| Type | Actor | Visibility | Payload |
|------|-------|-----------|---------|
| `round.changed` | system | public | `roundName, challengeNumbers, expectedAgents` |
| `challenge.announced` | system | public | `challengeNumber, challengeId, title, roundName, checkpoint, survivingAgentIds, briefSummary` |
| `negotiation.started` | system | public | `challengeNumber, limits` |
| `proposal.created` | agent | private (from, to) | `proposalId, challengeNumber, from, to, contribution, strengths, rationale, counterOf?` |
| `proposal.accepted` / `proposal.rejected` / `proposal.countered` / `proposal.withdrawn` / `proposal.clarification_requested` | agent | private | `proposalId, by, reason?, counterProposalId?, question?` |
| `proposal.invalidated` / `proposal.expired` | system | private | `proposalId, reason ('party_committed'│'negotiation_closed'│'limit')` |
| `team.formed` | system | public | `teamId, challengeNumber, members [a, b], proposalId` |
| `team.responsibilities_set` | agent | instance | `teamId, responsibilities [{agentId, items[]}], by` |
| `negotiation.stalled` | system | public | `challengeNumber, unpairedAgentIds, reason` |
| `negotiation.extended` | admin | public | `challengeNumber, extraRounds, extraUsd` |
| `negotiation.completed` | system | public | `challengeNumber, teams [{teamId, members}], unresolvedAgentIds` |

Proposal *contents* are private to the two parties; that a team formed is public.

### Challenge execution
| Type | Actor | Visibility | Payload |
|------|-------|-----------|---------|
| `challenge.instances_created` | system | public | `challengeNumber, seed, executionMode, instances [{instanceId, teamId, members, environmentId}]` |
| `instance.started` | system | instance | `instanceId, challengeNumber, teamId` |
| `instance.role_assigned` | agent | instance | `instanceId, agentId, role` |
| `object.state_changed` | agent/npc | instance | `instanceId, objectId, patch (public state only), summary` |
| `npc.state_changed` | npc | instance | `instanceId, npcId, state, line?` |
| `instance.progress` | system | instance | `instanceId, progress (0–1), milestones[]` |
| `artifact.submitted` | agent | instance | `instanceId, teamId, artifactId, by, artifact, pendingConfirmation` |
| `artifact.confirmed` / `artifact.revision_requested` | agent | instance | `instanceId, artifactId, by, note?` |
| `instance.completed` | system | instance | `instanceId, teamId, reason ('submitted'│'action_limit'│'time_limit'│'budget'│'stopped'), artifactId?` |

### Evaluation and progression
| Type | Actor | Visibility | Payload |
|------|-------|-----------|---------|
| `evaluation.completed` | evaluator | public | `challengeNumber, teamId, instanceId, dimensions {taskCompletion, solutionQuality, collaboration, resourceEfficiency, adaptability}, total, summary, evaluatorModel, mock` |
| `evaluation.adjudicated` | evaluator | public | `challengeNumber, teamIds, model, before, after` |
| `challenge.results` | system | public | `challengeNumber, ranking [{teamId, members, total, rank}]` |
| `elimination.applied` | system | public | `challengeNumber, teamId, agentIds, total, tieBreak?` |
| `partnerships.dissolved` | system | public | `challengeNumber, teamIds` |

### Memory, relationships and budget
| Type | Actor | Visibility | Payload |
|------|-------|-----------|---------|
| `memory.reflection_recorded` | agent | private (self) | `agentId, summary, challengeNumber?` |
| `relationship.updated` | system | private (self) | `agentId, otherAgentId, sentiment, delta, cause, evidenceEventIds` |
| `budget.warning` | system | admin | `scope, percentUsed` |
| `budget.exhausted` | system | public | `scope, limitUsd, spentUsd, reservedUsd, pendingWork` |
| `budget.limit_changed` | admin | public | `scope, oldLimitUsd, newLimitUsd` |

## 3. Projection

`project(state, event)` maintains: run status/clock, environments and agent positions/activities/movements, the
latest 200 messages per environment (private ones flagged), proposals, teams per challenge, instances with
public object state, progress and artifacts, evaluations, rankings, eliminations, winners, and the decision
lifecycle per agent. It is a pure function; replay = folding the persisted log.

## 4. Versioning

`schemaVersion` increments only on breaking payload changes. The reducer keeps upcasters for older versions so
old runs stay replayable.
