import type { Vec2 } from '@pixel/shared';
import { WALK_TILES_PER_SECOND } from '@pixel/shared';
import type { EnvironmentDefinition, PropPlacement } from './environment';

/**
 * Navigation grid + A* pathfinding. Deterministic: ties are broken by insertion order and a fixed neighbour order,
 * so the same query always yields the same path on server and client.
 */
export class NavGrid {
  readonly width: number;
  readonly height: number;
  private readonly walkable: Uint8Array;

  constructor(width: number, height: number, walkable: Uint8Array) {
    this.width = width;
    this.height = height;
    this.walkable = walkable;
  }

  static fromEnvironment(env: EnvironmentDefinition): NavGrid {
    const walkable = new Uint8Array(env.width * env.height);
    for (let y = 0; y < env.height; y++) {
      const row = env.tiles[y] ?? '';
      for (let x = 0; x < env.width; x++) {
        const entry = env.legend[row[x] ?? ''];
        walkable[y * env.width + x] = entry?.walkable ? 1 : 0;
      }
    }
    for (const p of env.props) {
      if (!p.blocking) continue;
      for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) walkable[y * env.width + x] = 0;
    }
    return new NavGrid(env.width, env.height, walkable);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  isWalkable(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.walkable[y * this.width + x] === 1;
  }

  /** Clone with extra blocked tiles (e.g. closed maze gates). */
  withBlocked(tiles: Vec2[]): NavGrid {
    const copy = new Uint8Array(this.walkable);
    for (const t of tiles) if (this.inBounds(t.x, t.y)) copy[t.y * this.width + t.x] = 0;
    return new NavGrid(this.width, this.height, copy);
  }

  /** Clone with extra walkable tiles (e.g. opened gates). */
  withOpened(tiles: Vec2[]): NavGrid {
    const copy = new Uint8Array(this.walkable);
    for (const t of tiles) if (this.inBounds(t.x, t.y)) copy[t.y * this.width + t.x] = 1;
    return new NavGrid(this.width, this.height, copy);
  }

  /**
   * A* shortest path (4-connected). Returns the list of tiles from start (inclusive) to goal (inclusive),
   * or null if unreachable.
   */
  findPath(start: Vec2, goal: Vec2): Vec2[] | null {
    if (!this.isWalkable(goal.x, goal.y)) return null;
    if (start.x === goal.x && start.y === goal.y) return [{ ...start }];
    const w = this.width;
    const startIdx = start.y * w + start.x;
    const goalIdx = goal.y * w + goal.x;
    const gScore = new Float64Array(this.width * this.height).fill(Infinity);
    const cameFrom = new Int32Array(this.width * this.height).fill(-1);
    const closed = new Uint8Array(this.width * this.height);
    gScore[startIdx] = 0;
    const heap = new MinHeap();
    let counter = 0;
    heap.push(heuristic(start, goal), counter++, startIdx);
    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const;
    while (heap.size > 0) {
      const current = heap.pop()!;
      if (current === goalIdx) return this.reconstruct(cameFrom, current);
      if (closed[current]) continue;
      closed[current] = 1;
      const cx = current % w;
      const cy = (current - cx) / w;
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        // The start tile may be unwalkable (agent standing inside a doorway prop); neighbours must be walkable.
        if (!this.isWalkable(nx, ny)) continue;
        const ni = ny * w + nx;
        if (closed[ni]) continue;
        const tentative = gScore[current]! + 1;
        if (tentative < gScore[ni]!) {
          gScore[ni] = tentative;
          cameFrom[ni] = current;
          heap.push(tentative + heuristic({ x: nx, y: ny }, goal), counter++, ni);
        }
      }
    }
    return null;
  }

  private reconstruct(cameFrom: Int32Array, end: number): Vec2[] {
    const out: Vec2[] = [];
    let cur = end;
    while (cur !== -1) {
      out.push({ x: cur % this.width, y: Math.floor(cur / this.width) });
      cur = cameFrom[cur]!;
    }
    return out.reverse();
  }

  /** Walkable tiles orthogonally adjacent to a rectangle (where an agent can stand to use an object). */
  interactionTiles(rect: { x: number; y: number; w: number; h: number }): Vec2[] {
    const tiles: Vec2[] = [];
    const seen = new Set<number>();
    const add = (x: number, y: number) => {
      if (!this.isWalkable(x, y)) return;
      const k = y * this.width + x;
      if (seen.has(k)) return;
      seen.add(k);
      tiles.push({ x, y });
    };
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      add(x, rect.y + rect.h); // below first: characters face up toward objects, the most natural pose
      add(x, rect.y - 1);
    }
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      add(rect.x - 1, y);
      add(rect.x + rect.w, y);
    }
    return tiles;
  }

  /** Nearest walkable tile to a point (BFS), used when a zone centre is blocked. */
  nearestWalkable(from: Vec2): Vec2 | null {
    if (this.isWalkable(from.x, from.y)) return { ...from };
    const seen = new Set<number>([from.y * this.width + from.x]);
    const queue: Vec2[] = [from];
    while (queue.length) {
      const p = queue.shift()!;
      for (const [dx, dy] of [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ] as const) {
        const nx = p.x + dx;
        const ny = p.y + dy;
        if (!this.inBounds(nx, ny)) continue;
        const k = ny * this.width + nx;
        if (seen.has(k)) continue;
        seen.add(k);
        if (this.isWalkable(nx, ny)) return { x: nx, y: ny };
        queue.push({ x: nx, y: ny });
      }
    }
    return null;
  }
}

