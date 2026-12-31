import { describe, expect, it } from 'vitest';
import type { EventDraft, EventType, SimulationEvent } from '@pixel/shared';
import { createWorldState, project, projectAll, SimClock, TimerQueue, Rng } from '@pixel/sim-core';

let seq = 0;
function ev<T extends EventType>(draft: EventDraft<T>, simTime = seq * 100): SimulationEvent<T> {
  seq++;
  return {
    id: `e${seq}`,
    runId: 'run_1',
    seq,
    simTime,
    wallTime: new Date(0).toISOString(),
    type: draft.type,
    actor: draft.actor ?? { kind: 'system' },
    visibility: draft.visibility ?? { scope: 'public' },
    schemaVersion: 1,
    payload: draft.payload,
  };
}

describe('projection', () => {
  it('folds spawns, movement, teams, evaluation, elimination and dissolution', () => {
    seq = 0;
    const events: SimulationEvent[] = [
      ev({ type: 'agent.spawned', payload: { agentId: 'a', displayName: 'Ada', spriteKey: 's', environmentId: 'society', position: { x: 1, y: 1 }, facing: 'down', status: 'active', publicSummary: '' } }),
      ev({ type: 'agent.spawned', payload: { agentId: 'b', displayName: 'Bo', spriteKey: 's', environmentId: 'society', position: { x: 2, y: 1 }, facing: 'down', status: 'active', publicSummary: '' } }),
      ev({ type: 'challenge.announced', payload: { challengeNumber: 3, challengeId: 'c03', title: 'Grand Auditorium', roundName: 'Qualification', checkpoint: true, survivingAgentIds: ['a', 'b'], briefSummary: '' } }),
      ev({ type: 'agent.movement_started', payload: { agentId: 'a', environmentId: 'society', path: [[1, 1], [2, 1], [3, 1]], durationMs: 1000, destination: { kind: 'location', id: 'plaza', label: 'Plaza' } } }),
      ev({ type: 'agent.movement_completed', payload: { agentId: 'a', environmentId: 'society', position: { x: 3, y: 1 }, facing: 'right' } }),
      ev({ type: 'team.formed', payload: { teamId: 't1', challengeNumber: 3, members: ['a', 'b'], proposalId: 'p1' } }),
      ev({ type: 'challenge.instances_created', payload: { challengeNumber: 3, seed: 1, executionMode: 'parallel', instances: [{ instanceId: 'i1', teamId: 't1', members: ['a', 'b'], environmentId: 'i1' }] } }),
      ev({ type: 'evaluation.completed', payload: { challengeNumber: 3, teamId: 't1', instanceId: 'i1', members: ['a', 'b'], dimensions: { taskCompletion: 50, solutionQuality: 50, collaboration: 50, resourceEfficiency: 50, adaptability: 50 }, total: 50, summary: '', evaluatorModel: 'mock', mock: true } }),
      ev({ type: 'challenge.results', payload: { challengeNumber: 3, ranking: [{ teamId: 't1', members: ['a', 'b'], total: 50, rank: 1 }], unpairedAgentIds: [] } }),
      ev({ type: 'elimination.applied', payload: { challengeNumber: 3, teamId: 't1', agentIds: ['a', 'b'], total: 50 } }),
      ev({ type: 'partnerships.dissolved', payload: { challengeNumber: 3, teamIds: ['t1'] } }),
    ];
    const state = projectAll(events, createWorldState());
    expect(state.agents.a!.position).toEqual({ x: 3, y: 1 });
    expect(state.agents.a!.status).toBe('eliminated');
    expect(state.agents.a!.teamId).toBeNull();
    expect(state.teams.t1!.status).toBe('eliminated');
    expect(state.history.a).toEqual([{ challengeNumber: 3, teamId: 't1', partnerId: 'b', total: 50 }]);
    expect(state.phase).toBe('society');
    expect(state.lastSeq).toBe(events.length);
  });

  it('ignores duplicate deliveries (idempotent by seq)', () => {
    seq = 0;
    const spawn = ev({ type: 'agent.spawned', payload: { agentId: 'a', displayName: 'Ada', spriteKey: 's', environmentId: 'society', position: { x: 1, y: 1 }, facing: 'down', status: 'active', publicSummary: '' } });
    const msg = ev({ type: 'message.sent', payload: { messageId: 'm1', from: 'a', channel: 'public', to: [], environmentId: 'society', text: 'hi', kind: 'chat' } });
    const state = createWorldState();
    project(state, spawn);
    project(state, msg);
    project(state, msg);
    expect(state.messages).toHaveLength(1);
  });
});

describe('SimClock and TimerQueue', () => {
  it('advances only while running, scaled by speed', () => {
    let wall = 1000;
    const clock = new SimClock({ now: () => wall });
    expect(clock.now()).toBe(0);
    clock.start();
    wall += 500;
    expect(clock.now()).toBe(500);
    clock.setSpeed(2);
    wall += 500;
    expect(clock.now()).toBe(1500);
    clock.pause();
    wall += 10_000;
    expect(clock.now()).toBe(1500);
  });

  it('fires timers in time then insertion order', () => {
    const q = new TimerQueue<string>();
    q.schedule(50, 'b');
    q.schedule(10, 'a');
    q.schedule(50, 'c');
    expect(q.popDue(49).map((t) => t.payload)).toEqual(['a']);
    expect(q.popDue(100).map((t) => t.payload)).toEqual(['b', 'c']);
  });

  it('seeded rng is reproducible', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    expect([a.next(), a.next(), a.int(1, 6)]).toEqual([b.next(), b.next(), b.int(1, 6)]);
    expect(new Rng(42).shuffle([1, 2, 3, 4, 5])).toEqual(new Rng(42).shuffle([1, 2, 3, 4, 5]));
  });
});
