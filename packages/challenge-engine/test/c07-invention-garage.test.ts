import { describe, expect, it } from 'vitest';
import { ChallengeInstance, inventionGarage } from '@pixel/challenge-engine';
import { buildDevice, C7_FUNCTIONS, joinProblem, type C7Join } from '../src/challenges/c07-invention-garage';

const MEMBERS: [string, string] = ['agt_a', 'agt_b'];
type Inst = ChallengeInstance<ReturnType<typeof inventionGarage.createInitialState>>;

function attach(inst: Inst, agent: string, partA: string, partB: string, method: string) {
  return inst.interact(agent, 'assembly_table', 'attach', { partA, partB, method }, 0);
}

function buildRainSpinner(inst: Inst) {
  expect(attach(inst, 'agt_a', 'wooden_spoon.handle', 'bicycle_wheel.hub', 'slot').ok).toBe(true);
  expect(attach(inst, 'agt_a', 'umbrella.shaft', 'bicycle_wheel.rim', 'string').ok).toBe(true);
  expect(attach(inst, 'agt_b', 'umbrella.canopy', 'tin_can.body', 'tape').ok).toBe(true);
  expect(attach(inst, 'agt_b', 'rubber_bands.band', 'bicycle_wheel.spokes', 'stretch').ok).toBe(true);
}

const join = (a: C7Join['a'], b: C7Join['b'], method: C7Join['method']): C7Join => ({ a, b, method, by: 'x' });

describe('Challenge 7 assembly rules', () => {
  it('applies deterministic join compatibility rules', () => {
    expect(joinProblem('rubber_bands.band', 'bicycle_wheel.spokes', 'tape')).toMatch(/rubber/);
    expect(joinProblem('bicycle_wheel.tyre', 'tin_can.body', 'tape')).toMatch(/rubber/);
    expect(joinProblem('umbrella.canopy', 'tin_can.lid', 'string')).toMatch(/tie/);
    expect(joinProblem('umbrella.canopy', 'bicycle_wheel.hub', 'slot')).toMatch(/rod/);
    expect(joinProblem('rubber_bands.band', 'tin_can.lid', 'stretch')).toMatch(/sharp/);
    expect(joinProblem('wooden_spoon.handle', 'bicycle_wheel.hub', 'slot')).toBeNull();
    expect(joinProblem('rubber_bands.band', 'wooden_spoon.handle', 'stretch')).toBeNull();
  });

  it('checks functions against the device deterministically', () => {
    const catapult = buildDevice([join('rubber_bands.band', 'wooden_spoon.handle', 'stretch')]);
    expect(C7_FUNCTIONS.launch.passes(catapult)).toBe(true);
    expect(C7_FUNCTIONS.spin.passes(catapult)).toBe(false);
    const axle = buildDevice([join('wooden_spoon.handle', 'bicycle_wheel.hub', 'slot')]);
    expect(C7_FUNCTIONS.spin.passes(axle)).toBe(true);
    expect(C7_FUNCTIONS.launch.passes(axle)).toBe(false);
    // Only the largest connected assembly counts as the device.
    const split = buildDevice([join('umbrella.canopy', 'tin_can.body', 'tape'), join('wooden_spoon.handle', 'bicycle_wheel.hub', 'slot'), join('rubber_bands.band', 'bicycle_wheel.spokes', 'stretch')]);
    expect([...split.items].sort()).toEqual(['bicycle_wheel', 'rubber_bands', 'wooden_spoon']);
    expect(C7_FUNCTIONS.collect_water.passes(split)).toBe(false);
  });
});

