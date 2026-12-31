/**
 * Prop painting kit: the per-frame painting context and reusable drawing helpers shared by all prop painters.
 *
 * Coordinates: painters draw in *footprint space* — (0,0) is the top-left pixel of the prop's footprint, the
 * footprint spans W×H = (w·16)×(h·16) pixels and art may extend above it (negative y) or slightly around it.
 * Three layers are composed per frame: a drop-shadow mask, the body (which receives a selective outline) and a
 * glow/fx layer (light halos, beams) drawn last without outline.
 */
import { rgbaToHex, type RGBA } from '@pixel/character-assets';
import type { PropAnimation } from '@pixel/sim-core';
import type { Pal, ThemePalette } from '../palette';
import { Layer, Rng, fitText, lerp, rgba, textWidth, withAlpha, type ColorInput, type Ramp } from '../util';

/** Text a renderer should draw with a real font (paintProp with bakedText: false). Frame-pixel coordinates. */
export interface PropLabel {
  text: string;
  /** Top-left of the text box, relative to frame 0's top-left. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** #rrggbb */
  color: string;
  align: 'left' | 'center' | 'right';
}

export interface PropCtx {
  kind: string;
  /** Footprint in tiles (≥ 1). */
  w: number;
  h: number;
  /** Footprint in pixels. */
  W: number;
  H: number;
  P: Pal;
  t: ThemePalette;
  tint?: string;
  label: string;
  anim: PropAnimation;
  frame: number;
  frames: number;
  /** Re-seeded identically for every frame, so layouts stay stable while animations change. */
  rnd: Rng;
  seed: number;
  /** Body layer (outlined). */
  b: Layer;
  /** Glow / effects layer (not outlined, drawn on top). */
  g: Layer;
  /** Drop-shadow mask. */
  s: ShadowMask;
  R(c: ColorInput): Ramp;
  /** Main accent ramp: the placement's tint when given, else the kind's default accent. */
  A: Ramp;
  /** true: text is drawn with the 3×5 bitmap font; false: text is recorded in `labels` instead. */
  bakedText: boolean;
  /** Labels recorded for this frame when bakedText is false. */
  labels: PropLabel[];
}

export interface PropSpec {
  /** Pixels of art above the footprint. */
  top: number | ((w: number, h: number) => number);
  /** Pixels of padding left and right (default 2). */
  side?: number | ((w: number, h: number) => number);
  /** Pixels of padding below (default 2). */
  bottom?: number;
  /** Animation used when the placement does not specify one. */
  anim?: PropAnimation;
  /** Flat floor decals: no outline. */
  flat?: boolean;
  /** Default accent colour when no tint is given. */
  accent?: (t: ThemePalette) => ColorInput;
  /** Typical footprint (used for previews and as a sizing hint). */
  foot?: [number, number];
  /**
   * Footprints wider than the painter's natural unit: 'any' (default) = the painter uses W itself; 'repeat' = one
   * unit per tile column; 'center' = a single one-tile unit centred in the footprint.
   */
  across?: 'any' | 'repeat' | 'center';
  /**
   * Footprints deeper than one tile: 'repeat' (default) = one unit per tile row, painted back to front (rows of
   * seats, side-wall shelves); 'front' = a single unit on the front row; 'any' = the painter uses H itself.
   */
  deep?: 'any' | 'repeat' | 'front';
  paint(c: PropCtx): void;
}

/** Shadow mask: keeps the maximum intensity per pixel so overlapping shapes don't double-darken. */
export class ShadowMask {
  readonly mask: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number,
    readonly ox: number,
    readonly oy: number,
    shared?: Uint8Array,
  ) {
    this.mask = shared ?? new Uint8Array(width * height);
  }
  dot(x: number, y: number, level = 255): this {
    const X = Math.floor(x + this.ox);
    const Y = Math.floor(y + this.oy);
    if (X < 0 || Y < 0 || X >= this.width || Y >= this.height) return this;
    const i = Y * this.width + X;
    if (level > this.mask[i]!) this.mask[i] = level;
    return this;
  }
  rect(x: number, y: number, w: number, h: number, level = 255): this {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.dot(xx, yy, level);
    return this;
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, level = 255): this {
    if (rx <= 0 || ry <= 0) return this;
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny <= 1) this.dot(x, y, level);
      }
    return this;
  }
  /** Soft ellipse: solid core and a lighter rim. */
  soft(cx: number, cy: number, rx: number, ry: number): this {
    this.ellipse(cx, cy, rx + 1.2, ry + 0.9, 120);
    return this.ellipse(cx, cy, rx, ry, 255);
  }
  /** Soft rounded rectangle. */
  softRect(x: number, y: number, w: number, h: number): this {
    this.rect(x - 1, y, w + 2, h, 120).rect(x, y - 1, w, h + 2, 120);
    return this.rect(x, y, w, h, 255);
  }
}

