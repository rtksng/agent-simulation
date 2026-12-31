/**
 * Face and head details: facial hair, glasses and accessories (every FACIAL_HAIR, GLASSES and ACCESSORIES value),
 * for front, back and profile views. Head-local coordinates unless noted.
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import { mix, type RGBA } from '../pixel';
import type { Ramp } from '../palettes';
import { type Legend, MAT, type Mat, Pen } from './layer';
import { EYE_L, EYE_R, EYE_Y, MOUTH_Y, SIDE_EAR_X, SIDE_EYE_X, headPen } from './head';
import type { Ctx } from './types';

type HairStyle = AppearanceDescriptor['hairStyle'];

function rampLegend(r: Ramp, m: Mat, extra: Record<string, readonly [RGBA, Mat]> = {}): Legend {
  return {
    o: [r.outline, m],
    d: [r.deep, m],
    s: [r.shadow, m],
    b: [r.base, m],
    h: [r.highlight, m],
    w: [r.light, m],
    ...extra,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Facial hair
// ---------------------------------------------------------------------------------------------------------------

export function drawFacialHair(ctx: Ctx): void {
  const style = ctx.d.facialHair;
  const view = ctx.pose.view;
  if (style === 'none' || view === 'back') return;
  const p = headPen(ctx).as(MAT.hair);
  const { hair, skin } = ctx.pal;
  const open = ctx.pose.mouth === 'open' || ctx.pose.mouth === 'wide';
  // Stubble is a soft shadow on the jaw, not a pattern: skin shadow nudged toward the hair colour.
  const stub = mix(skin.shadow, hair.shadow, 0.3);
  const stubLight = mix(skin.base, hair.shadow, 0.2);
  const my = MOUTH_Y;
  if (view === 'side') {
    switch (style) {
      case 'stubble':
        for (const [x, y] of [[3, 11], [5, 11], [7, 11], [4, 12], [6, 12], [8, 12], [6, 10]] as const) p.px(x, y, stub, MAT.skin);
        for (const [x, y] of [[2, 12], [4, 11], [6, 11], [5, 12], [7, 12]] as const) p.px(x, y, stubLight, MAT.skin);
        break;
      case 'mustache':
        p.px(0, my - 1, hair.base).px(1, my - 1, hair.highlight).px(2, my - 1, hair.shadow).px(0, my, hair.shadow);
        break;
      case 'beard':
        p.vspan(6, 8, 10, hair.shadow).vspan(7, 8, 10, hair.deep);
        p.hspan(my - 1, 0, 2, hair.base).px(1, my - 1, hair.highlight);
        p.hspan(my, 2, 8, hair.base).px(3, my, hair.highlight);
        p.hspan(my + 1, 2, 9, hair.shadow).px(3, my + 1, hair.base).px(4, my + 1, hair.base);
        p.hspan(my + 2, 2, 6, hair.deep);
        p.px(1, my, open ? ctx.pal.mouth.inside : ctx.pal.mouth.line, MAT.mouth);
        break;
      case 'goatee':
        p.px(0, my - 1, hair.base).px(1, my - 1, hair.shadow);
        p.px(2, my + 1, hair.base).px(3, my + 1, hair.shadow).px(2, my + 2, hair.shadow);
        break;
    }
    return;
  }
  switch (style) {
    case 'stubble':
      // Jaw line and chin only; sparse, two soft tones.
      for (const [x, y] of [[1, 10], [12, 10], [2, 11], [11, 11], [4, 12], [6, 12], [8, 12], [10, 12], [3, 11], [10, 11]] as const)
        p.px(x, y, stub, MAT.skin);
      for (const [x, y] of [[3, 12], [5, 12], [7, 12], [9, 12], [1, 11], [12, 11], [5, 11], [8, 11]] as const) p.px(x, y, stubLight, MAT.skin);
      break;
    case 'mustache':
      p.px(4, my, hair.shadow).px(5, my - 1, hair.base).px(6, my - 1, hair.highlight).px(7, my - 1, hair.base).px(8, my - 1, hair.base);
      p.px(9, my, hair.shadow).px(5, my, hair.shadow).px(8, my, hair.deep);
      break;
    case 'beard': {
      p.vspan(0, 8, 10, hair.base).vspan(13, 8, 10, hair.shadow).px(0, 8, hair.shadow);
      p.hspan(my, 0, 4, hair.base).hspan(my, 9, 13, hair.base).px(13, my, hair.shadow).px(1, my, hair.highlight);
      p.px(5, my - 1, hair.base).px(6, my - 1, hair.highlight).px(7, my - 1, hair.base).px(8, my - 1, hair.base);
      p.px(5, my, hair.shadow).px(8, my, hair.shadow);
      p.hspan(my + 1, 1, 12, hair.base).px(12, my + 1, hair.shadow).px(2, my + 1, hair.highlight);
      p.hspan(my + 2, 3, 10, hair.shadow).px(4, my + 2, hair.base).px(5, my + 2, hair.base);
      if (open) p.px(6, my + 1, ctx.pal.mouth.tongue, MAT.mouth).px(7, my + 1, ctx.pal.mouth.tongue, MAT.mouth);
      else p.px(6, my + 1, hair.highlight).px(7, my + 1, hair.base);
      break;
    }
    case 'goatee':
      p.px(5, my - 1, hair.shadow).px(6, my - 1, hair.base).px(7, my - 1, hair.base).px(8, my - 1, hair.shadow);
      p.px(5, my + 1, hair.base).px(6, my + 1, hair.highlight).px(7, my + 1, hair.base).px(8, my + 1, hair.shadow);
      p.px(6, my + 2, hair.shadow).px(7, my + 2, hair.deep);
      break;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Glasses
// ---------------------------------------------------------------------------------------------------------------

/** Eyes span rows EYE_Y..EYE_Y+2; frames sit one row above and below. */
export function drawGlasses(ctx: Ctx): void {
  const g = ctx.d.glasses;
  const view = ctx.pose.view;
  if (g === 'none' || view === 'back') return;
  const p = headPen(ctx).as(MAT.glasses);
  const { frame, lens, shade, glint } = ctx.pal.glasses;
  const tint = (x: number, y: number): void => {
    ctx.layer.set(ctx.a.headX + x, ctx.a.headY + y, lens, MAT.glasses);
  };
  const top = EYE_Y - 1;
  const bottom = EYE_Y + 3;
  const lens3 = (ex: number): void => {
    if (g === 'round') {
      p.px(ex, top, frame).px(ex + 1, top, frame).px(ex, bottom, frame).px(ex + 1, bottom, frame);
      p.vspan(ex - 1, top + 1, bottom - 1, frame).vspan(ex + 2, top + 1, bottom - 1, frame);
      tint(ex + 1, EYE_Y + 2);
    } else if (g === 'square') {
      p.hspan(top, ex - 1, ex + 2, frame).hspan(bottom, ex - 1, ex + 2, frame);
      p.vspan(ex - 1, top + 1, bottom - 1, frame).vspan(ex + 2, top + 1, bottom - 1, frame);
      tint(ex + 1, EYE_Y + 2);
    } else {
      p.hspan(top, ex - 1, ex + 2, frame);
      p.hspan(EYE_Y, ex - 1, ex + 2, shade).hspan(EYE_Y + 1, ex - 1, ex + 2, shade).hspan(EYE_Y + 2, ex, ex + 1, shade);
      p.px(ex - 1, EYE_Y + 2, frame).px(ex + 2, EYE_Y + 2, frame);
      p.px(ex, EYE_Y, glint).px(ex, EYE_Y + 1, mix(shade, glint, 0.4));
    }
  };
  if (view === 'side') {
    const ex = SIDE_EYE_X;
    lens3(ex);
    // Temple arm back to the ear.
    p.hspan(EYE_Y + 1, ex + 3, SIDE_EAR_X - 1, frame);
    return;
  }
  lens3(EYE_L);
  lens3(EYE_R);
  // Bridge and temples.
  p.px(EYE_L + 3, EYE_Y + 1, frame).px(EYE_R - 2, EYE_Y + 1, frame);
  p.px(EYE_L - 2, EYE_Y + 1, frame).px(EYE_R + 3, EYE_Y + 1, frame);
}

