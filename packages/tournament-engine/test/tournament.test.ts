import { describe, expect, it } from 'vitest';
import { DEFAULT_NEGOTIATION_LIMITS } from '@pixel/shared';
import { InstanceScheduler, PhaseMachine, TeamFormation, rankTeams, selectElimination, selectWinners, type TeamResult } from '@pixel/tournament-engine';

const limits = { ...DEFAULT_NEGOTIATION_LIMITS };
const terms = { contribution: 'I will plan', strengths: 'organised', rationale: 'complementary' };

describe('TeamFormation', () => {
  it('forms a team only with mutual consent and voids other proposals involving the members', () => {
    const tf = new TeamFormation(1, ['a', 'b', 'c', 'd'], limits);
    const p1 = tf.propose('a', 'b', terms);
    const p2 = tf.propose('c', 'b', terms);
    const p3 = tf.propose('d', 'a', terms);
    expect(p1.ok && p2.ok && p3.ok).toBe(true);
    if (!p1.ok || !p2.ok || !p3.ok) return;
    expect(tf.teamOf('a')).toBeNull();
    const acc = tf.accept('b', p1.proposal!.proposalId);
    expect(acc.ok).toBe(true);
    if (!acc.ok) return;
    expect(acc.team!.members).toEqual(['a', 'b']);
    expect(tf.proposals.get(p2.proposal!.proposalId)!.status).toBe('invalidated');
    expect(tf.proposals.get(p3.proposal!.proposalId)!.status).toBe('invalidated');
    expect(acc.trigger.sort()).toEqual(['a', 'c', 'd']);
    expect(tf.unpaired().sort()).toEqual(['c', 'd']);
  });

  it('prevents duplicate membership even when two acceptances race', () => {
    const tf = new TeamFormation(2, ['a', 'b', 'c'], limits);
    const p1 = tf.propose('a', 'b', terms);
    const p2 = tf.propose('a', 'c', terms);
    if (!p1.ok || !p2.ok) throw new Error('setup');
    const r1 = tf.accept('b', p1.proposal!.proposalId);
    const r2 = tf.accept('c', p2.proposal!.proposalId);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(false);
    expect(tf.teams()).toHaveLength(1);
    expect(tf.teamOf('c')).toBeNull();
  });

  it('rejects invalid moves: self-proposal, accepting someone else\'s proposal, proposing to a committed agent', () => {
    const tf = new TeamFormation(3, ['a', 'b', 'c', 'd'], limits);
    expect(tf.propose('a', 'a', terms).ok).toBe(false);
    const p = tf.propose('a', 'b', terms);
    if (!p.ok) throw new Error('setup');
    expect(tf.accept('c', p.proposal!.proposalId).ok).toBe(false);
    expect(tf.accept('b', p.proposal!.proposalId).ok).toBe(true);
    expect(tf.propose('c', 'a', terms).ok).toBe(false);
    expect(tf.propose('z', 'c', terms).ok).toBe(false);
  });

  it('supports counter-proposals, clarification, rejection, withdrawal, and enforces limits', () => {
    const tf = new TeamFormation(4, ['a', 'b', 'c', 'd'], { ...limits, openProposalsPerAgent: 1, counterProposalsPerAgent: 1 });
    const p = tf.propose('a', 'b', terms);
    if (!p.ok) throw new Error('setup');
    expect(tf.propose('a', 'c', terms).ok).toBe(false); // open-proposal limit
    const q = tf.clarify('b', p.proposal!.proposalId, 'Who presents?');
    expect(q.ok && q.trigger).toEqual(['a']);
    const c = tf.counter('b', p.proposal!.proposalId, { contribution: 'You present, I research', rationale: 'fits better' });
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(tf.proposals.get(p.proposal!.proposalId)!.status).toBe('countered');
    const counter = c.proposal!;
    expect(counter.from).toBe('b');
    expect(tf.reject('a', counter.proposalId, 'Prefer to present').ok).toBe(true);
    const p2 = tf.propose('c', 'd', terms);
    if (!p2.ok) throw new Error('setup');
    expect(tf.withdraw('d', p2.proposal!.proposalId).ok).toBe(false);
    expect(tf.withdraw('c', p2.proposal!.proposalId).ok).toBe(true);
    const expired = tf.close();
    expect(Array.isArray(expired)).toBe(true);
    expect(tf.propose('a', 'b', terms).ok).toBe(false);
  });
});

function result(teamId: string, members: [string, string], total: number, tc = 50, re = 50): TeamResult {
  return { teamId, members, total, dimensions: { taskCompletion: tc, solutionQuality: 50, collaboration: 50, resourceEfficiency: re, adaptability: 50 } };
}

