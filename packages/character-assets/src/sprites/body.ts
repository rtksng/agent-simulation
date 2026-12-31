/**
 * Body painters: ground shadow, legs + bottoms + shoes, torso garments (every TOP_STYLES value in front, back and
 * profile views) and posable arms with sleeves and hands.
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import type { RGBA } from '../pixel';
import type { Ramp } from '../palettes';
import { type ArtBlock, type Legend, MAT, type Mat, Pen, block } from './layer';
import { type ArmPose, type Ctx, MIRROR, type View } from './types';

type TopStyle = AppearanceDescriptor['topStyle'];
type Tone = keyof Ramp;

const TONE_OF: Readonly<Record<string, Tone>> = { o: 'outline', d: 'deep', s: 'shadow', b: 'base', h: 'highlight', w: 'light' };

/** Legend mapping garment-mask characters to colours: lowercase = top, uppercase = inner shirt, k/K = skin. */
function garmentLegend(ctx: Ctx): Legend {
  const { top, inner, skin } = ctx.pal;
  const legend: Record<string, readonly [RGBA, Mat]> = {};
  for (const [ch, tone] of Object.entries(TONE_OF)) {
    legend[ch] = [top[tone], MAT.top];
    legend[ch.toUpperCase()] = [inner[tone], MAT.inner];
  }
  legend.k = [skin.shadow, MAT.skin];
  legend.K = [skin.base, MAT.skin];
  return legend;
}

interface TopArt {
  readonly front: ArtBlock;
  readonly back: ArtBlock;
  readonly side: ArtBlock;
  readonly sleeve: 'short' | 'long';
  readonly sleeveMat: 'top' | 'inner';
  readonly puff: boolean;
  readonly cuff: 'none' | 'dark' | 'light';
}

