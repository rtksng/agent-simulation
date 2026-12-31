import { describe, expect, it } from 'vitest';
import { argsToRecord } from '@pixel/shared';
import { NavGrid, isAdjacentToRect } from '@pixel/sim-core';
import { ChallengeInstance, getChallenge, trustMaze } from '@pixel/challenge-engine';
import {
  MAP_READ_HEADER,
  MAZE_SIZE,
  MIN_NAVIGATOR_ACTIONS,
  SHORTEST_STEPS,
  TRUST_MAZE,
  generateMaze,
  mazeToEnv,
  planNavigator,
  remainingSteps,
  type C14State,
  type Direction,
  type NavigatorStep,
  type Tile,
} from '../src/challenges/c14-trust-maze';

const GUIDE = 'agt_g';
const NAV = 'agt_n';

function setup(withRoles = true): ChallengeInstance<C14State> {
  const inst = new ChallengeInstance(trustMaze, 'i1', 't1', [GUIDE, NAV], 7);
  if (withRoles) {
    expect(inst.claimRole(GUIDE, 'guide').ok).toBe(true);
    expect(inst.claimRole(NAV, 'navigator').ok).toBe(true);
  }
  return inst;
}

const move = (inst: ChallengeInstance<C14State>, direction: Direction, steps: number) =>
  inst.interact(NAV, 'navigator', 'move', { direction, steps: String(steps) }, 0);
const press = (inst: ChallengeInstance<C14State>) => inst.interact(NAV, 'navigator', 'activate_switch', {}, 0);

function perform(inst: ChallengeInstance<C14State>, step: NavigatorStep) {
  return step.kind === 'activate' ? press(inst) : move(inst, step.direction, step.steps);
}

function currentPlan(inst: ChallengeInstance<C14State>): NavigatorStep[] {
  const s = inst.state;
  const gm = (s.gatesOpen.A ? 1 : 0) | (s.gatesOpen.B ? 2 : 0);
  const cm = (s.checkpoints['1'] ? 1 : 0) | (s.checkpoints['2'] ? 2 : 0);
  return planNavigator(s.nav.x, s.nav.y, gm, cm);
}

function finishMaze(inst: ChallengeInstance<C14State>): void {
  for (let guard = 0; guard < 60 && !inst.state.exitReached; guard++) expect(perform(inst, currentPlan(inst)[0]!).ok).toBe(true);
  expect(inst.state.exitReached).toBe(true);
}

/** Independent single-step BFS (switch plates pressed on arrival) used to cross-check the module's shortest route. */
function independentShortest(): number {
  const { rows, entrance, exit, gates, switches, checkpoints } = TRUST_MAZE;
  const gateIds = ['A', 'B'] as const;
  type Node = { x: number; y: number; open: string; cps: string };
  const normalise = (n: Node): Node => {
    const open = gateIds.filter((g) => n.open.includes(g) || (switches[g][0] === n.x && switches[g][1] === n.y)).join('');
    const cps = (['1', '2'] as const).filter((c) => n.cps.includes(c) || (checkpoints[c][0] === n.x && checkpoints[c][1] === n.y)).join('');
    return { ...n, open, cps };
  };
  const start = normalise({ x: entrance[0], y: entrance[1], open: '', cps: '' });
  const id = (n: Node) => `${n.x},${n.y},${n.open},${n.cps}`;
  const dist = new Map<string, number>([[id(start), 0]]);
  const queue: Node[] = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    const d = dist.get(id(cur))!;
    if (cur.x === exit[0] && cur.y === exit[1] && cur.cps === '12') return d;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const x = cur.x + dx;
      const y = cur.y + dy;
      if (x < 0 || y < 0 || x >= MAZE_SIZE || y >= MAZE_SIZE || rows[y]![x] === '#') continue;
      const gate = gateIds.find((g) => gates[g][0] === x && gates[g][1] === y);
      if (gate && !cur.open.includes(gate)) continue;
      const nxt = normalise({ x, y, open: cur.open, cps: cur.cps });
      if (dist.has(id(nxt))) continue;
      dist.set(id(nxt), d + 1);
      queue.push(nxt);
    }
  }
  return Infinity;
}

