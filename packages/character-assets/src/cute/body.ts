/**
 * Body painters for the cute renderer: legs + shoes, bottoms (pants / jeans / shorts / skirt), the torso with every
 * top style (front, back, profile), and IK arms with sleeves and mitten hands.
 * Coordinates: world units, origin at the feet centre, y down. Profile views face LEFT (mirrored by the caller).
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import { CZ, IK, LN, MV, QD, type PathData, curve, dot, ik, limb, line, paintEllipse, paintPath, trace } from './geom';
import type { CutePalette, CuteTone } from './palette';
import { RIG } from './pose';
import type { CuteArm, CuteCtx, CutePose } from './types';

type TopStyle = AppearanceDescriptor['topStyle'];

export interface BodyCtx {
  ctx: CuteCtx;
  d: AppearanceDescriptor;
  pal: CutePalette;
  pose: CutePose;
}

const LW = RIG.lw;

// ---------------------------------------------------------------------------------------------------------------
// Torso shapes (upper-body frame: shoulders at y≈-16, hips at y≈-8.3)
// ---------------------------------------------------------------------------------------------------------------

const TORSO_FRONT: PathData = [
  MV, -4.2, -17.4,
  QD, -5.6, -17.3, -5.85, -15.5,
  LN, -6.2, -10.2,
  QD, -6.35, -8.2, -4.5, -8.15,
  LN, 4.5, -8.15,
  QD, 6.35, -8.2, 6.2, -10.2,
  LN, 5.85, -15.5,
  QD, 5.6, -17.3, 4.2, -17.4,
  CZ,
];

const TORSO_SIDE: PathData = [
  MV, -2.6, -17.4,
  QD, -4.5, -17.2, -4.6, -15.0,
  LN, -4.85, -10.0,
  QD, -4.95, -8.15, -3.0, -8.15,
  LN, 3.0, -8.15,
  QD, 4.9, -8.2, 4.7, -10.0,
  LN, 4.35, -15.2,
  QD, 4.1, -17.3, 2.4, -17.4,
  CZ,
];

/** Dress / skirt flare from the waist to the knees (front & back). */
const DRESS_SKIRT_FRONT: PathData = [
  MV, -5.6, -11.2,
  LN, 5.6, -11.2,
  QD, 7.6, -7.0, 8.0, -4.6,
  QD, 4.0, -3.4, 0, -3.6,
  QD, -4.0, -3.4, -8.0, -4.6,
  QD, -7.6, -7.0, -5.6, -11.2,
  CZ,
];
const DRESS_SKIRT_SIDE: PathData = [
  MV, -4.3, -11.2,
  LN, 4.2, -11.2,
  QD, 6.2, -7.4, 6.4, -4.6,
  QD, 0.2, -3.5, -6.8, -4.6,
  QD, -6.2, -7.6, -4.3, -11.2,
  CZ,
];
const SKIRT_FRONT: PathData = [
  MV, -5.9, -9.8,
  LN, 5.9, -9.8,
  QD, 7.4, -6.6, 7.6, -4.9,
  QD, 3.8, -4.0, 0, -4.2,
  QD, -3.8, -4.0, -7.6, -4.9,
  QD, -7.4, -6.6, -5.9, -9.8,
  CZ,
];
const SKIRT_SIDE: PathData = [
  MV, -4.6, -9.8,
  LN, 4.5, -9.8,
  QD, 6.0, -6.8, 6.1, -4.9,
  QD, 0, -4.1, -6.4, -4.9,
  QD, -6.0, -6.9, -4.6, -9.8,
  CZ,
];
const HIPS_FRONT: PathData = [
  MV, -5.9, -10.2,
  LN, 5.9, -10.2,
  LN, 6.0, -7.6,
  QD, 6.0, -6.4, 4.6, -6.5,
  LN, 0.6, -6.9,
  QD, 0, -7.2, -0.6, -6.9,
  LN, -4.6, -6.5,
  QD, -6.0, -6.4, -6.0, -7.6,
  CZ,
];
const HIPS_SIDE: PathData = [
  MV, -4.7, -10.2,
  LN, 4.6, -10.2,
  LN, 4.7, -7.4,
  QD, 4.6, -6.3, 3.2, -6.4,
  LN, -3.2, -6.4,
  QD, -4.7, -6.3, -4.7, -7.4,
  CZ,
];

