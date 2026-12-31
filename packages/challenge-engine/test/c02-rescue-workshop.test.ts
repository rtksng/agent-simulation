import { describe, expect, it } from 'vitest';
import { ChallengeInstance, getChallenge, rescueWorkshop } from '@pixel/challenge-engine';
import { C2_PART_IDS, C2_SLOTS, evaluateC2, type C2Config } from '../src/challenges/c02-rescue-workshop';

const c2 = getChallenge(2);

function newInstance(id = 'i1') {
  return new ChallengeInstance(c2, id, `t_${id}`, ['agt_a', 'agt_b'], 11);
}

function submitAndConfirm(inst: ChallengeInstance, cfg: C2Config, explanation: string, risks: string) {
  const r = inst.submit('agt_a', [
    ...C2_SLOTS.map((slot) => ({ name: slot, value: cfg[slot] })),
    { name: 'explanation', value: explanation },
    { name: 'risks', value: risks },
  ]);
  if (!r.ok) throw new Error(r.error);
  expect(inst.confirm('agt_b', r.artifactId).ok).toBe(true);
}

const GOOD: C2Config = { axle: 'steel_axle', wheels: 'rubber_wheels', power: 'gel_battery', lights: 'led_string', cover: 'canvas_sheet' };
const POOR: C2Config = { axle: 'pine_axle', wheels: 'caster_wheels', power: 'lead_battery', lights: 'paper_led_string', cover: 'canvas_sheet' };

