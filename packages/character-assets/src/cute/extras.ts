/**
 * Details for the cute renderer: glasses, facial hair, every accessory (with the accessory colour), held props and
 * the soft ground shadow. Head details use head-local coordinates; scarf and props use the upper-body frame.
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import { curve, dot, line, paintEllipse } from './geom';
import { EYE_X, EYE_Y, SIDE, cachedGradient } from './head';
import { hairEarWidth, hairTop } from './hair';
import type { CutePalette, CuteTone } from './palette';
import { RIG } from './pose';
import type { CuteCtx, CutePose } from './types';

const LW = RIG.lw;
type Look = { d: AppearanceDescriptor; pal: CutePalette; pose: CutePose };

// ---------------------------------------------------------------------------------------------------------------
// Ground shadow
// ---------------------------------------------------------------------------------------------------------------

export function drawShadow(ctx: CuteCtx, lift: number): void {
  const k = 1 - Math.min(0.35, lift * 0.07);
  ctx.save();
  ctx.translate(0, 0.1);
  ctx.scale(k, 0.18 * k);
  ctx.beginPath();
  ctx.arc(0, 0, 9.2, 0, Math.PI * 2);
  ctx.fillStyle = cachedGradient(ctx, 'shadow', () => {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 9.2);
    g.addColorStop(0, 'rgba(34,24,52,0.34)');
    g.addColorStop(0.65, 'rgba(34,24,52,0.22)');
    g.addColorStop(1, 'rgba(34,24,52,0)');
    return g;
  });
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// Glasses
// ---------------------------------------------------------------------------------------------------------------

function roundedRect(ctx: CuteCtx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function lens(ctx: CuteCtx, look: Look, cx: number, cy: number, sx: number): void {
  const g = look.pal.glass;
  const kind = look.d.glasses;
  ctx.beginPath();
  if (kind === 'round') ctx.ellipse(cx, cy, 2.75 * sx, 2.75, 0, 0, Math.PI * 2);
  else if (kind === 'square') roundedRect(ctx, cx - 2.9 * sx, cy - 2.3, 5.8 * sx, 4.6, 0.9);
  else {
    ctx.moveTo(cx - 3.0 * sx, cy - 1.6);
    ctx.lineTo(cx + 3.0 * sx, cy - 1.6);
    ctx.quadraticCurveTo(cx + 3.0 * sx, cy + 2.6, cx, cy + 2.4);
    ctx.quadraticCurveTo(cx - 3.0 * sx, cy + 2.6, cx - 3.0 * sx, cy - 1.6);
    ctx.closePath();
  }
  ctx.fillStyle = kind === 'sunglasses' ? g.dark : g.lens;
  ctx.fill();
  ctx.lineWidth = 0.55;
  ctx.strokeStyle = g.frame;
  ctx.stroke();
  if (kind === 'sunglasses') curve(ctx, cx - 1.9 * sx, cy - 0.4, cx - 1.2 * sx, cy - 1.0, cx - 0.2 * sx, cy - 1.1, g.glint, 0.5);
  else curve(ctx, cx - 1.6 * sx, cy - 0.9, cx - 1.1 * sx, cy - 1.6, cx - 0.4 * sx, cy - 1.8, 'rgba(255,255,255,0.7)', 0.35);
}

export function drawGlasses(ctx: CuteCtx, look: Look): void {
  const { d, pal, pose } = look;
  if (d.glasses === 'none' || pose.view === 'back') return;
  const frame = pal.glass.frame;
  const cy = EYE_Y + 0.1;
  if (pose.view === 'side') {
    lens(ctx, look, SIDE.farEye, cy, 0.6);
    lens(ctx, look, SIDE.nearEye, cy, 1);
    curve(ctx, SIDE.farEye + 1.7, cy - 0.4, (SIDE.farEye + SIDE.nearEye) / 2, cy - 1.0, SIDE.nearEye - 2.8, cy - 0.4, frame, 0.5);
    line(ctx, SIDE.nearEye + 2.9, cy - 0.6, SIDE.ear - 1.2, cy - 1.0, frame, 0.5);
    return;
  }
  lens(ctx, look, -EYE_X, cy, 1);
  lens(ctx, look, EYE_X, cy, 1);
  curve(ctx, -EYE_X + 2.7, cy - 0.5, 0, cy - 1.3, EYE_X - 2.7, cy - 0.5, frame, 0.55);
  line(ctx, -EYE_X - 2.8, cy - 0.6, -10.1, cy - 1.2, frame, 0.5);
  line(ctx, EYE_X + 2.8, cy - 0.6, 10.1, cy - 1.2, frame, 0.5);
}

// ---------------------------------------------------------------------------------------------------------------
// Facial hair
// ---------------------------------------------------------------------------------------------------------------

function mustache(ctx: CuteCtx, h: CuteTone, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - 0.3);
  ctx.quadraticCurveTo(x - 1.4 * s, y - 1.1, x - 2.6 * s, y + 0.1);
  ctx.quadraticCurveTo(x - 3.0 * s, y + 0.4, x - 3.1 * s, y - 0.3);
  ctx.quadraticCurveTo(x - 2.2 * s, y + 1.3, x, y + 0.5);
  ctx.quadraticCurveTo(x + 2.2 * s, y + 1.3, x + 3.1 * s, y - 0.3);
  ctx.quadraticCurveTo(x + 3.0 * s, y + 0.4, x + 2.6 * s, y + 0.1);
  ctx.quadraticCurveTo(x + 1.4 * s, y - 1.1, x, y - 0.3);
  ctx.closePath();
  ctx.fillStyle = h.fill;
  ctx.fill();
  ctx.lineWidth = 0.42;
  ctx.strokeStyle = h.line;
  ctx.stroke();
}

export function drawFacialHair(ctx: CuteCtx, look: Look): void {
  const { d, pal, pose } = look;
  if (d.facialHair === 'none' || pose.view === 'back') return;
  const h = pal.hair;
  const side = pose.view === 'side';
  const mx = side ? SIDE.mouth : 0;
  const s = side ? 0.8 : 1;
  const open = pose.mouth === 'open' || pose.mouth === 'wide';
  switch (d.facialHair) {
    case 'stubble': {
      ctx.save();
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      if (side) {
        ctx.moveTo(2.6, 3.6);
        ctx.quadraticCurveTo(2.4, 8.4, -2.0, 8.8);
        ctx.quadraticCurveTo(-5.6, 9.0, -7.4, 6.6);
        ctx.quadraticCurveTo(-4.6, 8.0, -2.2, 7.0);
        ctx.quadraticCurveTo(0.6, 6.0, 2.6, 3.6);
      } else {
        ctx.moveTo(-7.6, 4.4);
        ctx.quadraticCurveTo(-6.6, 9.0, 0, 9.0);
        ctx.quadraticCurveTo(6.6, 9.0, 7.6, 4.4);
        ctx.quadraticCurveTo(4.6, 8.0, 0, 7.8);
        ctx.quadraticCurveTo(-4.6, 8.0, -7.6, 4.4);
      }
      ctx.closePath();
      ctx.fillStyle = h.fill;
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'mustache':
      mustache(ctx, h, mx, 5.5, s);
      break;
    case 'beard': {
      ctx.beginPath();
      if (side) {
        ctx.moveTo(2.4, 1.0);
        ctx.quadraticCurveTo(3.0, 8.6, -2.2, 10.6);
        ctx.quadraticCurveTo(-6.4, 11.4, -8.0, 7.2);
        ctx.quadraticCurveTo(-6.4, 8.0, -5.2, 7.6);
        ctx.quadraticCurveTo(-3.4, 8.8, -2.6, 7.2);
        ctx.quadraticCurveTo(0.6, 6.0, 1.4, 1.0);
      } else {
        ctx.moveTo(-10.1, 1.6);
        ctx.quadraticCurveTo(-10.2, 8.6, -4.4, 10.8);
        ctx.quadraticCurveTo(0, 12.2, 4.4, 10.8);
        ctx.quadraticCurveTo(10.2, 8.6, 10.1, 1.6);
        ctx.quadraticCurveTo(9.4, 6.6, 6.4, 7.6);
        ctx.quadraticCurveTo(3.0, 8.6, 0, 8.4);
        ctx.quadraticCurveTo(-3.0, 8.6, -6.4, 7.6);
        ctx.quadraticCurveTo(-9.4, 6.6, -10.1, 1.6);
      }
      ctx.closePath();
      ctx.fillStyle = h.fill;
      ctx.fill();
      ctx.lineWidth = LW * 0.8;
      ctx.strokeStyle = h.line;
      ctx.stroke();
      curve(ctx, -2.0 + mx, 10.2, mx, 10.9, 2.0 + mx, 10.2, h.shade, 0.4);
      mustache(ctx, h, mx, 5.5, s);
      if (open) dot(ctx, mx, 7.3, 1.1 * s, 0.7, pal.skin.mouthIn);
      break;
    }
    case 'goatee':
      mustache(ctx, h, mx, 5.5, s * 0.8);
      ctx.beginPath();
      ctx.moveTo(mx - 1.6 * s, 8.0);
      ctx.quadraticCurveTo(mx, 8.6, mx + 1.6 * s, 8.0);
      ctx.quadraticCurveTo(mx + 1.2 * s, 10.6, mx, 11.0);
      ctx.quadraticCurveTo(mx - 1.2 * s, 10.6, mx - 1.6 * s, 8.0);
      ctx.closePath();
      ctx.fillStyle = h.fill;
      ctx.fill();
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = h.line;
      ctx.stroke();
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Accessories
// ---------------------------------------------------------------------------------------------------------------

/** Accessories worn on the character's LEFT side face away from the camera in a right-facing profile. */
function farSide(pose: CutePose): boolean {
  return pose.view === 'side' && pose.mirrored;
}

