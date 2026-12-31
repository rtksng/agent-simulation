import { describe, expect, it } from 'vitest';
import { argsToRecord } from '@pixel/shared';
import { ChallengeInstance, impossibleLab, motivationCampus, sportsArena, type ChallengeModule } from '@pixel/challenge-engine';
import { memberMorale, planStats, type C10PlanEntry } from '../src/challenges/c10-motivation-campus';
import { C10_MEMBERS, C10_MEMBER_IDS } from '../src/challenges/c10-motivation-campus.data';

const MEMBERS: [string, string] = ['agt_a', 'agt_b'];

const STRONG_PLAN = [
  { activityId: 'build_rhythm', week: 1, owner: 'maya', addresses: 'burnout' },
  { activityId: 'subteam_leads', week: 1, owner: 'leo', addresses: 'unclear_roles' },
  { activityId: 'blameless_retro', week: 1, owner: 'bea', addresses: 'blame_after_loss' },
  { activityId: 'travel_fund', week: 1, owner: 'tariq', addresses: 'money_worries' },
  { activityId: 'code_buddies', week: 2, owner: 'priya', addresses: ['skills_gap', 'blame_after_loss'] },
  { activityId: 'shoutout_wall', week: 2, owner: 'sam', addresses: 'no_recognition' },
  { activityId: 'vision_workshop', week: 5, owner: 'bea', addresses: 'no_clear_goal' },
  { activityId: 'junkbot_jam', week: 6, owner: 'jun', addresses: 'no_fun' },
];
const GOALS = ['8 of 8 members can run the robot code by week 4', 'Weekly attendance of at least 7 members by week 6'];
const MEASURES = ['Attendance of at least 7 of 8 members each week by week 6', '8/8 members pass the code checkout by week 4', 'No session ends after 20:00 in weeks 1–6'];
const COMM =
  'We announce the plan at the next meeting, pin it on the goal board and post a short update every Friday. Each owner reports progress in a five-minute check-in, and in week 6 we repeat the survey and adjust the plan together.';

function talkAll(inst: ChallengeInstance<unknown>) {
  for (const [i, id] of C10_MEMBER_IDS.entries()) {
    const m = C10_MEMBERS[id];
    const r = inst.interact(i % 2 ? 'agt_b' : 'agt_a', m.spot, 'talk', { memberId: id, topic: m.keyTopic }, 0);
    expect(r.ok).toBe(true);
  }
}

function submitPlan(inst: ChallengeInstance<unknown>, by: string, other: string, plan: unknown, extra: Partial<Record<string, string>> = {}) {
  const r = inst.submit(by, [
    { name: 'priorities', value: extra.priorities ?? JSON.stringify(['burnout', 'blame_after_loss', 'skills_gap', 'no_clear_goal']) },
    { name: 'goals', value: extra.goals ?? JSON.stringify(GOALS) },
    { name: 'activities', value: JSON.stringify(plan) },
    { name: 'communicationPlan', value: extra.communicationPlan ?? COMM },
    { name: 'successMeasures', value: extra.successMeasures ?? JSON.stringify(MEASURES) },
  ]);
  if (!r.ok) throw new Error(r.error);
  expect(inst.confirm(other, r.artifactId).ok).toBe(true);
}

describe('Challenge 10 morale model', () => {
  it('rewards root causes over surface fixes and punishes a crunch-inducing plan', () => {
    const ctx = { heard: true, revealed: true, goalsMeasurable: true };
    const rhythm: C10PlanEntry[] = [{ activityId: 'build_rhythm', week: 1, owner: 'maya' }];
    expect(memberMorale('maya', planStats(rhythm), ctx)).toBeGreaterThanOrEqual(80);
    // A pizza party covers Jun's documented concern but not his root cause.
    const pizza = planStats([{ activityId: 'pizza_party', week: 1, owner: 'leo' }]);
    const jam = planStats([{ activityId: 'junkbot_jam', week: 1, owner: 'leo' }]);
    expect(memberMorale('jun', jam, ctx)).toBeGreaterThan(memberMorale('jun', pizza, ctx));
    expect(memberMorale('jun', pizza, ctx)).toBeLessThan(80);
    // More than 8 hours in one week recreates the crunch.
    const crunch = planStats([...rhythm, { activityId: 'demo_day', week: 1, owner: 'ines' }, { activityId: 'cad_bootcamp', week: 1, owner: 'jun' }, { activityId: 'blameless_retro', week: 1, owner: 'bea' }]);
    expect(crunch.maxWeekly).toBeGreaterThan(8);
    expect(crunch.roots.has('crunch_culture')).toBe(false);
    expect(memberMorale('maya', crunch, ctx)).toBeLessThan(80);
    // Unheard members never reach hopeful, whatever the plan.
    expect(memberMorale('maya', planStats(rhythm), { ...ctx, heard: false, revealed: false })).toBeLessThan(80);
  });
});

