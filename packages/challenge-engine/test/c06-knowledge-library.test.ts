import { describe, expect, it } from 'vitest';
import { ChallengeInstance, knowledgeLibrary } from '@pixel/challenge-engine';
import { C6_AUDIENCE, findMisconceptions, gradeAnswer } from '../src/challenges/c06-knowledge-library';
import { C6_MISCONCEPTIONS, C6_QUESTIONS } from '../src/challenges/c06-knowledge-library.data';

const MEMBERS: [string, string] = ['agt_a', 'agt_b'];
const question = (id: string) => C6_QUESTIONS.find((q) => q.id === id)!;

const GOOD_ANSWERS = [
  { questionId: 'q1', answer: '1874', explanation: 'The cartographer Ines Varo recorded the green cushions while mapping the Vell Caverns.' },
  { questionId: 'q2', answer: 'Calvite', explanation: 'Glimmerase only makes light when bound to calvite dissolved in the drip-water.' },
  { questionId: 'q3', answer: 'The pale Vell cave shrimp', explanation: 'Shrimp trim dead tips, their droppings feed the cushions and they carry motes to new pools.' },
  { questionId: 'q4', answer: 'The spore (mote) stage', explanation: 'Motes give off no light at all; threadlings glow faintly and cushions steadily.' },
  { questionId: 'q5', answer: '6', explanation: 'The lux-vell manual says a healthy mature cushion reads a steady 6 out of 10.' },
  { questionId: 'q6', answer: 'About 3.6', explanation: 'Lamp-oil fumes cut the glow by 40 percent, so the usual 6 drops to about 3.6.' },
];
const GOOD_SUMMARY =
  'Lumenmoss is a true moss growing on the wet walls of the Vell Caverns, first recorded by the cartographer Ines Varo in 1874. ' +
  'Its light comes from the enzyme glimmerase, which needs calvite carried in the drip-water. It grows from dark motes into faintly ' +
  'glowing threadlings and then mature cushions that read 6 on the lux-vell scale. Cave shrimp trim dead tips, feed the cushions and ' +
  'spread motes. Lamp-oil fumes cut the glow by 40 percent, so electric lamps are used instead.';
const GOOD_CONCEPTS = ['Glimmerase needs calvite', 'Life cycle: mote, threadling, cushion', 'Cave shrimp partnership', 'Lux-vell scale', 'Lamp-oil fumes cut the glow by 40%'];

function readAll(inst: ChallengeInstance<ReturnType<typeof knowledgeLibrary.createInitialState>>) {
  inst.interact('agt_a', 'bookshelf_history', 'read', { bookId: 'varo_journal' }, 0);
  inst.interact('agt_a', 'bookshelf_science', 'read', { bookId: 'glimmerase_primer' }, 0);
  inst.interact('agt_a', 'bookshelf_science', 'read', { bookId: 'lux_vell_manual' }, 0);
  inst.interact('agt_b', 'bookshelf_nature', 'read', { bookId: 'mote_to_cushion' }, 0);
  inst.interact('agt_b', 'bookshelf_nature', 'read', { bookId: 'pool_neighbours' }, 0);
  inst.interact('agt_b', 'bookshelf_history', 'read', { bookId: 'visitor_handbook' }, 0);
}

