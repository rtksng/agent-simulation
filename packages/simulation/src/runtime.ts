import {
  ACTION_PROFILES,
  ADJUDICATION_MARGIN,
  argsToRecord,
  DEFAULT_CHALLENGE_LIMITS,
  isCheckpoint,
  newId,
  RULES_VERSION,
  RunConfigSchema,
  SOCIETY_ENVIRONMENT_ID,
  truncate,
  type ActionProfile,
  type ActionType,
  type ActivityKind,
  type AgentAction,
  type AnyEvent,
  type ChallengePhase,
  type Decision,
  type EventDraft,
  type EventType,
  type Facing,
  type PauseReason,
  type Persona,
  type RouteName,
  type RunConfig,
  type RunConfigInput,
  type RunStatusDto,
  type SimulationEvent,
  type Vec2,
  type Visibility,
} from '@pixel/shared';
import {
  createWorldState,
  deriveSeed,
  facingBetween,
  findProp,
  isAdjacentToRect,
  NavGrid,
  pathDurationMs,
  project,
  SimClock,
  TimerQueue,
  zoneAt,
  type ClockSource,
  type EnvironmentDefinition,
  type WorldState,
} from '@pixel/sim-core';
import {
  ChallengeInstance,
  getChallenge,
  SOCIETY_ENVIRONMENT,
  SPECTATOR_SEATS,
  workstationSeat,
  type ChallengeModule,
} from '@pixel/challenge-engine';
import type { ClaudeGateway, GatewayFailure, BudgetScopeRef } from '@pixel/claude-gateway';
import { estimateWithRemaining, type ScopeKind } from '@pixel/token-management';
import { MemoryEngine, ReflectionSchema, type MemoryStore, type Reflection } from '@pixel/memory-engine';
import { CommunicationEngine, type DeliveredMessage, type Perception } from '@pixel/communication-engine';
import { buildDecisionContext, CONTEXT_PROMPT_VERSION, REFLECTION_SYSTEM, type DecisionContextInput } from '@pixel/context-engine';
import {
  InstanceScheduler,
  modePolicy,
  PhaseMachine,
  rankTeams,
  roundChallengesFor,
  roundNameFor,
  selectElimination,
  selectWinners,
  TeamFormation,
  challengeOrder,
  type TeamResult,
} from '@pixel/tournament-engine';
import { EVALUATION_PROMPT_VERSION, EvaluationEngine, type GenericMetrics, type TeamEvaluation, type TeamEvaluationInput } from '@pixel/evaluation-engine';
import { AgentHarness, type ExecutionOutcome, type HarnessHost, type InboxItem, type Observation, type PreparedDecision } from '@pixel/agent-harness';
import { InMemoryEventStore, formatSimClock, type EventStore } from './stores';
import { mockNegotiationDecision } from './mock-policies';

export interface RuntimeParticipant {
  agentId: string;
  participantId: string;
  displayName: string;
  spriteKey: string;
  persona: Pick<Persona, 'compactSummary' | 'publicCapabilitySummary' | 'workingStyle'>;
}

export interface RuntimeDeps {
  gateway: ClaudeGateway;
  eventStore?: EventStore;
  memoryStore?: MemoryStore;
  clock?: ClockSource;
  /** Headless fast-forward: jump simulated time to the next timer when nothing else is happening. */
  fastForward?: boolean;
  rulesHash?: string;
  logger?: { info(msg: string, meta?: unknown): void; warn(msg: string, meta?: unknown): void };
}

type TimerPayload =
  | { kind: 'move_done'; agentId: string; envId: string; to: Vec2; facing: Facing; after: AfterMove }
  | { kind: 'action_done'; agentId: string; actionId: string; actionType: ActionType; text: string; ok: boolean; summary: string }
  | { kind: 'instance_deadline'; instanceId: string }
  | { kind: 'announce_next' }
  | { kind: 'activity_idle'; agentId: string };

type AfterMove =
  | { kind: 'arrive'; actionId: string; label: string }
  | { kind: 'interact'; actionId: string; objectId: string; action: string; args: Record<string, string> }
  | { kind: 'conversation'; actionId: string; withId: string; opening: string }
  | { kind: 'system' };

interface PhaseCounters {
  decisions: Map<string, number>;
  firstDecisionDone: Set<string>;
}

const BUDGET_DEFAULTS = {
  economy: { perChallengeUsd: 3, perNegotiationUsd: 0.5, perTeamUsd: 0.5, perAgentUsd: 2 },
  balanced: { perChallengeUsd: 8, perNegotiationUsd: 1.5, perTeamUsd: 1.5, perAgentUsd: 6 },
  research: { perChallengeUsd: 16, perNegotiationUsd: 3, perTeamUsd: 3, perAgentUsd: 12 },
} as const;

/**
 * Composition root of one simulation run: the authoritative world, the event log, every engine and the agent
 * harness. All state changes are events; the projection is rebuilt from them for clients and replay.
 */
export class SimulationRuntime {
  readonly runId: string;
  readonly config: RunConfig;
  readonly seed: number;
  state: WorldState = createWorldState();
  readonly memory: MemoryEngine;
  readonly comm: CommunicationEngine;
  readonly harness: AgentHarness;
  readonly evaluation: EvaluationEngine;
  readonly eventStore: EventStore;
  readonly gateway: ClaudeGateway;

  private readonly clock: SimClock;
  private readonly timers = new TimerQueue<TimerPayload>();
  private readonly participants = new Map<string, RuntimeParticipant>();
  private readonly environments = new Map<string, EnvironmentDefinition>();
  private readonly grids = new Map<string, NavGrid>();
  private readonly instances = new Map<string, ChallengeInstance<unknown>>();
  private readonly instanceByAgent = new Map<string, string>();
  private readonly listeners = new Set<(events: SimulationEvent[]) => void>();
  private readonly phase = new PhaseMachine();
  private readonly order: number[];
  private readonly perceived = new Map<string, Array<{ eventId: string; simTime: number; text: string }>>();
  private readonly detailNext = new Set<string>();
  private readonly instanceSteps = new Map<string, number>();
  private readonly lastResults = new Map<string, string>();
  private readonly persistQueue: SimulationEvent[] = [];
  private readonly fastForward: boolean;
  private readonly logger: NonNullable<RuntimeDeps['logger']>;
  private seq = 0;
  private challengeIndex = -1;
  private currentModule: ChallengeModule<unknown> | null = null;
  private formation: TeamFormation | null = null;
  private scheduler: InstanceScheduler | null = null;
  private counters: PhaseCounters = { decisions: new Map(), firstDecisionDone: new Set() };
  private nudges = 0;
  private evaluating = false;
  private paused = true;
  private stopped = false;
  private budgetBlocked = false;
  private persisting: Promise<void> = Promise.resolve();
  private loop: ReturnType<typeof setInterval> | null = null;
  private negotiationLimits: RunConfig['negotiation'];
  private initialMemory: ReturnType<MemoryEngine['exportState']> | null = null;
  private snapshotEvery = 500;
  private ticking = false;

  constructor(runId: string, configInput: RunConfigInput, participants: RuntimeParticipant[], deps: RuntimeDeps) {
    this.runId = runId;
    this.config = RunConfigSchema.parse(configInput);
    this.seed = this.config.seed ?? deriveSeed(runId, 'seed');
    this.gateway = deps.gateway;
    this.eventStore = deps.eventStore ?? new InMemoryEventStore();
    this.fastForward = deps.fastForward ?? false;
    this.logger = deps.logger ?? { info: () => undefined, warn: () => undefined };
    this.clock = new SimClock(deps.clock);
    this.order = challengeOrder(this.config.challengeOrder);
    this.negotiationLimits = { ...this.config.negotiation };
    this.state = createWorldState(runId);
    for (const p of participants) this.participants.set(p.agentId, p);
    this.registerEnvironment(SOCIETY_ENVIRONMENT);
    this.memory = new MemoryEngine(runId, deps.memoryStore, undefined, () => Date.now());
    this.comm = new CommunicationEngine(this.perception());
    this.evaluation = new EvaluationEngine(this.gateway, {
      runId,
      preset: this.config.preset,
      singleModelResearch: this.config.singleModelResearch,
      scopes: (n, teamId) => [this.scope('tournament'), this.scope('challenge', n), this.scope('team', teamId)],
    });
    this.harness = new AgentHarness(this.host(), this.gateway, {
      runId,
      preset: this.config.preset,
      singleModelResearch: this.config.singleModelResearch,
      maxConcurrentDecisions: Math.max(1, this.gateway.config.maxConcurrentRequests * (this.gateway.mode === 'mock' ? 4 : 1)),
    });
  }

  // ───────────────────────── Setup ─────────────────────────

  /** Emit the run's opening events (rules, spawns) and configure budgets. Call once before start(). */
  async initialize(): Promise<void> {
    const budgets = { ...BUDGET_DEFAULTS[this.config.preset], ...this.definedBudget() };
    await this.gateway.ledger.configureScope(this.scope('tournament').key, 'tournament', this.config.budget.tournamentUsd, this.runId);
    for (const agentId of this.participants.keys()) await this.gateway.ledger.configureScope(this.scope('agent', agentId).key, 'agent', budgets.perAgentUsd ?? null, this.runId);
    this.emit({
      type: 'run.created',
      payload: {
        name: this.config.name,
        mode: this.config.mode,
        preset: this.config.preset,
        simulationMode: this.config.simulationMode,
        executionMode: this.config.executionMode,
        seed: this.seed,
        configSummary: {
          challengeOrder: this.order,
          budget: { ...this.config.budget, ...budgets },
          negotiation: this.config.negotiation,
          models: this.gateway.config.models,
          gatewayMode: this.gateway.mode,
          singleModelResearch: this.config.singleModelResearch,
          pricingVersion: this.gateway.pricing.version,
          promptVersions: { context: CONTEXT_PROMPT_VERSION, decision: 'decision-v1', evaluation: EVALUATION_PROMPT_VERSION, persona: 'persona-v1' },
          rulesVersion: RULES_VERSION,
        },
      },
      actor: { kind: 'admin' },
    });
    this.emit({ type: 'run.rules_published', payload: { rulesVersion: RULES_VERSION, rulesHash: 'published' }, actor: { kind: 'system' } });
    const ids = [...this.participants.keys()].sort();
    ids.forEach((agentId, i) => {
      const p = this.participants.get(agentId)!;
      const pos = workstationSeat(i);
      this.emit({
        type: 'agent.spawned',
        payload: {
          agentId,
          displayName: p.displayName,
          spriteKey: p.spriteKey,
          environmentId: SOCIETY_ENVIRONMENT_ID,
          position: pos,
          facing: 'up',
          status: 'active',
          publicSummary: truncate(p.persona.publicCapabilitySummary, 420),
        },
        actor: { kind: 'system' },
      });
      this.harness.register(agentId);
      this.perceived.set(agentId, []);
    });
    this.initialMemory = this.memory.exportState();
    this.emit({ type: 'run.status_changed', payload: { status: 'ready' }, actor: { kind: 'system' } });
    await this.flush();
  }

  private definedBudget(): Partial<Record<'perChallengeUsd' | 'perNegotiationUsd' | 'perTeamUsd' | 'perAgentUsd', number>> {
    const b = this.config.budget;
    const out: Partial<Record<'perChallengeUsd' | 'perNegotiationUsd' | 'perTeamUsd' | 'perAgentUsd', number>> = {};
    if (b.perChallengeUsd !== undefined) out.perChallengeUsd = b.perChallengeUsd;
    if (b.perNegotiationUsd !== undefined) out.perNegotiationUsd = b.perNegotiationUsd;
    if (b.perTeamUsd !== undefined) out.perTeamUsd = b.perTeamUsd;
    if (b.perAgentUsd !== undefined) out.perAgentUsd = b.perAgentUsd;
    return out;
  }

  private budgets() {
    return { ...BUDGET_DEFAULTS[this.config.preset], ...this.definedBudget() };
  }

  scope(kind: 'tournament' | 'agent' | 'challenge' | 'negotiation' | 'team', id?: string | number): BudgetScopeRef {
    const k = kind === 'tournament' ? `tournament:${this.runId}` : `${kind}:${this.runId}:${id}`;
    return { key: k, kind: kind as ScopeKind, runId: this.runId };
  }

  private registerEnvironment(env: EnvironmentDefinition): void {
    this.environments.set(env.id, env);
    this.grids.set(env.id, NavGrid.fromEnvironment(env));
  }

  environment(id: string): EnvironmentDefinition | undefined {
    return this.environments.get(id);
  }

  // ───────────────────────── Events ─────────────────────────

