/**
 * Tile painters: seamless 16×16 textures for every TileKind in every theme, drawn in three-quarter top-down style.
 *
 * - Variants add subtle texture variety; features that cross a tile edge use variant-independent tones so any mix of
 *   variants tiles seamlessly.
 * - Neighbours add depth and transitions: wall/hedge caps with front faces when the south neighbour is open ground,
 *   rims where a wall meets something else, soft shadows cast by walls/hedges onto the ground to their south/east,
 *   grass creeping onto paths, earth banks above water, rug borders, stage lips and bridge rails.
 * - `tileSignature()` gives a canonical cache key: two calls with the same signature, theme and variant paint the
 *   same pixels.
 */
import { PixelBuffer, noise2, type RGBA } from '@pixel/character-assets';
import type { TileKind } from '@pixel/sim-core';
import { palFor, type Pal } from './palette';
import { Layer, Rng, hashStr, lerp, withAlpha, type Ramp } from './util';

export const TILE_SIZE = 16;

export interface TileNeighbors {
  n?: TileKind;
  s?: TileKind;
  e?: TileKind;
  w?: TileKind;
}

type Dir = 'n' | 'e' | 's' | 'w';
const DIRS: readonly Dir[] = ['n', 'e', 's', 'w'];
const DIR_INDEX: Record<Dir, number> = { n: 0, e: 1, s: 2, w: 3 };

export const TILE_KINDS: readonly TileKind[] = [
  'void',
  'wall',
  'floor_wood',
  'floor_tile',
  'floor_stone',
  'floor_metal',
  'carpet',
  'rug',
  'grass',
  'path',
  'dirt',
  'sand',
  'water',
  'hedge',
  'flowers',
  'stage',
  'bridge',
  'gravel',
];

const VARIANTS: Record<TileKind, number> = {
  void: 1,
  wall: 3,
  floor_wood: 4,
  floor_tile: 2,
  floor_stone: 4,
  floor_metal: 2,
  carpet: 2,
  rug: 2,
  grass: 4,
  path: 3,
  dirt: 3,
  sand: 3,
  water: 3,
  hedge: 3,
  flowers: 4,
  stage: 2,
  bridge: 2,
  gravel: 3,
};

/** How many visually distinct variants of a tile kind are worth pre-generating (1–4). */
export function tileVariantCount(kind: TileKind): number {
  return VARIANTS[kind] ?? 1;
}

/** Deterministic variant choice for a map cell (spreads variants without visible repetition). */
export function tileVariantAt(kind: TileKind, x: number, y: number): number {
  const n = tileVariantCount(kind);
  if (n <= 1) return 0;
  // Mostly variant 0 (the calm base texture), the others sprinkled in.
  const r = noise2(x, y, 7919);
  if (r < 0.46) return 0;
  return 1 + Math.floor(((r - 0.46) / 0.54) * (n - 1));
}

const TALL = new Set<string>(['wall', 'hedge']);
const HARD_OUTDOOR = new Set<string>(['path', 'dirt', 'sand', 'gravel', 'floor_stone']);

function resolveNeighbors(kind: TileKind, nb?: TileNeighbors): Record<Dir, string> {
  if (!nb) {
    // No neighbour info: walls/hedges read best as a straight run with a front face; everything else as a field.
    if (kind === 'wall') return { n: 'wall', e: 'wall', w: 'wall', s: 'floor_wood' };
    if (kind === 'hedge') return { n: 'hedge', e: 'hedge', w: 'hedge', s: 'grass' };
    return { n: kind, e: kind, s: kind, w: kind };
  }
  // A missing neighbour (map edge) is treated as more of the same.
  return { n: nb.n ?? kind, e: nb.e ?? kind, s: nb.s ?? kind, w: nb.w ?? kind };
}

/** The neighbour-derived features that influence how a tile is painted. */
export function tileFlags(kind: TileKind, nb?: TileNeighbors): Set<string> {
  const r = resolveNeighbors(kind, nb);
  const f = new Set<string>();
  const on = (c: boolean, name: string) => {
    if (c) f.add(name);
  };
  switch (kind) {
    case 'void':
      return f;
    case 'wall':
    case 'hedge':
      on(!TALL.has(r.s) && r.s !== 'void', 'face');
      on(r.n !== kind, 'edge_n');
      on(r.e !== kind, 'edge_e');
      on(r.w !== kind, 'edge_w');
      return f;
    case 'water':
      for (const d of DIRS) on(r[d] !== 'water' && r[d] !== 'bridge', `edge_${d}`);
      on(TALL.has(r.n), 'shadow_n');
      on(TALL.has(r.w), 'shadow_w');
      return f;
    case 'bridge':
      for (const d of DIRS) on(r[d] === 'water', `rail_${d}`);
      break;
    case 'rug':
      for (const d of DIRS) on(r[d] !== 'rug', `edge_${d}`);
      break;
    case 'carpet':
      for (const d of DIRS) on(r[d] !== 'carpet' && r[d] !== 'rug' && !TALL.has(r[d]) && r[d] !== 'void', `edge_${d}`);
      break;
    case 'stage':
      on(r.s !== 'stage', 'edge_s');
      on(r.e !== 'stage' && !TALL.has(r.e), 'edge_e');
      on(r.w !== 'stage' && !TALL.has(r.w), 'edge_w');
      on(r.n !== 'stage' && !TALL.has(r.n) && r.n !== 'void', 'edge_n');
      break;
    case 'flowers':
      for (const d of DIRS) on(r[d] !== 'flowers', `edge_${d}`);
      break;
    default:
      if (HARD_OUTDOOR.has(kind)) for (const d of DIRS) on(r[d] === 'grass', `grass_${d}`);
  }
  on(TALL.has(r.n), 'shadow_n');
  on(TALL.has(r.w), 'shadow_w');
  on(r.s === 'water' && kind !== 'bridge', 'bank_s');
  return f;
}

/** Canonical cache key for the neighbour-dependent look of a tile (combine with theme + variant). */
export function tileSignature(kind: TileKind, nb?: TileNeighbors): string {
  return `${kind}|${[...tileFlags(kind, nb)].sort().join(',')}`;
}

interface TileCtx {
  L: Layer;
  P: Pal;
  v: number;
  f: Set<string>;
  seed: number;
  rnd: Rng;
}

type TilePainter = (ctx: TileCtx) => void;

const toneOf = (r: Ramp, t: number): RGBA => (t > 0 ? lerp(r.b, r.l1, Math.min(1, 0.45 * t)) : t < 0 ? lerp(r.b, r.d1, Math.min(1, -0.45 * t)) : r.b);
const tri = (n: number): number => (n < 0.33 ? -1 : n > 0.67 ? 1 : 0);

// ---------------------------------------------------------------------------------------------------------------
// Walls
// ---------------------------------------------------------------------------------------------------------------

const WALL_CAP = 5;

