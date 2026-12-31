/**
 * Head and face for the cute renderer: a big soft "mochi" head with cel shading and a gentle glow, ears, and an
 * expressive face (large glossy eyes, tiny nose, rosy blush, small mouth with expressions). Head-local coordinates:
 * origin at the head centre, y down. Profile is a 3/4 view facing LEFT.
 */
import { CB, CZ, MV, type PathData, curve, dot, paintEllipse, paintPath, trace } from './geom';
import type { CutePalette } from './palette';
import { RIG } from './pose';
import type { CuteCtx, CuteGradient, CutePose } from './types';

const LW = RIG.lw;

export const HEAD: PathData = [
  MV, 0, -9.6,
  CB, 5.8, -9.6, 10.4, -5.8, 10.4, 0,
  CB, 10.4, 5.3, 6.6, 9.0, 0, 9.0,
  CB, -6.6, 9.0, -10.4, 5.3, -10.4, 0,
  CB, -10.4, -5.8, -5.8, -9.6, 0, -9.6,
  CZ,
];

/** Front eye centres. */
export const EYE_X = 4.3;
export const EYE_Y = 1.9;
const EYE_RX = 1.85;
const EYE_RY = 2.45;
/** Profile (3/4, facing left) feature positions. */
export const SIDE = { farEye: -6.9, nearEye: -1.4, nose: -5.3, mouth: -4.5, ear: 3.4 } as const;

const gradients = new WeakMap<object, Map<string, CuteGradient>>();

/** Gradients are built in head-local space once per context and reused for every frame. */
export function cachedGradient(ctx: CuteCtx, key: string, make: () => CuteGradient): CuteGradient {
  let m = gradients.get(ctx);
  if (!m) {
    m = new Map();
    gradients.set(ctx, m);
  }
  let g = m.get(key);
  if (!g) {
    g = make();
    m.set(key, g);
  }
  return g;
}

function ear(ctx: CuteCtx, pal: CutePalette, x: number, y: number, inward: number): void {
  paintEllipse(ctx, x, y, 1.75, 2.25, pal.skin, LW, 0.12);
  curve(ctx, x + inward * 0.2, y - 1.0, x - inward * 0.75, y, x + inward * 0.2, y + 1.0, pal.skin.shade, 0.55);
}

/** Ears that sit behind the head outline (front & back views). Drawn before the head. */
export function drawBackEars(ctx: CuteCtx, pal: CutePalette, view: CutePose['view'], bounce: number): void {
  if (view === 'side') return;
  ear(ctx, pal, -10.0, 1.4 + bounce, 1);
  ear(ctx, pal, 10.0, 1.4 + bounce, -1);
}