export const SHADOW_ALPHA = 0.4;

// ---------------------------------------------------------------------------------------------------------------
// Animation helpers
// ---------------------------------------------------------------------------------------------------------------

/** Horizontal sway offset (−1, 0, +1) for frame f of a 4-frame sway. */
export const sway = (f: number): number => [0, 1, 0, -1][f % 4]!;
/** Flicker intensity per frame. */
export const flick = (f: number): number => [1, 0.8, 0.95, 0.72][f % 4]!;
/** Glow pulse per frame. */
export const pulse = (f: number): number => [0.62, 0.82, 1, 0.82][f % 4]!;

/** Should this prop animate in the given way? */
export const animates = (c: PropCtx, ...kinds: PropAnimation[]): boolean => c.frames > 1 && kinds.includes(c.anim);

// ---------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------

/** Beveled front panel: lit top/left edges, shaded bottom/right. */
export function panel(L: Layer, x: number, y: number, w: number, h: number, r: Ramp): void {
  if (w <= 0 || h <= 0) return;
  L.rect(x, y, w, h, r.b);
  L.hline(x, y, w, r.l1);
  L.vline(x, y, h, lerp(r.b, r.l1, 0.5));
  L.vline(x + w - 1, y + 1, h - 1, r.d1);
  if (h > 1) L.hline(x, y + h - 1, w, r.d2);
}

/** Inset (recessed) panel: shadowed top/left, lit bottom/right. */
export function inset(L: Layer, x: number, y: number, w: number, h: number, r: Ramp): void {
  if (w <= 0 || h <= 0) return;
  L.rect(x, y, w, h, r.b);
  L.hline(x, y, w, r.d1);
  L.vline(x, y, h, r.d1);
  L.hline(x + 1, y + h - 1, w - 1, r.l1);
  L.vline(x + w - 1, y + 1, h - 1, lerp(r.b, r.l1, 0.5));
}

/**
 * Three-quarter block: a lit top face (topH rows) above a front face (frontH rows). The front edge of the top
 * catches the light; the front face darkens toward the floor.
 */
export function slab(L: Layer, x: number, y: number, w: number, topH: number, frontH: number, top: Ramp, front: Ramp = top): void {
  if (w <= 0) return;
  if (topH > 0) {
    L.rect(x, y, w, topH, top.l1);
    L.hline(x + 1, y, Math.max(0, w - 2), lerp(top.l1, top.l2, 0.4));
    L.hline(x, y + topH - 1, w, top.l2);
  }
  if (frontH > 0) {
    const fy = y + topH;
    L.rect(x, fy, w, frontH, front.b);
    if (frontH > 2) L.hline(x, fy, w, lerp(front.b, front.d1, 0.6));
    L.vline(x, fy, frontH, lerp(front.b, front.l1, 0.45));
    L.vline(x + w - 1, fy, frontH, front.d1);
    if (frontH > 1) L.hline(x, fy + frontH - 1, w, front.d2);
  }
}

/** Two-pixel wide leg / post. */
export function post(L: Layer, x: number, y: number, h: number, r: Ramp, wide = 2): void {
  L.vline(x, y, h, r.b);
  if (wide > 1) L.vline(x + 1, y, h, r.d1);
  if (wide > 2) L.rect(x + 2, y, wide - 2, h, r.d2);
}

/** Wood grain streaks across a rectangle (horizontal). */
export function grain(L: Layer, x: number, y: number, w: number, h: number, r: Ramp, rnd: Rng, density = 0.08): void {
  for (let yy = y; yy < y + h; yy++)
    for (let xx = x; xx < x + w; xx++) if (rnd.chance(density)) L.px(xx, yy, withAlpha(rnd.chance(0.5) ? r.d1 : r.l2, 110));
}

