import {
  decisionSchemaForProfile,
  newId,
  normalizeDecision,
  truncate,
  type ActionProfile,
  type Decision,
  type EventDraft,
  type Preset,
  type RouteName,
} from '@pixel/shared';
import type { BudgetScopeRef, ClaudeGateway, GatewayFailure, SystemBlock } from '@pixel/claude-gateway';

/**
 * Custom agent harness (spec §9): Observe → Retrieve memory → Construct context → Decide → Validate → Execute →
 * Record outcome → Reflect. The harness owns scheduling, concurrency, coalescing, limits, retries and pause/resume;
 * everything about the world is delegated to the host (the simulation runtime).
 */

export type TriggerKind = 'message' | 'proposal' | 'proposal_response' | 'teammate' | 'action_result' | 'challenge' | 'environment' | 'system' | 'feedback';

export interface InboxItem {
  simTime: number;
  text: string;
  kind: TriggerKind;
  /** Whether this item requires the agent's attention (starts a decision). Passive items wait for the next one. */
  trigger: boolean;
  untrusted?: boolean;
  eventId?: string;
  from?: string;
}

export interface Observation {
  items: InboxItem[];
  triggerKinds: TriggerKind[];
}

export interface PreparedDecision {
  profile: ActionProfile;
  route: RouteName;
  system: SystemBlock[];
  user: string;
  scopes: BudgetScopeRef[];
  expectedFollowups: number;
  challengeNumber?: number;
  teamId?: string;
  purpose: string;
}

export interface ExecutionOutcome {
  ok: boolean;
  /** Text describing the result for the agent's working memory / next observation. */
  result: string;
  /** If the action takes simulated time (movement, long interaction), the harness waits for completeAction(). */
  pending?: boolean;
  /** For instant actions: let the agent decide again right away (e.g. continue working inside a challenge). */
  followUp?: boolean;
}

export interface HarnessHost {
  /** Profile for the agent right now, or null if it must not decide (eliminated, waiting for the run). */
  profileFor(agentId: string): ActionProfile | null;
  /** Remaining decisions in the agent's current phase (0 = none; the agent is skipped). */
  decisionsLeft(agentId: string): number;
  /** Retrieve memories + build the context for this observation (Retrieve Memory + Construct Context). */
  prepare(agentId: string, observation: Observation, profile: ActionProfile): Promise<PreparedDecision>;
  /** Zero-token rule-based decision for mock mode (clearly labelled). */
  mockDecision(agentId: string, observation: Observation, profile: ActionProfile): Decision;
  /** Semantic validation against authoritative state (profile, references, permissions, preconditions, limits). */
  validate(agentId: string, decision: Decision, profile: ActionProfile): { ok: true } | { ok: false; reason: string };
  /** Execute a validated decision through the deterministic engines (emits world events). */
  execute(agentId: string, decision: Decision, decisionId: string): Promise<ExecutionOutcome>;
  /** Record the outcome in memory (episodic + working memory). */
  record(agentId: string, decision: Decision, outcome: ExecutionOutcome): Promise<void>;
  /** Reflection checkpoint (the host decides whether one is due). */
  maybeReflect(agentId: string): Promise<void>;
  emit(draft: EventDraft): void;
  simTime(): number;
  onBudgetExhausted(agentId: string, failure: GatewayFailure): void;
  onProviderFailure(agentId: string, failure: GatewayFailure): void;
}

export type AgentRunState = 'idle' | 'deciding' | 'executing' | 'waiting' | 'suspended';

interface AgentRuntime {
  agentId: string;
  state: AgentRunState;
  inbox: InboxItem[];
  waitFor: 'message' | 'proposal_response' | 'teammate' | 'any' | null;
  waitUntil: number | null;
  decisionSeq: number;
  consecutiveFailures: number;
  escalateNext: boolean;
  controller: AbortController | null;
  lastDecisionAt: number;
  firstTriggerAt: number | null;
}

export interface HarnessOptions {
  runId: string;
  preset: Preset;
  singleModelResearch?: boolean;
  maxConcurrentDecisions: number;
  maxConsecutiveFailures?: number;
  /** Max inbox items included in one observation. */
  maxObservationItems?: number;
}

export interface HarnessStats {
  decisions: number;
  failures: number;
  invalidActions: number;
  inFlight: number;
  pendingTriggers: number;
}

export class AgentHarness {
  private readonly agents = new Map<string, AgentRuntime>();
  private inFlight = 0;
  private paused = false;
  private paidBlocked = false;
  private pumping = false;
  private readonly stats = { decisions: 0, failures: 0, invalidActions: 0 };
  private readonly settled = new Set<Promise<void>>();

