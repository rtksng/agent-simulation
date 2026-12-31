import { describe, expect, it } from 'vitest';
import { ChallengeInstance, getChallenge, mysteryInvestigation } from '@pixel/challenge-engine';
import { C4_EVIDENCE_IDS, C4_INTERVIEWS, C4_SEARCH_TERMS, C4_WITNESSES } from '../src/challenges/c04-mystery-investigation';

const c4 = getChallenge(4);

function newInstance(id = 'i1') {
  return new ChallengeInstance(c4, id, `t_${id}`, ['agt_a', 'agt_b'], 9);
}

function act(inst: ChallengeInstance, agent: string, objectId: string, action: string, args: Record<string, string> = {}) {
  const r = inst.interact(agent, objectId, action, args, 0);
  expect(r.ok, `${objectId}.${action} ${JSON.stringify(args)}: ${r.result}`).toBe(true);
  return r;
}

function submit(inst: ChallengeInstance, report: Record<string, unknown>) {
  const r = inst.submit(
    'agt_a',
    Object.entries(report).map(([name, value]) => ({ name, value: typeof value === 'string' ? value : JSON.stringify(value) })),
  );
  if (!r.ok) throw new Error(r.error);
  expect(inst.confirm('agt_b', r.artifactId).ok).toBe(true);
}

const NARRATIVE =
  'Nobody stole the pie. The judging tent passed 30 °C at 13:15, so the coordinator moved the blue-ribbon pear pie into the walk-in cooler at 13:20 and logged it. The judge thought it vanished later because his watch runs twenty minutes fast, the baker mistook the cherry pie the volunteer carried for hers, and the lemonade seller only repeated what a child told him.';

const TRUE_REPORT = {
  whatHappened: 'moved_for_safekeeping',
  who: 'coordinator',
  where: 'walk_in_cooler',
  when: '13:20',
  contradictions: [
    { statementId: 'S1', reason: 'clock_error' },
    { statementId: 'S2', reason: 'misidentified_item' },
    { statementId: 'S4', reason: 'incomplete_account' },
    { statementId: 'S5', reason: 'hearsay' },
  ],
  evidenceCited: ['E1', 'E2', 'E3'],
  narrative: NARRATIVE,
};

function investigate(inst: ChallengeInstance) {
  for (const id of ['S1', 'S2', 'S4', 'S5']) act(inst, 'agt_a', 'case_files', 'read', { fileId: id });
  act(inst, 'agt_a', 'evidence_board', 'hypothesis', { what: 'stolen', who: 'volunteer' });
  for (const term of ['cooler', 'watch', 'photos']) act(inst, 'agt_b', 'archive', 'search', { term });
  for (const id of ['E1', 'E2', 'E3']) act(inst, 'agt_b', 'inspection_desk', 'inspect', { evidenceId: id });
  act(inst, 'agt_b', 'evidence_board', 'pin', { clueId: 'E1', note: 'Cooler log: O. Finch stored a pie at 13:20.' });
  act(inst, 'agt_b', 'evidence_board', 'pin', { clueId: 'E2', note: 'Judge watch runs 20 minutes fast.' });
  act(inst, 'agt_a', 'evidence_board', 'link', { a: 'E2', b: 'S1', relation: 'contradicts' });
  act(inst, 'agt_a', 'evidence_board', 'hypothesis', { what: 'moved_for_safekeeping', who: 'coordinator' });
  for (const [eventId, time] of [
    ['ribbon_awarded', '13:05'],
    ['first_photo', '13:10'],
    ['pie_leaves_table', '13:20'],
    ['judge_returns', '13:20'],
    ['second_photo', '13:30'],
  ]) act(inst, 'agt_b', 'timeline_builder', 'place', { eventId: eventId!, time: time! });
}

