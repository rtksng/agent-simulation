/**
 * Shared helpers for the procedural pixel-art painters: hue-shifted colour ramps, a deterministic RNG, a translated
 * drawing layer, a selective (colour-aware) outline pass and a tiny 3×5 bitmap font.
 * Pure TypeScript on top of @pixel/character-assets' PixelBuffer — no DOM, no canvas, no Phaser.
 */
import { PixelBuffer, hexToRgba, type RGBA } from '@pixel/character-assets';

export type ColorInput = RGBA | string;

export function rgba(c: ColorInput): RGBA {
  return typeof c === 'string' ? hexToRgba(c) : c;
}

export function withAlpha(c: ColorInput, a: number): RGBA {
  const [r, g, b] = rgba(c);
  return [r, g, b, Math.max(0, Math.min(255, Math.round(a)))];
}

/** Linear RGB mix (alpha taken from `a`). */
export function lerp(a: ColorInput, b: ColorInput, t: number): RGBA {
  const x = rgba(a);
  const y = rgba(b);
  return [
    Math.round(x[0] + (y[0] - x[0]) * t),
    Math.round(x[1] + (y[1] - x[1]) * t),
    Math.round(x[2] + (y[2] - x[2]) * t),
    x[3],
  ];
}

export function sameColor(a: RGBA, b: RGBA): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

// ---------------------------------------------------------------------------------------------------------------
// HSL + hue-shifted ramps
// ---------------------------------------------------------------------------------------------------------------

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hh = (((h % 360) + 360) % 360) / 360;
  if (s <= 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [Math.round(f(hh + 1 / 3) * 255), Math.round(f(hh) * 255), Math.round(f(hh - 1 / 3) * 255)];
}

function hueToward(h: number, target: number, t: number): number {
  const d = ((target - h + 540) % 360) - 180;
  return h + d * t;
}

/** Six-step colour ramp: three shadows, the base and two highlights. */
export interface Ramp {
  d3: RGBA;
  d2: RGBA;
  d1: RGBA;
  b: RGBA;
  l1: RGBA;
  l2: RGBA;
}

/**
 * Build a pixel-art ramp around `base`: shadows drift toward the theme's (cool) shadow hue and gain saturation,
 * highlights drift toward the (warm) light hue and lose a little saturation — the classic hue-shifting technique that
 * keeps palettes harmonious.
 */
export function makeRamp(base: ColorInput, shadowHue: number, lightHue: number): Ramp {
  const c = rgba(base);
  const [h, s, l] = rgbToHsl(c[0], c[1], c[2]);
  const grey = s < 0.08;
  const step = (k: number): RGBA => {
    if (k === 0) return [c[0], c[1], c[2], 255];
    let hh: number;
    let ss: number;
    let ll: number;
    if (k < 0) {
      const m = -k;
      hh = grey ? shadowHue : hueToward(h, shadowHue, Math.min(0.32, 0.09 * m));
      ss = grey ? s + 0.035 * m : Math.min(1, s * (1 + 0.07 * m));
      ll = l * (1 - 0.19 * m);
    } else {
      hh = grey ? lightHue : hueToward(h, lightHue, Math.min(0.3, 0.08 * k));
      ss = grey ? s + 0.02 * k : s * (1 - 0.09 * k);
      ll = l + (1 - l) * 0.24 * k;
    }
    const [r, g, b] = hslToRgb(hh, Math.max(0, Math.min(1, ss)), Math.max(0, Math.min(1, ll)));
    return [r, g, b, 255];
  };
  return { d3: step(-3), d2: step(-2), d1: step(-1), b: step(0), l1: step(1), l2: step(2) };
}

export function hueOf(c: ColorInput): number {
  const x = rgba(c);
  return rgbToHsl(x[0], x[1], x[2])[0];
}

// ---------------------------------------------------------------------------------------------------------------
// Deterministic randomness
// ---------------------------------------------------------------------------------------------------------------

/** FNV-1a 32-bit string hash. */
export function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Mulberry32 PRNG — small, fast, deterministic. */
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 0x9e3779b9;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)]!;
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Drawing layer with a translated origin
// ---------------------------------------------------------------------------------------------------------------

/**
 * A view onto a PixelBuffer whose origin is shifted by (ox, oy). Prop painters draw in footprint coordinates
 * (0,0 = top-left of the footprint) while the underlying frame has padding around it.
 */
export class Layer {
  constructor(
    readonly buf: PixelBuffer,
    readonly ox = 0,
    readonly oy = 0,
  ) {}

  /** Alpha-blended pixel. */
  px(x: number, y: number, c: ColorInput | null | undefined): this {
    if (c) this.buf.px(x + this.ox, y + this.oy, typeof c === 'string' ? hexToRgba(c) : c);
    return this;
  }