// Garment masks. Block x = absolute frame column, y = rows below the shoulder line.
// Front/back masks cover the 8-px torso (x 12..19); profile masks cover x 13..18 (chest on the left).
const TOPS: Readonly<Record<TopStyle, TopArt>> = {
  tshirt: {
    front: block(12, 0, `
      hbbkkbbs
      hbbbbbbs
      hbbbbbbs
      hbbbbbss
      sssssssd`),
    back: block(12, 0, `
      hbbbbbbs
      hbbbbbbs
      hbbbbbbs
      hbbbbbss
      sssssssd`),
    side: block(13, 0, `
      hbbbbs
      hbbbbs
      hbbbbs
      hbbbss
      ssssdd`),
    sleeve: 'short',
    sleeveMat: 'top',
    puff: false,
    cuff: 'none',
  },
  hoodie: {
    front: block(12, 0, `
      sddkkdds
      hbwbbwbs
      hbwbbwbs
      hbsssssd
      dsdsdsdd`),
    back: block(12, 0, `
      hdddddds
      hbddddbs
      hbbddbbs
      hbbbbbbs
      dsdsdsdd`),
    side: block(13, 0, `
      hbbbsdd
      hbbbbsd
      hbbbbs.
      hbbbbs.
      dsdsdd.`),
    sleeve: 'long',
    sleeveMat: 'top',
    puff: false,
    cuff: 'dark',
  },
  shirt: {
    front: block(12, 0, `
      hwwkkwws
      hbbwbbbs
      hbbsbbbs
      hbbwbbbs
      ssssssdd`),
    back: block(12, 0, `
      hwwwwwws
      hbbbbbbs
      hbbbbbbs
      hbbbbbss
      ssssssdd`),
    side: block(13, 0, `
      wwbbbs
      wbbbbs
      hbbbbs
      wbbbss
      ssssdd`),
    sleeve: 'long',
    sleeveMat: 'top',
    puff: false,
    cuff: 'light',
  },
  sweater: {
    front: block(12, 0, `
      hbsddsbs
      hbbbbbbs
      hbsbbsbs
      hbbbbbbs
      dsdsdsdd`),
    back: block(12, 0, `
      hsddddss
      hbbbbbbs
      hbbbbbbs
      hbbbbbbs
      dsdsdsdd`),
    side: block(13, 0, `
      sdbbbs
      hbbbbs
      hbbbbs
      hbbbbs
      dsdsdd`),
    sleeve: 'long',
    sleeveMat: 'top',
    puff: false,
    cuff: 'dark',
  },
  jacket: {
    front: block(12, 0, `
      hbHkkHbs
      hbsBBsbs
      hbsBBsbs
      hbsBBsbs
      hbsBBsbs
      sd....ds`),
    back: block(12, 0, `
      hbbbbbbs
      hbbbbbbs
      hbbbsbbs
      hbbbsbbs
      hbbbsbbs
      ssssssdd`),
    side: block(13, 0, `
      Hhbbbs
      Bhbbbs
      Bhbbbs
      Bhbbbs
      Bsbbbs
      .sssdd`),
    sleeve: 'long',
    sleeveMat: 'top',
    puff: false,
    cuff: 'dark',
  },
  dress: {
    front: block(11, 0, `
      .hbbkkbbs.
      .hbbbbbbs.
      .hbbbbbbs.
      .sdddddds.
      .hbbbbbbs.
      hbbbbbbbbs
      hbbsbbsbbs
      sdssdssdsd`),
    back: block(11, 0, `
      .hbbbbbbs.
      .hbbbbbbs.
      .hbbbbbbs.
      .sddwwdds.
      .hbbbbbbs.
      hbbbbbbbbs
      hbbsbbsbbs
      sdssdssdsd`),
    side: block(12, 0, `
      .hbbbbs.
      .hbbbbs.
      .hbbbbs.
      .sdddds.
      .hbbbbs.
      hbbbbbbs
      hbbbsbbs
      sdssdsdd`),
    sleeve: 'short',
    sleeveMat: 'top',
    puff: true,
    cuff: 'none',
  },
  blouse: {
    front: block(12, 0, `
      hwwkkwws
      hbwddwbs
      hbbbbbbs
      hbbbbbbs
      ssssssdd`),
    back: block(12, 0, `
      hwwwwwws
      hbbbbbbs
      hbbbbbbs
      hbbbbbss
      ssssssdd`),
    side: block(13, 0, `
      wwbbbs
      wbbbbs
      hbbbbs
      hbbbss
      ssssdd`),
    sleeve: 'short',
    sleeveMat: 'top',
    puff: true,
    cuff: 'none',
  },
  vest: {
    front: block(12, 0, `
      hbHkkHbs
      hbsBBsbs
      hbbsbbbs
      hbbwbbbs
      sssssssd`),
    back: block(12, 0, `
      hbbbbbbs
      hbbbbbbs
      hsssssss
      hbbbbbbs
      sssssssd`),
    side: block(13, 0, `
      Hbbbbs
      Bbbbbs
      hbbbbs
      wbbbbs
      ssssdd`),
    sleeve: 'long',
    sleeveMat: 'inner',
    puff: false,
    cuff: 'none',
  },
};

export function topArt(style: TopStyle): TopArt {
  return TOPS[style];
}

/** Soft elliptical ground shadow (drawn on the frame, under the outlined figure). */
export function drawGroundShadow(buf: import('../pixel').PixelBuffer, lift: number, view: View): void {
  const shrink = Math.min(2, Math.abs(lift) * 0.75);
  const rx = (view === 'side' ? 6 : 6.6) - shrink;
  const alpha = Math.round(78 - Math.abs(lift) * 10);
  buf.ellipse(16, 29.7, rx, 1.9 - shrink * 0.2, [28, 18, 38, alpha]);
}

// ---------------------------------------------------------------------------------------------------------------
// Torso
// ---------------------------------------------------------------------------------------------------------------

export function drawTorso(ctx: Ctx): void {
  const art = TOPS[ctx.d.topStyle];
  const view = ctx.pose.view;
  const art2 = view === 'front' ? art.front : view === 'back' ? art.back : art.side;
  const pen = new Pen(ctx.layer, 0, ctx.a.shoulderY, MAT.top);
  pen.art(art2.x, art2.y, art2.rows, garmentLegend(ctx));
}

// ---------------------------------------------------------------------------------------------------------------
// Legs, bottoms, shoes
// ---------------------------------------------------------------------------------------------------------------

interface LegMaterial {
  ramp: Ramp;
  mat: Mat;
}