interface SleeveSpec {
  long: boolean;
  inner: boolean;
  puff: boolean;
  cuff: 'none' | 'dark' | 'light';
}

const SLEEVES: Readonly<Record<TopStyle, SleeveSpec>> = {
  tshirt: { long: false, inner: false, puff: false, cuff: 'none' },
  hoodie: { long: true, inner: false, puff: false, cuff: 'dark' },
  shirt: { long: true, inner: false, puff: false, cuff: 'light' },
  sweater: { long: true, inner: false, puff: false, cuff: 'dark' },
  jacket: { long: true, inner: false, puff: false, cuff: 'dark' },
  dress: { long: false, inner: false, puff: true, cuff: 'none' },
  blouse: { long: false, inner: false, puff: true, cuff: 'none' },
  vest: { long: true, inner: true, puff: false, cuff: 'none' },
};

// ---------------------------------------------------------------------------------------------------------------
// Legs, shoes, bottoms
// ---------------------------------------------------------------------------------------------------------------

function legTone(b: BodyCtx): { tone: CuteTone; skin: boolean } {
  const { d, pal } = b;
  if (d.topStyle === 'dress') return d.bottomStyle === 'pants' || d.bottomStyle === 'jeans' ? { tone: pal.bottom, skin: false } : { tone: pal.skin, skin: true };
  if (d.bottomStyle === 'skirt') return { tone: pal.skin, skin: true };
  return { tone: pal.bottom, skin: false };
}

function shoeFront(b: BodyCtx, x: number, y: number, side: number): void {
  const { ctx, pal } = b;
  const s = pal.shoe;
  const out = side; // -1 = screen-left shoe (toe turns left), +1 = right
  ctx.beginPath();
  ctx.moveTo(x - 2.5 * out, y);
  ctx.quadraticCurveTo(x - 2.9 * out, y - 2.7, x - 0.2 * out, y - 2.75);
  ctx.quadraticCurveTo(x + 2.4 * out, y - 2.8, x + 2.6 * out, y - 0.3);
  ctx.quadraticCurveTo(x + 2.6 * out, y + 0.25, x + 1.8 * out, y + 0.2);
  ctx.closePath();
  ctx.fillStyle = s.fill;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.rect(x - 4, y - 0.75, 8, 2);
  ctx.fillStyle = s.sole;
  ctx.fill();
  dot(ctx, x - 0.6 * out, y - 2.0, 1.0, 0.55, s.light);
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(x - 2.5 * out, y);
  ctx.quadraticCurveTo(x - 2.9 * out, y - 2.7, x - 0.2 * out, y - 2.75);
  ctx.quadraticCurveTo(x + 2.4 * out, y - 2.8, x + 2.6 * out, y - 0.3);
  ctx.quadraticCurveTo(x + 2.6 * out, y + 0.25, x + 1.8 * out, y + 0.2);
  ctx.closePath();
  ctx.lineWidth = LW;
  ctx.strokeStyle = s.line;
  ctx.stroke();
}

function shoeSide(b: BodyCtx, x: number, y: number, far: boolean): void {
  const { ctx, pal } = b;
  const s = pal.shoe;
  const trace = (): void => {
    ctx.beginPath();
    ctx.moveTo(x + 1.9, y);
    ctx.lineTo(x - 2.6, y);
    ctx.quadraticCurveTo(x - 3.9, y, x - 3.6, y - 1.3);
    ctx.quadraticCurveTo(x - 3.1, y - 2.7, x - 0.9, y - 2.7);
    ctx.lineTo(x + 1.4, y - 2.7);
    ctx.quadraticCurveTo(x + 2.4, y - 2.6, x + 2.3, y - 1.1);
    ctx.closePath();
  };
  trace();
  ctx.fillStyle = far ? s.shade : s.fill;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.rect(x - 5, y - 0.75, 9, 2);
  ctx.fillStyle = s.sole;
  ctx.fill();
  if (!far) dot(ctx, x - 1.8, y - 1.9, 1.0, 0.5, s.light);
  ctx.restore();
  trace();
  ctx.lineWidth = LW;
  ctx.strokeStyle = s.line;
  ctx.stroke();
}

