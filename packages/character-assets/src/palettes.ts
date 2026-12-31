/**
 * Colour palettes for the chibi composer: hand-tuned skin and hair ramps, eye colours, and helpers that derive
 * hue-shifted shading ramps (shadows cool toward blue-violet, highlights warm toward yellow) from the free-form
 * clothing colours of an appearance descriptor.
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import { type RGBA, hexToRgba, mix } from './pixel';
import { type ColorLike, clamp01, hslToRgb, hueToward, luma, rgbToHsl, toRgba } from './color';

export type SkinTone = AppearanceDescriptor['skinTone'];
export type HairColor = AppearanceDescriptor['hairColor'];
export type EyeColor = AppearanceDescriptor['eyeColor'];

/** A six-step shading ramp, darkest to lightest. */
export interface Ramp {
  /** Darkest tone: used for the sprite outline next to this material and for internal contour lines. */
  readonly outline: RGBA;
  /** Occlusion / crease tone. */
  readonly deep: RGBA;
  readonly shadow: RGBA;
  readonly base: RGBA;
  readonly highlight: RGBA;
  /** Specular / shine tone. */
  readonly light: RGBA;
}

export interface SkinRamp extends Ramp {
  readonly blush: RGBA;
}

export interface EyeRamp {
  readonly iris: RGBA;
  readonly pupil: RGBA;
  readonly shine: RGBA;
}

function ramp(outline: string, deep: string, shadow: string, base: string, highlight: string, light: string): Ramp {
  return {
    outline: hexToRgba(outline),
    deep: hexToRgba(deep),
    shadow: hexToRgba(shadow),
    base: hexToRgba(base),
    highlight: hexToRgba(highlight),
    light: hexToRgba(light),
  };
}

function skin(outline: string, deep: string, shadow: string, base: string, highlight: string, light: string, blush: string): SkinRamp {
  return { ...ramp(outline, deep, shadow, base, highlight, light), blush: hexToRgba(blush) };
}

/** Dark plum ink used for the outermost sprite outline. */
export const OUTLINE_INK: RGBA = hexToRgba('#1e1626');

/** Skin ramps (outline, deep, shadow, base, highlight, light + blush). Six tones from porcelain to deep. */
export const SKIN_RAMPS: Readonly<Record<SkinTone, SkinRamp>> = {
  porcelain: skin('#7a4648', '#d39385', '#ebb6a3', '#fcdccb', '#ffece0', '#fff6f0', '#f49a9c'),
  light: skin('#713f31', '#c98a6a', '#e3a782', '#f6c7a1', '#ffdcbd', '#ffecd9', '#ee8f80'),
  tan: skin('#5b331e', '#ad6f40', '#c78a57', '#dfa775', '#efc292', '#f8d7b0', '#e08066'),
  olive: skin('#4e331c', '#9a6c3e', '#b48651', '#cda06a', '#e0bb88', '#edd1a8', '#d98062'),
  brown: skin('#3a2114', '#6e4126', '#895432', '#a66c44', '#c0875a', '#d4a275', '#c4624d'),
  deep: skin('#22120a', '#472818', '#5c3623', '#73472e', '#8d5b3d', '#a47253', '#a24f3c'),
};

/** Hair ramps for every HAIR_COLORS value. */
export const HAIR_RAMPS: Readonly<Record<HairColor, Ramp>> = {
  black: ramp('#100d15', '#19161f', '#24202c', '#332e3d', '#4a4459', '#6b6580'),
  dark_brown: ramp('#1e110d', '#2c1913', '#3c241b', '#533327', '#724839', '#946350'),
  brown: ramp('#2c170d', '#472816', '#5d371f', '#7b4b2b', '#9d6940', '#c28b5b'),
  auburn: ramp('#321209', '#572114', '#722c1b', '#953e27', '#b95a39', '#da7e57'),
  blonde: ramp('#5a3c16', '#a37532', '#c49643', '#e3ba60', '#f3d68a', '#fff0c0'),
  platinum: ramp('#56504b', '#a1998e', '#c3bbae', '#dfd9ce', '#f1eee6', '#ffffff'),
  red: ramp('#3b0f0a', '#771f13', '#a0301c', '#c7462c', '#e26944', '#f5976c'),
  gray: ramp('#29282e', '#585660', '#73717b', '#908e98', '#b0aeb7', '#d2d0d8'),
  white: ramp('#474556', '#a6a4b4', '#c6c4d2', '#e4e3ec', '#f5f5fa', '#ffffff'),
  blue: ramp('#131d48', '#22377c', '#2e4ca0', '#3f66c5', '#638ee1', '#9abcf4'),
  pink: ramp('#561d37', '#ad4c77', '#cc6791', '#e989b0', '#f5adc8', '#ffd6e6'),
  green: ramp('#0f321f', '#21663d', '#2e834f', '#43a263', '#6ac283', '#a0dfae'),
};

/** Eye colours: iris (lower half of the eye) and pupil (upper half / lash line). */
export const EYE_RAMPS: Readonly<Record<EyeColor, EyeRamp>> = {
  dark: { iris: hexToRgba('#4a3b56'), pupil: hexToRgba('#1d1623'), shine: hexToRgba('#ffffff') },
  brown: { iris: hexToRgba('#8a5430'), pupil: hexToRgba('#2e1a12'), shine: hexToRgba('#ffffff') },
  blue: { iris: hexToRgba('#4182dc'), pupil: hexToRgba('#1a2550'), shine: hexToRgba('#ffffff') },
  green: { iris: hexToRgba('#3e9f5e'), pupil: hexToRgba('#14361f'), shine: hexToRgba('#ffffff') },
  gray: { iris: hexToRgba('#7d8899'), pupil: hexToRgba('#262a36'), shine: hexToRgba('#ffffff') },
};