  constructor(
    private readonly host: HarnessHost,
    private readonly gateway: ClaudeGateway,
    private readonly opts: HarnessOptions,
  ) {}

  register(agentId: string): void {
    if (this.agents.has(agentId)) return;
    this.agents.set(agentId, {
      agentId,
      state: 'idle',
      inbox: [],
      waitFor: null,
      waitUntil: null,
      decisionSeq: 0,
      consecutiveFailures: 0,
      escalateNext: false,
      controller: null,
      lastDecisionAt: 0,
      firstTriggerAt: null,
    });
  }

  restoreSeq(agentId: string, seq: number): void {
    const a = this.agents.get(agentId);
    if (a) a.decisionSeq = Math.max(a.decisionSeq, seq);
  }

  stateOf(agentId: string): AgentRunState {
    return this.agents.get(agentId)?.state ?? 'idle';
  }

  hasPendingTrigger(agentId: string): boolean {
    const a = this.agents.get(agentId);
    return !!a && a.inbox.some((i) => i.trigger);
  }

  get inFlightCount(): number {
    return this.inFlight;
  }

  getStats(): HarnessStats {
    let pending = 0;
    for (const a of this.agents.values()) if (a.inbox.some((i) => i.trigger)) pending++;
    return { ...this.stats, inFlight: this.inFlight, pendingTriggers: pending };
  }