/** Legs (with shorts / jeans details) and shoes. Drawn in the body frame (feet fixed, hips move with the bob). */
export function drawLegs(b: BodyCtx): void {
  const { ctx, pose, pal, d } = b;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const hipY = RIG.hipY + pose.bob;
  const { tone, skin } = legTone(b);
  const shorts = d.bottomStyle === 'shorts' && d.topStyle !== 'dress';
  const jeans = d.bottomStyle === 'jeans' && !skin;
  if (pose.sit) {
    drawSeatedLegs(b, tone, shorts);
    return;
  }
  if (pose.view === 'side') {
    for (const i of [1, 0] as const) {
      const l = pose.legs[i]!;
      const far = i === 1;
      const ax = RIG.sideHipX + l.fx;
      const ay = RIG.ankleY - l.lift;
      ik(RIG.sideHipX, hipY, ax, ay, RIG.thigh, RIG.shin, 1);
      const legFill = far ? tone.shade : tone.fill;
      limb(ctx, RIG.sideHipX, hipY, IK.ex, IK.ey, IK.hx, IK.hy, RIG.legW, legFill, tone.line, LW);
      if (shorts) {
        const sx = RIG.sideHipX + (IK.ex - RIG.sideHipX) * 0.7;
        const sy = hipY + (IK.ey - hipY) * 0.7;
        limb(ctx, RIG.sideHipX, hipY, sx, sy, sx, sy, RIG.legW + 0.5, far ? pal.bottom.shade : pal.bottom.fill, pal.bottom.line, LW);
      }
      if (jeans) cuff(b, IK.hx, IK.hy - 0.6, IK.hx - IK.ex, IK.hy - IK.ey, far);
      shoeSide(b, IK.hx, ay + 2.3, far);
    }
    return;
  }
  for (const i of [0, 1] as const) {
    const l = pose.legs[i]!;
    const side = i === 0 ? -1 : 1;
    const hx = side * RIG.hipX;
    const ax = side * (RIG.hipX + 0.15) + l.fx;
    const ay = RIG.ankleY - l.lift;
    limb(ctx, hx, hipY, hx, hipY, ax, ay, RIG.legW, tone.fill, tone.line, LW);
    if (shorts) limb(ctx, hx, hipY, hx, hipY, hx + (ax - hx) * 0.45, hipY + (ay - hipY) * 0.45, RIG.legW + 0.5, pal.bottom.fill, pal.bottom.line, LW);
    if (jeans) cuff(b, ax, ay - 0.5, 0, 1, false);
    shoeFront(b, ax, ay + 2.3, side);
  }
}

/** Rolled jeans cuff: a lighter band across the leg near the ankle. */
function cuff(b: BodyCtx, x: number, y: number, dx: number, dy: number, far: boolean): void {
  const { ctx, pal } = b;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(x - ux * 0.7, y - uy * 0.7);
  ctx.lineTo(x + ux * 0.5, y + uy * 0.5);
  ctx.lineWidth = RIG.legW + 0.35;
  ctx.strokeStyle = far ? pal.bottom.fill : pal.bottom.light;
  ctx.stroke();
  ctx.lineCap = 'round';
}

