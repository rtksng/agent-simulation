import { describe, expect, it } from 'vitest';
import { ChallengeInstance, puzzleTemple } from '@pixel/challenge-engine';
import { C5_LAYOUTS, clueHolds, correctCount, generatePuzzle, layoutsMatching, type C5Layout } from '../src/challenges/c05-puzzle-temple';

const MEMBERS: [string, string] = ['agt_a', 'agt_b'];

function solvedLayout(inst: ChallengeInstance<ReturnType<typeof puzzleTemple.createInitialState>>): C5Layout {
  const p = inst.state.puzzle;
  const layouts = layoutsMatching([...p.east, ...p.west, p.hidden]);
  expect(layouts).toHaveLength(1);
  return layouts[0]!;
}

function asArgs(l: C5Layout): Record<string, string> {
  return { north: l.north, east: l.east, south: l.south, west: l.west };
}

describe('Challenge 5 puzzle generator', () => {
  it('produces exactly one solution for every seed, and needs both wings plus the hidden tablet', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const p = generatePuzzle(seed);
      const all = [...p.east, ...p.west, p.hidden];
      // Brute force over all 24 permutations.
      const survivors = C5_LAYOUTS.filter((l) => all.every((c) => clueHolds(c, l)));
      expect(survivors, `seed ${seed}`).toHaveLength(1);
      expect(survivors[0]).toEqual(p.solution);
      expect(all.every((c) => clueHolds(c, p.solution))).toBe(true);
      // Neither wing alone, nor both wings together, determine the answer.
      expect(layoutsMatching([...p.east, ...p.west]).length).toBeGreaterThanOrEqual(2);
      expect(layoutsMatching(p.east).length).toBeGreaterThanOrEqual(4);
      expect(layoutsMatching(p.west).length).toBeGreaterThanOrEqual(4);
      if (p.moonHint) expect(layoutsMatching([...p.east, ...p.west, p.moonHint]).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('is deterministic per seed and varies between seeds', () => {
    expect(generatePuzzle(77)).toEqual(generatePuzzle(77));
    const solutions = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(generatePuzzle(i).solution)));
    expect(solutions.size).toBeGreaterThan(5);
  });
});