/** What covers a leg row `r` rows below the hip line. */
function legMaterial(ctx: Ctx, r: number): LegMaterial {
  const { d, pal } = ctx;
  const covered = { ramp: pal.bottom, mat: MAT.bottom } as LegMaterial;
  const bare = { ramp: pal.skin, mat: MAT.skin } as LegMaterial;
  if (d.topStyle === 'dress') return d.bottomStyle === 'pants' || d.bottomStyle === 'jeans' ? covered : bare;
  switch (d.bottomStyle) {
    case 'pants':
    case 'jeans':
      return covered;
    case 'shorts':
      return r <= 1 ? covered : bare;
    case 'skirt':
      return bare;
  }
}

function shoeRows(ctx: Ctx, pen: Pen, x0: number, footY: number, side: 0 | 1): void {
  const s = ctx.pal.shoe;
  const view = ctx.pose.view;
  const p = pen.as(MAT.shoe);
  if (view === 'side') {
    // Profile shoe pointing left: rounded toe cap, darker sole.
    p.px(x0, footY - 1, s.highlight).px(x0 + 1, footY - 1, s.base).px(x0 + 2, footY - 1, s.shadow);
    p.px(x0 - 1, footY, s.base).px(x0, footY, s.base).px(x0 + 1, footY, s.shadow).px(x0 + 2, footY, s.deep);
    return;
  }
  if (view === 'back') {
    p.px(x0, footY - 1, s.base).px(x0 + 1, footY - 1, s.base).px(x0 + 2, footY - 1, s.shadow);
    p.px(x0, footY, s.shadow).px(x0 + 1, footY, s.shadow).px(x0 + 2, footY, s.deep);
    return;
  }
  // Front: toes turned slightly outward.
  if (side === 0) {
    p.px(x0, footY - 1, s.highlight).px(x0 + 1, footY - 1, s.base).px(x0 + 2, footY - 1, s.shadow);
    p.px(x0 - 1, footY, s.base).px(x0, footY, s.shadow).px(x0 + 1, footY, s.shadow).px(x0 + 2, footY, s.deep);
  } else {
    p.px(x0, footY - 1, s.base).px(x0 + 1, footY - 1, s.base).px(x0 + 2, footY - 1, s.shadow);
    p.px(x0, footY, s.shadow).px(x0 + 1, footY, s.shadow).px(x0 + 2, footY, s.deep).px(x0 + 3, footY, s.deep);
  }
}

/** Draw hips, legs and shoes (and the skirt for bottomStyle 'skirt'). */
export function drawLegs(ctx: Ctx): void {
  const { pose, a } = ctx;
  if (pose.sit) {
    drawSeatedLegs(ctx);
    return;
  }
  const pen = new Pen(ctx.layer, 0, 0, MAT.bottom);
  if (pose.view === 'side') {
    for (const i of [1, 0] as const) {
      const lp = pose.legs[i];
      const far = i === 1;
      const footY = a.groundY - lp.lift;
      const top = a.hipY + 1;
      const bottom = footY - 2;
      const hipX = 14;
      const footX = 14 + lp.dx;
      for (let y = top; y <= bottom; y++) {
        const t = bottom === top ? 1 : (y - top + 1) / (bottom - top + 1);
        const x = Math.round(hipX + (footX - hipX) * t);
        const m = legMaterial(ctx, y - a.hipY);
        const r = m.ramp;
        const tones = far ? [r.shadow, r.shadow, r.deep] : [r.highlight, r.base, r.shadow];
        for (let k = 0; k < 3; k++) pen.px(x + k, y, tones[k], m.mat);
      }
      shoeRows(ctx, pen, footX, footY, far ? 1 : 0);
      if (far) dimLastShoe(ctx, footX, footY);
    }
    drawHips(ctx);
    return;
  }
  for (const side of [0, 1] as const) {
    const lp = pose.legs[side];
    const x0 = (side === 0 ? 12 : 17) + lp.dx;
    const footY = a.groundY - lp.lift;
    for (let y = a.hipY + 1; y <= footY - 2; y++) {
      const m = legMaterial(ctx, y - a.hipY);
      const r = m.ramp;
      const isJeans = ctx.d.bottomStyle === 'jeans' && m.mat === MAT.bottom;
      const cuff = isJeans && y === footY - 2;
      const tones = cuff
        ? [r.highlight, r.highlight, r.base]
        : side === 0
          ? [isJeans ? r.highlight : r.base, r.base, r.shadow]
          : [r.base, r.base, isJeans ? r.highlight : r.shadow];
      for (let k = 0; k < 3; k++) pen.px(x0 + k, y, tones[k], m.mat);
    }
    shoeRows(ctx, pen, x0, footY, side);
  }
  drawHips(ctx);
}