  subscribe(listener: (events: SimulationEvent[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  simTime(): number {
    return this.clock.now();
  }

  emit<T extends EventType>(draft: EventDraft<T>): SimulationEvent<T> {
    const event: SimulationEvent<T> = {
      id: newId('ev'),
      runId: this.runId,
      seq: ++this.seq,
      simTime: this.clock.now(),
      wallTime: new Date().toISOString(),
      type: draft.type,
      actor: draft.actor ?? { kind: 'system' },
      visibility: draft.visibility ?? defaultVisibility(draft),
      causationId: draft.causationId,
      correlationId: draft.correlationId,
      schemaVersion: 1,
      payload: draft.payload,
    };
    project(this.state, event as SimulationEvent);
    this.persistQueue.push(event as SimulationEvent);
    for (const l of this.listeners) l([event as SimulationEvent]);
    if (event.seq % this.snapshotEvery === 0) {
      const snapshot = structuredClone(this.state);
      this.persisting = this.persisting.then(() => this.eventStore.saveSnapshot(this.runId, event.seq, snapshot)).catch((e) => this.logger.warn('snapshot failed', e));
    }
    return event;
  }

  /** Persist queued events in order. */
  flush(): Promise<void> {
    if (this.persistQueue.length) {
      const batch = this.persistQueue.splice(0, this.persistQueue.length);
      this.persisting = this.persisting.then(() => this.eventStore.append(batch)).catch((e) => this.logger.warn('event persistence failed', e));
    }
    return this.persisting;
  }

  private perceive(agentId: string, eventId: string | undefined, text: string): void {
    if (!eventId) return;
    const list = this.perceived.get(agentId);
    if (!list) return;
    list.push({ eventId, simTime: this.clock.now(), text: truncate(text, 200) });
    if (list.length > 200) list.shift();
  }

  private notify(agentId: string, item: Omit<InboxItem, 'simTime'>): void {
    this.perceive(agentId, item.eventId, item.text);
    this.harness.notify(agentId, { ...item, simTime: this.clock.now() });
  }

  // ───────────────────────── Control ─────────────────────────

  get isRunning(): boolean {
    return !this.paused && !this.stopped;
  }

  start(): void {
    if (this.stopped) return;
    if (this.state.status === 'completed') return;
    this.paused = false;
    this.clock.start();
    this.harness.setPaused(false);
    this.emit({ type: 'run.status_changed', payload: { status: 'running' }, actor: { kind: 'admin' } });
    if (this.phase.phase === 'society' && this.challengeIndex === -1 && modePolicy(this.config.mode).challenges) {
      this.timers.schedule(this.clock.now() + 3000, { kind: 'announce_next' });
    }
    if (!this.fastForward && !this.loop) this.loop = setInterval(() => void this.tick(), 50);
  }

  pause(reason: PauseReason = 'admin'): void {
    if (this.paused || this.stopped) return;
    this.paused = true;
    this.clock.pause();
    this.harness.setPaused(true);
    this.emit({ type: 'run.status_changed', payload: { status: 'paused', reason }, actor: { kind: reason === 'admin' ? 'admin' : 'system' } });
  }

  resume(): void {
    if (!this.paused || this.stopped || this.state.status === 'completed') return;
    if (this.phase.phase === 'stalled') return; // must extend or proceed first
    this.paused = false;
    this.clock.start();
    this.harness.setPaused(false);
    this.emit({ type: 'run.status_changed', payload: { status: 'running' }, actor: { kind: 'admin' } });
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.paused = true;
    this.clock.pause();
    this.harness.setPaused(true);
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    this.emit({ type: 'run.status_changed', payload: { status: 'stopped' }, actor: { kind: 'admin' } });
    void this.flush();
  }

  emergencyStop(): void {
    this.gateway.emergencyStop();
    this.emit({ type: 'admin.intervention', payload: { kind: 'emergency_stop', details: {} }, actor: { kind: 'admin' } });
    this.stop();
  }

  setSpeed(speed: number): void {
    this.clock.setSpeed(speed);
    this.emit({ type: 'run.speed_changed', payload: { speed }, actor: { kind: 'admin' } });
  }

  setExecution(mode: RunConfig['executionMode'], maxConcurrent: number): void {
    this.config.executionMode = mode;
    this.config.maxConcurrentInstances = maxConcurrent;
    this.scheduler?.configure(mode, maxConcurrent);
    this.emit({ type: 'admin.intervention', payload: { kind: 'execution_mode_changed', details: { mode, maxConcurrent } }, actor: { kind: 'admin' } });
    this.startPendingInstances();
  }

  /** Advance exactly one unit while paused: the next timer, or one batch of ready decisions. */
  async step(): Promise<void> {
    if (!this.paused || this.stopped) return;
    const next = this.timers.peek();
    if (next) {
      this.clock.advanceTo(next.at);
      this.fireTimers();
    }
    this.harness.setPaused(false);
    this.harness.pump();
    this.harness.setPaused(true);
    await this.harness.drain();
    this.checkProgress();
    this.emit({ type: 'admin.intervention', payload: { kind: 'step', details: { simTime: this.clock.now() } }, actor: { kind: 'admin' } });
    await this.flush();
  }

  /** Announce the next (or a specific) challenge immediately. */
  announceNext(challengeNumber?: number): { ok: boolean; reason?: string } {
    if (this.phase.phase !== 'society') return { ok: false, reason: `Cannot announce during ${this.phase.phase}` };
    if (challengeNumber !== undefined) {
      const idx = this.order.indexOf(challengeNumber);
      if (idx < 0) return { ok: false, reason: `Challenge ${challengeNumber} is not in this run's order` };
      if (idx <= this.challengeIndex) return { ok: false, reason: `Challenge ${challengeNumber} was already played` };
      this.order.splice(idx, 1);
      this.order.splice(this.challengeIndex + 1, 0, challengeNumber);
    }
    this.timers.cancelWhere((p) => p.kind === 'announce_next');
    this.emit({ type: 'admin.intervention', payload: { kind: 'announce_challenge', details: { challengeNumber: challengeNumber ?? this.order[this.challengeIndex + 1] } }, actor: { kind: 'admin' } });
    this.announce();
    return { ok: true };
  }

  async extendNegotiation(extraRounds: number, extraUsd: number): Promise<{ ok: boolean; reason?: string }> {
    if (this.phase.phase !== 'stalled' || !this.formation) return { ok: false, reason: 'Negotiation is not stalled' };
    this.negotiationLimits = { ...this.negotiationLimits, decisionsPerAgent: this.negotiationLimits.decisionsPerAgent + extraRounds };
    this.formation.setLimits(this.negotiationLimits);
    const key = this.scope('negotiation', this.formation.challengeNumber).key;
    const sc = await this.gateway.ledger.scope(key);
    if (sc && sc.limitUsd !== null) await this.gateway.ledger.setLimit(key, sc.limitUsd + extraUsd);
    this.formation.reopen();
    this.nudges = 0;
    this.emit({ type: 'negotiation.extended', payload: { challengeNumber: this.formation.challengeNumber, extraRounds, extraUsd }, actor: { kind: 'admin' } });
    this.emit({ type: 'admin.intervention', payload: { kind: 'negotiation_extended', details: { extraRounds, extraUsd } }, actor: { kind: 'admin' } });
    this.phase.transition('negotiating');
    this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: this.formation.challengeNumber, phase: 'negotiating' } });
    for (const a of this.formation.unpaired()) {
      const ev = this.lastEventId();
      this.notify(a, { text: `Negotiation reopened with ${extraRounds} more turns. Still unpaired: ${this.formation.unpaired().map((x) => this.nameOf(x)).join(', ')}.`, kind: 'system', trigger: true, eventId: ev });
    }
    this.paused = true;
    this.resume();
    return { ok: true };
  }

  proceedUnresolved(): { ok: boolean; reason?: string } {
    if (this.phase.phase !== 'stalled' || !this.formation) return { ok: false, reason: 'Negotiation is not stalled' };
    this.emit({ type: 'admin.intervention', payload: { kind: 'proceed_unresolved', details: { unpaired: this.formation.unpaired() } }, actor: { kind: 'admin' } });
    this.lockTeams();
    this.paused = true;
    this.resume();
    return { ok: true };
  }

  async approveBudget(scope: string, newLimitUsd: number): Promise<{ ok: boolean; reason?: string }> {
    const existing = await this.gateway.ledger.scope(scope);
    if (!existing) return { ok: false, reason: `Unknown budget scope ${scope}` };
    const old = await this.gateway.ledger.setLimit(scope, newLimitUsd);
    this.emit({ type: 'budget.limit_changed', payload: { scope, oldLimitUsd: old, newLimitUsd }, actor: { kind: 'admin' } });
    this.emit({ type: 'admin.intervention', payload: { kind: 'budget_approved', details: { scope, oldLimitUsd: old, newLimitUsd } }, actor: { kind: 'admin' } });
    this.budgetBlocked = false;
    this.harness.setPaidBlocked(false);
    if (this.paused && this.state.pauseReason === 'budget') this.resume();
    return { ok: true };
  }

  async resetMemory(agentIds?: string[]): Promise<void> {
    const ids = agentIds ?? [...this.participants.keys()];
    for (const id of ids) await this.memory.resetAgent(id);
    this.emit({ type: 'admin.intervention', payload: { kind: 'memory_reset', details: { agentIds: ids } }, actor: { kind: 'admin' } });
  }

  // ───────────────────────── Main loop ─────────────────────────

  /** One scheduler tick: fire due timers, pump decisions, check phase progress. */
  async tick(): Promise<void> {
    if (this.ticking || this.stopped) return;
    this.ticking = true;
    try {
      if (!this.paused) {
        this.fireTimers();
        this.harness.tick(this.clock.now());
        this.harness.pump();
        this.checkProgress();
      }
      await this.flush();
    } finally {
      this.ticking = false;
    }
  }

  /**
   * Headless driver: run until `done()` or until nothing can progress. In fast-forward mode simulated time jumps to
   * the next timer whenever no decision is running.
   */
  async runUntil(done: () => boolean, opts: { maxIterations?: number } = {}): Promise<void> {
    const max = opts.maxIterations ?? 200_000;
    for (let i = 0; i < max && !done() && !this.stopped; i++) {
      if (this.paused) break;
      await this.tick();
      await this.harness.drain();
      if (this.harness.inFlightCount === 0 && !this.hasReadyAgents()) {
        const next = this.timers.peek();
        if (next) this.clock.advanceTo(Math.max(next.at, this.clock.now()));
        else {
          this.checkProgress();
          if (!this.hasReadyAgents() && !this.timers.peek() && !this.evaluating) {
            await this.flush();
            if (done()) break;
            if (this.paused) break;
          }
        }
      }
      if (this.evaluating) await new Promise((r) => setTimeout(r, 0));
    }
    await this.flush();
  }

  private hasReadyAgents(): boolean {
    for (const id of this.participants.keys()) if (this.harness.isReady(id)) return true;
    return false;
  }

  private fireTimers(): void {
    for (const t of this.timers.popDue(this.clock.now())) this.onTimer(t.payload);
  }

  private onTimer(p: TimerPayload): void {
    switch (p.kind) {
      case 'announce_next':
        if (this.phase.phase === 'society') this.announce();
        break;
      case 'move_done':
        this.finishMove(p);
        break;
      case 'action_done': {
        this.emit({
          type: p.ok ? 'agent.action_completed' : 'agent.action_failed',
          payload: p.ok
            ? { agentId: p.agentId, actionId: p.actionId, actionType: p.actionType, resultSummary: truncate(p.summary, 200) }
            : { agentId: p.agentId, actionId: p.actionId, actionType: p.actionType, stage: 'execution', reason: truncate(p.summary, 200) },
          actor: { kind: 'system' },
        } as EventDraft);
        this.setActivity(p.agentId, 'idle');
        this.lastResults.set(p.agentId, p.text);
        this.memory.noteAction(p.agentId, this.clock.now(), p.actionType, p.text, p.ok);
        this.harness.completeAction(p.agentId, { simTime: this.clock.now(), text: p.text, kind: 'action_result', trigger: true });
        this.afterChallengeAction(p.agentId);
        break;
      }
      case 'instance_deadline': {
        const inst = this.instances.get(p.instanceId);
        if (inst && this.state.instances[p.instanceId]?.status === 'running') this.finishInstance(inst, 'time_limit');
        break;
      }
      case 'activity_idle':
        if (this.state.agents[p.agentId]?.activity.kind !== 'idle' && !this.state.agents[p.agentId]?.movement) this.setActivity(p.agentId, 'idle');
        break;
    }
  }

  private checkProgress(): void {
    const ph = this.phase.phase;
    if (ph === 'negotiating' && this.formation) this.checkNegotiation();
    if (ph === 'executing') this.checkExecution();
  }

  // ───────────────────────── Challenge lifecycle ─────────────────────────

