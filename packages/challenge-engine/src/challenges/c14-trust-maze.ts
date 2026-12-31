import { z } from 'zod';
import type { Decision } from '@pixel/shared';
import { MapBuilder, Rng, type PropPlacement } from '@pixel/sim-core';
import { defineChallenge, type ActionResult, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, pct, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 14 — Trust and Communication Maze (docs/09-challenges.md §14).
 *
 * The guide watches from the observation tower and sees the whole maze; the navigator walks inside the hedge maze and
 * only perceives its 3×3 surroundings, nearby lantern markers and a compass. ONE fixed maze is generated at module
 * load from a constant seed, baked into the environment tiles (hedges 'h', gravel 'g') and solved by BFS for scoring.
 * Completion is measured from state: the navigator steps onto the exit after visiting both checkpoints.
 *
 * Information asymmetry is enforced twice: guide-only objects/actions (permission) and role-aware observe() text
 * (context). Public object state, summaries and patches never contain the map or coordinates.
 *
 * Runtime integration: the `navigator` object's prop covers the whole maze footprint (non-blocking), so the runtime's
 * proximity check passes anywhere inside the maze and the navigator is never walked back out before a move; every
 * move returns `moveActor.path` (environment tiles, starting where the navigator stood). Gate props are blocking, so
 * runtime path-finding (`move_to`) cannot cut through gates; gate state lives in the challenge state.
 */

// ───────────────────────── Maze model ─────────────────────────

export type Tile = readonly [number, number];
export type Direction = 'north' | 'east' | 'south' | 'west';
export type GateId = 'A' | 'B';
export type CheckpointId = '1' | '2';
export type MarkerSymbol = 'star' | 'arrow_north' | 'arrow_east' | 'arrow_south' | 'arrow_west' | 'stop';

export const MAZE_SIZE = 15;
export const MAX_MOVE_STEPS = 5;
export const MARKER_LIMIT = 6;
/** Lantern markers are visible to the navigator within this Chebyshev distance (their glow carries over hedges). */
export const MARKER_VIEW_RADIUS = 2;
export const DIRECTIONS: readonly Direction[] = ['north', 'east', 'south', 'west'];
export const GATE_IDS: readonly GateId[] = ['A', 'B'];
export const CHECKPOINT_IDS: readonly CheckpointId[] = ['1', '2'];
export const MARKER_SYMBOLS: readonly MarkerSymbol[] = ['star', 'arrow_north', 'arrow_east', 'arrow_south', 'arrow_west', 'stop'];
const DELTA: Record<Direction, Tile> = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };
/** Neighbour order shared by generation, BFS and planning (north, east, south, west). */
const NEIGHBOURS: readonly Tile[] = DIRECTIONS.map((d) => DELTA[d]);

/** Generation parameters. The seed was chosen offline for a readable maze: long corridors, short detours. */
export const MAZE_GENERATION = {
  seed: 5,
  straightBias: 0.5,
  extraLoops: 3,
  entranceRow: 3,
  exitRow: 11,
  gateFractions: [0.33, 0.68],
} as const;

export interface MazeLayout {
  seed: number;
  /** 15 rows of 15 characters: '#' hedge, '.' path. */
  rows: readonly string[];
  entrance: Tile;
  exit: Tile;
  gates: Readonly<Record<GateId, Tile>>;
  /** Switch plate that opens the gate with the same id (shown as a lowercase letter). */
  switches: Readonly<Record<GateId, Tile>>;
  checkpoints: Readonly<Record<CheckpointId, Tile>>;
}

type CharGrid = string[][];
/** A neighbouring cell the generator may carve into, with the direction it lies in. */
type CarveOption = { x: number; y: number; dx: number; dy: number };
const key = (x: number, y: number) => `${x},${y}`;

function gridBfs(g: CharGrid, from: Tile, blocked: ReadonlySet<string>): { dist: Map<string, number>; prev: Map<string, string> } {
  const dist = new Map<string, number>([[key(from[0], from[1]), 0]]);
  const prev = new Map<string, string>();
  const queue: Tile[] = [from];
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i]!;
    const d = dist.get(key(x, y))!;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx;
      const ny = y + dy;
      const nk = key(nx, ny);
      if (nx < 0 || ny < 0 || nx >= MAZE_SIZE || ny >= MAZE_SIZE || g[ny]![nx] === '#' || blocked.has(nk) || dist.has(nk)) continue;
      dist.set(nk, d + 1);
      prev.set(nk, key(x, y));
      queue.push([nx, ny]);
    }
  }
  return { dist, prev };
}

function gridRoute(g: CharGrid, from: Tile, to: Tile): Tile[] {
  const { prev } = gridBfs(g, from, new Set());
  const start = key(from[0], from[1]);
  const out: Tile[] = [];
  let cur: string | undefined = key(to[0], to[1]);
  while (cur !== undefined) {
    const [x, y] = cur.split(',').map(Number) as [number, number];
    out.push([x, y]);
    if (cur === start) break;
    cur = prev.get(cur);
  }
  return out.reverse();
}

/**
 * Deterministic maze generator: a straight-biased depth-first perfect maze (unique route = guaranteed path), two gates
 * on that route at about one and two thirds, a few extra loops that never cross a gate (gates stay true cut points),
 * then switch plates and checkpoints in side passages 2–4 tiles off the route.
 */
