/**
 * A drawing layer that remembers which material (skin, hair, clothing, ...) every pixel belongs to. The material
 * map drives cast shadows (hair over forehead), contact shading and the per-material tinted sprite outline.
 */
import { PixelBuffer, type RGBA } from '../pixel';

export const MAT = {
  none: 0,
  skin: 1,
  hair: 2,
  top: 3,
  inner: 4,
  bottom: 5,
  shoe: 6,
  eye: 7,
  mouth: 8,
  glasses: 9,
  accessory: 10,
  prop: 11,
  fx: 12,
  sleeve: 13,
} as const;
export type Mat = (typeof MAT)[keyof typeof MAT];

export class Layer {
  readonly buf: PixelBuffer;
  readonly mat: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.buf = new PixelBuffer(width, height);
    this.mat = new Uint8Array(width * height);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Paint a pixel and tag its material (translucent colours blend and keep the existing material). */
  set(x: number, y: number, c: RGBA, m: Mat): void {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return;
    this.buf.px(xi, yi, c);
    if (c[3] >= 128) this.mat[yi * this.width + xi] = m;
  }

  erase(x: number, y: number): void {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (!this.inBounds(xi, yi)) return;
    this.buf.clear(xi, yi);
    this.mat[yi * this.width + xi] = MAT.none;
  }

  matAt(x: number, y: number): number {
    if (!this.inBounds(x, y)) return MAT.none;
    return this.mat[y * this.width + x]!;
  }

  alphaAt(x: number, y: number): number {
    if (!this.inBounds(x, y)) return 0;
    return this.buf.data[(y * this.width + x) * 4 + 3]!;
  }

  colorAt(x: number, y: number): RGBA {
    return this.buf.get(x, y);
  }
}

export type Legend = Readonly<Record<string, readonly [RGBA, Mat] | null | undefined>>;

/** A pen draws into a layer relative to an origin, tagging pixels with a material. */
export class Pen {
  constructor(
    readonly layer: Layer,
    readonly ox: number,
    readonly oy: number,
    readonly m: Mat,
  ) {}

  as(m: Mat): Pen {
    return new Pen(this.layer, this.ox, this.oy, m);
  }

  moved(dx: number, dy: number): Pen {
    return new Pen(this.layer, this.ox + dx, this.oy + dy, this.m);
  }

  px(x: number, y: number, c: RGBA | null | undefined, m: Mat = this.m): this {
    if (c) this.layer.set(this.ox + x, this.oy + y, c, m);
    return this;
  }

  rect(x: number, y: number, w: number, h: number, c: RGBA, m: Mat = this.m): this {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.px(xx, yy, c, m);
    return this;
  }

  /** Horizontal run from x0 to x1 inclusive. */
  hspan(y: number, x0: number, x1: number, c: RGBA, m: Mat = this.m): this {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.px(x, y, c, m);
    return this;
  }

  /** Vertical run from y0 to y1 inclusive. */
  vspan(x: number, y0: number, y1: number, c: RGBA, m: Mat = this.m): this {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) this.px(x, y, c, m);
    return this;
  }

  /**
   * Stamp ASCII art. Each character is looked up in the legend; unknown characters, '.' and ' ' are skipped.
   * A legend entry of `null` erases the pixel.
   */
  art(x: number, y: number, rows: readonly string[], legend: Legend): this {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]!;
      for (let c = 0; c < row.length; c++) {
        const ch = row[c]!;
        if (ch === '.' || ch === ' ') continue;
        const entry = legend[ch];
        if (entry === undefined) continue;
        if (entry === null) {
          this.layer.erase(this.ox + x + c, this.oy + y + r);
          continue;
        }
        this.layer.set(this.ox + x + c, this.oy + y + r, entry[0], entry[1]);
      }
    }
    return this;
  }

  has(x: number, y: number): boolean {
    return this.layer.alphaAt(this.ox + x, this.oy + y) > 0;
  }

  matAt(x: number, y: number): number {
    return this.layer.matAt(this.ox + x, this.oy + y);
  }
}

/** ASCII-art block with its origin, used for hair masks and garment patterns. */
export interface ArtBlock {
  readonly x: number;
  readonly y: number;
  readonly rows: readonly string[];
}

/**
 * Build an ArtBlock from a template literal: blank lines are dropped and indentation removed; every row must
 * have the same width (validated eagerly so authoring mistakes fail at import time).
 */
export function block(x: number, y: number, text: string): ArtBlock {
  const rows = text
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r.length > 0);
  const w = rows[0]?.length ?? 0;
  for (const r of rows) if (r.length !== w) throw new Error(`art block rows must have equal width (${w}): "${r}"`);
  return { x, y, rows };
}