function reachable(from: Tile, walls: Tile[]): Set<string> {
  const blocked = new Set(walls.map((t) => `${t[0]},${t[1]}`));
  const seen = new Set([`${from[0]},${from[1]}`]);
  const queue: Tile[] = [from];
  while (queue.length) {
    const [x, y] = queue.shift()!;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      const k = `${nx},${ny}`;
      if (nx < 0 || ny < 0 || nx >= MAZE_SIZE || ny >= MAZE_SIZE || TRUST_MAZE.rows[ny]![nx] === '#' || blocked.has(k) || seen.has(k)) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  return seen;
}

const has = (set: Set<string>, t: Tile) => set.has(`${t[0]},${t[1]}`);
/** Five or more map-like characters in a row, or a coordinate pair: neither may reach the navigator. */
const MAP_RUN = /[#.@ABab12XE*/]{5,}/;
const COORDINATE = /\(\d+,\s?\d+\)/;

describe('Challenge 14 — Trust and Communication Maze', () => {
  it('is registered as challenge 14 with guide and navigator roles', () => {
    const c = getChallenge(14);
    expect(c.meta.id).toBe('c14-trust-maze');
    expect(c.meta.theme).toBe('maze');
    expect(c.roles?.names).toEqual(['guide', 'navigator']);
    expect(c.brief.length).toBeGreaterThan(1200);
    expect(c.brief.length).toBeLessThan(2800);
    for (const row of TRUST_MAZE.rows) expect(c.brief).not.toContain(row);
  });

  it('builds one fixed maze from a constant seed and bakes it into the environment tiles', () => {
    expect(generateMaze()).toEqual(TRUST_MAZE);
    expect(TRUST_MAZE.rows).toHaveLength(MAZE_SIZE);
    for (const row of TRUST_MAZE.rows) expect(row).toMatch(/^[#.]{15}$/);
    const tiles = trustMaze.environment.tiles;
    for (let y = 0; y < MAZE_SIZE; y++)
      for (let x = 0; x < MAZE_SIZE; x++) {
        const [ex, ey] = mazeToEnv([x, y]);
        expect(tiles[ey]![ex]).toBe(TRUST_MAZE.rows[y]![x] === '#' ? 'h' : 'g');
      }
    // The navigator object's prop spans the maze, so the runtime never walks the navigator out before a move.
    const prop = trustMaze.environment.props.find((p) => p.objectId === 'navigator')!;
    for (let y = 0; y < MAZE_SIZE; y++) for (let x = 0; x < MAZE_SIZE; x++) expect(isAdjacentToRect({ x: mazeToEnv([x, y])[0], y: mazeToEnv([x, y])[1] }, prop)).toBe(true);
  });

  it('has a guaranteed, deterministic shortest route and gates that are true cut points', () => {
    expect(SHORTEST_STEPS).toBe(46);
    expect(independentShortest()).toBe(SHORTEST_STEPS);
    expect(remainingSteps(TRUST_MAZE.entrance[0], TRUST_MAZE.entrance[1], 0, 0)).toBe(SHORTEST_STEPS);
    expect(MIN_NAVIGATOR_ACTIONS).toBe(18);
    expect(planNavigator(0, TRUST_MAZE.entrance[1], 0, 0)).toEqual(planNavigator(0, TRUST_MAZE.entrance[1], 0, 0));
    const { gates, switches, checkpoints, entrance, exit } = TRUST_MAZE;
    const bothClosed = reachable(entrance, [gates.A, gates.B]);
    expect(has(bothClosed, switches.A)).toBe(true);
    expect(has(bothClosed, switches.B)).toBe(false);
    expect(has(bothClosed, checkpoints['1'])).toBe(false);
    expect(has(bothClosed, exit)).toBe(false);
    const onlyB = reachable(entrance, [gates.B]);
    expect(has(onlyB, switches.B)).toBe(true);
    expect(has(onlyB, checkpoints['1'])).toBe(true);
    expect(has(onlyB, checkpoints['2'])).toBe(false);
    expect(has(onlyB, exit)).toBe(false);
    expect(has(reachable(entrance, []), exit)).toBe(true);
  });

  it('keeps the map away from the navigator: permission and context', () => {
    const inst = setup(false);
    // Before roles are claimed nobody sees the map or the tower controls.
    for (const agent of [GUIDE, NAV]) {
      expect(inst.observe(agent)).not.toMatch(MAP_RUN);
      expect(inst.visibleObjects(agent).map((o) => o.id)).not.toContain('guide_map');
    }
    expect(inst.claimRole(GUIDE, 'guide').ok).toBe(true);
    expect(inst.claimRole(NAV, 'navigator').ok).toBe(true);
    const before = JSON.stringify(inst.state);
    expect(inst.visibleObjects(NAV).map((o) => o.id)).toEqual(['navigator', 'route_logbook']);
    expect(inst.canPerceiveObject(NAV, 'guide_map')).toBe(false);
    expect(inst.interact(NAV, 'guide_map', 'read', {}, 0).ok).toBe(false);
    expect(inst.interact(NAV, 'guide_map', 'place_marker', { x: '1', y: '3', symbol: 'star' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);

    const navView = inst.observe(NAV);
    expect(navView).toContain('NAVIGATOR VIEW');
    expect(navView).not.toMatch(MAP_RUN);
    expect(navView).not.toMatch(COORDINATE);
    const navContext = JSON.stringify(inst.visibleObjects(NAV));
    expect(navContext).not.toMatch(MAP_RUN);
    expect(navContext).not.toMatch(COORDINATE);
    for (const row of TRUST_MAZE.rows) expect(navContext + navView).not.toContain(row);

    // Moving reveals surroundings only; public summaries and patches carry no map or coordinates.
    const out = move(inst, 'east', 3);
    expect(out.ok).toBe(true);
    expect(out.result).not.toMatch(MAP_RUN);
    expect(`${out.summary} ${JSON.stringify(out.publicPatch)}`).not.toMatch(COORDINATE);
    expect(inst.observe(NAV)).not.toMatch(MAP_RUN);
    expect(inst.notesFor(NAV)).toEqual([]);
  });

  it('gives the guide the full map in its context and through guide_map.read', () => {
    const inst = setup();
    const lines = inst
      .observe(GUIDE)
      .split('\n')
      .map((l) => /^\s*(\d+) {2}([#.@ABab12XE*/]{15})$/.exec(l))
      .filter((m): m is RegExpExecArray => m !== null);
    expect(lines).toHaveLength(MAZE_SIZE);
    for (const m of lines) expect(m[2]!.replace(/[@ABab12XE*/]/g, '.')).toBe(TRUST_MAZE.rows[Number(m[1])]);
    expect(inst.observe(GUIDE)).toContain(`(${TRUST_MAZE.exit[0]},${TRUST_MAZE.exit[1]})`);
    const read = inst.interact(GUIDE, 'guide_map', 'read', {}, 0);
    expect(read.ok).toBe(true);
    expect(read.result.startsWith(MAP_READ_HEADER)).toBe(true);
    for (const row of [TRUST_MAZE.rows[0]!, TRUST_MAZE.rows[MAZE_SIZE - 1]!]) expect(read.result).toContain(row);
    expect(inst.notesFor(GUIDE).map((n) => n.key)).toEqual(['maze.key_points']);
    expect(inst.notesFor(NAV)).toEqual([]);
    expect(inst.state.mapReads).toBe(1);
  });

  it('enforces the roles: exclusive claims, guide cannot walk, navigator cannot hang lanterns', () => {
    const inst = new ChallengeInstance(trustMaze, 'i1', 't1', [GUIDE, NAV], 7);
    expect(inst.claimRole(GUIDE, 'guide').ok).toBe(true);
    expect(inst.claimRole(NAV, 'guide').ok).toBe(false);
    expect(inst.claimRole(NAV, 'pilot').ok).toBe(false);
    expect(inst.claimRole(NAV, 'navigator').ok).toBe(true);
    const before = JSON.stringify(inst.state);
    expect(inst.interact(GUIDE, 'navigator', 'move', { direction: 'east', steps: '2' }, 0).ok).toBe(false);
    expect(inst.interact(GUIDE, 'navigator', 'activate_switch', {}, 0).ok).toBe(false);
    expect(inst.interact(NAV, 'navigator', 'move', { direction: 'east', steps: '6' }, 0).ok).toBe(false);
    expect(inst.interact(NAV, 'navigator', 'move', { direction: 'up', steps: '1' }, 0).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
  });

  it('stops at hedges and the maze edge and counts wall bumps', () => {
    const inst = setup();
    const start = { ...inst.state.nav };
    const north = move(inst, 'north', 1);
    expect(north.ok).toBe(true);
    expect(north.result).toContain('wall bump');
    expect(north.moveActor).toBeUndefined();
    expect(inst.state.nav).toEqual(start);
    expect(move(inst, 'west', 2).ok).toBe(true);
    expect(inst.state.nav).toEqual(start);
    expect(inst.state.wallBumps).toBe(2);
    expect(inst.state.steps).toBe(0);
    // A partial move: two steps south, then a hedge.
    expect(move(inst, 'east', 1).ok).toBe(true);
    const partial = move(inst, 'south', 5);
    expect(partial.result).toContain('You walk 2 steps south');
    expect(inst.state.nav).toEqual({ x: 1, y: 5 });
    expect(inst.state.wallBumps).toBe(3);
    expect(inst.state.steps).toBe(3);
  });

  it('opens a gate only after its switch plate is pressed', () => {
    const inst = setup();
    const { gates, switches, checkpoints } = TRUST_MAZE;
    expect(gates.A).toEqual([6, 3]);
    expect(move(inst, 'east', 5).ok).toBe(true);
    const blocked = move(inst, 'east', 1);
    expect(blocked.ok).toBe(true);
    expect(blocked.result).toContain('Closed gate A');
    expect(inst.state.nav).toEqual({ x: 5, y: 3 });
    expect(inst.state.gateStops).toBe(1);
    // Pressing where there is no plate is refused without any change.
    const before = JSON.stringify(inst.state);
    expect(press(inst).ok).toBe(false);
    expect(JSON.stringify(inst.state)).toBe(before);
    // Walk to plate a, press it, and pass gate A.
    expect(switches.A).toEqual([1, 5]);
    move(inst, 'west', 4);
    move(inst, 'south', 2);
    expect(inst.observe(NAV)).toContain('switch plate a (not pressed)');
    expect(press(inst).ok).toBe(true);
    expect(inst.state.gatesOpen).toEqual({ A: true, B: false });
    expect(press(inst).ok).toBe(false);
    move(inst, 'north', 2);
    move(inst, 'east', 5);
    expect(inst.state.nav).toEqual({ x: gates.A[0], y: gates.A[1] });
    // Gate B stays closed until plate b is pressed.
    move(inst, 'east', 1);
    move(inst, 'north', 2);
    move(inst, 'east', 5);
    move(inst, 'east', 1);
    move(inst, 'south', 2);
    expect(move(inst, 'south', 1).result).toContain('Closed gate B');
    move(inst, 'north', 2);
    move(inst, 'west', 5);
    move(inst, 'west', 5);
    expect(inst.state.nav).toEqual({ x: switches.B[0], y: switches.B[1] });
    expect(inst.state.checkpoints['1']).toBe(true); // passed on the way
    expect(checkpoints['1']).toEqual([5, 1]);
    expect(press(inst).ok).toBe(true);
    move(inst, 'east', 5);
    move(inst, 'east', 5);
    expect(move(inst, 'south', 5).result).toContain('You walk 5 steps south');
    expect(inst.state.nav).toEqual({ x: 13, y: 6 });
  });

  it('animates the navigator sprite along exactly the tiles walked', () => {
    const inst = setup();
    const env = trustMaze.environment;
    const first = move(inst, 'east', 3);
    const entrance = mazeToEnv(TRUST_MAZE.entrance);
    expect(first.moveActor?.path).toEqual([
      [entrance[0] - 1, entrance[1]],
      entrance,
      [entrance[0] + 1, entrance[1]],
      [entrance[0] + 2, entrance[1]],
      [entrance[0] + 3, entrance[1]],
    ]);
    // The first tile is where the runtime brings the navigator from the spawn points (nearest tile next to the maze).
    const grid = NavGrid.fromEnvironment(env);
    const prop = env.props.find((p) => p.objectId === 'navigator')!;
    for (const sp of env.spawnPoints) {
      const best = grid
        .interactionTiles(prop)
        .map((t) => ({ t, p: grid.findPath(sp, t) }))
        .filter((c) => c.p)
        .sort((a, b) => a.p!.length - b.p!.length)[0]!;
      expect([best.t.x, best.t.y]).toEqual(first.moveActor!.path[0]);
    }
    for (const [x, y] of first.moveActor!.path.slice(1)) expect(env.tiles[y]![x]).toBe('g');
    const second = move(inst, 'south', 1);
    expect(second.moveActor?.path[0]).toEqual([entrance[0] + 3, entrance[1]]);
    expect(move(inst, 'west', 1).moveActor).toBeUndefined(); // hedge right away
  });

  it('shows lanterns to the navigator only within two tiles', () => {
    const inst = setup();
    expect(inst.interact(GUIDE, 'guide_map', 'place_marker', { x: '2', y: '3', symbol: 'arrow_east' }, 0).ok).toBe(true);
    expect(inst.interact(GUIDE, 'guide_map', 'place_marker', { x: '13', y: '13', symbol: 'stop' }, 0).ok).toBe(true);
    const view = inst.observe(NAV);
    expect(view).toContain('lantern "arrow_east" 2 east');
    expect(view).not.toContain('"stop"');
    const before = JSON.stringify(inst.state);
    expect(inst.interact(GUIDE, 'guide_map', 'place_marker', { x: '0', y: '0', symbol: 'star' }, 0).ok).toBe(false); // hedge
    expect(inst.interact(GUIDE, 'guide_map', 'place_marker', { x: '15', y: '3', symbol: 'star' }, 0).ok).toBe(false); // off the map
    expect(JSON.stringify(inst.state)).toBe(before);
    for (const x of ['1', '2', '3', '4']) expect(inst.interact(GUIDE, 'guide_map', 'place_marker', { x, y: '1', symbol: 'star' }, 0).ok).toBe(true);
    expect(inst.interact(GUIDE, 'guide_map', 'place_marker', { x: '5', y: '1', symbol: 'star' }, 0).ok).toBe(false); // 6 lanterns max
    expect(inst.state.markers).toHaveLength(6);
  });

  it('completes from state alone along the optimal plan and validates without an artifact', () => {
    const inst = setup();
    expect(inst.interact(GUIDE, 'guide_map', 'read', {}, 0).ok).toBe(true);
    const plan = currentPlan(inst);
    expect(plan).toHaveLength(MIN_NAVIGATOR_ACTIONS);
    plan.forEach((step, i) => {
      expect(inst.isComplete()).toBe(false);
      const out = perform(inst, step);
      expect(out.ok, `step ${i}`).toBe(true);
    });
    expect(inst.isComplete()).toBe(true);
    expect(inst.state.steps).toBe(SHORTEST_STEPS);
    expect(move(inst, 'west', 1).ok).toBe(false);
    const v = inst.validate();
    expect(v).toEqual(inst.validate());
    expect(v.metrics.exitReached).toBe(true);
    expect(v.metrics.pathEfficiency).toBe(100);
    expect(v.scores.taskCompletion).toBe(100);
    expect(v.scores.solutionQuality).toBe(100);
    expect(v.checks.find((c) => c.id === 'route_notes')).toBeUndefined();
    expect(v.checks.every((c) => c.passed)).toBe(true);
  });

  it('scores a clean route above one with bumps and wrong turns, and records the recovery', () => {
    const clean = setup();
    clean.interact(GUIDE, 'guide_map', 'read', {}, 0);
    finishMaze(clean);
    const messy = setup();
    messy.interact(GUIDE, 'guide_map', 'read', {}, 0);
    move(messy, 'north', 1); // bump
    move(messy, 'east', 5);
    move(messy, 'east', 1); // closed gate
    move(messy, 'east', 2); // closed gate again
    finishMaze(messy);
    const a = clean.validate();
    const b = messy.validate();
    expect(b.metrics.exitReached).toBe(true);
    expect(b.metrics.wrongTurns as number).toBeGreaterThan(0);
    expect(b.checks.find((c) => c.id === 'recovered')?.passed).toBe(true);
    expect(a.metrics.pathEfficiency as number).toBeGreaterThan(b.metrics.pathEfficiency as number);
    expect(a.scores.resourceEfficiency!).toBeGreaterThan(b.scores.resourceEfficiency!);
    expect(a.scores.solutionQuality!).toBeGreaterThanOrEqual(b.scores.solutionQuality!);
  });

  it('mock policy splits the roles, always finishes within the limits and varies with the seed', () => {
    const stepCounts = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) {
      const inst = new ChallengeInstance(trustMaze, 'i1', 't1', ['agt_a', 'agt_b'], seed);
      const last: Record<string, string | null> = { agt_a: null, agt_b: null };
      const steps: Record<string, number> = { agt_a: 0, agt_b: 0 };
      for (let round = 0; round < trustMaze.limits.actionsPerAgent * 2 && !inst.isComplete(); round++) {
        for (const agent of inst.members) {
          if (inst.isComplete() || inst.actionsLeft(agent) <= 0) continue;
          const a = inst.mockDecision(agent, steps[agent]!++, last[agent]!).action;
          let ok = true;
          let result = '';
          if (a.type === 'interact') {
            const r = inst.interact(agent, a.objectId, a.action, argsToRecord(a.args), 0);
            ok = r.ok;
            result = r.result;
          } else if (a.type === 'claim_role') ok = inst.claimRole(agent, a.role).ok;
          inst.countAction(agent, ok);
          last[agent] = result;
        }
      }
      expect(inst.isComplete(), `seed ${seed}`).toBe(true);
      expect(inst.roles).toEqual({ agt_a: 'guide', agt_b: 'navigator' });
      expect(inst.counters.actionsUsed.agt_b!).toBeLessThanOrEqual(trustMaze.limits.actionsPerAgent);
      stepCounts.add(inst.state.steps);
    }
    expect(stepCounts.size).toBeGreaterThan(1);
  });

  it('accepts optional route notes and checks the claim against the maze state', () => {
    const inst = setup();
    move(inst, 'east', 5);
    const r = inst.submit(GUIDE, [
      { name: 'reachedExit', value: 'no' },
      { name: 'routeNotes', value: 'We stopped at gate A: the navigator walked east five tiles and the gate was still closed.' },
    ]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(inst.confirm(NAV, r.artifactId).ok).toBe(true);
    expect(inst.isComplete()).toBe(true);
    const v = inst.validate();
    expect(v.checks.find((c) => c.id === 'honest_claim')?.passed).toBe(true);
    expect(v.checks.find((c) => c.id === 'route_notes')?.passed).toBe(true);
    expect(v.checks.find((c) => c.id === 'exit_reached')?.passed).toBe(false);
    expect(v.scores.taskCompletion!).toBeLessThan(50);
  });
});
