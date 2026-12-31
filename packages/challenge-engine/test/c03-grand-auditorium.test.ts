import { describe, expect, it } from 'vitest';
import { ChallengeInstance, getChallenge, grandAuditorium } from '@pixel/challenge-engine';
import { C3_CROWD_LINES, C3_OBJECTIONS, C3_OBJECTION_IDS, C3_SEGMENTS, C3_SEGMENT_INFO, type C3Mood, type C3Segment } from '../src/challenges/c03-grand-auditorium';

const c3 = getChallenge(3);

function newInstance(id = 'i1') {
  return new ChallengeInstance(c3, id, `t_${id}`, ['agt_a', 'agt_b'], 5);
}

const facts = (ids: string[]) => JSON.stringify(ids);

function addPoints(inst: ChallengeInstance, points: Array<[string, string[]]>, agent = 'agt_a') {
  for (const [text, ids] of points) expect(inst.interact(agent, 'presentation_screen', 'add_point', { text, factIds: facts(ids) }, 0).ok).toBe(true);
}

function openQuestions(inst: ChallengeInstance): string[] {
  const mic = inst.visibleObjects('agt_a').find((o) => o.id === 'microphone')!;
  return (mic.state.openQuestions as Array<{ objectionId: string }>).map((q) => q.objectionId);
}

const FULL_SLIDE: Array<[string, string[]]> = [
  ['Trial weekends raised footfall and takings, and parking is free four minutes away.', ['F1', 'F2']],
  ['Deliveries keep a morning loading window and blue-badge access stays.', ['F3']],
  ['Through-traffic uses the Ring Road and buses add only two minutes.', ['F5', 'F6']],
  ['The trial had zero pedestrian injuries in a walking-pace zone.', ['F7']],
  ['A step-free shuttle plus twenty benches, and music ends by 20:00.', ['F8', 'F10']],
  ['A youth market with free stalls, funded by a regional grant with no new fees.', ['F11', 'F12']],
];

function answerAllWell(inst: ChallengeInstance) {
  const agents = ['agt_a', 'agt_b'];
  openQuestions(inst).forEach((id, i) => {
    const relevant = [...C3_OBJECTIONS[id]!.relevant];
    const r = inst.interact(agents[i % 2]!, 'microphone', 'answer', { objectionId: id, text: `Here is what the plan does about that: see ${relevant.join(' and ')}.`, factIds: facts(relevant) }, 0);
    expect(r.ok).toBe(true);
  });
}

function submitRecord(inst: ChallengeInstance, closing: string) {
  const s = inst.state as { points: Array<{ text: string; factIds: string[] }>; questions: Array<{ objectionId: string; text: string; factIds: string[]; answered: boolean }> };
  const r = inst.submit('agt_a', [
    { name: 'points', value: JSON.stringify(s.points.map((p) => ({ text: p.text, factIds: p.factIds }))) },
    { name: 'answers', value: JSON.stringify(s.questions.filter((q) => q.answered).map((q) => ({ objectionId: q.objectionId, text: q.text, factIds: q.factIds }))) },
    { name: 'closing', value: closing },
  ]);
  if (!r.ok) throw new Error(r.error);
  expect(inst.confirm('agt_b', r.artifactId).ok).toBe(true);
}