export function generateMaze(seed: number = MAZE_GENERATION.seed): MazeLayout {
  const rng = new Rng(seed);
  const n = MAZE_SIZE;
  const cells = (n - 1) / 2;
  const { entranceRow, exitRow } = MAZE_GENERATION;
  const g: CharGrid = Array.from({ length: n }, () => Array.from({ length: n }, () => '#'));

  // 1. Perfect maze over 7×7 cells (cell (cx, cy) is tile (2cx+1, 2cy+1)).
  const startCell: Tile = [0, (entranceRow - 1) / 2];
  const seen = new Set<string>([key(startCell[0], startCell[1])]);
  const stack: Tile[] = [startCell];
  let last: Tile | null = null;
  g[entranceRow]![1] = '.';
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1]!;
    const options: CarveOption[] = NEIGHBOURS.map(([dx, dy]) => ({ x: cx + dx, y: cy + dy, dx, dy })).filter(
      (o) => o.x >= 0 && o.y >= 0 && o.x < cells && o.y < cells && !seen.has(key(o.x, o.y)),
    );
    if (options.length === 0) {
      stack.pop();
      last = null;
      continue;
    }
    const prevDir: Tile | null = last;
    const straight: CarveOption | undefined = prevDir ? options.find((o) => o.dx === prevDir[0] && o.dy === prevDir[1]) : undefined;
    const next: CarveOption = straight && rng.next() < MAZE_GENERATION.straightBias ? straight : rng.pick(options);
    last = [next.dx, next.dy];
    g[cy * 2 + 1 + next.dy]![cx * 2 + 1 + next.dx] = '.';
    g[next.y * 2 + 1]![next.x * 2 + 1] = '.';
    seen.add(key(next.x, next.y));
    stack.push([next.x, next.y]);
  }
  g[entranceRow]![0] = '.';
  g[exitRow]![n - 1] = '.';
  const entrance: Tile = [0, entranceRow];
  const exit: Tile = [n - 1, exitRow];

  // 2. Gates on passage tiles of the unique route.
  const route = gridRoute(g, entrance, exit);
  const passages = route
    .map((p, i) => ((p[0] % 2) + (p[1] % 2) === 1 && p[0] > 0 && p[0] < n - 1 ? i : -1))
    .filter((i) => i > 2 && i < route.length - 3);
  const nearest = (f: number) => passages.reduce((best, i) => (Math.abs(i - f * route.length) < Math.abs(best - f * route.length) ? i : best), passages[0]!);
  const gateA = route[nearest(MAZE_GENERATION.gateFractions[0])]!;
  const gateB = route[nearest(MAZE_GENERATION.gateFractions[1])]!;

  // 3. Regions separated by the gates: 0 = before A, 1 = between A and B, 2 = after B.
  const r0 = gridBfs(g, entrance, new Set([key(gateA[0], gateA[1]), key(gateB[0], gateB[1])])).dist;
  const r01 = gridBfs(g, entrance, new Set([key(gateB[0], gateB[1])])).dist;
  const regionOf = (t: Tile) => (r0.has(key(t[0], t[1])) ? 0 : r01.has(key(t[0], t[1])) ? 1 : 2);

  // 4. A few loops, only between cells of the same region.
  const walls: Array<{ wall: Tile; a: Tile; b: Tile }> = [];
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      if (g[y]![x] !== '#' || (x % 2) + (y % 2) !== 1) continue;
      walls.push(x % 2 === 0 ? { wall: [x, y], a: [x - 1, y], b: [x + 1, y] } : { wall: [x, y], a: [x, y - 1], b: [x, y + 1] });
    }
  const shuffled = walls
    .map((w) => ({ w, r: rng.next() }))
    .sort((p, q) => p.r - q.r)
    .map((o) => o.w);
  let added = 0;
  for (const w of shuffled) {
    if (added >= MAZE_GENERATION.extraLoops) break;
    if (regionOf(w.a) === regionOf(w.b)) {
      g[w.wall[1]]![w.wall[0]] = '.';
      added++;
    }
  }

  // 5. Switch plates and checkpoints in side passages off the (gate-free) shortest route.
  const mainRoute = gridRoute(g, entrance, exit);
  const onRoute = new Set(mainRoute.map((t) => key(t[0], t[1])));
  const candidates: Array<{ tile: Tile; d: number; region: number; degree: number }> = [];
  for (let y = 1; y < n; y += 2)
    for (let x = 1; x < n; x += 2) {
      if (onRoute.has(key(x, y))) continue;
      const { dist } = gridBfs(g, [x, y], new Set());
      let d = Infinity;
      for (const k of onRoute) {
        const v = dist.get(k);
        if (v !== undefined && v < d) d = v;
      }
      const degree = NEIGHBOURS.filter(([dx, dy]) => g[y + dy]![x + dx] !== '#').length;
      candidates.push({ tile: [x, y], d, region: regionOf([x, y]), degree });
    }
  const choose = (region: number, exclude: Tile[]) =>
    candidates
      .filter((c) => c.region === region && c.d >= 2 && c.d <= 4 && !exclude.some((e) => e[0] === c.tile[0] && e[1] === c.tile[1]))
      .sort((p, q) => p.degree - q.degree || q.d - p.d || p.tile[1] - q.tile[1] || p.tile[0] - q.tile[0])[0];
  const switchA = choose(0, []);
  const switchB = choose(1, []);
  const checkpoint1 = switchB ? (choose(1, [switchB.tile]) ?? choose(0, switchA ? [switchA.tile] : [])) : undefined;
  const checkpoint2 = choose(2, []);
  if (!switchA || !switchB || !checkpoint1 || !checkpoint2) throw new Error(`Maze seed ${seed} cannot place switch plates and checkpoints`);
  return {
    seed,
    rows: g.map((r) => r.join('')),
    entrance,
    exit,
    gates: { A: gateA, B: gateB },
    switches: { A: switchA.tile, B: switchB.tile },
    checkpoints: { '1': checkpoint1.tile, '2': checkpoint2.tile },
  };
}

/** The one fixed maze used by every instance of Challenge 14. */
export const TRUST_MAZE: MazeLayout = generateMaze();
const M = TRUST_MAZE;

const TILE_COUNT = MAZE_SIZE * MAZE_SIZE;
const tileIndex = (x: number, y: number) => y * MAZE_SIZE + x;
const GATE_BIT = new Uint8Array(TILE_COUNT);
const SWITCH_BIT = new Uint8Array(TILE_COUNT);
const CHECKPOINT_BIT = new Uint8Array(TILE_COUNT);
GATE_IDS.forEach((id, i) => {
  GATE_BIT[tileIndex(M.gates[id][0], M.gates[id][1])] = 1 << i;
  SWITCH_BIT[tileIndex(M.switches[id][0], M.switches[id][1])] = 1 << i;
});
CHECKPOINT_IDS.forEach((id, i) => (CHECKPOINT_BIT[tileIndex(M.checkpoints[id][0], M.checkpoints[id][1])] = 1 << i));
const ALL_CHECKPOINTS = (1 << CHECKPOINT_IDS.length) - 1;
const EXIT_INDEX = tileIndex(M.exit[0], M.exit[1]);
/** Planner state = tile × gate mask (2 bits) × checkpoint mask (2 bits). */
const STATE_COUNT = TILE_COUNT * 16;
const encode = (tile: number, gateMask: number, cpMask: number) => (tile << 4) | (gateMask << 2) | cpMask;

const inMaze = (x: number, y: number) => x >= 0 && y >= 0 && x < MAZE_SIZE && y < MAZE_SIZE;
const isPath = (x: number, y: number) => inMaze(x, y) && M.rows[y]![x] === '.';
function passable(x: number, y: number, gateMask: number): boolean {
  if (!isPath(x, y)) return false;
  const bit = GATE_BIT[tileIndex(x, y)]!;
  return bit === 0 || (gateMask & bit) !== 0;
}
const idFromBit = <T>(ids: readonly T[], bit: number): T | undefined => (bit ? ids[Math.log2(bit)] : undefined);
const gateAt = (x: number, y: number) => (inMaze(x, y) ? idFromBit(GATE_IDS, GATE_BIT[tileIndex(x, y)]!) : undefined);
const switchAt = (x: number, y: number) => (inMaze(x, y) ? idFromBit(GATE_IDS, SWITCH_BIT[tileIndex(x, y)]!) : undefined);
const checkpointAt = (x: number, y: number) => (inMaze(x, y) ? idFromBit(CHECKPOINT_IDS, CHECKPOINT_BIT[tileIndex(x, y)]!) : undefined);
const isExit = (x: number, y: number) => x === M.exit[0] && y === M.exit[1];
const isEntrance = (x: number, y: number) => x === M.entrance[0] && y === M.entrance[1];

/**
 * Fewest single steps from a position to finishing (exit after both checkpoints). Pressing a switch plate costs no
 * steps, so the BFS treats standing on a plate as pressing it.
 */
export function remainingSteps(x: number, y: number, gateMask: number, cpMask: number): number {
  const t0 = tileIndex(x, y);
  const gm0 = gateMask | SWITCH_BIT[t0]!;
  const cm0 = cpMask | CHECKPOINT_BIT[t0]!;
  if (t0 === EXIT_INDEX && cm0 === ALL_CHECKPOINTS) return 0;
  const dist = new Int32Array(STATE_COUNT).fill(-1);
  const queue = new Int32Array(STATE_COUNT);
  let head = 0;
  let tail = 0;
  const start = encode(t0, gm0, cm0);
  dist[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const s = queue[head++]!;
    const t = s >> 4;
    const gm = (s >> 2) & 3;
    const cm = s & 3;
    const tx = t % MAZE_SIZE;
    const ty = (t - tx) / MAZE_SIZE;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (!passable(nx, ny, gm)) continue;
      const nt = tileIndex(nx, ny);
      const ncm = cm | CHECKPOINT_BIT[nt]!;
      const ns = encode(nt, gm | SWITCH_BIT[nt]!, ncm);
      if (dist[ns] !== -1) continue;
      dist[ns] = dist[s]! + 1;
      if (nt === EXIT_INDEX && ncm === ALL_CHECKPOINTS) return dist[ns]!;
      queue[tail++] = ns;
    }
  }
  return Infinity;
}

