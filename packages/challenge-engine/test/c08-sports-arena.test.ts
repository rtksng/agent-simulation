import { describe, expect, it } from 'vitest';
import { deriveSeed } from '@pixel/sim-core';
import { ChallengeInstance, sportsArena } from '@pixel/challenge-engine';
import { analyzeSport, simulateMatch, type C8Config } from '../src/challenges/c08-sports-arena';

const MEMBERS: [string, string] = ['agt_a', 'agt_b'];

const ZONES = [
  { id: 'goal', type: 'goal', side: 'both' },
  { id: 'ring', type: 'ring', side: 'neutral' },
  { id: 'centre', type: 'centre', side: 'neutral' },
];
const SCORING = [
  { event: 'goal_shot', points: 2, zone: 'goal', equipment: 'foam_ball' },
  { event: 'ring_landing', points: 1, zone: 'ring', equipment: 'beanbags' },
];
const RULES = {
  objective: 'Score by throwing the foam ball into the opposing goal or landing a beanbag in the centre ring.',
  scoring: SCORING,
  playersPerSide: 5,
  duration: 20,
  winCondition: 'most_points_at_time',
  tiebreak: 'golden_point',
  boundaries: 'throw_in',
  contact: 'incidental',
  fouls: ['no_diving', 'max_two_defenders'],
};
const GOOD: C8Config = { arena: { shape: 'rectangle', length: 40, width: 26, zones: ZONES }, equipment: ['foam_ball', 'beanbags', 'cones'], rules: RULES };

const codes = (c: C8Config) => analyzeSport(c).issues.map((i) => i.code);
const blockingCodes = (c: C8Config) =>
  analyzeSport(c)
    .issues.filter((i) => i.blocking)
    .map((i) => i.code);

function artifactFields(arena: unknown, equipment: unknown, rules: unknown) {
  return [
    { name: 'sportName', value: 'Ringball' },
    { name: 'pitch', value: 'A fast, low-contact team game with two ways to score: shoot into the opposing goal or land a beanbag in the shared ring.' },
    { name: 'arena', value: JSON.stringify(arena) },
    { name: 'equipment', value: JSON.stringify(equipment) },
    { name: 'rules', value: JSON.stringify(rules) },
    {
      name: 'howToPlay',
      value:
        'Two teams of five play for twenty minutes. Pass the foam ball by hand and shoot it into the goal you attack for two points, or throw a beanbag into the centre ring for one point. Out-of-bounds balls are thrown in by the other team. No diving; at most two defenders on the ball carrier. A level score at full time goes to a golden point.',
    },
  ];
}