describe('Challenge 10 rules', () => {
  it('enforces the planner limits and argument options without changing state', () => {
    const inst = new ChallengeInstance(motivationCampus, 'i1', 't1', MEMBERS, 10);
    expect(inst.interact('agt_a', 'activity_planner', 'schedule', { activityId: 'travel_fund', week: '1', owner: 'tariq' }, 0).ok).toBe(true);
    expect(inst.interact('agt_a', 'activity_planner', 'schedule', { activityId: 'cad_bootcamp', week: '2', owner: 'jun' }, 0).ok).toBe(true);
    expect(inst.interact('agt_a', 'activity_planner', 'schedule', { activityId: 'demo_day', week: '2', owner: 'ines' }, 0).ok).toBe(true);
    expect(inst.interact('agt_a', 'activity_planner', 'schedule', { activityId: 'code_buddies', week: '2', owner: 'priya' }, 0).ok).toBe(true); // week 2: 9 h, 80 coins
    const before = JSON.stringify(inst.state);
    expect(inst.interact('agt_a', 'activity_planner', 'schedule', { activityId: 'junkbot_jam', week: '2', owner: 'sam' }, 0).ok).toBe(false); // 9 h + 3 h > 10 h
    expect(inst.interact('agt_a', 'activity_planner', 'schedule', { activityId: 'new_motor_kit', week: '1', owner: 'leo' }, 0).ok).toBe(false); // 140 coins
    expect(inst.interact('agt_a', 'activity_planner', 'schedule', { activityId: 'sponsor_drive', week: '6', owner: 'ines' }, 0).ok).toBe(false); // runs past week 6
    expect(inst.interact('agt_a', 'activity_planner', 'schedule', { activityId: 'travel_fund', week: '3', owner: 'tariq' }, 0).ok).toBe(false); // duplicate
    expect(inst.interact('agt_a', 'activity_planner', 'schedule', { activityId: 'vision_workshop', week: '7', owner: 'bea' }, 0).ok).toBe(false); // bad week
    expect(inst.interact('agt_a', 'discussion_spot_oak', 'talk', { memberId: 'priya', topic: 'learning' }, 0).ok).toBe(false); // wrong spot
    expect(inst.interact('agt_a', 'discussion_spot_oak', 'talk', { memberId: 'maya', topic: 'gossip' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
  });

  it('runs the member state machine: disengaged → heard → hopeful, with private root causes', () => {
    const inst = new ChallengeInstance(motivationCampus, 'i1', 't1', MEMBERS, 10);
    const surface = inst.interact('agt_a', 'discussion_spot_tents', 'talk', { memberId: 'priya', topic: 'the_loss' }, 0);
    expect(surface.npc?.[0]).toMatchObject({ npcId: 'priya', state: 'heard' });
    const deep = inst.interact('agt_a', 'discussion_spot_tents', 'talk', { memberId: 'priya', topic: 'learning' }, 0);
    expect(deep.result).not.toBe(surface.result);
    expect(deep.result).toContain(C10_MEMBERS.priya.reveal);
    expect(deep.npc?.[0]?.line).toBe(C10_MEMBERS.priya.reveal);
    expect(inst.notesFor('agt_a').some((n) => n.key === 'c10.root.priya')).toBe(true);
    expect(inst.notesFor('agt_b').length).toBe(0);
    inst.interact('agt_b', 'activity_planner', 'schedule', { activityId: 'code_buddies', week: '2', owner: 'priya' }, 0);
    inst.interact('agt_b', 'goal_board', 'set', { goals: JSON.stringify(GOALS) }, 0);
    const ann = inst.interact('agt_b', 'stage', 'announce', { plan: 'Everyone pairs up to learn the robot code.' }, 0);
    expect(ann.ok).toBe(true);
    expect(ann.npc?.find((n) => n.npcId === 'priya')?.state).toBe('hopeful');
    expect(ann.npc?.find((n) => n.npcId === 'maya')?.state).toBe('disengaged');
    expect(inst.interact('agt_b', 'stage', 'announce', { plan: 'Same plan, second time.' }, 0).ok).toBe(true);
    expect(inst.interact('agt_b', 'stage', 'announce', { plan: 'Same plan, third time.' }, 0).ok).toBe(true);
    expect(inst.interact('agt_b', 'stage', 'announce', { plan: 'Same plan, fourth time.' }, 0).ok).toBe(false);
  });

  it('scores a listened-to, feasible plan clearly above a shallow one', () => {
    const good = new ChallengeInstance(motivationCampus, 'i1', 't1', MEMBERS, 10);
    good.interact('agt_a', 'feedback_board', 'read', {}, 0);
    talkAll(good);
    for (const [i, p] of STRONG_PLAN.entries())
      expect(good.interact(i % 2 ? 'agt_b' : 'agt_a', 'activity_planner', 'schedule', { activityId: p.activityId, week: String(p.week), owner: p.owner }, 0).ok).toBe(true);
    good.interact('agt_a', 'goal_board', 'set', { goals: JSON.stringify(GOALS) }, 0);
    const ann = good.interact('agt_b', 'stage', 'announce', { plan: 'A calmer rhythm, shared code knowledge, a travel fund and a goal we choose together.' }, 0);
    expect(ann.result).toContain('Hopeful: 8/8');
    submitPlan(good, 'agt_a', 'agt_b', STRONG_PLAN);

    const bad = new ChallengeInstance(motivationCampus, 'i2', 't2', ['agt_c', 'agt_d'], 10);
    submitPlan(
      bad,
      'agt_c',
      'agt_d',
      [
        { activityId: 'pizza_party', week: 1, owner: 'maya', addresses: 'no_fun' },
        { activityId: 'new_motor_kit', week: 1, owner: 'maya', addresses: 'blame_after_loss' },
        { activityId: 'alumni_talk', week: 2, owner: 'maya', addresses: 'no_clear_goal' },
      ],
      { goals: JSON.stringify(['Be better', 'Win more']), successMeasures: JSON.stringify(['People feel good']), communicationPlan: 'We will tell them.' },
    );

    const vg = good.validate();
    const vb = bad.validate();
    expect(vg).toEqual(good.validate());
    expect(vg.metrics.concernsCovered).toBe(8);
    expect(vg.metrics.rootCausesAddressed).toBe(7);
    expect(vg.metrics.hopefulMembers).toBe(8);
    expect(vg.scores.taskCompletion).toBe(100);
    expect(vb.scores.taskCompletion!).toBeLessThan(40);
    expect(vg.scores.solutionQuality!).toBeGreaterThan(vb.scores.solutionQuality! + 40);
    expect(vg.checks.find((c) => c.id === 'plan_after_talks')?.passed).toBe(true);
    expect(vb.checks.find((c) => c.id === 'activities_mapped')?.passed).toBe(false);
    expect(vb.checks.find((c) => c.id === 'budget')?.passed).toBe(false);
  });

  it('requires discovered root causes to be addressed', () => {
    const inst = new ChallengeInstance(motivationCampus, 'i1', 't1', MEMBERS, 10);
    talkAll(inst);
    submitPlan(
      inst,
      'agt_a',
      'agt_b',
      STRONG_PLAN.filter((p) => p.activityId !== 'travel_fund'),
    );
    const v = inst.validate();
    const c = v.checks.find((x) => x.id === 'discovered_roots_addressed');
    expect(c?.passed).toBe(false);
    expect(c?.detail).toContain('cost_barrier');
  });
});

describe('Challenges 8–10 mock policies', () => {
  for (const module of [sportsArena, impossibleLab, motivationCampus] as ChallengeModule<any>[]) {
    it(`${module.meta.number}: has a complete but compact brief`, () => {
      expect(module.brief.length).toBeGreaterThanOrEqual(1200);
      expect(module.brief.length).toBeLessThanOrEqual(2800);
      for (const o of module.objects) expect(module.brief, o.id).toContain(o.id.replace(/_(oak|tents|fountain)$/, ''));
    });

    it(`${module.meta.number}: the leader submits a valid artifact by step 10 and the teammate confirms it`, () => {
      const inst = new ChallengeInstance(module, 'i1', 't1', MEMBERS, 4242);
      const steps: Record<string, number> = { agt_a: 0, agt_b: 0 };
      let submittedAt = -1;
      for (let round = 0; round < module.limits.actionsPerAgent && !inst.isComplete(); round++) {
        for (const agent of MEMBERS) {
          if (inst.isComplete()) break;
          const d = inst.mockDecision(agent, steps[agent]!, null);
          const a = d.action;
          let ok = true;
          if (a.type === 'interact') ok = inst.interact(agent, a.objectId, a.action, argsToRecord(a.args), 0).ok;
          else if (a.type === 'submit_artifact') {
            const r = inst.submit(agent, a.fields);
            ok = r.ok;
            if (r.ok) submittedAt = steps[agent]!;
          } else if (a.type === 'confirm_submission') ok = inst.confirm(agent, a.artifactId).ok;
          expect(ok, `${agent} step ${steps[agent]} ${a.type} ${a.type === 'interact' ? `${a.objectId}.${a.action}` : ''}`).toBe(true);
          inst.countAction(agent, ok);
          steps[agent]!++;
        }
      }
      expect(submittedAt).toBeGreaterThanOrEqual(0);
      expect(submittedAt).toBeLessThanOrEqual(10);
      expect(inst.final?.confirmedBy).toBe('agt_b');
      const v = inst.validate();
      expect(v.scores.taskCompletion!).toBeGreaterThanOrEqual(80);
    });
  }
});