/** The head shape with cel shading, glow and outline (plus the visible ear in profile). */
export function drawHeadShape(ctx: CuteCtx, pal: CutePalette, view: CutePose['view'], bounce: number): void {
  paintPath(ctx, HEAD, null, pal.skin, { lw: 0, sx: 1.15, sy: 1.0 });
  // Soft warm glow toward the light.
  ctx.save();
  ctx.beginPath();
  trace(ctx, HEAD);
  ctx.clip();
  ctx.fillStyle = cachedGradient(ctx, 'headGlow', () => {
    const g = ctx.createRadialGradient(-3.8, -4.6, 0.5, -3.8, -4.6, 10.5);
    g.addColorStop(0, 'rgba(255,255,255,0.26)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    return g;
  });
  ctx.beginPath();
  ctx.rect(-11, -10, 22, 20);
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  trace(ctx, HEAD);
  ctx.lineWidth = LW;
  ctx.strokeStyle = pal.skin.line;
  ctx.stroke();
  if (view === 'side') ear(ctx, pal, SIDE.ear, 1.5 + bounce, -1);
}

function eye(ctx: CuteCtx, pal: CutePalette, cx: number, cy: number, sx: number, pose: CutePose): void {
  const e = pal.eye;
  const rx = EYE_RX * sx;
  const ry = EYE_RY;
  const lx = pose.lookX * 0.45 * sx;
  const ly = pose.lookY * 0.5;
  switch (pose.eyes) {
    case 'closed':
      curve(ctx, cx - rx - 0.1, cy + 0.5, cx, cy + 1.7, cx + rx + 0.1, cy + 0.5, e.lash, 0.62);
      return;
    case 'happy':
      curve(ctx, cx - rx - 0.1, cy + 1.1, cx, cy - 1.7, cx + rx + 0.1, cy + 1.1, e.lash, 0.66);
      return;
    case 'half': {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy + 0.9, rx, ry * 0.55, 0, 0, Math.PI * 2);
      ctx.fillStyle = e.pupil;
      ctx.fill();
      ctx.clip();
      dot(ctx, cx, cy + 1.9, rx * 0.8, 0.8, e.iris);
      ctx.restore();
      curve(ctx, cx - rx - 0.15, cy + 0.6, cx, cy + 0.1, cx + rx + 0.15, cy + 0.6, e.lash, 0.62);
      dot(ctx, cx - 0.5 * sx, cy + 1.1, 0.42, 0.32, e.shine);
      return;
    }
    default:
      break;
  }
  const down = pose.eyes === 'down';
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = e.iris;
  ctx.fill();
  ctx.clip();
  dot(ctx, cx + lx, cy - 0.45 + ly, rx * 0.82, ry * 0.7, e.pupil);
  dot(ctx, cx + lx * 0.6, cy + ry * 0.72 + ly * 0.5, rx * 0.72, ry * 0.36, e.irisLight);
  if (down) {
    // Lowered lid: skin covers the top of the eye.
    ctx.beginPath();
    ctx.ellipse(cx, cy - ry * 0.55, rx * 1.3, ry * 0.75, 0, 0, Math.PI * 2);
    ctx.fillStyle = pal.skin.fill;
    ctx.fill();
  }
  ctx.restore();
  if (down) {
    curve(ctx, cx - rx - 0.15, cy + 0.05, cx, cy - 0.45, cx + rx + 0.15, cy + 0.05, e.lash, 0.64);
    dot(ctx, cx - 0.55 * sx, cy + 0.9, 0.45, 0.35, e.shine);
    return;
  }
  // Upper lid / lash line.
  ctx.beginPath();
  ctx.ellipse(cx, cy + 0.1, rx + 0.18, ry + 0.12, 0, Math.PI * 1.06, Math.PI * 1.94);
  ctx.lineWidth = 0.66;
  ctx.strokeStyle = e.lash;
  ctx.stroke();
  // Thin rim.
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.lineWidth = 0.26;
  ctx.strokeStyle = e.lash;
  ctx.stroke();
  // Glossy highlights.
  dot(ctx, cx - 0.55 * sx + lx * 0.4, cy - 0.85 + ly * 0.4, 0.78 * Math.max(0.75, sx), 0.78, e.shine);
  dot(ctx, cx + 0.62 * sx + lx * 0.4, cy + 0.9 + ly * 0.4, 0.36, 0.36, e.shine);
}

function brow(ctx: CuteCtx, pal: CutePalette, cx: number, cy: number, sx: number, raise: number): void {
  const w = 1.45 * sx;
  curve(ctx, cx - w, cy - 3.55 - raise, cx, cy - 4.35 - raise, cx + w, cy - 3.7 - raise, pal.hair.ink, 0.58);
}