function drawSeatedLegs(b: BodyCtx, tone: CuteTone, shorts: boolean): void {
  const { ctx, pose, pal } = b;
  const hipY = RIG.hipY + pose.bob;
  if (pose.view === 'side') {
    // Thighs forward along the seat, shins down to the floor.
    for (const i of [1, 0] as const) {
      const far = i === 1;
      const kx = -2.9 + (far ? 0.5 : 0);
      const ky = hipY + 0.2;
      const fx = kx - 0.2;
      limb(ctx, RIG.sideHipX + 0.6, hipY, kx, ky, fx, RIG.ankleY, RIG.legW, far ? tone.shade : tone.fill, tone.line, LW);
      if (shorts) limb(ctx, RIG.sideHipX + 0.6, hipY, RIG.sideHipX + 0.6, hipY, kx + 1.6, ky, RIG.legW + 0.5, far ? pal.bottom.shade : pal.bottom.fill, pal.bottom.line, LW);
      shoeSide(b, fx, 0, far);
    }
    return;
  }
  if (pose.view === 'back') {
    for (const side of [-1, 1]) {
      limb(ctx, side * RIG.hipX, hipY, side * RIG.hipX, hipY, side * (RIG.hipX + 0.2), RIG.ankleY, RIG.legW, tone.shade, tone.line, LW);
      shoeFront(b, side * (RIG.hipX + 0.2), 0, side);
    }
    return;
  }
  // Front: knees toward the camera (round knee caps), shins down to the shoes.
  for (const side of [-1, 1]) {
    const kx = side * (RIG.hipX + 0.3);
    const ky = hipY + 1.6;
    limb(ctx, kx, ky, kx, ky, kx + side * 0.1, RIG.ankleY, RIG.legW, tone.fill, tone.line, LW);
    paintEllipse(ctx, kx, ky - 0.2, 2.35, 1.9, shorts ? pal.bottom : tone, LW, 0.2);
    shoeFront(b, kx + side * 0.1, 0, side);
  }
}

