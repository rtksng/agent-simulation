/**
 * Prop painting entry point: registry of every prop kind, frame composition (drop shadow → outlined body → glow)
 * and the labelled-crate fallback for unknown kinds.
 */
import { PixelBuffer } from '@pixel/character-assets';
import type { PropAnimation, PropPlacement } from '@pixel/sim-core';
import { palFor } from '../palette';
import { Layer, Rng, buffersEqual, fontSafe, hashStr, lerp, selOutline, textWidth } from '../util';
import { BOARDS } from './boards';
import { DECOR } from './decor';
import { FURNITURE } from './furniture';
import { SHADOW_ALPHA, ShadowMask, label, slab, type PropCtx, type PropLabel, type PropSpec } from './kit';
import { NATURE } from './nature';
import { PEOPLE } from './people';
import { TECH } from './tech';

export interface PropArt {
  /** One frame for static props; 2–4 for animated ones. All frames share the same size. */
  frames: PixelBuffer[];
  /** Pixel offset of the frame's top-left relative to the footprint's top-left (negative = art extends left/up). */
  offsetX: number;
  offsetY: number;
  frameDurationMs: number;
  /**
   * Only with `{ bakedText: false }`: text the renderer should draw with a real font (signs, boards, screens…),
   * in frame pixels relative to frame 0's top-left. No bitmap-font text is painted into the frames then.
   */
  labels?: PropLabel[];
}

export interface PaintPropOptions {
  /** Paint text with the 3×5 bitmap font (default true). With false, text is returned as `labels` instead. */
  bakedText?: boolean;
}

/** Labelled crate used for unknown prop kinds. */
const FALLBACK: PropSpec = {
  top: 6,
  foot: [1, 1],
  paint(c) {
    const { b: L, W } = c;
    const wood = c.R(lerp(c.t.furniture, '#c8955a', 0.35));
    const tag = c.R(c.t.paper);
    c.s.softRect(1, 11, W, 4);
    slab(L, 1, -4, W - 2, 5, 14, wood);
    for (let y = -3; y < 1; y += 2) L.hline(2, y, W - 4, wood.b);
    L.frame(1, 1, W - 2, 14, wood.d1);
    for (let y = 5; y < 14; y += 4) L.hline(2, y, W - 4, wood.d1);
    // stencilled tag with the first letters of the label (or kind)
    const text = fontSafe(c.label || c.kind.replace(/_/g, ' '));
    let shown = text;
    while (shown.length > 1 && textWidth(shown) > W - 7) shown = shown.slice(0, -1);
    const tw = Math.max(5, textWidth(shown));
    const tx = Math.floor((W - tw) / 2) - 2;
    L.rect(tx, 4, tw + 4, 8, tag.l1).hline(tx, 11, tw + 4, tag.b).vline(tx + tw + 3, 4, 8, tag.b);
    label(c, tx + 1, 6, tw + 2, c.label || c.kind.replace(/_/g, ' '), c.R(c.t.accent).d1, 'center', shown);
    L.px(tx + 1, 5, c.R(c.t.accent2).b);
  },
};

export const PROP_SPECS: Record<string, PropSpec> = { ...FURNITURE, ...NATURE, ...DECOR, ...BOARDS, ...TECH, ...PEOPLE };

const FRAME_COUNT: Record<PropAnimation, number> = { none: 1, sway: 4, flicker: 4, glow: 4, screen: 4, water: 4, spin: 4, bob: 2 };
const FRAME_MS: Record<PropAnimation, number> = { none: 1000, sway: 380, flicker: 140, glow: 220, screen: 300, water: 160, spin: 180, bob: 450 };

/** True when the renderer has a dedicated painter for this kind (others get the labelled-crate fallback). */
export function hasPropPainter(kind: string): boolean {
  return Object.prototype.hasOwnProperty.call(PROP_SPECS, kind);
}

/** Typical footprint (w, h in tiles) for a prop kind — a sizing hint for editors and previews. */
export function defaultPropFootprint(kind: string): [number, number] {
  const spec = hasPropPainter(kind) ? PROP_SPECS[kind]! : FALLBACK;
  return spec.foot ? [spec.foot[0], spec.foot[1]] : [1, 1];
}

/** The animation a prop plays when its placement does not specify one. */
export function defaultPropAnimation(kind: string): PropAnimation {
  return (hasPropPainter(kind) ? PROP_SPECS[kind]!.anim : undefined) ?? 'none';
}

const val = (v: number | ((w: number, h: number) => number) | undefined, w: number, h: number, d: number): number =>
  Math.max(0, Math.round(v === undefined ? d : typeof v === 'function' ? v(w, h) : v));

interface FrameJob {
  spec: PropSpec;
  kind: string;
  w: number;
  h: number;
  tint?: string;
  label: string;
  anim: PropAnimation;
  frames: number;
  seed: number;
  fw: number;
  fh: number;
  side: number;
  top: number;
  bakedText: boolean;
}