  /** Overwrite a pixel (no blending). */
  set(x: number, y: number, col: ColorInput): this {
    const X = Math.floor(x + this.ox);
    const Y = Math.floor(y + this.oy);
    if (X < 0 || Y < 0 || X >= this.buf.width || Y >= this.buf.height) return this;
    const c = typeof col === 'string' ? hexToRgba(col) : col;
    const i = (Y * this.buf.width + X) * 4;
    this.buf.data[i] = c[0];
    this.buf.data[i + 1] = c[1];
    this.buf.data[i + 2] = c[2];
    this.buf.data[i + 3] = c[3];
    return this;
  }

  get(x: number, y: number): RGBA {
    const X = Math.floor(x + this.ox);
    const Y = Math.floor(y + this.oy);
    if (X < 0 || Y < 0 || X >= this.buf.width || Y >= this.buf.height) return [0, 0, 0, 0];
    return this.buf.get(X, Y);
  }

  /** Is there a visible pixel at (x, y)? */
  has(x: number, y: number): boolean {
    return this.get(x, y)[3] > 0;
  }

  rect(x: number, y: number, w: number, h: number, col: ColorInput | null | undefined): this {
    if (!col) return this;
    const c = rgba(col);
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.px(xx, yy, c);
    return this;
  }

  hline(x: number, y: number, len: number, c: ColorInput | null | undefined): this {
    return this.rect(x, y, len, 1, c);
  }

  vline(x: number, y: number, len: number, c: ColorInput | null | undefined): this {
    return this.rect(x, y, 1, len, c);
  }

  frame(x: number, y: number, w: number, h: number, c: ColorInput): this {
    this.hline(x, y, w, c).hline(x, y + h - 1, w, c);
    this.vline(x, y + 1, h - 2, c).vline(x + w - 1, y + 1, h - 2, c);
    return this;
  }

  line(x0: number, y0: number, x1: number, y1: number, col: ColorInput): this {
    const c = rgba(col);
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 4096; guard++) {
      this.px(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
    return this;
  }

  /** Filled ellipse centred at (cx, cy). */
  ellipse(cx: number, cy: number, rx: number, ry: number, col: ColorInput): this {
    if (rx <= 0 || ry <= 0) return this;
    const c = rgba(col);
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny <= 1) this.px(x, y, c);
      }
    return this;
  }

  /** Is (x, y) inside the ellipse (pixel-centre test)? */
  static inEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean {
    const nx = (x + 0.5 - cx) / rx;
    const ny = (y + 0.5 - cy) / ry;
    return nx * nx + ny * ny <= 1;
  }

  /** Rounded rectangle (corner radius 1 or 2 px — the pixel-art way). */
  rrect(x: number, y: number, w: number, h: number, col: ColorInput, r = 1): this {
    const c = rgba(col);
    for (let yy = 0; yy < h; yy++)
      for (let xx = 0; xx < w; xx++) {
        const cx = xx < r ? r - xx : xx >= w - r ? xx - (w - r - 1) : 0;
        const cy = yy < r ? r - yy : yy >= h - r ? yy - (h - r - 1) : 0;
        if (cx > 0 && cy > 0 && cx + cy > r) continue;
        this.px(x + xx, y + yy, c);
      }
    return this;
  }

  dither(x: number, y: number, w: number, h: number, col: ColorInput, phase = 0): this {
    const c = rgba(col);
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if ((((xx + yy + phase) % 2) + 2) % 2 === 0) this.px(xx, yy, c);
    return this;
  }

  text(x: number, y: number, s: string, c: ColorInput): this {
    drawText(this, x, y, s, rgba(c));
    return this;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Outline / compositing
// ---------------------------------------------------------------------------------------------------------------

/**
 * Selective outline ("sel-out"): every transparent pixel touching an opaque one becomes a darkened version of that
 * neighbour (mixed toward `ink`), giving a soft, colour-aware 1-px border instead of a flat black line.
 */
export function selOutline(buf: PixelBuffer, ink: RGBA, strength = 0.68): void {
  const w = buf.width;
  const h = buf.height;
  const src = buf.data.slice();
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3]! > 110;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (src[i + 3]! > 0) continue;
      let pick = -1;
      // Prefer the neighbour below/right (it reads as the object's shaded side), then the others.
      for (const [dx, dy] of [
        [0, -1],
        [-1, 0],
        [1, 0],
        [0, 1],
      ] as const) {
        if (opaque(x + dx, y + dy)) {
          pick = ((y + dy) * w + (x + dx)) * 4;
          break;
        }
      }
      if (pick < 0) continue;
      const c: RGBA = [src[pick]!, src[pick + 1]!, src[pick + 2]!, 255];
      const o = lerp(c, ink, strength);
      buf.data[i] = o[0];
      buf.data[i + 1] = o[1];
      buf.data[i + 2] = o[2];
      buf.data[i + 3] = 255;
    }
}

