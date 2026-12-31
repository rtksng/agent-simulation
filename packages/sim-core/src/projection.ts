import type {
  ActivityKind,
  AgentStatus,
  AnyEvent,
  ChallengePhase,
  Channel,
  DimensionScores,
  ExecutionMode,
  Facing,
  MessageKind,
  PauseReason,
  RunStatus,
  SimulationEvent,
  Vec2,
} from '@pixel/shared';

/**
 * The world projection: a pure fold over the event log. The server uses it as authoritative read model; the
 * browser uses the same reducer for live rendering and zero-token replay.
 */

export type DecisionState = 'deciding' | 'planned' | 'executing' | 'completed' | 'failed';

export interface AgentView {
  agentId: string;
  displayName: string;
  spriteKey: string;
  status: AgentStatus;
  publicSummary: string;
  environmentId: string;
  position: Vec2;
  facing: Facing;
  activity: { kind: ActivityKind; label?: string; targetId?: string; since: number };
  movement: { path: Array<[number, number]>; startedAt: number; durationMs: number; destinationLabel: string } | null;
  decision: {
    decisionId: string;
    state: DecisionState;
    purpose?: string;
    model?: string;
    actionType?: string;
    rationale?: string;
    actionId?: string;
    reason?: string;
    mock?: boolean;
    simTime: number;
  } | null;
  teamId: string | null;
  instanceId: string | null;
}

export interface MessageView {
  seq: number;
  simTime: number;
  messageId: string;
  from: string;
  channel: Channel;
  to: string[];
  environmentId: string;
  instanceId?: string;
  text: string;
  kind: MessageKind;
}

export interface ProposalView {
  proposalId: string;
  challengeNumber: number;
  from: string;
  to: string;
  contribution: string;
  strengths: string;
  rationale: string;
  counterOf?: string;
  status: 'open' | 'accepted' | 'rejected' | 'countered' | 'withdrawn' | 'invalidated' | 'expired';
  createdSeq: number;
  resolvedSeq?: number;
}

export interface TeamView {
  teamId: string;
  challengeNumber: number;
  members: [string, string];
  responsibilities: Array<{ agentId: string; items: string[] }>;
  instanceId: string | null;
  status: 'locked' | 'executing' | 'evaluated' | 'dissolved' | 'eliminated';
  total: number | null;
}

export interface InstanceView {
  instanceId: string;
  challengeNumber: number;
  teamId: string;
  members: [string, string];
  environmentId: string;
  status: 'pending' | 'running' | 'completed' | 'evaluated';
  progress: number;
  milestones: string[];
  objects: Record<string, Record<string, unknown>>;
  objectSummaries: Record<string, string>;
  npcs: Record<string, { state: string; line?: string }>;
  roles: Record<string, string>;
  artifact: { artifactId: string; data: Record<string, unknown>; status: 'pending' | 'confirmed' | 'revision'; by: string } | null;
  completionReason: string | null;
  evaluation: { dimensions: DimensionScores; total: number; summary: string; mock: boolean } | null;
}

export interface RankingEntry {
  teamId: string;
  members: string[];
  total: number;
  rank: number;
}

export interface WorldState {
  runId: string;
  name: string;
  status: RunStatus;
  pauseReason: PauseReason | string | null;
  speed: number;
  simTime: number;
  lastSeq: number;
  mode: string;
  preset: string;
  simulationMode: string;
  executionMode: ExecutionMode;
  seed: number;
  phase: ChallengePhase;
  currentChallenge: number | null;
  currentChallengeTitle: string | null;
  roundName: string | null;
  agents: Record<string, AgentView>;
  messages: MessageView[];
  proposals: Record<string, ProposalView>;
  teams: Record<string, TeamView>;
  instances: Record<string, InstanceView>;
  results: Record<number, RankingEntry[]>;
  eliminations: Array<{ challengeNumber: number; teamId: string | null; agentIds: string[]; total: number; tieBreak?: { rule: string; detail: string } }>;
  winners: string[];
  /** Per-agent challenge history (individual performance record). */
  history: Record<string, Array<{ challengeNumber: number; teamId: string | null; partnerId: string | null; total: number | null }>>;
  announcements: Array<{ seq: number; simTime: number; text: string; kind: 'info' | 'challenge' | 'elimination' | 'budget' | 'admin' }>;
  conversations: Record<string, { participants: string[]; environmentId: string; active: boolean }>;
  budget: { exhausted: boolean; scope?: string; limitUsd?: number; spentUsd?: number; pendingWork?: string };
  rules: { version: string; hash: string } | null;
}