function bowShape(ctx: CuteCtx, t: CuteTone, x: number, y: number, s: number): void {
  for (const k of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + k * 2.2 * s, y - 2.6 * s, x + k * 3.2 * s, y - 0.6 * s);
    ctx.quadraticCurveTo(x + k * 3.0 * s, y + 1.8 * s, x, y);
    ctx.closePath();
    ctx.fillStyle = t.fill;
    ctx.fill();
    ctx.lineWidth = 0.5;
    ctx.strokeStyle = t.line;
    ctx.stroke();
    curve(ctx, x + k * 0.9 * s, y - 0.5 * s, x + k * 1.9 * s, y - 1.3 * s, x + k * 2.4 * s, y - 0.4 * s, t.shade, 0.35);
  }
  paintEllipse(ctx, x, y, 0.95 * s, 0.85 * s, t, 0.45, 0.2);
}

function flowerShape(ctx: CuteCtx, look: Look, x: number, y: number, s: number): void {
  const t = look.pal.acc;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    paintEllipse(ctx, x + Math.cos(a) * 1.25 * s, y + Math.sin(a) * 1.25 * s, 1.05 * s, 1.05 * s, t, 0.4, 0.15);
  }
  paintEllipse(ctx, x, y, 0.8 * s, 0.8 * s, look.pal.gold, 0.35, 0.2);
}

