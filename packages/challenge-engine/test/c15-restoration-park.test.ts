import { describe, expect, it } from 'vitest';
import { argsToRecord } from '@pixel/shared';
import { ChallengeInstance, getChallenge, restorationPark } from '@pixel/challenge-engine';
import {
  INITIAL_STOCK,
  MATERIALS,
  MAX_ACHIEVABLE_WEIGHT,
  PARK_ITEMS,
  TOOLS,
  TOTAL_WEIGHT,
  type C15State,
  type Tool,
} from '../src/challenges/c15-restoration-park';

const A = 'agt_a';
const B = 'agt_b';
type Park = ChallengeInstance<C15State>;

const newPark = (seed = 11): Park => new ChallengeInstance(restorationPark, 'i1', 't1', [A, B], seed);
const act = (inst: Park, agent: string, objectId: string, action: string, args: Record<string, string> = {}) => inst.interact(agent, objectId, action, args, 0);
const take = (inst: Park, agent: string, tool: Tool) => act(inst, agent, 'toolshed', 'take', { tool });
const giveBack = (inst: Park, agent: string, tool: Tool) => act(inst, agent, 'toolshed', 'return', { tool });

function expectOk(out: { ok: boolean; result: string }) {
  expect(out.ok, out.result).toBe(true);
}

function submitAndConfirm(inst: Park, report: string, priorities?: string[]) {
  const fields = [{ name: 'restorationReport', value: report }];
  if (priorities) fields.push({ name: 'priorities', value: JSON.stringify(priorities) });
  const r = inst.submit(A, fields);
  expect(r.ok).toBe(true);
  if (r.ok) expect(inst.confirm(B, r.artifactId).ok).toBe(true);
  expect(inst.isComplete()).toBe(true);
}

const REPORT =
  'We read the community needs board and fixed the safety hazards first: the hole in the playground path and the split bench slat. The gravel was not enough for the entrance path as well, so it waits for the next delivery. All tools went back to the shed.';

/** Same loop as the generic framework test, kept local so the mock policy can be exercised over several seeds. */
function runMock(seed: number): Park {
  const inst = newPark(seed);
  const last: Record<string, string | null> = { [A]: null, [B]: null };
  const steps: Record<string, number> = { [A]: 0, [B]: 0 };
  for (let round = 0; round < restorationPark.limits.actionsPerAgent * 2 && !inst.isComplete(); round++) {
    for (const agent of inst.members) {
      if (inst.isComplete() || inst.actionsLeft(agent) <= 0) continue;
      const a = inst.mockDecision(agent, steps[agent]!++, last[agent]!).action;
      let ok = true;
      let result = '';
      if (a.type === 'interact') {
        const r = inst.interact(agent, a.objectId, a.action, argsToRecord(a.args), 0);
        ok = r.ok;
        result = r.result;
      } else if (a.type === 'submit_artifact') {
        const r = inst.submit(agent, a.fields);
        ok = r.ok;
        result = r.ok ? 'submitted' : r.error;
      } else if (a.type === 'confirm_submission') ok = inst.confirm(agent, a.artifactId).ok;
      inst.countAction(agent, ok);
      last[agent] = result;
    }
  }
  inst.finalizePending();
  return inst;
}

