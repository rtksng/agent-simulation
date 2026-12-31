/**
 * Cute character renderer: assembles body, head, face, hair and accessories in the right order for each view and
 * exposes the public drawing API.
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import { cuteLook } from './palette';
import { type BodyCtx, drawArms, drawHand, drawHips, drawLegs, drawTorso } from './body';
import { drawBackEars, drawBrows, drawFace, drawHeadShape, drawScalpShine } from './head';
import { drawHairOver, drawHairUnder, hairEarWidth, hairExtentTop, hairHalfWidth, hairTop } from './hair';
import {
  drawAccessoryUnderHair,
  drawFacialHair,
  drawGlasses,
  drawHeadAccessory,
  drawPen,
  drawProp,
  drawScarf,
  drawShadow,
  hatClipY,
} from './extras';
import { RIG, cuteSpec, cutePose } from './pose';
import type { CuteCtx, CuteDirection, CuteFrameSpec, CutePose } from './types';

/**
 * One animation cell in world units (map tiles are 16 units). Characters stand ~37 units tall; the headroom above
 * fits the tallest looks (afro + beanie) mid-hop, so frames never bleed into neighbouring atlas cells.
 */
export const CUTE_FRAME: CuteFrameSpec = { width: 40, height: 52, footX: 20, footY: 49 };

const DIRECTIONS: readonly CuteDirection[] = ['down', 'left', 'right', 'up'];

function headFrame(ctx: CuteCtx, pose: CutePose): void {
  ctx.translate(pose.headDx, RIG.headY + pose.headDy);
  if (pose.headTilt !== 0) ctx.rotate(pose.headTilt);
}

function upperFrame(ctx: CuteCtx, pose: CutePose): void {
  ctx.translate(0, pose.bob);
  if (pose.lean !== 0) {
    ctx.translate(0, RIG.hipY);
    ctx.rotate(-pose.lean);
    ctx.translate(0, -RIG.hipY);
  }
}

function paintHead(b: BodyCtx): void {
  const { ctx, d, pal, pose } = b;
  const look = { d, pal, pose };
  const bounce = pose.hairBounce * 0.15;
  drawBackEars(ctx, pal, pose.view, bounce);
  drawHeadShape(ctx, pal, pose.view, bounce);
  if (d.hairStyle === 'bald') drawScalpShine(ctx);
  drawFace(ctx, pal, pose);
  drawFacialHair(ctx, look);
  drawAccessoryUnderHair(ctx, look);
  const clipY = hatClipY(d);
  if (clipY !== null) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-30, clipY, 60, 60);
    ctx.clip();
    drawHairOver(ctx, pal, d, pose);
    ctx.restore();
  } else {
    drawHairOver(ctx, pal, d, pose);
  }
  drawBrows(ctx, pal, pose);
  drawGlasses(ctx, look);
  drawHeadAccessory(ctx, look);
}

/** Hair behind the head/body, clipped under a hat like the rest of the hair. */
function hairUnder(b: BodyCtx): void {
  const clipY = hatClipY(b.d);
  if (clipY === null) {
    drawHairUnder(b.ctx, b.pal, b.d.hairStyle, b.pose);
    return;
  }
  b.ctx.save();
  b.ctx.beginPath();
  b.ctx.rect(-30, clipY, 60, 60);
  b.ctx.clip();
  drawHairUnder(b.ctx, b.pal, b.d.hairStyle, b.pose);
  b.ctx.restore();
}

function paintFigure(b: BodyCtx): void {
  const { ctx, pose } = b;
  const look = { d: b.d, pal: b.pal, pose };
  const view = pose.view;
  if (view === 'front') {
    ctx.save();
    upperFrame(ctx, pose);
    headFrame(ctx, pose);
    hairUnder(b);
    ctx.restore();
  }
  if (view === 'side') {
    ctx.save();
    upperFrame(ctx, pose);
    drawArms(b, 'back');
    ctx.restore();
  }
  drawLegs(b);
  drawHips(b);
  ctx.save();
  upperFrame(ctx, pose);
  if (view !== 'side') drawArms(b, 'back');
  drawTorso(b);
  drawScarf(ctx, look);
  const holding = view === 'front' && pose.prop !== null;
  if (view === 'side') {
    ctx.save();
    headFrame(ctx, pose);
    hairUnder(b);
    ctx.restore();
  }
  // Back view too: arms go before the head so long hair falls over the shoulders.
  drawArms(b, 'body');
  if (holding) {
    // Forearms behind the held book / clipboard, mittens in front of it.
    drawProp(ctx, look);
    drawHand(b, 0);
    drawHand(b, 1);
  }
  ctx.save();
  headFrame(ctx, pose);
  paintHead(b);
  ctx.restore();
  drawArms(b, 'front');
  drawPen(ctx, look);
  ctx.restore();
}