function dimLastShoe(ctx: Ctx, footX: number, footY: number): void {
  // Far shoe: darken so the near leg reads in front.
  const s = ctx.pal.shoe;
  const pen = new Pen(ctx.layer, 0, 0, MAT.shoe);
  pen.px(footX, footY - 1, s.shadow).px(footX + 1, footY - 1, s.shadow);
  pen.px(footX - 1, footY, s.shadow).px(footX, footY, s.deep);
}

/** Hip / waistband row, crotch, and skirts. */
function drawHips(ctx: Ctx): void {
  const { d, pal, a, pose } = ctx;
  const pen = new Pen(ctx.layer, 0, a.hipY, MAT.bottom);
  const b = pal.bottom;
  const side = pose.view === 'side';
  if (d.topStyle === 'dress') return; // the dress paints its own skirt
  if (d.bottomStyle === 'skirt') {
    if (side) {
      pen.art(12, 0, ['.hbbbbs.', 'hbbsbbbs', 'sdssdsdd'], bottomLegend(b));
    } else {
      pen.art(11, 0, ['.hbbbbbbs.', 'hbbsbbsbbs', 'sdssdssdsd'], bottomLegend(b));
    }
    return;
  }
  if (side) {
    pen.art(13, 0, ['hbbbbs'], bottomLegend(b));
    return;
  }
  const jeans = d.bottomStyle === 'jeans';
  pen.art(12, 0, [jeans ? 'hbbwwbbs' : 'hbbbbbbs', '...ss...'], bottomLegend(b));
}

function bottomLegend(r: Ramp): Legend {
  const legend: Record<string, readonly [RGBA, Mat]> = {};
  for (const [ch, tone] of Object.entries(TONE_OF)) legend[ch] = [r[tone], MAT.bottom];
  return legend;
}

function drawSeatedLegs(ctx: Ctx): void {
  const { d, pal, a, pose } = ctx;
  const pen = new Pen(ctx.layer, 0, 0, MAT.bottom);
  const knee = legMaterial(ctx, 1);
  const thigh = d.topStyle === 'dress' || d.bottomStyle === 'skirt' ? { ramp: d.topStyle === 'dress' ? pal.top : pal.bottom, mat: d.topStyle === 'dress' ? MAT.top : MAT.bottom } : legMaterial(ctx, 0);
  const g = a.groundY;
  if (pose.view === 'side') {
    // Thigh forward along the seat, shin straight down to the floor, foot flat.
    const t = thigh.ramp;
    for (let x = 10; x <= 17; x++) {
      pen.px(x, a.hipY, x === 10 ? t.base : t.highlight, thigh.mat);
      pen.px(x, a.hipY + 1, x >= 16 ? t.shadow : t.base, thigh.mat);
    }
    const k = knee.ramp;
    for (let y = a.hipY + 2; y <= g - 2; y++) {
      pen.px(10, y, k.base, knee.mat).px(11, y, k.base, knee.mat).px(12, y, k.shadow, knee.mat);
    }
    shoeRows(ctx, pen, 10, g, 0);
    return;
  }
  if (pose.view === 'back') {
    // Seat seen from behind; the heels peek out below it, planted on the floor.
    const t = thigh.ramp;
    pen.hspan(a.hipY, 12, 19, t.base, thigh.mat).px(19, a.hipY, t.shadow, thigh.mat);
    for (let y = a.hipY + 1; y <= g - 2; y++) pen.hspan(y, 12, 19, t.shadow, thigh.mat);
    shoeRows(ctx, pen, 12, g, 0);
    shoeRows(ctx, pen, 17, g, 1);
    return;
  }
  // Front: knees toward the camera — wide lap with lit thigh tops, shins and shoes below.
  const t = thigh.ramp;
  pen.hspan(a.hipY, 11, 20, t.highlight, thigh.mat).px(20, a.hipY, t.base, thigh.mat);
  pen.px(15, a.hipY, t.base, thigh.mat).px(16, a.hipY, t.base, thigh.mat);
  for (let y = a.hipY + 1; y <= g - 2; y++) {
    const k = knee.ramp;
    pen.px(12, y, k.base, knee.mat).px(13, y, k.base, knee.mat).px(14, y, k.shadow, knee.mat);
    pen.px(17, y, k.base, knee.mat).px(18, y, k.base, knee.mat).px(19, y, k.shadow, knee.mat);
  }
  shoeRows(ctx, pen, 12, g, 0);
  shoeRows(ctx, pen, 17, g, 1);
}

