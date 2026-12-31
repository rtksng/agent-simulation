/**
 * Head painter: the big chibi head (skin shape + ears) and the face (eyes, blush, mouth) for every view.
 * Head-local coordinates: (0,0) is the top-left of the 14×13 skull box.
 */
import { mix } from '../pixel';
import { withAlpha } from '../color';
import { MAT, Pen } from './layer';
import type { Ctx } from './types';

/** Skull rows as inclusive [x0, x1] spans (front, back and profile share the round mochi shape). */
export const HEAD_SPANS: readonly (readonly [number, number])[] = [
  [3, 10],
  [1, 12],
  [0, 13],
  [0, 13],
  [0, 13],
  [0, 13],
  [0, 13],
  [0, 13],
  [0, 13],
  [0, 13],
  [0, 13],
  [1, 12],
  [2, 11],
];

/** Front-view eye columns (left column of each 2-px eye) and row. */
export const EYE_L = 3;
export const EYE_R = 9;
export const EYE_Y = 7;
/** Profile eye column. */
export const SIDE_EYE_X = 2;
/** Profile ear position. */
export const SIDE_EAR_X = 8;

export function headPen(ctx: Ctx): Pen {
  return new Pen(ctx.layer, ctx.a.headX, ctx.a.headY, MAT.skin);
}

export function drawHead(ctx: Ctx): void {
  const p = headPen(ctx);
  const s = ctx.pal.skin;
  const view = ctx.pose.view;
  HEAD_SPANS.forEach(([x0, x1], y) => p.hspan(y, x0, x1, s.base));
  if (view === 'side') {
    // Facing left: back of the skull in shadow, soft jaw line, tiny nose bump, cheek highlight.
    for (let y = 2; y <= 10; y++) p.px(13, y, s.shadow);
    p.px(12, 11, s.shadow).px(11, 12, s.shadow).px(10, 12, s.shadow);
    p.px(9, 12, s.shadow).px(8, 12, s.shadow);
    p.px(-1, 8, s.base);
    p.px(1, 9, s.highlight);
    // Ear.
    p.px(SIDE_EAR_X, 7, s.base).px(SIDE_EAR_X + 1, 7, s.shadow);
    p.px(SIDE_EAR_X, 8, s.shadow).px(SIDE_EAR_X + 1, 8, s.deep);
    p.px(SIDE_EAR_X, 6, s.shadow);
    return;
  }
  // Front / back: light from the top-left.
  for (let y = 3; y <= 10; y++) p.px(13, y, s.shadow);
  p.px(12, 11, s.shadow).px(11, 12, s.shadow).px(10, 12, s.shadow);
  if (view === 'front') {
    p.px(9, 12, s.shadow).px(8, 12, s.shadow);
    p.px(1, 6, s.highlight).px(1, 5, s.highlight);
  } else {
    // Nape shading under the hair.
    p.hspan(11, 1, 12, s.shadow).hspan(12, 2, 11, s.deep);
  }
  // Ears (lit left ear, shaded right ear).
  p.px(-1, 7, s.base).px(-1, 8, s.shadow);
  p.px(14, 7, s.shadow).px(14, 8, s.deep);
}

/** Face rows (head-local): eyes 7..9, blush 10, mouth 11, chin 12. */
export const BLUSH_Y = 10;
export const MOUTH_Y = 11;