function paintWall({ L, P, v, f, seed }: TileCtx): void {
  const t = P.t;
  const top = P.r(t.wallTop);
  const face = f.has('face');
  const eN = f.has('edge_n');
  const eE = f.has('edge_e');
  const eW = f.has('edge_w');
  const capH = face ? WALL_CAP : 16;
  for (let y = 0; y < capH; y++)
    for (let x = 0; x < 16; x++) {
      const n = noise2(x, y, seed);
      L.set(x, y, n < 0.1 ? lerp(top.b, top.d1, 0.6) : n > 0.93 ? lerp(top.b, top.l1, 0.7) : top.b);
    }
  // Soft inner panel line on long cap runs (reads as the top of a thick wall).
  if (!face) for (let y = 0; y < 16; y++) if ((y + 2) % 8 === 0) L.hline(eW ? 2 : 0, y, 16 - (eW ? 2 : 0) - (eE ? 2 : 0), lerp(top.b, top.d1, 0.35));
  if (eN) {
    L.hline(0, 0, 16, top.d2);
    L.hline(0, 1, 16, top.l1);
  }
  if (eW) {
    L.vline(0, 0, capH, top.d2);
    L.vline(1, eN ? 1 : 0, capH - (eN ? 1 : 0), top.l1);
  }
  if (eE) {
    L.vline(15, 0, capH, top.d2);
    L.vline(14, eN ? 1 : 0, capH - (eN ? 1 : 0), lerp(top.b, top.d1, 0.6));
  }
  if (eN && eW) L.set(0, 0, top.d3).set(1, 1, top.l2);
  if (eN && eE) L.set(15, 0, top.d3);
  if (!face) return;
  // Lip of the cap catching the light.
  L.hline(eW ? 1 : 0, capH - 1, 16 - (eW ? 1 : 0) - (eE ? 1 : 0), top.l2);
  if (eW) L.set(0, capH - 1, top.d2);
  if (eE) L.set(15, capH - 1, top.d2);
  wallFace(L, P, v, seed, capH);
  // Wall ends: darker edges on the face.
  if (eW)
    for (let y = capH; y < 16; y++) {
      L.set(0, y, lerp(L.get(0, y), P.ink, 0.45));
      L.set(1, y, lerp(L.get(1, y), P.ink, 0.12));
    }
  if (eE)
    for (let y = capH; y < 16; y++) {
      L.set(15, y, lerp(L.get(15, y), P.ink, 0.55));
      L.set(14, y, lerp(L.get(14, y), P.ink, 0.18));
    }
}