/** Hips / waistband, or the skirt. Drawn after the legs and before the torso. */
export function drawHips(b: BodyCtx): void {
  const { ctx, d, pal, pose } = b;
  const side = pose.view === 'side';
  const oy = pose.bob;
  if (d.topStyle === 'dress') return;
  if (d.bottomStyle === 'skirt') {
    const p = side ? SKIRT_SIDE : SKIRT_FRONT;
    paintPath(ctx, p, null, pal.bottom, { lw: LW, oy: oy + (pose.sit ? -0.6 : 0) });
    if (!side) {
      for (const x of [-3.0, 0, 3.0]) curve(ctx, x * 0.85, -9.2 + oy, x * 1.05, -7.0 + oy, x * 1.25, -4.6 + oy, pal.bottom.shade, 0.45);
    }
    return;
  }
  paintPath(ctx, side ? HIPS_SIDE : HIPS_FRONT, null, pal.bottom, { lw: LW, oy });
  if (d.bottomStyle === 'jeans' && !side && pose.view === 'front') {
    line(ctx, 0, -9.9 + oy, 0, -7.4 + oy, pal.bottom.light, 0.35);
    dot(ctx, 0.8, -9.3 + oy, 0.32, 0.32, pal.gold.fill);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Torso + top styles
// ---------------------------------------------------------------------------------------------------------------

export function drawTorso(b: BodyCtx): void {
  const { ctx, d, pal, pose } = b;
  const view = pose.view;
  const style = d.topStyle;
  const t = pal.top;
  const side = view === 'side';
  const torso = side ? TORSO_SIDE : TORSO_FRONT;
  const base = style === 'vest' ? pal.inner : t;
  if (style === 'dress') paintPath(ctx, side ? DRESS_SKIRT_SIDE : DRESS_SKIRT_FRONT, null, t, { lw: LW, sx: 1.1, sy: 0.6 });
  if (style === 'hoodie' && view !== 'back') drawHoodCollar(b);
  paintPath(ctx, torso, null, base, { lw: LW, sx: 1.0, sy: 0.7 });
  if (view === 'front') frontDetails(b, style);
  else if (view === 'back') backDetails(b, style);
  else sideDetails(b, style);
}

function drawHoodCollar(b: BodyCtx): void {
  const { ctx, pal, pose } = b;
  if (pose.view === 'side') {
    paintEllipse(ctx, 3.2, -16.6, 2.6, 2.0, pal.top, LW, 0.15);
    return;
  }
  ctx.beginPath();
  ctx.ellipse(0, -16.9, 6.1, 2.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = pal.top.shade;
  ctx.fill();
  ctx.lineWidth = LW;
  ctx.strokeStyle = pal.top.line;
  ctx.stroke();
}

function hem(b: BodyCtx, y: number, tone: CuteTone, ribbed: boolean): void {
  const { ctx } = b;
  // Band between y and the torso bottom, clipped to the torso outline.
  ctx.save();
  ctx.beginPath();
  trace(ctx, TORSO_FRONT);
  ctx.clip();
  ctx.beginPath();
  ctx.rect(-7, y, 14, 2);
  ctx.fillStyle = tone.shade;
  ctx.fill();
  ctx.restore();
  line(ctx, -6.1, y, 6.1, y, tone.line, 0.4);
  if (ribbed) for (let x = -5; x <= 5; x += 1.25) line(ctx, x, y + 0.25, x, -8.5, tone.deep, 0.22);
}

function buttons(b: BodyCtx, x: number, ys: readonly number[], color: string): void {
  for (const y of ys) dot(b.ctx, x, y, 0.36, 0.36, color);
}

function frontDetails(b: BodyCtx, style: TopStyle): void {
  const { ctx, pal } = b;
  const t = pal.top;
  const inn = pal.inner;
  switch (style) {
    case 'tshirt':
      curve(ctx, -2.2, -17.1, 0, -15.6, 2.2, -17.1, t.line, 0.5);
      hem(b, -8.9, t, false);
      break;
    case 'hoodie':
      // Drawstrings and kangaroo pocket.
      line(ctx, -1.3, -16.3, -1.5, -13.1, t.light, 0.45);
      line(ctx, 1.3, -16.3, 1.5, -13.1, t.light, 0.45);
      dot(ctx, -1.5, -12.9, 0.42, 0.42, t.light);
      dot(ctx, 1.5, -12.9, 0.42, 0.42, t.light);
      ctx.beginPath();
      ctx.moveTo(-3.6, -9.2);
      ctx.lineTo(-2.7, -11.8);
      ctx.lineTo(2.7, -11.8);
      ctx.lineTo(3.6, -9.2);
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = t.line;
      ctx.stroke();
      hem(b, -9.0, t, true);
      break;
    case 'shirt':
      // Collar flaps and button placket.
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, -16.0);
        ctx.lineTo(s * 3.1, -17.3);
        ctx.lineTo(s * 2.0, -14.9);
        ctx.closePath();
        ctx.fillStyle = t.light;
        ctx.fill();
        ctx.lineWidth = 0.45;
        ctx.strokeStyle = t.line;
        ctx.stroke();
      }
      line(ctx, 0, -15.6, 0, -8.4, t.shade, 0.45);
      buttons(b, 0.0, [-13.6, -11.4, -9.4], t.light);
      break;
    case 'sweater':
      ctx.beginPath();
      ctx.ellipse(0, -17.0, 3.6, 1.5, 0, 0, Math.PI);
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = t.shade;
      ctx.stroke();
      // Cable-knit lines.
      for (const x of [-2.3, 2.3]) {
        ctx.beginPath();
        ctx.moveTo(x, -15.4);
        for (let y = -15.4; y < -9.6; y += 1.2) {
          ctx.quadraticCurveTo(x + 0.55, y + 0.3, x, y + 0.6);
          ctx.quadraticCurveTo(x - 0.55, y + 0.9, x, y + 1.2);
        }
        ctx.lineWidth = 0.38;
        ctx.strokeStyle = t.shade;
        ctx.stroke();
      }
      hem(b, -9.1, t, true);
      break;
    case 'jacket': {
      // Inner shirt strip, lapels, jacket edges.
      ctx.beginPath();
      ctx.moveTo(-1.9, -17.2);
      ctx.lineTo(1.9, -17.2);
      ctx.lineTo(1.7, -8.2);
      ctx.lineTo(-1.7, -8.2);
      ctx.closePath();
      ctx.fillStyle = inn.fill;
      ctx.fill();
      line(ctx, -1.8, -17.0, -1.7, -8.3, t.line, 0.45);
      line(ctx, 1.8, -17.0, 1.7, -8.3, t.line, 0.45);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * 1.8, -16.9);
        ctx.lineTo(s * 3.9, -16.6);
        ctx.lineTo(s * 1.75, -12.6);
        ctx.closePath();
        ctx.fillStyle = t.light;
        ctx.fill();
        ctx.lineWidth = 0.42;
        ctx.strokeStyle = t.line;
        ctx.stroke();
      }
      line(ctx, -5.2, -10.6, -3.3, -10.6, t.line, 0.4);
      line(ctx, 5.2, -10.6, 3.3, -10.6, t.line, 0.4);
      break;
    }
    case 'dress':
      curve(ctx, -2.3, -17.0, 0, -15.4, 2.3, -17.0, t.line, 0.5);
      ctx.beginPath();
      ctx.moveTo(-5.9, -11.9);
      ctx.lineTo(5.9, -11.9);
      ctx.lineTo(5.95, -10.9);
      ctx.lineTo(-5.95, -10.9);
      ctx.closePath();
      ctx.fillStyle = t.light;
      ctx.fill();
      bow(b, 0, -11.4, t, 1.0);
      for (const x of [-3.6, 0, 3.6]) curve(ctx, x * 0.8, -10.4, x, -7.6, x * 1.35, -4.4, t.shade, 0.42);
      break;
    case 'blouse':
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(s * 1.7, -16.4, 1.9, 1.2, s * 0.25, 0, Math.PI * 2);
        ctx.fillStyle = '#fbf6ee';
        ctx.fill();
        ctx.lineWidth = 0.42;
        ctx.strokeStyle = t.line;
        ctx.stroke();
      }
      bow(b, 0, -15.4, { ...t, fill: t.deep, light: t.shade }, 0.8);
      buttons(b, 0, [-12.6, -10.6], t.light);
      hem(b, -8.9, t, false);
      break;
    case 'vest': {
      // Shirt collar, vest panels with a V opening, buttons.
      const v = pal.top;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * 0.2, -15.0);
        ctx.lineTo(s * 2.6, -17.3);
        ctx.lineTo(s * 5.85, -15.5);
        ctx.lineTo(s * 6.2, -10.2);
        ctx.quadraticCurveTo(s * 6.35, -8.2, s * 4.5, -8.15);
        ctx.lineTo(s * 0.2, -7.6);
        ctx.closePath();
        ctx.fillStyle = s < 0 ? v.fill : v.shade;
        ctx.fill();
        ctx.lineWidth = 0.5;
        ctx.strokeStyle = v.line;
        ctx.stroke();
      }
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, -16.0);
        ctx.lineTo(s * 2.4, -17.2);
        ctx.lineTo(s * 1.6, -15.4);
        ctx.closePath();
        ctx.fillStyle = inn.light;
        ctx.fill();
        ctx.lineWidth = 0.4;
        ctx.strokeStyle = inn.line;
        ctx.stroke();
      }
      buttons(b, -0.75, [-12.6, -10.6], v.light);
      break;
    }
  }
}

