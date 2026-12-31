import { describe, expect, it } from 'vitest';
import { NavGrid } from '@pixel/sim-core';
import { ChallengeInstance, PROP_KINDS, getChallenge } from '@pixel/challenge-engine';

const c12 = getChallenge(12);
const DRAFT = 'launch_plan';

function newInstance(seed = 12) {
  return new ChallengeInstance(c12, 'i12', 't12', ['agt_a', 'agt_b'], seed);
}

function act(inst: ChallengeInstance<unknown>, agent: string, objectId: string, action: string, args: Record<string, string> = {}) {
  const r = inst.interact(agent, objectId, action, args, 0);
  inst.countAction(agent, r.ok);
  return r;
}

function resolveFastBlockers(inst: ChallengeInstance<unknown>) {
  expect(act(inst, 'agt_b', 'blocker_data_licence', 'resolve', { approach: 'open_data_api' }).ok).toBe(true);
  expect(act(inst, 'agt_a', 'blocker_sms_sender', 'resolve', { approach: 'council_sender_id' }).ok).toBe(true);
  expect(act(inst, 'agt_b', 'blocker_store_account', 'resolve', { approach: 'council_account' }).ok).toBe(true);
}

/** Recovery with the budget: a mobile contractor takes push alerts, QA and the load test are rebalanced. */
function contractorRecovery(inst: ChallengeInstance<unknown>) {
  expect(act(inst, 'agt_a', 'resource_allocator', 'hire_contractor', { skill: 'mobile' }).ok).toBe(true);
  expect(act(inst, 'agt_a', 'resource_allocator', 'assign', { memberId: 'contractor', taskId: 'push_alerts' }).ok).toBe(true);
  expect(act(inst, 'agt_b', 'resource_allocator', 'assign', { memberId: 'dev', taskId: 'qa_regression' }).ok).toBe(true);
  expect(act(inst, 'agt_b', 'resource_allocator', 'assign', { memberId: 'eli', taskId: 'load_test' }).ok).toBe(true);
  expect(act(inst, 'agt_a', 'resource_allocator', 'assign', { memberId: 'eli', taskId: 'analytics' }).ok).toBe(true);
}

/** Read the ready-to-copy plan JSON from the status board. */
function boardPlan(inst: ChallengeInstance<unknown>): Record<string, string> {
  const view = act(inst, 'agt_a', 'status_board', 'view');
  expect(view.ok).toBe(true);
  const out: Record<string, string> = {};
  for (const key of ['cutTasks', 'assignments', 'blockerResolutions']) {
    const line = view.result.split('\n').find((l) => l.startsWith(`${key}=`));
    expect(line, key).toBeDefined();
    out[key] = line!.slice(key.length + 1);
  }
  return out;
}

const RISKS = JSON.stringify([
  { risk: 'Only one day of slack on the critical chain', mitigation: 'Check the chain daily and agree cuts in advance if anything slips' },
  { risk: 'Flood-night traffic overloads the SMS gateway', mitigation: 'Run the load test early and keep push alerts as a fallback channel' },
]);

function submitAndConfirm(inst: ChallengeInstance<unknown>, fields: Array<{ name: string; value: string }>) {
  const r = inst.submit('agt_a', fields);
  if (!r.ok) throw new Error(r.error);
  expect(inst.confirm('agt_b', r.artifactId).ok).toBe(true);
}