/** Dress skirt over seated legs (front/back views keep the torso mask; this covers the lap). */
export function drawSeatedSkirt(ctx: Ctx): void {
  const { d, pal, a, pose } = ctx;
  if (!ctx.pose.sit) return;
  if (d.topStyle !== 'dress' && d.bottomStyle !== 'skirt') return;
  const r = d.topStyle === 'dress' ? pal.top : pal.bottom;
  const m = d.topStyle === 'dress' ? MAT.top : MAT.bottom;
  const pen = new Pen(ctx.layer, 0, a.hipY, m);
  const legend = Object.fromEntries(Object.entries(TONE_OF).map(([ch, tone]) => [ch, [r[tone], m] as const]));
  if (pose.view === 'side') pen.art(9, -1, ['...hbbbbbs', 'hbbbbbbbbs', 'sssdssssdd'], legend);
  else if (pose.view === 'front') pen.art(10, -1, ['.hbbbbbbbbs.', 'hbbsbbbbsbbs', 'sdssdssdssdd'], legend);
  else pen.art(11, -1, ['hbbbbbbbbs', 'sssdssdsss'], legend);
}

// ---------------------------------------------------------------------------------------------------------------
// Arms
// ---------------------------------------------------------------------------------------------------------------

type Pt = readonly [number, number];
export type ArmLayer = 'back' | 'body' | 'front';

interface ArmPath {
  readonly pts: readonly Pt[];
  readonly layer: ArmLayer;
}

/** Front/back geometry of the SCREEN-LEFT arm (x = left column of the 2-px arm). Mirror for the other arm. */
function frontArmPath(pose: ArmPose, sy: number, back: boolean): ArmPath {
  const S: Pt = [10, sy];
  switch (pose.kind) {
    case 'rest':
      if (pose.swing > 0) return { pts: [S, [10, sy + 2], [11, sy + 4]], layer: 'body' };
      if (pose.swing < 0) return { pts: [S, [10, sy + 2], [9, sy + 4]], layer: 'body' };
      return { pts: [S, [10, sy + 4]], layer: 'body' };
    case 'run':
      if (pose.swing > 0) return { pts: [S, [10, sy + 2], [12, sy + 3]], layer: back ? 'back' : 'body' };
      if (pose.swing < 0) return { pts: [S, [9, sy + 2], [8, sy + 3]], layer: 'body' };
      return { pts: [S, [10, sy + 2], [11, sy + 3]], layer: 'body' };
    case 'up':
      if (pose.amount >= 1) return { pts: [S, [8, sy - 2], [7, sy - 6]], layer: 'front' };
      return { pts: [S, [8, sy - 1], [7, sy - 3]], layer: 'front' };
    case 'chin':
      if (back) return { pts: [S, [10, sy + 3], [11, sy + 1]], layer: 'back' };
      return { pts: [S, [10, sy + 3], [12, sy + 1], [13, sy - 1]], layer: 'front' };
    case 'reach':
      // From behind, a forward reach lifts the arm away from the camera: it shortens and rises.
      if (back && pose.amount >= 1) return { pts: [S, [9, sy + 1], [9, sy + 2 + pose.dy]], layer: 'body' };
      if (back) return { pts: [S, [9, sy + 2], [10, sy + 3]], layer: 'body' };
      if (pose.amount >= 1) return { pts: [S, [11, sy + 2], [13, sy + 3 + pose.dy]], layer: 'body' };
      if (pose.amount > 0) return { pts: [S, [10, sy + 2], [12, sy + 3 + pose.dy]], layer: 'body' };
      return { pts: [S, [10, sy + 4]], layer: 'body' };
    case 'type':
      // From behind only the elbows show: a raised hand pushes the elbow outward.
      if (back && pose.dy < 0) return { pts: [S, [9, sy + 2], [10, sy + 3]], layer: 'back' };
      if (back) return { pts: [S, [10, sy + 2], [11, sy + 3]], layer: 'back' };
      return { pts: [S, [10, sy + 2], [12, sy + 3 + pose.dy]], layer: 'body' };
    case 'hold':
      if (back) return { pts: [S, [10, sy + 2], [11, sy + 3]], layer: 'back' };
      return { pts: [S, [10, sy + 2], [12, sy + 3 + pose.dy]], layer: 'body' };
    case 'gesture':
      if (pose.amount >= 1) return { pts: [S, [9, sy + 3], [7, sy + 1]], layer: 'body' };
      return { pts: [S, [9, sy + 3], [8, sy + 2]], layer: 'body' };
    case 'pen':
      if (back) return { pts: [S, [10, sy + 2], [11, sy + 3]], layer: 'back' };
      return { pts: [S, [11, sy + 2], [13 + pose.dx, sy + 1 + pose.dy]], layer: 'body' };
  }
}