// ---------------------------------------------------------------------------------------------------------------
// Accessories
// ---------------------------------------------------------------------------------------------------------------

/** Top row (head-local y) of the hair at the crown, so hats and bands sit on the hair. */
function crownY(style: HairStyle): number {
  switch (style) {
    case 'afro':
      return -4;
    case 'curly':
      return -2;
    case 'spiky':
      return -2;
    case 'buzz':
    case 'bald':
      return 0;
    default:
      return -1;
  }
}

/** Row where a cap / beanie crown starts: on top of an afro, snug on everything else. */
function hatTop(style: HairStyle): number {
  if (style === 'afro') return -4;
  if (style === 'curly') return -2;
  return -1;
}

/** Erase hair that would poke through the top of a hat (spikes, buns, curls above the crown). */
function tuckHair(ctx: Ctx, top: number): void {
  const { layer, a } = ctx;
  for (let y = a.headY - 8; y <= a.headY + top; y++)
    for (let x = a.headX - 5; x <= a.headX + 18; x++) if (layer.matAt(x, y) === MAT.hair) layer.erase(x, y);
}

/** Half-width of the hair silhouette at the ear line (for headphone cups). */
function hairHalfWidth(style: HairStyle): number {
  switch (style) {
    case 'afro':
      return 11;
    case 'curly':
      return 10;
    case 'bob':
    case 'wavy':
    case 'long':
      return 9;
    default:
      return 8;
  }
}