export const MAX_MESSAGES = 400;
const MAX_ANNOUNCEMENTS = 120;

export function createWorldState(runId = ''): WorldState {
  return {
    runId,
    name: '',
    status: 'created',
    pauseReason: null,
    speed: 1,
    simTime: 0,
    lastSeq: 0,
    mode: 'tournament',
    preset: 'balanced',
    simulationMode: 'mock',
    executionMode: 'parallel',
    seed: 0,
    phase: 'society',
    currentChallenge: null,
    currentChallengeTitle: null,
    roundName: null,
    agents: {},
    messages: [],
    proposals: {},
    teams: {},
    instances: {},
    results: {},
    eliminations: [],
    winners: [],
    history: {},
    announcements: [],
    conversations: {},
    budget: { exhausted: false },
    rules: null,
  };
}

function announce(state: WorldState, event: SimulationEvent, text: string, kind: WorldState['announcements'][number]['kind']) {
  state.announcements.push({ seq: event.seq, simTime: event.simTime, text, kind });
  if (state.announcements.length > MAX_ANNOUNCEMENTS) state.announcements.splice(0, state.announcements.length - MAX_ANNOUNCEMENTS);
}

function name(state: WorldState, agentId: string): string {
  return state.agents[agentId]?.displayName ?? agentId;
}

/**
 * Apply one event (mutates and returns `state`; callers that need immutability clone first).
 * Events with seq ≤ lastSeq are ignored, which makes the reducer idempotent for duplicate deliveries.
 */
