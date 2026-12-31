/**
 * Held props (open book, clipboard + pen) and frame effects (thought dots, celebration sparkles).
 * Props are painted on the figure layer (they get the figure outline); effects are painted on the final frame
 * with their own outline so they float free of the character.
 */
import { PixelBuffer, type RGBA } from '../pixel';
import type { Ramp } from '../palettes';
import { type Legend, MAT, type Mat, Pen } from './layer';
import type { Ctx } from './types';

function legend(entries: Record<string, readonly [RGBA, Mat]>): Legend {
  return entries;
}

/** Open book held in front of the chest (front view). frame 0 = open, 1 = page lifting, 2 = page turned. */
export function drawBook(ctx: Ctx, frame: number): void {
  const { book, paper } = ctx.pal;
  const p = new Pen(ctx.layer, 0, ctx.a.shoulderY, MAT.prop);
  const L = legend({
    c: [book.base, MAT.prop],
    C: [book.shadow, MAT.prop],
    e: [book.highlight, MAT.prop],
    d: [book.deep, MAT.prop],
    w: [paper.base, MAT.prop],
    W: [paper.light, MAT.prop],
    l: [paper.shadow, MAT.prop],
    g: [paper.deep, MAT.prop],
  });
  const pages =
    frame === 1
      ? ['..WWw..ww..', '.WwwwgW.ww.', 'cWllwgwllwc', 'cwwwwgwwwwc', 'cwllwgwllwc', '.CCCCdCCCC.']
      : frame === 2
        ? ['...........', '.wwwwgWWww.', 'cwllwgWllwc', 'cwwwwgwwwwc', 'cwllwgwllwc', '.CCCCdCCCC.']
        : ['...........', '.WWww.Wwww.', 'cWllwgwllwc', 'cwwwwgwwwwc', 'cwllwgwllwc', '.CCCCdCCCC.'];
  p.art(10, 0, pages, L);
  p.px(10, 5, book.deep).px(20, 5, book.deep);
}

/** Clipboard held by the screen-right hand (front view). */
export function drawClipboard(ctx: Ctx): void {
  const { wood, paper } = ctx.pal;
  const p = new Pen(ctx.layer, 0, ctx.a.shoulderY, MAT.prop);
  const L = legend({
    b: [wood.base, MAT.prop],
    B: [wood.shadow, MAT.prop],
    h: [wood.highlight, MAT.prop],
    w: [paper.base, MAT.prop],
    W: [paper.light, MAT.prop],
    l: [paper.deep, MAT.prop],
    m: [[150, 156, 172, 255], MAT.prop],
    M: [[214, 220, 232, 255], MAT.prop],
  });
  p.art(14, 0, ['..mMm..', 'hbbbbbB', 'bWwwwwB', 'bwlllwB', 'bwwwwwB', 'bwllwwB', 'bBBBBBB'], L);
}

/** Pen in the writing hand (front view), tip on the clipboard paper. */
export function drawPen(ctx: Ctx): void {
  const pose = ctx.pose.arms[0];
  if (pose.kind !== 'pen') return;
  const p = new Pen(ctx.layer, 0, ctx.a.shoulderY, MAT.prop);
  const tip: RGBA = [40, 44, 70, 255];
  const body: RGBA = [70, 110, 200, 255];
  const x = 15 + pose.dx;
  const y = 2 + pose.dy;
  p.px(x, y, tip).px(x + 1, y - 1, body).px(x + 2, y - 2, body);
}

/** Paint the held prop for the current pose (before the arms so hands overlap it). */
export function drawProp(ctx: Ctx): void {
  const prop = ctx.pose.prop;
  if (!prop || ctx.pose.view !== 'front') return;
  if (prop.kind === 'book') drawBook(ctx, prop.frame);
  else drawClipboard(ctx);
}

// ---------------------------------------------------------------------------------------------------------------
// Effects (painted on the final frame)
// ---------------------------------------------------------------------------------------------------------------

function outlineInto(frame: PixelBuffer, fx: PixelBuffer, ink: RGBA): void {
  const out = fx.clone();
  for (let y = 0; y < fx.height; y++)
    for (let x = 0; x < fx.width; x++) {
      if (fx.get(x, y)[3] > 0) continue;
      const n = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ] as const;
      if (n.some(([nx, ny]) => fx.inBounds(nx, ny) && fx.get(nx, ny)[3] > 128)) out.px(x, y, ink);
    }
  frame.blit(out, 0, 0);
}

/** "..." thought dots appearing one per frame above-right of the head (2×2 round dots, clear gaps). */
export function drawThoughtDots(frame: PixelBuffer, count: number, headY: number, ink: RGBA): void {
  if (count <= 0) return;
  const fx = new PixelBuffer(frame.width, frame.height);
  const y = Math.max(2, headY - 4);
  const white: RGBA = [255, 255, 255, 255];
  const soft: RGBA = [206, 206, 228, 255];
  for (let i = 0; i < Math.min(3, count); i++) {
    const x = 19 + i * 5;
    fx.px(x, y, white).px(x + 1, y, white).px(x, y + 1, white).px(x + 1, y + 1, soft);
  }
  outlineInto(frame, fx, ink);
}

const SPARKLE_SETS: readonly (readonly (readonly [number, number, number])[])[] = [
  [
    [5, 12, 0],
    [26, 7, 1],
  ],
  [
    [4, 7, 1],
    [27, 11, 0],
    [23, 3, 0],
  ],
  [
    [6, 3, 0],
    [26, 5, 1],
    [3, 15, 0],
  ],
  [
    [25, 2, 1],
    [28, 15, 0],
    [7, 8, 0],
  ],
];

/** Little four-point stars around a celebrating character. */
export function drawSparkles(frame: PixelBuffer, phase: number, sparkle: Ramp): void {
  if (phase < 0) return;
  const set = SPARKLE_SETS[phase % SPARKLE_SETS.length]!;
  const white: RGBA = [255, 255, 255, 255];
  for (const [x, y, big] of set) {
    frame.px(x, y, white);
    frame.px(x - 1, y, sparkle.highlight).px(x + 1, y, sparkle.highlight);
    frame.px(x, y - 1, sparkle.highlight).px(x, y + 1, sparkle.highlight);
    if (big) {
      frame.px(x - 2, y, sparkle.base).px(x + 2, y, sparkle.base);
      frame.px(x, y - 2, sparkle.base).px(x, y + 2, sparkle.base);
    }
  }
}