/**
 * Draw one frame of a cute character with the feet at (x, y); `scale` = canvas pixels per world unit.
 * `dir` 'front' (or any direction for non-directional animations) draws the camera-facing view.
 * Unknown animations fall back to idle. The drawing stays inside CUTE_FRAME around the feet.
 */
export function drawCuteCharacter(
  ctx: CuteCtx,
  d: AppearanceDescriptor,
  anim: string,
  dir: CuteDirection | 'front',
  frame: number,
  x: number,
  y: number,
  scale: number,
  opts?: { shadow?: boolean },
): void {
  const look = cuteLook(d);
  const pose = cutePose(anim, dir, frame);
  if (pose.lift > 0) {
    // Keep the tallest looks (afro + beanie...) inside the cell at the top of a hop.
    const height = -(RIG.headY + lookTopLocal(look.d)) + Math.max(0, -pose.bob);
    const room = CUTE_FRAME.footY - 0.6;
    if (height * pose.squash + pose.lift > room) pose.lift = Math.max(0, room - height * pose.squash);
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (pose.mirrored) ctx.scale(-1, 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 1;
  if (opts?.shadow !== false) drawShadow(ctx, pose.lift);
  ctx.translate(0, -pose.lift);
  if (pose.squash !== 1) ctx.scale(1, pose.squash);
  paintFigure({ ctx, d: look.d, pal: look.pal, pose });
  ctx.restore();
}

/**
 * Render every frame of one animation into a single canvas: rows = down, left, right, up (one 'front' row for
 * non-directional animations), columns = frames. Each cell is CUTE_FRAME scaled, feet at (footX, footY)·scale.
 */
export function renderCuteAnimation<C extends { width: number; height: number; getContext(type: '2d'): unknown }>(
  createCanvas: (w: number, h: number) => C,
  d: AppearanceDescriptor,
  anim: string,
  scale: number,
): { canvas: C; rows: Array<CuteDirection | 'front'>; frames: number; cellW: number; cellH: number; frameRate: number; repeat: boolean } {
  const spec = cuteSpec(anim);
  const rows: Array<CuteDirection | 'front'> = spec.directional ? [...DIRECTIONS] : ['front'];
  const cellW = Math.ceil(CUTE_FRAME.width * scale);
  const cellH = Math.ceil(CUTE_FRAME.height * scale);
  const canvas = createCanvas(cellW * spec.frames, cellH * rows.length);
  const ctx = canvas.getContext('2d') as CuteCtx;
  for (let r = 0; r < rows.length; r++)
    for (let f = 0; f < spec.frames; f++) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(f * cellW, r * cellH, cellW, cellH);
      ctx.clip();
      drawCuteCharacter(ctx, d, spec.key, rows[r]!, f, f * cellW + CUTE_FRAME.footX * scale, r * cellH + CUTE_FRAME.footY * scale, scale);
      ctx.restore();
    }
  return { canvas, rows, frames: spec.frames, cellW, cellH, frameRate: spec.frameRate, repeat: spec.repeat };
}

/** Head-and-shoulders portrait (front view) filling size × size on a transparent background. */
/** Head-local top of everything above the head (hair, buns, hats, bands, bows) for a look. */
function lookTopLocal(d: AppearanceDescriptor): number {
  const style = d.hairStyle;
  const acc = d.accessory;
  let t = hairExtentTop(style);
  if (acc === 'cap') t = (style === 'afro' ? -15.5 : -11.4) - 0.7;
  else if (acc === 'beanie') t = style === 'afro' ? -14.6 - 3.6 : -11.6 - 4.2;
  else if (acc === 'headphones') t = Math.min(t, hairTop(style) - 2.2);
  else if (acc === 'bow') t = Math.min(t, hairTop(style) - 1.5);
  return t;
}

/** Head-and-shoulders portrait (front view) filling size × size on a transparent background. */
export function drawCutePortrait(ctx: CuteCtx, d: AppearanceDescriptor, size: number): void {
  const look = cuteLook(d);
  const style = look.d.hairStyle;
  const acc = look.d.accessory;
  let half = hairHalfWidth(style);
  if (acc === 'headphones') half = Math.max(half, hairEarWidth(style) + 2.4);
  half += 0.8;
  const top = RIG.headY + lookTopLocal(look.d);
  const bottom = RIG.shoulderY + 5.6;
  const s = size / Math.max(bottom - top + 0.8, half * 2);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, size, size);
  ctx.clip();
  drawCuteCharacter(ctx, look.d, 'idle', 'down', 0, size / 2, size - bottom * s, s, { shadow: false });
  ctx.restore();
}
