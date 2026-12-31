import { describe, expect, it } from 'vitest';
import { ClaudeGateway, type ClaudeTransport, type TransportRequest, type TransportResponse } from '@pixel/claude-gateway';
import { BudgetLedger, InMemoryLedgerStore, defaultPricingTable } from '@pixel/token-management';
import { createMockRuntime, fixtureParticipants, InMemoryEventStore } from '@pixel/simulation';

/** Fake Claude transport: records every request and returns schema-valid canned outputs with realistic usage. */
class FakeTransport implements ClaudeTransport {
  requests: TransportRequest[] = [];
  async create(req: TransportRequest): Promise<TransportResponse> {
    this.requests.push(req);
    const schema = JSON.stringify(req.outputSchema ?? {});
    let text = '{"action":{"type":"wait","until":"any"},"rationale":"Waiting to see what others do."}';
    if (schema.includes('"lessons"')) text = '{"summary":"You reflected.","lessons":[],"relationshipNotes":[],"nextGoals":[]}';
    else if (schema.includes('"criteria"')) text = '{"criteria":[],"summary":"Evaluated."}';
    return {
      id: `msg_${this.requests.length}`,
      model: req.model,
      stopReason: 'end_turn',
      text,
      usage: { inputTokens: 3000, outputTokens: 200, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0 },
    };
  }
  async countTokens(): Promise<number> {
    return 3000;
  }
  async retrieveModel(id: string) {
    return { id };
  }
  async createBatch(): Promise<string> {
    return 'b';
  }
  async getBatch() {
    return { id: 'b', status: 'ended' as const, counts: { processing: 0, succeeded: 0, errored: 0, canceled: 0, expired: 0 } };
  }
  async batchResults() {
    return [];
  }
}

function liveGateway(transport: FakeTransport, ledger = new BudgetLedger(new InMemoryLedgerStore())) {
  return new ClaudeGateway({
    config: { mode: 'live', backoffBaseMs: 1, warmupWaitMs: 5, maxConcurrentRequests: 4, refusalFallback: 'off' },
    pricing: defaultPricingTable(),
    ledger,
    transport,
  });
}

describe('live-mode guards (fake transport, no network)', () => {
  it('builds every decision prompt for exactly one agent and never leaks another agent\'s private context', async () => {
    const transport = new FakeTransport();
    const participants = fixtureParticipants().map((p) => ({ ...p, persona: { ...p.persona, compactSummary: `${p.persona.compactSummary} SECRET-CANARY-${p.agentId}` } }));
    const store = new InMemoryEventStore();
    const rt = await createMockRuntime({ runId: 'run_iso', participants, gateway: liveGateway(transport), config: { name: 'Isolation', simulationMode: 'live', challengeOrder: [1], seed: 11 }, deps: { eventStore: store } });
    rt.start();
    await rt.runUntil(() => rt.state.status !== 'running');
    const decisions = transport.requests.filter((r) => JSON.stringify(r.outputSchema).includes('"rationale"') && !JSON.stringify(r.outputSchema).includes('"lessons"'));
    expect(decisions.length).toBeGreaterThanOrEqual(14);
    for (const req of decisions) {
      const text = req.system.map((s) => s.text).join('\n') + '\n' + req.user;
      const ids = [...text.matchAll(/you are \S+ \(agent id (agt_[a-z]+)\)/g)].map((m) => m[1]);
      expect(ids).toHaveLength(1);
      const canaries = [...text.matchAll(/SECRET-CANARY-(agt_[a-z]+)/g)].map((m) => m[1]);
      expect(new Set(canaries)).toEqual(new Set([ids[0]]));
      expect(JSON.stringify(req)).not.toMatch(/"temperature"|"top_p"|"top_k"/);
    }
    // Everyone waited: the engine must not form teams on its own — the run pauses as stalled.
    expect(rt.state.status).toBe('paused');
    expect(rt.state.pauseReason).toBe('negotiation_stalled');
    expect(store.all('run_iso').some((e) => e.type === 'team.formed')).toBe(false);
    // The administrator may record the unresolved pairing and proceed; unpaired agents score 0.
    expect(rt.proceedUnresolved().ok).toBe(true);
    await rt.runUntil(() => rt.state.status === 'completed');
    expect(rt.state.status).toBe('completed');
    expect(rt.state.history['agt_ana']).toEqual([{ challengeNumber: 1, teamId: null, partnerId: null, total: 0 }]);
  }, 60_000);

  it('pauses paid requests when the budget is exhausted, never exceeds the limit, and resumes after approval', async () => {
    const transport = new FakeTransport();
    const ledger = new BudgetLedger(new InMemoryLedgerStore());
    const store = new InMemoryEventStore();
    const rt = await createMockRuntime({
      runId: 'run_budget',
      gateway: liveGateway(transport, ledger),
      config: { name: 'Budget', simulationMode: 'live', challengeOrder: [1], seed: 5, budget: { tournamentUsd: 0.1 } },
      deps: { eventStore: store },
    });
    rt.start();
    await rt.runUntil(() => rt.state.status !== 'running');
    expect(rt.state.status).toBe('paused');
    expect(rt.state.pauseReason).toBe('budget');
    const exhausted = store.all('run_budget').find((e) => e.type === 'budget.exhausted');
    expect(exhausted).toBeDefined();
    const scope = (await ledger.scope('tournament:run_budget'))!;
    expect(scope.spentUsd + scope.reservedUsd).toBeLessThanOrEqual(0.1 + 1e-9);
    const callsBefore = transport.requests.length;

    expect((await rt.approveBudget('tournament:run_budget', 5)).ok).toBe(true);
    expect(rt.state.status).toBe('running');
    await rt.runUntil(() => rt.state.status !== 'running');
    expect(transport.requests.length).toBeGreaterThan(callsBefore);
    expect(store.all('run_budget').some((e) => e.type === 'budget.limit_changed')).toBe(true);
    const usage = await rt.gateway.store.list({ runId: 'run_budget' });
    expect(usage.every((r) => !r.mock)).toBe(true);
    expect(usage.reduce((s, r) => s + r.costUsd, 0)).toBeGreaterThan(0);
  }, 60_000);
});