/** Painted before the hair: far-side bow / flower peeking over the head in a right-facing profile. */
export function drawAccessoryUnderHair(ctx: CuteCtx, look: Look): void {
  const { d, pose } = look;
  if (!farSide(pose)) return;
  const top = hairTop(d.hairStyle);
  if (d.accessory === 'bow') bowShape(ctx, look.pal.acc, 3.0, top + 1.2, 0.9);
  if (d.accessory === 'flower') flowerShape(ctx, look, 6.2, top + 2.6, 0.85);
}

/** Hats cover the crown: hair above this head-local y is clipped away while painting the hair. */
export function hatClipY(d: AppearanceDescriptor): number | null {
  if (d.accessory !== 'cap' && d.accessory !== 'beanie') return null;
  return d.hairStyle === 'afro' ? -11.4 : -8.6;
}

export function drawHeadAccessory(ctx: CuteCtx, look: Look): void {
  const { d, pal, pose } = look;
  const t = pal.acc;
  const view = pose.view;
  const top = hairTop(d.hairStyle);
  switch (d.accessory) {
    case 'headphones': {
      const band = top - 0.55;
      if (view === 'side') {
        // Band seen from the side: rises from the near cup along the skull and disappears over the crown.
        ctx.beginPath();
        ctx.moveTo(SIDE.ear + 0.5, -1.2);
        ctx.bezierCurveTo(SIDE.ear + 1.6, band + 3.4, SIDE.ear - 1.4, band - 0.2, -2.4, band + 0.3);
        ctx.lineWidth = 1.7 + LW * 2;
        ctx.strokeStyle = t.line;
        ctx.stroke();
        ctx.lineWidth = 1.7;
        ctx.strokeStyle = t.fill;
        ctx.stroke();
        paintCup(ctx, t, SIDE.ear + 0.3, 1.6, 2.3, 3.0);
        return;
      }
      const w = hairEarWidth(d.hairStyle);
      ctx.beginPath();
      ctx.moveTo(-w, 0.2);
      ctx.bezierCurveTo(-w - 0.2, band - 0.6, -w * 0.55, band, 0, band);
      ctx.bezierCurveTo(w * 0.55, band, w + 0.2, band - 0.6, w, 0.2);
      ctx.lineWidth = 1.6 + LW * 2;
      ctx.strokeStyle = t.line;
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = t.fill;
      ctx.stroke();
      ctx.lineWidth = 0.4;
      ctx.strokeStyle = t.light;
      ctx.stroke();
      paintCup(ctx, t, -w - 0.2, 1.8, 2.0, 2.9);
      paintCup(ctx, t, w + 0.2, 1.8, 2.0, 2.9);
      return;
    }
    case 'cap': {
      const y0 = d.hairStyle === 'afro' ? -10.6 : -2.8;
      const crown = d.hairStyle === 'afro' ? -15.5 : -11.4;
      capDome(ctx, t, y0, crown, view);
      return;
    }
    case 'beanie': {
      const y0 = d.hairStyle === 'afro' ? -9.8 : -2.6;
      const crown = d.hairStyle === 'afro' ? -14.6 : -11.6;
      beanie(ctx, look, y0, crown, view);
      return;
    }
    case 'earrings': {
      const drop = (x: number): void => {
        dot(ctx, x, 3.9, 0.45, 0.45, pal.gold.fill);
        paintEllipse(ctx, x, 5.2, 0.62, 0.85, t, 0.32, 0.2);
      };
      if (view === 'side') drop(SIDE.ear + 0.2);
      else {
        drop(-10.0);
        drop(10.0);
      }
      return;
    }
    case 'bow': {
      if (view === 'side') {
        if (!farSide(pose)) bowShape(ctx, t, 2.6, top + 1.4, 1.2);
        return;
      }
      bowShape(ctx, t, view === 'front' ? 6.4 : -6.4, top + 2.2, 1.25);
      return;
    }
    case 'headband': {
      const y = top + 1.9;
      ctx.beginPath();
      if (view === 'side') {
        ctx.moveTo(-7.8, y + 3.4);
        ctx.quadraticCurveTo(-3.0, y - 1.6, 3.6, y + 1.4);
        ctx.quadraticCurveTo(6.6, y + 3.6, 6.0, y + 7.8);
      } else {
        const w = 10.9;
        ctx.moveTo(-w, y + 8.2);
        ctx.bezierCurveTo(-w, y - 0.6, w, y - 0.6, w, y + 8.2);
      }
      ctx.lineWidth = 1.5 + LW * 2;
      ctx.strokeStyle = t.line;
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = t.fill;
      ctx.stroke();
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = t.light;
      ctx.stroke();
      return;
    }
    case 'flower': {
      if (view === 'side') {
        if (!farSide(pose)) flowerShape(ctx, look, 5.8, top + 6.2, 1.0);
        return;
      }
      flowerShape(ctx, look, view === 'front' ? 8.2 : -8.2, top + 5.2, 1.0);
      return;
    }
    default:
      return;
  }
}