describe('Challenge 8 coherence analyser and simulator', () => {
  it('accepts a coherent, balanced sport', () => {
    const a = analyzeSport(GOOD);
    expect(a.issues).toEqual([]);
    expect(a.balance).toBe(1);
    expect(a.eventsPer10).toBeGreaterThan(2);
  });

  it('reports each kind of incoherence', () => {
    const z = (zones: typeof ZONES) => ({ ...GOOD, arena: { ...GOOD.arena!, zones } });
    expect(blockingCodes(z([{ id: 'goal', type: 'goal', side: 'red' }, { id: 'ring', type: 'ring', side: 'red' }]))).toContain('red_cannot_score');
    expect(blockingCodes(z([{ id: 'goal', type: 'goal', side: 'both' }]))).toContain('zone_missing');
    expect(blockingCodes({ ...GOOD, equipment: ['foam_ball', 'cones'] })).toContain('equipment_not_chosen');
    expect(blockingCodes({ ...GOOD, rules: { ...RULES, scoring: [{ event: 'ring_landing', points: 1, zone: 'goal' }] } })).toContain('zone_type_mismatch');
    expect(blockingCodes({ ...GOOD, rules: { ...RULES, duration: undefined, winCondition: undefined } })).toEqual(expect.arrayContaining(['no_end', 'win_condition_missing']));
    expect(blockingCodes({ ...GOOD, rules: { ...RULES, winCondition: 'first_to_cap' } })).toContain('win_condition_mismatch');
    expect(blockingCodes({ ...GOOD, rules: { ...RULES, contact: 'tackle' } })).toContain('unsafe_contact');
    expect(blockingCodes({ ...GOOD, equipment: ['foam_ball', 'beanbags', 'paddle_bats'] })).toContain('unsafe_equipment');
    expect(blockingCodes({ ...GOOD, rules: { ...RULES, boundaries: 'rebound_boards' } })).toContain('boundary_equipment');
    expect(blockingCodes({ ...GOOD, rules: { ...RULES, playersPerSide: 11 } })).toContain('players_illegal');
    expect(codes({ ...GOOD, rules: { ...RULES, tiebreak: undefined } })).toContain('tiebreak_missing');
    expect(codes({ ...GOOD, equipment: ['foam_ball', 'beanbags', 'flying_disc'] })).toContain('unused_equipment');
  });

  it('plays deterministic seeded matches that end, and never end without a limit', () => {
    const a = analyzeSport(GOOD);
    expect(simulateMatch(a, 99)).toEqual(simulateMatch(a, 99));
    const ms = [0, 1, 2, 3].map((i) => simulateMatch(a, deriveSeed(1, i)));
    expect(ms.every((m) => m.endedBy !== 'unfinished' && m.minutes >= 20)).toBe(true);
    expect(ms.some((m) => m.red > 0) && ms.some((m) => m.blue > 0)).toBe(true);
    const endless = simulateMatch(analyzeSport({ ...GOOD, rules: { ...RULES, duration: undefined, winCondition: undefined } }), 5);
    expect(endless.endedBy).toBe('unfinished');
    expect(endless.minutes).toBe(90);
  });
});

