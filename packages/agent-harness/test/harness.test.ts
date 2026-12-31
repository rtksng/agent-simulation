import { describe, expect, it } from 'vitest';
import type { Decision, EventDraft } from '@pixel/shared';
import { ClaudeGateway, type ClaudeTransport, type TransportRequest } from '@pixel/claude-gateway';
import { BudgetLedger, InMemoryLedgerStore, defaultPricingTable } from '@pixel/token-management';
import { AgentHarness, type HarnessHost, type Observation } from '@pixel/agent-harness';

function makeHost(overrides: Partial<HarnessHost> = {}) {
  const events: EventDraft[] = [];
  const executed: Array<{ agentId: string; decision: Decision }> = [];
  const observations: Record<string, Observation[]> = {};
  const left: Record<string, number> = {};
  const host: HarnessHost = {
    profileFor: () => 'negotiation',
    decisionsLeft: (id) => left[id] ?? 5,
    prepare: async (agentId, observation, profile) => {
      (observations[agentId] ??= []).push(observation);
      return { profile, route: 'negotiation', system: [{ text: 'core '.repeat(200), cache: 'shared' }, { text: `identity ${agentId}`, cache: 'agent' }], user: observation.items.map((i) => i.text).join('\n'), scopes: [{ key: 'tournament:r', kind: 'tournament' }], expectedFollowups: 1, purpose: 'decision' };
    },
    mockDecision: () => ({ action: { type: 'wait', until: 'message' }, rationale: 'mock wait' }),
    validate: () => ({ ok: true }),
    execute: async (agentId, decision) => {
      executed.push({ agentId, decision });
      return { ok: true, result: 'done' };
    },
    record: async () => undefined,
    maybeReflect: async () => undefined,
    emit: (d) => void events.push(d),
    simTime: () => 1000,
    onBudgetExhausted: () => undefined,
    onProviderFailure: () => undefined,
    ...overrides,
  };
  return { host, events, executed, observations, left };
}

function mockGateway() {
  return new ClaudeGateway({ config: { mode: 'mock', mockLatencyMs: [0, 0] }, pricing: defaultPricingTable() });
}

describe('AgentHarness', () => {
  it('runs one independent request per agent and coalesces pending triggers into one observation', async () => {
    const { host, observations, events } = makeHost();
    const gw = mockGateway();
    const h = new AgentHarness(host, gw, { runId: 'r', preset: 'balanced', maxConcurrentDecisions: 4 });
    h.register('a');
    h.register('b');
    h.notify('a', { simTime: 1, text: 'Challenge announced', kind: 'challenge', trigger: true });
    h.notify('a', { simTime: 2, text: 'Kai proposed', kind: 'proposal', trigger: true });
    h.notify('b', { simTime: 3, text: 'Challenge announced', kind: 'challenge', trigger: true });
    h.pump();
    await h.drain();
    expect(observations.a).toHaveLength(1);
    expect(observations.a![0]!.items.map((i) => i.text)).toEqual(['Challenge announced', 'Kai proposed']);
    expect(observations.b).toHaveLength(1);
    const records = await gw.store.list({ runId: 'r' });
    expect(records).toHaveLength(2);
    expect(new Set(records.map((r) => r.agentId))).toEqual(new Set(['a', 'b']));
    expect(events.filter((e) => e.type === 'agent.decision_completed')).toHaveLength(2);
  });

  it('feeds invalid actions back once and stops after repeated failures', async () => {
    let calls = 0;
    const { host, events } = makeHost({
      mockDecision: () => ({ action: { type: 'accept_proposal', proposalId: 'nope' }, rationale: 'try' }),
      validate: () => {
        calls++;
        return { ok: false, reason: 'No such proposal' };
      },
    });
    const h = new AgentHarness(host, mockGateway(), { runId: 'r', preset: 'balanced', maxConcurrentDecisions: 1, maxConsecutiveFailures: 3 });
    h.register('a');
    h.notify('a', { simTime: 1, text: 'go', kind: 'challenge', trigger: true });
    for (let i = 0; i < 10; i++) {
      h.pump();
      await h.drain();
    }
    expect(calls).toBe(3);
    expect(h.stateOf('a')).toBe('waiting');
    expect(events.filter((e) => e.type === 'agent.action_failed')).toHaveLength(3);
  });

  it('waits until a matching trigger arrives and spends nothing while waiting', async () => {
    const { host, executed } = makeHost();
    const gw = mockGateway();
    const h = new AgentHarness(host, gw, { runId: 'r', preset: 'balanced', maxConcurrentDecisions: 1 });
    h.register('a');
    h.notify('a', { simTime: 1, text: 'go', kind: 'challenge', trigger: true });
    h.pump();
    await h.drain();
    expect(h.stateOf('a')).toBe('waiting');
    h.notify('a', { simTime: 2, text: 'ambient', kind: 'environment', trigger: false });
    h.pump();
    await h.drain();
    expect(executed).toHaveLength(1);
    h.notify('a', { simTime: 3, text: 'Kai: hi', kind: 'message', trigger: true });
    h.pump();
    await h.drain();
    expect(executed).toHaveLength(2);
  });

  it('respects per-phase decision limits and pause', async () => {
    const { host, executed, left } = makeHost();
    const h = new AgentHarness(host, mockGateway(), { runId: 'r', preset: 'balanced', maxConcurrentDecisions: 2 });
    h.register('a');
    left.a = 0;
    h.notify('a', { simTime: 1, text: 'go', kind: 'challenge', trigger: true });
    h.pump();
    await h.drain();
    expect(executed).toHaveLength(0);
    left.a = 3;
    h.setPaused(true);
    h.notify('a', { simTime: 2, text: 'again', kind: 'challenge', trigger: true });
    h.pump();
    await h.drain();
    expect(executed).toHaveLength(0);
    h.setPaused(false);
    h.pump();
    await h.drain();
    expect(executed).toHaveLength(1);
  });

  it('keeps the observation and reports budget exhaustion without executing anything', async () => {
    class NeverTransport implements ClaudeTransport {
      async create(_r: TransportRequest): Promise<never> {
        throw new Error('should not be called');
      }
      async countTokens() {
        return 1;
      }
      async retrieveModel(id: string) {
        return { id };
      }
      async createBatch() {
        return '';
      }
      async getBatch() {
        return { id: '', status: 'ended' as const, counts: { processing: 0, succeeded: 0, errored: 0, canceled: 0, expired: 0 } };
      }
      async batchResults() {
        return [];
      }
    }
    const ledger = new BudgetLedger(new InMemoryLedgerStore());
    await ledger.configureScope('tournament:r', 'tournament', 0.000001);
    const gw = new ClaudeGateway({ config: { mode: 'live' }, pricing: defaultPricingTable(), ledger, transport: new NeverTransport() });
    let exhausted = 0;
    const { host, executed, observations } = makeHost({ onBudgetExhausted: () => void exhausted++ });
    const h = new AgentHarness(host, gw, { runId: 'r', preset: 'balanced', maxConcurrentDecisions: 1 });
    h.register('a');
    h.notify('a', { simTime: 1, text: 'go', kind: 'challenge', trigger: true });
    h.pump();
    await h.drain();
    expect(exhausted).toBe(1);
    expect(executed).toHaveLength(0);
    expect(h.hasPendingTrigger('a')).toBe(true);
    expect(observations.a).toHaveLength(1);
  });
});