function wallFace(L: Layer, P: Pal, v: number, seed: number, fy: number): void {
  const t = P.t;
  const F = P.r(t.wallFace);
  const T = P.r(t.wallTrim);
  const speck = (x: number, y: number, base: RGBA, r: Ramp, lo = 0.06, hi = 0.95): RGBA => {
    const n = noise2(x, y, seed + 11);
    return n < lo ? lerp(base, r.d1, 0.5) : n > hi ? lerp(base, r.l1, 0.6) : base;
  };
  const wainscot = (y0: number) => {
    // rail + grooved panelling down to a dark baseboard
    L.hline(0, y0, 16, T.l1);
    for (let y = y0 + 1; y < 15; y++)
      for (let x = 0; x < 16; x++) L.set(x, y, x % 8 === 3 ? T.d1 : x % 8 === 4 ? lerp(T.b, T.l1, 0.45) : speck(x, y, T.b, T, 0.04, 0.97));
    L.hline(0, 15, 16, T.d2);
  };
  switch (t.wallStyle) {
    case 'brick': {
      const mortar = lerp(lerp(F.l2, '#d9d0c0', 0.45), F.b, 0.2);
      L.hline(0, fy, 16, F.d3);
      for (let y = fy + 1; y < 15; y++) L.hline(0, y, 16, mortar);
      for (let c = 0; c < 3; c++) {
        const y0 = fy + 1 + c * 3;
        const off = (c % 2) * 4;
        for (let k = -1; k < 2; k++) {
          const bx = off + k * 8;
          const wraps = bx < 0 || bx + 7 > 16;
          const tone = wraps ? [0, -1, 1][c]! : tri(noise2(c, k + 3 * v, seed + 5));
          const base = toneOf(F, tone);
          for (let x = bx; x < bx + 7; x++) {
            if (x < 0 || x > 15) continue;
            L.set(x, y0, lerp(base, F.l1, 0.5));
            if (y0 + 1 < 15) L.set(x, y0 + 1, speck(x, y0 + 1, base, F));
          }
        }
      }
      if (v === 1) L.set(9, fy + 5, F.d2).set(10, fy + 5, F.d1);
      if (v === 2) L.dither(3, fy + 7, 3, 2, withAlpha(T.d1, 140));
      L.hline(0, 15, 16, F.d3);
      return;
    }
    case 'panel': {
      L.hline(0, fy, 16, F.d3);
      L.hline(0, fy + 1, 16, F.d2);
      for (let y = fy + 2; y < 10; y++)
        for (let x = 0; x < 16; x++) L.set(x, y, x % 4 === 0 ? lerp(F.b, F.l1, 0.3) : x % 4 === 2 ? lerp(F.b, F.d1, 0.25) : F.b);
      L.hline(0, 10, 16, T.l1);
      L.hline(0, 11, 16, T.d1);
      for (let x = 0; x < 16; x++) {
        const px = x % 8;
        const inPanel = px >= 1 && px <= 6;
        L.set(x, 12, inPanel ? T.l1 : T.b);
        L.set(x, 13, inPanel ? (px === 1 ? T.l1 : px === 6 ? T.d1 : lerp(T.b, T.l1, 0.2)) : px === 7 ? T.d1 : T.b);
        L.set(x, 14, inPanel ? T.d1 : T.b);
      }
      L.hline(0, 15, 16, T.d2);
      return;
    }
    case 'stripe': {
      L.hline(0, fy, 16, F.d3);
      L.hline(0, fy + 1, 16, F.d2);
      for (let y = fy + 2; y < 12; y++)
        for (let x = 0; x < 16; x++) {
          const m = x % 4;
          L.set(x, y, m === 3 ? F.d1 : m === 2 ? lerp(F.b, F.d1, 0.45) : speck(x, y, F.b, F, 0.03, 0.97));
        }
      wainscot(12);
      return;
    }
    case 'damask': {
      L.hline(0, fy, 16, F.d2);
      L.hline(0, fy + 1, 16, F.d1);
      for (let y = fy + 2; y < 12; y++)
        for (let x = 0; x < 16; x++) {
          const mx = (x + (((y - fy - 2) >> 2) % 2) * 4) % 8;
          const my = (y - fy - 2) % 4;
          const d = Math.abs(mx - 3) + Math.abs(my - 1);
          L.set(x, y, d === 0 ? T.l1 : d === 1 ? lerp(F.b, F.l2, 0.7) : d === 2 && my === 1 ? lerp(F.b, F.d1, 0.3) : F.b);
        }
      wainscot(12);
      return;
    }
    case 'block': {
      L.hline(0, fy, 16, F.d3);
      const courses = [fy + 1, fy + 6];
      L.rect(0, fy + 1, 16, 15 - fy, F.d2);
      courses.forEach((y0, c) => {
        const off = (c % 2) * 4;
        for (let k = -1; k < 2; k++) {
          const bx = off + k * 8;
          const wraps = bx < 0 || bx + 7 > 16;
          const tone = wraps ? [1, 0][c]! : tri(noise2(c, k + 3 * v, seed + 5));
          const base = toneOf(F, tone);
          for (let y = y0; y < Math.min(15, y0 + 4); y++)
            for (let x = bx; x < bx + 7; x++) {
              if (x < 0 || x > 15) continue;
              let col = speck(x, y, base, F, 0.07, 0.96);
              if (y === y0) col = lerp(base, F.l1, 0.65);
              else if (x === bx) col = lerp(base, F.l1, 0.3);
              else if (y === y0 + 3 || x === bx + 6) col = lerp(base, F.d1, 0.5);
              L.set(x, y, col);
            }
        }
      });
      if (v === 1) {
        // carved glyph
        const g = T.b;
        L.set(4, fy + 2, g).set(5, fy + 2, g).set(6, fy + 2, g).set(5, fy + 3, g).set(4, fy + 3, T.d1).set(6, fy + 3, T.d1);
      }
      if (v === 2) L.set(11, fy + 7, F.d2).set(12, fy + 8, F.d2).set(12, fy + 9, F.d1);
      // mossy/dusty foot
      for (let x = 0; x < 16; x++) if (noise2(x, 3, seed) > 0.62) L.set(x, 14, lerp(T.b, F.d1, 0.3));
      L.hline(0, 15, 16, F.d3);
      return;
    }
    case 'tech': {
      const glow = P.r(t.screen);
      L.hline(0, fy, 16, F.d3);
      L.hline(0, fy + 1, 16, F.d1);
      for (let y = fy + 2; y < 12; y++)
        for (let x = 0; x < 16; x++) L.set(x, y, x === 7 ? F.d1 : x === 8 ? F.l1 : speck(x, y, F.b, F, 0.03, 0.98));
      for (let x = 0; x < 16; x++) L.set(x, fy + 3, x % 4 === 3 ? F.d2 : x % 4 === 0 ? glow.l2 : glow.l1);
      L.hline(0, fy + 4, 16, lerp(F.b, glow.b, 0.25));
      L.set(2, fy + 6, F.l2).set(13, fy + 6, F.l2);
      L.hline(0, 12, 16, T.l1);
      for (let x = 0; x < 16; x++) L.set(x, 13, (x + (v % 2) * 2) % 4 < 2 ? T.b : T.d1);
      L.hline(0, 14, 16, F.d1);
      L.hline(0, 15, 16, F.d2);
      return;
    }
    case 'drape': {
      L.hline(0, fy, 16, T.l1);
      L.hline(0, fy + 1, 16, T.b);
      L.hline(0, fy + 2, 16, T.d1);
      for (let y = fy + 3; y < 15; y++)
        for (let x = 0; x < 16; x++) {
          const m = (x + (y > 11 ? 1 : 0)) % 4;
          L.set(x, y, [F.l1, F.b, F.d1, F.d2][m]!);
        }
      for (let x = 1; x < 16; x += 4) L.set(x, fy + 3, T.b).set(x, fy + 4, T.d1);
      L.hline(0, 15, 16, F.d3);
      return;
    }
    case 'corrugated': {
      L.hline(0, fy, 16, F.d3);
      L.hline(0, fy + 1, 16, F.d2);
      for (let y = fy + 2; y < 14; y++) for (let x = 0; x < 16; x++) L.set(x, y, [F.l1, F.b, F.d1, F.b][x % 4]!);
      L.hline(0, 10, 16, T.l1);
      L.hline(0, 11, 16, T.b);
      L.hline(0, 12, 16, T.d1);
      for (let x = 2; x < 16; x += 8) L.set(x, fy + 2, F.l2);
      L.hline(0, 14, 16, lerp(F.d1, '#8a8a88', 0.4));
      L.hline(0, 15, 16, F.d3);
      return;
    }
    case 'marble': {
      L.hline(0, fy, 16, F.d2);
      L.hline(0, fy + 1, 16, T.b);
      for (let y = fy + 2; y < 14; y++)
        for (let x = 0; x < 16; x++) {
          const vein = Math.abs(((x * 0.8 + y * 1.4 + noise2(x >> 1, y >> 1, seed) * 2.4) % 7) - 3.5) < 0.45;
          let col = vein ? lerp(F.b, F.d1, 0.55) : speck(x, y, F.b, F, 0.02, 0.9);
          if (x === 0) col = F.l2;
          else if (x === 1) col = F.l1;
          else if (x === 2) col = lerp(F.b, F.d1, 0.6);
          L.set(x, y, col);
        }
      L.hline(0, 14, 16, T.b);
      L.hline(0, 15, 16, F.d2);
      return;
    }
    case 'dots': {
      L.hline(0, fy, 16, F.d2);
      L.hline(0, fy + 1, 16, F.d1);
      const paper = P.r(t.paper);
      for (let y = fy + 2; y < 12; y++)
        for (let x = 0; x < 16; x++) {
          const ry = y - fy - 2;
          const dotA = x % 8 === 2 && ry === 1;
          const dotB = x % 8 === 6 && ry === 3;
          L.set(x, y, dotA ? paper.b : dotB ? T.b : F.b);
        }
      L.hline(0, 12, 16, paper.l1);
      L.hline(0, 13, 16, T.b);
      L.hline(0, 14, 16, T.d1);
      L.hline(0, 15, 16, T.d2);
      return;
    }
    case 'band': {
      const blue = P.r(t.accent2);
      L.hline(0, fy, 16, F.d2);
      L.hline(0, fy + 1, 16, F.d1);
      for (let y = fy + 2; y < 9; y++) for (let x = 0; x < 16; x++) L.set(x, y, speck(x, y, F.b, F));
      L.hline(0, 9, 16, T.l1);
      L.hline(0, 10, 16, T.b);
      L.hline(0, 11, 16, T.d1);
      L.hline(0, 12, 16, blue.b);
      L.hline(0, 13, 16, F.b);
      L.hline(0, 14, 16, F.d1);
      L.hline(0, 15, 16, F.d2);
      return;
    }
    case 'plaster':
    default: {
      L.hline(0, fy, 16, F.d2);
      L.hline(0, fy + 1, 16, F.d1);
      for (let y = fy + 2; y < 11; y++) for (let x = 0; x < 16; x++) L.set(x, y, speck(x, y, F.b, F));
      if (v === 1) L.set(10, fy + 2, F.d1).set(11, fy + 3, F.d1).set(11, fy + 4, lerp(F.b, F.d1, 0.6)).set(12, fy + 5, lerp(F.b, F.d1, 0.4));
      if (v === 2) L.set(4, fy + 3, F.l2).set(5, fy + 3, F.l2).set(4, fy + 4, F.l1).set(5, fy + 4, lerp(F.b, F.d1, 0.4));
      wainscot(11);
      return;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Floors
// ---------------------------------------------------------------------------------------------------------------

const PLANK_WRAP_TONE = [0, -1, 1, 0];

function planks(L: Layer, r: Ramp, v: number, seed: number, gloss: boolean): void {
  for (let row = 0; row < 4; row++) {
    const y0 = row * 4;
    // Planks are longer than a tile: only some rows end inside this tile (variant-dependent), so seams never line up
    // into a brick pattern. Segments that touch the tile edge share a per-row tone, keeping any variant mix seamless.
    const seams: number[] = [];
    if (noise2(row, v, seed + 17) < 0.4) seams.push(2 + Math.floor(noise2(row, v, seed + 3) * 12));
    if (seams.length && noise2(row, v, seed + 29) < 0.15) seams.push((seams[0]! + 6 + Math.floor(noise2(row, v, seed + 5) * 3)) % 16);
    const gapC = lerp(r.b, r.d1, 0.78);
    const seamC = lerp(r.b, r.d1, 0.62);
    seams.sort((a, b) => a - b);
    const first = seams.length ? seams[0]! : 99;
    const last = seams.length ? seams[seams.length - 1]! : -1;
    for (let x = 0; x < 16; x++) {
      if (seams.includes(x)) {
        // board end: one clean line in the gap colour, so smoothing keeps straight T-junctions
        L.set(x, y0, seamC).set(x, y0 + 1, seamC).set(x, y0 + 2, seamC).set(x, y0 + 3, gapC);
        continue;
      }
      let tone: number;
      if (x < first || x > last) tone = PLANK_WRAP_TONE[row]!;
      else tone = tri(noise2(row, seams.findIndex((s) => s > x) + 10 * v, seed + 23));
      const base = tone > 0 ? lerp(r.b, r.l1, 0.2) : tone < 0 ? lerp(r.b, r.d1, 0.2) : r.b;
      L.set(x, y0, lerp(base, r.l1, 0.12));
      // grain: long soft streaks in the middle of the board only (never touching the gap line, which keeps the
      // gaps straight when the art is smoothed)
      const g = noise2(x >> 2, row, seed + 31);
      L.set(x, y0 + 1, g < 0.16 ? lerp(base, r.d1, 0.22) : g > 0.9 ? lerp(base, r.l1, 0.25) : base);
      L.set(x, y0 + 2, base);
      L.set(x, y0 + 3, gapC);
    }
    if (gloss) {
      const gx = (5 + row * 7 + v * 3) % 14;
      L.set(gx, y0 + 1, r.l2).set(gx + 1, y0 + 1, lerp(r.l1, r.l2, 0.5));
    }
  }
  if (v === 3) {
    // a knot
    L.set(9, 6, r.d2).set(10, 6, r.d1).set(9, 5, lerp(r.b, r.l1, 0.5));
  }
}

function paintWood({ L, P, v, seed }: TileCtx): void {
  planks(L, P.r(P.t.wood), v, seed, false);
}

function paintTiles({ L, P, v, seed }: TileCtx): void {
  const A = P.r(P.t.tileA);
  const B = P.r(P.t.tileB);
  const grout = lerp(lerp(A.d1, B.d1, 0.5), A.b, 0.3);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const R = ((x >> 3) + (y >> 3)) % 2 === 0 ? A : B;
      const lx = x & 7;
      const ly = y & 7;
      let c: RGBA = R.b;
      if (lx === 7 || ly === 7) c = grout;
      else if (ly === 0 || lx === 0) c = lerp(R.b, R.l1, 0.55);
      else if (ly === 6 || lx === 6) c = lerp(R.b, R.d1, 0.35);
      else if (noise2(x, y, seed) < 0.05) c = lerp(R.b, R.d1, 0.3);
      L.set(x, y, c);
    }
  // glints on the glossy tiles
  const g = (v === 0 ? [0, 3] : [1, 2]) as number[];
  for (const cell of g) {
    const cx = (cell % 2) * 8;
    const cy = (cell >> 1) * 8;
    const R = ((cx >> 3) + (cy >> 3)) % 2 === 0 ? A : B;
    L.set(cx + 2, cy + 1, R.l2).set(cx + 1, cy + 2, R.l2).set(cx + 3, cy + 1, lerp(R.l1, R.l2, 0.5));
  }
}

const FLAG_LAYOUTS: Array<Array<[number, number, number, number]>> = [
  [
    [0, 0, 9, 7],
    [10, 0, 5, 7],
    [0, 8, 5, 7],
    [6, 8, 9, 7],
  ],
  [
    [0, 0, 6, 9],
    [7, 0, 8, 5],
    [7, 6, 8, 9],
    [0, 10, 6, 5],
  ],
  [
    [0, 0, 15, 6],
    [0, 7, 7, 8],
    [8, 7, 7, 8],
  ],
  [
    [0, 0, 7, 4],
    [8, 0, 7, 9],
    [0, 5, 7, 10],
    [8, 10, 7, 5],
  ],
];

function flagstones(L: Layer, r: Ramp, v: number, seed: number): void {
  const grout = lerp(r.d1, r.d2, 0.55);
  L.rect(0, 0, 16, 16, grout);
  FLAG_LAYOUTS[v % FLAG_LAYOUTS.length]!.forEach(([x, y, w, h], i) => {
    const base = toneOf(r, tri(noise2(i, v, seed + 2)));
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) {
        const cornerX = xx === x || xx === x + w - 1;
        const cornerY = yy === y || yy === y + h - 1;
        if (cornerX && cornerY) continue;
        const n = noise2(xx, yy, seed + 9);
        let c: RGBA = n < 0.08 ? lerp(base, r.d1, 0.45) : n > 0.95 ? lerp(base, r.l1, 0.7) : base;
        if (yy === y) c = lerp(base, r.l1, 0.7);
        else if (xx === x) c = lerp(base, r.l1, 0.4);
        else if (yy === y + h - 1) c = lerp(base, r.d1, 0.65);
        else if (xx === x + w - 1) c = lerp(base, r.d1, 0.45);
        L.set(xx, yy, c);
      }
  });
}

function paintStone({ L, P, v, seed }: TileCtx): void {
  flagstones(L, P.r(P.t.stone), v, seed);
}

function paintMetal({ L, P, v, seed }: TileCtx): void {
  const r = P.r(P.t.metal);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      if (v === 0) {
        const yy = y % 4;
        const xx = (x + ((y >> 2) % 2) * 2) % 4;
        L.set(x, y, yy === 1 && xx === 1 ? r.l1 : yy === 2 && xx === 2 ? lerp(r.b, r.d1, 0.7) : r.b);
      } else {
        const n = noise2(x >> 2, y, seed);
        L.set(x, y, n > 0.75 ? lerp(r.b, r.l1, 0.45) : n < 0.2 ? lerp(r.b, r.d1, 0.35) : r.b);
      }
    }
  L.hline(0, 0, 15, lerp(r.b, r.l1, 0.8));
  L.vline(0, 1, 14, lerp(r.b, r.l1, 0.5));
  L.hline(0, 15, 16, r.d2);
  L.vline(15, 0, 16, r.d2);
  for (const [x, y] of [
    [2, 2],
    [12, 2],
    [2, 12],
    [12, 12],
  ] as const)
    L.set(x, y, r.l2).set(x + 1, y, r.l1).set(x, y + 1, r.d1).set(x + 1, y + 1, r.d2);
}