describe('elimination and tie-breaks', () => {
  const noHistory = () => [];
  it('eliminates the lowest-scoring partnership', () => {
    const d = selectElimination({ challengeNumber: 3, runSeed: 1, results: [result('t1', ['a', 'b'], 70), result('t2', ['c', 'd'], 55), result('t3', ['e', 'f'], 80)], unpaired: [], history: noHistory, roundChallenges: [1, 2, 3] });
    expect(d.agentIds).toEqual(['c', 'd']);
    expect(d.teamId).toBe('t2');
  });

  it('breaks ties by task completion, then round average, then overall average, then resource efficiency, then seeded lottery', () => {
    const tie1 = selectElimination({ challengeNumber: 3, runSeed: 1, results: [result('t1', ['a', 'b'], 60, 70), result('t2', ['c', 'd'], 60, 40)], unpaired: [], history: noHistory, roundChallenges: [1, 2, 3] });
    expect(tie1.teamId).toBe('t2');
    expect(tie1.tieBreak?.rule).toBe('task_completion');
    const hist = (id: string) => (id === 'a' || id === 'b' ? [{ challengeNumber: 1, total: 40 }] : [{ challengeNumber: 1, total: 90 }]);
    const tie2 = selectElimination({ challengeNumber: 3, runSeed: 1, results: [result('t1', ['a', 'b'], 60), result('t2', ['c', 'd'], 60)], unpaired: [], history: hist, roundChallenges: [1, 2, 3] });
    expect(tie2.teamId).toBe('t1');
    expect(tie2.tieBreak?.rule).toBe('round_average');
    const tie3 = selectElimination({ challengeNumber: 3, runSeed: 1, results: [result('t1', ['a', 'b'], 60, 50, 80), result('t2', ['c', 'd'], 60, 50, 30)], unpaired: [], history: noHistory, roundChallenges: [1, 2, 3] });
    expect(tie3.teamId).toBe('t2');
    expect(tie3.tieBreak?.rule).toBe('resource_efficiency');
    const lotA = selectElimination({ challengeNumber: 3, runSeed: 7, results: [result('t1', ['a', 'b'], 60), result('t2', ['c', 'd'], 60)], unpaired: [], history: noHistory, roundChallenges: [1, 2, 3] });
    const lotB = selectElimination({ challengeNumber: 3, runSeed: 7, results: [result('t1', ['a', 'b'], 60), result('t2', ['c', 'd'], 60)], unpaired: [], history: noHistory, roundChallenges: [1, 2, 3] });
    expect(lotA).toEqual(lotB);
    expect(lotA.tieBreak?.rule).toBe('seeded_lottery');
  });

  it('applies the unresolved-pairing rule', () => {
    const two = selectElimination({ challengeNumber: 5, runSeed: 1, results: [result('t1', ['a', 'b'], 10)], unpaired: ['x', 'y'], history: noHistory, roundChallenges: [4, 5] });
    expect(two.agentIds).toEqual(['x', 'y']);
    const hist = (id: string) => [{ challengeNumber: 4, total: id === 'w' ? 90 : id === 'x' ? 80 : 20 }];
    const four = selectElimination({ challengeNumber: 5, runSeed: 1, results: [], unpaired: ['w', 'x', 'y', 'z'], history: hist, roundChallenges: [4, 5] });
    expect(four.agentIds).toEqual(['y', 'z']);
  });

  it('ranks teams and selects winners after the final', () => {
    const results = [result('t1', ['a', 'b'], 72), result('t2', ['c', 'd'], 81)];
    expect(rankTeams(results).map((r) => r.rank)).toEqual([1, 2]);
    const elim = selectElimination({ challengeNumber: 15, runSeed: 1, results, unpaired: [], history: () => [], roundChallenges: [13, 14, 15] });
    expect(selectWinners(results, elim)).toEqual(['c', 'd']);
  });
});

describe('InstanceScheduler and PhaseMachine', () => {
  it('schedules parallel, sequential and hybrid execution', () => {
    const par = new InstanceScheduler('parallel', 2, ['i1', 'i2', 'i3']);
    expect(par.next()).toEqual(['i1', 'i2', 'i3']);
    const seq = new InstanceScheduler('sequential', 3, ['i1', 'i2']);
    expect(seq.next()).toEqual(['i1']);
    expect(seq.next()).toEqual([]);
    seq.complete('i1');
    expect(seq.next()).toEqual(['i2']);
    const hyb = new InstanceScheduler('hybrid', 2, ['i1', 'i2', 'i3']);
    expect(hyb.next()).toEqual(['i1', 'i2']);
    hyb.complete('i2');
    expect(hyb.next()).toEqual(['i3']);
    hyb.complete('i1');
    hyb.complete('i3');
    expect(hyb.allDone()).toBe(true);
  });

  it('rejects illegal phase transitions', () => {
    const m = new PhaseMachine();
    expect(() => m.transition('executing')).toThrow();
    m.transition('announced');
    m.transition('negotiating');
    m.transition('stalled');
    m.transition('negotiating');
    m.transition('teams_locked');
    m.transition('executing');
    m.transition('evaluating');
    m.transition('eliminating');
    m.transition('dissolving');
    m.transition('society');
    expect(m.phase).toBe('society');
  });
});