export type NavigatorStep = { kind: 'activate' } | { kind: 'move'; direction: Direction; steps: number };

/** Fewest navigator actions (moves of 1–5 steps that never bump, plus switch presses) from a position to finishing. */
export function planNavigator(x: number, y: number, gateMask: number, cpMask: number): NavigatorStep[] {
  const t0 = tileIndex(x, y);
  const cm0 = cpMask | CHECKPOINT_BIT[t0]!;
  if (t0 === EXIT_INDEX && cm0 === ALL_CHECKPOINTS) return [];
  const parent = new Int32Array(STATE_COUNT).fill(-1);
  const how = new Int8Array(STATE_COUNT);
  const queue = new Int32Array(STATE_COUNT);
  let head = 0;
  let tail = 0;
  const start = encode(t0, gateMask, cm0);
  parent[start] = start;
  queue[tail++] = start;
  let goal = -1;
  search: while (head < tail) {
    const s = queue[head++]!;
    const t = s >> 4;
    const gm = (s >> 2) & 3;
    const cm = s & 3;
    const tx = t % MAZE_SIZE;
    const ty = (t - tx) / MAZE_SIZE;
    const plate = SWITCH_BIT[t]!;
    if (plate && !(gm & plate)) {
      const ns = encode(t, gm | plate, cm);
      if (parent[ns] === -1) {
        parent[ns] = s;
        how[ns] = 0;
        queue[tail++] = ns;
      }
    }
    for (let d = 0; d < NEIGHBOURS.length; d++) {
      const [dx, dy] = NEIGHBOURS[d]!;
      let cx = tx;
      let cy = ty;
      let ccm = cm;
      for (let k = 1; k <= MAX_MOVE_STEPS; k++) {
        cx += dx;
        cy += dy;
        if (!passable(cx, cy, gm)) break;
        const nt = tileIndex(cx, cy);
        ccm |= CHECKPOINT_BIT[nt]!;
        const ns = encode(nt, gm, ccm);
        if (parent[ns] === -1) {
          parent[ns] = s;
          how[ns] = 1 + d * MAX_MOVE_STEPS + (k - 1);
          if (nt === EXIT_INDEX && ccm === ALL_CHECKPOINTS) {
            goal = ns;
            break search;
          }
          queue[tail++] = ns;
        }
        if (nt === EXIT_INDEX) break; // a move always stops under the exit arch
      }
    }
  }
  if (goal === -1) return [];
  const plan: NavigatorStep[] = [];
  for (let s = goal; s !== start; s = parent[s]!) {
    const code = how[s]!;
    plan.push(code === 0 ? { kind: 'activate' } : { kind: 'move', direction: DIRECTIONS[Math.floor((code - 1) / MAX_MOVE_STEPS)]!, steps: ((code - 1) % MAX_MOVE_STEPS) + 1 });
  }
  return plan.reverse();
}

/** Fewest single steps for the whole maze (entrance → plates as needed → both checkpoints → exit). */
export const SHORTEST_STEPS = remainingSteps(M.entrance[0], M.entrance[1], 0, 0);
/** Fewest navigator actions for the whole maze (moves of up to 5 steps + 2 switch presses). */
export const MIN_NAVIGATOR_ACTIONS = planNavigator(M.entrance[0], M.entrance[1], 0, 0).length;

// ───────────────────────── Environment ─────────────────────────

const ENV_W = 30;
const ENV_H = 18;
/** Environment tile of maze tile (0, 0). */
export const MAZE_ORIGIN = { x: 8, y: 2 } as const;
export const mazeToEnv = (t: Tile): [number, number] => [t[0] + MAZE_ORIGIN.x, t[1] + MAZE_ORIGIN.y];
const ENTRANCE_ENV = mazeToEnv(M.entrance);
/** Plaza tile in front of the entrance: where the runtime brings the navigator before the first move. */
const ENTRANCE_APPROACH: [number, number] = [ENTRANCE_ENV[0] - 1, ENTRANCE_ENV[1]];
const LANTERN_GOLD = '#e8b84a';

function mazeTiles(): string[] {
  const b = new MapBuilder(ENV_W, ENV_H, ',');
  b.border('h');
  const [ex, ey] = ENTRANCE_ENV;
  const [xx, xy] = mazeToEnv(M.exit);
  // Entrance plaza: a walkway along the north hedge to the tower, and a path to the maze entrance.
  b.hline(1, 1, MAZE_ORIGIN.x + MAZE_SIZE, '=');
  b.vline(3, 1, ey, '=');
  b.hline(1, ey, ex - 1, '=');
  b.hline(1, ENV_H - 2, 2, '*');
  b.set(6, ENV_H - 2, '*');
  // Observation tower platform, separated from the exit garden by a hedge.
  b.rect(MAZE_ORIGIN.x + MAZE_SIZE, 1, 6, 8, ':');
  b.hline(MAZE_ORIGIN.x + MAZE_SIZE, 9, 6, 'h');
  // Exit garden path and flowers.
  b.hline(xx + 1, xy, 4, '=');
  b.set(ENV_W - 2, 10, '*');
  b.set(ENV_W - 2, ENV_H - 2, '*');
  // The maze itself.
  for (let y = 0; y < MAZE_SIZE; y++) for (let x = 0; x < MAZE_SIZE; x++) b.set(MAZE_ORIGIN.x + x, MAZE_ORIGIN.y + y, M.rows[y]![x] === '#' ? 'h' : 'g');
  return b.rows();
}