function paintCarpet({ L, P, v, f, seed }: TileCtx): void {
  const r = P.r(P.t.carpet);
  const m = P.r(P.t.carpetMotif);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const n = noise2(x, y, seed);
      let c: RGBA = n < 0.16 ? lerp(r.b, r.d1, 0.4) : n > 0.9 ? lerp(r.b, r.l1, 0.4) : r.b;
      const ox = (x + ((y >> 3) & 1) * 4) & 7;
      const oy = y & 7;
      const d = Math.abs(ox - 3) + Math.abs(oy - 3);
      if (v === 0) {
        if (d === 2) c = lerp(c, m.b, 0.75);
        else if (d === 0) c = m.l1;
      } else if ((ox === 3 && (oy === 2 || oy === 4)) || (oy === 3 && (ox === 2 || ox === 4))) c = lerp(c, m.b, 0.7);
      else if (d === 0) c = m.l2;
      L.set(x, y, c);
    }
  binding(L, r, f);
}

function binding(L: Layer, r: Ramp, f: Set<string>): void {
  if (f.has('edge_n')) L.hline(0, 0, 16, r.d2).hline(0, 1, 16, lerp(r.b, r.d1, 0.5));
  if (f.has('edge_s')) L.hline(0, 15, 16, r.d2).hline(0, 14, 16, lerp(r.b, r.d1, 0.5));
  if (f.has('edge_w')) L.vline(0, 0, 16, r.d2).vline(1, 0, 16, lerp(r.b, r.d1, 0.4));
  if (f.has('edge_e')) L.vline(15, 0, 16, r.d2).vline(14, 0, 16, lerp(r.b, r.d1, 0.4));
}