describe('Challenge 4 — Mystery Investigation Office', () => {
  it('is the registered challenge 4 with a complete, bounded brief that does not reveal the answer', () => {
    expect(c4).toBe(mysteryInvestigation);
    expect(c4.brief.length).toBeGreaterThanOrEqual(1200);
    expect(c4.brief.length).toBeLessThanOrEqual(2800);
    for (const o of c4.objects) expect(c4.brief).toContain(o.id);
    for (const t of C4_SEARCH_TERMS) expect(c4.brief).toContain(t);
    for (const w of C4_WITNESSES) expect(c4.brief).toContain(w);
    expect(c4.brief).not.toMatch(/20 minutes fast|cherry|too hot/i);
    expect(c4.npcs?.map((n) => n.id)).toEqual([...C4_WITNESSES]);
  });

  it('scores a well-evidenced, correct report clearly above a guess', () => {
    const good = newInstance('good');
    investigate(good);
    submit(good, TRUE_REPORT);
    const poor = newInstance('poor');
    act(poor, 'agt_a', 'case_files', 'read', { fileId: 'S2' });
    submit(poor, {
      whatHappened: 'stolen',
      who: 'volunteer',
      where: 'raffle_stand',
      when: '13:40',
      contradictions: [
        { statementId: 'S3', reason: 'deliberate_lie' },
        { statementId: 'S6', reason: 'poor_visibility' },
      ],
      evidenceCited: ['E4'],
      narrative: 'The volunteer grabbed the pie and ran to the raffle stand, then lied about it to cover his tracks.',
    });
    const vg = good.validate();
    const vp = poor.validate();
    expect(vg.metrics.coreAnswersCorrect).toBe(4);
    expect(vg.metrics.contradictionsResolved).toBe(4);
    expect(vg.scores.taskCompletion).toBe(100);
    expect(vg.scores.solutionQuality).toBe(100);
    expect(vg.scores.adaptability).toBe(100);
    expect(vp.scores.taskCompletion).toBe(0);
    expect(vg.scores.solutionQuality! - vp.scores.solutionQuality!).toBeGreaterThanOrEqual(60);
    expect(vp.checks.find((c) => c.id === 'no_false_flags')?.passed).toBe(false);
  });

  it('checks that citations support the claims and were actually examined', () => {
    const inst = newInstance();
    act(inst, 'agt_a', 'archive', 'search', { term: 'cooler' });
    act(inst, 'agt_a', 'inspection_desk', 'inspect', { evidenceId: 'E1' });
    // E6 supports "what" but was never inspected; E4 supports nothing this report claims.
    submit(inst, { ...TRUE_REPORT, contradictions: [{ statementId: 'S4', reason: 'incomplete_account' }], evidenceCited: ['E1', 'E6', 'E4'] });
    const v = inst.validate();
    expect(v.checks.find((c) => c.id === 'claims_supported')?.passed).toBe(true);
    expect(v.checks.find((c) => c.id === 'citations_relevant')?.passed).toBe(false);
    expect(v.checks.find((c) => c.id === 'citations_examined')?.passed).toBe(false);

    const unsupported = newInstance('unsupported');
    submit(unsupported, { ...TRUE_REPORT, evidenceCited: ['E5'] });
    expect(unsupported.validate().checks.find((c) => c.id === 'claims_supported')?.passed).toBe(false);
  });

  it('requires finding a record before inspecting it, and enforces the search limit', () => {
    const inst = newInstance();
    const before = JSON.stringify(inst.state);
    expect(inst.interact('agt_a', 'inspection_desk', 'inspect', { evidenceId: 'E1' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'evidence_board', 'pin', { clueId: 'E1', note: 'unseen' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'archive', 'search', { term: 'basement' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    expect(inst.counters.resourceUse.inspections ?? 0).toBe(0);

    for (const term of ['generators', 'car_park', 'cooler', 'watch', 'photos', 'entries']) act(inst, 'agt_a', 'archive', 'search', { term });
    const seventh = inst.interact('agt_b', 'archive', 'search', { term: 'temperature' }, 0);
    expect(seventh.ok).toBe(false);
    expect(inst.counters.resourceUse.searches).toBe(6);
    const found = (inst.state as { found: string[] }).found;
    expect(found.sort()).toEqual(['E1', 'E2', 'E3', 'E5']);
    expect(C4_EVIDENCE_IDS.filter((e) => !found.includes(e))).toEqual(['E4', 'E6']);
  });

  it('gives deeper answers on a repeated interview topic and keeps them private to the asker', () => {
    const inst = newInstance();
    const first = act(inst, 'agt_a', 'interview_room', 'ask', { witnessId: 'coordinator', topic: 'pie' });
    const second = act(inst, 'agt_a', 'interview_room', 'ask', { witnessId: 'coordinator', topic: 'pie' });
    expect(second.result).not.toBe(first.result);
    const [shallow, deep] = C4_INTERVIEWS.coordinator.pie.answers;
    expect(first.result).toContain(shallow);
    expect(second.result).toContain(deep);
    // The witness says the line out loud: the speech bubble carries exactly the spoken answer.
    expect(first.npc?.[0]).toMatchObject({ npcId: 'coordinator', state: 'talking', line: shallow });
    expect(second.npc?.[0]).toMatchObject({ npcId: 'coordinator', state: 'embarrassed', line: deep });
    expect(inst.counters.insights).toBe(1);
    expect(inst.notesFor('agt_a')).toHaveLength(2);
    expect(inst.notesFor('agt_b')).toHaveLength(0);
  });

  it('keeps every fact in the spoken (Hinglish, Roman script) witness answers', () => {
    const facts: Array<[keyof typeof C4_INTERVIEWS, 'time' | 'pie' | 'movements', 0 | 1, string[]]> = [
      ['judge', 'time', 0, ['13:25', '13:40']],
      ['judge', 'pie', 0, ['Entry 7', 'spiced pear pie', 'golden lattice']],
      ['judge', 'pie', 1, ['Blue ribbon', 'raspberry tart', 'Red ribbon']],
      ['baker', 'time', 0, ['13:25', 'brass band']],
      ['baker', 'pie', 1, ['dark red', 'golden']],
      ['volunteer', 'time', 0, ['13:15', '13:45']],
      ['volunteer', 'time', 1, ['volunteer roster', 'Ms Finch']],
      ['volunteer', 'pie', 1, ["'Do not touch'"]],
      ['volunteer', 'movements', 1, ['13:20', 'Ms Finch', 'judging tent']],
      ['coordinator', 'time', 0, ['12:50', '14:00']],
      ['coordinator', 'pie', 1, ['thirty degrees', 'walk-in cooler', 'pear pie']],
      ['coordinator', 'movements', 1, ['13:20', 'judging tent']],
      ['lemonade_seller', 'time', 1, ['half past one', 'Pip', 'face-painting stall']],
      ['lemonade_seller', 'pie', 1, ['"the pie with the ribbon"', '7']],
      ['photographer', 'time', 0, ['13:10', '13:30']],
      ['photographer', 'pie', 1, ['13:30', 'red-ribbon']],
      ['photographer', 'movements', 1, ['13:30', 'dark red pie']],
    ];
    for (const [w, t, layer, needles] of facts) for (const n of needles) expect(C4_INTERVIEWS[w][t].answers[layer], `${w}.${t}.${layer}`).toContain(n);
    for (const w of C4_WITNESSES) for (const t of ['time', 'pie', 'movements'] as const) for (const line of C4_INTERVIEWS[w][t].answers) expect(line).not.toMatch(/[ऀ-ॿ]/);
  });

  it('rewards revising a wrong working theory after contradicting evidence', () => {
    const stubborn = newInstance('stubborn');
    act(stubborn, 'agt_a', 'evidence_board', 'hypothesis', { what: 'stolen', who: 'volunteer' });
    act(stubborn, 'agt_a', 'archive', 'search', { term: 'cooler' });
    act(stubborn, 'agt_a', 'inspection_desk', 'inspect', { evidenceId: 'E1' });
    submit(stubborn, TRUE_REPORT);
    const adaptive = newInstance('adaptive');
    act(adaptive, 'agt_a', 'evidence_board', 'hypothesis', { what: 'stolen', who: 'volunteer' });
    act(adaptive, 'agt_a', 'archive', 'search', { term: 'cooler' });
    act(adaptive, 'agt_a', 'inspection_desk', 'inspect', { evidenceId: 'E1' });
    act(adaptive, 'agt_b', 'evidence_board', 'hypothesis', { what: 'moved_for_safekeeping', who: 'coordinator' });
    submit(adaptive, TRUE_REPORT);
    const revised = (inst: ChallengeInstance) => inst.validate().checks.find((c) => c.id === 'hypothesis_revised')?.passed;
    expect(revised(stubborn)).toBe(false);
    expect(revised(adaptive)).toBe(true);
  });

  it('handles a missing submission with low scores', () => {
    const v = newInstance().validate();
    expect(v.scores.taskCompletion).toBe(0);
    expect(v.metrics.submitted).toBe(false);
    expect(v.summary).toContain('No case report');
  });
});