function paintCup(ctx: CuteCtx, t: CuteTone, x: number, y: number, rx: number, ry: number): void {
  paintEllipse(ctx, x, y, rx, ry, t, LW, 0.2);
  dot(ctx, x - rx * 0.25, y - ry * 0.3, rx * 0.35, ry * 0.25, t.light);
}

function capDome(ctx: CuteCtx, t: CuteTone, y0: number, crown: number, view: CutePose['view']): void {
  const w = 11.6;
  const trace = (): void => {
    ctx.beginPath();
    ctx.moveTo(-w, y0);
    ctx.bezierCurveTo(-w, crown + 1.4, -5.6, crown, 0, crown);
    ctx.bezierCurveTo(5.6, crown, w, crown + 1.4, w, y0);
    ctx.closePath();
  };
  if (view === 'side') {
    // Brim pointing forward (left).
    ctx.beginPath();
    ctx.moveTo(-6.0, y0 - 0.6);
    ctx.quadraticCurveTo(-14.6, y0 - 1.4, -15.2, y0 + 0.6);
    ctx.quadraticCurveTo(-12.6, y0 + 1.8, -5.0, y0 + 1.0);
    ctx.closePath();
    ctx.fillStyle = t.shade;
    ctx.fill();
    ctx.lineWidth = LW;
    ctx.strokeStyle = t.line;
    ctx.stroke();
  }
  trace();
  ctx.fillStyle = t.shade;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.ellipse(-1.2, (y0 + crown) / 2 - 1.0, w, (y0 - crown) * 0.62, 0, 0, Math.PI * 2);
  ctx.fillStyle = t.fill;
  ctx.fill();
  curve(ctx, -4.6, crown + 1.6, -6.6, (y0 + crown) / 2, -5.6, y0, t.shade, 0.4);
  curve(ctx, 4.6, crown + 1.6, 6.6, (y0 + crown) / 2, 5.6, y0, t.shade, 0.4);
  ctx.restore();
  trace();
  ctx.lineWidth = LW;
  ctx.strokeStyle = t.line;
  ctx.stroke();
  dot(ctx, 0, crown + 0.3, 1.0, 0.6, t.shade);
  if (view === 'front') {
    // Brim facing the camera.
    ctx.beginPath();
    ctx.ellipse(0, y0 + 0.2, 12.0, 2.0, 0, 0, Math.PI * 2);
    ctx.fillStyle = t.shade;
    ctx.fill();
    ctx.lineWidth = LW;
    ctx.strokeStyle = t.line;
    ctx.stroke();
    curve(ctx, -9.6, y0 + 0.9, 0, y0 + 2.4, 9.6, y0 + 0.9, t.deep, 0.45);
  } else if (view === 'back') {
    ctx.beginPath();
    ctx.ellipse(0, y0 - 0.6, 2.2, 1.4, 0, Math.PI, 0);
    ctx.fillStyle = t.deep;
    ctx.fill();
  }
}