/** Banded radial glow on the fx layer. */
export function halo(G: Layer, cx: number, cy: number, rx: number, ry: number, color: ColorInput, intensity = 1): void {
  const c = rgba(color);
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const d = Math.sqrt(nx * nx + ny * ny);
      if (d > 1) continue;
      const a = d < 0.38 ? 64 : d < 0.68 ? 40 : 20;
      G.px(x, y, withAlpha(c, a * intensity));
    }
}

/** Soft light cone (spotlights, lamp shades). */
export function cone(G: Layer, x0: number, y0: number, x1: number, y1: number, spread0: number, spread1: number, color: ColorInput, alpha = 50): void {
  const c = rgba(color);
  const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    const r = spread0 + (spread1 - spread0) * t;
    for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      const edge = Math.abs(dx) > r - 1;
      G.px(Math.round(cx + dx), Math.round(cy), withAlpha(c, (edge ? alpha * 0.5 : alpha) * (1 - t * 0.55)));
    }
  }
}

/**
 * Text inside a box (footprint coordinates; y = top of the 5-px glyphs). With baked text it is drawn with the 3×5
 * bitmap font (fitted to the box, `baked` may supply a shorter string); otherwise it becomes a label the renderer
 * draws with a real font — nothing is painted.
 */
export function label(c: PropCtx, x: number, y: number, w: number, text: string, color: RGBA, align: 'left' | 'center' | 'right' = 'center', baked?: string): void {
  if (c.bakedText) {
    const fitted = fitText(baked ?? text, w).text;
    if (!fitted) return;
    const tw = textWidth(fitted);
    const tx = align === 'left' ? x : align === 'right' ? x + w - tw : x + (w - tw) / 2;
    c.b.text(Math.round(tx), y, fitted, color);
    return;
  }
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return;
  c.labels.push({ text: t, x: c.b.ox + Math.round(x), y: c.b.oy + y - 1, width: Math.max(1, Math.round(w)), height: 7, color: rgbaToHex(color), align });
}

/** Centred text; `maxW` bounds the box (and the bitmap text is fitted into it). */
export function centerText(c: PropCtx, cx: number, y: number, s: string, color: RGBA, maxW = 999, baked?: string): void {
  const box = maxW >= 999 ? textWidth(fitText(baked ?? s, 9999).text) + 2 : maxW;
  label(c, cx - box / 2, y, box, s, color, 'center', baked);
}

/** A small paper note with optional text lines and a pin. */
export function note(L: Layer, x: number, y: number, w: number, h: number, r: Ramp, opts: { lines?: boolean; pin?: RGBA; ink?: RGBA } = {}): void {
  L.rect(x, y, w, h, r.l1);
  L.hline(x, y + h - 1, w, r.b);
  L.vline(x + w - 1, y, h, lerp(r.l1, r.b, 0.6));
  if (opts.lines !== false && h >= 4 && w >= 3) {
    const ink = opts.ink ?? lerp(r.d2, [60, 60, 80, 255], 0.5);
    for (let yy = y + 2; yy < y + h - 1; yy += 2) L.hline(x + 1, yy, Math.max(1, w - 2 - ((yy * 7 + x) % 3)), withAlpha(ink, 170));
  }
  if (opts.pin) L.px(x + Math.floor(w / 2), y, opts.pin);
}

/** Classic book spine colours (blended toward the theme's ramp so they sit in the palette). */
export const BOOK_COLORS = ['#a8433a', '#34507a', '#3f7a4f', '#d1a23a', '#e8dcc0', '#6e3f6a', '#2f7f7a', '#c86a3a', '#5a5f8a', '#8a2f3f'];

