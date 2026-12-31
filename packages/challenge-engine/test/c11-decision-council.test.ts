import { describe, expect, it } from 'vitest';
import { NavGrid } from '@pixel/sim-core';
import { ChallengeInstance, PROP_KINDS, getChallenge } from '@pixel/challenge-engine';

const c11 = getChallenge(11);
const DRAFT = 'decision_document';

const MEMBERS = ['rosa', 'ken', 'ines', 'tom', 'mei'];

const DISSENT = [
  { memberId: 'rosa', concern: 'Impact on teens', response: 'The pilot results show attendance rising from 86% to 93%, so measurable outcomes stay central to the plan.' },
  { memberId: 'ken', concern: 'Running costs and budget', response: 'The partner letters cut set-up costs and add 1,000 credits a year, keeping running costs inside the forecast.' },
  { memberId: 'ines', concern: 'Safety risk', response: 'Inductions, supervised hours and background checks for every mentor, as the risk assessment requires.' },
  { memberId: 'tom', concern: 'Volunteer capacity', response: 'The volunteer roster and four checked school staff mean every session is staffed without burning anyone out.' },
  { memberId: 'mei', concern: 'Timeline', response: 'The timeline plan lets the first sessions start within four weeks, with dated milestones after that.' },
];

const TRADE_OFFS = {
  A: { pros: ['Nine workshop volunteers are ready now', 'Running costs fit the yearly budget'], cons: ['Ten weeks of building work first', 'Power-tool injury risk needs inductions'] },
  B: { pros: ['The pilot raised attendance from 86% to 93%', 'Can start within four weeks'], cons: ['The coordinator salary strains the running budget', 'Only six mentors are cleared today'] },
};

const EVIDENCE = ['pilot_results', 'budget_forecast', 'partner_letters', 'risk_assessment', 'timeline_plan', 'volunteer_roster'];

/** Consistent criteria and scores for each possible decision. */
const PAPERS: Record<string, { criteria: Array<{ name: string; weight: number }>; scores: Record<string, { A: number; B: number }>; nextSteps: string[] }> = {
  A: {
    criteria: [
      { name: 'Impact on teens', weight: 20 },
      { name: 'Running cost', weight: 25 },
      { name: 'Safety risk', weight: 15 },
      { name: 'Volunteer capacity', weight: 25 },
      { name: 'Timeline', weight: 15 },
    ],
    scores: { 'Impact on teens': { A: 8, B: 8 }, 'Running cost': { A: 8, B: 6 }, 'Safety risk': { A: 6, B: 7 }, 'Volunteer capacity': { A: 9, B: 6 }, Timeline: { A: 5, B: 8 } },
    nextSteps: ['Commit the grant to ventilation and tools this month', 'Book the building contractors for eight weeks of work', 'Run tool inductions for all nine volunteers before opening'],
  },
  B: {
    criteria: [
      { name: 'Impact on teens', weight: 25 },
      { name: 'Running cost', weight: 20 },
      { name: 'Safety risk', weight: 20 },
      { name: 'Volunteer capacity', weight: 15 },
      { name: 'Timeline', weight: 20 },
    ],
    scores: { 'Impact on teens': { A: 7, B: 9 }, 'Running cost': { A: 8, B: 6 }, 'Safety risk': { A: 6, B: 7 }, 'Volunteer capacity': { A: 9, B: 6 }, Timeline: { A: 5, B: 8 } },
    nextSteps: ['Hire a part-time coordinator with the school contribution', 'Start mentoring in week four with cleared mentors', 'Finish the remaining background checks by week eight'],
  },
  phased_hybrid: {
    criteria: [
      { name: 'Impact on teens', weight: 20 },
      { name: 'Running cost', weight: 20 },
      { name: 'Safety risk', weight: 20 },
      { name: 'Volunteer capacity', weight: 20 },
      { name: 'Timeline', weight: 20 },
    ],
    scores: { 'Impact on teens': { A: 8, B: 8 }, 'Running cost': { A: 7, B: 6 }, 'Safety risk': { A: 6, B: 7 }, 'Volunteer capacity': { A: 9, B: 6 }, Timeline: { A: 5, B: 8 } },
    nextSteps: [
      'Phase 1 (weeks 1-4): start mentoring with the ten cleared mentors',
      'Phase 2 (weeks 5-10): ventilation work and tool inductions',
      'Phase 3 (month 3): open the maker-space with mentoring inside it',
    ],
  },
};

