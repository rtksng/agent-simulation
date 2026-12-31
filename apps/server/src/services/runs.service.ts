import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  newId,
  redactEventForSpectator,
  RULES_VERSION,
  RunConfigSchema,
  type CostEstimate,
  type CreateRunRequest,
  type RunStatusDto,
  type SimulationEvent,
  type UsageSummary,
} from '@pixel/shared';
import { createWorldState, project, projectAll, type WorldState } from '@pixel/sim-core';
import { SimulationRuntime, fixtureParticipants, type RuntimeParticipant } from '@pixel/simulation';
import { summarizeUsage, usageCsv, type ModelRequestRecord } from '@pixel/claude-gateway';
import { estimateWithRemaining } from '@pixel/token-management';
import { registerCustomChallenge, genericChallenge, listChallenges } from '@pixel/challenge-engine';
import type { CustomChallengeRequest } from '@pixel/shared';
import { STORAGE, type StorageHolder } from '../storage/storage.provider';
import type { RunRecord } from '../storage/types';
import { ApiError, conflict, notFound, runState } from '../common/errors';
import type { Role } from '../common/auth';
import { AuditService } from './audit.service';
import { GatewayService } from './gateway.service';
import { ParticipantsService } from './participants.service';
import { RULES_HASH } from './rules';

export type RunEventsListener = (runId: string, events: SimulationEvent[]) => void;

interface UsageTicker {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

/** Hosts live SimulationRuntime instances and serves run data (docs/03 §4–7). */
@Injectable()
export class RunsService implements OnModuleDestroy {
  private readonly logger = new Logger('Runs');
  private readonly runtimes = new Map<string, SimulationRuntime>();
  private readonly listeners = new Set<RunEventsListener>();
  private readonly tickers = new Map<string, UsageTicker>();
  private customNumber = 100;

  constructor(
    @Inject(STORAGE) private readonly storage: StorageHolder,
    private readonly gateways: GatewayService,
    private readonly participants: ParticipantsService,
    private readonly audit: AuditService,
  ) {
    gateways.onRecord((r) => this.trackUsage(r));
  }

  onModuleDestroy(): void {
    for (const rt of this.runtimes.values()) rt.stop();
  }

