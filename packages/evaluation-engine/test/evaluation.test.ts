import { describe, expect, it } from 'vitest';
import { ClaudeGateway } from '@pixel/claude-gateway';
import { defaultPricingTable } from '@pixel/token-management';
import { ChallengeInstance, getChallenge } from '@pixel/challenge-engine';
import { EvaluationEngine, genericScores, type GenericMetrics } from '../src';

const metrics = (over: Partial<GenericMetrics> = {}): GenericMetrics => ({
  actionsByAgent: { a: 8, b: 7 },
  messagesByAgent: { a: 3, b: 2 },
  responsibilitiesAgreed: true,
  confirmedByTeammate: true,
  revisionRequests: 0,
  failedActions: 1,
  recoveries: 1,
  insights: 1,
  actionLimit: 14,
  ...over,
});

function finishedC1(good: boolean) {
  const inst = new ChallengeInstance(getChallenge(1), 'i1', 't1', ['a', 'b'], 5);
  const fields = good
    ? [
        ['practice', 'studio_plus_muted'],
        ['quiet', 'nightly'],
        ['guests', 'notice_weekdays'],
        ['chores', 'rota'],
        ['costs', 'split_70_30'],
        ['explanation', 'Mara keeps her protected sleep, Theo keeps ten hours of practice a week, guests come with notice and the costs are shared fairly.'],
      ]
    : [
        ['practice', 'anytime'],
        ['quiet', 'none'],
        ['guests', 'anytime'],
        ['chores', 'own_dishes'],
        ['costs', 'none'],
        ['explanation', 'Everyone should just get along and do whatever they like without rules at all.'],
      ];
  const r = inst.submit('a', fields.map(([name, value]) => ({ name: name!, value: value! })));
  if (r.ok) inst.confirm('b', r.artifactId);
  return inst;
}

describe('EvaluationEngine', () => {
  it('computes generic metrics: balanced, two-way collaboration beats one-sided work', () => {
    const balanced = genericScores(metrics(), ['a', 'b']);
    const oneSided = genericScores(metrics({ actionsByAgent: { a: 14, b: 1 }, messagesByAgent: { a: 4, b: 0 }, responsibilitiesAgreed: false, confirmedByTeammate: false }), ['a', 'b']);
    expect(balanced.collaboration).toBeGreaterThan(oneSided.collaboration);
  });

  it('scores the same way for every team and ranks a strong deliverable above a weak one (mock evaluator)', async () => {
    const gw = new ClaudeGateway({ config: { mode: 'mock', mockLatencyMs: [0, 0] }, pricing: defaultPricingTable() });
    const engine = new EvaluationEngine(gw, { runId: 'r', preset: 'balanced' });
    const module = getChallenge(1);
    const good = finishedC1(true);
    const bad = finishedC1(false);
    const evGood = await engine.evaluateTeam({ challengeNumber: 1, teamId: 't1', instanceId: 'i1', members: ['a', 'b'], module, validation: good.validate(), artifact: good.final!.data, generic: metrics(), eventSummary: 'Interviewed both housemates.' });
    const evBad = await engine.evaluateTeam({ challengeNumber: 1, teamId: 't2', instanceId: 'i2', members: ['c', 'd'], module, validation: bad.validate(), artifact: bad.final!.data, generic: metrics(), eventSummary: 'Submitted quickly.' });
    expect(evGood.total).toBeGreaterThan(evBad.total);
    expect(evGood.total).toBeLessThanOrEqual(100);
    expect(evGood.mock).toBe(true);
    for (const v of Object.values(evGood.dimensions)) expect(v).toBeGreaterThanOrEqual(0);
    const adjudicated = await engine.adjudicate(
      [{ challengeNumber: 1, teamId: 't2', instanceId: 'i2', members: ['c', 'd'], module, validation: bad.validate(), artifact: bad.final!.data, generic: metrics(), eventSummary: '' }],
      [evBad],
    );
    expect(adjudicated[0]!.adjudication).not.toBeNull();
  });
});