function paintRug({ L, P, v, f }: TileCtx): void {
  const r = P.r(P.t.rug);
  const bd = P.r(P.t.rugBorder);
  const m = P.r(P.t.rugMotif);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      let c: RGBA = (x + 2 * y) % 6 === 0 ? lerp(r.b, r.d1, 0.16) : r.b;
      const dx = Math.abs(x - 7.5);
      const dy = Math.abs(y - 7.5);
      const d = dx + dy;
      if (d === 7) c = lerp(r.b, m.b, 0.5);
      else if (d === 8) c = lerp(r.b, r.d1, 0.3);
      if (v === 0) {
        if (d === 1) c = bd.l1;
        else if (d === 3) c = lerp(r.b, bd.b, 0.65);
      } else {
        if (d === 1) c = lerp(r.b, m.b, 0.7);
        else if (d === 2 && dx === dy) c = bd.b;
      }
      L.set(x, y, c);
    }
  const band = (along: (i: number, k: number) => [number, number]) => {
    for (let i = 0; i < 16; i++) {
      const [x0, y0] = along(i, 0);
      const [x1, y1] = along(i, 1);
      const [x2, y2] = along(i, 2);
      const [x3, y3] = along(i, 3);
      L.set(x0, y0, i % 2 === 0 ? m.l1 : bd.d1);
      L.set(x1, y1, bd.b);
      L.set(x2, y2, i % 3 === 1 ? m.l1 : bd.l1);
      L.set(x3, y3, r.d2);
    }
  };
  if (f.has('edge_n')) band((i, k) => [i, k]);
  if (f.has('edge_s')) band((i, k) => [i, 15 - k]);
  if (f.has('edge_w')) band((i, k) => [k, i]);
  if (f.has('edge_e')) band((i, k) => [15 - k, i]);
}

// ---------------------------------------------------------------------------------------------------------------
// Outdoors
// ---------------------------------------------------------------------------------------------------------------

function paintGrass({ L, P, v, seed, rnd }: TileCtx): void {
  const g = P.r(P.t.grass);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const n = noise2(x, y, seed);
      L.set(x, y, n < 0.08 ? lerp(g.b, g.d1, 0.7) : n > 0.94 ? lerp(g.b, g.l1, 0.8) : g.b);
    }
  // soft darker patch
  const pcx = rnd.int(4, 11);
  const pcy = rnd.int(4, 11);
  for (let y = pcy - 3; y <= pcy + 3; y++)
    for (let x = pcx - 3; x <= pcx + 3; x++) if ((x - pcx) ** 2 + (y - pcy) ** 2 <= 7 && (x + y) % 2 === 0) L.set(x, y, lerp(g.b, g.d1, 0.55));
  // tufts
  const tufts = 3 + (v % 2);
  for (let i = 0; i < tufts; i++) {
    const x = rnd.int(2, 13);
    const y = rnd.int(3, 14);
    L.set(x - 1, y, g.d1).set(x, y, g.d1).set(x + 1, y, g.d1);
    L.set(x - 1, y - 1, g.l1).set(x + 1, y - 1, g.l1).set(x, y - 1, g.l1).set(x, y - 2, g.l2);
  }
  // single blades
  for (let i = 0; i < 4; i++) {
    const x = rnd.int(1, 14);
    const y = rnd.int(2, 14);
    L.set(x, y, g.l1).set(x, y + 1, lerp(g.b, g.d1, 0.6));
  }
  // flowers sprinkled in some variants
  const flowers = v === 3 ? 2 : v === 2 ? 1 : 0;
  for (let i = 0; i < flowers; i++) {
    const x = rnd.int(2, 13);
    const y = rnd.int(2, 12);
    const petal = P.r(rnd.pick(P.t.flowers));
    L.set(x - 1, y, petal.l1).set(x + 1, y, petal.b).set(x, y - 1, petal.l1).set(x, y + 1, petal.b);
    L.set(x, y, petal.b[0] > 200 && petal.b[1] > 180 && petal.b[2] < 140 ? '#e0703a' : '#ffe27a');
    L.set(x + 1, y + 1, lerp(g.b, g.d1, 0.6));
  }
}