function heuristic(a: Vec2, b: Vec2): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** Binary min-heap keyed by (priority, insertion counter) for deterministic ordering. */
class MinHeap {
  private prio: number[] = [];
  private order: number[] = [];
  private vals: number[] = [];

  get size(): number {
    return this.vals.length;
  }

  push(priority: number, order: number, value: number): void {
    this.prio.push(priority);
    this.order.push(order);
    this.vals.push(value);
    this.up(this.vals.length - 1);
  }

  pop(): number | undefined {
    if (this.vals.length === 0) return undefined;
    const top = this.vals[0];
    const last = this.vals.length - 1;
    this.swap(0, last);
    this.prio.pop();
    this.order.pop();
    this.vals.pop();
    this.down(0);
    return top;
  }

  private less(i: number, j: number): boolean {
    return this.prio[i]! < this.prio[j]! || (this.prio[i] === this.prio[j] && this.order[i]! < this.order[j]!);
  }

  private swap(i: number, j: number): void {
    [this.prio[i], this.prio[j]] = [this.prio[j]!, this.prio[i]!];
    [this.order[i], this.order[j]] = [this.order[j]!, this.order[i]!];
    [this.vals[i], this.vals[j]] = [this.vals[j]!, this.vals[i]!];
  }

  private up(i: number): void {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }

  private down(i: number): void {
    const n = this.vals.length;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.less(l, m)) m = l;
      if (r < n && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
  }
}

/** Duration in simulated ms to walk a path (number of steps / walking speed). */
export function pathDurationMs(path: Vec2[], tilesPerSecond = WALK_TILES_PER_SECOND): number {
  const steps = Math.max(0, path.length - 1);
  return Math.round((steps / tilesPerSecond) * 1000);
}

export function facingBetween(from: Vec2, to: Vec2): 'down' | 'up' | 'left' | 'right' {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

export function manhattan(a: Vec2, b: Vec2): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** True when `pos` is orthogonally adjacent to (or inside) the prop footprint. */
export function isAdjacentToRect(pos: Vec2, rect: Pick<PropPlacement, 'x' | 'y' | 'w' | 'h'>): boolean {
  const insideX = pos.x >= rect.x && pos.x < rect.x + rect.w;
  const insideY = pos.y >= rect.y && pos.y < rect.y + rect.h;
  if (insideX && insideY) return true;
  if (insideX && (pos.y === rect.y - 1 || pos.y === rect.y + rect.h)) return true;
  if (insideY && (pos.x === rect.x - 1 || pos.x === rect.x + rect.w)) return true;
  return false;
}