function backDetails(b: BodyCtx, style: TopStyle): void {
  const { ctx, pal } = b;
  const t = pal.top;
  switch (style) {
    case 'hoodie':
      ctx.beginPath();
      ctx.moveTo(-4.4, -17.2);
      ctx.quadraticCurveTo(-4.6, -12.4, 0, -12.2);
      ctx.quadraticCurveTo(4.6, -12.4, 4.4, -17.2);
      ctx.closePath();
      ctx.fillStyle = t.shade;
      ctx.fill();
      ctx.lineWidth = LW;
      ctx.strokeStyle = t.line;
      ctx.stroke();
      curve(ctx, -2.8, -16.6, 0, -13.8, 2.8, -16.6, t.deep, 0.4);
      hem(b, -9.0, t, true);
      break;
    case 'shirt':
    case 'blouse':
      curve(ctx, -3.4, -16.9, 0, -15.6, 3.4, -16.9, t.light, 1.1);
      if (style === 'shirt') line(ctx, 0, -15.2, 0, -8.6, t.shade, 0.35);
      break;
    case 'sweater':
      hem(b, -9.1, t, true);
      break;
    case 'jacket':
      line(ctx, 0, -15.6, 0, -8.4, t.shade, 0.45);
      break;
    case 'dress':
      bow(b, 0, -11.4, t, 1.25);
      break;
    case 'vest': {
      const v = pal.top;
      ctx.beginPath();
      ctx.moveTo(-5.85, -15.5);
      ctx.quadraticCurveTo(0, -16.6, 5.85, -15.5);
      ctx.lineTo(6.2, -10.2);
      ctx.quadraticCurveTo(6.35, -8.2, 4.5, -8.15);
      ctx.lineTo(-4.5, -8.15);
      ctx.quadraticCurveTo(-6.35, -8.2, -6.2, -10.2);
      ctx.closePath();
      ctx.fillStyle = v.fill;
      ctx.fill();
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = v.line;
      ctx.stroke();
      line(ctx, -4.0, -11.0, 4.0, -11.0, v.shade, 0.5);
      break;
    }
    default:
      hem(b, -8.9, t, false);
  }
}