  /** True when no decision is running or queued (used for deadlock detection and phase completion). */
  isQuiescent(filter?: (agentId: string) => boolean): boolean {
    for (const a of this.agents.values()) {
      if (filter && !filter(a.agentId)) continue;
      if (a.state === 'deciding' || a.state === 'executing') return false;
      if (this.ready(a) && this.host.profileFor(a.agentId) && this.host.decisionsLeft(a.agentId) > 0) return false;
    }
    return true;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  /** Block new paid requests (budget exhaustion). Mock mode is unaffected. */
  setPaidBlocked(blocked: boolean): void {
    this.paidBlocked = blocked;
  }

  /** Deliver an observation to an agent. Wake-up conditions are evaluated when scheduling (see isReady). */
  notify(agentId: string, item: InboxItem): void {
    const a = this.agents.get(agentId);
    if (!a) return;
    a.inbox.push(item);
    if (a.inbox.length > 60) a.inbox.splice(0, a.inbox.length - 60);
    if (item.trigger && a.firstTriggerAt === null) a.firstTriggerAt = item.simTime;
  }

  private matchesWait(a: AgentRuntime, item: InboxItem): boolean {
    if (!item.trigger) return false;
    const w = a.waitFor;
    if (w === 'any' || w === null) return item.kind !== 'feedback';
    if (item.kind === 'challenge' || item.kind === 'system') return true;
    if (w === 'message') return item.kind === 'message' || item.kind === 'teammate' || item.kind === 'proposal';
    if (w === 'proposal_response') return item.kind === 'proposal_response' || item.kind === 'proposal';
    if (w === 'teammate') return item.kind === 'teammate' || item.kind === 'proposal_response';
    return false;
  }

  private ready(a: AgentRuntime): boolean {
    if (a.state === 'idle') return a.inbox.some((i) => i.trigger);
    if (a.state === 'waiting') {
      if (a.waitUntil !== null && this.host.simTime() >= a.waitUntil) return true;
      return a.inbox.some((i) => this.matchesWait(a, i));
    }
    return false;
  }

  /** True when the agent would start a decision at the next pump (ignoring capacity, pause and budget). */
  isReady(agentId: string): boolean {
    const a = this.agents.get(agentId);
    return !!a && this.ready(a) && !!this.host.profileFor(agentId) && this.host.decisionsLeft(agentId) > 0;
  }

  /** Called by the host when a pending (timed) action finished. */
  completeAction(agentId: string, result: InboxItem | null): void {
    const a = this.agents.get(agentId);
    if (!a) return;
    if (a.state === 'executing') a.state = 'idle';
    if (result) this.notify(agentId, result);
  }

  /** Turn expired waits into an observation (readiness is evaluated in pump). */
  tick(simTime: number): void {
    for (const a of this.agents.values()) {
      if (a.state === 'waiting' && a.waitUntil !== null && simTime >= a.waitUntil && !a.inbox.some((i) => i.trigger)) {
        this.notify(a.agentId, { simTime, text: 'You waited; nothing new happened.', kind: 'system', trigger: true });
      }
    }
  }

  suspend(agentId: string): void {
    const a = this.agents.get(agentId);
    if (!a) return;
    a.controller?.abort();
    a.state = 'suspended';
    a.inbox = [];
  }

  resume(agentId: string): void {
    const a = this.agents.get(agentId);
    if (a && a.state === 'suspended') a.state = 'idle';
  }

  /** Clear queued observations (e.g. when a phase ends) without touching in-flight work. */
  clearInbox(agentId: string, keep?: (item: InboxItem) => boolean): void {
    const a = this.agents.get(agentId);
    if (!a) return;
    a.inbox = keep ? a.inbox.filter(keep) : [];
    a.firstTriggerAt = a.inbox.find((i) => i.trigger)?.simTime ?? null;
    a.consecutiveFailures = 0;
  }

  /** Abort an agent's in-flight decision (stale request cancellation). */
  cancel(agentId: string): void {
    this.agents.get(agentId)?.controller?.abort();
  }

  /** Start decisions for ready agents up to the concurrency limit. Safe to call often. */
  pump(): void {
    if (this.paused || this.pumping) return;
    this.pumping = true;
    try {
      const ready = [...this.agents.values()]
        .filter((a) => this.ready(a))
        .sort((x, y) => (x.firstTriggerAt ?? 0) - (y.firstTriggerAt ?? 0) || x.agentId.localeCompare(y.agentId));
      for (const a of ready) {
        if (this.inFlight >= this.opts.maxConcurrentDecisions) break;
        const profile = this.host.profileFor(a.agentId);
        if (!profile || profile === 'spectator') {
          this.clearInbox(a.agentId);
          continue;
        }
        if (this.host.decisionsLeft(a.agentId) <= 0) {
          // Out of decisions for this phase: keep passive context, drop triggers.
          a.inbox = a.inbox.map((i) => ({ ...i, trigger: false }));
          a.firstTriggerAt = null;
          continue;
        }
        if (this.paidBlocked && this.gateway.mode === 'live') break;
        if (a.state === 'waiting') {
          a.state = 'idle';
          a.waitFor = null;
          a.waitUntil = null;
        }
        const p = this.runDecision(a, profile).finally(() => this.settled.delete(p));
        this.settled.add(p);
      }
    } finally {
      this.pumping = false;
    }
  }

  /** Resolve when every in-flight decision has finished (used by tests and step mode). */
  async drain(): Promise<void> {
    while (this.settled.size) await Promise.all([...this.settled]);
  }

  private takeObservation(a: AgentRuntime): Observation {
    const max = this.opts.maxObservationItems ?? 30;
    const items = a.inbox.splice(0, a.inbox.length);
    a.firstTriggerAt = null;
    const kept = items.slice(-max);
    return { items: kept, triggerKinds: [...new Set(kept.filter((i) => i.trigger).map((i) => i.kind))] };
  }

  private async runDecision(a: AgentRuntime, profile: ActionProfile): Promise<void> {
    a.state = 'deciding';
    this.inFlight++;
    const decisionId = newId('dec');
    a.decisionSeq++;
    const seq = a.decisionSeq;
    // 1. Observe
    const observation = this.takeObservation(a);
    let prepared: PreparedDecision;
    try {
      // 2–3. Retrieve memory + construct context
      prepared = await this.host.prepare(a.agentId, observation, profile);
    } catch (e) {
      this.inFlight--;
      a.state = 'idle';
      this.host.emit({ type: 'agent.decision_failed', payload: { agentId: a.agentId, decisionId, reason: 'provider', detail: truncate(String(e), 200) }, actor: { kind: 'system' } });
      return;
    }
    const routeSpec = this.gateway.route(prepared.route, this.opts.preset, { singleModelResearch: this.opts.singleModelResearch, escalate: a.escalateNext });
    this.host.emit({
      type: 'agent.decision_started',
      payload: {
        agentId: a.agentId,
        decisionId,
        purpose: prepared.purpose,
        model: this.gateway.mode === 'mock' ? `mock:${routeSpec.model}` : routeSpec.model,
        triggerSummary: truncate(observation.items.filter((i) => i.trigger).map((i) => i.text).join(' | ') || 'scheduled', 160),
      },
      actor: { kind: 'agent', id: a.agentId },
    });
    const controller = new AbortController();
    a.controller = controller;
    const escalate = a.escalateNext;
    a.escalateNext = false;
    // 4. Decide (one independent request for this agent only)
    const result = await this.gateway.request({
      idempotencyKey: `${this.opts.runId}:${a.agentId}:${seq}`,
      purpose: prepared.purpose,
      route: prepared.route,
      preset: this.opts.preset,
      singleModelResearch: this.opts.singleModelResearch,
      escalate,
      runId: this.opts.runId,
      agentId: a.agentId,
      teamId: prepared.teamId,
      challengeNumber: prepared.challengeNumber,
      scopes: prepared.scopes,
      system: prepared.system,
      user: prepared.user,
      schema: decisionSchemaForProfile(profile) as never,
      promptVersion: 'decision-v1',
      expectedFollowups: prepared.expectedFollowups,
      signal: controller.signal,
      mockResponse: () => this.host.mockDecision(a.agentId, observation, profile),
    });
    a.controller = null;
    this.inFlight--;
    a.lastDecisionAt = this.host.simTime();

    if (!result.ok) {
      this.stats.failures++;
      const reason = result.kind === 'config' ? 'provider' : result.kind === 'budget' ? 'budget' : result.kind;
      this.host.emit({
        type: 'agent.decision_failed',
        payload: { agentId: a.agentId, decisionId, reason: reason as 'budget' | 'refusal' | 'schema' | 'timeout' | 'provider' | 'canceled', detail: truncate(result.message, 200) },
        actor: { kind: 'system' },
      });
      if (result.kind === 'budget') {
        // Keep the observation so the agent decides as soon as budget is approved.
        a.inbox.unshift(...observation.items);
        a.firstTriggerAt = observation.items.find((i) => i.trigger)?.simTime ?? null;
        a.state = 'idle';
        this.host.onBudgetExhausted(a.agentId, result);
        return;
      }
      if (result.kind === 'canceled') {
        // suspend() may have changed the state while the request was in flight.
        a.state = (a.state as AgentRunState) === 'suspended' ? 'suspended' : 'idle';
        return;
      }
      if (result.kind === 'schema') a.escalateNext = true; // bounded: one escalation, then routes return to normal
      a.consecutiveFailures++;
      if (result.kind === 'provider' || result.kind === 'timeout' || result.kind === 'config') this.host.onProviderFailure(a.agentId, result);
      a.state = 'waiting';
      a.waitFor = 'any';
      a.waitUntil = this.host.simTime() + 60_000;
      return;
    }

    this.stats.decisions++;
    const decision = normalizeDecision(result.output as Decision);
    // 5. Validate
    const valid = this.host.validate(a.agentId, decision, profile);
    this.host.emit({
      type: 'agent.decision_completed',
      payload: { agentId: a.agentId, decisionId, actionType: decision.action.type, rationale: decision.rationale, mock: result.mock, modelRequestId: result.requestId },
      actor: { kind: 'agent', id: a.agentId },
    });
    if (!valid.ok) {
      this.stats.invalidActions++;
      a.consecutiveFailures++;
      this.host.emit({
        type: 'agent.action_failed',
        payload: { agentId: a.agentId, actionId: newId('act'), actionType: decision.action.type, stage: 'validation', reason: truncate(valid.reason, 240) },
        actor: { kind: 'system' },
      });
      await this.host.record(a.agentId, decision, { ok: false, result: valid.reason });
      if (a.consecutiveFailures >= (this.opts.maxConsecutiveFailures ?? 3)) {
        a.state = 'waiting';
        a.waitFor = 'any';
        a.waitUntil = null;
        a.consecutiveFailures = 0;
        return;
      }
      a.state = 'idle';
      this.notify(a.agentId, { simTime: this.host.simTime(), text: `Your last action (${decision.action.type}) was not possible: ${valid.reason}`, kind: 'feedback', trigger: true });
      return;
    }

    // 6. Execute
    a.state = 'executing';
    let outcome: ExecutionOutcome;
    try {
      outcome = await this.host.execute(a.agentId, decision, decisionId);
    } catch (e) {
      outcome = { ok: false, result: `The action failed unexpectedly: ${truncate(String(e), 160)}` };
    }
    a.consecutiveFailures = outcome.ok ? 0 : a.consecutiveFailures + 1;
    // 7. Record outcome, 8. Reflect
    await this.host.record(a.agentId, decision, outcome);
    await this.host.maybeReflect(a.agentId);

    if (decision.action.type === 'wait') {
      a.state = 'waiting';
      a.waitFor = decision.action.until;
      a.waitUntil = decision.action.maxSimSeconds ? this.host.simTime() + decision.action.maxSimSeconds * 1000 : null;
      return; // triggers that arrived while deciding are picked up by ready() at the next pump
    }
    if (outcome.pending) return; // the host calls completeAction() when the timed action ends
    a.state = 'idle';
    if (outcome.ok && outcome.followUp) {
      this.notify(a.agentId, { simTime: this.host.simTime(), text: truncate(outcome.result, 240), kind: 'action_result', trigger: true });
    }
    if (!outcome.ok) {
      if (a.consecutiveFailures >= (this.opts.maxConsecutiveFailures ?? 3)) {
        a.state = 'waiting';
        a.waitFor = 'any';
        a.consecutiveFailures = 0;
        return;
      }
      this.notify(a.agentId, { simTime: this.host.simTime(), text: `Your action failed: ${truncate(outcome.result, 240)}`, kind: 'feedback', trigger: true });
    }
  }
}