/** Profile geometry of an arm (facing left; x = left column of the 2-px arm). */
function sideArmPath(pose: ArmPose, sy: number): ArmPath {
  const S: Pt = [15, sy];
  switch (pose.kind) {
    case 'rest':
      if (pose.swing > 0) return { pts: [S, [14, sy + 2], [13, sy + 4]], layer: 'body' };
      if (pose.swing < 0) return { pts: [S, [16, sy + 2], [17, sy + 4]], layer: 'body' };
      return { pts: [S, [15, sy + 4]], layer: 'body' };
    case 'run':
      if (pose.swing > 0) return { pts: [S, [14, sy + 2], [12, sy + 2]], layer: 'body' };
      if (pose.swing < 0) return { pts: [S, [17, sy + 2], [18, sy + 1]], layer: 'body' };
      return { pts: [S, [15, sy + 2], [13, sy + 3]], layer: 'body' };
    case 'up':
      if (pose.amount >= 1) return { pts: [S, [14, sy - 3], [13, sy - 6]], layer: 'front' };
      return { pts: [S, [14, sy - 2], [13, sy - 3]], layer: 'front' };
    case 'chin':
      return { pts: [S, [15, sy + 3], [13, sy]], layer: 'front' };
    case 'reach':
      if (pose.amount >= 1) return { pts: [S, [13, sy + 2 + pose.dy], [10, sy + 2 + pose.dy]], layer: 'body' };
      if (pose.amount > 0) return { pts: [S, [14, sy + 2], [12, sy + 3]], layer: 'body' };
      return { pts: [S, [15, sy + 4]], layer: 'body' };
    case 'type':
      return { pts: [S, [15, sy + 2], [12, sy + 3 + pose.dy]], layer: 'body' };
    case 'hold':
      return { pts: [S, [15, sy + 2], [12, sy + 2 + pose.dy]], layer: 'body' };
    case 'gesture':
      if (pose.amount >= 1) return { pts: [S, [15, sy + 3], [12, sy + 1]], layer: 'body' };
      return { pts: [S, [15, sy + 3], [13, sy + 2]], layer: 'body' };
    case 'pen':
      return { pts: [S, [15, sy + 2], [12 + pose.dx, sy + 2 + pose.dy]], layer: 'body' };
  }
}

interface ArmPixel {
  x: number;
  y: number;
  step: number;
  horizontal: boolean;
}