/** True when the two buffers have identical pixels. */
export function buffersEqual(a: PixelBuffer, b: PixelBuffer): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  const x = a.data;
  const y = b.data;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Tiny 3×5 font (uppercase, digits, a little punctuation)
// ---------------------------------------------------------------------------------------------------------------

const GLYPH_ROWS: Record<string, string> = {
  A: '.#.|#.#|###|#.#|#.#',
  B: '##.|#.#|##.|#.#|##.',
  C: '.##|#..|#..|#..|.##',
  D: '##.|#.#|#.#|#.#|##.',
  E: '###|#..|##.|#..|###',
  F: '###|#..|##.|#..|#..',
  G: '.##|#..|#.#|#.#|.##',
  H: '#.#|#.#|###|#.#|#.#',
  I: '###|.#.|.#.|.#.|###',
  J: '..#|..#|..#|#.#|.#.',
  K: '#.#|#.#|##.|#.#|#.#',
  L: '#..|#..|#..|#..|###',
  M: '#.#|###|###|#.#|#.#',
  N: '##.|#.#|#.#|#.#|#.#',
  O: '.#.|#.#|#.#|#.#|.#.',
  P: '##.|#.#|##.|#..|#..',
  Q: '.#.|#.#|#.#|##.|.##',
  R: '##.|#.#|##.|#.#|#.#',
  S: '.##|#..|.#.|..#|##.',
  T: '###|.#.|.#.|.#.|.#.',
  U: '#.#|#.#|#.#|#.#|###',
  V: '#.#|#.#|#.#|#.#|.#.',
  W: '#.#|#.#|###|###|#.#',
  X: '#.#|#.#|.#.|#.#|#.#',
  Y: '#.#|#.#|.#.|.#.|.#.',
  Z: '###|..#|.#.|#..|###',
  '0': '###|#.#|#.#|#.#|###',
  '1': '.#.|##.|.#.|.#.|###',
  '2': '##.|..#|.#.|#..|###',
  '3': '##.|..#|.#.|..#|##.',
  '4': '#.#|#.#|###|..#|..#',
  '5': '###|#..|##.|..#|##.',
  '6': '.##|#..|###|#.#|###',
  '7': '###|..#|.#.|.#.|.#.',
  '8': '###|#.#|###|#.#|###',
  '9': '###|#.#|###|..#|##.',
  ':': '...|.#.|...|.#.|...',
  '-': '...|...|###|...|...',
  '.': '...|...|...|...|.#.',
  ',': '...|...|...|.#.|#..',
  '!': '.#.|.#.|.#.|...|.#.',
  '?': '##.|..#|.#.|...|.#.',
  "'": '.#.|.#.|...|...|...',
  '/': '..#|..#|.#.|#..|#..',
  '+': '...|.#.|###|.#.|...',
  '&': '.#.|#.#|.#.|#.#|.##',
  '#': '#.#|###|#.#|###|#.#',
  '%': '#.#|..#|.#.|#..|#.#',
  '(': '.#.|#..|#..|#..|.#.',
  ')': '.#.|..#|..#|..#|.#.',
  ' ': '...|...|...|...|...',
};

const GLYPHS: Record<string, boolean[]> = Object.fromEntries(
  Object.entries(GLYPH_ROWS).map(([k, v]) => [k, v.replace(/\|/g, '').split('').map((ch) => ch === '#')]),
);

export function textWidth(s: string): number {
  return s.length === 0 ? 0 : s.length * 4 - 1;
}

/** Normalise arbitrary text to the glyph set (uppercase, unknown chars dropped). */
export function fontSafe(s: string): string {
  return s
    .toUpperCase()
    .replace(/[’`]/g, "'")
    .split('')
    .filter((ch) => GLYPHS[ch])
    .join('');
}

/**
 * Fit text into maxW pixels: drop whole trailing words first, then characters. Returns the fitted string and
 * whether a word had to be cut.
 */
export function fitText(s: string, maxW: number): { text: string; cut: boolean } {
  const words = fontSafe(s).split(' ').filter(Boolean);
  while (words.length > 1 && textWidth(words.join(' ')) > maxW) words.pop();
  let text = words.join(' ');
  let cut = false;
  while (text.length > 0 && textWidth(text) > maxW) {
    text = text.slice(0, -1);
    cut = true;
  }
  return { text, cut };
}

export function drawText(L: Layer, x: number, y: number, s: string, c: RGBA): void {
  const str = fontSafe(s);
  for (let i = 0; i < str.length; i++) {
    const g = GLYPHS[str[i]!];
    if (!g) continue;
    for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++) if (g[gy * 3 + gx]) L.px(x + i * 4 + gx, y + gy, c);
  }
}