/** Fill a shelf compartment with standing (and the odd leaning/stacked) books. */
export function books(c: PropCtx, x0: number, yBottom: number, w: number, maxH: number): void {
  const L = c.b;
  let x = x0;
  const end = x0 + w;
  while (x < end) {
    const roll = c.rnd.next();
    if (roll < 0.07 && end - x >= 5) {
      // horizontal stack
      const n = c.rnd.int(2, 3);
      for (let i = 0; i < n; i++) {
        const r = c.R(lerp(c.rnd.pick(BOOK_COLORS), c.t.furniture, 0.12));
        const bw = Math.min(end - x, c.rnd.int(4, 5));
        L.hline(x, yBottom - i * 2, bw, r.b).hline(x, yBottom - i * 2 - 1, bw, r.l1);
      }
      x += 6;
      continue;
    }
    if (roll < 0.13) {
      x += c.rnd.int(1, 2);
      continue;
    }
    if (roll < 0.17 && end - x >= 4 && maxH >= 6) {
      // a little potted plant / trinket
      const leaf = c.R(c.t.leaf);
      const pot = c.R(c.t.pot);
      L.rect(x, yBottom - 2, 3, 3, pot.b).hline(x, yBottom - 2, 3, pot.l1);
      L.px(x + 1, yBottom - 3, leaf.b).px(x, yBottom - 4, leaf.l1).px(x + 2, yBottom - 4, leaf.b).px(x + 1, yBottom - 5, leaf.l1);
      x += 4;
      continue;
    }
    const bw = Math.min(end - x, roll > 0.8 ? 3 : roll > 0.35 ? 2 : 1);
    const bh = Math.max(3, Math.min(maxH, maxH - c.rnd.int(0, 3)));
    const r = c.R(lerp(c.rnd.pick(BOOK_COLORS), c.t.furniture, 0.12));
    for (let i = 0; i < bw; i++) {
      const col = i === 0 ? r.l1 : i === bw - 1 && bw > 1 ? r.d1 : r.b;
      L.vline(x + i, yBottom - bh + 1, bh, col);
    }
    if (bh >= 5) L.hline(x, yBottom - bh + 2, bw, withAlpha(r.l2, 200));
    if (bh >= 6 && bw >= 2) L.hline(x, yBottom - 2, bw, withAlpha(r.d2, 200));
    x += bw;
  }
}

/** People palettes for NPCs, audiences and spectators. */
export const SKIN = ['#f6d7c3', '#efc3a0', '#d9a37b', '#b87a55', '#8d5a3c', '#5e3b28'];
export const HAIR = ['#2b2228', '#4a3022', '#6e4428', '#a0522d', '#d9b56a', '#e6dfcf', '#8b8b94', '#b8403f', '#3d5a8a', '#e88aa8', '#2f2a4a', '#c98a4a'];
export const CLOTHES = ['#d9534f', '#3f7fbf', '#4f9a5a', '#e6a23c', '#8e5bb5', '#2f8f8a', '#e07a5f', '#5a6b8c', '#c94f7c', '#f2d16b', '#7a5a3a', '#e8e4dc'];

/** Tiny seated person seen from the front (stands, crowds): ~7px wide, ~9px tall above `y` (seat line). */
export function tinyPerson(c: PropCtx, x: number, y: number, seed: number): void {
  const L = c.b;
  const rnd = new Rng(seed);
  const skin = c.R(rnd.pick(SKIN));
  const hair = c.R(rnd.pick(HAIR));
  const shirt = c.R(rnd.pick(CLOTHES));
  // torso
  L.rect(x + 1, y - 4, 5, 4, shirt.b).hline(x + 1, y - 4, 5, shirt.l1).vline(x + 5, y - 3, 3, shirt.d1);
  L.px(x, y - 3, shirt.b).px(x + 6, y - 3, shirt.d1);
  // head
  L.rect(x + 1, y - 9, 5, 5, skin.b).px(x + 1, y - 9, hair.b).px(x + 5, y - 9, hair.b);
  L.hline(x + 1, y - 10, 5, hair.b).hline(x + 2, y - 11, 3, hair.l1);
  L.vline(x + 1, y - 9, 2, hair.d1).vline(x + 5, y - 9, 2, hair.d1);
  L.px(x + 2, y - 7, [40, 30, 40, 255]).px(x + 4, y - 7, [40, 30, 40, 255]);
  L.px(x + 5, y - 6, withAlpha('#ff8a8a', 120));
  if (rnd.chance(0.25)) {
    // waving arm
    L.px(x + 6, y - 6, shirt.b).px(x + 7, y - 7, skin.b);
  }
}