/** Accessories worn on the character's LEFT side (bow, flower) are hidden behind the head in a right-facing profile. */
function farSide(ctx: Ctx): boolean {
  return ctx.pose.view === 'side' && ctx.pose.mirrored;
}

/** Painted before the hair: items partly hidden by it (far-side bow / flower in profile). */
export function drawAccessoryUnderHair(ctx: Ctx): void {
  const acc = ctx.d.accessory;
  if (!farSide(ctx)) return;
  const p = headPen(ctx).as(MAT.accessory);
  const r = ctx.pal.accessory;
  if (acc === 'bow') p.art(7, crownY(ctx.d.hairStyle) - 2, ['ds.sd', '.ddd.'], rampLegend(r, MAT.accessory));
  if (acc === 'flower') p.art(10, crownY(ctx.d.hairStyle) - 1, ['.s.', 'sbs'], rampLegend(r, MAT.accessory));
}

export function drawHeadAccessory(ctx: Ctx): void {
  const acc = ctx.d.accessory;
  if (acc === 'none' || acc === 'scarf') return;
  const view = ctx.pose.view;
  const p = headPen(ctx).as(MAT.accessory);
  const r = ctx.pal.accessory;
  const style = ctx.d.hairStyle;
  const cy = crownY(style);
  const L = rampLegend(r, MAT.accessory, {
    g: [ctx.pal.gold.base, MAT.accessory],
    G: [ctx.pal.gold.highlight, MAT.accessory],
    m: [mix(r.shadow, [40, 40, 50, 255], 0.5), MAT.accessory],
  });
  switch (acc) {
    case 'headphones': {
      const half = hairHalfWidth(style);
      const cxL = 6 - half + 1;
      const cxR = 7 + half - 1;
      if (view === 'side') {
        // Band seen edge-on: lies along the crown, then drops down the side of the head to the cup.
        const bx = SIDE_EAR_X + 1;
        p.hspan(cy - 1, bx - 2, bx + 1, r.highlight).px(bx + 2, cy, r.base);
        for (let y = cy; y <= 4; y++) p.px(bx, y, y <= cy + 1 ? r.highlight : r.base).px(bx + 1, y, r.shadow);
        p.art(SIDE_EAR_X - 1, 5, ['.hbb.', 'hbbbs', 'bbbbs', 'sbbsd', '.ddd.'], L);
        return;
      }
      // Arc over the top of the hair.
      for (let x = cxL; x <= cxR; x++) {
        const t = (x - 6.5) / (cxR - 6.5 + 0.01);
        const y = Math.round(cy - 1 + Math.max(0, Math.abs(t) * Math.abs(t) * (6 - cy)));
        p.px(x, y, Math.abs(t) < 0.45 ? r.highlight : r.base).px(x, y + 1, r.shadow);
      }
      const cup = ['.hb.', 'hbbs', 'bbbs', 'sbbd', '.dd.'];
      const cupR = ['.bs.', 'bbsd', 'bbsd', 'sbsd', '.dd.'];
      p.art(cxL - 2, 5, view === 'back' ? cupR : cup, L);
      p.art(cxR - 1, 5, view === 'back' ? cup : cupR, L);
      return;
    }
    case 'cap': {
      const top = hatTop(style);
      if (view === 'side') {
        p.art(-1, top - 1, [
          '....bhhhbbbs...',
          '..bhhbbbbbbbss.',
          '.bhbbbbbbbbbbs.',
          'bbbbbbbbbbbbbbs',
          'ssssssssssssssd',
        ], L);
        p.art(-5, top + 3, ['ssssss', '.dddd.'], L);
        tuckHair(ctx, top);
        return;
      }
      p.art(-1, top - 1, [
        '.....bhhbs......',
        '...bhwhbbbbbs...',
        '..bhhbbbbbbbbs..',
        '.bhbbbbbbbbbbbs.',
        'bbbbbbbbbbbbbbbs',
      ], L);
      if (view === 'front') {
        p.art(-2, top + 4, ['.hbbbbbbbbbbbbbs.', 'sddddddddddddddds'], L);
      } else {
        p.art(-1, top + 4, ['sssssmmmmsssssss'], L);
      }
      tuckHair(ctx, top);
      return;
    }
    case 'beanie': {
      const top = hatTop(style);
      const dome = [
        '....bhhhbbbs....',
        '..bhwhhbbbbbbs..',
        '.bhhbbbbbbbbbbs.',
        'bhbbbbbbbbbbbbbs',
        'bbbbbbbbbbbbbbss',
      ];
      const cuff = ['hshshshshshshshs', 'sdsdsdsdsdsdsdsd'];
      if (view === 'side') {
        p.art(-1, top - 1, dome, L);
        p.art(-1, top + 4, cuff, L);
        tuckHair(ctx, top);
        p.art(9, top - 3, ['.ww.', 'whhw', '.hh.'], L);
        return;
      }
      p.art(-1, top - 1, dome, L);
      p.art(-1, top + 4, cuff, L);
      tuckHair(ctx, top);
      p.art(5, top - 4, ['.ww.', 'whhw', 'whhs', '.ss.'], L);
      return;
    }
    case 'earrings': {
      const ear = (x: number): void => {
        p.px(x, 9, ctx.pal.gold.highlight).px(x, 10, r.base).px(x, 11, r.shadow);
      };
      if (view === 'side') ear(SIDE_EAR_X);
      else {
        const half = Math.min(hairHalfWidth(style), 9);
        const lx = half >= 9 ? -2 : -1;
        ear(lx);
        ear(13 - lx);
      }
      return;
    }
    case 'bow': {
      const bow = ['hb.bh', 'bsdsb', 'sd.ds'];
      if (view === 'side') {
        if (!farSide(ctx)) p.art(7, cy - 1, bow, L);
        return;
      }
      p.art(view === 'front' ? 9 : 0, cy - 1, bow, L);
      return;
    }
    case 'headband': {
      if (view === 'side') {
        const arc: readonly (readonly [number, number])[] = [[1, 2], [2, 1], [3, 1], [4, 1], [5, 1], [6, 2], [7, 2], [8, 3], [9, 4], [10, 5]];
        for (const [x, y] of arc) p.px(x, cy + y, x <= 4 ? r.highlight : r.base).px(x, cy + y + 1, r.shadow);
        return;
      }
      for (let x = -1; x <= 14; x++) {
        const t = Math.abs(x - 6.5) / 7.5;
        const y = Math.round(cy + 1 + t * t * 3);
        p.px(x, y, view === 'front' && t < 0.5 ? r.highlight : r.base).px(x, y + 1, r.shadow);
      }
      return;
    }
    case 'flower': {
      const flower = ['.bh.', 'bgGh', 'sggb', '.sb.'];
      if (view === 'side') {
        if (!farSide(ctx)) p.art(SIDE_EAR_X, cy + 2, flower, L);
        return;
      }
      p.art(view === 'front' ? 11 : -1, cy + 2, flower, L);
      return;
    }
  }
}

/** Scarf: wraps the neck between the head and the torso (body coordinates). */
export function drawScarf(ctx: Ctx): void {
  if (ctx.d.accessory !== 'scarf') return;
  const r = ctx.pal.accessory;
  const view = ctx.pose.view;
  const p = new Pen(ctx.layer, 0, ctx.a.shoulderY, MAT.accessory);
  const L = rampLegend(r, MAT.accessory);
  if (view === 'side') {
    p.art(12, -1, ['hbbbbbbs', 'bsbsbsbd', '.....bsd', '.....hs.', '.....bs.', '.....ww.'], L);
    return;
  }
  if (view === 'back') {
    p.art(11, -1, ['hbbbbbbbbs', 'sbsbsbsbsd'], L);
    return;
  }
  p.art(11, -1, ['hbbbbbbbbs', 'bsbsbsbsbd', '......hbs.', '......bss.', '......hbs.', '......w.w.'], L);
}

