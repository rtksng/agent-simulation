import { describe, expect, it } from 'vitest';
import { NavGrid, validateEnvironment } from '@pixel/sim-core';
import { DecisionSchema, argsToRecord } from '@pixel/shared';
import { CHALLENGES, ChallengeInstance, SOCIETY_ENVIRONMENT, getChallenge, workstationSeat, SPECTATOR_SEATS } from '@pixel/challenge-engine';

describe('society environment', () => {
  it('is valid and every location, spawn point and desk seat is reachable', () => {
    expect(validateEnvironment(SOCIETY_ENVIRONMENT)).toEqual([]);
    const grid = NavGrid.fromEnvironment(SOCIETY_ENVIRONMENT);
    const start = SOCIETY_ENVIRONMENT.spawnPoints[0]!;
    for (const sp of SOCIETY_ENVIRONMENT.spawnPoints) expect(grid.findPath(start, sp), `spawn ${JSON.stringify(sp)}`).not.toBeNull();
    for (let i = 0; i < 14; i++) expect(grid.findPath(start, workstationSeat(i)), `desk ${i}`).not.toBeNull();
    for (const seat of SPECTATOR_SEATS) expect(grid.findPath(start, seat), `seat ${JSON.stringify(seat)}`).not.toBeNull();
    for (const z of SOCIETY_ENVIRONMENT.zones) {
      const centre = grid.nearestWalkable({ x: z.rect.x + Math.floor(z.rect.w / 2), y: z.rect.y + Math.floor(z.rect.h / 2) });
      expect(centre, z.id).not.toBeNull();
      expect(grid.findPath(start, centre!), z.id).not.toBeNull();
    }
  });
});