function sideDetails(b: BodyCtx, style: TopStyle): void {
  const { ctx, pal } = b;
  const t = pal.top;
  switch (style) {
    case 'jacket':
      ctx.beginPath();
      ctx.moveTo(-4.55, -16.6);
      ctx.lineTo(-2.9, -16.9);
      ctx.lineTo(-3.3, -8.3);
      ctx.lineTo(-4.85, -8.3);
      ctx.closePath();
      ctx.fillStyle = pal.inner.fill;
      ctx.fill();
      line(ctx, -2.9, -16.9, -3.3, -8.3, t.line, 0.45);
      break;
    case 'shirt':
    case 'blouse':
      curve(ctx, -3.6, -17.0, -1.6, -15.8, 0.6, -17.0, style === 'blouse' ? '#fbf6ee' : t.light, 1.0);
      break;
    case 'hoodie':
      line(ctx, -3.6, -16.3, -3.8, -13.0, t.light, 0.45);
      hemSide(b, -9.0, t);
      break;
    case 'sweater':
      hemSide(b, -9.1, t);
      break;
    case 'vest':
      ctx.beginPath();
      ctx.moveTo(-3.4, -17.1);
      ctx.lineTo(-4.6, -15.0);
      ctx.lineTo(-4.85, -10.0);
      ctx.quadraticCurveTo(-4.95, -8.15, -3.0, -8.15);
      ctx.lineTo(3.0, -8.15);
      ctx.quadraticCurveTo(4.9, -8.2, 4.7, -10.0);
      ctx.lineTo(4.35, -15.2);
      ctx.quadraticCurveTo(4.1, -17.3, 2.4, -17.4);
      ctx.closePath();
      ctx.fillStyle = pal.top.fill;
      ctx.fill();
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = pal.top.line;
      ctx.stroke();
      break;
    case 'dress':
      line(ctx, -4.6, -11.4, 4.4, -11.4, t.light, 0.9);
      break;
    default:
      break;
  }
}

function hemSide(b: BodyCtx, y: number, tone: CuteTone): void {
  const { ctx } = b;
  line(ctx, -4.8, y, 4.6, y, tone.line, 0.4);
  for (let x = -4; x <= 4; x += 1.3) line(ctx, x, y + 0.25, x, -8.5, tone.deep, 0.22);
}

function bow(b: BodyCtx, x: number, y: number, t: CuteTone, s: number): void {
  const { ctx } = b;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + side * 1.4 * s, y - 1.3 * s, x + side * 1.9 * s, y - 0.2 * s);
    ctx.quadraticCurveTo(x + side * 1.6 * s, y + 1.1 * s, x, y);
    ctx.closePath();
    ctx.fillStyle = t.light;
    ctx.fill();
    ctx.lineWidth = 0.38;
    ctx.strokeStyle = t.line;
    ctx.stroke();
  }
  dot(ctx, x, y, 0.5 * s, 0.5 * s, t.fill);
}

// ---------------------------------------------------------------------------------------------------------------
// Arms
// ---------------------------------------------------------------------------------------------------------------