describe('Challenge 2 — Rescue Workshop', () => {
  it('is the registered challenge 2 with a complete, bounded brief', () => {
    expect(c2).toBe(rescueWorkshop);
    expect(c2.brief.length).toBeGreaterThanOrEqual(1200);
    expect(c2.brief.length).toBeLessThanOrEqual(2800);
    for (const o of c2.objects) expect(c2.brief).toContain(o.id);
    for (const slot of C2_SLOTS) for (const id of C2_PART_IDS[slot]) expect(c2.brief).toContain(id);
  });

  it('has several valid builds and tempting builds that fail exactly one requirement', () => {
    const valid: C2Config[] = [];
    const ids = C2_PART_IDS;
    for (const axle of ids.axle)
      for (const wheels of ids.wheels)
        for (const power of ids.power)
          for (const lights of ids.lights)
            for (const cover of ids.cover) {
              const cfg = { axle, wheels, power, lights, cover };
              if (evaluateC2(cfg).failed.length === 0) valid.push(cfg);
            }
    expect(valid.length).toBeGreaterThanOrEqual(2);
    expect(valid.length).toBeLessThanOrEqual(12);
    // The original failure mode: unsealed battery under the rating-1 canvas.
    expect(evaluateC2({ ...GOOD, power: 'lead_battery', axle: 'aluminium_axle', wheels: 'original_wheels' }).failed).toEqual(['weather']);
    // Light, sealed lithium pack needs the soldering iron that is not on the pegboard.
    expect(evaluateC2({ ...GOOD, power: 'lithium_pack' }).failed).toEqual(['tools']);
    // Brighter floodlight drains the gel battery in 80 minutes.
    expect(evaluateC2({ ...GOOD, lights: 'led_floodlight' }).failed).toEqual(['light']);
    // Re-using the pine axle repeats the crack.
    expect(evaluateC2({ ...GOOD, axle: 'pine_axle' }).failed).toEqual(['load']);
  });

  it('scores a tested, valid build clearly above a poor one', () => {
    const good = newInstance('good');
    expect(good.interact('agt_a', 'broken_cart', 'inspect', {}, 0).ok).toBe(true);
    expect(good.interact('agt_b', 'spare_shelf', 'inspect', { category: 'power' }, 0).ok).toBe(true);
    expect(good.interact('agt_a', 'planning_board', 'write', { plan: 'Steel axle + rubber wheels, sealed gel battery, LED string.' }, 0).ok).toBe(true);
    expect(good.interact('agt_a', 'testing_station', 'test', GOOD, 0).ok).toBe(true);
    for (const tool of ['wrench', 'pliers']) expect(good.interact('agt_b', 'toolbox', 'take', { tool }, 0).ok).toBe(true);
    submitAndConfirm(
      good,
      GOOD,
      'The steel axle and rubber wheels carry 20 kg, so the 12 kg load no longer cracks the axle. The sealed gel battery raises the weather rating to 2 so rain cannot short it, and it runs the 900 lm LED string for 160 minutes. 23 kg and 37 tokens in total.',
      'Cost is close to the budget; keep the canvas tied down in heavy rain and charge the battery before the parade.',
    );

    const poor = newInstance('poor');
    submitAndConfirm(poor, POOR, 'We reused the cheapest parts we could find and hope it holds together this time.', 'Unknown.');

    const vg = good.validate();
    const vp = poor.validate();
    expect(vg.metrics.valid).toBe(true);
    expect(vg.metrics.requirementsMet).toBe(6);
    expect(vp.metrics.valid).toBe(false);
    expect(vg.scores.taskCompletion!).toBe(100);
    expect(vg.scores.taskCompletion! - vp.scores.taskCompletion!).toBeGreaterThanOrEqual(50);
    expect(vg.scores.solutionQuality!).toBeGreaterThan(vp.scores.solutionQuality!);
    expect(vg.scores.adaptability!).toBe(100);
    expect(vg.checks.find((c) => c.id === 'tools_staged')?.passed).toBe(true);
  });

  it('enforces the three-test limit without changing state on the fourth attempt', () => {
    const inst = newInstance();
    for (let i = 0; i < 3; i++) expect(inst.interact('agt_a', 'testing_station', 'test', POOR, 0).ok).toBe(true);
    const before = JSON.stringify(inst.state);
    const fourth = inst.interact('agt_b', 'testing_station', 'test', GOOD, 0);
    expect(fourth.ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    expect(inst.counters.resourceUse.tests).toBe(3);
    expect(inst.visibleObjects('agt_a').find((o) => o.id === 'testing_station')?.actions[0]?.usesLeft).toBe(0);
  });

  it('reports a failed test as an in-world result with numbers, and rejects unknown part ids without using a test', () => {
    const inst = newInstance();
    const before = JSON.stringify(inst.state);
    const bad = inst.interact('agt_a', 'testing_station', 'test', { ...GOOD, axle: 'titanium_axle' }, 0);
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    expect(inst.counters.resourceUse.tests ?? 0).toBe(0);

    const failed = inst.interact('agt_a', 'testing_station', 'test', { ...GOOD, lights: 'led_floodlight' }, 0);
    expect(failed.ok).toBe(true);
    expect(failed.result).toContain('80 min');
    expect(failed.result).toContain('FAILED');
    expect(inst.counters.insights).toBe(1);
  });

  it('keeps spec cards private to the reader and treats a missing tool as an in-world discovery', () => {
    const inst = newInstance();
    expect(inst.interact('agt_a', 'spare_shelf', 'inspect', { category: 'axle' }, 0).ok).toBe(true);
    expect(inst.notesFor('agt_a').some((n) => n.key === 'shelf.axle')).toBe(true);
    expect(inst.notesFor('agt_b')).toHaveLength(0);

    const missing = inst.interact('agt_b', 'toolbox', 'take', { tool: 'soldering_iron' }, 0);
    expect(missing.ok).toBe(true);
    expect(missing.result).toContain('empty');
    expect(inst.interact('agt_b', 'toolbox', 'take', { tool: 'wrench' }, 0).ok).toBe(true);
    expect(inst.interact('agt_a', 'toolbox', 'take', { tool: 'wrench' }, 0).ok).toBe(false);
  });

  it('rewards changing the design after a failed test', () => {
    const stubborn = newInstance('stubborn');
    const failing: C2Config = { ...GOOD, power: 'lithium_pack' };
    stubborn.interact('agt_a', 'testing_station', 'test', failing, 0);
    submitAndConfirm(stubborn, failing, 'Lithium is light and sealed, the steel axle carries the load and the cover keeps rain out of the battery.', 'Soldering is needed for the lithium leads.');
    const adaptive = newInstance('adaptive');
    adaptive.interact('agt_a', 'testing_station', 'test', failing, 0);
    adaptive.interact('agt_a', 'testing_station', 'test', GOOD, 0);
    submitAndConfirm(adaptive, GOOD, 'Swapped the lithium pack for the sealed gel battery because the soldering iron is missing; the steel axle carries the load and runtime is 160 minutes.', 'Tight budget; protect the cover from wind.');
    const adapted = (inst: ChallengeInstance) => inst.validate().checks.find((c) => c.id === 'adapted_after_test')?.passed;
    expect(adapted(stubborn)).toBe(false);
    expect(adapted(adaptive)).toBe(true);
    expect(adaptive.validate().scores.taskCompletion!).toBeGreaterThan(stubborn.validate().scores.taskCompletion!);
  });

  it('handles a missing submission with low scores', () => {
    const inst = newInstance();
    const v = inst.validate();
    expect(v.scores.taskCompletion).toBe(0);
    expect(v.metrics.submitted).toBe(false);
    expect(v.summary).toContain('No replacement build');
  });
});
