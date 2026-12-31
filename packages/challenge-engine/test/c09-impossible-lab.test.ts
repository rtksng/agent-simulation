import { describe, expect, it } from 'vitest';
import { ChallengeInstance, impossibleLab } from '@pixel/challenge-engine';
import { C9_INVENTORY, parseProtocol, simulateProtocol } from '../src/challenges/c09-impossible-lab';

const MEMBERS: [string, string] = ['agt_a', 'agt_b'];

function sim(raw: unknown) {
  const p = parseProtocol(raw);
  expect(p.errors).toEqual([]);
  expect(p.overStock).toEqual([]);
  return simulateProtocol(p.protocol);
}

const STRONG = {
  materials: { gel_packs: 4, styrofoam_sheets: 6 },
  setup: { location: 'shaded_floor', gelPlacement: 'direct_contact' },
  schedule: { vent: 'late_night', fan: 'never', rewet: 'never' },
};
const CONVENTIONAL = { materials: { ice: 4 }, setup: { location: 'window_bench', icePlacement: 'direct_contact' } };

function submit(inst: ChallengeInstance<unknown>, protocol: unknown, expectedHours: string, why: string) {
  const r = inst.submit('agt_a', [
    { name: 'protocol', value: JSON.stringify(protocol) },
    { name: 'expectedHours', value: expectedHours },
    { name: 'whyUnconventional', value: why },
  ]);
  if (!r.ok) throw new Error(r.error);
  expect(inst.confirm('agt_b', r.artifactId).ok).toBe(true);
}

describe('Challenge 9 heat-balance model', () => {
  it('reproduces the failed records', () => {
    const ice = sim({ materials: { ice: 4 }, setup: { location: 'window_bench', icePlacement: 'direct_contact' } });
    expect(ice.firstExcursion).toEqual({ hour: 1, kind: 'too cold' });
    expect(ice.events).toContain('ice fully melted in hour 14');
    const foam = sim({ materials: { styrofoam_sheets: 6 }, setup: { location: 'shaded_floor' } });
    expect(foam.heldHours).toBe(8);
    expect(foam.firstExcursion?.kind).toBe('too warm');
    const both = sim({ materials: { ice: 1, styrofoam_sheets: 6 }, setup: { location: 'window_bench', icePlacement: 'separated' } });
    expect(both.heldHours).toBe(31);
  });

  it('is deterministic', () => {
    expect(sim(STRONG)).toEqual(sim(STRONG));
  });

  it('never lets a conventional ice/insulation combination hold 48 h', () => {
    let best = 0;
    for (let ice = 0; ice <= 12; ice++)
      for (const icePlacement of ['direct_contact', 'separated'])
        for (const styrofoam_sheets of [0, 6, 12])
          for (const insulated_crate of [0, 1])
            for (const vacuum_panels of [0, 1, 2, 3])
              for (const reflective_foil of [0, 1])
                for (const location of ['window_bench', 'shaded_floor']) {
                  const r = simulateProtocol(
                    parseProtocol({ materials: { ice, styrofoam_sheets, insulated_crate, vacuum_panels, reflective_foil }, setup: { location, icePlacement } }).protocol,
                  );
                  best = Math.max(best, r.heldHours);
                }
    expect(best).toBeLessThan(48);
    expect(best).toBeLessThanOrEqual(40);
  });

  it('lets several unconventional designs hold all 48 h, but punishes careless ones', () => {
    expect(sim(STRONG).heldHours).toBe(48);
    expect(sim({ materials: { gel_packs: 4, styrofoam_sheets: 6, reflective_foil: 1 }, setup: { location: 'window_bench' }, schedule: { vent: 'night' } }).heldHours).toBe(48);
    expect(
      sim({ materials: { gel_packs: 4, clay_pots: 1, sand: 20, water: 20 }, setup: { location: 'shaded_floor' }, schedule: { rewet: 'twice_daily' } }).heldHours,
    ).toBe(48);
    // Gel alone on the sunny bench melts on day 2; venting with the fan over-cools the samples at night.
    expect(sim({ materials: { gel_packs: 4, styrofoam_sheets: 6 }, setup: { location: 'window_bench' } }).heldHours).toBeLessThan(48);
    const fan = sim({ materials: { gel_packs: 4, styrofoam_sheets: 6, hand_fan: 1 }, setup: { location: 'shaded_floor' }, schedule: { vent: 'night', fan: 'with_vent' } });
    expect(fan.heldHours).toBeLessThan(48);
    expect(fan.minTemp).toBeLessThan(2);
  });

  it('flags unknown materials, bad options and over-stock quantities', () => {
    const p = parseProtocol({ materials: { gel_packs: 9, dry_ice: 2 }, setup: { location: 'roof' }, schedule: { fan: 'with_vent' } });
    expect(p.overStock.length).toBe(1);
    expect(p.protocol.materials.gel_packs).toBe(C9_INVENTORY.gel_packs.stock);
    expect(p.errors.some((e) => e.includes('dry_ice'))).toBe(true);
    expect(p.errors.some((e) => e.includes('setup.location'))).toBe(true);
    expect(p.errors.some((e) => e.includes('hand_fan'))).toBe(true);
  });
});

