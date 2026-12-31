/**
 * Colour palette for the cute renderer: every colour a character needs, precomputed once per descriptor as CSS
 * strings (cached by descriptor identity and by descriptor hash) so drawing never computes colours.
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import { type RGBA, hexToRgba, mix } from '../pixel';
import { EYE_RAMPS, HAIR_RAMPS, type Ramp, SKIN_RAMPS, deriveRamp, innerShirtColor } from '../palettes';
import { descriptorHash, normalizeDescriptor } from '../descriptor-utils';

export interface CuteTone {
  /** Main fill. */
  fill: string;
  /** Cel-shadow tone. */
  shade: string;
  /** Deeper shadow (creases, inner details). */
  deep: string;
  /** Lit tone. */
  light: string;
  /** Specular / sheen. */
  shine: string;
  /** Outline: a darker shade of the same colour (never pure black). */
  line: string;
}

export interface CutePalette {
  skin: CuteTone & { blush: string; nose: string; mouthLine: string; mouthIn: string; tongue: string };
  hair: CuteTone & { sheen: string; ink: string };
  /** Hair hanging behind the body (one step darker). */
  hairBack: CuteTone;
  /** Buzz cut: hair tone softened toward the skin. */
  buzz: CuteTone;
  eye: { iris: string; irisLight: string; pupil: string; lash: string; shine: string };
  top: CuteTone;
  inner: CuteTone;
  bottom: CuteTone;
  shoe: CuteTone & { sole: string };
  acc: CuteTone;
  gold: CuteTone;
  paper: CuteTone;
  book: CuteTone;
  wood: CuteTone;
  metal: CuteTone;
  pen: CuteTone;
  glass: { frame: string; lens: string; dark: string; glint: string };
  shadow: string;
  white: string;
}

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

export function css(c: RGBA, alpha = 1): string {
  const r = clampByte(c[0]);
  const g = clampByte(c[1]);
  const b = clampByte(c[2]);
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${Math.round(alpha * 1000) / 1000})`;
}

const WHITE: RGBA = [255, 255, 255, 255];

/** Soft cel tone from a pixel-art ramp: gentler shadow, outline = darkened hue of the part (not black). */
function tone(r: Ramp, soft = 0.72): CuteTone {
  return {
    fill: css(r.base),
    shade: css(mix(r.base, r.shadow, soft)),
    deep: css(mix(r.shadow, r.deep, 0.6)),
    light: css(mix(r.base, r.highlight, 0.85)),
    shine: css(mix(r.highlight, r.light, 0.7)),
    line: css(mix(r.outline, r.deep, 0.42)),
  };
}

function build(d: AppearanceDescriptor): CutePalette {
  const skinR = SKIN_RAMPS[d.skinTone];
  const hairR = HAIR_RAMPS[d.hairColor];
  const eyeR = EYE_RAMPS[d.eyeColor];
  const skin = tone(skinR, 0.62);
  const shoeR = deriveRamp(d.shoeColor);
  return {
    skin: {
      ...skin,
      blush: css(skinR.blush, 0.55),
      nose: css(mix(skinR.shadow, skinR.deep, 0.5), 0.75),
      mouthLine: css(mix(skinR.outline, [120, 40, 50, 255], 0.35)),
      mouthIn: css(hexToRgba('#7a2a3a')),
      tongue: css(hexToRgba('#f08a94')),
    },
    hair: { ...tone(hairR), sheen: css(mix(hairR.highlight, WHITE, 0.35), 0.75), ink: css(mix(hairR.outline, hairR.deep, 0.25)) },
    hairBack: {
      fill: css(mix(hairR.base, hairR.shadow, 0.55)),
      shade: css(mix(hairR.shadow, hairR.deep, 0.5)),
      deep: css(hairR.deep),
      light: css(hairR.base),
      shine: css(hairR.highlight),
      line: css(mix(hairR.outline, hairR.deep, 0.42)),
    },
    buzz: tone({
      outline: hairR.outline,
      deep: mix(hairR.deep, skinR.shadow, 0.3),
      shadow: mix(hairR.shadow, skinR.shadow, 0.3),
      base: mix(hairR.base, skinR.base, 0.28),
      highlight: mix(hairR.highlight, skinR.highlight, 0.28),
      light: mix(hairR.light, skinR.light, 0.28),
    }),
    eye: {
      iris: css(eyeR.iris),
      irisLight: css(mix(eyeR.iris, WHITE, 0.38)),
      pupil: css(mix(eyeR.pupil, eyeR.iris, 0.15)),
      lash: css(mix(eyeR.pupil, skinR.outline, 0.35)),
      shine: '#ffffff',
    },
    top: tone(deriveRamp(d.topColor)),
    inner: tone(deriveRamp(innerShirtColor(d.topColor))),
    bottom: tone(deriveRamp(d.bottomColor)),
    shoe: { ...tone(shoeR), sole: css(mix(shoeR.deep, shoeR.outline, 0.4)) },
    acc: tone(deriveRamp(d.accessoryColor)),
    gold: tone(deriveRamp('#f2c14e')),
    paper: tone(deriveRamp('#f6f0e2')),
    book: tone(deriveRamp('#c0504a')),
    wood: tone(deriveRamp('#a8744a')),
    metal: tone(deriveRamp('#b8c0d0')),
    pen: tone(deriveRamp('#4a78d0')),
    glass: { frame: '#3a2e40', lens: 'rgba(210,235,255,0.28)', dark: '#262234', glint: 'rgba(255,255,255,0.85)' },
    shadow: 'rgba(30,22,48,0.26)',
    white: '#ffffff',
  };
}

export interface CuteLook {
  /** Normalised descriptor (unknown enum values replaced by defaults). */
  d: AppearanceDescriptor;
  pal: CutePalette;
}

const byObject = new WeakMap<object, CuteLook>();
const byHash = new Map<string, CuteLook>();
const MAX_CACHED = 96;

/** Normalised descriptor + palette, cached by object identity and by descriptor hash. */
export function cuteLook(d: AppearanceDescriptor): CuteLook {
  const hit = byObject.get(d);
  if (hit) return hit;
  const nd = normalizeDescriptor(d);
  const key = descriptorHash(nd);
  let look = byHash.get(key);
  if (!look) {
    look = { d: nd, pal: build(nd) };
    if (byHash.size >= MAX_CACHED) byHash.delete(byHash.keys().next().value as string);
    byHash.set(key, look);
  }
  byObject.set(d, look);
  return look;
}

export function cutePalette(d: AppearanceDescriptor): CutePalette {
  return cuteLook(d).pal;
}