function paintPath({ L, P, v, seed }: TileCtx): void {
  const r = P.r(P.t.path);
  L.rect(0, 0, 16, 16, lerp(r.b, r.d1, 0.7));
  for (let row = 0; row < 2; row++) {
    const y0 = row * 8;
    const off = row * 4;
    for (let k = -1; k < 2; k++) {
      const bx = off + k * 8;
      const wraps = bx < 0 || bx + 7 > 16;
      const tone = wraps ? [1, -1][row]! : tri(noise2(row, k + 3 * v, seed + 5));
      const base = tone > 0 ? lerp(r.b, r.l1, 0.3) : tone < 0 ? lerp(r.b, r.d1, 0.22) : r.b;
      for (let yy = 0; yy < 7; yy++)
        for (let xx = 0; xx < 7; xx++) {
          const x = bx + xx;
          if (x < 0 || x > 15) continue;
          if ((xx === 0 || xx === 6) && (yy === 0 || yy === 6)) continue;
          let c: RGBA = base;
          if (yy === 0) c = lerp(base, r.l1, 0.55);
          else if (xx === 0) c = lerp(base, r.l1, 0.25);
          else if (yy === 6) c = lerp(base, r.d1, 0.45);
          else if (xx === 6) c = lerp(base, r.d1, 0.22);
          else {
            const n = noise2(x, y0 + yy, seed + 13);
            if (n < 0.06) c = lerp(base, r.d1, 0.4);
            else if (n > 0.95) c = lerp(base, r.l1, 0.5);
          }
          L.set(x, y0 + yy, c);
        }
    }
  }
  if (v === 2) L.set(9, 3, lerp(r.b, r.d1, 0.8)).set(10, 4, lerp(r.b, r.d1, 0.8)).set(10, 5, lerp(r.b, r.d1, 0.6));
}

function paintDirt({ L, P, v, seed, rnd }: TileCtx): void {
  const r = P.r(P.t.dirt);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const n = noise2(x, y, seed);
      L.set(x, y, n < 0.12 ? lerp(r.b, r.d1, 0.6) : n > 0.9 ? lerp(r.b, r.l1, 0.5) : r.b);
    }
  for (let i = 0; i < 4 + v; i++) {
    const x = rnd.int(1, 13);
    const y = rnd.int(1, 14);
    L.set(x, y, lerp(r.b, r.d1, 0.8)).set(x + 1, y, r.d1).set(x, y - 1, lerp(r.b, r.l1, 0.4));
  }
  const stone = P.r(P.t.stone);
  for (let i = 0; i < 1 + (v % 2); i++) {
    const x = rnd.int(2, 12);
    const y = rnd.int(2, 12);
    L.set(x, y, stone.l1).set(x + 1, y, stone.b).set(x, y + 1, stone.b).set(x + 1, y + 1, stone.d1).set(x + 1, y + 2, r.d1);
  }
}

function paintSand({ L, P, v, seed, rnd }: TileCtx): void {
  const r = P.r(P.t.sand);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const n = noise2(x, y, seed);
      L.set(x, y, n < 0.06 ? lerp(r.b, r.d1, 0.6) : n > 0.93 ? r.l1 : r.b);
    }
  for (let i = 0; i < 2; i++) {
    const x0 = rnd.int(1, 9);
    const y0 = rnd.int(2, 13);
    for (let k = 0; k < 5; k++) {
      const yy = y0 + (k === 0 || k === 4 ? 1 : 0);
      L.set(x0 + k, yy, r.l1).set(x0 + k, yy + 1, lerp(r.b, r.d1, 0.5));
    }
  }
  if (v === 2) {
    const x = rnd.int(3, 11);
    const y = rnd.int(3, 11);
    L.set(x, y, '#f4c7c0').set(x + 1, y, '#e8a59c').set(x, y + 1, '#d98d86');
  }
}

function paintGravel({ L, P, v, seed }: TileCtx): void {
  const r = P.r(P.t.gravel);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const n = noise2(x, y, seed);
      L.set(x, y, n < 0.22 ? lerp(r.b, r.d1, 0.4) : n > 0.86 ? lerp(r.b, r.l1, 0.35) : r.b);
    }
  for (let cy = 0; cy < 4; cy++)
    for (let cx = 0; cx < 4; cx++) {
      const n1 = noise2(cx, cy, seed + v * 7);
      const n2 = noise2(cy + 5, cx, seed + 41 + v);
      const x = cx * 4 + Math.floor(n1 * 3);
      const y = cy * 4 + Math.floor(n2 * 3);
      const col = [r.l1, r.l2, lerp(r.b, r.l1, 0.55), lerp(r.l1, '#9b9284', 0.35)][Math.floor(noise2(cx + 9, cy + 3, seed) * 4)]!;
      L.set(x, y, col);
      if (n1 > 0.45) L.set(Math.min(15, x + 1), y, lerp(col, r.b, 0.35));
      L.set(x, Math.min(15, y + 1), lerp(r.b, r.d1, 0.75));
    }
}

function paintWater({ L, P, v, f, seed, rnd }: TileCtx): void {
  const r = P.r(P.t.water);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const deep = noise2(x >> 2, y >> 2, seed + 5) < 0.35 && (x + y) % 2 === 0;
      L.set(x, y, deep ? lerp(r.b, r.d1, 0.6) : r.b);
    }
  const waves = 2 + (v % 2);
  for (let i = 0; i < waves; i++) {
    const len = rnd.int(3, 5);
    const x0 = rnd.int(1, 14 - len);
    const y0 = rnd.int(3, 13);
    L.hline(x0, y0, len, r.l1);
    L.set(x0 + 1, y0, r.l2);
    L.hline(x0 + 1, y0 + 1, len - 1, lerp(r.b, r.d1, 0.5));
  }
  if (v === 2) L.set(rnd.int(2, 13), rnd.int(2, 13), r.l2);
  if (f.has('edge_n')) {
    L.hline(0, 0, 16, r.d3).hline(0, 1, 16, r.d2);
    for (let x = 0; x < 16; x++) {
      L.set(x, 2, (x + v) % 2 === 0 ? r.d1 : lerp(r.b, r.d1, 0.4));
      if ((x * 7 + v) % 5 < 2) L.set(x, 3, r.l1);
    }
  }
  if (f.has('edge_s')) {
    L.hline(0, 15, 16, r.l1);
    for (let x = 0; x < 16; x++) if ((x + v) % 3 !== 0) L.set(x, 14, r.l2);
  }
  if (f.has('edge_w')) {
    L.vline(0, 0, 16, r.d2);
    for (let y = 0; y < 16; y++) if ((y + v) % 3 === 0) L.set(1, y, r.l1);
  }
  if (f.has('edge_e')) {
    L.vline(15, 0, 16, r.d1);
    for (let y = 0; y < 16; y++) if ((y + v) % 3 === 1) L.set(14, y, r.l1);
  }
}

/** Leafy texture: clustered leaves with light tops and dark gaps (wraps within the tile so it stays seamless). */
function leafy(L: Layer, y0: number, y1: number, base: RGBA, light: RGBA, top: RGBA, dark: RGBA, seed: number): void {
  L.rect(0, y0, 16, y1 - y0, base);
  const put = (x: number, y: number, c: RGBA) => {
    if (y >= y0 && y < y1) L.set(((x % 16) + 16) % 16, y, c);
  };
  for (let gy = y0 - 2; gy < y1; gy += 3)
    for (let gx = 0; gx < 16; gx += 4) {
      const jx = gx + Math.floor(noise2(gx, gy, seed) * 3) + ((gy >> 1) % 2) * 2;
      const jy = gy + Math.floor(noise2(gy + 50, gx, seed + 1) * 2);
      put(jx + 1, jy, top);
      put(jx, jy + 1, light);
      put(jx + 1, jy + 1, light);
      put(jx + 2, jy + 1, lerp(light, base, 0.5));
      put(jx + 1, jy + 2, base);
      put(jx + 2, jy + 2, dark);
      put(jx + 3, jy + 2, dark);
    }
}