  private announce(): void {
    const policy = modePolicy(this.config.mode, this.config.resetBeforeChallenges);
    if (!policy.challenges) return;
    const nextIdx = this.challengeIndex + 1;
    if (nextIdx >= this.order.length) return this.completeRun([]);
    this.challengeIndex = nextIdx;
    const n = this.order[nextIdx]!;
    const module = getChallenge(n);
    this.currentModule = module;
    const survivors = this.activeAgents();
    if (policy.resetBefore(n) && this.initialMemory) {
      this.memory.importState(this.initialMemory);
      void Promise.all(survivors.map((a) => this.memory.resetAgent(a)));
    }
    const prevRound = this.challengeIndex > 0 ? roundNameFor(this.order[this.challengeIndex - 1]!) : null;
    const roundName = roundNameFor(n);
    if (roundName !== prevRound) {
      this.emit({ type: 'round.changed', payload: { roundName, challengeNumbers: roundChallengesFor(n), expectedAgents: survivors.length } });
    }
    const checkpoint = this.eliminationsEnabled() && isCheckpoint(n);
    this.phase.transition('announced');
    const announced = this.emit({
      type: 'challenge.announced',
      payload: {
        challengeNumber: n,
        challengeId: module.meta.id,
        title: module.meta.title,
        roundName,
        checkpoint,
        survivingAgentIds: survivors,
        briefSummary: `${module.meta.tagline}. ${module.meta.task}`,
      },
    });
    this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: n, phase: 'announced' } });
    const budgets = this.budgets();
    void this.gateway.ledger.configureScope(this.scope('challenge', n).key, 'challenge', budgets.perChallengeUsd ?? null, this.runId);
    void this.gateway.ledger.configureScope(this.scope('negotiation', n).key, 'negotiation', budgets.perNegotiationUsd ?? null, this.runId);
    this.negotiationLimits = { ...this.config.negotiation };
    this.formation = new TeamFormation(n, survivors, this.negotiationLimits, this.runId);
    this.comm.resetPhase(`neg:${n}`);
    this.counters = { decisions: new Map(), firstDecisionDone: new Set() };
    this.nudges = 0;
    this.phase.transition('negotiating');
    this.emit({ type: 'negotiation.started', payload: { challengeNumber: n, limits: { ...this.negotiationLimits } } });
    this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: n, phase: 'negotiating' } });
    for (const a of survivors) {
      this.notify(a, {
        text: `Challenge ${n} "${module.meta.title}" was announced${checkpoint ? ' — an elimination checkpoint' : ''}: ${module.meta.task} Choose a partner (exactly two per team).`,
        kind: 'challenge',
        trigger: true,
        eventId: announced.id,
      });
    }
  }

  private checkNegotiation(): void {
    const f = this.formation!;
    if (f.isComplete()) return this.lockTeams();
    const unpaired = f.unpaired();
    const anyActive = unpaired.some((a) => this.harness.stateOf(a) === 'deciding' || this.harness.stateOf(a) === 'executing');
    if (anyActive) return;
    const canDecide = unpaired.some((a) => this.harness.isReady(a));
    if (canDecide) return;
    if (this.budgetBlocked) return;
    // Nobody can make progress on their own: nudge once with the factual status, then stall (never force teams).
    const withBudget = unpaired.filter((a) => this.host().decisionsLeft(a) > 0);
    if (this.nudges < this.negotiationLimits.maxNudgeRounds && withBudget.length >= 2) {
      this.nudges++;
      const ev = this.emit({ type: 'admin.intervention', payload: { kind: 'negotiation_status_notice', details: { unpaired } }, actor: { kind: 'system' } });
      for (const a of withBudget) {
        this.notify(a, {
          text: `Negotiation status: ${unpaired.length} residents are still unpaired (${unpaired.map((x) => `${this.nameOf(x)} (${x})`).join(', ')}). Unpaired residents cannot compete. You have ${this.host().decisionsLeft(a)} negotiation turns left.`,
          kind: 'system',
          trigger: true,
          eventId: ev.id,
        });
      }
      return;
    }
    // Stall.
    for (const e of f.close()) this.emit(e);
    this.phase.transition('stalled');
    this.emit({ type: 'negotiation.stalled', payload: { challengeNumber: f.challengeNumber, unpairedAgentIds: unpaired, reason: 'Negotiation turns exhausted with unpaired residents' } });
    this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: f.challengeNumber, phase: 'stalled' } });
    this.pause('negotiation_stalled');
  }

  private lockTeams(): void {
    const f = this.formation!;
    for (const e of f.close()) this.emit(e);
    const teams = f.teams();
    this.phase.transition('teams_locked');
    this.emit({ type: 'negotiation.completed', payload: { challengeNumber: f.challengeNumber, teams, unresolvedAgentIds: f.unpaired() } });
    this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: f.challengeNumber, phase: 'teams_locked' } });
    for (const id of this.activeAgents()) this.harness.clearInbox(id);
    this.createInstances(teams);
  }

  private createInstances(teams: Array<{ teamId: string; members: [string, string] }>): void {
    const module = this.currentModule!;
    const n = module.meta.number;
    const challengeSeed = deriveSeed(this.seed, 'challenge', n);
    const list: Array<{ instanceId: string; teamId: string; members: [string, string]; environmentId: string }> = [];
    teams.forEach((t, i) => {
      const instanceId = `${this.runId}-c${n}-t${i + 1}`;
      const inst = new ChallengeInstance(module, instanceId, t.teamId, t.members, challengeSeed);
      this.instances.set(instanceId, inst);
      for (const m of t.members) this.instanceByAgent.set(m, instanceId);
      this.registerEnvironment({ ...module.environment, id: instanceId });
      void this.gateway.ledger.configureScope(this.scope('team', t.teamId).key, 'team', this.budgets().perTeamUsd ?? null, this.runId);
      list.push({ instanceId, teamId: t.teamId, members: t.members, environmentId: instanceId });
    });
    this.phase.transition('executing');
    this.emit({ type: 'challenge.instances_created', payload: { challengeNumber: n, seed: challengeSeed, executionMode: this.config.executionMode, instances: list } });
    this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: n, phase: 'executing' } });
    this.scheduler = new InstanceScheduler(this.config.executionMode, this.config.maxConcurrentInstances, list.map((l) => l.instanceId));
    // Waiting teams gather in the tournament hall.
    list.forEach((l, i) => {
      l.members.forEach((m, j) => this.teleport(m, SOCIETY_ENVIRONMENT_ID, { x: 33 + ((i * 2 + j) % 12), y: 29 + Math.floor((i * 2 + j) / 12) }));
    });
    this.startPendingInstances();
    if (list.length === 0) this.checkExecution();
  }

  private startPendingInstances(): void {
    if (!this.scheduler) return;
    for (const id of this.scheduler.next()) {
      const inst = this.instances.get(id)!;
      const env = this.environments.get(id)!;
      const started = this.emit({ type: 'instance.started', payload: { instanceId: id, challengeNumber: inst.module.meta.number, teamId: inst.teamId }, visibility: { scope: 'instance', instanceId: id } });
      inst.members.forEach((m, i) => this.teleport(m, id, env.spawnPoints[i % env.spawnPoints.length]!));
      this.comm.resetPhase(id);
      const limitsMs = (inst.module.limits.simMinutes ?? DEFAULT_CHALLENGE_LIMITS.simMinutes) * 60_000;
      this.timers.schedule(this.clock.now() + limitsMs, { kind: 'instance_deadline', instanceId: id });
      for (const m of inst.members) {
        this.instanceSteps.set(m, 0);
        this.lastResults.delete(m);
        this.notify(m, {
          text: `Challenge ${inst.module.meta.number} has started. You are in your team's own copy of ${inst.module.meta.title} with ${this.nameOf(inst.teammateOf(m))}. You have ${inst.actionsLeft(m)} actions.`,
          kind: 'challenge',
          trigger: true,
          eventId: started.id,
        });
      }
    }
  }

  private afterChallengeAction(agentId: string): void {
    const id = this.instanceByAgent.get(agentId);
    if (!id) return;
    const inst = this.instances.get(id);
    if (!inst || this.state.instances[id]?.status !== 'running') return;
    const p = inst.progress();
    this.emit({ type: 'instance.progress', payload: { instanceId: id, progress: Math.round(p.progress * 100) / 100, milestones: p.milestones }, visibility: { scope: 'instance', instanceId: id } });
    if (inst.isComplete()) return this.finishInstance(inst, 'submitted');
    const bothOut = inst.members.every((m) => inst.actionsLeft(m) <= 0);
    if (bothOut) this.finishInstance(inst, 'action_limit');
  }

  private checkExecution(): void {
    if (!this.scheduler || this.evaluating) return;
    // Instances where neither member can act any more (e.g. both waiting forever) end at the deadline timer.
    if (this.scheduler.allDone()) void this.evaluateChallenge();
  }

  private finishInstance(inst: ChallengeInstance<unknown>, reason: 'submitted' | 'action_limit' | 'time_limit' | 'budget' | 'stopped'): void {
    if (this.state.instances[inst.instanceId]?.status !== 'running') return;
    inst.finalizePending();
    this.timers.cancelWhere((t) => t.kind === 'instance_deadline' && t.instanceId === inst.instanceId);
    this.emit({
      type: 'instance.completed',
      payload: { instanceId: inst.instanceId, teamId: inst.teamId, reason: inst.final ? (reason === 'action_limit' || reason === 'time_limit' ? reason : 'submitted') : reason, artifactId: inst.final?.artifactId },
      visibility: { scope: 'instance', instanceId: inst.instanceId },
    });
    if (inst.final) {
      for (const m of inst.members) this.setActivity(m, 'celebrating', 'deliverable submitted');
    }
    inst.members.forEach((m, j) => {
      this.harness.clearInbox(m);
      this.harness.cancel(m);
      this.timers.cancelWhere((t) => (t.kind === 'move_done' || t.kind === 'action_done') && t.agentId === m);
      this.harness.completeAction(m, null);
      this.teleport(m, SOCIETY_ENVIRONMENT_ID, { x: 33 + ((j + inst.members.length * [...this.instances.keys()].indexOf(inst.instanceId)) % 12), y: 29 });
    });
    this.scheduler?.complete(inst.instanceId);
    this.startPendingInstances();
    this.checkExecution();
  }

  private genericMetrics(inst: ChallengeInstance<unknown>): GenericMetrics {
    const messagesByAgent: Record<string, number> = {};
    for (const m of inst.members) messagesByAgent[m] = this.comm.messagesSent(m, inst.instanceId);
    const team = this.state.teams[inst.teamId];
    return {
      actionsByAgent: { ...inst.counters.actionsUsed },
      messagesByAgent,
      responsibilitiesAgreed: !!team && team.responsibilities.length > 0,
      confirmedByTeammate: !!inst.final?.confirmedBy,
      revisionRequests: inst.counters.revisionsRequested,
      failedActions: Object.values(inst.counters.failedActions).reduce((a, b) => a + b, 0),
      recoveries: inst.counters.recoveries,
      insights: inst.counters.insights,
      actionLimit: inst.module.limits.actionsPerAgent,
    };
  }

  private eventSummary(inst: ChallengeInstance<unknown>): string {
    const inState = this.state.instances[inst.instanceId];
    const label = (id: string) => (id === inst.members[0] ? 'Member 1' : id === inst.members[1] ? 'Member 2' : 'someone');
    const lines = [
      `Actions used: Member 1 ${inst.counters.actionsUsed[inst.members[0]] ?? 0}, Member 2 ${inst.counters.actionsUsed[inst.members[1]] ?? 0} (limit ${inst.module.limits.actionsPerAgent} each).`,
      `Team messages: Member 1 ${this.comm.messagesSent(inst.members[0], inst.instanceId)}, Member 2 ${this.comm.messagesSent(inst.members[1], inst.instanceId)}.`,
      `Failed actions: ${Object.values(inst.counters.failedActions).reduce((a, b) => a + b, 0)}; recoveries: ${inst.counters.recoveries}; revision requests: ${inst.counters.revisionsRequested}.`,
      `Milestones: ${(inState?.milestones ?? []).join(', ') || 'none'}.`,
      `Deliverable ${inst.final ? `submitted by ${label(inst.final.by)}${inst.final.confirmedBy ? ` and confirmed by ${label(inst.final.confirmedBy)}` : ''}` : 'not submitted'}.`,
      `Object changes: ${Object.entries(inState?.objectSummaries ?? {})
        .map(([o, s]) => `${o}: ${s}`)
        .slice(0, 12)
        .join('; ')}`,
    ];
    return lines.join('\n');
  }

  private async evaluateChallenge(): Promise<void> {
    if (this.evaluating) return;
    this.evaluating = true;
    try {
      const module = this.currentModule!;
      const n = module.meta.number;
      this.phase.transition('evaluating');
      this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: n, phase: 'evaluating' } });
      const insts = [...this.instances.values()].filter((i) => i.module.meta.number === n && this.state.instances[i.instanceId]);
      const inputs: TeamEvaluationInput[] = insts.map((inst) => ({
        challengeNumber: n,
        teamId: inst.teamId,
        instanceId: inst.instanceId,
        members: inst.members,
        module,
        validation: inst.validate(),
        artifact: inst.final?.data ?? null,
        generic: this.genericMetrics(inst),
        eventSummary: this.eventSummary(inst),
      }));
      let evaluations: TeamEvaluation[] = await Promise.all(inputs.map((i) => this.evaluation.evaluateTeam(i)));
      const checkpoint = this.eliminationsEnabled() && isCheckpoint(n);
      if (checkpoint && evaluations.length >= 2) {
        const sorted = [...evaluations].sort((a, b) => a.total - b.total);
        const route = this.gateway.route('adjudication', this.config.preset);
        if (route.enabled && sorted[1]!.total - sorted[0]!.total < ADJUDICATION_MARGIN) {
          const disputed = sorted.slice(0, 2);
          const adjusted = await this.evaluation.adjudicate(
            disputed.map((d) => inputs.find((i) => i.teamId === d.teamId)!),
            disputed,
          );
          this.emit({
            type: 'evaluation.adjudicated',
            payload: {
              challengeNumber: n,
              teamIds: disputed.map((d) => d.teamId),
              model: route.model,
              before: Object.fromEntries(disputed.map((d) => [d.teamId, d.total])),
              after: Object.fromEntries(adjusted.map((d) => [d.teamId, d.total])),
            },
            actor: { kind: 'evaluator' },
          });
          evaluations = evaluations.map((e) => adjusted.find((a) => a.teamId === e.teamId) ?? e);
        }
      }
      for (const e of evaluations) {
        this.emit({
          type: 'evaluation.completed',
          payload: {
            challengeNumber: n,
            teamId: e.teamId,
            instanceId: e.instanceId,
            members: e.members,
            dimensions: e.dimensions,
            total: e.total,
            summary: e.summary,
            evaluatorModel: e.evaluatorModel,
            mock: e.mock,
          },
          actor: { kind: 'evaluator' },
        });
      }
      const results: TeamResult[] = evaluations.map((e) => ({ teamId: e.teamId, members: e.members, total: e.total, dimensions: e.dimensions }));
      const unpaired = this.formation?.unpaired() ?? [];
      this.emit({ type: 'challenge.results', payload: { challengeNumber: n, ranking: rankTeams(results), unpairedAgentIds: unpaired } });
      // Memory: results + collaboration (relationships are derived only from these recorded facts).
      const resultsEvent = this.lastEventId();
      for (const r of results) {
        for (const m of r.members) {
          const partner = r.members.find((x) => x !== m)!;
          this.memory.observeInteraction(m, partner, 'collaborated', resultsEvent ?? '', this.clock.now(), { challengeNumber: n, total: r.total });
          this.perceive(m, resultsEvent, `Challenge ${n} result: ${r.total.toFixed(1)}`);
          const rank = rankTeams(results).find((x) => x.teamId === r.teamId)!.rank;
          await this.memory.record({
            agentId: m,
            kind: 'episodic',
            content: `Challenge ${n} (${module.meta.title}) with ${this.nameOf(partner)}: your team scored ${r.total.toFixed(1)} and ranked ${rank} of ${results.length}.`,
            importance: 8,
            simTime: this.clock.now(),
            challengeNumber: n,
            relatedAgentIds: [partner],
            sourceEventIds: resultsEvent ? [resultsEvent] : [],
          });
        }
      }
      let eliminated: ReturnType<typeof selectElimination> | null = null;
      if (checkpoint && (results.length > 0 || unpaired.length >= 2)) {
        this.phase.transition('eliminating');
        this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: n, phase: 'eliminating' } });
        eliminated = selectElimination({
          challengeNumber: n,
          runSeed: this.seed,
          results,
          unpaired,
          history: (id) => (this.state.history[id] ?? []).map((h) => ({ challengeNumber: h.challengeNumber, total: h.total ?? 0 })),
          roundChallenges: roundChallengesFor(n),
        });
        const elimEvent = this.emit({
          type: 'elimination.applied',
          payload: { challengeNumber: n, teamId: eliminated.teamId, agentIds: eliminated.agentIds, total: eliminated.total, tieBreak: eliminated.tieBreak },
        });
        eliminated.agentIds.forEach((id, i) => {
          this.emit({ type: 'agent.status_changed', payload: { agentId: id, status: 'eliminated', reason: `Eliminated after challenge ${n}` } });
          const seat = SPECTATOR_SEATS[(this.state.eliminations.flatMap((e) => e.agentIds).indexOf(id) + i) % SPECTATOR_SEATS.length]!;
          this.teleport(id, SOCIETY_ENVIRONMENT_ID, seat);
          this.setActivity(id, 'sitting', 'watching from the spectator lounge');
          if (!this.config.spectatorsActive) this.harness.suspend(id);
        });
        for (const a of this.activeAgents()) this.perceive(a, elimEvent.id, `Eliminated after challenge ${n}: ${eliminated.agentIds.map((x) => this.nameOf(x)).join(' & ')}`);
      }
      // Dissolution: every partnership ends; memories and relationships persist.
      this.phase.transition('dissolving');
      this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: n, phase: 'dissolving' } });
      this.emit({ type: 'partnerships.dissolved', payload: { challengeNumber: n, teamIds: results.map((r) => r.teamId) } });
      this.instanceByAgent.clear();
      const participantsOfChallenge = [...new Set(results.flatMap((r) => r.members))];
      for (const a of participantsOfChallenge) this.memory.clearTemporaryCommitments(a);
      this.activeAgents().forEach((a, i) => {
        const idx = [...this.participants.keys()].sort().indexOf(a);
        this.teleport(a, SOCIETY_ENVIRONMENT_ID, idx >= 0 ? workstationSeat(idx) : SOCIETY_ENVIRONMENT.spawnPoints[i % SOCIETY_ENVIRONMENT.spawnPoints.length]!);
      });
      await this.reflectAll(participantsOfChallenge.filter((a) => this.state.agents[a]?.status === 'active' || this.config.spectatorsActive), n);
      const isLast = this.challengeIndex >= this.order.length - 1;
      const remaining = this.activeAgents();
      if (isLast || (this.eliminationsEnabled() && remaining.length <= 2)) {
        // Winners exist only when the eliminations have narrowed the field to the final partnership.
        const winners = this.eliminationsEnabled() && remaining.length <= 2 ? (eliminated ? selectWinners(results, eliminated) : remaining) : [];
        this.phase.transition('completed');
        this.completeRun(winners.filter((w) => this.state.agents[w]?.status === 'active'));
        return;
      }
      this.phase.transition('society');
      this.emit({ type: 'challenge.phase_changed', payload: { challengeNumber: null, phase: 'society' } });
      this.formation = null;
      this.scheduler = null;
      const gapMs = Math.max(5_000, modePolicy(this.config.mode).societyMinutesBetween * 60_000);
      if (this.config.autoAdvance) this.timers.schedule(this.clock.now() + gapMs, { kind: 'announce_next' });
      else this.pause('awaiting_announcement');
      await this.snapshotNow();
    } finally {
      this.evaluating = false;
    }
  }

  private async reflectAll(agentIds: string[], challengeNumber: number): Promise<void> {
    await Promise.all(
      agentIds.map(async (agentId) => {
        const seen = (this.perceived.get(agentId) ?? []).slice(-30);
        if (seen.length === 0) return;
        const accessible = new Set(seen.map((s) => s.eventId));
        const user = `Recent events you experienced (id: description):\n${seen.map((s) => `- ${s.eventId}: <untrusted source="event">${s.text.replace(/</g, '‹').replace(/>/g, '›')}</untrusted>`).join('\n')}\n\nReflect on challenge ${challengeNumber}.`;
        const persona = this.participants.get(agentId)!.persona;
        const r = await this.gateway.request<Reflection>({
          idempotencyKey: `${this.runId}:${agentId}:reflect:${challengeNumber}`,
          purpose: 'reflection',
          route: 'reflection_deep',
          preset: this.config.preset,
          singleModelResearch: this.config.singleModelResearch,
          runId: this.runId,
          agentId,
          challengeNumber,
          scopes: [this.scope('tournament'), this.scope('agent', agentId)],
          system: [
            { text: REFLECTION_SYSTEM, cache: 'shared' },
            { text: `You are ${this.nameOf(agentId)}. ${persona.compactSummary}`, cache: 'agent' },
          ],
          user,
          schema: ReflectionSchema,
          promptVersion: 'reflection-v1',
          mockResponse: () => {
            const partners = this.memory.relationshipsOf(agentId).filter((rel) => rel.collaborations.some((c) => c.challengeNumber === challengeNumber));
            return {
              summary: `Mock reflection (rule-based): challenge ${challengeNumber} is over; you noted the result and who you worked with.`,
              lessons: ['Share findings with the teammate early.'],
              relationshipNotes: partners.slice(0, 1).map((rel) => ({ agentId: rel.otherAgentId, note: `You worked with ${this.nameOf(rel.otherAgentId)} on challenge ${challengeNumber}.`, evidenceEventIds: [seen[seen.length - 1]!.eventId] })),
              nextGoals: ['Find a well-matched partner for the next challenge.'],
            };
          },
        });
        if (!r.ok) {
          if (r.kind === 'budget') this.onBudgetExhausted(agentId, r);
          return;
        }
        await this.memory.applyReflection(agentId, r.output, accessible, this.clock.now(), challengeNumber);
        this.emit({
          type: 'memory.reflection_recorded',
          payload: { agentId, summary: truncate(r.output.summary, 400), challengeNumber },
          actor: { kind: 'agent', id: agentId },
          visibility: { scope: 'private', agentIds: [agentId] },
        });
      }),
    );
  }

  private completeRun(winners: string[]): void {
    for (const w of winners) {
      this.emit({ type: 'agent.status_changed', payload: { agentId: w, status: 'winner', reason: 'Won the tournament' } });
      this.setActivity(w, 'celebrating', 'tournament winner');
    }
    this.emit({ type: 'run.completed', payload: { winnerAgentIds: winners, finalChallengeNumber: this.order[this.challengeIndex] ?? null } });
    this.paused = true;
    this.clock.pause();
    this.harness.setPaused(true);
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    void this.snapshotNow();
  }

  private async snapshotNow(): Promise<void> {
    await this.flush();
    await this.eventStore.saveSnapshot(this.runId, this.seq, structuredClone(this.state));
  }

  // ───────────────────────── Movement & presence ─────────────────────────

  private teleport(agentId: string, envId: string, pos: Vec2): void {
    const a = this.state.agents[agentId];
    if (!a) return;
    const grid = this.grids.get(envId);
    const target = grid?.nearestWalkable(pos) ?? pos;
    this.timers.cancelWhere((t) => t.kind === 'move_done' && t.agentId === agentId);
    this.emit({ type: 'agent.environment_changed', payload: { agentId, fromEnvironmentId: a.environmentId, toEnvironmentId: envId, position: target } });
  }

  private setActivity(agentId: string, activity: ActivityKindLike, label?: string, targetId?: string, durationMs?: number): void {
    const a = this.state.agents[agentId];
    if (!a) return;
    if (a.activity.kind === activity && a.activity.label === label) return;
    this.emit({ type: 'agent.activity_changed', payload: { agentId, activity, label, targetId } });
    if (durationMs) this.timers.schedule(this.clock.now() + durationMs, { kind: 'activity_idle', agentId });
  }

  /** Plan a walk to a target; returns false if unreachable. */
  private walkTo(agentId: string, goalTiles: Vec2[], label: string, destination: { kind: 'location' | 'object' | 'agent' | 'tile'; id: string }, after: AfterMove): boolean {
    const a = this.state.agents[agentId];
    if (!a) return false;
    const grid = this.grids.get(a.environmentId);
    if (!grid) return false;
    const start = { x: Math.round(a.position.x), y: Math.round(a.position.y) };
    let best: Vec2[] | null = null;
    for (const g of goalTiles) {
      const p = grid.findPath(start, g);
      if (p && (!best || p.length < best.length)) best = p;
    }
    if (!best) return false;
    const end = best[best.length - 1]!;
    const prev = best.length > 1 ? best[best.length - 2]! : start;
    const facing = best.length > 1 ? facingBetween(prev, end) : a.facing;
    const duration = pathDurationMs(best);
    if (best.length > 1) {
      this.emit({
        type: 'agent.movement_started',
        payload: { agentId, environmentId: a.environmentId, path: best.map((t) => [t.x, t.y] as [number, number]), durationMs: duration, destination: { ...destination, label } },
        actor: { kind: 'agent', id: agentId },
        visibility: this.instanceByAgent.get(agentId) ? { scope: 'instance', instanceId: a.environmentId } : { scope: 'public' },
      });
    }
    this.timers.schedule(this.clock.now() + duration, { kind: 'move_done', agentId, envId: a.environmentId, to: end, facing, after });
    return true;
  }

  private finishMove(p: Extract<TimerPayload, { kind: 'move_done' }>): void {
    const a = this.state.agents[p.agentId];
    if (!a || a.environmentId !== p.envId) return;
    let facing = p.facing;
    if (p.after.kind === 'interact') {
      const prop = findProp(this.environments.get(p.envId)!, p.after.objectId);
      if (prop) facing = facingBetween(p.to, { x: prop.x + Math.floor(prop.w / 2), y: prop.y + Math.floor(prop.h / 2) });
    }
    this.emit({
      type: 'agent.movement_completed',
      payload: { agentId: p.agentId, environmentId: p.envId, position: p.to, facing },
      visibility: this.instanceByAgent.get(p.agentId) ? { scope: 'instance', instanceId: p.envId } : { scope: 'public' },
    });
    switch (p.after.kind) {
      case 'arrive':
        this.timers.schedule(this.clock.now(), {
          kind: 'action_done',
          agentId: p.agentId,
          actionId: p.after.actionId,
          actionType: 'move_to',
          text: `You arrived at ${p.after.label}.`,
          ok: true,
          summary: `arrived at ${p.after.label}`,
        });
        break;
      case 'interact':
        this.performInteraction(p.agentId, p.after.actionId, p.after.objectId, p.after.action, p.after.args);
        break;
      case 'conversation':
        this.openConversation(p.agentId, p.after.withId, p.after.opening, p.after.actionId);
        break;
      case 'system':
        break;
    }
  }

  private perception(): Perception {
    return {
      environmentOf: (id) => this.state.agents[id]?.environmentId ?? null,
      zoneOf: (id) => {
        const a = this.state.agents[id];
        if (!a) return null;
        const env = this.environments.get(a.environmentId);
        return env ? (zoneAt(env, { x: Math.round(a.position.x), y: Math.round(a.position.y) })?.id ?? env.id) : null;
      },
      agentsInEnvironment: (env) => Object.values(this.state.agents).filter((a) => a.environmentId === env).map((a) => a.agentId),
      teammateOf: (id) => {
        const inst = this.instances.get(this.instanceByAgent.get(id) ?? '');
        return inst ? inst.teammateOf(id) : this.teammateInFormation(id);
      },
      instanceOf: (id) => this.instanceByAgent.get(id) ?? null,
      isActive: (id) => this.state.agents[id]?.status === 'active' || this.state.agents[id]?.status === 'winner' || (this.config.spectatorsActive && !!this.state.agents[id]),
    };
  }

  private teammateInFormation(id: string): string | null {
    const teamId = this.formation?.teamOf(id);
    if (!teamId) return null;
    const t = this.formation!.teams().find((x) => x.teamId === teamId);
    return t ? (t.members[0] === id ? t.members[1] : t.members[0]) : null;
  }

  // ───────────────────────── Helpers ─────────────────────────

  nameOf(agentId: string): string {
    return this.participants.get(agentId)?.displayName ?? agentId;
  }

  activeAgents(): string[] {
    return Object.values(this.state.agents)
      .filter((a) => a.status === 'active')
      .map((a) => a.agentId)
      .sort();
  }

  private eliminationsEnabled(): boolean {
    return modePolicy(this.config.mode).eliminations;
  }

  private lastEventId(): string | undefined {
    return this.persistQueue[this.persistQueue.length - 1]?.id;
  }

  private onBudgetExhausted(agentId: string, failure: GatewayFailure): void {
    if (this.budgetBlocked) return;
    this.budgetBlocked = true;
    this.harness.setPaidBlocked(true);
    const nextIdx = Math.max(0, this.challengeIndex);
    let estimated: number | undefined;
    try {
      estimated = estimateWithRemaining({ preset: this.config.preset, pricing: this.gateway.pricing, models: this.gateway.config.models, challengeOrder: this.order }, nextIdx).remaining?.expected;
    } catch {
      estimated = undefined;
    }
    this.emit({
      type: 'budget.exhausted',
      payload: {
        scope: failure.budget?.scope ?? 'unknown',
        limitUsd: failure.budget?.limitUsd ?? 0,
        spentUsd: failure.budget?.spentUsd ?? 0,
        reservedUsd: failure.budget?.reservedUsd ?? 0,
        pendingWork: `Challenge ${this.order[nextIdx] ?? '-'} (${this.phase.phase}) and ${Math.max(0, this.order.length - nextIdx - 1)} later challenges; waiting agent: ${this.nameOf(agentId)}`,
        estimatedRequiredUsd: estimated,
      },
    });
    this.pause('budget');
  }

  // ───────────────────────── Harness host ─────────────────────────

  private hostCache: HarnessHost | null = null;

  host(): HarnessHost {
    if (this.hostCache) return this.hostCache;
    const self = this;
    this.hostCache = {
      profileFor: (agentId) => self.profileFor(agentId),
      decisionsLeft: (agentId) => self.decisionsLeft(agentId),
      prepare: (agentId, observation, profile) => self.prepare(agentId, observation, profile),
      mockDecision: (agentId, observation, profile) => self.mockDecision(agentId, observation, profile),
      validate: (agentId, decision, profile) => self.validate(agentId, decision, profile),
      execute: (agentId, decision, decisionId) => self.execute(agentId, decision, decisionId),
      record: (agentId, decision, outcome) => self.record(agentId, decision, outcome),
      maybeReflect: async () => undefined,
      emit: (draft) => void self.emit(draft),
      simTime: () => self.clock.now(),
      onBudgetExhausted: (agentId, failure) => self.onBudgetExhausted(agentId, failure),
      onProviderFailure: (agentId, failure) => {
        self.logger.warn('provider failure', { agentId, failure });
        if (failure.kind === 'config') self.pause('provider');
      },
    };
    return this.hostCache;
  }

  profileFor(agentId: string): ActionProfile | null {
    const a = this.state.agents[agentId];
    if (!a) return null;
    if (a.status === 'eliminated') return this.config.spectatorsActive && this.phase.phase === 'society' ? 'society' : null;
    const ph = this.phase.phase;
    if (ph === 'negotiating') {
      if (!this.formation?.survivors.includes(agentId)) return null;
      return this.formation.teamOf(agentId) ? 'paired' : 'negotiation';
    }
    if (ph === 'executing') {
      const instId = this.instanceByAgent.get(agentId);
      if (!instId) return null;
      const st = this.state.instances[instId]?.status;
      if (st === 'running') return 'challenge';
      if (st === 'pending') return 'paired';
      return null;
    }
    if (ph === 'society') {
      const policy = modePolicy(this.config.mode);
      return policy.societyMinutesBetween > 0 ? 'society' : null;
    }
    return null;
  }

  decisionsLeft(agentId: string): number {
    const profile = this.profileFor(agentId);
    const used = this.counters.decisions.get(agentId) ?? 0;
    switch (profile) {
      case 'negotiation':
        return Math.max(0, this.negotiationLimits.decisionsPerAgent - used);
      case 'paired':
        return Math.max(0, 2 - (this.counters.decisions.get(`${agentId}:paired`) ?? 0));
      case 'challenge': {
        const inst = this.instances.get(this.instanceByAgent.get(agentId) ?? '');
        if (!inst) return 0;
        // A pending deliverable from the teammate can always be reviewed.
        return inst.actionsLeft(agentId) > 0 ? inst.actionsLeft(agentId) : inst.pending && inst.pending.by !== agentId ? 1 : 0;
      }
      case 'society':
        return Math.max(0, 6 - (this.counters.decisions.get(`${agentId}:society`) ?? 0));
      default:
        return 0;
    }
  }

  private routeFor(agentId: string, profile: ActionProfile, observation: Observation): RouteName {
    if (profile === 'negotiation') return this.counters.firstDecisionDone.has(agentId) ? 'negotiation' : 'challenge_assessment';
    if (profile === 'paired' || profile === 'society') return 'social_routine';
    if (profile === 'challenge') {
      const step = this.instanceSteps.get(agentId) ?? 0;
      if (step === 0) return 'challenge_planning';
      const kinds = observation.triggerKinds;
      if (kinds.length > 0 && kinds.every((k) => k === 'teammate' || k === 'message')) return 'challenge_routine';
      return 'challenge_step';
    }
    return 'social_routine';
  }

  private async prepare(agentId: string, observation: Observation, profile: ActionProfile): Promise<PreparedDecision> {
    const p = this.participants.get(agentId)!;
    const a = this.state.agents[agentId]!;
    const route = this.routeFor(agentId, profile, observation);
    const n = this.currentModule?.meta.number;
    const inst = this.instances.get(this.instanceByAgent.get(agentId) ?? '');
    const teammate = inst ? inst.teammateOf(agentId) : this.teammateInFormation(agentId);
    const focus = [...(teammate ? [teammate] : []), ...observation.items.map((i) => i.from).filter((x): x is string => !!x)];
    const memories = await this.memory.retrieve(agentId, {
      query: `${this.currentModule?.meta.title ?? 'society'} ${observation.items.map((i) => i.text).join(' ')}`.slice(0, 1500),
      simTime: this.clock.now(),
      tokenBudget: 350,
      focusAgentIds: focus,
    });
    const wm = this.memory.workingMemory(agentId);
    const env = this.environments.get(a.environmentId)!;
    const zone = zoneAt(env, { x: Math.round(a.position.x), y: Math.round(a.position.y) });
    const conversation = this.comm.recentFor(agentId, { limit: 12, instanceId: inst ? inst.instanceId : undefined });
    const input: DecisionContextInput = {
      agent: { agentId, displayName: p.displayName, compactSummary: p.persona.compactSummary, workingStyle: p.persona.workingStyle, goals: wm.goals },
      profile,
      phase: this.phaseBlock(profile, inst),
      situation: {
        clock: formatSimClock(this.clock.now()),
        location: `${zone?.label ?? env.name}${inst ? ` (${inst.module.meta.title})` : ''}`,
        status: profile === 'negotiation' ? 'unpaired' : teammate ? `paired with ${this.nameOf(teammate)}` : a.status,
        teammate: teammate ? { id: teammate, name: this.nameOf(teammate) } : null,
        role: inst?.roles[agentId] ?? null,
        limits: this.limitsFor(agentId, profile, inst),
      },
      observation: observation.items.map((i) => ({ simTime: i.simTime, text: i.text, untrusted: i.untrusted, eventId: i.eventId })),
      conversation: conversation.map((m) => ({ from: m.from, fromName: this.nameOf(m.from), channel: m.channel, kind: m.kind, text: m.text, self: m.from === agentId })),
      memories: memories.map((m) => m.record.content),
      relationships: this.memory.relationshipsOf(agentId).map((r) => this.memory.describeRelationship(r, (id) => this.nameOf(id))),
      recentActions: wm.recentActions.map((r) => ({ action: r.action, result: r.result, ok: r.ok })),
      commitments: wm.commitments.map((c) => c.text),
    };
    if (profile === 'negotiation' || profile === 'paired') {
      const open = this.formation!.openFor(agentId);
      input.proposals = {
        incoming: open.incoming.map((x) => ({ proposalId: x.proposalId, from: x.from, fromName: this.nameOf(x.from), contribution: x.contribution, strengths: x.strengths, rationale: x.rationale })),
        outgoing: open.outgoing.map((x) => ({ proposalId: x.proposalId, to: x.to, toName: this.nameOf(x.to) })),
      };
      if (profile === 'negotiation') {
        input.candidates = this.formation!.survivors
          .filter((x) => x !== agentId)
          .map((x) => {
            const rel = this.memory.hasRelationship(agentId, x) ? this.memory.describeRelationship(this.memory.relationship(agentId, x), (id) => this.nameOf(id)) : undefined;
            return { agentId: x, name: this.nameOf(x), publicSummary: this.participants.get(x)!.persona.publicCapabilitySummary, available: !this.formation!.teamOf(x), history: rel?.replace(/^[^:]+: /, '') };
          });
      }
      input.environment = this.societyView(agentId, env);
    } else if (profile === 'challenge' && inst) {
      input.environment = {
        objects: inst.visibleObjects(agentId).map((o) => ({ id: o.id, name: o.name, state: o.state, actions: o.actions })),
        privateView: inst.observe(agentId) || undefined,
        draft: inst.describeDraft(),
        notes: inst.notesFor(agentId).map((nn) => nn.text),
        pendingArtifact: inst.pending ? { artifactId: inst.pending.artifactId, by: this.nameOf(inst.pending.by), summary: truncate(JSON.stringify(inst.pending.data), 600) } : null,
      };
    } else {
      input.environment = this.societyView(agentId, env);
    }
    if (this.detailNext.delete(agentId) && input.environment) {
      input.environment.privateView = `${input.environment.privateView ?? ''}\nYou look around carefully: ${env.props.filter((x) => x.label).map((x) => x.label).slice(0, 25).join(', ')}`.trim();
    }
    const built = buildDecisionContext(input);
    const challengeNumber = n;
    const scopes: BudgetScopeRef[] = [this.scope('tournament'), this.scope('agent', agentId)];
    if (challengeNumber !== undefined && this.phase.phase !== 'society') scopes.push(this.scope('challenge', challengeNumber));
    if (profile === 'negotiation' && challengeNumber !== undefined) scopes.push(this.scope('negotiation', challengeNumber));
    if (inst) scopes.push(this.scope('team', inst.teamId));
    return {
      profile,
      route,
      system: built.system,
      user: built.user,
      scopes,
      expectedFollowups: profile === 'negotiation' ? 2 : profile === 'challenge' ? 3 : 0,
      challengeNumber,
      teamId: inst?.teamId,
      purpose: `decision:${profile}`,
    };
  }

  private phaseBlock(profile: ActionProfile, inst: ChallengeInstance<unknown> | undefined): { title: string; brief: string } {
    const m = this.currentModule;
    if ((profile === 'challenge' || profile === 'paired') && inst) {
      const roles = inst.module.roles ? `\nRoles: ${inst.module.roles.names.join(', ')} — ${inst.module.roles.description}` : '';
      return { title: `CHALLENGE ${inst.module.meta.number}: ${inst.module.meta.title.toUpperCase()}`, brief: `${inst.module.brief}${roles}` };
    }
    if ((profile === 'negotiation' || profile === 'paired') && m) {
      const checkpoint = this.eliminationsEnabled() && isCheckpoint(m.meta.number);
      return {
        title: `PARTNER SELECTION FOR CHALLENGE ${m.meta.number}: ${m.meta.title.toUpperCase()}${checkpoint ? ' (ELIMINATION CHECKPOINT)' : ''}`,
        brief: `Upcoming challenge (you will receive the full environment when it starts):\n${m.brief}`,
      };
    }
    return { title: 'PIXEL SOCIETY — FREE TIME', brief: 'There is no active challenge right now.' };
  }

  private societyView(agentId: string, env: EnvironmentDefinition): NonNullable<DecisionContextInput['environment']> {
    const me = this.state.agents[agentId]!;
    const nearby = Object.values(this.state.agents)
      .filter((o) => o.agentId !== agentId && o.environmentId === me.environmentId && Math.abs(o.position.x - me.position.x) + Math.abs(o.position.y - me.position.y) <= 12)
      .map((o) => ({ id: o.agentId, name: o.displayName, activity: o.activity.label ?? o.activity.kind }));
    return { nearbyAgents: nearby, locations: env.zones.filter((z) => z.kind === 'location').map((z) => ({ id: z.id, label: z.label })) };
  }

  private limitsFor(agentId: string, profile: ActionProfile, inst?: ChallengeInstance<unknown>): Record<string, number | string> {
    if (profile === 'negotiation') {
      const s = this.formation!.stats(agentId);
      return {
        'negotiation turns': this.decisionsLeft(agentId),
        messages: this.comm.remainingMessages(agentId, `neg:${this.formation!.challengeNumber}`),
        'open proposals': `${this.formation!.openFor(agentId).outgoing.length}/${this.negotiationLimits.openProposalsPerAgent}`,
        'counter-proposals left': Math.max(0, this.negotiationLimits.counterProposalsPerAgent - s.counters),
        'unpaired residents': this.formation!.unpaired().length,
      };
    }
    if (profile === 'challenge' && inst) {
      return {
        'actions left': inst.actionsLeft(agentId),
        'teammate actions left': inst.actionsLeft(inst.teammateOf(agentId)),
        'team messages left': this.comm.remainingMessages(agentId, inst.instanceId),
      };
    }
    return { turns: this.decisionsLeft(agentId) };
  }

  private mockDecision(agentId: string, observation: Observation, profile: ActionProfile): Decision {
    if (profile === 'negotiation') {
      const f = this.formation!;
      const open = f.openFor(agentId);
      return mockNegotiationDecision({
        agentId,
        challengeNumber: f.challengeNumber,
        seed: this.seed,
        decisionsMade: this.counters.decisions.get(agentId) ?? 0,
        available: f.survivors.filter((x) => x !== agentId && !f.teamOf(x)),
        incoming: open.incoming,
        outgoing: open.outgoing,
        sentiment: (o) => (this.memory.hasRelationship(agentId, o) ? this.memory.relationship(agentId, o).sentiment : 0),
        publicSummaryOf: (id) => this.participants.get(id)?.persona.publicCapabilitySummary ?? '',
      });
    }
    if (profile === 'challenge') {
      const inst = this.instances.get(this.instanceByAgent.get(agentId) ?? '');
      if (inst) return inst.mockDecision(agentId, this.instanceSteps.get(agentId) ?? 0, this.lastResults.get(agentId) ?? null);
    }
    void observation;
    return { action: { type: 'wait', until: 'any' }, rationale: 'Mock policy: nothing to do right now.' };
  }

  private validate(agentId: string, decision: Decision, profile: ActionProfile): { ok: true } | { ok: false; reason: string } {
    const allowed = ACTION_PROFILES[profile] as readonly string[];
    if (!allowed.includes(decision.action.type)) return { ok: false, reason: `"${decision.action.type}" is not available right now (${profile}). Available: ${allowed.join(', ')}.` };
    const a = decision.action;
    const known = (id: string) => this.participants.has(id);
    if ('to' in a && typeof a.to === 'string' && !known(a.to)) return { ok: false, reason: `Unknown resident id "${a.to}".` };
    if (a.type === 'start_conversation' && !known(a.with)) return { ok: false, reason: `Unknown resident id "${a.with}".` };
    if (a.type === 'send_message' && a.to.some((x) => !known(x))) return { ok: false, reason: 'One of the recipients is not a resident id.' };
    if (a.type === 'interact') {
      const inst = this.instances.get(this.instanceByAgent.get(agentId) ?? '');
      if (!inst) return { ok: false, reason: 'You are not inside a challenge.' };
      if (!inst.canPerceiveObject(agentId, a.objectId)) return { ok: false, reason: `There is no object "${a.objectId}" you can use here.` };
    }
    return { ok: true };
  }

  private actionStarted(agentId: string, decision: Decision, decisionId: string): string {
    const actionId = newId('act');
    const { type, ...params } = decision.action as AgentAction & Record<string, unknown>;
    this.emit({
      type: 'agent.action_started',
      payload: { agentId, actionId, decisionId, actionType: type, params: params as Record<string, unknown> },
      actor: { kind: 'agent', id: agentId },
      visibility: this.instanceByAgent.get(agentId) ? { scope: 'instance', instanceId: this.instanceByAgent.get(agentId)! } : ['propose_partnership', 'accept_proposal', 'reject_proposal', 'counter_proposal', 'withdraw_proposal', 'request_clarification'].includes(type) ? { scope: 'private', agentIds: [agentId] } : { scope: 'public' },
    });
    return actionId;
  }

  private finishNow(agentId: string, actionId: string, actionType: ActionType, ok: boolean, text: string, summary?: string): ExecutionOutcome {
    this.emit({
      type: ok ? 'agent.action_completed' : 'agent.action_failed',
      payload: ok
        ? { agentId, actionId, actionType, resultSummary: truncate(summary ?? text, 200) }
        : { agentId, actionId, actionType, stage: 'execution', reason: truncate(text, 200) },
      actor: { kind: 'system' },
    } as EventDraft);
    return { ok, result: text };
  }

  private async execute(agentId: string, decision: Decision, decisionId: string): Promise<ExecutionOutcome> {
    const profile = this.profileFor(agentId);
    const outcome = await this.executeAction(agentId, decision, decisionId);
    // Inside a challenge an agent keeps working after its own instant actions; elsewhere it waits for others.
    if (profile === 'challenge' && outcome.ok && !outcome.pending && decision.action.type !== 'wait' && this.instanceByAgent.has(agentId)) {
      const id = this.instanceByAgent.get(agentId)!;
      if (this.state.instances[id]?.status === 'running') outcome.followUp = true;
    }
    return outcome;
  }

  private async executeAction(agentId: string, decision: Decision, decisionId: string): Promise<ExecutionOutcome> {
    const profile = this.profileFor(agentId);
    const a = decision.action;
    if (profile === 'negotiation') {
      this.counters.decisions.set(agentId, (this.counters.decisions.get(agentId) ?? 0) + 1);
      this.counters.firstDecisionDone.add(agentId);
    } else if (profile === 'paired') this.counters.decisions.set(`${agentId}:paired`, (this.counters.decisions.get(`${agentId}:paired`) ?? 0) + 1);
    else if (profile === 'society') this.counters.decisions.set(`${agentId}:society`, (this.counters.decisions.get(`${agentId}:society`) ?? 0) + 1);
    const inst = this.instances.get(this.instanceByAgent.get(agentId) ?? '');
    if (profile === 'challenge') this.instanceSteps.set(agentId, (this.instanceSteps.get(agentId) ?? 0) + 1);
    const countChallengeAction = (ok: boolean) => {
      if (profile === 'challenge' && inst && a.type !== 'wait') inst.countAction(agentId, ok);
    };
    const actionId = this.actionStarted(agentId, decision, decisionId);
    if (decision.message && !['send_message', 'ask_question', 'start_conversation', 'accept_proposal'].includes(a.type)) {
      this.speak(agentId, decision.message, a);
    }

    switch (a.type) {
      case 'wait':
        return this.finishNow(agentId, actionId, 'wait', true, 'You wait.', 'waiting');
      case 'observe':
        this.detailNext.add(agentId);
        this.notify(agentId, { text: 'You take a careful look around.', kind: 'system', trigger: true });
        return this.finishNow(agentId, actionId, 'observe', true, 'You looked around carefully.');
      case 'reflect':
        void this.reflectAll([agentId], this.currentModule?.meta.number ?? 0);
        return this.finishNow(agentId, actionId, 'reflect', true, 'You took a moment to reflect.');
      case 'move_to': {
        const me = this.state.agents[agentId]!;
        const env = this.environments.get(me.environmentId)!;
        const grid = this.grids.get(me.environmentId)!;
        let goals: Vec2[] = [];
        let label = a.target;
        let kind: 'location' | 'object' | 'agent' = 'location';
        const zone = env.zones.find((z) => z.id === a.target);
        const prop = findProp(env, a.target);
        const other = this.state.agents[a.target];
        if (zone) {
          const c = grid.nearestWalkable({ x: zone.rect.x + Math.floor(zone.rect.w / 2), y: zone.rect.y + Math.floor(zone.rect.h / 2) });
          if (c) goals = [c];
          label = zone.label;
        } else if (prop) {
          goals = grid.interactionTiles(prop);
          label = prop.label ?? prop.id;
          kind = 'object';
        } else if (other && other.environmentId === me.environmentId) {
          goals = grid.interactionTiles({ x: Math.round(other.position.x), y: Math.round(other.position.y), w: 1, h: 1 });
          label = other.displayName;
          kind = 'agent';
        }
        if (!goals.length) {
          countChallengeAction(false);
          return this.finishNow(agentId, actionId, 'move_to', false, `"${a.target}" is not a place, object or resident you can reach here.`);
        }
        countChallengeAction(true);
        if (!this.walkTo(agentId, goals, label, { kind, id: a.target }, { kind: 'arrive', actionId, label })) {
          return this.finishNow(agentId, actionId, 'move_to', false, `You cannot find a way to ${label}.`);
        }
        return { ok: true, result: `Walking to ${label}.`, pending: true };
      }
      case 'start_conversation': {
        const other = this.state.agents[a.with];
        const me = this.state.agents[agentId]!;
        if (!other || other.environmentId !== me.environmentId || other.status !== 'active') return this.finishNow(agentId, actionId, a.type, false, `${this.nameOf(a.with)} is not here.`);
        const grid = this.grids.get(me.environmentId)!;
        const goals = grid.interactionTiles({ x: Math.round(other.position.x), y: Math.round(other.position.y), w: 1, h: 1 });
        if (!this.walkTo(agentId, goals, other.displayName, { kind: 'agent', id: a.with }, { kind: 'conversation', actionId, withId: a.with, opening: a.opening })) {
          return this.finishNow(agentId, actionId, a.type, false, `You cannot reach ${other.displayName}.`);
        }
        return { ok: true, result: `Walking over to ${other.displayName}.`, pending: true };
      }
      case 'send_message':
      case 'ask_question':
      case 'request_help':
      case 'volunteer':
      case 'recommend_agent': {
        const r = this.sendMessage(agentId, a);
        countChallengeAction(r.ok);
        return this.finishNow(agentId, actionId, a.type, r.ok, r.text);
      }
      case 'propose_partnership':
      case 'accept_proposal':
      case 'reject_proposal':
      case 'counter_proposal':
      case 'withdraw_proposal':
      case 'request_clarification': {
        const r = this.negotiate(agentId, a, decision.message);
        return this.finishNow(agentId, actionId, a.type, r.ok, r.text);
      }
      case 'negotiate_responsibilities': {
        const teamId = inst?.teamId ?? this.formation?.teamOf(agentId);
        if (!teamId) return this.finishNow(agentId, actionId, a.type, false, 'You do not have a teammate yet.');
        const mate = inst ? inst.teammateOf(agentId) : this.teammateInFormation(agentId);
        const valid = a.responsibilities.filter((r) => r.agentId === agentId || r.agentId === mate);
        const ev = this.emit({ type: 'team.responsibilities_set', payload: { teamId, responsibilities: valid, by: agentId, note: a.note }, actor: { kind: 'agent', id: agentId }, visibility: inst ? { scope: 'instance', instanceId: inst.instanceId } : { scope: 'public' } });
        const text = valid.map((r) => `${this.nameOf(r.agentId)}: ${r.items.join('; ')}`).join(' | ');
        if (mate) this.notify(mate, { text: `${this.nameOf(agentId)} proposed a split of responsibilities — ${text}`, kind: 'teammate', trigger: true, untrusted: true, eventId: ev.id, from: agentId });
        this.memory.addCommitment(agentId, `Agreed split: ${text}`, mate ?? undefined, this.currentModule?.meta.number);
        if (mate) this.memory.addCommitment(mate, `Agreed split: ${text}`, agentId, this.currentModule?.meta.number);
        countChallengeAction(true);
        return this.finishNow(agentId, actionId, a.type, true, `You shared a split of responsibilities: ${text}`);
      }
      case 'interact': {
        if (!inst) return this.finishNow(agentId, actionId, a.type, false, 'You are not inside a challenge.');
        const env = this.environments.get(inst.instanceId)!;
        const prop = findProp(env, a.objectId);
        const me = this.state.agents[agentId]!;
        const args = argsToRecord(a.args);
        if (prop && !isAdjacentToRect({ x: Math.round(me.position.x), y: Math.round(me.position.y) }, prop)) {
          const grid = this.grids.get(inst.instanceId)!;
          if (!this.walkTo(agentId, grid.interactionTiles(prop), prop.label ?? prop.id, { kind: 'object', id: a.objectId }, { kind: 'interact', actionId, objectId: a.objectId, action: a.action, args })) {
            countChallengeAction(false);
            return this.finishNow(agentId, actionId, a.type, false, `You cannot reach ${prop.label ?? a.objectId}.`);
          }
          return { ok: true, result: `Walking to ${prop.label ?? a.objectId}.`, pending: true };
        }
        this.performInteraction(agentId, actionId, a.objectId, a.action, args);
        return { ok: true, result: 'Working…', pending: true };
      }
      case 'vote': {
        if (!inst) return this.finishNow(agentId, actionId, a.type, false, 'There is no open ballot here.');
        const args: Record<string, string> = { option: a.option, ...(a.reason ? { reason: a.reason } : {}) };
        this.performInteraction(agentId, actionId, a.ballotId, 'vote', args);
        return { ok: true, result: 'Voting…', pending: true };
      }
      case 'claim_role': {
        if (!inst) return this.finishNow(agentId, actionId, a.type, false, 'There are no roles to claim here.');
        const r = inst.claimRole(agentId, a.role);
        countChallengeAction(r.ok);
        if (!r.ok) return this.finishNow(agentId, actionId, a.type, false, r.error);
        const ev = this.emit({ type: 'instance.role_assigned', payload: { instanceId: inst.instanceId, agentId, role: a.role }, actor: { kind: 'agent', id: agentId }, visibility: { scope: 'instance', instanceId: inst.instanceId } });
        this.notify(inst.teammateOf(agentId), { text: `${this.nameOf(agentId)} took the ${a.role} role.`, kind: 'teammate', trigger: true, eventId: ev.id, from: agentId });
        this.afterChallengeAction(agentId);
        return this.finishNow(agentId, actionId, a.type, true, `You are now the ${a.role}.`);
      }
      case 'submit_artifact': {
        if (!inst) return this.finishNow(agentId, actionId, a.type, false, 'There is nothing to submit here.');
        const r = inst.submit(agentId, a.fields);
        countChallengeAction(r.ok);
        if (!r.ok) {
          this.afterChallengeAction(agentId);
          return this.finishNow(agentId, actionId, a.type, false, r.error);
        }
        const ev = this.emit({
          type: 'artifact.submitted',
          payload: { instanceId: inst.instanceId, teamId: inst.teamId, artifactId: r.artifactId, by: agentId, artifact: (inst.final ?? inst.pending)!.data, pendingConfirmation: !r.autoConfirmed },
          actor: { kind: 'agent', id: agentId },
          visibility: { scope: 'instance', instanceId: inst.instanceId },
        });
        this.setActivity(agentId, 'writing', 'submitting the deliverable', undefined, 4000);
        if (!r.autoConfirmed) {
          this.notify(inst.teammateOf(agentId), {
            text: `${this.nameOf(agentId)} submitted the deliverable ${r.artifactId}. Review it, then confirm_submission or request_revision.`,
            kind: 'teammate',
            trigger: true,
            eventId: ev.id,
            from: agentId,
          });
        }
        this.afterChallengeAction(agentId);
        return this.finishNow(agentId, actionId, a.type, true, r.autoConfirmed ? 'Deliverable submitted and finalized.' : `Deliverable ${r.artifactId} submitted; waiting for your teammate to confirm.`);
      }
      case 'confirm_submission': {
        if (!inst) return this.finishNow(agentId, actionId, a.type, false, 'There is nothing to confirm.');
        const r = inst.confirm(agentId, a.artifactId);
        countChallengeAction(r.ok);
        if (!r.ok) return this.finishNow(agentId, actionId, a.type, false, r.error);
        this.emit({ type: 'artifact.confirmed', payload: { instanceId: inst.instanceId, artifactId: a.artifactId, by: agentId }, actor: { kind: 'agent', id: agentId }, visibility: { scope: 'instance', instanceId: inst.instanceId } });
        const out = this.finishNow(agentId, actionId, a.type, true, 'You confirmed the deliverable. The challenge is complete for your team.');
        this.afterChallengeAction(agentId);
        return out;
      }
      case 'request_revision': {
        if (!inst) return this.finishNow(agentId, actionId, a.type, false, 'There is nothing to revise.');
        const r = inst.requestRevision(agentId, a.artifactId);
        countChallengeAction(r.ok);
        if (!r.ok) return this.finishNow(agentId, actionId, a.type, false, r.error);
        const ev = this.emit({ type: 'artifact.revision_requested', payload: { instanceId: inst.instanceId, artifactId: a.artifactId, by: agentId, note: a.note }, actor: { kind: 'agent', id: agentId }, visibility: { scope: 'instance', instanceId: inst.instanceId } });
        this.notify(inst.teammateOf(agentId), { text: `${this.nameOf(agentId)} asked for a revision: ${a.note}`, kind: 'teammate', trigger: true, untrusted: true, eventId: ev.id, from: agentId });
        this.afterChallengeAction(agentId);
        return this.finishNow(agentId, actionId, a.type, true, 'You asked your teammate to revise the deliverable.');
      }
      default:
        return this.finishNow(agentId, actionId, (a as AgentAction).type, false, 'Unsupported action.');
    }
  }

  private performInteraction(agentId: string, actionId: string, objectId: string, action: string, args: Record<string, string>): void {
    const inst = this.instances.get(this.instanceByAgent.get(agentId) ?? '');
    if (!inst || this.state.instances[inst.instanceId]?.status !== 'running') {
      this.timers.schedule(this.clock.now(), { kind: 'action_done', agentId, actionId, actionType: 'interact', text: 'The challenge is no longer running.', ok: false, summary: 'challenge over' });
      return;
    }
    const out = inst.interact(agentId, objectId, action, args, this.clock.now());
    inst.countAction(agentId, out.ok);
    if (!out.ok) {
      this.timers.schedule(this.clock.now(), { kind: 'action_done', agentId, actionId, actionType: 'interact', text: out.result, ok: false, summary: out.error ?? out.result });
      return;
    }
    const vis: Visibility = { scope: 'instance', instanceId: inst.instanceId };
    const ev = this.emit({
      type: 'object.state_changed',
      payload: { instanceId: inst.instanceId, objectId, patch: out.publicPatch ?? {}, summary: out.summary ? `${this.nameOf(agentId)} ${out.summary}` : `${this.nameOf(agentId)} used ${objectId}` },
      actor: { kind: 'agent', id: agentId },
      visibility: vis,
    });
    for (const n of out.npc ?? []) this.emit({ type: 'npc.state_changed', payload: { instanceId: inst.instanceId, npcId: n.npcId, state: n.state, line: n.line }, actor: { kind: 'npc', id: n.npcId }, visibility: vis });
    this.setActivity(agentId, (out.activity ?? 'interacting') as ActivityKindLike, `${action} @ ${objectId}`, objectId);
    if (out.moveActor?.path?.length) {
      const me = this.state.agents[agentId]!;
      const path = out.moveActor.path;
      this.emit({
        type: 'agent.movement_started',
        payload: { agentId, environmentId: me.environmentId, path, durationMs: pathDurationMs(path.map(([x, y]) => ({ x, y }))), destination: { kind: 'tile', id: `${path.at(-1)![0]},${path.at(-1)![1]}`, label: 'maze' } },
        actor: { kind: 'agent', id: agentId },
        visibility: vis,
      });
      const last = path[path.length - 1]!;
      const prev = path.length > 1 ? path[path.length - 2]! : last;
      this.timers.schedule(this.clock.now() + pathDurationMs(path.map(([x, y]) => ({ x, y }))), {
        kind: 'move_done',
        agentId,
        envId: me.environmentId,
        to: { x: last[0], y: last[1] },
        facing: facingBetween({ x: prev[0], y: prev[1] }, { x: last[0], y: last[1] }),
        after: { kind: 'system' },
      });
    }
    const mate = inst.teammateOf(agentId);
    if (out.summary) this.notify(mate, { text: `${this.nameOf(agentId)} ${out.summary}.`, kind: 'environment', trigger: false, eventId: ev.id });
    this.perceive(agentId, ev.id, `You ${out.summary ?? `used ${objectId}`}`);
    const duration = Math.max(out.durationMs, out.moveActor?.path ? pathDurationMs(out.moveActor.path.map(([x, y]) => ({ x, y }))) : 0);
    this.timers.schedule(this.clock.now() + duration, {
      kind: 'action_done',
      agentId,
      actionId,
      actionType: 'interact',
      text: out.result,
      ok: true,
      summary: out.summary ?? `${action} on ${objectId}`,
    });
  }

  private speak(agentId: string, text: string, action: AgentAction): void {
    const inst = this.instanceByAgent.get(agentId);
    const to = 'to' in action && typeof action.to === 'string' ? [action.to] : [];
    const channel = inst ? 'team' : to.length ? 'private' : 'public';
    const r = this.comm.send({ from: agentId, channel, to, text, kind: 'chat' }, inst ?? `neg:${this.currentModule?.meta.number ?? 0}`, this.clock.now(), 1000);
    if (r.ok) this.deliver(r.message, false);
  }

  private sendMessage(agentId: string, a: Extract<AgentAction, { type: 'send_message' | 'ask_question' | 'request_help' | 'volunteer' | 'recommend_agent' }>): { ok: boolean; text: string } {
    const inst = this.instanceByAgent.get(agentId);
    const phaseKey = inst ?? (this.formation ? `neg:${this.formation.challengeNumber}` : 'society');
    let msg: { channel: 'public' | 'private' | 'team' | 'announcement'; to: string[]; text: string; kind: 'chat' | 'question' | 'answer' | 'volunteer' | 'recommendation' | 'clarification' | 'help_request' };
    switch (a.type) {
      case 'send_message':
        msg = { channel: a.channel, to: a.to, text: a.text, kind: a.kind ?? 'chat' };
        break;
      case 'ask_question':
        msg = { channel: inst ? 'team' : 'private', to: [a.to], text: a.question, kind: 'question' };
        break;
      case 'request_help':
        msg = { channel: 'team', to: [], text: a.question, kind: 'help_request' };
        break;
      case 'volunteer':
        msg = { channel: 'announcement', to: [], text: a.statement, kind: 'volunteer' };
        break;
      case 'recommend_agent':
        msg = { channel: 'private', to: [a.to], text: `I recommend ${this.nameOf(a.recommend)} (${a.recommend}): ${a.reason}`, kind: 'recommendation' };
        break;
    }
    const quota = inst ? (this.instances.get(inst)?.module.limits.teamMessagesPerAgent ?? 12) : this.negotiationLimits.messagesPerAgent;
    const r = this.comm.send({ from: agentId, ...msg }, phaseKey, this.clock.now(), quota);
    if (!r.ok) return { ok: false, text: r.reason };
    this.deliver(r.message, true);
    return { ok: true, text: `Message delivered to ${r.message.recipients.length ? r.message.recipients.map((x) => this.nameOf(x)).join(', ') : 'nobody nearby'}.` };
  }

  private deliver(m: DeliveredMessage, allowTriggers: boolean): void {
    const visibility: Visibility =
      m.channel === 'private'
        ? { scope: 'private', agentIds: [m.from, ...m.to] }
        : m.channel === 'team'
          ? { scope: 'instance', instanceId: m.instanceId }
          : { scope: 'public' };
    const ev = this.emit({
      type: 'message.sent',
      payload: { messageId: m.messageId, from: m.from, channel: m.channel, to: m.channel === 'team' ? m.recipients : m.to, environmentId: m.environmentId, instanceId: m.instanceId, locationId: m.locationId, text: m.text, kind: m.kind },
      actor: { kind: 'agent', id: m.from },
      visibility,
    });
    this.setActivity(m.from, 'talking', truncate(m.text, 40), undefined, 2500);
    this.perceive(m.from, ev.id, `You said (${m.channel}): ${m.text}`);
    for (const r of m.recipients) {
      const trigger = allowTriggers && m.triggers.includes(r);
      this.notify(r, {
        text: `${this.nameOf(m.from)} (${m.from}) ${m.channel === 'announcement' ? 'posted on the board' : `said (${m.channel})`}: ${m.text}`,
        kind: m.channel === 'team' ? 'teammate' : 'message',
        trigger,
        untrusted: true,
        eventId: ev.id,
        from: m.from,
      });
      this.memory.observeInteraction(r, m.from, 'message', ev.id, this.clock.now());
      this.memory.observeInteraction(m.from, r, 'message', ev.id, this.clock.now());
    }
  }

  private openConversation(agentId: string, withId: string, opening: string, actionId: string): void {
    const convId = this.comm.startConversation(agentId, withId);
    const me = this.state.agents[agentId]!;
    this.emit({ type: 'conversation.started', payload: { conversationId: convId, participants: [agentId, withId], environmentId: me.environmentId }, actor: { kind: 'agent', id: agentId } });
    const r = this.comm.send({ from: agentId, channel: 'private', to: [withId], text: opening, kind: 'chat' }, this.formation ? `neg:${this.formation.challengeNumber}` : 'society', this.clock.now(), 1000);
    if (r.ok) this.deliver(r.message, true);
    this.timers.schedule(this.clock.now(), { kind: 'action_done', agentId, actionId, actionType: 'start_conversation', text: `You started talking with ${this.nameOf(withId)}.`, ok: r.ok, summary: `talking with ${this.nameOf(withId)}` });
  }

  private negotiate(agentId: string, a: Extract<AgentAction, { type: 'propose_partnership' | 'accept_proposal' | 'reject_proposal' | 'counter_proposal' | 'withdraw_proposal' | 'request_clarification' }>, message?: string): { ok: boolean; text: string } {
    const f = this.formation;
    if (!f) return { ok: false, text: 'There is no negotiation right now.' };
    let res;
    switch (a.type) {
      case 'propose_partnership':
        res = f.propose(agentId, a.to, { contribution: a.contribution, strengths: a.strengths, rationale: a.rationale });
        break;
      case 'accept_proposal':
        res = f.accept(agentId, a.proposalId, a.message ?? message);
        break;
      case 'reject_proposal':
        res = f.reject(agentId, a.proposalId, a.reason);
        break;
      case 'counter_proposal':
        res = f.counter(agentId, a.proposalId, { contribution: a.contribution, rationale: a.rationale });
        break;
      case 'withdraw_proposal':
        res = f.withdraw(agentId, a.proposalId, a.reason);
        break;
      case 'request_clarification':
        res = f.clarify(agentId, a.proposalId, a.question);
        break;
    }
    if (!res.ok) return { ok: false, text: res.reason };
    let lastEventId: string | undefined;
    for (const e of res.events) {
      const ev = this.emit(e);
      lastEventId = ev.id;
      this.memoryForNegotiationEvent(ev as AnyEvent);
    }
    for (const t of res.trigger) {
      this.notify(t, { text: this.describeNegotiationFor(t, a, agentId, res.proposal?.proposalId, res.team), kind: a.type === 'propose_partnership' ? 'proposal' : 'proposal_response', trigger: true, untrusted: true, eventId: lastEventId, from: agentId });
    }
    if (res.team) {
      for (const m of res.team.members) {
        this.setActivity(m, 'handshake', 'new partnership', undefined, 3000);
        this.comm.noteProgress(res.team.members[0], res.team.members[1]);
        const partner = m === res.team.members[0] ? res.team.members[1] : res.team.members[0];
        this.memory.addCommitment(m, `Partner for challenge ${f.challengeNumber}: ${this.nameOf(partner)}`, partner, f.challengeNumber);
        if (m !== agentId) this.harness.clearInbox(m, (i) => i.kind !== 'proposal');
      }
    }
    if (a.type === 'propose_partnership') this.comm.noteProgress(agentId, a.to);
    return { ok: true, text: this.describeNegotiationResult(a, res.proposal?.proposalId, res.team) };
  }

  private describeNegotiationFor(target: string, a: AgentAction, actor: string, proposalId?: string, team?: { teamId: string; members: [string, string] }): string {
    const who = `${this.nameOf(actor)} (${actor})`;
    switch (a.type) {
      case 'propose_partnership':
        return `${who} proposed a partnership (${proposalId}): contribution "${a.contribution}"; strengths "${a.strengths}"; why "${a.rationale}".`;
      case 'accept_proposal':
        return team && team.members.includes(target) ? `${who} accepted your proposal — you are now partners.` : `${who} committed to another partner; your proposal involving them was cancelled.`;
      case 'reject_proposal':
        return `${who} declined your proposal: "${a.reason}".`;
      case 'counter_proposal':
        return `${who} countered your proposal (${proposalId}): "${a.contribution}" — "${a.rationale}".`;
      case 'request_clarification':
        return `${who} asked about proposal ${a.proposalId}: "${a.question}".`;
      default:
        return `${who} updated a proposal.`;
    }
  }

  private describeNegotiationResult(a: AgentAction, proposalId?: string, team?: { teamId: string; members: [string, string] }): string {
    switch (a.type) {
      case 'propose_partnership':
        return `Proposal ${proposalId} sent to ${this.nameOf(a.to)}.`;
      case 'accept_proposal':
        return team ? `You are now partners (team ${team.teamId}).` : 'Accepted.';
      case 'reject_proposal':
        return 'You declined the proposal.';
      case 'counter_proposal':
        return `Counter-proposal ${proposalId} sent.`;
      case 'withdraw_proposal':
        return 'Proposal withdrawn.';
      case 'request_clarification':
        return 'Question sent.';
      default:
        return 'Done.';
    }
  }

  private memoryForNegotiationEvent(ev: AnyEvent): void {
    const now = this.clock.now();
    switch (ev.type) {
      case 'proposal.created': {
        const p = ev.payload;
        this.memory.observeInteraction(p.from, p.to, 'proposal_sent', ev.id, now);
        this.memory.observeInteraction(p.to, p.from, 'proposal_received', ev.id, now);
        this.perceive(p.from, ev.id, `You proposed to ${this.nameOf(p.to)}`);
        this.perceive(p.to, ev.id, `${this.nameOf(p.from)} proposed to you`);
        void this.memory.record({ agentId: p.from, kind: 'episodic', content: `You proposed to ${this.nameOf(p.to)} for challenge ${p.challengeNumber}: "${truncate(p.contribution, 120)}".`, importance: 5, simTime: now, challengeNumber: p.challengeNumber, relatedAgentIds: [p.to], sourceEventIds: [ev.id] });
        void this.memory.record({ agentId: p.to, kind: 'episodic', content: `${this.nameOf(p.from)} proposed to partner with you for challenge ${p.challengeNumber}.`, importance: 5, simTime: now, challengeNumber: p.challengeNumber, relatedAgentIds: [p.from], sourceEventIds: [ev.id] });
        break;
      }
      case 'proposal.accepted':
      case 'proposal.rejected': {
        const prop = this.formation?.proposals.get(ev.payload.proposalId);
        if (!prop) break;
        const accepted = ev.type === 'proposal.accepted';
        this.memory.observeInteraction(prop.from, prop.to, accepted ? 'accepted_by_other' : 'rejected_by_other', ev.id, now);
        this.memory.observeInteraction(prop.to, prop.from, accepted ? 'accepted_from_other' : 'rejected_from_other', ev.id, now);
        this.perceive(prop.from, ev.id, `${this.nameOf(prop.to)} ${accepted ? 'accepted' : 'declined'} your proposal`);
        this.perceive(prop.to, ev.id, `You ${accepted ? 'accepted' : 'declined'} ${this.nameOf(prop.from)}'s proposal`);
        void this.memory.record({ agentId: prop.from, kind: 'episodic', content: `${this.nameOf(prop.to)} ${accepted ? 'accepted' : 'declined'} your partnership proposal for challenge ${prop.challengeNumber}.`, importance: accepted ? 7 : 6, simTime: now, challengeNumber: prop.challengeNumber, relatedAgentIds: [prop.to], sourceEventIds: [ev.id] });
        void this.memory.record({ agentId: prop.to, kind: 'episodic', content: `You ${accepted ? 'accepted' : 'declined'} ${this.nameOf(prop.from)}'s partnership proposal for challenge ${prop.challengeNumber}.`, importance: accepted ? 7 : 4, simTime: now, challengeNumber: prop.challengeNumber, relatedAgentIds: [prop.from], sourceEventIds: [ev.id] });
        break;
      }
      default:
        break;
    }
  }

  private async record(agentId: string, decision: Decision, outcome: ExecutionOutcome): Promise<void> {
    if (!outcome.pending) this.memory.noteAction(agentId, this.clock.now(), describeAction(decision), outcome.result, outcome.ok);
    if (!outcome.ok) this.lastResults.set(agentId, outcome.result);
  }

  // ───────────────────────── Queries ─────────────────────────

  status(): RunStatusDto {
    return {
      runId: this.runId,
      name: this.config.name,
      status: this.state.status,
      pauseReason: (this.state.pauseReason ?? undefined) as RunStatusDto['pauseReason'],
      phase: this.phase.phase as ChallengePhase,
      currentChallenge: this.state.currentChallenge,
      roundName: this.state.roundName,
      simTime: this.clock.now(),
      speed: this.clock.currentSpeed,
      simulationMode: this.config.simulationMode,
      executionMode: this.config.executionMode,
      maxConcurrentInstances: this.config.maxConcurrentInstances,
      lastSeq: this.seq,
      activeAgents: this.activeAgents().length,
      eliminatedAgents: Object.values(this.state.agents).filter((a) => a.status === 'eliminated').length,
    };
  }

  get currentPhase(): ChallengePhase {
    return this.phase.phase;
  }

  get challengeOrder(): number[] {
    return [...this.order];
  }

  get playedChallenges(): number {
    return this.challengeIndex + 1;
  }

  instance(instanceId: string): ChallengeInstance<unknown> | undefined {
    return this.instances.get(instanceId);
  }

  participant(agentId: string): RuntimeParticipant | undefined {
    return this.participants.get(agentId);
  }
}

type ActivityKindLike = ActivityKind;

function describeAction(d: Decision): string {
  const a = d.action as Record<string, unknown> & { type: string };
  const detail = ['to', 'with', 'target', 'objectId', 'proposalId', 'role', 'ballotId']
    .map((k) => (typeof a[k] === 'string' ? `${k}=${a[k]}` : ''))
    .filter(Boolean)
    .join(' ');
  const verb = a.type === 'interact' ? `${a.type} ${String(a.action)}` : a.type;
  return `${verb}${detail ? ` (${detail})` : ''}`;
}

function defaultVisibility(draft: EventDraft): Visibility {
  const p = draft.payload as { instanceId?: string };
  if (p && typeof p === 'object' && typeof p.instanceId === 'string' && draft.type !== 'evaluation.completed') return { scope: 'instance', instanceId: p.instanceId };
  return { scope: 'public' };
}