function beanie(ctx: CuteCtx, look: Look, y0: number, crown: number, view: CutePose['view']): void {
  const t = look.pal.acc;
  const w = 11.8;
  const trace = (): void => {
    ctx.beginPath();
    ctx.moveTo(-w, y0);
    ctx.bezierCurveTo(-w - 0.4, crown + 2.0, -6.0, crown, 0, crown);
    ctx.bezierCurveTo(6.0, crown, w + 0.4, crown + 2.0, w, y0);
    ctx.closePath();
  };
  // Pom-pom (a little smaller and lower when perched on big hair).
  const px = view === 'side' ? 3.0 : 0;
  const big = look.d.hairStyle === 'afro';
  paintEllipse(ctx, px, crown - (big ? 1.3 : 1.6), big ? 2.1 : 2.3, big ? 1.9 : 2.1, { ...t, fill: t.light, shade: t.fill }, LW, 0.2);
  trace();
  ctx.fillStyle = t.shade;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  ctx.ellipse(-1.4, (y0 + crown) / 2 - 1.2, w, (y0 - crown) * 0.62, 0, 0, Math.PI * 2);
  ctx.fillStyle = t.fill;
  ctx.fill();
  for (let x = -9; x <= 9; x += 3) curve(ctx, x, y0 - 2.0, x * 0.85, (y0 + crown) / 2, x * 0.5, crown + 1.0, t.shade, 0.32);
  ctx.restore();
  trace();
  ctx.lineWidth = LW;
  ctx.strokeStyle = t.line;
  ctx.stroke();
  // Ribbed cuff.
  ctx.beginPath();
  ctx.moveTo(-w - 0.3, y0 - 2.2);
  ctx.quadraticCurveTo(0, y0 - 3.4, w + 0.3, y0 - 2.2);
  ctx.lineTo(w + 0.2, y0 + 0.4);
  ctx.quadraticCurveTo(0, y0 - 0.6, -w - 0.2, y0 + 0.4);
  ctx.closePath();
  ctx.fillStyle = t.shade;
  ctx.fill();
  ctx.lineWidth = LW;
  ctx.strokeStyle = t.line;
  ctx.stroke();
  for (let x = -10; x <= 10; x += 1.6) line(ctx, x, y0 - 2.4 - (1 - (x * x) / 121) * 0.9, x, y0 + 0.1 - (1 - (x * x) / 121) * 0.8, t.deep, 0.3);
}