const HEDGE_CAP = 7;

/** Bushy foliage: staggered, shaded leaf clumps over dark gaps (wraps horizontally so a tile tiles with itself). */
function bushy(L: Layer, y0: number, y1: number, h: Ramp, seed: number, top: boolean): void {
  const gap = top ? lerp(h.b, h.d1, 0.75) : h.d2;
  const body = top ? lerp(h.b, h.l1, 0.3) : lerp(h.d1, h.b, 0.55);
  const lit = top ? h.l1 : lerp(h.b, h.l1, 0.2);
  const hi = top ? h.l2 : lerp(h.b, h.l1, 0.55);
  const shade = top ? lerp(h.b, h.d1, 0.6) : lerp(h.d1, h.d2, 0.45);
  L.rect(0, y0, 16, y1 - y0, gap);
  const put = (x: number, y: number, c: RGBA) => {
    if (y >= y0 && y < y1) L.set(((x % 16) + 16) % 16, y, c);
  };
  // Clumps on a loosely jittered grid with varying sizes, so the foliage never lines up into diagonal streaks.
  let row = 0;
  for (let gy = y0 - 2; gy < y1; gy += 3, row++) {
    const off = row % 2 === 0 ? 0 : 2;
    for (let gx = 0; gx < 16; gx += 4) {
      const n1 = noise2(gx + 7, gy + 40, seed);
      const n2 = noise2(gy + 31, gx + 3, seed);
      const jx = gx + off + Math.floor(n1 * 3) - 1;
      const jy = gy + (n2 > 0.55 ? 1 : 0);
      const big = n2 < 0.35;
      put(jx + 1, jy, hi);
      put(jx + 2, jy, lit);
      put(jx, jy + 1, lit);
      put(jx + 1, jy + 1, body);
      put(jx + 2, jy + 1, body);
      put(jx + 3, jy + 1, big ? body : shade);
      put(jx + 1, jy + 2, shade);
      put(jx + 2, jy + 2, big ? body : shade);
      if (big) put(jx + 3, jy + 2, shade);
    }
  }
}

function paintHedge({ L, P, f, seed }: TileCtx): void {
  const h = P.r(P.t.hedge);
  const face = f.has('face');
  const capH = face ? HEDGE_CAP : 16;
  bushy(L, 0, capH, h, seed, true);
  if (face) {
    bushy(L, capH, 16, h, seed + 7, false);
    for (let y = 12; y < 16; y++) for (let x = 0; x < 16; x++) L.set(x, y, lerp(L.get(x, y), h.d3, (y - 11) * 0.13));
    for (let x = 0; x < 16; x++) {
      const n = noise2(x, 0, seed + 3);
      L.set(x, capH - 1, n > 0.35 ? lerp(h.b, h.l1, 0.55) : h.l1);
      L.set(x, capH, n > 0.5 ? h.b : h.d2);
      if (n > 0.78) L.set(x, capH + 1, lerp(h.b, h.d1, 0.5));
    }
    L.hline(0, 15, 16, h.d3);
  }
  if (f.has('edge_n'))
    for (let x = 0; x < 16; x++) {
      L.set(x, 0, noise2(x, 2, seed) > 0.5 ? h.d1 : lerp(h.b, h.d1, 0.55));
      if (noise2(x, 5, seed) > 0.6) L.set(x, 1, h.l2);
    }
  if (f.has('edge_w')) for (let y = 0; y < 16; y++) L.set(0, y, y < capH ? h.d1 : h.d2).set(1, y, lerp(L.get(1, y), h.d2, 0.25));
  if (f.has('edge_e')) for (let y = 0; y < 16; y++) L.set(15, y, h.d2).set(14, y, lerp(L.get(14, y), h.d2, 0.35));
  if (f.has('edge_n') && f.has('edge_w')) L.set(0, 0, h.d2);
  if (f.has('edge_n') && f.has('edge_e')) L.set(15, 0, h.d2);
}

function paintFlowers({ L, P, v, f, seed, rnd }: TileCtx): void {
  const lf = P.r(P.t.leaf);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const n = noise2(x, y, seed);
      L.set(x, y, n < 0.3 ? lf.d2 : n < 0.78 ? lf.d1 : lf.b);
    }
  for (let i = 0; i < 7; i++) L.set(rnd.int(0, 15), rnd.int(0, 15), lf.l1);
  const cols = P.t.flowers;
  const spots: Array<[number, number]> = [];
  for (let cy = 0; cy < 2; cy++)
    for (let cx = 0; cx < 2; cx++) spots.push([cx * 8 + rnd.int(2, 5), cy * 8 + rnd.int(2, 5)]);
  if (v >= 2) spots.push([rnd.int(3, 12), rnd.int(3, 12)]);
  spots.forEach(([x, y], i) => {
    const pr = P.r(cols[(i + v + Math.floor(noise2(i, v, seed) * 3)) % cols.length]!);
    L.set(x + 1, y + 2, lf.l1).set(x - 1, y + 2, lf.b);
    L.set(x, y - 1, pr.l1).set(x - 1, y, pr.b).set(x + 1, y, pr.b).set(x, y + 1, pr.d1);
    const yellowish = pr.b[0] > 200 && pr.b[1] > 170 && pr.b[2] < 150;
    L.set(x, y, yellowish ? '#d9692f' : '#ffe680');
  });
  const st = P.r(P.t.stoneProp);
  if (f.has('edge_n')) L.hline(0, 0, 16, st.l1).hline(0, 1, 16, st.d1);
  if (f.has('edge_w')) L.vline(0, 0, 16, st.l1).vline(1, 0, 16, st.d1);
  if (f.has('edge_e')) L.vline(15, 0, 16, st.d1).vline(14, 0, 16, st.l1);
  if (f.has('edge_s')) {
    L.hline(0, 13, 16, st.l1).hline(0, 14, 16, st.b).hline(0, 15, 16, st.d2);
    for (let x = 2; x < 16; x += 6) L.set(x, 14, st.d1).set(x, 15, st.d3);
  }
}