export function drawFace(ctx: Ctx): void {
  const view = ctx.pose.view;
  if (view === 'back') return;
  const p = headPen(ctx).as(MAT.eye);
  const { eye, skin, mouth } = ctx.pal;
  const state = ctx.pose.eyes;
  const lash = mix(eye.pupil, skin.outline, 0.3);
  const eyesAt = view === 'side' ? [SIDE_EYE_X] : [EYE_L, EYE_R];
  const y = EYE_Y;
  for (const ex of eyesAt) {
    // Big 2×3 chibi eyes: lash line, shine + pupil, iris.
    switch (state) {
      case 'closed':
        p.px(ex, y + 1, lash).px(ex + 1, y + 1, lash);
        p.px(view === 'side' ? ex + 1 : ex, y + 2, mix(lash, skin.shadow, 0.5));
        break;
      case 'happy':
        p.px(ex, y + 1, lash).px(ex + 1, y + 1, lash);
        p.px(ex - 1, y + 2, lash).px(ex + 2, y + 2, lash);
        break;
      case 'down':
        p.px(ex, y, skin.shadow, MAT.skin).px(ex + 1, y, skin.shadow, MAT.skin);
        p.px(ex, y + 1, lash).px(ex + 1, y + 1, lash);
        p.px(ex, y + 2, eye.pupil).px(ex + 1, y + 2, eye.iris);
        break;
      case 'up':
        p.px(ex, y, lash).px(ex + 1, y, lash);
        p.px(ex, y + 1, eye.pupil).px(ex + 1, y + 1, eye.shine);
        p.px(ex, y + 2, skin.shadow, MAT.skin).px(ex + 1, y + 2, eye.iris);
        break;
      default:
        p.px(ex, y, lash).px(ex + 1, y, lash);
        p.px(ex, y + 1, eye.shine).px(ex + 1, y + 1, eye.pupil);
        p.px(ex, y + 2, eye.iris).px(ex + 1, y + 2, eye.iris);
    }
  }
  // Blush (translucent, keeps the skin material).
  const blush = withAlpha(skin.blush, 185);
  const blushAt = view === 'side' ? [3, 4] : [2, 3, 10, 11];
  for (const bx of blushAt) ctx.layer.set(ctx.a.headX + bx, ctx.a.headY + BLUSH_Y, blush, MAT.skin);
  // Mouth.
  const m = p.as(MAT.mouth);
  const ms = ctx.pose.mouth;
  const my = MOUTH_Y;
  if (view === 'side') {
    if (ms === 'open') m.px(1, my, mouth.inside).px(2, my, mouth.tongue);
    else if (ms === 'wide') m.px(1, my, mouth.inside).px(2, my, mouth.inside).px(2, my + 1, mouth.tongue);
    else m.px(1, my, mouth.line);
    return;
  }
  switch (ms) {
    case 'open':
      m.px(6, my, mouth.inside).px(7, my, mouth.inside).px(6, my + 1, mouth.tongue).px(7, my + 1, mouth.tongue);
      break;
    case 'wide':
      m.px(5, my, mouth.inside).px(6, my, mouth.inside).px(7, my, mouth.inside).px(8, my, mouth.inside);
      m.px(6, my + 1, mouth.tongue).px(7, my + 1, mouth.tongue);
      break;
    case 'smile':
      m.px(5, my - 1, mouth.line).px(6, my, mouth.line).px(7, my, mouth.line).px(8, my - 1, mouth.line);
      break;
    default:
      m.px(6, my, mouth.line).px(7, my, mouth.line);
  }
}

/**
 * Hair casts a soft shadow on the skin directly below it (forehead under the fringe, nape under the hair).
 * Runs after the hair is painted.
 */
export function castHairShadow(ctx: Ctx): void {
  const { layer } = ctx;
  const s = ctx.pal.skin;
  const x0 = ctx.a.headX - 2;
  const y0 = ctx.a.headY - 1;
  for (let y = y0 + 1; y < y0 + 16; y++)
    for (let x = x0; x < x0 + 18; x++) {
      if (layer.matAt(x, y) !== MAT.skin || layer.matAt(x, y - 1) !== MAT.hair) continue;
      const c = layer.colorAt(x, y);
      if (c[0] === s.base[0] && c[1] === s.base[1] && c[2] === s.base[2]) layer.set(x, y, s.shadow, MAT.skin);
      else if (c[0] === s.highlight[0] && c[1] === s.highlight[1] && c[2] === s.highlight[2]) layer.set(x, y, s.base, MAT.skin);
    }
}