describe('Challenge 7 rules', () => {
  it('keeps inspections private to the inspector', () => {
    const inst = new ChallengeInstance(inventionGarage, 'i1', 't1', MEMBERS, 3);
    const r = inst.interact('agt_b', 'item_tin_can', 'inspect', {}, 0);
    expect(r.ok).toBe(true);
    expect(r.result).toContain('tin_can.lid');
    expect(inst.notesFor('agt_b').map((n) => n.key)).toEqual(['item.tin_can']);
    expect(inst.notesFor('agt_a')).toHaveLength(0);
  });

  it('rejects invalid assembly actions without changing state', () => {
    const inst = new ChallengeInstance(inventionGarage, 'i1', 't1', MEMBERS, 3);
    const before = JSON.stringify(inst.state);
    expect(attach(inst, 'agt_a', 'umbrella.canopy', 'glue.blob', 'tape').ok).toBe(false); // unknown part
    expect(attach(inst, 'agt_a', 'umbrella.canopy', 'umbrella.ribs', 'tape').ok).toBe(false); // same item
    expect(attach(inst, 'agt_a', 'umbrella.canopy', 'tin_can.body', 'glue').ok).toBe(false); // unknown method
    expect(inst.interact('agt_a', 'assembly_table', 'detach', { partA: 'umbrella.canopy', partB: 'tin_can.body' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'testing_station', 'test', { function: 'spin' }, 0).ok).toBe(false); // nothing assembled
    expect(inst.interact('agt_a', 'testing_station', 'test', { function: 'teleport' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    expect(attach(inst, 'agt_a', 'umbrella.canopy', 'tin_can.body', 'tape').ok).toBe(true);
    expect(attach(inst, 'agt_a', 'tin_can.body', 'umbrella.canopy', 'tape').ok).toBe(false); // already joined
  });

  it('reports an incompatible join as an in-world failure that changes nothing but the record', () => {
    const inst = new ChallengeInstance(inventionGarage, 'i1', 't1', MEMBERS, 3);
    const r = attach(inst, 'agt_a', 'rubber_bands.band', 'bicycle_wheel.spokes', 'tape');
    expect(r.ok).toBe(true);
    expect(r.result).toMatch(/fails/);
    expect(inst.state.joins).toHaveLength(0);
    expect(inst.state.failedJoins).toHaveLength(1);
    expect(inst.counters.insights).toBe(1);
    // A socket holds only one rod.
    expect(attach(inst, 'agt_a', 'wooden_spoon.handle', 'bicycle_wheel.hub', 'slot').ok).toBe(true);
    expect(attach(inst, 'agt_a', 'umbrella.shaft', 'bicycle_wheel.hub', 'slot').result).toMatch(/already used/);
    expect(inst.state.joins).toHaveLength(1);
  });

  it('allows at most four station tests per team', () => {
    const inst = new ChallengeInstance(inventionGarage, 'i1', 't1', MEMBERS, 3);
    attach(inst, 'agt_a', 'wooden_spoon.handle', 'bicycle_wheel.hub', 'slot');
    const fns = ['spin', 'launch', 'chime', 'carry'];
    fns.forEach((fn, i) => expect(inst.interact(i % 2 ? 'agt_b' : 'agt_a', 'testing_station', 'test', { function: fn }, 0).ok).toBe(true));
    expect(inst.state.tests.map((t) => t.passed)).toEqual([true, false, false, false]);
    const before = JSON.stringify(inst.state);
    expect(inst.interact('agt_a', 'testing_station', 'test', { function: 'spin' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
  });

  it('scores a complete, tested invention clearly above a partial one with untested claims', () => {
    const good = new ChallengeInstance(inventionGarage, 'i1', 't1', MEMBERS, 3);
    good.interact('agt_a', 'item_bicycle_wheel', 'inspect', {}, 0);
    good.interact('agt_b', 'item_umbrella', 'inspect', {}, 0);
    good.interact('agt_a', 'drawing_board', 'sketch', { concept: 'A wind spinner: bicycle wheel on a wooden spoon axle, umbrella funnel into the tin can, rubber band chime.' }, 0);
    buildRainSpinner(good);
    expect(good.interact('agt_a', 'testing_station', 'test', { function: 'spin' }, 0).result).toMatch(/^PASS/);
    expect(good.interact('agt_b', 'testing_station', 'test', { function: 'collect_water' }, 0).result).toMatch(/^PASS/);
    const r = good.submit('agt_a', [
      { name: 'productName', value: 'Rain-Song Spinner' },
      { name: 'purpose', value: 'A garden rain gauge that spins in the wind and collects rainwater for measuring rainfall.' },
      { name: 'targetUser', value: 'School weather clubs' },
      {
        name: 'components',
        value: JSON.stringify([
          { item: 'wooden_spoon', part: 'handle', role: 'axle through the hub' },
          { item: 'bicycle_wheel', part: 'hub', role: 'spinning bearing' },
          { item: 'bicycle_wheel', part: 'spokes', role: 'chime bars' },
          { item: 'umbrella', part: 'canopy', role: 'rain funnel' },
          { item: 'tin can', part: 'body', role: 'rain gauge cup' },
          { item: 'rubber bands', part: 'band', role: 'chime striker' },
          { item: 'string', part: 'length', role: 'ties the mast' },
        ]),
      },
      { name: 'assemblySteps', value: JSON.stringify(['Slot the spoon handle into the hub', 'Tie the umbrella shaft to the rim', 'Tape the canopy to the can', 'Stretch a band across the spokes']) },
      { name: 'functionsTested', value: JSON.stringify(['spin', 'collect_water']) },
      { name: 'safetyNotes', value: 'Tape the sharp lid edge, keep fingers away from turning spokes, protect eyes in case a band snaps and cap the rib tips.' },
    ]);
    if (!r.ok) throw new Error(r.error);
    expect(good.confirm('agt_b', r.artifactId).ok).toBe(true);

    const bad = new ChallengeInstance(inventionGarage, 'i2', 't2', ['agt_c', 'agt_d'], 3);
    attach(bad, 'agt_c', 'wooden_spoon.handle', 'bicycle_wheel.hub', 'slot');
    const r2 = bad.submit('agt_c', [
      { name: 'productName', value: 'Thing' },
      { name: 'purpose', value: 'It does many things for everyone.' },
      { name: 'targetUser', value: 'Everyone' },
      { name: 'components', value: JSON.stringify([{ item: 'wheel', part: 'hub', role: 'spin' }, { item: 'glue', part: 'tube', role: 'holds it' }]) },
      { name: 'assemblySteps', value: JSON.stringify(['Glue it']) },
      { name: 'functionsTested', value: JSON.stringify(['launch', 'keep_dry']) },
      { name: 'safetyNotes', value: 'Be careful.' },
    ]);
    if (!r2.ok) throw new Error(r2.error);
    bad.confirm('agt_d', r2.artifactId);

    const vg = good.validate();
    const vb = bad.validate();
    expect(vg).toEqual(good.validate());
    expect(vg.metrics.deviceItems).toBe(5);
    expect(vg.metrics.functionsPassing).toBe(2);
    expect(vg.scores.taskCompletion).toBe(100);
    expect(vg.scores.solutionQuality).toBe(100);
    expect(vb.metrics.functionsPassing).toBe(0);
    expect(vg.scores.taskCompletion!).toBeGreaterThan(vb.scores.taskCompletion! + 60);
    expect(vg.scores.solutionQuality!).toBeGreaterThan(vb.scores.solutionQuality!);
    expect(vg.scores.collaboration!).toBeGreaterThan(vb.scores.collaboration!);
  });

  it('credits a redesign after a failed test only when a later test passes', () => {
    const inst = new ChallengeInstance(inventionGarage, 'i1', 't1', MEMBERS, 3);
    attach(inst, 'agt_a', 'umbrella.canopy', 'tin_can.body', 'tape');
    expect(inst.interact('agt_a', 'testing_station', 'test', { function: 'spin' }, 0).result).toMatch(/^FAIL/);
    const adapted = () => inst.validate().checks.find((c) => c.id === 'redesign_after_failure')!.passed;
    expect(adapted()).toBe(false);
    attach(inst, 'agt_b', 'wooden_spoon.handle', 'tin_can.body', 'slot');
    attach(inst, 'agt_b', 'umbrella.shaft', 'bicycle_wheel.hub', 'slot');
    expect(adapted()).toBe(false);
    expect(inst.interact('agt_b', 'testing_station', 'test', { function: 'spin' }, 0).result).toMatch(/^PASS/);
    expect(adapted()).toBe(true);
  });

  it('validates a missing artifact without throwing', () => {
    const v = new ChallengeInstance(inventionGarage, 'i1', 't1', MEMBERS, 3).validate();
    expect(v.scores.taskCompletion).toBe(0);
    expect(v.metrics.deviceItems).toBe(0);
  });
});