/** Representative swatch (base colour) per skin tone / hair colour, handy for editor UIs. */
export const SKIN_SWATCHES: Readonly<Record<SkinTone, string>> = swatches(SKIN_RAMPS);
export const HAIR_SWATCHES: Readonly<Record<HairColor, string>> = swatches(HAIR_RAMPS);
export const EYE_SWATCHES: Readonly<Record<EyeColor, string>> = Object.fromEntries(
  Object.entries(EYE_RAMPS).map(([k, v]) => [k, toHex(v.iris)]),
) as Record<EyeColor, string>;

function toHex(c: RGBA): string {
  return `#${[c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function swatches<K extends string>(table: Readonly<Record<K, Ramp>>): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const key of Object.keys(table) as K[]) out[key] = toHex(table[key].base);
  return out;
}

/**
 * Derive a six-step ramp from a single base colour. Shadows shift hue toward blue-violet and gain a little
 * saturation; highlights shift toward warm yellow. Greys get a subtle cool shadow / warm highlight tint.
 */
export function deriveRamp(color: ColorLike): Ramp {
  const base = toRgba(color);
  base[3] = 255;
  const { h, s, l } = rgbToHsl(base);
  const grey = s < 0.08;
  const shadowL = Math.max(l * 0.56, l - 0.13 - l * 0.05);
  const deepL = Math.max(l * 0.34, shadowL - 0.12);
  const highL = Math.min(0.965, l + 0.09 + (1 - l) * 0.06);
  const lightL = Math.min(0.985, l + 0.19 + (1 - l) * 0.06);
  const shadowS = grey ? Math.min(0.14, s + 0.07) : clamp01(s * 1.05 + 0.04);
  return {
    outline: hslToRgb({ h: grey ? 255 : hueToward(h, 262, 32), s: grey ? 0.16 : clamp01(s * 0.7 + 0.12), l: Math.min(0.19, l * 0.33 + 0.035) }),
    deep: hslToRgb({ h: grey ? 245 : hueToward(h, 252, 24), s: shadowS, l: deepL }),
    shadow: hslToRgb({ h: grey ? 238 : hueToward(h, 246, 14), s: shadowS, l: shadowL }),
    base,
    highlight: hslToRgb({ h: grey ? 45 : hueToward(h, 52, 9), s: grey ? Math.min(0.1, s + 0.03) : clamp01(s * 0.97), l: highL }),
    light: hslToRgb({ h: grey ? 48 : hueToward(h, 55, 14), s: grey ? 0.08 : clamp01(s * 0.85), l: lightL }),
  };
}

/** Clothing ramp from a descriptor hex colour. */
export function clothRamp(hex: string): Ramp {
  return deriveRamp(hex);
}

/** Pick a neutral inner-shirt colour that contrasts with an outer garment (jacket / vest). */
export function innerShirtColor(topHex: string): string {
  const l = luma(topHex);
  if (l > 0.72) return '#4f5873';
  return '#f3eee4';
}

export interface CharacterPalette {
  readonly ink: RGBA;
  readonly skin: SkinRamp;
  readonly hair: Ramp;
  readonly eye: EyeRamp;
  readonly top: Ramp;
  readonly inner: Ramp;
  readonly bottom: Ramp;
  readonly shoe: Ramp;
  readonly accessory: Ramp;
  readonly mouth: { readonly line: RGBA; readonly inside: RGBA; readonly tongue: RGBA };
  readonly glasses: { readonly frame: RGBA; readonly lens: RGBA; readonly shade: RGBA; readonly glint: RGBA };
  readonly gold: Ramp;
  readonly paper: Ramp;
  readonly book: Ramp;
  readonly wood: Ramp;
  readonly white: RGBA;
  readonly sparkle: Ramp;
}

const GOLD = ramp('#4a2f0e', '#a8701e', '#d49a2a', '#f2c64a', '#fbe38a', '#fff6cf');
const PAPER = ramp('#5a4c3c', '#b5a58c', '#d8cbb2', '#f4ecda', '#fbf7ec', '#ffffff');
const BOOK = ramp('#2c0f14', '#6a1f27', '#8c2c33', '#b8443f', '#d8664f', '#f08a6a');
const WOOD = ramp('#2e1a0e', '#5e3a1e', '#7a4d29', '#9c6738', '#bd8650', '#d8a872');
const SPARKLE = ramp('#5a3a10', '#d89a2a', '#f4c64a', '#ffe680', '#fff4bf', '#ffffff');

/** Resolve every colour a character needs from its descriptor. */
export function characterPalette(d: AppearanceDescriptor): CharacterPalette {
  const skinRamp = SKIN_RAMPS[d.skinTone];
  return {
    ink: OUTLINE_INK,
    skin: skinRamp,
    hair: HAIR_RAMPS[d.hairColor],
    eye: EYE_RAMPS[d.eyeColor],
    top: clothRamp(d.topColor),
    inner: clothRamp(innerShirtColor(d.topColor)),
    bottom: clothRamp(d.bottomColor),
    shoe: clothRamp(d.shoeColor),
    accessory: clothRamp(d.accessoryColor),
    mouth: {
      line: mix(skinRamp.outline, skinRamp.deep, 0.25),
      inside: hexToRgba('#5e2030'),
      tongue: hexToRgba('#e0707a'),
    },
    glasses: {
      frame: hexToRgba('#2d2333'),
      lens: [200, 230, 255, 70],
      shade: hexToRgba('#1d1a28'),
      glint: hexToRgba('#8f93b8'),
    },
    gold: GOLD,
    paper: PAPER,
    book: BOOK,
    wood: WOOD,
    white: hexToRgba('#ffffff'),
    sparkle: SPARKLE,
  };
}