/** Shoulder position of arm `i` in the upper-body frame. */
export function shoulderOf(pose: CutePose, i: 0 | 1): { x: number; y: number } {
  if (pose.view === 'side') return { x: i === 0 ? RIG.sideShoulderX : RIG.sideShoulderX + 0.6, y: RIG.shoulderY + (i === 0 ? 0.1 : -0.1) };
  return { x: i === 0 ? -RIG.shoulderX : RIG.shoulderX, y: RIG.shoulderY };
}

/** Absolute hand target for arm i (front/back arms are authored for the screen-left side and mirrored). */
export function handOf(pose: CutePose, i: 0 | 1): { x: number; y: number; bend: number } {
  const a: CuteArm = pose.arms[i]!;
  const s = shoulderOf(pose, i);
  if (pose.view === 'side') return { x: s.x + a.hx, y: s.y + a.hy, bend: a.bend };
  const m = i === 0 ? 1 : -1;
  return { x: s.x + a.hx * m, y: s.y + a.hy, bend: a.bend * m };
}

export function drawArm(b: BodyCtx, i: 0 | 1): void {
  const { ctx, d, pal, pose } = b;
  const sl = SLEEVES[d.topStyle];
  const far = pose.view === 'side' && i === 1;
  const s = shoulderOf(pose, i);
  const h = handOf(pose, i);
  ik(s.x, s.y, h.x, h.y, RIG.upper, RIG.fore, h.bend);
  const ex = IK.ex;
  const ey = IK.ey;
  const hx = IK.hx;
  const hy = IK.hy;
  const sleeve = sl.inner ? pal.inner : pal.top;
  const skin = pal.skin;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (sl.long) {
    limb(ctx, s.x, s.y, ex, ey, hx, hy, RIG.armW, far ? sleeve.shade : sleeve.fill, sleeve.line, LW);
    if (sl.cuff !== 'none') {
      const cx = hx + (ex - hx) * 0.32;
      const cy = hy + (ey - hy) * 0.32;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(hx + (ex - hx) * 0.12, hy + (ey - hy) * 0.12);
      ctx.lineWidth = RIG.armW + 0.25;
      ctx.lineCap = 'butt';
      ctx.strokeStyle = sl.cuff === 'dark' ? sleeve.shade : sleeve.light;
      ctx.stroke();
      ctx.lineCap = 'round';
    }
  } else {
    limb(ctx, s.x, s.y, ex, ey, hx, hy, RIG.armW - 0.35, far ? skin.shade : skin.fill, skin.line, LW);
    const k = sl.puff ? 0.55 : 0.62;
    const mx = s.x + (ex - s.x) * k;
    const my = s.y + (ey - s.y) * k;
    limb(ctx, s.x, s.y, s.x, s.y, mx, my, RIG.armW + (sl.puff ? 1.1 : 0.45), far ? sleeve.shade : sleeve.fill, sleeve.line, LW);
  }
  // Mitten hand.
  paintEllipse(ctx, hx, hy, RIG.handR, RIG.handR * 0.95, far ? { ...skin, fill: skin.shade } : skin, LW, 0.16);
}

/** Re-paint only the mitten of arm i (used to put hands in front of a held prop). */
export function drawHand(b: BodyCtx, i: 0 | 1): void {
  const s = shoulderOf(b.pose, i);
  const h = handOf(b.pose, i);
  ik(s.x, s.y, h.x, h.y, RIG.upper, RIG.fore, h.bend);
  paintEllipse(b.ctx, IK.hx, IK.hy, RIG.handR, RIG.handR * 0.95, b.pal.skin, LW, 0.16);
}

/** Paint the arms that belong to a given layer (far / screen-right first). */
export function drawArms(b: BodyCtx, layer: CuteArm['layer']): void {
  for (const i of [1, 0] as const) {
    const a = b.pose.arms[i]!;
    let l = a.layer;
    if (b.pose.view === 'side' && i === 1) l = 'back';
    if (l === layer) drawArm(b, i);
  }
}

export { SLEEVES };