function mouth(ctx: CuteCtx, pal: CutePalette, x: number, pose: CutePose, s: number): void {
  const k = pal.skin;
  const y = 6.4;
  switch (pose.mouth) {
    case 'smile':
      curve(ctx, x - 1.6 * s, y - 0.5, x, y + 1.2, x + 1.6 * s, y - 0.5, k.mouthLine, 0.55);
      return;
    case 'small':
      ctx.beginPath();
      ctx.ellipse(x, y + 0.3, 0.6 * s, 0.68, 0, 0, Math.PI * 2);
      ctx.fillStyle = k.mouthIn;
      ctx.fill();
      ctx.lineWidth = 0.32;
      ctx.strokeStyle = k.mouthLine;
      ctx.stroke();
      return;
    case 'open':
    case 'wide': {
      const w = (pose.mouth === 'wide' ? 2.0 : 1.3) * s;
      const h = pose.mouth === 'wide' ? 2.9 : 2.2;
      const trace2 = (): void => {
        ctx.beginPath();
        ctx.moveTo(x - w, y - 0.5);
        ctx.quadraticCurveTo(x, y - 0.8, x + w, y - 0.5);
        ctx.quadraticCurveTo(x + w * 0.92, y - 0.5 + h, x, y - 0.5 + h);
        ctx.quadraticCurveTo(x - w * 0.92, y - 0.5 + h, x - w, y - 0.5);
        ctx.closePath();
      };
      trace2();
      ctx.fillStyle = k.mouthIn;
      ctx.fill();
      ctx.save();
      ctx.clip();
      dot(ctx, x, y - 0.5 + h, w * 0.7, h * 0.36, k.tongue);
      ctx.restore();
      trace2();
      ctx.lineWidth = 0.4;
      ctx.strokeStyle = k.mouthLine;
      ctx.stroke();
      return;
    }
    default:
      curve(ctx, x - 1.0 * s, y - 0.3, x, y + 0.6, x + 1.0 * s, y - 0.3, k.mouthLine, 0.52);
  }
}

/** Eyes, brows, nose, blush and mouth (front or 3/4 profile). Brows are drawn later, over the fringe. */
export function drawFace(ctx: CuteCtx, pal: CutePalette, pose: CutePose): void {
  if (pose.view === 'back') return;
  const k = pal.skin;
  if (pose.view === 'side') {
    dot(ctx, -0.3, 5.0, 1.9, 1.1, k.blush);
    dot(ctx, -8.7, 4.8, 1.0, 0.9, k.blush);
    eye(ctx, pal, SIDE.farEye, EYE_Y, 0.62, pose);
    eye(ctx, pal, SIDE.nearEye, EYE_Y, 1.0, pose);
    dot(ctx, SIDE.nose, 4.5, 0.42, 0.3, k.nose);
    mouth(ctx, pal, SIDE.mouth, pose, 0.85);
    return;
  }
  dot(ctx, -6.8, 4.95, 1.85, 1.08, k.blush);
  dot(ctx, 6.8, 4.95, 1.85, 1.08, k.blush);
  eye(ctx, pal, -EYE_X, EYE_Y, 1, pose);
  eye(ctx, pal, EYE_X, EYE_Y, 1, pose);
  dot(ctx, 0, 4.55, 0.45, 0.32, k.nose);
  mouth(ctx, pal, 0, pose, 1);
}

export function drawBrows(ctx: CuteCtx, pal: CutePalette, pose: CutePose): void {
  if (pose.view === 'back' || pose.eyes === 'happy') return;
  if (pose.view === 'side') {
    brow(ctx, pal, SIDE.farEye, EYE_Y, 0.6, pose.brow);
    brow(ctx, pal, SIDE.nearEye, EYE_Y, 1, pose.brow);
    return;
  }
  brow(ctx, pal, -EYE_X, EYE_Y, 1, pose.brow);
  brow(ctx, pal, EYE_X, EYE_Y, 1, pose.brow * 0.6);
}

/** Scalp shine for bald heads. */
export function drawScalpShine(ctx: CuteCtx): void {
  dot(ctx, -3.8, -6.2, 2.6, 1.4, 'rgba(255,255,255,0.32)');
  dot(ctx, -1.0, -7.6, 0.8, 0.5, 'rgba(255,255,255,0.45)');
}