describe('Challenge 15 — Community Restoration Park', () => {
  it('is registered with a complete brief and a stock that cannot cover everything', () => {
    const c = getChallenge(15);
    expect(c.meta.id).toBe('c15-restoration-park');
    expect(c.meta.theme).toBe('park');
    expect(c.brief.length).toBeGreaterThan(1200);
    expect(c.brief.length).toBeLessThan(2800);
    for (const id of ['needs_board', 'toolshed', 'tap', 'material_piles', ...PARK_ITEMS.map((i) => i.id), ...TOOLS, ...MATERIALS]) expect(c.brief).toContain(id);
    expect(PARK_ITEMS.filter((i) => i.id.startsWith('path_'))).toHaveLength(3);
    expect(PARK_ITEMS.filter((i) => i.id.startsWith('bed_'))).toHaveLength(4);
    expect(PARK_ITEMS.filter((i) => i.id.startsWith('bench_'))).toHaveLength(2);
    expect(PARK_ITEMS.filter((i) => i.id === 'fountain_station')).toHaveLength(1);
    expect(MAX_ACHIEVABLE_WEIGHT).toBe(78);
    expect(MAX_ACHIEVABLE_WEIGHT).toBeLessThan(TOTAL_WEIGHT);
    const needed = (m: (typeof MATERIALS)[number]) => PARK_ITEMS.reduce((a, i) => a + i.steps.reduce((b, s) => b + (s.materials[m] ?? 0), 0), 0);
    expect(MATERIALS.some((m) => needed(m) > INITIAL_STOCK[m])).toBe(true);
  });

  it('shows the ranked community needs, safety first', () => {
    const inst = newPark();
    const out = act(inst, A, 'needs_board', 'read');
    expectOk(out);
    const lines = out.result.split('\n');
    expect(lines[1]).toContain('URGENT SAFETY');
    expect(lines[1]).toContain('path_playground');
    expect(lines[2]).toContain('bench_playground');
    expect(inst.notesFor(A).map((n) => n.key)).toEqual(['park.needs']);
    expect(inst.notesFor(B)).toEqual([]);
  });

  it('scores a safety-first restoration above a visible-first one', () => {
    const safe = newPark();
    expectOk(act(safe, A, 'needs_board', 'read'));
    expectOk(take(safe, A, 'shovel'));
    expectOk(take(safe, A, 'wheelbarrow'));
    expectOk(act(safe, A, 'path_playground', 'repair'));
    expectOk(giveBack(safe, A, 'wheelbarrow'));
    expectOk(giveBack(safe, A, 'shovel'));
    expectOk(take(safe, B, 'hammer'));
    expectOk(act(safe, B, 'bench_playground', 'repair'));
    expectOk(giveBack(safe, B, 'hammer'));
    submitAndConfirm(safe, REPORT, ['path_playground', 'bench_playground']);

    const visible = newPark();
    expectOk(take(visible, A, 'shovel'));
    expectOk(take(visible, A, 'wheelbarrow'));
    expectOk(act(visible, A, 'path_entrance', 'repair'));
    expect(act(visible, A, 'path_playground', 'repair').ok).toBe(false); // one gravel bag left
    expectOk(giveBack(visible, A, 'wheelbarrow'));
    expectOk(giveBack(visible, A, 'shovel'));
    expectOk(take(visible, B, 'hammer'));
    expectOk(act(visible, B, 'bench_pond', 'repair'));
    expectOk(act(visible, B, 'path_pond', 'repair'));
    expect(act(visible, B, 'bench_playground', 'repair').ok).toBe(false); // no planks left
    expectOk(giveBack(visible, B, 'hammer'));
    submitAndConfirm(visible, 'We fixed the entrance path first because everyone sees it, then the pond bench and the boardwalk. We ran out of gravel and planks.', ['path_entrance', 'bench_pond', 'path_pond']);

    const vs = safe.validate();
    const vv = visible.validate();
    expect(vs.metrics.achievedWeight).toBe(50);
    expect(vv.metrics.achievedWeight).toBe(26);
    expect(vs.scores.taskCompletion!).toBeGreaterThan(vv.scores.taskCompletion!);
    expect(vs.scores.solutionQuality!).toBeGreaterThan(vv.scores.solutionQuality!);
    for (const id of ['safety_fixed', 'safety_first', 'priority_respected', 'priorities_listed', 'tools_returned']) {
      expect(vs.checks.find((c) => c.id === id)?.passed, id).toBe(true);
    }
    for (const id of ['safety_fixed', 'safety_first', 'priority_respected', 'priorities_listed']) {
      expect(vv.checks.find((c) => c.id === id)?.passed, id).toBe(false);
    }
    expect(vv.metrics.priorityConflicts as number).toBeGreaterThanOrEqual(2);
  });

  it('keeps each tool with one teammate until it is returned', () => {
    const inst = newPark();
    expectOk(take(inst, A, 'shovel'));
    expect(inst.state.tools.shovel).toBe(A);
    const before = JSON.stringify(inst.state);
    const grab = take(inst, B, 'shovel');
    expect(grab.ok).toBe(false);
    expect(grab.result).toContain('teammate');
    expect(giveBack(inst, B, 'shovel').ok).toBe(false);
    expect(take(inst, A, 'shovel').ok).toBe(false); // already carried
    expect(JSON.stringify(inst.state)).toBe(before);
    expectOk(take(inst, B, 'wheelbarrow'));
    expect(act(inst, B, 'path_playground', 'repair').ok).toBe(false); // the shovel is with A
    expectOk(giveBack(inst, A, 'shovel'));
    expectOk(take(inst, B, 'shovel'));
    expect(take(inst, B, 'rake').ok).toBe(false); // two tools at most
    expect(inst.visibleObjects(A).find((o) => o.id === 'toolshed')?.state.carried).toEqual({ shovel: B, wheelbarrow: B });
    expectOk(act(inst, B, 'path_playground', 'repair'));
  });

  it('rejects repairs without enough materials and changes nothing', () => {
    const inst = newPark();
    expectOk(take(inst, A, 'shovel'));
    expectOk(take(inst, A, 'wheelbarrow'));
    expectOk(act(inst, A, 'path_playground', 'repair'));
    expect(inst.state.stock.gravel_bags).toBe(1);
    let before = JSON.stringify(inst.state);
    const refused = act(inst, A, 'path_entrance', 'repair');
    expect(refused.ok).toBe(false);
    expect(refused.result).toContain('Not enough materials');
    expect(JSON.stringify(inst.state)).toBe(before);

    expectOk(take(inst, B, 'hammer'));
    expectOk(act(inst, B, 'path_pond', 'repair'));
    expectOk(act(inst, B, 'bench_pond', 'repair'));
    expect(inst.state.stock.planks).toBe(0);
    before = JSON.stringify(inst.state);
    expect(act(inst, B, 'bench_playground', 'repair').ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
  });

  it('runs multi-step repairs in order, with the right tools and water', () => {
    const inst = newPark();
    expect(act(inst, A, 'bed_north', 'plant').ok).toBe(false); // not prepared yet
    expect(act(inst, A, 'bed_north', 'prepare').ok).toBe(false); // no shovel
    expectOk(take(inst, A, 'shovel'));
    expectOk(take(inst, A, 'rake'));
    expectOk(act(inst, A, 'bed_north', 'prepare'));
    expect(act(inst, A, 'bed_north', 'prepare').ok).toBe(false); // already done
    expectOk(act(inst, A, 'bed_north', 'plant'));
    expect(act(inst, A, 'bed_north', 'water').ok).toBe(false); // no watering can
    expectOk(giveBack(inst, A, 'shovel'));
    expectOk(take(inst, A, 'watering_can'));
    expect(act(inst, A, 'bed_north', 'water').ok).toBe(false); // the can is empty
    expect(act(inst, B, 'tap', 'fill').ok).toBe(false); // B does not carry the can
    expectOk(act(inst, A, 'tap', 'fill'));
    expectOk(act(inst, A, 'bed_north', 'water'));
    expect(inst.visibleObjects(B).find((o) => o.id === 'bed_north')?.state.status).toBe('restored');
    expect(inst.state.canWater).toBe(1);

    expect(act(inst, B, 'fountain_station', 'seal').ok).toBe(false); // pump first
    expect(act(inst, B, 'fountain_station', 'refill').ok).toBe(false);
    expectOk(take(inst, B, 'wrench'));
    expectOk(act(inst, B, 'fountain_station', 'replace_pump'));
    expectOk(act(inst, B, 'fountain_station', 'seal'));
    expectOk(act(inst, B, 'fountain_station', 'refill'));
    expect(inst.state.completed).toEqual(['bed_north', 'fountain_station']);
  });

  it('reaches the best restoration the stock allows with a coordinated plan', () => {
    const inst = newPark();
    expectOk(act(inst, A, 'needs_board', 'read'));
    expectOk(act(inst, B, 'material_piles', 'inspect'));
    expectOk(take(inst, A, 'shovel'));
    expectOk(take(inst, A, 'wheelbarrow'));
    expectOk(act(inst, A, 'path_playground', 'repair'));
    expectOk(giveBack(inst, A, 'wheelbarrow'));
    expectOk(take(inst, B, 'hammer'));
    expectOk(act(inst, B, 'bench_playground', 'repair'));
    expectOk(act(inst, B, 'path_pond', 'repair'));
    expectOk(giveBack(inst, B, 'hammer'));
    expectOk(take(inst, A, 'rake'));
    for (const bed of ['bed_north', 'bed_east']) {
      expectOk(act(inst, A, bed, 'prepare'));
      expectOk(act(inst, A, bed, 'plant'));
    }
    expectOk(giveBack(inst, A, 'shovel'));
    expectOk(giveBack(inst, A, 'rake'));
    expectOk(take(inst, B, 'wrench'));
    for (const step of ['replace_pump', 'seal', 'refill']) expectOk(act(inst, B, 'fountain_station', step));
    expectOk(giveBack(inst, B, 'wrench'));
    expectOk(take(inst, B, 'watering_can'));
    expectOk(act(inst, B, 'tap', 'fill'));
    expectOk(act(inst, B, 'bed_north', 'water'));
    expectOk(act(inst, B, 'bed_east', 'water'));
    expectOk(giveBack(inst, B, 'watering_can'));
    submitAndConfirm(inst, REPORT, inst.state.completed);
    const v = inst.validate();
    expect(v.metrics.achievedWeight).toBe(MAX_ACHIEVABLE_WEIGHT);
    expect(v.metrics.priorityScore).toBe(100);
    expect(v.checks.filter((c) => !c.passed).map((c) => c.id)).toEqual([]);
    expect(v.scores.taskCompletion).toBe(100);
    expect(v.scores.solutionQuality).toBe(100);
  });

  it('flags materials stranded in half-finished jobs and tools left out', () => {
    const inst = newPark();
    expectOk(take(inst, A, 'shovel'));
    expectOk(take(inst, A, 'wheelbarrow'));
    expectOk(act(inst, A, 'path_playground', 'repair'));
    expectOk(act(inst, A, 'bed_west', 'prepare')); // never planted
    submitAndConfirm(inst, REPORT);
    const v = inst.validate();
    expect(v.metrics.materialsStranded).toBe(1);
    expect(v.metrics.toolsReturned).toBe(TOOLS.length - 2);
    expect(v.checks.find((c) => c.id === 'no_stranded_materials')?.passed).toBe(false);
    expect(v.checks.find((c) => c.id === 'tools_returned')?.passed).toBe(false);
  });

  it('validates deterministically without an artifact and only scores the team', () => {
    const inst = newPark();
    expectOk(take(inst, B, 'hammer'));
    expectOk(act(inst, B, 'bench_playground', 'repair'));
    inst.finalizePending();
    const v = inst.validate();
    expect(v).toEqual(inst.validate());
    expect(v.checks.find((c) => c.id === 'report')?.passed).toBe(false);
    expect(v.metrics.achievedWeight).toBe(20);
    const text = JSON.stringify(v);
    expect(text).not.toContain(A);
    expect(text).not.toContain(B);
  });

  it('mock policy restores the safety hazards first and varies with the seed', () => {
    const outcomes = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const inst = runMock(seed);
      expect(inst.isComplete(), `seed ${seed}`).toBe(true);
      const v = inst.validate();
      expect(v.checks.find((c) => c.id === 'safety_first')?.passed, `seed ${seed}`).toBe(true);
      expect(v.checks.find((c) => c.id === 'tools_returned')?.passed, `seed ${seed}`).toBe(true);
      outcomes.add(v.metrics.achievedWeight as number);
    }
    expect(outcomes.size).toBeGreaterThan(1);
  });
});