/** Scarf around the neck (upper-body frame), drawn after the torso and before the head. */
export function drawScarf(ctx: CuteCtx, look: Look): void {
  if (look.d.accessory !== 'scarf') return;
  const t = look.pal.acc;
  const view = look.pose.view;
  const y = RIG.shoulderY - 0.9;
  // Wrap.
  ctx.beginPath();
  const w = view === 'side' ? 4.9 : 6.3;
  ctx.ellipse(view === 'side' ? 0.2 : 0, y, w, 2.0, 0, 0, Math.PI * 2);
  ctx.fillStyle = t.fill;
  ctx.fill();
  ctx.lineWidth = LW;
  ctx.strokeStyle = t.line;
  ctx.stroke();
  curve(ctx, -w + 1.2, y + 0.8, 0, y + 1.9, w - 1.2, y + 0.8, t.shade, 0.5);
  // Hanging tail with stripes and fringe.
  let tx = 2.6;
  let tdx = 0.8;
  if (view === 'side') {
    tx = 3.6;
    tdx = 2.6;
  } else if (view === 'back') {
    tx = -2.4;
    tdx = -0.6;
  }
  ctx.beginPath();
  ctx.moveTo(tx - 1.2, y + 0.6);
  ctx.lineTo(tx + 1.3, y + 0.6);
  ctx.lineTo(tx + 1.4 + tdx, y + 6.4);
  ctx.lineTo(tx - 1.1 + tdx, y + 6.4);
  ctx.closePath();
  ctx.fillStyle = t.fill;
  ctx.fill();
  ctx.lineWidth = LW;
  ctx.strokeStyle = t.line;
  ctx.stroke();
  for (const k of [0.45, 0.75]) line(ctx, tx - 1.15 + tdx * k, y + 0.6 + 5.8 * k, tx + 1.35 + tdx * k, y + 0.6 + 5.8 * k, t.shade, 0.55);
  for (let i = 0; i < 4; i++) line(ctx, tx - 0.9 + tdx + i * 0.75, y + 6.5, tx - 0.9 + tdx + i * 0.75, y + 7.4, t.line, 0.35);
}

// ---------------------------------------------------------------------------------------------------------------
// Props (front-only animations, upper-body frame)
// ---------------------------------------------------------------------------------------------------------------