function newInstance(seed = 11) {
  return new ChallengeInstance(c11, 'i11', 't11', ['agt_a', 'agt_b'], seed);
}

function act(inst: ChallengeInstance<unknown>, agent: string, objectId: string, action: string, args: Record<string, string> = {}) {
  const r = inst.interact(agent, objectId, action, args, 0);
  inst.countAction(agent, r.ok);
  return r;
}

/** Both teammates research: proposals, evidence and three council members. */
function research(inst: ChallengeInstance<unknown>) {
  expect(act(inst, 'agt_a', 'proposal_a', 'read').ok).toBe(true);
  expect(act(inst, 'agt_b', 'proposal_b', 'read').ok).toBe(true);
  EVIDENCE.forEach((docId, i) => expect(act(inst, i % 2 ? 'agt_b' : 'agt_a', 'evidence_shelf', 'read', { docId }).ok).toBe(true));
  expect(act(inst, 'agt_a', 'council_member_ken', 'ask', { topic: 'concerns' }).ok).toBe(true);
  expect(act(inst, 'agt_b', 'council_member_rosa', 'ask', { topic: 'concerns' }).ok).toBe(true);
  expect(act(inst, 'agt_b', 'council_member_mei', 'ask', { topic: 'priorities' }).ok).toBe(true);
}

function paperFields(decision: string): Array<{ name: string; value: string }> {
  const p = PAPERS[decision]!;
  return [
    { name: 'decision', value: decision },
    { name: 'criteria', value: JSON.stringify(p.criteria) },
    { name: 'scores', value: JSON.stringify(p.scores) },
    { name: 'tradeOffs', value: JSON.stringify(TRADE_OFFS) },
    { name: 'evidenceCited', value: JSON.stringify(EVIDENCE) },
    { name: 'dissentResponses', value: JSON.stringify(DISSENT) },
    { name: 'nextSteps', value: JSON.stringify(p.nextSteps) },
  ];
}

function draftPaper(inst: ChallengeInstance<unknown>, decision: string) {
  for (const f of paperFields(decision)) expect(act(inst, 'agt_a', DRAFT, 'set_field', { field: f.name, value: f.value }).ok).toBe(true);
}

function submitAndConfirm(inst: ChallengeInstance<unknown>, fields: Array<{ name: string; value: string }>) {
  const r = inst.submit('agt_a', fields);
  if (!r.ok) throw new Error(r.error);
  expect(inst.confirm('agt_b', r.artifactId).ok).toBe(true);
}

