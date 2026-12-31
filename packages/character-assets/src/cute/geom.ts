/**
 * Geometry toolkit for the cute renderer: a compact path DSL (static number arrays traced with an optional
 * secondary-motion deformation), cel-shaded shape painting, outlined "noodle" limbs and 2-bone IK.
 * Nothing here allocates per path while drawing.
 */
import type { CuteCtx } from './types';
import type { CuteTone } from './palette';

/** Path opcodes. */
export const MV = 0;
export const LN = 1;
export const QD = 2;
export const CB = 3;
export const CZ = 4;

/** Flat path: [MV, x, y, LN, x, y, QD, cx, cy, x, y, CB, c1x, c1y, c2x, c2y, x, y, CZ, ...]. */
export type PathData = readonly number[];

/** Secondary motion: points below `y0` shift by `sway` / `bounce`, smoothly weighted over `span`. */
export interface Deform {
  sway: number;
  bounce: number;
  y0: number;
  span: number;
}

let PX = 0;
let PY = 0;
function warp(x: number, y: number, d: Deform | null): void {
  if (!d) {
    PX = x;
    PY = y;
    return;
  }
  let w = (y - d.y0) / d.span;
  w = w < 0 ? 0 : w > 1 ? 1 : w;
  w = w * w * (3 - 2 * w);
  PX = x + d.sway * w;
  PY = y + d.bounce * w;
}

/** Trace a path into the current path (no beginPath). Offsets shift every point; `sx` mirrors when -1. */
export function trace(ctx: CuteCtx, p: PathData, d: Deform | null = null, ox = 0, oy = 0, sx = 1): void {
  for (let i = 0; i < p.length; ) {
    const op = p[i++]!;
    if (op === MV || op === LN) {
      warp(p[i]! * sx, p[i + 1]!, d);
      if (op === MV) ctx.moveTo(PX + ox, PY + oy);
      else ctx.lineTo(PX + ox, PY + oy);
      i += 2;
    } else if (op === QD) {
      warp(p[i]! * sx, p[i + 1]!, d);
      const cx = PX + ox;
      const cy = PY + oy;
      warp(p[i + 2]! * sx, p[i + 3]!, d);
      ctx.quadraticCurveTo(cx, cy, PX + ox, PY + oy);
      i += 4;
    } else if (op === CB) {
      warp(p[i]! * sx, p[i + 1]!, d);
      const ax = PX + ox;
      const ay = PY + oy;
      warp(p[i + 2]! * sx, p[i + 3]!, d);
      const bx = PX + ox;
      const by = PY + oy;
      warp(p[i + 4]! * sx, p[i + 5]!, d);
      ctx.bezierCurveTo(ax, ay, bx, by, PX + ox, PY + oy);
      i += 6;
    } else {
      ctx.closePath();
    }
  }
}

export interface ShadeOpts {
  /** Offset of the lit copy (light from the top-left): the uncovered rim becomes the cel shadow. */
  sx?: number;
  sy?: number;
  /** Outline width (world units); 0 = no outline. */
  lw: number;
  /** Optional mirror for the path data. */
  mirror?: number;
  ox?: number;
  oy?: number;
}

/**
 * Paint a closed path with two-tone cel shading: whole shape in the shadow tone, a lit copy offset toward the light
 * (clipped to the shape) on top, then the outline in the part's own dark tone.
 */
export function paintPath(ctx: CuteCtx, p: PathData, d: Deform | null, t: CuteTone, o: ShadeOpts): void {
  const ox = o.ox ?? 0;
  const oy = o.oy ?? 0;
  const m = o.mirror ?? 1;
  const sx = o.sx ?? 0.9;
  const sy = o.sy ?? 0.8;
  ctx.beginPath();
  trace(ctx, p, d, ox, oy, m);
  ctx.fillStyle = t.shade;
  ctx.fill();
  if (sx !== 0 || sy !== 0) {
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    trace(ctx, p, d, ox - sx * m, oy - sy, m);
    ctx.fillStyle = t.fill;
    ctx.fill();
    ctx.restore();
  }
  if (o.lw > 0) {
    ctx.beginPath();
    trace(ctx, p, d, ox, oy, m);
    ctx.lineWidth = o.lw;
    ctx.strokeStyle = t.line;
    ctx.stroke();
  }
}

/** Cel-shaded ellipse with outline. */
export function paintEllipse(ctx: CuteCtx, cx: number, cy: number, rx: number, ry: number, t: CuteTone, lw: number, shade = 0.18): void {
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = t.shade;
  ctx.fill();
  if (shade > 0) {
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.ellipse(cx - rx * shade, cy - ry * shade, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = t.fill;
    ctx.fill();
    ctx.restore();
  }
  if (lw > 0) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.lineWidth = lw;
    ctx.strokeStyle = t.line;
    ctx.stroke();
  }
}

/** Flat filled ellipse (no outline). */
export function dot(ctx: CuteCtx, cx: number, cy: number, rx: number, ry: number, color: string): void {
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

/** Stroke a simple curve (quadratic) — eyebrows, mouths, seams. */
export function curve(ctx: CuteCtx, x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, color: string, w: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);
  ctx.lineWidth = w;
  ctx.strokeStyle = color;
  ctx.stroke();
}

export function line(ctx: CuteCtx, x0: number, y0: number, x1: number, y1: number, color: string, w: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineWidth = w;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/**
 * Outlined noodle limb through up to three points: a wide stroke in the outline colour, then the fill stroke.
 * Round caps/joins give soft sausage shapes.
 */
export function limb(
  ctx: CuteCtx,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w: number,
  fill: string,
  lineColor: string,
  lw: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineWidth = w + lw * 2;
  ctx.strokeStyle = lineColor;
  ctx.stroke();
  ctx.lineWidth = w;
  ctx.strokeStyle = fill;
  ctx.stroke();
}

/** Result slots for `ik` (avoid tuple allocation). */
export const IK = { ex: 0, ey: 0, hx: 0, hy: 0 };

/**
 * Two-bone IK: from root (sx, sy) toward target (tx, ty) with bone lengths l1, l2. Writes the elbow/knee to IK.ex/ey
 * and the (possibly clamped) end point to IK.hx/hy. `bend` picks the side the joint bows to.
 */
export function ik(sx: number, sy: number, tx: number, ty: number, l1: number, l2: number, bend: number): void {
  let dx = tx - sx;
  let dy = ty - sy;
  let dist = Math.hypot(dx, dy);
  const max = (l1 + l2) * 0.999;
  const min = Math.abs(l1 - l2) + 0.01;
  if (dist < 1e-6) {
    dx = 0;
    dy = 1;
    dist = 1e-6;
  }
  if (dist > max) {
    dx *= max / dist;
    dy *= max / dist;
    dist = max;
  } else if (dist < min) {
    dx *= min / dist;
    dy *= min / dist;
    dist = min;
  }
  const a = Math.atan2(dy, dx);
  const cosB = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
  const b = Math.acos(cosB < -1 ? -1 : cosB > 1 ? 1 : cosB);
  const ang = a + (bend >= 0 ? b : -b);
  IK.ex = sx + l1 * Math.cos(ang);
  IK.ey = sy + l1 * Math.sin(ang);
  IK.hx = sx + dx;
  IK.hy = sy + dy;
}

export const TAU = Math.PI * 2;