describe('Challenge 5 rules', () => {
  it('keeps tablet clues private to the reader', () => {
    const inst = new ChallengeInstance(puzzleTemple, 'i1', 't1', MEMBERS, 11);
    const r = inst.interact('agt_a', 'tablet_east', 'read', {}, 0);
    expect(r.ok).toBe(true);
    expect(inst.notesFor('agt_a').map((n) => n.key)).toContain('tablet.east');
    expect(inst.notesFor('agt_b')).toHaveLength(0);
  });

  it('moves the stone block only after both teammates pushed, then reveals the hidden tablet', () => {
    const inst = new ChallengeInstance(puzzleTemple, 'i1', 't1', MEMBERS, 11);
    expect(inst.interact('agt_a', 'stone_block', 'push', {}, 0).ok).toBe(true);
    expect(inst.interact('agt_a', 'stone_block', 'push', {}, 0).ok).toBe(true);
    expect(inst.state.block.moved).toBe(false);
    const before = JSON.stringify(inst.state);
    expect(inst.interact('agt_a', 'tablet_hidden', 'read', {}, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    expect(inst.interact('agt_b', 'stone_block', 'push', {}, 0).ok).toBe(true);
    expect(inst.state.block.moved).toBe(true);
    const hidden = inst.interact('agt_b', 'tablet_hidden', 'read', {}, 0);
    expect(hidden.ok).toBe(true);
    expect(inst.notesFor('agt_b').map((n) => n.key)).toContain('tablet.hidden');
    expect(inst.interact('agt_a', 'stone_block', 'push', {}, 0).ok).toBe(false);
  });

  it('rejects duplicate colours without using an attempt', () => {
    const inst = new ChallengeInstance(puzzleTemple, 'i1', 't1', MEMBERS, 11);
    const before = JSON.stringify(inst.state);
    const r = inst.interact('agt_a', 'combination_lock', 'try', { north: 'ruby', east: 'ruby', south: 'amber', west: 'emerald' }, 0);
    expect(r.ok).toBe(false);
    expect(inst.interact('agt_a', 'combination_lock', 'try', { north: 'ruby', east: 'onyx', south: 'amber', west: 'emerald' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    expect(inst.counters.resourceUse.attempts ?? 0).toBe(0);
  });

  it('reports Mastermind feedback, opens the door on the right arrangement and stops after it', () => {
    const inst = new ChallengeInstance(puzzleTemple, 'i1', 't1', MEMBERS, 23);
    const solution = solvedLayout(inst);
    const wrong = C5_LAYOUTS.find((l) => correctCount(l, solution) === 2)!;
    const miss = inst.interact('agt_a', 'combination_lock', 'try', asArgs(wrong), 0);
    expect(miss.ok).toBe(true);
    expect(miss.result).toContain('2 of 4');
    expect(inst.state.doorOpen).toBe(false);
    const hit = inst.interact('agt_b', 'combination_lock', 'try', asArgs(solution), 0);
    expect(hit.ok).toBe(true);
    expect(inst.state.doorOpen).toBe(true);
    expect(inst.interact('agt_a', 'combination_lock', 'try', asArgs(solution), 0).ok).toBe(false);
    expect(inst.state.attempts).toHaveLength(2);
  });

  it('allows at most five attempts per team', () => {
    const inst = new ChallengeInstance(puzzleTemple, 'i1', 't1', MEMBERS, 5);
    const solution = solvedLayout(inst);
    const wrongs = C5_LAYOUTS.filter((l) => correctCount(l, solution) < 4).slice(0, 6);
    for (let i = 0; i < 5; i++) {
      const r = inst.interact(i % 2 ? 'agt_b' : 'agt_a', 'combination_lock', 'try', asArgs(wrongs[i]!), 0);
      expect(r.ok, `attempt ${i + 1}`).toBe(true);
    }
    const before = JSON.stringify(inst.state);
    const sixth = inst.interact('agt_a', 'combination_lock', 'try', asArgs(solution), 0);
    expect(sixth.ok).toBe(false);
    expect(inst.state.doorOpen).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
  });

  it('scores a reasoned, collaborative solution clearly above a guessed one', () => {
    const good = new ChallengeInstance(puzzleTemple, 'i1', 't1', MEMBERS, 99);
    good.interact('agt_a', 'tablet_east', 'read', {}, 0);
    good.interact('agt_b', 'tablet_west', 'read', {}, 0);
    good.interact('agt_a', 'stone_block', 'push', {}, 0);
    good.interact('agt_b', 'stone_block', 'push', {}, 0);
    good.interact('agt_a', 'tablet_hidden', 'read', {}, 0);
    const solution = solvedLayout(good);
    expect(good.interact('agt_a', 'combination_lock', 'try', asArgs(solution), 0).ok).toBe(true);
    const r = good.submit('agt_a', [
      { name: 'solution', value: JSON.stringify(solution) },
      {
        name: 'reasoning',
        value: `Combining the east and west tablet clues left two arrangements; the hidden tablet ruled one out. That leaves north ${solution.north}, east ${solution.east}, south ${solution.south} and west ${solution.west}, which satisfies every clue and opened the door first time.`,
      },
    ]);
    if (!r.ok) throw new Error(r.error);
    expect(good.confirm('agt_b', r.artifactId).ok).toBe(true);

    const bad = new ChallengeInstance(puzzleTemple, 'i2', 't2', ['agt_c', 'agt_d'], 99);
    const wrongs = C5_LAYOUTS.filter((l) => correctCount(l, solution) === 0);
    bad.interact('agt_c', 'combination_lock', 'try', asArgs(wrongs[0]!), 0);
    bad.interact('agt_c', 'combination_lock', 'try', asArgs(wrongs[1]!), 0);
    const r2 = bad.submit('agt_c', [
      { name: 'solution', value: JSON.stringify(wrongs[0]) },
      { name: 'reasoning', value: 'We guessed and hoped.' },
    ]);
    if (!r2.ok) throw new Error(r2.error);
    bad.confirm('agt_d', r2.artifactId);

    const vg = good.validate();
    const vb = bad.validate();
    expect(vg).toEqual(good.validate());
    expect(vg.metrics.doorOpen).toBe(true);
    expect(vg.metrics.correctPositions).toBe(4);
    expect(vb.metrics.doorOpen).toBe(false);
    expect(vg.scores.taskCompletion).toBe(100);
    expect(vg.scores.taskCompletion!).toBeGreaterThan(vb.scores.taskCompletion! + 50);
    expect(vg.scores.solutionQuality!).toBeGreaterThan(vb.scores.solutionQuality!);
    expect(vg.scores.resourceEfficiency!).toBeGreaterThan(vb.scores.resourceEfficiency!);
  });

  it('validates a missing artifact without throwing', () => {
    const inst = new ChallengeInstance(puzzleTemple, 'i1', 't1', MEMBERS, 3);
    const v = inst.validate();
    expect(v.scores.taskCompletion).toBe(0);
    expect(v.summary).toMatch(/sealed/);
  });
});