describe('Challenge 11 — Decision Council', () => {
  it('has a themed council chamber with sane props, zones and brief', () => {
    const env = c11.environment;
    expect(env.theme).toBe('council');
    expect(env.width).toBeGreaterThanOrEqual(24);
    expect(env.width).toBeLessThanOrEqual(32);
    expect(env.height).toBeGreaterThanOrEqual(16);
    expect(env.height).toBeLessThanOrEqual(20);
    expect(env.props.length).toBeGreaterThanOrEqual(10);
    expect(env.props.length).toBeLessThanOrEqual(25);
    for (const p of env.props) expect(PROP_KINDS as readonly string[]).toContain(p.kind);
    for (const o of c11.objects) expect(env.props.filter((p) => p.objectId === o.id)).toHaveLength(1);
    for (const p of env.props.filter((x) => x.kind === 'npc')) {
      expect(p.label).toBeTruthy();
      expect(p.tint).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(env.spawnPoints).toHaveLength(2);
    const grid = NavGrid.fromEnvironment(env);
    for (const z of env.zones) {
      expect(z.kind).toBe('location');
      const centre = grid.nearestWalkable({ x: z.rect.x + Math.floor(z.rect.w / 2), y: z.rect.y + Math.floor(z.rect.h / 2) });
      expect(centre && grid.findPath(env.spawnPoints[0]!, centre), z.id).toBeTruthy();
    }
    expect(c11.brief.length).toBeGreaterThan(1200);
    expect(c11.brief.length).toBeLessThan(2800);
    expect(c11.npcs?.map((n) => n.id)).toEqual(MEMBERS);
  });

  it('scores a researched, voted, evidence-based paper clearly above a poor one (deterministically)', () => {
    const strong = newInstance();
    research(strong);
    expect(act(strong, 'agt_a', 'comparison_board', 'set', { criteria: JSON.stringify(PAPERS.B!.criteria), scores: JSON.stringify(PAPERS.B!.scores) }).ok).toBe(true);
    draftPaper(strong, 'B');
    const vote = act(strong, 'agt_b', 'voting_station', 'call_vote');
    expect(vote.ok).toBe(true);
    expect(vote.result).toContain('5 for, 0 against');
    submitAndConfirm(strong, []);

    const poor = newInstance();
    submitAndConfirm(poor, [
      { name: 'decision', value: 'A' },
      { name: 'criteria', value: JSON.stringify([{ name: 'Gut feeling', weight: 60 }, { name: 'Cost', weight: 30 }]) },
      { name: 'scores', value: JSON.stringify({ 'Gut feeling': { A: 5, B: 9 }, Cost: { A: 6, B: 6 } }) },
      { name: 'tradeOffs', value: JSON.stringify({ A: { pros: ['Fun'], cons: [] }, B: { pros: [], cons: [] } }) },
      { name: 'evidenceCited', value: JSON.stringify(['online_poll', 'secret_memo']) },
      { name: 'dissentResponses', value: '[]' },
      { name: 'nextSteps', value: JSON.stringify(['Do it']) },
    ]);

    const vs = strong.validate();
    const vp = poor.validate();
    expect(vs).toEqual(strong.validate());
    expect(vs.metrics.support).toBe(5);
    expect(vs.metrics.weightsSum).toBe(100);
    expect(vs.scores.taskCompletion).toBe(100);
    expect(vs.scores.solutionQuality).toBe(100);
    expect(vp.metrics.support as number).toBeLessThan(3);
    expect(vs.scores.taskCompletion!).toBeGreaterThanOrEqual(vp.scores.taskCompletion! + 50);
    expect(vs.scores.solutionQuality!).toBeGreaterThan(vp.scores.solutionQuality!);
    expect(vp.checks.find((c) => c.id === 'scores_consistent')?.passed).toBe(false);
    expect(vp.checks.find((c) => c.id === 'citations_valid')?.passed).toBe(false);
  });

  it('has no single right answer: A, B and a phased hybrid can each win the whole council', () => {
    for (const decision of ['A', 'B', 'phased_hybrid']) {
      const inst = newInstance();
      research(inst);
      submitAndConfirm(inst, paperFields(decision));
      const v = inst.validate();
      expect(v.metrics.decision).toBe(decision);
      expect(v.metrics.support, decision).toBe(5);
      expect(v.checks.find((c) => c.id === 'scores_consistent')?.passed, decision).toBe(true);
    }
  });

  it('needs a motion, allows at most two votes, and only counts evidence the team has read', () => {
    const inst = newInstance();
    const before = JSON.stringify(inst.state);
    const noMotion = act(inst, 'agt_a', 'voting_station', 'call_vote');
    expect(noMotion.ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    expect(inst.visibleObjects('agt_a').find((o) => o.id === 'voting_station')?.actions[0]?.usesLeft).toBe(2);

    // A complete paper for A, citing documents nobody has read yet: members leaning B are not convinced.
    draftPaper(inst, 'A');
    const first = act(inst, 'agt_a', 'voting_station', 'call_vote');
    expect(first.ok).toBe(true);
    expect(first.result).toContain('3 for, 2 against');
    expect(first.result).toMatch(/Rosa Delgado: AGAINST/);

    // Reading the cited documents turns the dissent around.
    for (const docId of EVIDENCE) expect(act(inst, 'agt_b', 'evidence_shelf', 'read', { docId }).ok).toBe(true);
    const second = act(inst, 'agt_b', 'voting_station', 'call_vote');
    expect(second.result).toContain('5 for, 0 against');

    const afterTwo = JSON.stringify(inst.state);
    expect(act(inst, 'agt_a', 'voting_station', 'call_vote').ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(afterTwo);

    submitAndConfirm(inst, []);
    const v = inst.validate();
    expect(v.metrics.votesHeld).toBe(2);
    expect(v.checks.find((c) => c.id === 'responded_to_dissent')?.passed).toBe(true);
  });

  it('keeps documents private to the reader and rejects unknown ids without changing state', () => {
    const inst = newInstance();
    const before = JSON.stringify(inst.state);
    expect(act(inst, 'agt_a', 'evidence_shelf', 'read', { docId: 'secret_memo' }).ok).toBe(false);
    expect(act(inst, 'agt_a', 'council_member_ken', 'ask', { topic: 'gossip' }).ok).toBe(false);
    expect(act(inst, 'agt_a', 'comparison_board', 'set', { criteria: '{"not":"a list"}', scores: '{}' }).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);

    const read = act(inst, 'agt_a', 'evidence_shelf', 'read', { docId: 'online_poll' });
    expect(read.ok).toBe(true);
    expect(read.result).toContain('not verified');
    expect(inst.notesFor('agt_a').map((n) => n.key)).toContain('evidence.online_poll');
    expect(inst.notesFor('agt_b')).toHaveLength(0);
  });

  it('penalises citing the unverified online poll', () => {
    const clean = newInstance();
    research(clean);
    submitAndConfirm(clean, paperFields('B'));
    const tainted = newInstance();
    research(tainted);
    expect(act(tainted, 'agt_a', 'evidence_shelf', 'read', { docId: 'online_poll' }).ok).toBe(true);
    const fields = paperFields('B').map((f) => (f.name === 'evidenceCited' ? { name: f.name, value: JSON.stringify([...EVIDENCE, 'online_poll']) } : f));
    submitAndConfirm(tainted, fields);
    const vc = clean.validate();
    const vt = tainted.validate();
    expect(vt.checks.find((c) => c.id === 'citations_valid')?.passed).toBe(false);
    expect(vt.metrics.support as number).toBeLessThan(vc.metrics.support as number);
    expect(vt.scores.solutionQuality!).toBeLessThan(vc.scores.solutionQuality!);
  });

  it('lets members speak Roman-script Hinglish while keeping facts and vote reasons wired through', () => {
    const DEVANAGARI = /[ऀ-ॿ]/;
    const inst = newInstance();
    const ask = act(inst, 'agt_a', 'council_member_rosa', 'ask', { topic: 'proposal_b' });
    expect(ask.ok).toBe(true);
    expect(ask.result).toContain('86%');
    expect(ask.result).toContain('93%');
    expect(ask.npc?.[0]?.npcId).toBe('rosa');
    expect(ask.npc?.[0]?.line).toBeTruthy();
    expect(ask.result).not.toMatch(DEVANAGARI);

    // Rosa leans B and dissents from an unsupported paper for A; her reason is spoken and remembered.
    expect(act(inst, 'agt_a', DRAFT, 'set_field', { field: 'decision', value: 'A' }).ok).toBe(true);
    const vote = act(inst, 'agt_a', 'voting_station', 'call_vote');
    expect(vote.result).toContain('Rosa Delgado: AGAINST');
    expect(vote.result).not.toMatch(DEVANAGARI);
    for (const n of vote.npc ?? []) {
      expect(MEMBERS).toContain(n.npcId);
      expect(n.line).toBeTruthy();
      expect(n.line).not.toMatch(DEVANAGARI);
    }
    const rosaReason = vote.npc!.find((n) => n.npcId === 'rosa')!.line!;
    const followUp = act(inst, 'agt_b', 'council_member_rosa', 'ask', { topic: 'concerns' });
    expect(followUp.result).toContain(rosaReason);
  });
});