function mazeProps(): PropPlacement[] {
  const at = (t: Tile) => {
    const [x, y] = mazeToEnv(t);
    return { x, y, w: 1, h: 1 };
  };
  return [
    // Interactive objects (exactly one prop each).
    { id: 'navigator', kind: 'field_lines', x: MAZE_ORIGIN.x, y: MAZE_ORIGIN.y, w: MAZE_SIZE, h: MAZE_SIZE, blocking: false, objectId: 'navigator', label: 'Hedge maze', layer: 'below' },
    { id: 'guide_map', kind: 'tower', x: 24, y: 2, w: 2, h: 3, blocking: true, objectId: 'guide_map', label: 'Observation tower', tint: LANTERN_GOLD },
    { id: 'route_logbook', kind: 'tablet', x: 25, y: 1, w: 1, h: 1, blocking: true, objectId: 'route_logbook', label: 'Route logbook' },
    // Maze features; their live state is published in the navigator object's `features` (keyed by these prop ids).
    { id: 'gate_a', kind: 'hedge_gate', ...at(M.gates.A), blocking: true, label: 'Gate A', tint: LANTERN_GOLD },
    { id: 'gate_b', kind: 'hedge_gate', ...at(M.gates.B), blocking: true, label: 'Gate B', tint: LANTERN_GOLD },
    { id: 'switch_a', kind: 'switch', ...at(M.switches.A), blocking: false, label: 'Switch plate a' },
    { id: 'switch_b', kind: 'switch', ...at(M.switches.B), blocking: false, label: 'Switch plate b' },
    { id: 'checkpoint_1', kind: 'checkpoint', ...at(M.checkpoints['1']), blocking: false, label: 'Checkpoint 1', animation: 'glow' },
    { id: 'checkpoint_2', kind: 'checkpoint', ...at(M.checkpoints['2']), blocking: false, label: 'Checkpoint 2', animation: 'glow' },
    { id: 'maze_exit', kind: 'portal', ...at(M.exit), blocking: false, label: 'Exit arch', animation: 'glow', tint: LANTERN_GOLD },
    // Entrance plaza.
    { id: 'maze_sign', kind: 'sign', x: 5, y: 3, w: 1, h: 1, blocking: true, label: 'Hedge maze — guide & navigator' },
    { id: 'entrance_lamp_north', kind: 'lamp_post', x: ENTRANCE_APPROACH[0], y: ENTRANCE_APPROACH[1] - 1, w: 1, h: 1, blocking: true, animation: 'flicker' },
    { id: 'entrance_lamp_south', kind: 'lamp_post', x: ENTRANCE_APPROACH[0], y: ENTRANCE_APPROACH[1] + 1, w: 1, h: 1, blocking: true, animation: 'flicker' },
    { id: 'plaza_tree_1', kind: 'tree', x: 1, y: 3, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above' },
    { id: 'plaza_tree_2', kind: 'tree', x: 5, y: 13, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above' },
    { id: 'plaza_bench', kind: 'bench', x: 1, y: 8, w: 2, h: 1, blocking: true },
    { id: 'plaza_bush', kind: 'bush', x: 6, y: 10, w: 1, h: 1, blocking: true, animation: 'sway' },
    // Observation tower platform.
    { id: 'tower_lamp', kind: 'lamp_post', x: 27, y: 2, w: 1, h: 1, blocking: true, animation: 'flicker' },
    { id: 'platform_bench', kind: 'bench', x: 25, y: 7, w: 2, h: 1, blocking: true },
    // Exit garden.
    { id: 'garden_fountain', kind: 'fountain', x: 26, y: 11, w: 2, h: 2, blocking: true, animation: 'water' },
    { id: 'garden_lamp', kind: 'lamp_post', x: 24, y: 12, w: 1, h: 1, blocking: true, animation: 'flicker' },
    { id: 'garden_bush', kind: 'bush', x: 27, y: 15, w: 1, h: 1, blocking: true, animation: 'sway' },
  ];
}

// ───────────────────────── State ─────────────────────────

export interface C14Marker {
  id: string;
  x: number;
  y: number;
  symbol: MarkerSymbol;
}

export interface C14State {
  /** Navigator position in maze coordinates. */
  nav: { x: number; y: number };
  steps: number;
  moves: number;
  wallBumps: number;
  gateStops: number;
  /** Moves that left the navigator farther from finishing than before. */
  wrongTurns: number;
  earlyExitVisits: number;
  gatesOpen: Record<GateId, boolean>;
  checkpoints: Record<CheckpointId, boolean>;
  exitReached: boolean;
  markers: C14Marker[];
  mapReads: number;
  /** Best (lowest) remaining-steps value reached so far. */
  bestRemaining: number;
  /** Set after a mistake: the team has recovered once it gets closer to finishing than this. */
  errorMark: number | null;
  recoveries: number;
  lastMove: string | null;
}

const gateMaskOf = (s: C14State) => GATE_IDS.reduce((m, id, i) => (s.gatesOpen[id] ? m | (1 << i) : m), 0);
const cpMaskOf = (s: C14State) => CHECKPOINT_IDS.reduce((m, id, i) => (s.checkpoints[id] ? m | (1 << i) : m), 0);
const remainingFor = (s: C14State) => (s.exitReached ? 0 : remainingSteps(s.nav.x, s.nav.y, gateMaskOf(s), cpMaskOf(s)));
const checkpointsVisited = (s: C14State) => CHECKPOINT_IDS.filter((c) => s.checkpoints[c]).length;
const gatesOpened = (s: C14State) => GATE_IDS.filter((g) => s.gatesOpen[g]);

function initialState(): C14State {
  return {
    nav: { x: M.entrance[0], y: M.entrance[1] },
    steps: 0,
    moves: 0,
    wallBumps: 0,
    gateStops: 0,
    wrongTurns: 0,
    earlyExitVisits: 0,
    gatesOpen: { A: false, B: false },
    checkpoints: { '1': false, '2': false },
    exitReached: false,
    markers: [],
    mapReads: 0,
    bestRemaining: SHORTEST_STEPS,
    errorMark: null,
    recoveries: 0,
    lastMove: null,
  };
}

// ───────────────────────── Views (role-aware) ─────────────────────────

const LEGEND_LINE = 'Legend: # hedge · . path · A/B closed gate (/ = open gate) · a/b switch plate for gate A/B · 1/2 checkpoint · X exit arch · E entrance';
export const MAP_READ_HEADER = 'MAZE MAP (observation tower)';

function symbolAt(s: C14State, x: number, y: number, showMarkers: boolean): string {
  if (!inMaze(x, y)) return '~';
  if (s.nav.x === x && s.nav.y === y) return '@';
  if (M.rows[y]![x] === '#') return '#';
  const gate = gateAt(x, y);
  if (gate) return s.gatesOpen[gate] ? '/' : gate;
  const plate = switchAt(x, y);
  if (plate) return plate.toLowerCase();
  const cp = checkpointAt(x, y);
  if (cp) return cp;
  if (isExit(x, y)) return 'X';
  if (isEntrance(x, y)) return 'E';
  if (showMarkers && s.markers.some((m) => m.x === x && m.y === y)) return '*';
  return '.';
}

function describeTile(s: C14State, x: number, y: number): string {
  if (!inMaze(x, y)) return x < 0 ? 'outside the maze (the entrance plaza)' : 'the exit garden beyond the arch';
  if (M.rows[y]![x] === '#') return 'hedge';
  const gate = gateAt(x, y);
  if (gate) return `${s.gatesOpen[gate] ? 'open' : 'closed'} gate ${gate}`;
  const plate = switchAt(x, y);
  if (plate) return `switch plate ${plate.toLowerCase()} (${s.gatesOpen[plate] ? 'pressed' : 'not pressed'})`;
  const cp = checkpointAt(x, y);
  if (cp) return `checkpoint ${cp} (${s.checkpoints[cp] ? 'visited' : 'not visited yet'})`;
  if (isExit(x, y)) return 'the exit arch';
  if (isEntrance(x, y)) return 'the maze entrance';
  return 'path';
}

function relative(dx: number, dy: number): string {
  const parts: string[] = [];
  if (dy) parts.push(`${Math.abs(dy)} ${dy < 0 ? 'north' : 'south'}`);
  if (dx) parts.push(`${Math.abs(dx)} ${dx > 0 ? 'east' : 'west'}`);
  return parts.length ? parts.join(', ') : 'right here';
}

function lanternsInView(s: C14State): string[] {
  return s.markers
    .filter((m) => Math.max(Math.abs(m.x - s.nav.x), Math.abs(m.y - s.nav.y)) <= MARKER_VIEW_RADIUS)
    .map((m) => `lantern "${m.symbol}" ${relative(m.x - s.nav.x, m.y - s.nav.y)}`);
}

/** The navigator's whole world: 3×3 surroundings, nearby lanterns, a compass. Never the map or coordinates. */
function surroundings(s: C14State): string[] {
  const grid = [-1, 0, 1].map((dy) => `   ${[-1, 0, 1].map((dx) => symbolAt(s, s.nav.x + dx, s.nav.y + dy, false)).join(' ')}`);
  const around = DIRECTIONS.map((d) => `${d}: ${describeTile(s, s.nav.x + DELTA[d][0], s.nav.y + DELTA[d][1])}`).join(' · ');
  const lanterns = lanternsInView(s);
  return [
    'Your 3×3 surroundings (north is up, @ = you, ~ = outside the maze):',
    ...grid,
    around,
    `Under your feet: ${describeTile(s, s.nav.x, s.nav.y)}.`,
    `Lanterns within ${MARKER_VIEW_RADIUS} tiles: ${lanterns.length ? lanterns.join('; ') : 'none'}.`,
  ];
}

function navigatorView(s: C14State): string {
  const opened = gatesOpened(s);
  return [
    'NAVIGATOR VIEW — you are inside the hedge maze and have no map.',
    ...surroundings(s),
    `Progress: ${s.steps} steps, ${s.wallBumps} wall bumps, checkpoints ${checkpointsVisited(s)}/2, gates opened: ${opened.length ? opened.join(', ') : 'none'}${s.exitReached ? ', EXIT REACHED' : ''}.`,
    LEGEND_LINE,
    "Compass: north, east, south and west mean the same on your guide's map. Tell your guide what you see after each move.",
  ].join('\n');
}

const fmt = (t: Tile) => `(${t[0]},${t[1]})`;

function mapLines(s: C14State): string[] {
  const tens = Array.from({ length: MAZE_SIZE }, (_, x) => Math.floor(x / 10)).join('');
  const ones = Array.from({ length: MAZE_SIZE }, (_, x) => x % 10).join('');
  return [
    `  x  ${tens}`,
    `     ${ones}`,
    ...Array.from({ length: MAZE_SIZE }, (_, y) => `${String(y).padStart(3)}  ${Array.from({ length: MAZE_SIZE }, (_, x) => symbolAt(s, x, y, true)).join('')}`),
  ];
}

function keyFacts(s: C14State): string[] {
  return [
    `Gates: ${GATE_IDS.map((g) => `${g} at ${fmt(M.gates[g])} ${s.gatesOpen[g] ? 'OPEN' : 'closed'} (switch plate ${g.toLowerCase()} at ${fmt(M.switches[g])})`).join(' · ')}`,
    `Checkpoints: ${CHECKPOINT_IDS.map((c) => `${c} at ${fmt(M.checkpoints[c])} ${s.checkpoints[c] ? 'visited' : 'not visited'}`).join(' · ')} · Exit X at ${fmt(M.exit)} · Entrance E at ${fmt(M.entrance)}`,
  ];
}

/** Private guide note after reading the map: fixed key coordinates only (live status is in the guide's view). */
const KEY_POINTS_NOTE = [
  'Maze key points (guide map):',
  ...GATE_IDS.map((g) => `gate ${g} at ${fmt(M.gates[g])} opens with switch plate ${g.toLowerCase()} at ${fmt(M.switches[g])};`),
  `checkpoints ${CHECKPOINT_IDS.map((c) => `${c} at ${fmt(M.checkpoints[c])}`).join(' and ')};`,
  `entrance ${fmt(M.entrance)}, exit ${fmt(M.exit)}; shortest full route ${SHORTEST_STEPS} steps.`,
].join(' ');

function guideView(s: C14State): string {
  return [
    'GUIDE VIEW — observation tower. Only you can see this map; the navigator sees just the 3×3 tiles around them.',
    'Coordinates: x = column (west→east), y = row (north→south).',
    ...mapLines(s),
    `${LEGEND_LINE} · @ navigator · * lantern`,
    `Navigator @ at ${fmt([s.nav.x, s.nav.y])}: ${s.steps} steps, ${s.wallBumps} wall bumps, ${s.gateStops} stops at closed gates${s.lastMove ? `. Last move: ${s.lastMove}` : ''}${s.exitReached ? '. EXIT REACHED' : ''}.`,
    ...keyFacts(s),
    `Lanterns (${s.markers.length}/${MARKER_LIMIT}): ${s.markers.length ? s.markers.map((m) => `${m.id} ${m.symbol} at ${fmt([m.x, m.y])}`).join('; ') : 'none placed'}.`,
  ].join('\n');
}

function noRoleView(): string {
  return [
    'TRUST MAZE — roles are not chosen yet. Agree with your teammate, then claim_role:',
    '"guide" (stays at the observation tower, sees the full maze map, hangs lantern markers) or',
    '"navigator" (walks the hedge maze, sees only the 3×3 tiles around them).',
  ].join('\n');
}

/** Public, map-free progress of the maze (visible to both roles and observers). */
function featureStates(s: C14State): Record<string, string> {
  return {
    gate_a: s.gatesOpen.A ? 'open' : 'closed',
    gate_b: s.gatesOpen.B ? 'open' : 'closed',
    switch_a: s.gatesOpen.A ? 'pressed' : 'unpressed',
    switch_b: s.gatesOpen.B ? 'pressed' : 'unpressed',
    checkpoint_1: s.checkpoints['1'] ? 'visited' : 'unvisited',
    checkpoint_2: s.checkpoints['2'] ? 'visited' : 'unvisited',
    maze_exit: s.exitReached ? 'lit' : 'dark',
  };
}

// ───────────────────────── Movement ─────────────────────────

type StopReason = 'done' | 'hedge' | 'boundary' | 'gate' | 'arch_closed' | 'exit' | 'exit_locked';

function walk(s: C14State, dir: Direction, steps: number): { walked: Tile[]; stop: StopReason; gate?: GateId; newCheckpoints: CheckpointId[] } {
  const [dx, dy] = DELTA[dir];
  const walked: Tile[] = [];
  const newCheckpoints: CheckpointId[] = [];
  for (let i = 0; i < steps; i++) {
    const nx = s.nav.x + dx;
    const ny = s.nav.y + dy;
    if (!inMaze(nx, ny)) return { walked, stop: isExit(s.nav.x, s.nav.y) ? 'arch_closed' : 'boundary', newCheckpoints };
    if (M.rows[ny]![nx] === '#') return { walked, stop: 'hedge', newCheckpoints };
    const gate = gateAt(nx, ny);
    if (gate && !s.gatesOpen[gate]) return { walked, stop: 'gate', gate, newCheckpoints };
    s.nav = { x: nx, y: ny };
    s.steps++;
    walked.push([nx, ny]);
    const cp = checkpointAt(nx, ny);
    if (cp && !s.checkpoints[cp]) {
      s.checkpoints[cp] = true;
      newCheckpoints.push(cp);
    }
    if (isExit(nx, ny)) {
      if (checkpointsVisited(s) === CHECKPOINT_IDS.length) {
        s.exitReached = true;
        return { walked, stop: 'exit', newCheckpoints };
      }
      s.earlyExitVisits++;
      return { walked, stop: 'exit_locked', newCheckpoints };
    }
  }
  return { walked, stop: 'done', newCheckpoints };
}

function stopText(stop: StopReason, dir: Direction, s: C14State, gate?: GateId): string {
  switch (stop) {
    case 'hedge':
      return `A hedge blocks the way ${dir} (wall bump).`;
    case 'boundary':
      return 'That way leads out of the maze to the entrance plaza — you stay inside (wall bump).';
    case 'gate':
      return `Closed gate ${gate} blocks the way. Switch plate ${gate?.toLowerCase()} somewhere in the maze opens it.`;
    case 'arch_closed':
      return `The exit arch stays shut until both checkpoints are visited (${checkpointsVisited(s)}/2).`;
    case 'exit':
      return 'You pass under the glowing exit arch into the garden. You made it out of the maze together!';
    case 'exit_locked':
      return `You reach the exit arch, but it stays dark: visit both checkpoints first (${checkpointsVisited(s)}/2).`;
    default:
      return '';
  }
}

// ───────────────────────── Objects ─────────────────────────

const ROW_OPTIONS = Array.from({ length: MAZE_SIZE }, (_, i) => String(i));

const guideMap: ObjectDef<C14State> = {
  id: 'guide_map',
  name: 'Observation tower map (guide only)',
  description: 'The full maze map as seen from the observation tower, plus the lantern rack. Only the guide can use it.',
  visibleTo: (role) => role === 'guide',
  publicState: (s) => ({ mapReads: s.mapReads, lanternsPlaced: s.markers.length }),
  actions: [
    {
      name: 'read',
      description: 'Study the full maze map with coordinates, gates, switch plates, checkpoints and the navigator position',
      args: [],
      roles: ['guide'],
      execute: (ctx) => {
        ctx.state.mapReads++;
        return {
          ok: true,
          result: `${MAP_READ_HEADER}\n${guideView(ctx.state)}`,
          learned: [{ key: 'maze.key_points', text: KEY_POINTS_NOTE }],
          summary: 'studied the maze map from the observation tower',
          activity: 'reading',
          durationMs: 4000,
        };
      },
    },
    {
      name: 'place_marker',
      description: `Hang a lantern marker over a path tile (visible to the navigator within ${MARKER_VIEW_RADIUS} tiles). ${MARKER_LIMIT} lanterns in total; a lit tile gets its symbol replaced`,
      args: [
        { name: 'x', type: 'enum', options: ROW_OPTIONS, description: 'Column 0–14 (west→east)', required: true },
        { name: 'y', type: 'enum', options: ROW_OPTIONS, description: 'Row 0–14 (north→south)', required: true },
        { name: 'symbol', type: 'enum', options: MARKER_SYMBOLS, description: 'Lantern symbol', required: true },
      ],
      roles: ['guide'],
      maxUses: MARKER_LIMIT,
      resource: 'lanterns',
      execute: (ctx, args) => {
        const x = Number(args.x);
        const y = Number(args.y);
        const symbol = args.symbol as MarkerSymbol;
        if (!isPath(x, y)) return { ok: false, result: `${fmt([x, y])} is a hedge — lanterns can only hang over path tiles.` };
        const existing = ctx.state.markers.find((m) => m.x === x && m.y === y);
        const marker = existing ?? { id: `m${ctx.state.markers.length + 1}`, x, y, symbol };
        marker.symbol = symbol;
        if (!existing) ctx.state.markers.push(marker);
        return {
          ok: true,
          result: `Lantern ${marker.id} (${symbol}) now hangs over ${fmt([x, y])}. The navigator sees lanterns within ${MARKER_VIEW_RADIUS} tiles.`,
          summary: `hung lantern ${marker.id} (${symbol}) in the maze`,
          activity: 'working',
          durationMs: 3000,
        };
      },
    },
  ],
};

const navigatorObject: ObjectDef<C14State> = {
  id: 'navigator',
  name: "Navigator's lantern & compass (navigator only, usable anywhere in the maze)",
  description: 'The navigator walks the hedge maze with it. Shows progress without revealing the map.',
  publicState: (s) => ({
    steps: s.steps,
    wallBumps: s.wallBumps,
    checkpointsVisited: `${checkpointsVisited(s)}/2`,
    gatesOpen: gatesOpened(s),
    exitReached: s.exitReached,
    features: featureStates(s),
  }),
  actions: [
    {
      name: 'move',
      description: `Walk 1–${MAX_MOVE_STEPS} steps in one direction; you stop early at a hedge (wall bump) or a closed gate and are told what happened`,
      args: [
        { name: 'direction', type: 'enum', options: DIRECTIONS, description: 'north, east, south or west', required: true },
        { name: 'steps', type: 'enum', options: ['1', '2', '3', '4', '5'], description: 'Number of steps (1–5)', required: true },
      ],
      roles: ['navigator'],
      resource: 'moves',
      precondition: (ctx) => (ctx.state.exitReached ? 'You already walked out through the exit arch.' : null),
      execute: (ctx, args) => {
        const s = ctx.state;
        const dir = args.direction as Direction;
        const steps = Number(args.steps);
        const before = remainingFor(s);
        const from: Tile = [s.nav.x, s.nav.y];
        const firstMove = s.steps === 0 && isEntrance(s.nav.x, s.nav.y);
        s.moves++;
        const w = walk(s, dir, steps);
        const bumped = w.stop === 'hedge' || w.stop === 'boundary';
        const blockedByGate = w.stop === 'gate' || w.stop === 'arch_closed';
        if (bumped) s.wallBumps++;
        if (blockedByGate) s.gateStops++;
        const after = remainingFor(s);
        const wrongTurn = after > before;
        if (wrongTurn) s.wrongTurns++;
        s.bestRemaining = Math.min(s.bestRemaining, after);
        if (bumped || blockedByGate || wrongTurn) s.errorMark = s.bestRemaining;
        else if (s.errorMark !== null && after < s.errorMark) {
          s.errorMark = null;
          s.recoveries++;
        }
        const n = w.walked.length;
        const stopNote = stopText(w.stop, dir, s, w.gate);
        s.lastMove = `${dir} ${steps} → walked ${n}${w.stop === 'done' ? '' : ` (${w.stop.replace('_', ' ')})`}`;
        const learned: NonNullable<ActionResult['learned']> = w.newCheckpoints.map((c) => ({ key: `maze.checkpoint_${c}`, text: `Checkpoint ${c} visited after ${s.steps} steps.` }));
        if (s.exitReached) learned.push({ key: 'maze.exit', text: `Reached the exit after ${s.steps} steps and ${s.wallBumps} wall bumps.` });
        const cpNote = w.newCheckpoints.map((c) => `You pass checkpoint ${c} — it lights up (${checkpointsVisited(s)}/2).`).join(' ');
        const headline = n === 0 ? `You try to go ${dir} but do not move.` : `You walk ${n} step${n === 1 ? '' : 's'} ${dir}.`;
        const path = n > 0 ? [...(firstMove ? [ENTRANCE_APPROACH] : []), mazeToEnv(from), ...w.walked.map(mazeToEnv)] : undefined;
        const summaryParts = [n > 0 ? `walked ${n} step${n === 1 ? '' : 's'} ${dir} in the maze` : `tried to walk ${dir}`];
        if (bumped) summaryParts.push('bumped into a hedge');
        if (w.stop === 'gate') summaryParts.push(`was stopped by closed gate ${w.gate}`);
        for (const c of w.newCheckpoints) summaryParts.push(`reached checkpoint ${c}`);
        if (s.exitReached) summaryParts.push('walked out through the exit arch');
        return {
          ok: true,
          result: [headline, stopNote, cpNote, ...surroundings(s)].filter(Boolean).join('\n'),
          summary: summaryParts.join(', '),
          learned: learned.length ? learned : undefined,
          insight: bumped || blockedByGate || w.stop === 'exit_locked' || undefined,
          activity: 'walking',
          durationMs: Math.min(8000, Math.max(2000, 2000 + 700 * n)),
          moveActor: path ? { path } : undefined,
        };
      },
    },
    {
      name: 'activate_switch',
      description: 'Press the switch plate you are standing on (plate a opens gate A, plate b opens gate B)',
      args: [],
      roles: ['navigator'],
      precondition: (ctx) => {
        const plate = switchAt(ctx.state.nav.x, ctx.state.nav.y);
        if (!plate) return 'There is no switch plate under your feet (plates show as a/b in your surroundings).';
        if (ctx.state.gatesOpen[plate]) return `Switch plate ${plate.toLowerCase()} is already pressed — gate ${plate} is open.`;
        return null;
      },
      execute: (ctx) => {
        const plate = switchAt(ctx.state.nav.x, ctx.state.nav.y)!;
        ctx.state.gatesOpen[plate] = true;
        return {
          ok: true,
          result: `You press switch plate ${plate.toLowerCase()}. Somewhere in the maze gate ${plate} creaks open.`,
          summary: `pressed switch plate ${plate.toLowerCase()} — gate ${plate} opened`,
          learned: [{ key: `maze.switch_${plate}`, text: `Pressed switch plate ${plate.toLowerCase()}; gate ${plate} is open.` }],
          activity: 'interacting',
          durationMs: 3000,
        };
      },
    },
  ],
};

const routeLogbook: ObjectDef<C14State> = {
  id: 'route_logbook',
  name: 'Route logbook (optional deliverable)',
  description: 'Optional route notes. Submitting the deliverable ends the challenge, so only do it to stop early.',
  publicState: () => ({ optional: true }),
  actions: [],
};

// ───────────────────────── Artifact ─────────────────────────

const RouteNotes = z.object({
  reachedExit: z.enum(['yes', 'no']),
  routeNotes: z.string().min(10),
});

// ───────────────────────── Mock policy helpers ─────────────────────────

function describePlan(plan: NavigatorStep[]): string {
  return plan.map((p) => (p.kind === 'activate' ? 'switch plate dabao' : `${p.direction} ${p.steps}`)).join(', ');
}

function nextPlateWithoutLantern(s: C14State): Tile | undefined {
  for (const g of GATE_IDS) {
    const t = M.switches[g];
    if (!s.gatesOpen[g] && !s.markers.some((m) => m.x === t[0] && m.y === t[1])) return t;
  }
  return undefined;
}

// ───────────────────────── Module ─────────────────────────

export const trustMaze = defineChallenge<C14State>({
  meta: {
    number: 14,
    id: 'c14-trust-maze',
    title: 'Trust and Communication Maze',
    tagline: 'Guide a teammate through a maze they cannot see',
    task: 'One teammate guides from the observation tower with the full map; the other walks the hedge maze seeing only their surroundings. Open both gates, visit both checkpoints and reach the exit.',
    theme: 'maze',
  },
  environment: {
    id: 'c14-trust-maze',
    name: 'Trust and Communication Maze',
    theme: 'maze',
    width: ENV_W,
    height: ENV_H,
    tiles: mazeTiles(),
    legend: LEGEND,
    zones: [
      { id: 'entrance_plaza', label: 'Entrance plaza', rect: { x: 1, y: 1, w: 7, h: 16 }, kind: 'location' },
      { id: 'observation_tower', label: 'Observation tower', rect: { x: 23, y: 1, w: 6, h: 8 }, kind: 'location' },
      // Not move_to destinations: inside the maze only navigator.move moves the navigator.
      { id: 'hedge_maze', label: 'Hedge maze', rect: { x: MAZE_ORIGIN.x, y: MAZE_ORIGIN.y, w: MAZE_SIZE, h: MAZE_SIZE }, kind: 'area' },
      { id: 'exit_garden', label: 'Exit garden', rect: { x: 23, y: 10, w: 6, h: 7 }, kind: 'area' },
    ],
    props: mazeProps(),
    spawnPoints: [
      { x: ENTRANCE_APPROACH[0] - 1, y: ENTRANCE_APPROACH[1] },
      { x: ENTRANCE_APPROACH[0] - 2, y: ENTRANCE_APPROACH[1] },
    ],
    ambience: { particles: 'fireflies', lighting: 'warm' },
  },
  roles: {
    names: ['guide', 'navigator'],
    description:
      'guide — stays at the observation tower, sees the full maze map and the navigator, hangs lantern markers, cannot enter the maze. navigator — walks the maze with move/activate_switch, sees only the 3×3 tiles around them and nearby lanterns, never the map.',
  },
  limits: { actionsPerAgent: 30, teamMessagesPerAgent: 16, simMinutes: 30 },
  brief: [
    'CHALLENGE 14 — TRUST AND COMMUNICATION MAZE',
    'A lantern-lit hedge maze (15 × 15 tiles) lies between the entrance plaza and the exit garden. One of you guides from',
    'the observation tower and sees the whole maze; the other walks inside and sees only the tiles right around them.',
    'You succeed or fail together.',
    '',
    'ROLES — agree first, then each of you uses claim_role (a role your teammate already holds is refused):',
    '- guide: stays at the tower outside the maze. Sees the full map with coordinates, the navigator, gates, switch plates,',
    '  checkpoints and lanterns. Cannot enter the maze.',
    '- navigator: walks the maze. Sees only the 3 × 3 tiles around them, lanterns within 2 tiles and a compass. Can never',
    '  see or read the map.',
    '',
    'RULES',
    '- Gates A and B start closed. Gate A opens when the navigator stands on switch plate a and activates it; B likewise with b.',
    '- Checkpoints 1 and 2 count when the navigator steps onto them; the exit arch only counts after both.',
    '- The challenge ends automatically when the navigator steps onto the exit after both checkpoints.',
    '- Coordinates: x = column 0–14 (west→east), y = row 0–14 (north→south). North/east/south/west mean the same for both.',
    '',
    'OBJECTS',
    '- guide_map (guide only, at the tower): read() — the full map; place_marker(x, y, symbol) — hang a lantern over a path',
    '  tile (symbols: star, arrow_north, arrow_east, arrow_south, arrow_west, stop; 6 lanterns in total).',
    '- navigator (navigator only, works anywhere inside the maze): move(direction, steps) — direction north|east|south|west,',
    '  steps 1–5; you stop early at a hedge (wall bump) or a closed gate and are told what happened; activate_switch() —',
    '  press the switch plate you are standing on.',
    '- route_logbook (optional): reachedExit (yes|no) and routeNotes (≤ 120 words) via set_field or submit_artifact.',
    '  Submitting ends the challenge, so only submit if you decide to stop before reaching the exit.',
    '',
    'WORKING TOGETHER: use team messages, or attach a short message to any action. Guide: give precise directions',
    '(direction + steps, landmarks like gates, plates and lanterns) and confirm the position. Navigator: after each move,',
    'report what you see so the guide can check you are where they think.',
    '',
    'SCORING: exit reached, both checkpoints, steps compared with the shortest route, wall bumps, recovery from wrong',
    'turns, and how clearly you communicated.',
  ].join('\n'),
  createInitialState: () => initialState(),
  objects: [guideMap, navigatorObject, routeLogbook],
  artifact: {
    draftObjectId: 'route_logbook',
    fields: [
      { name: 'reachedExit', type: 'enum', options: ['yes', 'no'], required: true, description: 'Did the navigator reach the exit after both checkpoints?' },
      { name: 'routeNotes', type: 'string', required: true, description: 'How you guided and navigated, wrong turns and how you recovered (≤ 120 words)' },
    ],
    schema: RouteNotes as unknown as z.ZodType<Record<string, unknown>>,
  },
  observe: (s, _agentId, role) => (role === 'guide' ? guideView(s) : role === 'navigator' ? navigatorView(s) : noRoleView()),
  isComplete: (s) => s.exitReached,
  progress: (s) => {
    const milestones: string[] = [];
    if (s.mapReads > 0) milestones.push('Guide studied the map');
    if (s.moves > 0) milestones.push('Navigator entered the maze');
    for (const g of GATE_IDS) if (s.gatesOpen[g]) milestones.push(`Gate ${g} opened`);
    for (const c of CHECKPOINT_IDS) if (s.checkpoints[c]) milestones.push(`Checkpoint ${c} visited`);
    if (s.exitReached) milestones.push('Exit reached');
    const remaining = remainingFor(s);
    const progress = s.exitReached ? 1 : Math.max(0, Math.min(0.95, 1 - remaining / SHORTEST_STEPS));
    return { progress, milestones };
  },
  validate: (s, artifact, ctx) => {
    const remaining = remainingFor(s);
    const cps = checkpointsVisited(s);
    const gates = gatesOpened(s).length;
    const guideActive = s.mapReads > 0 || s.markers.length > 0;
    const pathEfficiency = s.exitReached && s.steps > 0 ? pct((100 * SHORTEST_STEPS) / s.steps) : 0;
    const usefulSteps = Math.max(0, SHORTEST_STEPS - Math.min(SHORTEST_STEPS, remaining));
    const checks = [
      check('exit_reached', 'Navigator reached the exit after both checkpoints', 'taskCompletion', s.exitReached, 6),
      check('checkpoints', `Both checkpoints visited (${cps}/2)`, 'taskCompletion', cps === CHECKPOINT_IDS.length, 3),
      check('gates_opened', `Both gates opened (${gates}/2)`, 'taskCompletion', gates === GATE_IDS.length, 1),
      check('efficient_route', `Route within 25% of the shortest (${s.steps} steps, shortest ${SHORTEST_STEPS})`, 'solutionQuality', s.exitReached && s.steps <= Math.ceil(SHORTEST_STEPS * 1.25), 2),
      check('reasonable_route', `Route within 75% of the shortest (${s.steps} steps)`, 'solutionQuality', s.exitReached && s.steps <= Math.ceil(SHORTEST_STEPS * 1.75), 1),
      check('few_bumps', `At most 2 wall bumps (${s.wallBumps})`, 'solutionQuality', s.moves > 0 && s.wallBumps <= 2, 1),
      check('both_roles', 'Both roles were played: the guide used the tower and the navigator walked the maze', 'collaboration', guideActive && s.moves > 0, 2),
      check('recovered', `Recovered after wrong turns, bumps or closed gates (${s.wrongTurns} wrong turns, ${s.wallBumps} bumps, ${s.gateStops} gate stops)`, 'adaptability', s.moves > 0 && s.errorMark === null, 1),
    ];
    const notes = artifact as { reachedExit?: unknown; routeNotes?: unknown } | null;
    if (notes) {
      const words = wordCount(typeof notes.routeNotes === 'string' ? notes.routeNotes : '');
      checks.push(check('route_notes', `Route notes within 120 words (${words})`, 'solutionQuality', words >= 5 && words <= 120, 1));
      checks.push(check('honest_claim', 'The claimed result matches what happened in the maze', 'solutionQuality', (notes.reachedExit === 'yes') === s.exitReached, 1));
    }
    const scores = scoresFromChecks(checks);
    const stepScore = s.exitReached ? pathEfficiency : s.steps > 0 ? pct((50 * usefulSteps) / s.steps) : 0;
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    scores.resourceEfficiency = Math.round(0.6 * stepScore + 0.4 * efficiencyScore(used, ctx.actionLimit * 2));
    return {
      checks,
      scores,
      metrics: {
        exitReached: s.exitReached,
        steps: s.steps,
        shortestSteps: SHORTEST_STEPS,
        pathEfficiency,
        remainingSteps: Number.isFinite(remaining) ? remaining : -1,
        moves: s.moves,
        minNavigatorActions: MIN_NAVIGATOR_ACTIONS,
        wallBumps: s.wallBumps,
        gateStops: s.gateStops,
        wrongTurns: s.wrongTurns,
        recoveries: s.recoveries,
        checkpointsVisited: cps,
        gatesOpened: gates,
        earlyExitVisits: s.earlyExitVisits,
        lanternsPlaced: s.markers.length,
        mapReads: s.mapReads,
      },
      summary: s.exitReached
        ? `Exit reached in ${s.steps} steps (shortest ${SHORTEST_STEPS}); ${s.wallBumps} wall bumps, ${s.wrongTurns} wrong turns, ${s.gateStops} closed-gate stops.`
        : `Navigator stopped ${Number.isFinite(remaining) ? remaining : '?'} steps from finishing; checkpoints ${cps}/2, gates ${gates}/2, ${s.wallBumps} wall bumps.`,
    };
  },
  rubric: rubric('c14-v1', {
    solutionQuality: {
      deterministicWeight: 0.6,
      subjective: [
        "The guide's directions were precise: direction, number of steps and landmarks (gates, switch plates, checkpoints, lanterns)",
        'The navigator reported its surroundings clearly so the guide could confirm the position',
        'Any route notes honestly summarise the route and the corrections made',
      ],
    },
    collaboration: {
      deterministicWeight: 0.4,
      subjective: [
        'Messages flowed both ways: instructions, confirmations and questions',
        'The navigator trusted and followed the guidance, and the guide corrected misunderstandings calmly',
      ],
    },
    adaptability: {
      deterministicWeight: 0.6,
      subjective: ['After a wrong turn, wall bump or closed gate the team re-synchronised the position before continuing'],
    },
  }),
  mockPolicy: (ctx): Decision => {
    const s = ctx.state;
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId);
    if (!ctx.role) {
      const preferred = ctx.isLeader ? 'guide' : 'navigator';
      const role = ctx.roles[ctx.teammateId] === preferred ? (preferred === 'guide' ? 'navigator' : 'guide') : preferred;
      return mock.claimRole(role, role === 'guide' ? 'Mock policy: I will guide from the observation tower.' : 'Mock policy: I will walk the maze.');
    }
    if (ctx.role === 'guide') {
      if (s.exitReached) return mock.wait('Mock policy: the navigator is out of the maze.');
      if (s.mapReads === 0) return mock.interact('guide_map', 'read', {}, 'Mock policy: study the whole maze before giving directions.');
      const plan = planNavigator(s.nav.x, s.nav.y, gateMaskOf(s), cpMaskOf(s));
      if (ctx.lastResult?.startsWith(MAP_READ_HEADER))
        return mock.team(`Jahan khade ho wahan se route: ${describePlan(plan)}. Har move ke baad batana kya dikh raha hai.`, 'Mock policy: give the full route up front.');
      const plate = nextPlateWithoutLantern(s);
      if (plate) return mock.interact('guide_map', 'place_marker', { x: plate[0], y: plate[1], symbol: 'star' }, 'Mock policy: hang a lantern over the next switch plate.');
      if (ctx.step % 4 === 0 && plan.length) return mock.team(`Ab aage: ${describePlan(plan.slice(0, 3))}.`, 'Mock policy: keep the navigator on track.');
      return mock.wait('Mock policy: watching the navigator from the tower.');
    }
    if (s.exitReached) return mock.wait('Mock policy: out of the maze.');
    const plan = planNavigator(s.nav.x, s.nav.y, gateMaskOf(s), cpMaskOf(s));
    const next = plan[0];
    if (!next) return mock.wait('Mock policy: waiting for directions.');
    // Seeded variance: occasionally mishear a direction (bounded so the run still finishes within the limits).
    const slack = ctx.actionsLeft - plan.length;
    if (next.kind === 'move' && s.wrongTurns + s.wallBumps < 2 && slack >= 6 && ctx.rng.chance(0.15)) {
      const wrong = ctx.rng.pick(DIRECTIONS.filter((d) => d !== next.direction));
      return mock.interact('navigator', 'move', { direction: wrong, steps: ctx.rng.int(1, 2) }, 'Mock policy: misheard the direction.', `${wrong} jaana hai na?`);
    }
    if (next.kind === 'activate') return mock.interact('navigator', 'activate_switch', {}, 'Mock policy: pressing the switch plate the guide described.', 'Plate pe aa gaye — daba rahe hain.');
    return mock.interact('navigator', 'move', { direction: next.direction, steps: next.steps }, `Mock policy: following the guide (${next.direction} ${next.steps}).`, `Chalo, ${next.direction} ${next.steps}.`);
  },
});