export function project(state: WorldState, raw: SimulationEvent): WorldState {
  if (raw.seq <= state.lastSeq) return state;
  const event = raw as AnyEvent;
  state.lastSeq = event.seq;
  state.simTime = Math.max(state.simTime, event.simTime);
  if (!state.runId) state.runId = event.runId;

  switch (event.type) {
    case 'run.created': {
      const p = event.payload;
      state.name = p.name;
      state.mode = p.mode;
      state.preset = p.preset;
      state.simulationMode = p.simulationMode;
      state.executionMode = p.executionMode;
      state.seed = p.seed;
      break;
    }
    case 'run.rules_published':
      state.rules = { version: event.payload.rulesVersion, hash: event.payload.rulesHash };
      break;
    case 'run.status_changed':
      state.status = event.payload.status;
      state.pauseReason = event.payload.status === 'paused' ? (event.payload.reason ?? 'admin') : null;
      if (event.payload.status === 'running') state.budget.exhausted = false;
      break;
    case 'run.speed_changed':
      state.speed = event.payload.speed;
      break;
    case 'run.completed':
      state.status = 'completed';
      state.phase = 'completed';
      state.winners = event.payload.winnerAgentIds;
      for (const id of state.winners) if (state.agents[id]) state.agents[id]!.status = 'winner';
      if (state.winners.length) announce(state, event, `Winners: ${state.winners.map((w) => name(state, w)).join(' & ')}`, 'challenge');
      break;
    case 'admin.intervention':
      announce(state, event, `Administrator: ${event.payload.kind.replace(/_/g, ' ')}`, 'admin');
      break;

    case 'agent.spawned': {
      const p = event.payload;
      state.agents[p.agentId] = {
        agentId: p.agentId,
        displayName: p.displayName,
        spriteKey: p.spriteKey,
        status: p.status,
        publicSummary: p.publicSummary,
        environmentId: p.environmentId,
        position: { ...p.position },
        facing: p.facing,
        activity: { kind: 'idle', since: event.simTime },
        movement: null,
        decision: null,
        teamId: null,
        instanceId: null,
      };
      state.history[p.agentId] ??= [];
      break;
    }
    case 'agent.environment_changed': {
      const a = state.agents[event.payload.agentId];
      if (a) {
        a.environmentId = event.payload.toEnvironmentId;
        a.position = { ...event.payload.position };
        a.movement = null;
        a.instanceId = state.instances[event.payload.toEnvironmentId] ? event.payload.toEnvironmentId : null;
      }
      break;
    }
    case 'agent.movement_started': {
      const a = state.agents[event.payload.agentId];
      if (a) {
        a.movement = {
          path: event.payload.path,
          startedAt: event.simTime,
          durationMs: event.payload.durationMs,
          destinationLabel: event.payload.destination.label,
        };
        a.activity = { kind: 'walking', label: `to ${event.payload.destination.label}`, since: event.simTime };
      }
      break;
    }
    case 'agent.movement_completed': {
      const a = state.agents[event.payload.agentId];
      if (a) {
        a.position = { ...event.payload.position };
        a.facing = event.payload.facing;
        a.movement = null;
        if (a.activity.kind === 'walking') a.activity = { kind: 'idle', since: event.simTime };
      }
      break;
    }
    case 'agent.activity_changed': {
      const a = state.agents[event.payload.agentId];
      if (a) a.activity = { kind: event.payload.activity, label: event.payload.label, targetId: event.payload.targetId, since: event.simTime };
      break;
    }
    case 'agent.status_changed': {
      const a = state.agents[event.payload.agentId];
      if (a) a.status = event.payload.status;
      break;
    }
    case 'agent.decision_started': {
      const a = state.agents[event.payload.agentId];
      if (a) {
        a.decision = {
          decisionId: event.payload.decisionId,
          state: 'deciding',
          purpose: event.payload.purpose,
          model: event.payload.model,
          simTime: event.simTime,
        };
        if (!a.movement) a.activity = { kind: 'thinking', since: event.simTime };
      }
      break;
    }
    case 'agent.decision_completed': {
      const a = state.agents[event.payload.agentId];
      if (a) {
        a.decision = {
          ...(a.decision ?? { decisionId: event.payload.decisionId, simTime: event.simTime }),
          decisionId: event.payload.decisionId,
          state: 'planned',
          actionType: event.payload.actionType,
          rationale: event.payload.rationale,
          mock: event.payload.mock,
          simTime: event.simTime,
        };
        if (a.activity.kind === 'thinking') a.activity = { kind: 'idle', since: event.simTime };
      }
      break;
    }
    case 'agent.decision_failed': {
      const a = state.agents[event.payload.agentId];
      if (a) {
        a.decision = { decisionId: event.payload.decisionId, state: 'failed', reason: event.payload.reason, simTime: event.simTime };
        if (a.activity.kind === 'thinking') a.activity = { kind: 'idle', since: event.simTime };
      }
      break;
    }
    case 'agent.action_started': {
      const a = state.agents[event.payload.agentId];
      if (a && a.decision) {
        a.decision.state = 'executing';
        a.decision.actionId = event.payload.actionId;
        a.decision.actionType = event.payload.actionType;
      }
      break;
    }
    case 'agent.action_completed': {
      const a = state.agents[event.payload.agentId];
      if (a && a.decision && a.decision.actionId === event.payload.actionId) a.decision.state = 'completed';
      break;
    }
    case 'agent.action_failed': {
      const a = state.agents[event.payload.agentId];
      if (a && a.decision) {
        a.decision.state = 'failed';
        a.decision.reason = event.payload.reason;
      }
      break;
    }

    case 'message.sent': {
      const p = event.payload;
      state.messages.push({
        seq: event.seq,
        simTime: event.simTime,
        messageId: p.messageId,
        from: p.from,
        channel: p.channel,
        to: p.to,
        environmentId: p.environmentId,
        instanceId: p.instanceId,
        text: p.text,
        kind: p.kind,
      });
      if (state.messages.length > MAX_MESSAGES) state.messages.splice(0, state.messages.length - MAX_MESSAGES);
      break;
    }
    case 'conversation.started':
      state.conversations[event.payload.conversationId] = {
        participants: event.payload.participants,
        environmentId: event.payload.environmentId,
        active: true,
      };
      break;
    case 'conversation.ended': {
      const c = state.conversations[event.payload.conversationId];
      if (c) c.active = false;
      break;
    }

    case 'round.changed':
      state.roundName = event.payload.roundName;
      announce(state, event, `${event.payload.roundName} begins (${event.payload.expectedAgents} agents)`, 'info');
      break;
    case 'challenge.phase_changed':
      state.phase = event.payload.phase;
      if (event.payload.challengeNumber !== null) state.currentChallenge = event.payload.challengeNumber;
      break;
    case 'challenge.announced': {
      const p = event.payload;
      state.currentChallenge = p.challengeNumber;
      state.currentChallengeTitle = p.title;
      state.roundName = p.roundName;
      state.phase = 'announced';
      announce(state, event, `Challenge ${p.challengeNumber}: ${p.title}${p.checkpoint ? ' (elimination checkpoint)' : ''}`, 'challenge');
      break;
    }
    case 'negotiation.started':
      state.phase = 'negotiating';
      break;
    case 'proposal.created': {
      const p = event.payload;
      state.proposals[p.proposalId] = { ...p, status: 'open', createdSeq: event.seq };
      break;
    }
    case 'proposal.accepted':
    case 'proposal.rejected':
    case 'proposal.countered':
    case 'proposal.withdrawn':
    case 'proposal.invalidated':
    case 'proposal.expired': {
      const pr = state.proposals[event.payload.proposalId];
      if (pr) {
        pr.status = event.type.slice('proposal.'.length) as ProposalView['status'];
        pr.resolvedSeq = event.seq;
      }
      break;
    }
    case 'proposal.clarification_requested':
      break;
    case 'team.formed': {
      const p = event.payload;
      state.teams[p.teamId] = {
        teamId: p.teamId,
        challengeNumber: p.challengeNumber,
        members: p.members,
        responsibilities: [],
        instanceId: null,
        status: 'locked',
        total: null,
      };
      for (const m of p.members) {
        const a = state.agents[m];
        if (a) a.teamId = p.teamId;
      }
      announce(state, event, `${name(state, p.members[0])} & ${name(state, p.members[1])} formed a team`, 'info');
      break;
    }
    case 'team.responsibilities_set': {
      const t = state.teams[event.payload.teamId];
      if (t) t.responsibilities = event.payload.responsibilities;
      break;
    }
    case 'negotiation.stalled':
      state.phase = 'stalled';
      announce(state, event, `Negotiation stalled: ${event.payload.unpairedAgentIds.length} agents unpaired`, 'admin');
      break;
    case 'negotiation.extended':
      state.phase = 'negotiating';
      break;
    case 'negotiation.completed':
      state.phase = 'teams_locked';
      break;

    case 'challenge.instances_created': {
      const p = event.payload;
      for (const inst of p.instances) {
        state.instances[inst.instanceId] = {
          instanceId: inst.instanceId,
          challengeNumber: p.challengeNumber,
          teamId: inst.teamId,
          members: inst.members,
          environmentId: inst.environmentId,
          status: 'pending',
          progress: 0,
          milestones: [],
          objects: {},
          objectSummaries: {},
          npcs: {},
          roles: {},
          artifact: null,
          completionReason: null,
          evaluation: null,
        };
        const t = state.teams[inst.teamId];
        if (t) t.instanceId = inst.instanceId;
      }
      state.phase = 'executing';
      break;
    }
    case 'instance.started': {
      const inst = state.instances[event.payload.instanceId];
      if (inst) inst.status = 'running';
      const t = state.teams[event.payload.teamId];
      if (t) t.status = 'executing';
      break;
    }
    case 'instance.role_assigned': {
      const inst = state.instances[event.payload.instanceId];
      if (inst) inst.roles[event.payload.agentId] = event.payload.role;
      break;
    }
    case 'object.state_changed': {
      const inst = state.instances[event.payload.instanceId];
      if (inst) {
        inst.objects[event.payload.objectId] = { ...(inst.objects[event.payload.objectId] ?? {}), ...event.payload.patch };
        inst.objectSummaries[event.payload.objectId] = event.payload.summary;
      }
      break;
    }
    case 'npc.state_changed': {
      const inst = state.instances[event.payload.instanceId];
      if (inst) inst.npcs[event.payload.npcId] = { state: event.payload.state, line: event.payload.line };
      break;
    }
    case 'instance.progress': {
      const inst = state.instances[event.payload.instanceId];
      if (inst) {
        inst.progress = event.payload.progress;
        inst.milestones = event.payload.milestones;
      }
      break;
    }
    case 'artifact.submitted': {
      const inst = state.instances[event.payload.instanceId];
      if (inst)
        inst.artifact = {
          artifactId: event.payload.artifactId,
          data: event.payload.artifact,
          status: event.payload.pendingConfirmation ? 'pending' : 'confirmed',
          by: event.payload.by,
        };
      break;
    }
    case 'artifact.confirmed': {
      const inst = state.instances[event.payload.instanceId];
      if (inst?.artifact) inst.artifact.status = 'confirmed';
      break;
    }
    case 'artifact.revision_requested': {
      const inst = state.instances[event.payload.instanceId];
      if (inst?.artifact) inst.artifact.status = 'revision';
      break;
    }
    case 'instance.completed': {
      const inst = state.instances[event.payload.instanceId];
      if (inst) {
        inst.status = 'completed';
        inst.completionReason = event.payload.reason;
      }
      break;
    }

    case 'evaluation.completed': {
      const p = event.payload;
      const inst = state.instances[p.instanceId];
      if (inst) {
        inst.status = 'evaluated';
        inst.evaluation = { dimensions: p.dimensions, total: p.total, summary: p.summary, mock: p.mock };
      }
      const t = state.teams[p.teamId];
      if (t) {
        t.total = p.total;
        t.status = 'evaluated';
      }
      state.phase = 'evaluating';
      break;
    }
    case 'evaluation.adjudicated':
      announce(state, event, `Close result in challenge ${event.payload.challengeNumber}: adjudicated by ${event.payload.model}`, 'info');
      break;
    case 'challenge.results': {
      const p = event.payload;
      state.results[p.challengeNumber] = p.ranking;
      for (const r of p.ranking) {
        for (const m of r.members) {
          const partner = r.members.find((x) => x !== m) ?? null;
          (state.history[m] ??= []).push({ challengeNumber: p.challengeNumber, teamId: r.teamId, partnerId: partner, total: r.total });
        }
      }
      for (const m of p.unpairedAgentIds) {
        (state.history[m] ??= []).push({ challengeNumber: p.challengeNumber, teamId: null, partnerId: null, total: 0 });
      }
      break;
    }
    case 'elimination.applied': {
      const p = event.payload;
      state.eliminations.push({ challengeNumber: p.challengeNumber, teamId: p.teamId, agentIds: p.agentIds, total: p.total, tieBreak: p.tieBreak });
      for (const id of p.agentIds) {
        const a = state.agents[id];
        if (a) a.status = 'eliminated';
      }
      if (p.teamId && state.teams[p.teamId]) state.teams[p.teamId]!.status = 'eliminated';
      state.phase = 'eliminating';
      announce(state, event, `Eliminated after challenge ${p.challengeNumber}: ${p.agentIds.map((id) => name(state, id)).join(' & ')}`, 'elimination');
      break;
    }
    case 'partnerships.dissolved': {
      for (const teamId of event.payload.teamIds) {
        const t = state.teams[teamId];
        if (t && t.status !== 'eliminated') t.status = 'dissolved';
      }
      for (const a of Object.values(state.agents)) a.teamId = null;
      state.phase = 'society';
      announce(state, event, `All partnerships from challenge ${event.payload.challengeNumber} dissolved`, 'info');
      break;
    }

    case 'memory.reflection_recorded':
    case 'relationship.updated':
      break;
    case 'budget.warning':
      announce(state, event, `Budget ${event.payload.scope} at ${Math.round(event.payload.percentUsed)}%`, 'budget');
      break;
    case 'budget.exhausted':
      state.budget = {
        exhausted: true,
        scope: event.payload.scope,
        limitUsd: event.payload.limitUsd,
        spentUsd: event.payload.spentUsd,
        pendingWork: event.payload.pendingWork,
      };
      announce(state, event, `Budget limit reached (${event.payload.scope}); paid requests paused`, 'budget');
      break;
    case 'budget.limit_changed':
      state.budget = { exhausted: false };
      announce(state, event, `Budget ${event.payload.scope} raised to $${event.payload.newLimitUsd.toFixed(2)}`, 'budget');
      break;
    default: {
      // Unknown event types (newer schema) are ignored so old clients keep working.
      break;
    }
  }
  return state;
}

export function projectAll(events: SimulationEvent[], initial: WorldState = createWorldState()): WorldState {
  for (const e of events) project(initial, e);
  return initial;
}

/** Interpolated tile position of an agent at a sim time (for rendering and proximity estimates). */
export function agentPositionAt(agent: AgentView, simTime: number): { x: number; y: number } {
  const m = agent.movement;
  if (!m || m.path.length === 0) return { ...agent.position };
  const t = m.durationMs <= 0 ? 1 : Math.min(1, Math.max(0, (simTime - m.startedAt) / m.durationMs));
  const steps = m.path.length - 1;
  if (steps <= 0) return { x: m.path[0]![0], y: m.path[0]![1] };
  const f = t * steps;
  const i = Math.min(steps - 1, Math.floor(f));
  const frac = f - i;
  const [x0, y0] = m.path[i]!;
  const [x1, y1] = m.path[i + 1]!;
  return { x: x0 + (x1 - x0) * frac, y: y0 + (y1 - y0) * frac };
}