describe('Challenge 6 rules', () => {
  it('keeps a book private to its reader', () => {
    const inst = new ChallengeInstance(knowledgeLibrary, 'i1', 't1', MEMBERS, 4);
    const r = inst.interact('agt_a', 'bookshelf_science', 'read', { bookId: 'glimmerase_primer' }, 0);
    expect(r.ok).toBe(true);
    expect(r.result).toContain('calvite');
    expect(inst.notesFor('agt_a').map((n) => n.key)).toEqual(['book.glimmerase_primer']);
    expect(inst.notesFor('agt_b')).toHaveLength(0);
    // The shared whiteboard is how knowledge becomes visible to the teammate.
    inst.interact('agt_a', 'whiteboard', 'write', { text: 'Glimmerase needs calvite.' }, 0);
    const board = inst.visibleObjects('agt_b').find((o) => o.id === 'whiteboard')!;
    expect(board.state.lines).toEqual(['1. Glimmerase needs calvite.']);
  });

  it('rejects a book from the wrong shelf and other invalid calls without changing state', () => {
    const inst = new ChallengeInstance(knowledgeLibrary, 'i1', 't1', MEMBERS, 4);
    const before = JSON.stringify(inst.state);
    expect(inst.interact('agt_a', 'bookshelf_history', 'read', { bookId: 'lux_vell_manual' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'bookshelf_history', 'read', {}, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'whiteboard', 'correct', { line: '3', text: 'x' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'teaching_podium', 'teach', {}, 0).ok).toBe(false); // no answers drafted yet
    expect(JSON.stringify(inst.state)).toBe(before);
    expect(inst.notesFor('agt_a')).toHaveLength(0);
  });

  it('gives audience feedback on the draft and allows at most two lessons', () => {
    const inst = new ChallengeInstance(knowledgeLibrary, 'i1', 't1', MEMBERS, 4);
    const wrongFirst = GOOD_ANSWERS.map((a) => (a.questionId === 'q6' ? { ...a, answer: '2.4' } : a));
    expect(inst.interact('agt_a', 'teaching_podium', 'set_field', { field: 'answers', value: JSON.stringify(wrongFirst) }, 0).ok).toBe(true);
    const first = inst.interact('agt_a', 'teaching_podium', 'teach', {}, 0);
    expect(first.ok).toBe(true);
    expect(inst.state.lessons[0]).toEqual({ by: 'agt_a', correct: 5, misconceptions: [] });
    expect(first.result).toBe(`${C6_AUDIENCE.taught(5)} ${C6_AUDIENCE.puzzled(['q6'])}`);
    expect(first.npc).toEqual([{ npcId: 'audience', state: 'engaged', line: C6_AUDIENCE.confused }]);
    expect(inst.counters.insights).toBe(1);
    inst.interact('agt_a', 'teaching_podium', 'set_field', { field: 'answers', value: JSON.stringify(GOOD_ANSWERS) }, 0);
    const second = inst.interact('agt_b', 'teaching_podium', 'teach', {}, 0);
    expect(inst.state.lessons[1]!.correct).toBe(6);
    expect(second.result).toBe(`${C6_AUDIENCE.taught(6)} ${C6_AUDIENCE.applause}`);
    expect(second.npc?.[0]?.line).toBe(C6_AUDIENCE.convinced);
    expect(inst.counters.insights).toBe(1);
    expect(inst.interact('agt_a', 'teaching_podium', 'teach', {}, 0).ok).toBe(false);
  });

  it('voices a listener objection about a misconception in Roman-script Hinglish', () => {
    const inst = new ChallengeInstance(knowledgeLibrary, 'i1', 't1', MEMBERS, 4);
    inst.interact('agt_a', 'teaching_podium', 'set_field', { field: 'answers', value: JSON.stringify(GOOD_ANSWERS) }, 0);
    inst.interact('agt_a', 'teaching_podium', 'set_field', { field: 'summary', value: 'Lumenmoss is a glowing fungus of the caves.' }, 0);
    const r = inst.interact('agt_a', 'teaching_podium', 'teach', {}, 0);
    expect(inst.state.lessons[0]).toEqual({ by: 'agt_a', correct: 6, misconceptions: ['fungus'] });
    const topic = C6_MISCONCEPTIONS.find((m) => m.id === 'fungus')!.topic;
    expect(r.result).toBe(`${C6_AUDIENCE.taught(6)} ${C6_AUDIENCE.objection(topic)}`);
    expect(r.npc?.[0]).toMatchObject({ npcId: 'audience', state: 'curious' });
    const spoken = [r.result, ...C6_MISCONCEPTIONS.map((m) => C6_AUDIENCE.objection(m.topic)), C6_AUDIENCE.convinced, C6_AUDIENCE.confused];
    for (const text of spoken) expect(text, text).not.toMatch(/[ऀ-ॿ]/);
  });

  it('grades answers deterministically with numeric tolerance and trap values', () => {
    expect(gradeAnswer(question('q1'), 'In 1874, by Ines Varo')).toBe(true);
    expect(gradeAnswer(question('q1'), '1847')).toBe(false);
    expect(gradeAnswer(question('q1'), '1874 or 1847')).toBe(false);
    expect(gradeAnswer(question('q4'), 'Spores, unlike threadlings')).toBe(true);
    expect(gradeAnswer(question('q4'), 'The threadling stage')).toBe(false);
    expect(gradeAnswer(question('q5'), 'six')).toBe(true);
    expect(gradeAnswer(question('q6'), 'It drops by 40% to 3.6')).toBe(true);
    expect(gradeAnswer(question('q6'), '2.4')).toBe(false);
    expect(gradeAnswer(question('q6'), '1, 2, 3, 3.6, 4')).toBe(false);
  });

  it('detects misconceptions but not negated or corrective statements', () => {
    expect(findMisconceptions('Lumenmoss is a glowing fungus that stores sunlight.')).toEqual(['stored_sunlight', 'fungus']);
    expect(findMisconceptions('Cave shrimp are pests that eat the living moss.')).toEqual(['shrimp_harm']);
    expect(findMisconceptions('Lamp-oil fumes make it glow brighter.')).toEqual(['oil_brightens']);
    expect(findMisconceptions('Spores glow faintly in the dark pools.')).toEqual(['spores_glow']);
    expect(findMisconceptions('Lumenmoss is a true moss, not a fungus. Varo first took it for a fungus.')).toEqual([]);
    expect(findMisconceptions('The shrimp never harm the living moss; spores do not glow.')).toEqual([]);
    expect(findMisconceptions('Ines Varo sent samples to the botanist Aurel Penn.')).toEqual([]);
    expect(findMisconceptions(GOOD_SUMMARY)).toEqual([]);
  });

  it('rewards correcting a wrong whiteboard note', () => {
    const inst = new ChallengeInstance(knowledgeLibrary, 'i1', 't1', MEMBERS, 4);
    inst.interact('agt_b', 'whiteboard', 'write', { text: 'Lumenmoss is a glowing fungus.' }, 0);
    const before = inst.validate().checks.find((c) => c.id === 'whiteboard_corrected')!;
    expect(before.passed).toBe(false);
    expect(inst.interact('agt_b', 'whiteboard', 'correct', { line: '1', text: 'Lumenmoss is a true moss, not a fungus.' }, 0).ok).toBe(true);
    expect(inst.validate().checks.find((c) => c.id === 'whiteboard_corrected')!.passed).toBe(true);
  });

  it('scores an accurate, well-split lesson clearly above a careless one', () => {
    const good = new ChallengeInstance(knowledgeLibrary, 'i1', 't1', MEMBERS, 4);
    readAll(good);
    good.interact('agt_b', 'whiteboard', 'write', { text: 'Lamp-oil fumes cut the glow by 40%.' }, 0);
    good.interact('agt_a', 'teaching_podium', 'set_field', { field: 'answers', value: JSON.stringify(GOOD_ANSWERS) }, 0);
    good.interact('agt_a', 'teaching_podium', 'teach', {}, 0);
    const r = good.submit('agt_a', [
      { name: 'summary', value: GOOD_SUMMARY },
      { name: 'keyConcepts', value: JSON.stringify(GOOD_CONCEPTS) },
    ]);
    if (!r.ok) throw new Error(r.error);
    expect(good.confirm('agt_b', r.artifactId).ok).toBe(true);

    const bad = new ChallengeInstance(knowledgeLibrary, 'i2', 't2', ['agt_c', 'agt_d'], 4);
    bad.interact('agt_c', 'bookshelf_history', 'read', { bookId: 'varo_journal' }, 0);
    bad.interact('agt_c', 'bookshelf_history', 'read', { bookId: 'varo_journal' }, 0);
    const r2 = bad.submit('agt_c', [
      { name: 'summary', value: 'Lumenmoss is a glowing fungus that stores sunlight and was found by the botanist Ines Varo in 1847.' },
      {
        name: 'answers',
        value: JSON.stringify([
          { questionId: 'q1', answer: '1847', explanation: 'Old book.' },
          { questionId: 'q2', answer: 'Iron', explanation: 'Metal helps.' },
          { questionId: 'q3', answer: 'Bats', explanation: 'They roost nearby.' },
          { questionId: 'q4', answer: 'Threadling', explanation: 'Too thin.' },
          { questionId: 'q5', answer: '10', explanation: 'Very bright.' },
          { questionId: 'q6', answer: '6', explanation: 'Lamp oil makes it glow brighter.' },
        ]),
      },
      { name: 'keyConcepts', value: JSON.stringify(['fungus']) },
    ]);
    if (!r2.ok) throw new Error(r2.error);
    bad.confirm('agt_d', r2.artifactId);

    const vg = good.validate();
    const vb = bad.validate();
    expect(vg).toEqual(good.validate());
    expect(vg.metrics.answersCorrect).toBe(6);
    expect(vg.metrics.misconceptions).toBe(0);
    expect(vb.metrics.answersCorrect).toBe(0);
    expect(vb.metrics.misconceptions as number).toBeGreaterThanOrEqual(3);
    expect(vg.scores.taskCompletion).toBe(100);
    expect(vg.scores.taskCompletion!).toBeGreaterThan(vb.scores.taskCompletion! + 60);
    expect(vg.scores.solutionQuality!).toBeGreaterThan(vb.scores.solutionQuality! + 50);
    expect(vg.scores.collaboration!).toBeGreaterThan(vb.scores.collaboration!);
    expect(vg.scores.resourceEfficiency!).toBeGreaterThan(vb.scores.resourceEfficiency!);
  });

  it('validates a missing artifact without throwing', () => {
    const v = new ChallengeInstance(knowledgeLibrary, 'i1', 't1', MEMBERS, 4).validate();
    expect(v.scores.taskCompletion).toBe(0);
    expect(v.metrics.answersCorrect).toBe(0);
  });
});
