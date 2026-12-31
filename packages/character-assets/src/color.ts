/**
 * Small colour-math helpers (HSL conversion, hue shifting) used to derive pleasant pixel-art shading ramps.
 * Pure functions, browser-safe.
 */
import { type RGBA, hexToRgba } from './pixel';

export type ColorLike = RGBA | string;

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

export function toRgba(c: ColorLike): RGBA {
  if (typeof c === 'string') return hexToRgba(c);
  return [c[0], c[1], c[2], c[3]];
}

export function withAlpha(c: ColorLike, alpha: number): RGBA {
  const [r, g, b] = toRgba(c);
  return [r, g, b, clampByte(alpha)];
}

export function sameRgb(a: RGBA, b: RGBA): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/** Normalise any `#rgb` / `#rrggbb` string (any case) to lowercase `#rrggbb`. */
export function normalizeHex(hex: string): string {
  const [r, g, b] = hexToRgba(hex);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export interface Hsl {
  /** Hue in degrees [0, 360). */
  h: number;
  /** Saturation [0, 1]. */
  s: number;
  /** Lightness [0, 1]. */
  l: number;
}

export function rgbToHsl(c: ColorLike): Hsl {
  const [r8, g8, b8] = toRgba(c);
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToRgb(hsl: Hsl, alpha = 255): RGBA {
  const h = (((hsl.h % 360) + 360) % 360) / 360;
  const s = clamp01(hsl.s);
  const l = clamp01(hsl.l);
  if (s === 0) {
    const v = clampByte(l * 255);
    return [v, v, v, alpha];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number): number => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [clampByte(channel(h + 1 / 3) * 255), clampByte(channel(h) * 255), clampByte(channel(h - 1 / 3) * 255), alpha];
}

/** Move hue `h` toward `target` by at most `maxStep` degrees along the shortest arc. */
export function hueToward(h: number, target: number, maxStep: number): number {
  const d = ((((target - h) % 360) + 540) % 360) - 180;
  const step = Math.sign(d) * Math.min(Math.abs(d), maxStep);
  return (h + step + 360) % 360;
}

/** Perceived brightness in [0, 1] (Rec. 709 weights on gamma-encoded values; good enough for contrast picks). */
export function luma(c: ColorLike): number {
  const [r, g, b] = toRgba(c);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