/** Expand a polyline into the ordered pixels of a 2-px thick arm. */
function rasterArm(pts: readonly Pt[]): { pixels: ArmPixel[]; steps: number } {
  const pixels: ArmPixel[] = [];
  const seen = new Set<string>();
  let step = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const horizontal = Math.abs(x1 - x0) > Math.abs(y1 - y0);
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const x = Math.round(x0 + ((x1 - x0) * k) / Math.max(1, n));
      const y = Math.round(y0 + ((y1 - y0) * k) / Math.max(1, n));
      const second: Pt = horizontal ? [x, y + 1] : [x + 1, y];
      for (const [px, py] of [[x, y], second] as const) {
        const key = `${px},${py}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pixels.push({ x: px, y: py, step, horizontal });
      }
      step++;
    }
  }
  return { pixels, steps: step };
}

export interface ArmDrawOptions {
  /** 0 = screen-left / near arm, 1 = screen-right / far arm. */
  readonly index: 0 | 1;
  readonly layer: ArmLayer;
}

/** Which painting pass an arm belongs to. */
export function armLayerOf(ctx: Ctx, index: 0 | 1): ArmLayer {
  const pose = ctx.pose.arms[index];
  const view = ctx.pose.view;
  if (view === 'side') {
    const path = sideArmPath(pose, ctx.a.shoulderY);
    if (index === 1) return 'back';
    return path.layer;
  }
  return frontArmPath(pose, ctx.a.shoulderY, view === 'back').layer;
}

/** Paint one arm (sleeve, forearm, hand) for the current view. */
export function drawArm(ctx: Ctx, index: 0 | 1): void {
  const { pose, a, d, pal } = ctx;
  const view = pose.view;
  const armPose = pose.arms[index];
  const path = view === 'side' ? sideArmPath(armPose, a.shoulderY) : frontArmPath(armPose, a.shoulderY, view === 'back');
  const { pixels, steps } = rasterArm(path.pts);
  const mirror = view !== 'side' && index === 1;
  const far = view === 'side' && index === 1;
  const art = TOPS[d.topStyle];
  const sleeveRamp = art.sleeveMat === 'inner' ? pal.inner : pal.top;
  const sleeveMat = art.sleeveMat === 'inner' ? MAT.inner : MAT.top;
  const sleeveSteps = art.sleeve === 'long' ? steps - 1 : Math.min(2, steps - 1);
  const set = new Set<string>();
  const placed = pixels.map((p) => ({ ...p, x: mirror ? MIRROR - p.x : p.x }));
  for (const p of placed) set.add(`${p.x},${p.y}`);
  const pen = new Pen(ctx.layer, 0, 0, MAT.skin);
  for (const p of placed) {
    const isSleeve = p.step < sleeveSteps;
    const ramp = isSleeve ? sleeveRamp : pal.skin;
    const mat = isSleeve ? sleeveMat : MAT.skin;
    const rightOpen = !set.has(`${p.x + 1},${p.y}`);
    const belowOpen = !set.has(`${p.x},${p.y + 1}`);
    let tone: Tone = 'base';
    if (p.horizontal ? belowOpen : rightOpen) tone = 'shadow';
    if (p.step === 0 && !set.has(`${p.x - 1},${p.y}`) && isSleeve) tone = 'highlight';
    if (isSleeve && p.step === sleeveSteps - 1 && art.sleeve === 'long' && art.cuff !== 'none') {
      tone = art.cuff === 'dark' ? (tone === 'shadow' ? 'deep' : 'shadow') : tone === 'shadow' ? 'base' : 'light';
    }
    if (far) tone = tone === 'highlight' || tone === 'base' ? 'shadow' : 'deep';
    pen.px(p.x, p.y, ramp[tone], mat);
  }
  // Puffy short sleeves: one extra pixel flaring outward at the shoulder.
  if (art.puff && view !== 'back' && !far) {
    const first = placed.filter((p) => p.step <= 1);
    if (first.length) {
      const outward = view === 'side' ? 0 : mirror ? 1 : -1;
      if (outward !== 0) {
        const edge = first.reduce((m, p) => (outward < 0 ? (p.x < m.x ? p : m) : p.x > m.x ? p : m));
        pen.px(edge.x + outward, edge.y + 1, sleeveRamp.shadow, sleeveMat);
      }
    }
  }
  // Contact shadow: garment pixels directly under / right of the arm get an occlusion tone so the arm reads.
  if (!far) {
    for (const p of placed) {
      for (const [nx, ny] of [
        [p.x + 1, p.y],
        [p.x, p.y + 1],
      ] as const) {
        if (set.has(`${nx},${ny}`)) continue;
        const m = ctx.layer.matAt(nx, ny);
        if (m === MAT.top) pen.px(nx, ny, pal.top.deep, MAT.top);
        else if (m === MAT.inner) pen.px(nx, ny, pal.inner.shadow, MAT.inner);
      }
    }
  }
}

export interface ArmHand {
  x: number;
  y: number;
}

/** Pixel position of an arm's hand (last raster step, screen space) — props attach here. */
export function handPosition(ctx: Ctx, index: 0 | 1): ArmHand {
  const { pose, a } = ctx;
  const view = pose.view;
  const path = view === 'side' ? sideArmPath(pose.arms[index], a.shoulderY) : frontArmPath(pose.arms[index], a.shoulderY, view === 'back');
  const last = path.pts[path.pts.length - 1]!;
  const mirror = view !== 'side' && index === 1;
  return { x: mirror ? MIRROR - last[0] - 1 : last[0], y: last[1] };
}