function paintStage({ L, P, v, f, seed }: TileCtx): void {
  const r = P.r(P.t.stage);
  planks(L, r, v, seed, true);
  if (f.has('edge_n')) L.hline(0, 0, 16, r.d2);
  if (f.has('edge_w')) L.vline(0, 0, 16, r.l1).vline(1, 0, 16, lerp(r.b, r.l1, 0.3));
  if (f.has('edge_e')) L.vline(15, 0, 16, r.d2).vline(14, 0, 16, r.d1);
  if (f.has('edge_s')) {
    const trim = P.r(P.t.accent2);
    L.hline(0, 10, 16, r.l2);
    L.hline(0, 11, 16, r.d1);
    L.rect(0, 12, 16, 3, lerp(r.d1, r.d2, 0.4));
    L.hline(0, 12, 16, trim.d1);
    for (let x = 0; x < 16; x += 8) L.vline(x, 13, 2, r.d3);
    L.hline(0, 15, 16, r.d3);
  }
}

function paintBridge({ L, P, v, f, seed }: TileCtx): void {
  const b = P.r(P.t.bridge);
  const wtr = P.r(P.t.water);
  const across = (f.has('rail_n') || f.has('rail_s')) && !(f.has('rail_e') || f.has('rail_w'));
  L.rect(0, 0, 16, 16, lerp(wtr.d2, b.d3, 0.5));
  for (let i = 0; i < 4; i++) {
    const base = toneOf(b, tri(noise2(i, v, seed)));
    for (let k = 0; k < 3; k++)
      for (let j = 0; j < 16; j++) {
        const [x, y] = across ? [i * 4 + k, j] : [j, i * 4 + k];
        const n = noise2(x, y, seed + 3);
        let c: RGBA = k === 0 ? lerp(base, b.l1, 0.6) : k === 2 ? lerp(base, b.d1, 0.5) : base;
        if (n < 0.08) c = lerp(c, b.d1, 0.5);
        L.set(x, y, c);
      }
    for (const j of [2, 13]) {
      const [x, y] = across ? [i * 4 + 1, j] : [j, i * 4 + 1];
      L.set(x, y, b.d2);
    }
  }
  const railV = (x0: number, light: boolean) => {
    L.vline(x0, 0, 16, b.d2);
    L.vline(x0 + 1, 0, 16, light ? b.l1 : b.b);
    L.vline(x0 + 2, 0, 16, light ? b.b : b.d1);
    for (const y of [2, 10]) L.rect(x0, y, 3, 4, b.d1).hline(x0, y, 3, b.l1);
  };
  if (!across) {
    if (f.has('rail_w')) railV(0, true);
    if (f.has('rail_e')) railV(13, false);
  } else {
    if (f.has('rail_n')) {
      L.hline(0, 0, 16, b.l1).hline(0, 1, 16, b.b).hline(0, 2, 16, b.d2);
      for (const x of [2, 10]) L.rect(x, 0, 4, 2, b.l2);
    }
    if (f.has('rail_s')) {
      L.hline(0, 12, 16, b.l1).hline(0, 13, 16, b.b).hline(0, 14, 16, b.d1).hline(0, 15, 16, b.d3);
      for (const x of [2, 10]) L.rect(x, 12, 4, 1, b.l2).rect(x, 13, 4, 2, b.d2);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Ground effects (shared): grass creeping over hard ground, banks above water, shadows from tall neighbours
// ---------------------------------------------------------------------------------------------------------------

function grassFringe(L: Layer, P: Pal, f: Set<string>, seed: number): void {
  const g = P.r(P.t.grass);
  for (const d of DIRS) {
    if (!f.has(`grass_${d}`)) continue;
    for (let i = 0; i < 16; i++) {
      const n = noise2(i, DIR_INDEX[d], seed + 101);
      const depth = 1 + (n > 0.4 ? 1 : 0) + (n > 0.82 ? 1 : 0);
      for (let k = 0; k < depth; k++) {
        const [x, y] = d === 'n' ? [i, k] : d === 's' ? [i, 15 - k] : d === 'w' ? [k, i] : [15 - k, i];
        const tip = k === depth - 1 && depth > 1;
        L.set(x, y, tip ? (d === 's' ? g.l1 : lerp(g.b, g.l1, 0.4)) : g.b);
      }
      const [sx, sy] = d === 'n' ? [i, depth] : d === 's' ? [i, 15 - depth] : d === 'w' ? [depth, i] : [15 - depth, i];
      if (d !== 's') L.px(sx, sy, withAlpha(P.shadowColor, 60));
    }
  }
}

function bank(L: Layer, P: Pal, kind: TileKind, seed: number): void {
  const earth = P.r(kind === 'grass' || kind === 'dirt' || kind === 'flowers' ? P.t.dirt : kind === 'sand' ? P.t.sand : P.t.stone);
  for (let x = 0; x < 16; x++) {
    const lip = noise2(x, 9, seed) > 0.6 ? 1 : 0;
    L.set(x, 13 + lip, earth.d1);
    if (!lip) L.set(x, 14, earth.d2);
    L.set(x, 15, earth.d3);
    if (x % 5 === 2) L.set(x, 14, earth.d3);
  }
}

function castShadows(L: Layer, P: Pal, f: Set<string>): void {
  const sh = P.shadowColor;
  if (f.has('shadow_n')) [105, 62, 28].forEach((a, i) => L.hline(0, i, 16, withAlpha(sh, a)));
  if (f.has('shadow_w')) [72, 30].forEach((a, i) => L.vline(i, 0, 16, withAlpha(sh, a)));
}

const PAINTERS: Record<TileKind, TilePainter> = {
  void: () => undefined,
  wall: paintWall,
  floor_wood: paintWood,
  floor_tile: paintTiles,
  floor_stone: paintStone,
  floor_metal: paintMetal,
  carpet: paintCarpet,
  rug: paintRug,
  grass: paintGrass,
  path: paintPath,
  dirt: paintDirt,
  sand: paintSand,
  water: paintWater,
  hedge: paintHedge,
  flowers: paintFlowers,
  stage: paintStage,
  bridge: paintBridge,
  gravel: paintGravel,
};

/**
 * Paint one 16×16 tile. Opaque for every kind except 'void' (fully transparent). Deterministic for
 * (kind, theme, variant, tileSignature(kind, neighbors)). Unknown themes fall back to 'society'.
 */
export function paintTile(kind: TileKind, theme: string, variant: number, neighbors?: TileNeighbors): PixelBuffer {
  const buf = new PixelBuffer(TILE_SIZE, TILE_SIZE);
  if (kind === 'void') return buf;
  const P = palFor(theme);
  const known = Object.prototype.hasOwnProperty.call(PAINTERS, kind);
  const k: TileKind = known ? kind : 'floor_stone';
  const count = tileVariantCount(k);
  const vi = Number.isFinite(variant) ? Math.floor(variant) : 0;
  const v = ((vi % count) + count) % count;
  const f = tileFlags(k, neighbors);
  const seed = hashStr(`${k}:${P.t.name}:${v}`);
  const L = new Layer(buf);
  PAINTERS[k]({ L, P, v, f, seed, rnd: new Rng(seed) });
  if (k !== 'wall' && k !== 'hedge') {
    grassFringe(L, P, f, seed);
    if (f.has('bank_s')) bank(L, P, k, seed);
    castShadows(L, P, f);
  }
  return buf;
}