export function drawProp(ctx: CuteCtx, look: Look): void {
  const prop = look.pose.prop;
  if (!prop || look.pose.view !== 'front') return;
  const { pal } = look;
  if (prop.kind === 'book') {
    const cx = 0;
    const cy = -11.8;
    const w = 6.6;
    // Cover behind the pages.
    ctx.beginPath();
    ctx.moveTo(cx - w, cy - 3.0);
    ctx.quadraticCurveTo(cx - w / 2, cy - 4.0, cx, cy - 2.8);
    ctx.quadraticCurveTo(cx + w / 2, cy - 4.0, cx + w, cy - 3.0);
    ctx.lineTo(cx + w + 0.2, cy + 3.6);
    ctx.quadraticCurveTo(cx + w / 2, cy + 2.8, cx, cy + 4.0);
    ctx.quadraticCurveTo(cx - w / 2, cy + 2.8, cx - w - 0.2, cy + 3.6);
    ctx.closePath();
    ctx.fillStyle = pal.book.fill;
    ctx.fill();
    ctx.lineWidth = LW;
    ctx.strokeStyle = pal.book.line;
    ctx.stroke();
    // Pages.
    for (const k of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 2.1);
      ctx.quadraticCurveTo(cx + k * 3.0, cy - 3.3, cx + k * (w - 0.5), cy - 2.3);
      ctx.lineTo(cx + k * (w - 0.4), cy + 2.9);
      ctx.quadraticCurveTo(cx + k * 3.0, cy + 2.2, cx, cy + 3.3);
      ctx.closePath();
      ctx.fillStyle = k < 0 ? pal.paper.fill : pal.paper.light;
      ctx.fill();
      ctx.lineWidth = 0.42;
      ctx.strokeStyle = pal.paper.line;
      ctx.stroke();
      for (const ly of [-1.0, 0.2, 1.4]) line(ctx, cx + k * 1.4, cy + ly, cx + k * (w - 1.6), cy + ly - 0.2, pal.paper.shade, 0.34);
    }
    line(ctx, cx, cy - 2.1, cx, cy + 3.3, pal.paper.line, 0.4);
    if (prop.page > 0) {
      // Page turning from right to left.
      const px = cx + (w - 0.5) - 2 * (w - 0.5) * prop.page;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 2.1);
      ctx.quadraticCurveTo(cx + (px - cx) * 0.5, cy - 5.6, px, cy - 3.4);
      ctx.lineTo(px, cy + 1.8);
      ctx.quadraticCurveTo(cx + (px - cx) * 0.5, cy + 0.4, cx, cy + 3.3);
      ctx.closePath();
      ctx.fillStyle = pal.paper.light;
      ctx.fill();
      ctx.lineWidth = 0.42;
      ctx.strokeStyle = pal.paper.line;
      ctx.stroke();
    }
    return;
  }
  // Clipboard, held up toward the chest.
  const bx = 0.9;
  const by = -11.9;
  const hw = 4.2;
  const hh = 4.6;
  ctx.beginPath();
  ctx.moveTo(bx - hw + 0.5, by - hh);
  ctx.lineTo(bx + hw - 0.5, by - hh);
  ctx.quadraticCurveTo(bx + hw, by - hh, bx + hw, by - hh + 0.5);
  ctx.lineTo(bx + hw, by + hh - 0.5);
  ctx.quadraticCurveTo(bx + hw, by + hh, bx + hw - 0.5, by + hh);
  ctx.lineTo(bx - hw + 0.5, by + hh);
  ctx.quadraticCurveTo(bx - hw, by + hh, bx - hw, by + hh - 0.5);
  ctx.lineTo(bx - hw, by - hh + 0.5);
  ctx.quadraticCurveTo(bx - hw, by - hh, bx - hw + 0.5, by - hh);
  ctx.closePath();
  ctx.fillStyle = pal.wood.fill;
  ctx.fill();
  ctx.lineWidth = LW;
  ctx.strokeStyle = pal.wood.line;
  ctx.stroke();
  ctx.beginPath();
  ctx.rect(bx - hw + 0.7, by - hh + 1.0, hw * 2 - 1.4, hh * 2 - 1.6);
  ctx.fillStyle = pal.paper.light;
  ctx.fill();
  ctx.lineWidth = 0.3;
  ctx.strokeStyle = pal.paper.line;
  ctx.stroke();
  for (const ly of [-2.0, -0.6, 0.8, 2.2]) line(ctx, bx - hw + 1.6, by + ly, bx + hw - 1.6, by + ly, pal.paper.shade, 0.34);
  paintEllipse(ctx, bx, by - hh + 0.2, 1.9, 0.85, pal.metal, 0.4, 0.2);
}

/** Pen in the writing hand (front view, upper-body frame). */
export function drawPen(ctx: CuteCtx, look: Look): void {
  const prop = look.pose.prop;
  if (!prop || prop.kind !== 'clipboard' || look.pose.view !== 'front') return;
  const { pal } = look;
  const tx = prop.penX;
  const ty = prop.penY;
  ctx.lineCap = 'round';
  line(ctx, tx - 1.2, ty + 2.4, tx, ty, pal.pen.line, 1.1 + LW * 1.2);
  line(ctx, tx - 1.2, ty + 2.4, tx, ty, pal.pen.fill, 1.1);
  dot(ctx, tx, ty, 0.35, 0.35, '#2a2a3a');
}
