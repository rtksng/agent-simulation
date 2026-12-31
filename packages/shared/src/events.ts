import { z } from 'zod';
import type { ActionType } from './actions';
import type {
  ActivityKind,
  AgentStatus,
  ChallengePhase,
  Channel,
  ExecutionMode,
  Facing,
  MessageKind,
  PauseReason,
  RunStatus,
  Vec2,
} from './domain';
import type { Dimension } from './constants';

/** Event catalogue (docs/04-event-schema.md). Payload shapes are typed; the envelope is validated at boundaries. */

export type ActorKind = 'system' | 'agent' | 'admin' | 'npc' | 'evaluator';
export type VisibilityScope = 'public' | 'instance' | 'private' | 'admin';

export interface Visibility {
  scope: VisibilityScope;
  instanceId?: string;
  agentIds?: string[];
}

export type DimensionScores = Record<Dimension, number>;

export interface ProposalPayload {
  proposalId: string;
  challengeNumber: number;
  from: string;
  to: string;
  contribution: string;
  strengths: string;
  rationale: string;
  counterOf?: string;
}

export interface EventPayloads {
  // Run lifecycle
  'run.created': {
    name: string;
    mode: string;
    preset: string;
    simulationMode: string;
    executionMode: ExecutionMode;
    seed: number;
    configSummary: Record<string, unknown>;
  };
  'run.rules_published': { rulesVersion: string; rulesHash: string };
  'run.status_changed': { status: RunStatus; reason?: PauseReason | string };
  'run.speed_changed': { speed: number };
  'run.completed': { winnerAgentIds: string[]; finalChallengeNumber: number | null };
  'admin.intervention': { kind: string; details: Record<string, unknown> };

  // Agents & world
  'agent.spawned': {
    agentId: string;
    displayName: string;
    spriteKey: string;
    environmentId: string;
    position: Vec2;
    facing: Facing;
    status: AgentStatus;
    publicSummary: string;
  };
  'agent.environment_changed': { agentId: string; fromEnvironmentId: string; toEnvironmentId: string; position: Vec2 };
  'agent.movement_started': {
    agentId: string;
    environmentId: string;
    path: Array<[number, number]>;
    durationMs: number;
    destination: { kind: 'location' | 'object' | 'agent' | 'tile'; id: string; label: string };
  };
  'agent.movement_completed': { agentId: string; environmentId: string; position: Vec2; facing: Facing };
  'agent.activity_changed': { agentId: string; activity: ActivityKind; label?: string; targetId?: string };
  'agent.status_changed': { agentId: string; status: AgentStatus; reason?: string };
  'agent.decision_started': { agentId: string; decisionId: string; purpose: string; model: string; triggerSummary: string };
  'agent.decision_completed': {
    agentId: string;
    decisionId: string;
    actionType: ActionType;
    rationale: string;
    mock: boolean;
    modelRequestId?: string;
  };
  'agent.decision_failed': {
    agentId: string;
    decisionId: string;
    reason: 'budget' | 'refusal' | 'schema' | 'timeout' | 'provider' | 'canceled' | 'limit';
    detail?: string;
  };
  'agent.action_started': {
    agentId: string;
    actionId: string;
    decisionId: string;
    actionType: ActionType;
    params: Record<string, unknown>;
  };
  'agent.action_completed': { agentId: string; actionId: string; actionType: ActionType; resultSummary: string };
  'agent.action_failed': {
    agentId: string;
    actionId: string;
    actionType: ActionType;
    stage: 'validation' | 'execution';
    reason: string;
  };

  // Communication
  'message.sent': {
    messageId: string;
    from: string;
    channel: Channel;
    to: string[];
    environmentId: string;
    instanceId?: string;
    locationId?: string;
    text: string;
    kind: MessageKind;
    replyTo?: string;
  };
  'conversation.started': { conversationId: string; participants: string[]; environmentId: string };
  'conversation.ended': { conversationId: string; reason: string };

  // Tournament
  'round.changed': { roundName: string; challengeNumbers: number[]; expectedAgents: number };
  'challenge.phase_changed': { challengeNumber: number | null; phase: ChallengePhase };
  'challenge.announced': {
    challengeNumber: number;
    challengeId: string;
    title: string;
    roundName: string;
    checkpoint: boolean;
    survivingAgentIds: string[];
    briefSummary: string;
  };
  'negotiation.started': { challengeNumber: number; limits: Record<string, number> };
  'proposal.created': ProposalPayload;
  'proposal.accepted': { proposalId: string; by: string; message?: string };
  'proposal.rejected': { proposalId: string; by: string; reason: string };
  'proposal.countered': { proposalId: string; by: string; counterProposalId: string };
  'proposal.withdrawn': { proposalId: string; by: string; reason?: string };
  'proposal.clarification_requested': { proposalId: string; by: string; question: string };
  'proposal.invalidated': { proposalId: string; reason: 'party_committed' | 'party_inactive' };
  'proposal.expired': { proposalId: string; reason: 'negotiation_closed' };
  'team.formed': { teamId: string; challengeNumber: number; members: [string, string]; proposalId: string };
  'team.responsibilities_set': {
    teamId: string;
    responsibilities: Array<{ agentId: string; items: string[] }>;
    by: string;
    note?: string;
  };
  'negotiation.stalled': { challengeNumber: number; unpairedAgentIds: string[]; reason: string };
  'negotiation.extended': { challengeNumber: number; extraRounds: number; extraUsd: number };
  'negotiation.completed': {
    challengeNumber: number;
    teams: Array<{ teamId: string; members: [string, string] }>;
    unresolvedAgentIds: string[];
  };

