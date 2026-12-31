import { describe, expect, it } from 'vitest';
import { projectAll, createWorldState } from '@pixel/sim-core';
import type { EventPayloads, SimulationEvent } from '@pixel/shared';
import { createMockRuntime, InMemoryEventStore } from '@pixel/simulation';

function ofType<T extends keyof EventPayloads>(events: SimulationEvent[], type: T): Array<SimulationEvent<T>> {
  return events.filter((e) => e.type === type) as Array<SimulationEvent<T>>;
}

describe('full mock tournament (headless, zero tokens)', () => {
  it('plays 15 challenges with dynamic teams, dissolutions, progressive eliminations and two winners', async () => {
    const store = new InMemoryEventStore();
    const rt = await createMockRuntime({ runId: 'run_e2e', config: { name: 'E2E', seed: 7 }, deps: { eventStore: store } });
    rt.start();
    await rt.runUntil(() => rt.state.status === 'completed' || (rt.state.status === 'paused' && rt.state.pauseReason !== 'step'));
    await rt.flush();
    const events = store.all('run_e2e');

    expect(rt.state.pauseReason, `run paused: ${rt.state.pauseReason}`).toBeNull();
    expect(rt.state.status).toBe('completed');

    // Structure: survivors per challenge follow the published tournament table.
    const announced = ofType(events, 'challenge.announced');
    expect(announced.map((e) => e.payload.challengeNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(announced.map((e) => e.payload.survivingAgentIds.length)).toEqual([14, 14, 14, 12, 12, 10, 10, 8, 8, 6, 6, 6, 4, 4, 4]);

    // Every challenge: teams of exactly two formed by mutual acceptance, then dissolved.
    const formed = ofType(events, 'team.formed');
    for (const a of announced) {
      const teams = formed.filter((t) => t.payload.challengeNumber === a.payload.challengeNumber);
      expect(teams.length, `teams in challenge ${a.payload.challengeNumber}`).toBe(a.payload.survivingAgentIds.length / 2);
      const members = teams.flatMap((t) => t.payload.members);
      expect(new Set(members).size).toBe(members.length); // nobody is in two teams
      for (const t of teams) expect(ofType(events, 'proposal.accepted').some((p) => p.payload.proposalId === t.payload.proposalId)).toBe(true);
    }
    expect(ofType(events, 'partnerships.dissolved').map((e) => e.payload.challengeNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

    // Eliminations at the checkpoints only, two agents each, into the spectator lounge.
    const elim = ofType(events, 'elimination.applied');
    expect(elim.map((e) => e.payload.challengeNumber)).toEqual([3, 5, 7, 9, 12, 15]);
    for (const e of elim) expect(e.payload.agentIds).toHaveLength(2);
    const eliminated = elim.flatMap((e) => e.payload.agentIds);
    expect(new Set(eliminated).size).toBe(12);
    for (const id of eliminated) expect(rt.state.agents[id]!.status).toBe('eliminated');

    // Winners: the remaining partnership after challenge 15.
    const completed = ofType(events, 'run.completed')[0]!;
    expect(completed.payload.winnerAgentIds).toHaveLength(2);
    for (const w of completed.payload.winnerAgentIds) expect(rt.state.agents[w]!.status).toBe('winner');

    // Every team of every challenge was evaluated by the same process.
    expect(ofType(events, 'evaluation.completed')).toHaveLength(66);
    expect(ofType(events, 'challenge.results')).toHaveLength(15);

    // Zero tokens: every model request is mock and free; every decision request belongs to exactly one agent.
    const requests = await rt.gateway.store.list({ runId: 'run_e2e' });
    expect(requests.length).toBeGreaterThan(200);
    expect(requests.every((r) => r.mock && r.costUsd === 0)).toBe(true);
    const decisionRequests = requests.filter((r) => r.purpose.startsWith('decision'));
    expect(decisionRequests.every((r) => typeof r.agentId === 'string')).toBe(true);

    // Zero-token replay: folding the persisted log reproduces the live projection exactly.
    const replayed = projectAll(events, createWorldState());
    expect(replayed).toEqual(rt.state);
  }, 120_000);

  it('can run a single calibration challenge and the non-elimination mode', async () => {
    const one = await createMockRuntime({ runId: 'run_cal', config: { name: 'Calibration', challengeOrder: [1], seed: 3 } });
    one.start();
    await one.runUntil(() => one.state.status === 'completed' || one.state.status === 'paused');
    expect(one.state.status).toBe('completed');
    expect(one.state.results[1]).toHaveLength(7);

    const ne = await createMockRuntime({ runId: 'run_ne', config: { name: 'No elimination', mode: 'non_elimination', challengeOrder: [1, 2, 3], seed: 4 } });
    ne.start();
    await ne.runUntil(() => ne.state.status === 'completed' || ne.state.status === 'paused');
    expect(ne.state.status).toBe('completed');
    expect(ne.state.eliminations).toHaveLength(0);
    expect(Object.values(ne.state.agents).every((a) => a.status === 'active')).toBe(true);
    expect(ne.state.results[3]).toHaveLength(7);
  }, 120_000);
});