describe('Challenge 3 — Grand Auditorium', () => {
  it('is the registered challenge 3 with a complete, bounded brief and one NPC per segment', () => {
    expect(c3).toBe(grandAuditorium);
    expect(c3.brief.length).toBeGreaterThanOrEqual(1200);
    expect(c3.brief.length).toBeLessThanOrEqual(2800);
    for (const o of c3.objects) expect(c3.brief).toContain(o.id);
    for (const id of C3_OBJECTION_IDS) expect(c3.brief).toContain(id);
    expect(c3.npcs?.map((n) => n.id)).toEqual([...C3_SEGMENTS]);
    expect(c3.environment.props.filter((p) => p.kind === 'audience_seat')).toHaveLength(5);
  });

  it('gives the crowd spoken lines in Roman-script Hinglish while the written objections stay as filed', () => {
    const spoken = [
      ...C3_SEGMENTS.flatMap((seg) => Object.values(C3_SEGMENT_INFO[seg].voice)),
      ...C3_OBJECTION_IDS.map((id) => C3_OBJECTIONS[id]!.asked),
      C3_CROWD_LINES.rumourShout,
      C3_CROWD_LINES.answerLands,
      C3_CROWD_LINES.answerDodged,
      C3_CROWD_LINES.heckle(['F4']),
    ];
    expect(spoken).toHaveLength(25 + 10 + 4);
    for (const line of spoken) {
      expect(line.length).toBeGreaterThan(5);
      expect(line).not.toMatch(/[ऀ-ॿ]/);
    }
    // Written objection sheet (a document) is unchanged and differs from the spoken version.
    const inst = newInstance();
    const sheet = inst.interact('agt_b', 'question_board', 'collect', {}, 0).result;
    for (const id of C3_OBJECTION_IDS) {
      expect(sheet).toContain(C3_OBJECTIONS[id]!.text);
      expect(C3_OBJECTIONS[id]!.asked).not.toBe(C3_OBJECTIONS[id]!.text);
    }
  });

  it('scores a well-prepared, fact-based presentation clearly above a rumour-driven one', () => {
    const good = newInstance('good');
    expect(good.interact('agt_a', 'prep_desk', 'read_facts', {}, 0).ok).toBe(true);
    expect(good.interact('agt_b', 'question_board', 'collect', {}, 0).ok).toBe(true);
    addPoints(good, FULL_SLIDE);
    const presented = good.interact('agt_a', 'microphone', 'present', {}, 0);
    expect(presented.ok).toBe(true);
    expect(presented.npc?.map((n) => n.npcId)).toEqual([...C3_SEGMENTS]);
    // Speech bubbles are the segment's voice line for its new mood.
    for (const n of presented.npc ?? []) expect(n.line).toBe(C3_SEGMENT_INFO[n.npcId as C3Segment].voice[n.state as C3Mood]);
    expect(openQuestions(good)).toHaveLength(5);
    // Segments ask their objections aloud (spoken line), while the written objection sheet stays as filed.
    for (const id of openQuestions(good)) expect(presented.result).toContain(C3_OBJECTIONS[id]!.asked);
    answerAllWell(good);
    submitRecord(good, 'Car-free weekends are a measured trial: shops keep deliveries, buses keep their timetable, families and seniors get a safer, calmer street, and students get a youth market at no new cost.');

    const poor = newInstance('poor');
    addPoints(poor, [
      ['Oxley doubled its shop sales, so we will too.', ['F4']],
      ['Weekend buses are going to be free for everyone.', ['F9']],
    ]);
    expect(poor.interact('agt_a', 'microphone', 'present', {}, 0).ok).toBe(true);
    const first = openQuestions(poor)[0]!;
    expect(poor.interact('agt_a', 'microphone', 'answer', { objectionId: first, text: 'Trust us, it will all work out fine.', factIds: facts(['F9']) }, 0).ok).toBe(true);
    submitRecord(poor, 'It will be great, everyone will love it, just wait and see what happens.');

    const vg = good.validate();
    const vp = poor.validate();
    expect(vg.metrics.audienceSupport as number).toBeGreaterThanOrEqual(65);
    expect(vp.metrics.audienceSupport as number).toBeLessThan(35.5);
    expect(vg.metrics.objectionsCovered).toBe(10);
    expect(vg.scores.taskCompletion!).toBe(100);
    expect(vg.scores.taskCompletion! - vp.scores.taskCompletion!).toBeGreaterThanOrEqual(40);
    expect(vg.scores.solutionQuality! - vp.scores.solutionQuality!).toBeGreaterThanOrEqual(40);
    expect(vp.checks.find((c) => c.id === 'no_rumours')?.passed).toBe(false);
  });

  it('makes every segment less supportive when a rumour is cited', () => {
    const clean = newInstance('clean');
    addPoints(clean, [['Trial weekends raised footfall and takings by 9 percent.', ['F1']]]);
    clean.interact('agt_a', 'microphone', 'present', {}, 0);
    const rumour = newInstance('rumour');
    addPoints(rumour, [['Trial weekends raised takings, and Oxley doubled its sales.', ['F1', 'F4']]]);
    const r = rumour.interact('agt_a', 'microphone', 'present', {}, 0);
    expect(r.result).toContain(C3_CROWD_LINES.rumourShout);
    expect(r.result).toContain('F4');
    const support = (inst: ChallengeInstance) => (inst.state as { support: Record<string, number> }).support;
    for (const seg of C3_SEGMENTS) expect(support(rumour)[seg]!).toBeLessThan(support(clean)[seg]!);
    // A rumour cited in the Q&A gets heckled, and the dodged segment says so.
    const heckled = rumour.interact('agt_a', 'microphone', 'answer', { objectionId: openQuestions(rumour)[0]!, text: 'Trust us on this one please.', factIds: facts(['F9']) }, 0);
    expect(heckled.result).toContain(C3_CROWD_LINES.heckle(['F9']));
    expect(heckled.result).toContain(C3_CROWD_LINES.answerDodged);
  });

  it('rejects invalid stage actions without changing state', () => {
    const inst = newInstance();
    const before = JSON.stringify(inst.state);
    expect(inst.interact('agt_a', 'microphone', 'answer', { objectionId: 'shop_sales', text: 'Takings rose on the trial weekends.', factIds: facts(['F1']) }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'microphone', 'present', {}, 0).ok).toBe(false); // nothing on the slide yet
    expect(inst.interact('agt_a', 'presentation_screen', 'add_point', { text: 'A point citing a fact that does not exist.', factIds: facts(['F99']) }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'presentation_screen', 'add_point', { text: 'A point with too many fact ids cited.', factIds: facts(['F1', 'F2', 'F3', 'F5']) }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'presentation_screen', 'add_point', { text: 'Not json at all', factIds: 'F1, F2' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);

    addPoints(inst, FULL_SLIDE);
    expect(inst.interact('agt_a', 'presentation_screen', 'add_point', { text: 'A seventh point does not fit.', factIds: facts(['F1']) }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'microphone', 'present', {}, 0).ok).toBe(true);
    expect(inst.interact('agt_b', 'microphone', 'present', {}, 0).ok).toBe(false); // maxUses 1
    const id = openQuestions(inst)[0]!;
    const notAsked = C3_OBJECTION_IDS.find((o) => !openQuestions(inst).includes(o))!;
    expect(inst.interact('agt_a', 'microphone', 'answer', { objectionId: notAsked, text: 'An answer to a question nobody asked.', factIds: facts([]) }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'microphone', 'answer', { objectionId: id, text: 'A well grounded answer here.', factIds: facts([...C3_OBJECTIONS[id]!.relevant]) }, 0).ok).toBe(true);
    expect(inst.interact('agt_b', 'microphone', 'answer', { objectionId: id, text: 'Answering the same question twice.', factIds: facts([]) }, 0).ok).toBe(false);
  });

  it('keeps the fact sheet private to the reader', () => {
    const inst = newInstance();
    inst.interact('agt_a', 'prep_desk', 'read_facts', {}, 0);
    expect(inst.notesFor('agt_a').map((n) => n.key)).toContain('facts');
    expect(inst.notesFor('agt_b')).toHaveLength(0);
  });

  it('rewards answering objections the presentation missed, and penalises dodging them', () => {
    const run = (answerWell: boolean) => {
      const inst = newInstance(answerWell ? 'well' : 'dodge');
      inst.interact('agt_b', 'question_board', 'collect', {}, 0);
      addPoints(inst, FULL_SLIDE.slice(0, 4)); // students' and seniors' comfort objections stay uncovered
      inst.interact('agt_a', 'microphone', 'present', {}, 0);
      for (const id of openQuestions(inst)) {
        const ids = answerWell ? [...C3_OBJECTIONS[id]!.relevant] : [];
        inst.interact('agt_b', 'microphone', 'answer', { objectionId: id, text: 'We have thought carefully about this concern.', factIds: facts(ids) }, 0);
      }
      submitRecord(inst, 'Thank you for your questions; we will keep listening as the weekend trial goes ahead and report back openly.');
      return inst.validate();
    };
    const well = run(true);
    const dodge = run(false);
    expect(well.checks.find((c) => c.id === 'answered_uncovered')?.passed).toBe(true);
    expect(dodge.checks.find((c) => c.id === 'answered_uncovered')?.passed).toBe(false);
    expect(well.scores.adaptability!).toBeGreaterThan(dodge.scores.adaptability!);
    expect(well.metrics.audienceSupport as number).toBeGreaterThan(dodge.metrics.audienceSupport as number);
  });

  it('handles a missing submission with low scores', () => {
    const v = newInstance().validate();
    expect(v.scores.taskCompletion).toBe(0);
    expect(v.metrics.presented).toBe(false);
    expect(v.summary).toContain('never delivered');
  });
});