  onEvents(listener: RunEventsListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private trackUsage(r: ModelRequestRecord): void {
    if (!r.runId || r.status === 'reserved' || r.status === 'in_flight') return;
    const t = this.tickers.get(r.runId) ?? { requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 };
    t.requests++;
    t.inputTokens += r.usage.inputTokens;
    t.outputTokens += r.usage.outputTokens;
    t.cacheReadTokens += r.usage.cacheReadTokens;
    t.cacheWriteTokens += r.usage.cacheWrite5mTokens + r.usage.cacheWrite1hTokens;
    t.costUsd += r.costUsd;
    this.tickers.set(r.runId, t);
  }

  ticker(runId: string): UsageTicker {
    return this.tickers.get(runId) ?? { requests: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 };
  }

  runtime(runId: string): SimulationRuntime {
    const rt = this.runtimes.get(runId);
    if (!rt) throw runState('This run is not live on this server (it can still be replayed).');
    return rt;
  }

  isLive(runId: string): boolean {
    return this.runtimes.has(runId);
  }

  liveRunIds(): string[] {
    return [...this.runtimes.keys()];
  }

  async create(input: CreateRunRequest, actor: string, opts: { allowFixture?: boolean } = {}): Promise<RunRecord> {
    const config = RunConfigSchema.parse(input);
    let participants: RuntimeParticipant[] = await this.participants.runtimeParticipants();
    if (participants.length === 0 && opts.allowFixture && config.simulationMode === 'mock') participants = fixtureParticipants();
    if (participants.length < 2 || participants.length % 2 !== 0)
      throw conflict(`A run needs an even number of active participants (at least 2; the tournament format expects 14). Active: ${participants.length}.`);
    const runId = newId('run');
    const gateway = this.gateways.gateway(config.simulationMode);
    const storage = this.storage.current;
    const record: RunRecord = {
      id: runId,
      name: config.name,
      mode: config.mode,
      preset: config.preset,
      simulationMode: config.simulationMode,
      executionMode: config.executionMode,
      maxConcurrentInstances: config.maxConcurrentInstances,
      seed: config.seed ?? Math.floor(Math.random() * 2 ** 31),
      config: config as unknown as Record<string, unknown>,
      status: 'created',
      rulesVersion: RULES_VERSION,
      rulesHash: RULES_HASH,
      winners: null,
      agents: participants.map((p) => ({ agentId: p.agentId, participantId: p.participantId, displayName: p.displayName, spriteKey: p.spriteKey })),
      createdAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null,
    };
    await storage.repo.saveRun(record);
    const rt = new SimulationRuntime(runId, { ...config, seed: record.seed }, participants, {
      gateway,
      eventStore: storage.events,
      memoryStore: storage.memory,
      logger: { info: (m) => this.logger.log(`[${runId}] ${m}`), warn: (m, meta) => this.logger.warn(`[${runId}] ${m} ${meta ? JSON.stringify(meta).slice(0, 300) : ''}`) },
    });
    rt.subscribe((events) => {
      for (const l of this.listeners) l(runId, events);
      for (const e of events) {
        if (e.type === 'run.status_changed') {
          const status = (e.payload as { status: string }).status;
          void storage.repo.updateRun(runId, { status, ...(status === 'running' && !record.startedAt ? { startedAt: (record.startedAt = new Date().toISOString()) } : {}) });
        }
        if (e.type === 'run.completed') void storage.repo.updateRun(runId, { status: 'completed', winners: (e.payload as { winnerAgentIds: string[] }).winnerAgentIds, completedAt: new Date().toISOString() });
      }
    });
    await rt.initialize();
    this.runtimes.set(runId, rt);
    await this.audit.log(actor, 'runs.create', runId, { name: config.name, mode: config.mode, preset: config.preset, simulationMode: config.simulationMode, agents: participants.length });
    return (await storage.repo.getRun(runId))!;
  }

  async list(): Promise<Array<RunRecord & { live: boolean }>> {
    return (await this.storage.current.repo.listRuns()).map((r) => ({ ...r, live: this.runtimes.has(r.id) }));
  }

  async get(runId: string): Promise<RunRecord & { live: boolean; statusDto: RunStatusDto | null }> {
    const r = await this.storage.current.repo.getRun(runId);
    if (!r) throw notFound('Run');
    const rt = this.runtimes.get(runId);
    return { ...r, live: !!rt, statusDto: rt ? rt.status() : null };
  }

  async control(runId: string, action: 'start' | 'pause' | 'resume' | 'stop' | 'step' | 'emergency-stop', actor: string): Promise<RunStatusDto> {
    const rt = this.runtime(runId);
    switch (action) {
      case 'start':
        rt.start();
        break;
      case 'pause':
        rt.pause('admin');
        break;
      case 'resume':
        if (rt.currentPhase === 'stalled') throw runState('Negotiation is stalled: extend it or proceed with unresolved pairings first.');
        rt.resume();
        break;
      case 'stop':
        rt.stop();
        break;
      case 'step':
        await rt.step();
        break;
      case 'emergency-stop':
        rt.emergencyStop();
        break;
    }
    await this.audit.log(actor, `runs.${action}`, runId);
    return rt.status();
  }

  async speed(runId: string, speed: number, actor: string) {
    this.runtime(runId).setSpeed(speed);
    await this.audit.log(actor, 'runs.speed', runId, { speed });
    return this.runtime(runId).status();
  }

  async concurrency(runId: string, mode: 'parallel' | 'sequential' | 'hybrid', max: number, actor: string) {
    this.runtime(runId).setExecution(mode, max);
    await this.audit.log(actor, 'runs.concurrency', runId, { mode, max });
    return this.runtime(runId).status();
  }

  async announce(runId: string, challengeNumber: number | undefined, actor: string) {
    const r = this.runtime(runId).announceNext(challengeNumber);
    if (!r.ok) throw runState(r.reason ?? 'Cannot announce now');
    await this.audit.log(actor, 'runs.announce', runId, { challengeNumber });
    return this.runtime(runId).status();
  }

  async extendNegotiation(runId: string, extraRounds: number, extraUsd: number, actor: string) {
    const r = await this.runtime(runId).extendNegotiation(extraRounds, extraUsd);
    if (!r.ok) throw runState(r.reason ?? 'Cannot extend');
    await this.audit.log(actor, 'runs.negotiation_extend', runId, { extraRounds, extraUsd });
    return this.runtime(runId).status();
  }

  async proceedUnresolved(runId: string, actor: string) {
    const r = this.runtime(runId).proceedUnresolved();
    if (!r.ok) throw runState(r.reason ?? 'Cannot proceed');
    await this.audit.log(actor, 'runs.negotiation_proceed_unresolved', runId);
    return this.runtime(runId).status();
  }

  async approveBudget(runId: string, scope: string, newLimitUsd: number, actor: string) {
    if (!scope.includes(runId) && !scope.startsWith('daily:')) throw new ApiError('FORBIDDEN', 'That budget scope does not belong to this run', 403);
    const r = await this.runtime(runId).approveBudget(scope, newLimitUsd);
    if (!r.ok) throw conflict(r.reason ?? 'Cannot change budget');
    await this.audit.log(actor, 'budget.approve', runId, { scope, newLimitUsd });
    return this.runtime(runId).status();
  }

  async resetMemory(runId: string, agentIds: string[] | undefined, actor: string) {
    await this.runtime(runId).resetMemory(agentIds);
    await this.audit.log(actor, 'runs.memory_reset', runId, { agentIds: agentIds ?? 'all' });
    return { ok: true };
  }

  async addCustomChallenge(runId: string, def: CustomChallengeRequest, actor: string) {
    const number = this.customNumber++;
    const module = genericChallenge({ ...def, number, id: `custom-${number}` });
    registerCustomChallenge(module as never);
    await this.audit.log(actor, 'challenges.custom_create', runId, { number, title: def.title });
    return listChallenges().find((c) => c.number === number)!;
  }

  // ───────────────────────── Data ─────────────────────────

  async events(runId: string, fromSeq: number, limit: number, role: Role, types?: string[]): Promise<{ events: SimulationEvent[]; nextSeq: number; lastSeq: number }> {
    const store = this.storage.current.events;
    const rt = this.runtimes.get(runId);
    if (rt) await rt.flush();
    const raw = await store.read(runId, Math.max(1, fromSeq), Math.min(2000, Math.max(1, limit)));
    let events = role === 'admin' ? raw : (raw.map(redactEventForSpectator).filter(Boolean) as SimulationEvent[]);
    if (types?.length) events = events.filter((e) => types.includes(e.type));
    const nextSeq = raw.length ? raw[raw.length - 1]!.seq + 1 : fromSeq;
    return { events, nextSeq, lastSeq: await store.lastSeq(runId) };
  }

  /** Projection at a sequence number: nearest snapshot + fold of the following events (zero model calls). */
  async stateAt(runId: string, atSeq?: number): Promise<{ seq: number; state: WorldState }> {
    const store = this.storage.current.events;
    const rt = this.runtimes.get(runId);
    if (rt && atSeq === undefined) return { seq: rt.state.lastSeq, state: rt.state };
    const snap = await store.latestSnapshot(runId, atSeq);
    let state = snap?.state ?? createWorldState(runId);
    let from = (snap?.seq ?? 0) + 1;
    for (;;) {
      const page = await store.read(runId, from, 2000);
      if (!page.length) break;
      for (const e of page) {
        if (atSeq !== undefined && e.seq > atSeq) return { seq: state.lastSeq, state };
        state = project(state, e);
      }
      from = page[page.length - 1]!.seq + 1;
    }
    return { seq: state.lastSeq, state };
  }

  async allEvents(runId: string): Promise<SimulationEvent[]> {
    const out: SimulationEvent[] = [];
    let from = 1;
    for (;;) {
      const page = await this.storage.current.events.read(runId, from, 2000);
      if (!page.length) break;
      out.push(...page);
      from = page[page.length - 1]!.seq + 1;
    }
    return out;
  }

  async usage(runId: string): Promise<UsageSummary> {
    const records = await this.storage.current.requests.list({ runId });
    const scopes = (await this.gateways.ledger.scopes()).filter((s) => s.key.includes(runId));
    const run = await this.get(runId);
    let remaining: number | null = null;
    try {
      const rt = this.runtimes.get(runId);
      const est = estimateWithRemaining(
        { preset: run.preset as 'balanced', pricing: this.gateways.pricing, models: this.gateways.gateway('mock').config.models, challengeOrder: (run.config as { challengeOrder?: number[] }).challengeOrder },
        rt ? rt.playedChallenges : 0,
      );
      remaining = est.remaining?.expected ?? null;
    } catch {
      remaining = null;
    }
    return summarizeUsage(
      runId,
      records,
      this.gateways.pricing,
      scopes.map((s) => ({ scope: s.key, limitUsd: s.limitUsd, spentUsd: s.spentUsd, reservedUsd: s.reservedUsd })),
      remaining,
    );
  }

  async usageCsv(runId: string, actor: string): Promise<string> {
    await this.audit.log(actor, 'usage.export', runId);
    return usageCsv(await this.storage.current.requests.list({ runId }));
  }

  estimate(preset: 'economy' | 'balanced' | 'research', challengeOrder?: number[], singleModelResearch?: boolean): CostEstimate {
    return estimateWithRemaining(
      { preset, pricing: this.gateways.pricing, models: this.gateways.gateway('mock').config.models, challengeOrder, singleModelResearch, includePersonas: true, personaBatch: true },
      0,
    );
  }

  async inspector(runId: string, agentId: string, role: Role) {
    const { state } = await this.stateAt(runId);
    const a = state.agents[agentId];
    if (!a) throw notFound('Agent');
    const rt = this.runtimes.get(runId);
    const p = rt?.participant(agentId);
    const records = (await this.storage.current.requests.list({ runId })).filter((r) => r.agentId === agentId);
    const memories = role === 'admin' && rt ? (await rt.memory.all(agentId)).slice(-25).map((m) => ({ kind: m.kind, content: m.content, importance: m.importance, simTime: m.simTime })) : undefined;
    const relationships = rt
      ? rt.memory.relationshipsOf(agentId).map((r) => ({ otherAgentId: r.otherAgentId, sentiment: Math.round(r.sentiment * 100) / 100, collaborations: r.collaborations.length, summary: rt.memory.describeRelationship(r, (id) => state.agents[id]?.displayName ?? id) }))
      : [];
    const team = a.teamId ? state.teams[a.teamId] : null;
    const events = role === 'admin' ? await this.recentDecisions(runId, agentId) : [];
    return {
      agentId,
      displayName: a.displayName,
      spriteKey: a.spriteKey,
      status: a.status,
      publicSummary: a.publicSummary,
      persona: role === 'admin' && p ? (p.persona as never) : undefined,
      currentObjective: state.currentChallengeTitle ? `Challenge ${state.currentChallenge}: ${state.currentChallengeTitle}` : null,
      activity: { kind: a.activity.kind, label: a.activity.label },
      environmentId: a.environmentId,
      teamId: a.teamId,
      teammateId: team ? (team.members.find((m) => m !== agentId) ?? null) : null,
      memories,
      relationships,
      history: (state.history[agentId] ?? []).map((h) => ({ challengeNumber: h.challengeNumber, partnerId: h.partnerId, total: h.total })),
      recentDecisions: events,
      usage: { requests: records.length, costUsd: Math.round(records.reduce((s, r) => s + r.costUsd, 0) * 10_000) / 10_000 },
    };
  }

  private async recentDecisions(runId: string, agentId: string) {
    const all = await this.allEvents(runId);
    const decisions = all.filter((e) => e.type === 'agent.decision_completed' && (e.payload as { agentId: string }).agentId === agentId).slice(-12);
    return decisions.map((e) => {
      const p = e.payload as { decisionId: string; actionType: string; rationale: string };
      const later = all.filter((x) => x.seq > e.seq && (x.payload as { agentId?: string }).agentId === agentId);
      const done = later.find((x) => x.type === 'agent.action_completed' || x.type === 'agent.action_failed');
      return { decisionId: p.decisionId, actionType: p.actionType, rationale: p.rationale, state: done ? (done.type === 'agent.action_completed' ? 'completed' : 'failed') : 'executing', simTime: e.simTime };
    });
  }

  async privateConversations(runId: string, agentId: string | undefined, actor: string) {
    await this.audit.log(actor, 'privacy.inspect_private_messages', runId, { agentId: agentId ?? 'all' });
    return (await this.allEvents(runId)).filter(
      (e) => e.type === 'message.sent' && e.visibility.scope === 'private' && (!agentId || (e.visibility.agentIds ?? []).includes(agentId)),
    );
  }

  async analytics(runId: string) {
    const events = await this.allEvents(runId);
    const state = projectAll(events, createWorldState(runId));
    const count = (t: string) => events.filter((e) => e.type === t).length;
    const proposals = events.filter((e) => e.type === 'proposal.created');
    const nodes = Object.values(state.agents).map((a) => ({ id: a.agentId, name: a.displayName, status: a.status }));
    const edgeMap = new Map<string, { source: string; target: string; teams: number; proposals: number; accepted: number; rejected: number; messages: number }>();
    const edge = (a: string, b: string) => {
      const [s, t] = [a, b].sort() as [string, string];
      const k = `${s}|${t}`;
      let e = edgeMap.get(k);
      if (!e) edgeMap.set(k, (e = { source: s, target: t, teams: 0, proposals: 0, accepted: 0, rejected: 0, messages: 0 }));
      return e;
    };
    for (const e of events) {
      const p = e.payload as Record<string, unknown>;
      if (e.type === 'team.formed') edge(...((p.members as [string, string]) ?? ['', ''])).teams++;
      if (e.type === 'proposal.created') edge(p.from as string, p.to as string).proposals++;
      if (e.type === 'message.sent' && Array.isArray(p.to)) for (const t of p.to as string[]) edge(p.from as string, t).messages++;
    }
    for (const e of events) {
      if (e.type !== 'proposal.accepted' && e.type !== 'proposal.rejected') continue;
      const prop = proposals.find((x) => (x.payload as { proposalId: string }).proposalId === (e.payload as { proposalId: string }).proposalId);
      if (!prop) continue;
      const pp = prop.payload as { from: string; to: string };
      const ed = edge(pp.from, pp.to);
      if (e.type === 'proposal.accepted') ed.accepted++;
      else ed.rejected++;
    }
    const partnerships: Array<{ challengeNumber: number; members: [string, string]; repeat: boolean }> = [];
    const seenPairs = new Set<string>();
    for (const e of events.filter((x) => x.type === 'team.formed')) {
      const p = e.payload as { challengeNumber: number; members: [string, string] };
      const key = [...p.members].sort().join('|');
      partnerships.push({ challengeNumber: p.challengeNumber, members: p.members, repeat: seenPairs.has(key) });
      seenPairs.add(key);
    }
    const negotiationDurations = events
      .filter((e) => e.type === 'negotiation.started')
      .map((s) => {
        const n = (s.payload as { challengeNumber: number }).challengeNumber;
        const end = events.find((e) => e.type === 'negotiation.completed' && (e.payload as { challengeNumber: number }).challengeNumber === n);
        return { challengeNumber: n, simMs: end ? end.simTime - s.simTime : null };
      });
    const volunteers: Record<string, number> = {};
    const initiations: Record<string, number> = {};
    for (const e of events) {
      if (e.type === 'message.sent' && (e.payload as { kind: string }).kind === 'volunteer') volunteers[(e.payload as { from: string }).from] = (volunteers[(e.payload as { from: string }).from] ?? 0) + 1;
      if (e.type === 'conversation.started') {
        const first = (e.payload as { participants: string[] }).participants[0]!;
        initiations[first] = (initiations[first] ?? 0) + 1;
      }
    }
    return {
      runId,
      counts: {
        proposals: count('proposal.created'),
        accepted: count('proposal.accepted'),
        rejected: count('proposal.rejected'),
        countered: count('proposal.countered'),
        teams: count('team.formed'),
        messages: count('message.sent'),
        decisions: count('agent.decision_completed'),
        failedActions: count('agent.action_failed'),
      },
      graph: { nodes, edges: [...edgeMap.values()].filter((e) => e.source && e.target) },
      partnerships,
      repeatPartnershipRate: partnerships.length ? partnerships.filter((p) => p.repeat).length / partnerships.length : 0,
      negotiationDurations,
      volunteers,
      conversationInitiations: initiations,
      results: state.results,
      eliminations: state.eliminations,
      winners: state.winners,
      history: state.history,
    };
  }

  async compare(runIds: string[]) {
    const out = [];
    for (const id of runIds.slice(0, 6)) {
      const run = await this.get(id);
      const a = await this.analytics(id);
      const usage = await this.usage(id);
      out.push({ runId: id, name: run.name, preset: run.preset, mode: run.mode, simulationMode: run.simulationMode, seed: run.seed, counts: a.counts, repeatPartnershipRate: a.repeatPartnershipRate, winners: a.winners, costUsd: usage.totals.costUsd, requests: usage.totals.requests });
    }
    return { runs: out, note: 'Runs with different presets, models or budgets are not directly comparable; fresh Claude runs are not deterministic.' };
  }

  async exportRun(runId: string, actor: string) {
    const run = await this.get(runId);
    await this.audit.log(actor, 'runs.export', runId);
    return {
      exportedAt: new Date().toISOString(),
      run,
      events: await this.allEvents(runId),
      usage: await this.storage.current.requests.list({ runId }),
      notice: 'Simulated agents only. Results must not be used for employment or other decisions about people.',
    };
  }
}