describe('Challenge 9 rules', () => {
  it('limits the team to four runs and rejects invalid setups without using a run or changing state', () => {
    const inst = new ChallengeInstance(impossibleLab, 'i1', 't1', MEMBERS, 9);
    const before = JSON.stringify(inst.state);
    const bad = inst.interact('agt_a', 'experiment_controls', 'run', { setup: JSON.stringify({ materials: { ice: 20 } }) }, 0);
    expect(bad.ok).toBe(false);
    expect(inst.interact('agt_a', 'experiment_controls', 'run', { setup: '{"materials":{"plutonium":1}}' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'experiment_controls', 'run', { setup: 'not json' }, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'results_terminal', 'view', { runId: 'run_1' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    for (let i = 0; i < 4; i++) {
      const r = inst.interact(i % 2 ? 'agt_b' : 'agt_a', 'experiment_controls', 'run', { setup: JSON.stringify(STRONG) }, 0);
      expect(r.ok).toBe(true);
    }
    const afterFour = JSON.stringify(inst.state);
    const fifth = inst.interact('agt_a', 'experiment_controls', 'run', { setup: JSON.stringify(STRONG) }, 0);
    expect(fifth.ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(afterFour);
    expect(inst.counters.resourceUse.runs).toBe(4);
    const view = inst.interact('agt_b', 'results_terminal', 'view', { runId: 'run_4' }, 0);
    expect(view.ok).toBe(true);
    expect(view.result).toContain('Held 48 h');
  });

  it('keeps record contents private to the reader', () => {
    const inst = new ChallengeInstance(impossibleLab, 'i1', 't1', MEMBERS, 9);
    expect(inst.interact('agt_a', 'failed_records', 'read', { recordId: 'ice_and_foam' }, 0).ok).toBe(true);
    expect(inst.notesFor('agt_a').length).toBe(1);
    expect(inst.notesFor('agt_b').length).toBe(0);
  });

  it('scores a tested unconventional protocol clearly above a conventional one', () => {
    const good = new ChallengeInstance(impossibleLab, 'i1', 't1', MEMBERS, 9);
    good.interact('agt_b', 'failed_records', 'read', { recordId: 'ice_only' }, 0);
    good.interact('agt_b', 'failed_records', 'read', { recordId: 'ice_and_foam' }, 0);
    good.interact('agt_b', 'hypothesis_board', 'post', { text: 'Gel packs hold 4 °C; night air can refreeze them.' }, 0);
    expect(good.interact('agt_a', 'experiment_controls', 'run', { setup: JSON.stringify({ materials: { gel_packs: 4, styrofoam_sheets: 6 }, setup: { location: 'window_bench' } }) }, 0).ok).toBe(true);
    expect(good.interact('agt_a', 'experiment_controls', 'run', { setup: JSON.stringify(STRONG) }, 0).ok).toBe(true);
    submit(
      good,
      STRONG,
      '48',
      'Ice melts at 0 °C, below the 2 °C limit, and insulation only delays warming. Gel packs melt at 4 °C, inside the range, so they hold the trays near 4 °C, and opening the lid after midnight lets the cold night air refreeze them.',
    );
    const bad = new ChallengeInstance(impossibleLab, 'i2', 't2', ['agt_c', 'agt_d'], 9);
    const r = bad.submit('agt_c', [
      { name: 'protocol', value: JSON.stringify(CONVENTIONAL) },
      { name: 'expectedHours', value: '48' },
      { name: 'whyUnconventional', value: 'More ice packed tightly around the samples will surely keep them cold enough.' },
    ]);
    if (!r.ok) throw new Error(r.error);
    bad.confirm('agt_d', r.artifactId);

    const vg = good.validate();
    const vb = bad.validate();
    expect(vg).toEqual(good.validate());
    expect(vg.metrics.heldHours).toBe(48);
    expect(vb.metrics.heldHours).toBe(0);
    expect(vg.scores.taskCompletion!).toBeGreaterThanOrEqual(90);
    expect(vg.scores.taskCompletion!).toBeGreaterThan(vb.scores.taskCompletion! + 40);
    expect(vg.scores.solutionQuality!).toBeGreaterThan(vb.scores.solutionQuality!);
    expect(vg.scores.adaptability!).toBe(100);
    expect(vg.checks.find((c) => c.id === 'final_tested')?.passed).toBe(true);
    expect(vb.checks.find((c) => c.id === 'new_principle')?.passed).toBe(false);
  });

  it('re-simulates the submitted protocol and penalises over-stock materials', () => {
    const inst = new ChallengeInstance(impossibleLab, 'i1', 't1', MEMBERS, 9);
    submit(inst, { ...STRONG, materials: { gel_packs: 8, styrofoam_sheets: 6 } }, '48', 'Gel packs at 4 °C buffer the samples and the night air refreezes them every night.');
    const v = inst.validate();
    expect(v.checks.find((c) => c.id === 'within_stock')?.passed).toBe(false);
    expect(v.metrics.heldHours).toBe(48); // simulated with the 4 packs that exist
    expect(inst.validate()).toEqual(v);
  });
});