function paintFrame(job: FrameJob, theme: string, frame: number, labels: PropLabel[]): PixelBuffer {
  const P = palFor(theme);
  const body = new PixelBuffer(job.fw, job.fh);
  const glow = new PixelBuffer(job.fw, job.fh);
  const shadow = new ShadowMask(job.fw, job.fh, job.side, job.top);
  const accent = job.tint ?? (job.spec.accent ? job.spec.accent(P.t) : P.t.accent);
  // Split the footprint into painter units (see PropSpec.across / PropSpec.deep).
  const across = job.w > 1 ? (job.spec.across ?? 'any') : 'any';
  const deep = job.h > 1 ? (job.spec.deep ?? 'repeat') : 'any';
  const cols: Array<[number, number]> =
    across === 'repeat' ? Array.from({ length: job.w }, (_, i) => [i * 16, 1]) : across === 'center' ? [[Math.floor((job.w - 1) * 8), 1]] : [[0, job.w]];
  const rows: Array<[number, number]> =
    deep === 'repeat' ? Array.from({ length: job.h }, (_, i) => [i * 16, 1]) : deep === 'front' ? [[(job.h - 1) * 16, 1]] : [[0, job.h]];
  let unit = 0;
  for (const [ry, uh] of rows)
    for (const [cx, uw] of cols) {
      const unitSeed = unit === 0 ? job.seed : (job.seed ^ Math.imul(unit, 0x9e3779b1)) >>> 0;
      const ctx: PropCtx = {
        kind: job.kind,
        w: uw,
        h: uh,
        W: uw * 16,
        H: uh * 16,
        P,
        t: P.t,
        tint: job.tint,
        label: job.label,
        anim: job.anim,
        frame,
        frames: job.frames,
        rnd: new Rng(unitSeed),
        seed: unitSeed,
        b: new Layer(body, job.side + cx, job.top + ry),
        g: new Layer(glow, job.side + cx, job.top + ry),
        s: new ShadowMask(job.fw, job.fh, job.side + cx, job.top + ry, shadow.mask),
        R: (c) => P.r(c),
        A: P.r(accent),
        bakedText: job.bakedText,
        labels,
      };
      job.spec.paint(ctx);
      unit++;
    }
  if (!job.spec.flat) selOutline(body, P.ink, 0.6);
  const out = new PixelBuffer(job.fw, job.fh);
  const sc = P.shadowColor;
  for (let i = 0; i < shadow.mask.length; i++) {
    const m = shadow.mask[i]!;
    if (m) out.px(i % job.fw, Math.floor(i / job.fw), [sc[0], sc[1], sc[2], Math.round(m * SHADOW_ALPHA)]);
  }
  out.blit(body, 0, 0);
  out.blit(glow, 0, 0);
  return out;
}

/** Last-resort animation so that every animated prop really changes between frames. */
function genericAnimation(frames: PixelBuffer[], anim: PropAnimation): void {
  frames.forEach((fr, i) => {
    if (i === 0) return;
    if (anim === 'bob') {
      const copy = fr.data.slice();
      fr.data.fill(0);
      fr.data.set(copy.subarray(fr.width * 4), 0);
      return;
    }
    // A soft glint sweeping diagonally across the sprite.
    for (let y = 0; y < fr.height; y++)
      for (let x = 0; x < fr.width; x++) {
        const k = (y * fr.width + x) * 4;
        const a = fr.data[k + 3]!;
        if (a === 0 || (x + y + i * 3) % 7 !== 0) continue;
        const bright = fr.data[k]! > 235 && fr.data[k + 1]! > 235 && fr.data[k + 2]! > 235;
        if (bright) fr.data[k + 3] = a > 128 ? a - 60 : a + 60;
        else {
          fr.data[k] = Math.min(255, fr.data[k]! + 40);
          fr.data[k + 1] = Math.min(255, fr.data[k + 1]! + 40);
          fr.data[k + 2] = Math.min(255, fr.data[k + 2]! + 30);
        }
      }
  });
}

/**
 * Paint a prop for a theme. Frames are (w·16 + 2·side) × (top + h·16 + bottom) pixels; tall art extends above the
 * footprint (offsetY < 0). Unknown kinds fall back to a labelled crate; unknown themes to 'society'.
 */
export function paintProp(prop: Pick<PropPlacement, 'kind' | 'w' | 'h' | 'tint' | 'animation' | 'label'>, theme: string, opts: PaintPropOptions = {}): PropArt {
  const kind = String(prop.kind ?? '');
  const spec = hasPropPainter(kind) ? PROP_SPECS[kind]! : FALLBACK;
  const w = Math.max(1, Math.min(64, Math.floor(Number(prop.w) || 1)));
  const h = Math.max(1, Math.min(64, Math.floor(Number(prop.h) || 1)));
  const requested = prop.animation && FRAME_COUNT[prop.animation] !== undefined ? prop.animation : undefined;
  const anim: PropAnimation = requested ?? spec.anim ?? 'none';
  const n = FRAME_COUNT[anim];
  const side = val(spec.side, w, h, 2);
  const top = Math.max(1, val(spec.top, w, h, 4));
  const bottom = val(spec.bottom, w, h, 2);
  const job: FrameJob = {
    spec,
    kind,
    w,
    h,
    tint: prop.tint && /^#?[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(prop.tint) ? (prop.tint.startsWith('#') ? prop.tint : `#${prop.tint}`) : undefined,
    label: prop.label ?? '',
    anim,
    frames: n,
    seed: hashStr(`${kind}|${w}x${h}|${prop.label ?? ''}|${prop.tint ?? ''}`),
    fw: w * 16 + side * 2,
    fh: top + h * 16 + bottom,
    side,
    top,
    bakedText: opts.bakedText !== false,
  };
  const frames: PixelBuffer[] = [];
  const labels: PropLabel[] = [];
  for (let f = 0; f < n; f++) frames.push(paintFrame(job, theme, f, f === 0 ? labels : []));
  if (n > 1 && frames.every((fr) => buffersEqual(fr, frames[0]!))) genericAnimation(frames, anim);
  const art: PropArt = { frames, offsetX: -side, offsetY: -top, frameDurationMs: FRAME_MS[anim] };
  if (!job.bakedText) art.labels = labels;
  return art;
}