describe('all challenge modules', () => {
  it('registers fifteen challenges in order', () => {
    expect(CHALLENGES.map((c) => c.meta.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  });

  for (const module of CHALLENGES) {
    describe(`${module.meta.number}. ${module.meta.title}`, () => {
      it('has a valid environment where every interactive object is reachable', () => {
        expect(validateEnvironment(module.environment)).toEqual([]);
        const grid = NavGrid.fromEnvironment(module.environment);
        const start = module.environment.spawnPoints[0]!;
        expect(grid.isWalkable(start.x, start.y)).toBe(true);
        for (const obj of module.objects) {
          const prop = module.environment.props.find((p) => p.objectId === obj.id);
          expect(prop, `prop for object ${obj.id}`).toBeDefined();
          const tiles = grid.interactionTiles(prop!);
          expect(tiles.some((t) => grid.findPath(start, t) !== null), `object ${obj.id} reachable`).toBe(true);
        }
      });

      it('creates identical initial state for every team (same seed)', () => {
        const a = new ChallengeInstance(module, 'i1', 't1', ['agt_a', 'agt_b'], 1234);
        const b = new ChallengeInstance(module, 'i2', 't2', ['agt_c', 'agt_d'], 1234);
        expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
      });

      it('completes under the mock policy and validates deterministically', () => {
        const inst = new ChallengeInstance(module, 'i1', 't1', ['agt_a', 'agt_b'], 42);
        let last: Record<string, string | null> = { agt_a: null, agt_b: null };
        const steps: Record<string, number> = { agt_a: 0, agt_b: 0 };
        for (let round = 0; round < module.limits.actionsPerAgent * 2 && !inst.isComplete(); round++) {
          for (const agent of inst.members) {
            if (inst.isComplete() || inst.actionsLeft(agent) <= 0) continue;
            const d = inst.mockDecision(agent, steps[agent]!, last[agent]!);
            expect(DecisionSchema.safeParse(d).success).toBe(true);
            steps[agent]!++;
            const a = d.action;
            let ok = true;
            let result = '';
            if (a.type === 'interact') {
              const r = inst.interact(agent, a.objectId, a.action, argsToRecord(a.args), 0);
              ok = r.ok;
              result = r.result;
            } else if (a.type === 'submit_artifact') {
              const r = inst.submit(agent, a.fields);
              ok = r.ok;
              result = r.ok ? `submitted ${r.artifactId}` : r.error;
            } else if (a.type === 'confirm_submission') {
              const r = inst.confirm(agent, a.artifactId);
              ok = r.ok;
            } else if (a.type === 'claim_role') {
              const r = inst.claimRole(agent, a.role);
              ok = r.ok;
            }
            inst.countAction(agent, ok);
            last = { ...last, [agent]: result };
          }
        }
        inst.finalizePending();
        expect(inst.isComplete(), 'instance completes').toBe(true);
        const v1 = inst.validate();
        const v2 = inst.validate();
        expect(v1).toEqual(v2);
        expect(v1.checks.length).toBeGreaterThan(0);
        for (const s of Object.values(v1.scores)) expect(s).toBeGreaterThanOrEqual(0);
      });
    });
  }
});

describe('Challenge 1 rules', () => {
  const c1 = getChallenge(1);
  it('rejects unknown objects, unknown actions and missing args without changing state', () => {
    const inst = new ChallengeInstance(c1, 'i1', 't1', ['agt_a', 'agt_b'], 7);
    const before = JSON.stringify(inst.state);
    expect(inst.interact('agt_a', 'teleporter', 'use', {}, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'seat_mara', 'dance', {}, 0).ok).toBe(false);
    expect(inst.interact('agt_a', 'seat_mara', 'ask', {}, 0).ok).toBe(false);
    expect(inst.interact('agt_z', 'seat_mara', 'ask', { topic: 'schedule' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
  });

  it('reveals deeper answers on repeated questions and keeps findings private to the asker', () => {
    const inst = new ChallengeInstance(c1, 'i1', 't1', ['agt_a', 'agt_b'], 7);
    const first = inst.interact('agt_a', 'seat_mara', 'ask', { topic: 'deal_breakers' }, 0);
    const second = inst.interact('agt_a', 'seat_mara', 'ask', { topic: 'deal_breakers' }, 0);
    expect(first.ok && second.ok).toBe(true);
    expect(second.result).not.toBe(first.result);
    expect(inst.notesFor('agt_a').length).toBe(2);
    expect(inst.notesFor('agt_b').length).toBe(0);
  });

  it('scores an agreement both housemates accept above one that violates hard requirements', () => {
    const good = new ChallengeInstance(c1, 'i1', 't1', ['agt_a', 'agt_b'], 7);
    const r = good.submit('agt_a', [
      { name: 'practice', value: 'studio_plus_muted' },
      { name: 'quiet', value: 'nightly' },
      { name: 'guests', value: 'notice_weekdays' },
      { name: 'chores', value: 'rota' },
      { name: 'costs', value: 'split_70_30' },
      { name: 'explanation', value: 'Mara keeps protected sleep after shifts; Theo still practises over ten hours a week in a rented room and at home with a mute.' },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(good.confirm('agt_b', r.artifactId).ok).toBe(true);
    const bad = new ChallengeInstance(c1, 'i2', 't2', ['agt_c', 'agt_d'], 7);
    const r2 = bad.submit('agt_c', [
      { name: 'practice', value: 'anytime' },
      { name: 'quiet', value: 'none' },
      { name: 'guests', value: 'anytime' },
      { name: 'chores', value: 'own_dishes' },
      { name: 'costs', value: 'none' },
      { name: 'explanation', value: 'Everyone does what they want and the problems will solve themselves eventually somehow.' },
    ]);
    expect(r2.ok).toBe(true);
    if (r2.ok) bad.confirm('agt_d', r2.artifactId);
    const vg = good.validate();
    const vb = bad.validate();
    expect(vg.metrics.maraAccepts).toBe(true);
    expect(vg.metrics.theoAccepts).toBe(true);
    expect(vb.metrics.maraAccepts).toBe(false);
    expect(vg.scores.taskCompletion!).toBeGreaterThan(vb.scores.taskCompletion!);
  });

  it('requires the teammate (not the submitter) to confirm', () => {
    const inst = new ChallengeInstance(c1, 'i1', 't1', ['agt_a', 'agt_b'], 7);
    const r = inst.submit('agt_a', [
      { name: 'practice', value: 'weekday_afternoons' },
      { name: 'quiet', value: 'shift_sleep' },
      { name: 'guests', value: 'notice_weekdays' },
      { name: 'chores', value: 'rota' },
      { name: 'costs', value: 'none' },
      { name: 'explanation', value: 'Weekday afternoons and weekend mornings for practice, with Mara\'s sleep block protected on shift days.' },
    ]);
    if (!r.ok) throw new Error(r.error);
    expect(inst.confirm('agt_a', r.artifactId).ok).toBe(false);
    expect(inst.confirm('agt_b', r.artifactId).ok).toBe(true);
    expect(inst.isComplete()).toBe(true);
  });
});