  // Challenge execution
  'challenge.instances_created': {
    challengeNumber: number;
    seed: number;
    executionMode: ExecutionMode;
    instances: Array<{ instanceId: string; teamId: string; members: [string, string]; environmentId: string }>;
  };
  'instance.started': { instanceId: string; challengeNumber: number; teamId: string };
  'instance.role_assigned': { instanceId: string; agentId: string; role: string };
  'object.state_changed': { instanceId: string; objectId: string; patch: Record<string, unknown>; summary: string };
  'npc.state_changed': { instanceId: string; npcId: string; state: string; line?: string };
  'instance.progress': { instanceId: string; progress: number; milestones: string[] };
  'artifact.submitted': {
    instanceId: string;
    teamId: string;
    artifactId: string;
    by: string;
    artifact: Record<string, unknown>;
    pendingConfirmation: boolean;
  };
  'artifact.confirmed': { instanceId: string; artifactId: string; by: string };
  'artifact.revision_requested': { instanceId: string; artifactId: string; by: string; note: string };
  'instance.completed': {
    instanceId: string;
    teamId: string;
    reason: 'submitted' | 'action_limit' | 'time_limit' | 'budget' | 'stopped';
    artifactId?: string;
  };

  // Evaluation & progression
  'evaluation.completed': {
    challengeNumber: number;
    teamId: string;
    instanceId: string;
    members: string[];
    dimensions: DimensionScores;
    total: number;
    summary: string;
    evaluatorModel: string;
    mock: boolean;
  };
  'evaluation.adjudicated': {
    challengeNumber: number;
    teamIds: string[];
    model: string;
    before: Record<string, number>;
    after: Record<string, number>;
  };
  'challenge.results': {
    challengeNumber: number;
    ranking: Array<{ teamId: string; members: string[]; total: number; rank: number }>;
    unpairedAgentIds: string[];
  };
  'elimination.applied': {
    challengeNumber: number;
    teamId: string | null;
    agentIds: string[];
    total: number;
    tieBreak?: { rule: string; detail: string };
  };
  'partnerships.dissolved': { challengeNumber: number; teamIds: string[] };

  // Memory & budget
  'memory.reflection_recorded': { agentId: string; summary: string; challengeNumber?: number };
  'relationship.updated': {
    agentId: string;
    otherAgentId: string;
    sentiment: number;
    delta: number;
    cause: string;
    evidenceEventIds: string[];
  };
  'budget.warning': { scope: string; percentUsed: number };
  'budget.exhausted': {
    scope: string;
    limitUsd: number;
    spentUsd: number;
    reservedUsd: number;
    pendingWork: string;
    estimatedRequiredUsd?: number;
  };
  'budget.limit_changed': { scope: string; oldLimitUsd: number | null; newLimitUsd: number };
}

export type EventType = keyof EventPayloads;

export interface SimulationEvent<T extends EventType = EventType> {
  id: string;
  runId: string;
  seq: number;
  simTime: number;
  wallTime: string;
  type: T;
  actor: { kind: ActorKind; id?: string };
  visibility: Visibility;
  causationId?: string;
  correlationId?: string;
  schemaVersion: 1;
  payload: EventPayloads[T];
}

/** A union of every concrete event, enabling `switch (event.type)` narrowing. */
export type AnyEvent = { [K in EventType]: SimulationEvent<K> }[EventType];

/** Draft accepted by the event writer (it assigns id, seq, times). */
export interface EventDraft<T extends EventType = EventType> {
  type: T;
  payload: EventPayloads[T];
  actor?: { kind: ActorKind; id?: string };
  visibility?: Visibility;
  causationId?: string;
  correlationId?: string;
}

export const SimulationEventEnvelopeSchema = z.object({
  id: z.string(),
  runId: z.string(),
  seq: z.number().int().positive(),
  simTime: z.number().nonnegative(),
  wallTime: z.string(),
  type: z.string(),
  actor: z.object({ kind: z.enum(['system', 'agent', 'admin', 'npc', 'evaluator']), id: z.string().optional() }),
  visibility: z.object({
    scope: z.enum(['public', 'instance', 'private', 'admin']),
    instanceId: z.string().optional(),
    agentIds: z.array(z.string()).optional(),
  }),
  causationId: z.string().optional(),
  correlationId: z.string().optional(),
  schemaVersion: z.literal(1),
  payload: z.record(z.string(), z.unknown()),
});

export function isEventOfType<T extends EventType>(event: SimulationEvent, type: T): event is SimulationEvent<T> {
  return event.type === type;
}

/** Redact an event for a viewer role (spectators never see private payloads or admin events). */
export function redactEventForSpectator(event: SimulationEvent): SimulationEvent | null {
  if (event.visibility.scope === 'admin') return null;
  if (event.visibility.scope !== 'private') return event;
  if (event.type === 'message.sent') {
    const p = event.payload as EventPayloads['message.sent'];
    return { ...event, payload: { ...p, text: '[private message]' } } as SimulationEvent;
  }
  if (event.type === 'proposal.created') {
    const p = event.payload as ProposalPayload;
    return {
      ...event,
      payload: { ...p, contribution: '[private]', strengths: '[private]', rationale: '[private]' },
    } as SimulationEvent;
  }
  if (event.type === 'memory.reflection_recorded') {
    const p = event.payload as EventPayloads['memory.reflection_recorded'];
    return { ...event, payload: { ...p, summary: '[private reflection]' } } as SimulationEvent;
  }
  if (event.type === 'proposal.rejected') {
    const p = event.payload as EventPayloads['proposal.rejected'];
    return { ...event, payload: { ...p, reason: '[private]' } } as SimulationEvent;
  }
  if (event.type === 'proposal.clarification_requested') {
    const p = event.payload as EventPayloads['proposal.clarification_requested'];
    return { ...event, payload: { ...p, question: '[private]' } } as SimulationEvent;
  }
  return event;
}