describe('Challenge 12 — Crisis Command Centre', () => {
  it('has a themed command centre with sane props, zones and brief', () => {
    const env = c12.environment;
    expect(env.theme).toBe('command');
    expect(env.width).toBeGreaterThanOrEqual(24);
    expect(env.width).toBeLessThanOrEqual(32);
    expect(env.height).toBeGreaterThanOrEqual(16);
    expect(env.height).toBeLessThanOrEqual(20);
    expect(env.props.length).toBeGreaterThanOrEqual(10);
    expect(env.props.length).toBeLessThanOrEqual(25);
    for (const p of env.props) expect(PROP_KINDS as readonly string[]).toContain(p.kind);
    for (const o of c12.objects) expect(env.props.filter((p) => p.objectId === o.id)).toHaveLength(1);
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
    expect(c12.brief.length).toBeGreaterThan(1200);
    expect(c12.brief.length).toBeLessThan(2800);
    expect(c12.npcs?.find((n) => n.id === 'ana')?.initialState).toBe('blocked');
    expect(c12.npcs?.find((n) => n.id === 'contractor')?.initialState).toBe('not_hired');
  });

  it('forecasts the inherited plan as failing and a re-plan as on time, with at most three forecasts', () => {
    const inst = newInstance();
    const first = act(inst, 'agt_a', 'progress_monitor', 'simulate');
    expect(first.ok).toBe(true);
    expect(first.result).toContain('NEVER');
    expect(first.result).toContain('blocked by blocker_data_licence');

    // Unblocking alone is not enough: the inherited assignments still launch five days late.
    resolveFastBlockers(inst);
    const second = act(inst, 'agt_b', 'progress_monitor', 'simulate');
    expect(second.result).toContain('day 15 — LATE by 5 day(s)');
    expect(second.result).toContain('Critical chain:');

    contractorRecovery(inst);
    const third = act(inst, 'agt_a', 'progress_monitor', 'simulate');
    expect(third.result).toContain('day 9 — ON TIME (1 day(s) of slack)');

    const before = JSON.stringify(inst.state);
    expect(act(inst, 'agt_b', 'progress_monitor', 'simulate').ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
  });

  it('also admits a no-contractor recovery that cuts optional scope', () => {
    const inst = newInstance();
    resolveFastBlockers(inst);
    for (const taskId of ['analytics', 'evac_routes', 'dark_mode']) expect(act(inst, 'agt_a', 'dependency_board', 'cut', { taskId }).ok).toBe(true);
    expect(act(inst, 'agt_b', 'resource_allocator', 'assign', { memberId: 'cleo', taskId: 'push_alerts' }).ok).toBe(true);
    expect(act(inst, 'agt_b', 'resource_allocator', 'assign', { memberId: 'dev', taskId: 'qa_regression' }).ok).toBe(true);
    expect(act(inst, 'agt_b', 'resource_allocator', 'assign', { memberId: 'eli', taskId: 'load_test' }).ok).toBe(true);
    expect(act(inst, 'agt_a', 'progress_monitor', 'simulate').result).toContain('day 10 — ON TIME (0 day(s) of slack)');
  });

  it('scores a recovered plan clearly above the inherited one (deterministically)', () => {
    const strong = newInstance();
    expect(act(strong, 'agt_a', 'progress_monitor', 'simulate').result).toContain('NEVER');
    resolveFastBlockers(strong);
    contractorRecovery(strong);
    expect(act(strong, 'agt_b', 'progress_monitor', 'simulate').result).toContain('ON TIME');
    const plan = boardPlan(strong);
    submitAndConfirm(strong, [
      { name: 'cutTasks', value: plan.cutTasks! },
      { name: 'assignments', value: plan.assignments! },
      { name: 'blockerResolutions', value: plan.blockerResolutions! },
      {
        name: 'timeline',
        value: JSON.stringify({
          launchDay: 9,
          milestones: [
            { day: 4, milestone: 'Alert engine ready' },
            { day: 8, milestone: 'QA regression signed off' },
            { day: 9, milestone: 'App live in the store' },
          ],
        }),
      },
      { name: 'risks', value: RISKS },
    ]);

    // The poor team submits the inherited plan untouched and claims an on-time launch.
    const poor = newInstance();
    const inherited = boardPlan(poor);
    submitAndConfirm(poor, [
      { name: 'cutTasks', value: inherited.cutTasks! },
      { name: 'assignments', value: inherited.assignments! },
      { name: 'blockerResolutions', value: '[]' },
      { name: 'timeline', value: JSON.stringify({ launchDay: 10, milestones: [{ day: 10, milestone: 'Launch' }] }) },
      { name: 'risks', value: JSON.stringify([{ risk: 'None', mitigation: 'None' }]) },
    ]);

    const vs = strong.validate();
    const vp = poor.validate();
    expect(vs).toEqual(strong.validate());
    expect(vs.metrics.launchDay).toBe(9);
    expect(vs.metrics.slackDays).toBe(1);
    expect(vs.scores.taskCompletion).toBe(100);
    expect(vs.scores.solutionQuality).toBe(100);
    expect(vs.scores.adaptability).toBe(100);
    expect(vp.metrics.launchDay).toBe('never');
    expect(vs.scores.taskCompletion!).toBeGreaterThanOrEqual(vp.scores.taskCompletion! + 50);
    expect(vs.scores.solutionQuality!).toBeGreaterThan(vp.scores.solutionQuality!);
    expect(vp.checks.find((c) => c.id === 'timeline_honest')?.passed).toBe(false);
  });

  it('rejects invalid planning moves without changing state', () => {
    const inst = newInstance();
    const before = JSON.stringify(inst.state);
    expect(act(inst, 'agt_a', 'dependency_board', 'cut', { taskId: 'qa_regression' }).ok).toBe(false); // must-have
    expect(act(inst, 'agt_a', 'dependency_board', 'restore', { taskId: 'translations' }).ok).toBe(false); // not cut
    expect(act(inst, 'agt_a', 'resource_allocator', 'assign', { memberId: 'ben', taskId: 'qa_regression' }).ok).toBe(false); // no qa skill
    expect(act(inst, 'agt_a', 'resource_allocator', 'assign', { memberId: 'contractor', taskId: 'push_alerts' }).ok).toBe(false); // not hired
    expect(act(inst, 'agt_a', 'resource_allocator', 'assign', { memberId: 'zed', taskId: 'push_alerts' }).ok).toBe(false); // unknown member
    expect(act(inst, 'agt_a', 'resource_allocator', 'hire_contractor', { skill: 'magic' }).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);

    // Budget for exactly one contractor.
    expect(act(inst, 'agt_a', 'resource_allocator', 'hire_contractor', { skill: 'qa' }).ok).toBe(true);
    const afterHire = JSON.stringify(inst.state);
    expect(act(inst, 'agt_b', 'resource_allocator', 'hire_contractor', { skill: 'mobile' }).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(afterHire);
    // The contractor only takes work in the hired skill.
    expect(act(inst, 'agt_b', 'resource_allocator', 'assign', { memberId: 'contractor', taskId: 'push_alerts' }).ok).toBe(false);
    expect(act(inst, 'agt_b', 'resource_allocator', 'assign', { memberId: 'contractor', taskId: 'qa_regression' }).ok).toBe(true);

    // Cut and restore an optional task; a cut task cannot be assigned.
    expect(act(inst, 'agt_a', 'dependency_board', 'cut', { taskId: 'dark_mode' }).ok).toBe(true);
    expect(act(inst, 'agt_a', 'dependency_board', 'cut', { taskId: 'dark_mode' }).ok).toBe(false);
    expect(act(inst, 'agt_a', 'resource_allocator', 'assign', { memberId: 'cleo', taskId: 'dark_mode' }).ok).toBe(false);
    expect(act(inst, 'agt_a', 'dependency_board', 'restore', { taskId: 'dark_mode' }).ok).toBe(true);
  });

  it('treats unacceptable blocker approaches as in-world failures and allows switching acceptable ones', () => {
    const inst = newInstance();
    const tried = act(inst, 'agt_a', 'blocker_data_licence', 'resolve', { approach: 'scrape_gauge_site' });
    expect(tried.ok).toBe(true);
    expect(tried.result).toContain('Still blocked');
    expect(act(inst, 'agt_a', 'status_board', 'view').result).toContain('blocker_data_licence (river_feed): UNRESOLVED');

    expect(act(inst, 'agt_a', 'blocker_data_licence', 'resolve', { approach: 'mayor_signoff' }).ok).toBe(true);
    expect(act(inst, 'agt_a', 'blocker_data_licence', 'resolve', { approach: 'mayor_signoff' }).ok).toBe(false); // already that way
    const switched = act(inst, 'agt_b', 'blocker_data_licence', 'resolve', { approach: 'open_data_api' });
    expect(switched.ok).toBe(true);
    expect(switched.result).toContain('Replaces the earlier resolution via mayor_signoff');

    inst.finalizePending();
    expect(inst.validate().metrics.rejectedApproachesTried).toBe(1);
  });

  it('produces identical forecasts for identical plans', () => {
    const run = () => {
      const inst = newInstance(99);
      resolveFastBlockers(inst);
      expect(act(inst, 'agt_a', 'dependency_board', 'cut', { taskId: 'evac_routes' }).ok).toBe(true);
      expect(act(inst, 'agt_a', 'resource_allocator', 'assign', { memberId: 'dev', taskId: 'qa_regression' }).ok).toBe(true);
      return act(inst, 'agt_b', 'progress_monitor', 'simulate').result;
    };
    expect(run()).toBe(run());
  });

  it('only credits blocker resolutions that were actually performed', () => {
    const inst = newInstance();
    expect(act(inst, 'agt_a', 'blocker_data_licence', 'resolve', { approach: 'open_data_api' }).ok).toBe(true);
    expect(act(inst, 'agt_a', 'blocker_sms_sender', 'resolve', { approach: 'start_verification' }).ok).toBe(true);
    contractorRecovery(inst);
    const plan = boardPlan(inst);
    submitAndConfirm(inst, [
      { name: 'cutTasks', value: plan.cutTasks! },
      { name: 'assignments', value: plan.assignments! },
      // Claims the faster SMS route and an unperformed store resolution.
      {
        name: 'blockerResolutions',
        value: JSON.stringify([
          { blockerId: 'blocker_data_licence', approach: 'open_data_api' },
          { blockerId: 'blocker_sms_sender', approach: 'council_sender_id' },
          { blockerId: 'blocker_store_account', approach: 'council_account' },
        ]),
      },
      { name: 'timeline', value: JSON.stringify({ launchDay: 9, milestones: [{ day: 4, milestone: 'a' }, { day: 8, milestone: 'b' }, { day: 9, milestone: 'c' }] }) },
      { name: 'risks', value: RISKS },
    ]);
    const v = inst.validate();
    expect(v.checks.find((c) => c.id === 'blockers_documented')?.passed).toBe(false);
    expect(v.checks.find((c) => c.id === 'blockers_resolved')?.passed).toBe(false);
    // The store release was never unblocked in the world, so the re-simulated plan never launches.
    expect(v.metrics.launchDay).toBe('never');
  });

  it('has team NPCs announce mood changes in Roman-script lines with exact ids and days', () => {
    const DEVANAGARI = /[ऀ-ॿ]/;
    const inst = newInstance();
    // Unblocking the river feed frees Ana: blocked → assigned.
    const unblock = act(inst, 'agt_a', 'blocker_data_licence', 'resolve', { approach: 'open_data_api' });
    expect(unblock.npc).toEqual([expect.objectContaining({ npcId: 'ana', state: 'assigned' })]);
    expect(unblock.npc![0]!.line).toMatch(/^Ana: /);
    // Hiring announces the contractor with the exact start day.
    const hire = act(inst, 'agt_a', 'resource_allocator', 'hire_contractor', { skill: 'mobile' });
    const contractor = hire.npc?.find((n) => n.npcId === 'contractor');
    expect(contractor?.state).toBe('onboarding');
    expect(contractor?.line).toContain('Day 2');
    // Moving the blocked SMS task to Ana makes Ana name the blocked task.
    const move = act(inst, 'agt_b', 'resource_allocator', 'assign', { memberId: 'ana', taskId: 'sms_alerts' });
    const ana = move.npc?.find((n) => n.npcId === 'ana');
    expect(ana?.state).toBe('blocked');
    expect(ana?.line).toContain('sms_alerts');
    for (const n of [...(unblock.npc ?? []), ...(hire.npc ?? []), ...(move.npc ?? [])]) expect(n.line).not.toMatch(DEVANAGARI);
  });
});