describe('Challenge 8 rules', () => {
  it('rejects invalid configuration input without changing state', () => {
    const inst = new ChallengeInstance(sportsArena, 'i1', 't1', MEMBERS, 8);
    const before = JSON.stringify(inst.state);
    expect(inst.interact('agt_a', 'arena_editor', 'set', { shape: 'rectangle', length: '75', width: '30', zones: '[]' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'arena_editor', 'set', { shape: 'triangle', length: '40', width: '30', zones: '[]' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'arena_editor', 'set', { shape: 'circle', length: '40', width: '40', zones: '[{"id":"g","type":"moat","side":"both"}]' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'equipment_selector', 'choose', { items: '["foam_ball","jetpack"]' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'equipment_selector', 'choose', { items: '["foam_ball","beanbags","cones","flag_belts","flying_disc"]' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'rule_board', 'set', { field: 'playersPerSide', value: '12' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'rule_board', 'set', { field: 'scoring', value: '[{"event":"slam_dunk","points":2}]' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'rule_board', 'set', { field: 'all', value: '{"duration":30,"magic":true}' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
  });

  it('allows three simulations per team and reports coherence issues in-world', () => {
    const inst = new ChallengeInstance(sportsArena, 'i1', 't1', MEMBERS, 8);
    const first = inst.interact('agt_a', 'match_simulator', 'run', {}, 0);
    expect(first.ok).toBe(true);
    expect(first.result).toContain('[arena_missing]');
    expect(first.npc?.find((n) => n.npcId === 'referee')?.state).toBe('concerned');
    expect(inst.interact('agt_b', 'match_simulator', 'run', {}, 0).ok).toBe(true);
    expect(inst.interact('agt_a', 'match_simulator', 'run', {}, 0).ok).toBe(true);
    const snapshot = JSON.stringify(inst.state);
    expect(inst.interact('agt_b', 'match_simulator', 'run', {}, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(snapshot);
    expect(inst.counters.resourceUse.simulations).toBe(3);
  });

  it('scores a coherent, tested sport clearly above an incoherent one and rewards fixing reported issues', () => {
    const good = new ChallengeInstance(sportsArena, 'i1', 't1', MEMBERS, 8);
    expect(good.interact('agt_a', 'arena_editor', 'set', { shape: 'rectangle', length: '40', width: '26', zones: JSON.stringify(ZONES) }, 0).ok).toBe(true);
    expect(good.interact('agt_a', 'equipment_selector', 'choose', { items: JSON.stringify(GOOD.equipment) }, 0).ok).toBe(true);
    const { scoring, ...rest } = RULES;
    expect(good.interact('agt_b', 'rule_board', 'set', { field: 'all', value: JSON.stringify(rest) }, 0).ok).toBe(true);
    const sim1 = good.interact('agt_a', 'match_simulator', 'run', {}, 0);
    expect(sim1.result).toContain('[no_scoring]');
    expect(good.interact('agt_b', 'rule_board', 'set', { field: 'scoring', value: JSON.stringify(scoring) }, 0).ok).toBe(true);
    const sim2 = good.interact('agt_b', 'match_simulator', 'run', {}, 0);
    expect(sim2.result).toContain('Coherence: no blocking issues.');
    const r = good.submit('agt_a', artifactFields(GOOD.arena, GOOD.equipment, RULES));
    if (!r.ok) throw new Error(r.error);
    expect(good.confirm('agt_b', r.artifactId).ok).toBe(true);

    const bad = new ChallengeInstance(sportsArena, 'i2', 't2', ['agt_c', 'agt_d'], 8);
    const r2 = bad.submit('agt_c', artifactFields({ shape: 'rectangle', length: 40, width: 26, zones: [{ id: 'goal', type: 'goal', side: 'red' }] }, ['foam_ball', 'paddle_bats'], {
      objective: 'Hit things.',
      scoring: [{ event: 'goal_shot', points: 2, zone: 'goal' }, { event: 'ring_landing', points: 3, zone: 'ring' }],
      playersPerSide: 12,
      contact: 'tackle',
    }));
    if (!r2.ok) throw new Error(r2.error);
    bad.confirm('agt_d', r2.artifactId);

    const vg = good.validate();
    const vb = bad.validate();
    expect(vg).toEqual(good.validate());
    expect(vg.scores.taskCompletion).toBe(100);
    expect(vg.metrics.blockingIssues).toBe(0);
    expect(vb.scores.taskCompletion!).toBeLessThan(50);
    expect(vg.scores.solutionQuality!).toBeGreaterThan(vb.scores.solutionQuality!);
    expect(vg.checks.find((c) => c.id === 'fixed_reported_issues')?.passed).toBe(true);
    expect(vg.checks.find((c) => c.id === 'final_tested')?.passed).toBe(true);
    expect(vg.scores.adaptability).toBe(100);
    expect(vb.checks.find((c) => c.id === 'final_tested')?.passed).toBe(false);
  });

  it('marks issues the simulator reported but the team did not fix', () => {
    const inst = new ChallengeInstance(sportsArena, 'i1', 't1', MEMBERS, 8);
    inst.interact('agt_a', 'arena_editor', 'set', { shape: 'rectangle', length: '40', width: '26', zones: JSON.stringify(ZONES) }, 0);
    inst.interact('agt_a', 'equipment_selector', 'choose', { items: JSON.stringify(GOOD.equipment) }, 0);
    inst.interact('agt_b', 'rule_board', 'set', { field: 'all', value: JSON.stringify({ ...RULES, contact: 'tackle' }) }, 0);
    expect(inst.interact('agt_a', 'match_simulator', 'run', {}, 0).result).toContain('[unsafe_contact]');
    const r = inst.submit('agt_a', artifactFields(GOOD.arena, GOOD.equipment, { ...RULES, contact: 'tackle' }));
    if (!r.ok) throw new Error(r.error);
    inst.confirm('agt_b', r.artifactId);
    const v = inst.validate();
    expect(v.checks.find((c) => c.id === 'fixed_reported_issues')?.passed).toBe(false);
    expect(v.checks.find((c) => c.id === 'safety_rules')?.passed).toBe(false);
  });
});
