/**
 * Minimal RGBA pixel buffer with drawing primitives. Pure TypeScript (no DOM), so the same painters run in Node
 * (to produce cached PNG sprite sheets) and in the browser (to create Phaser textures).
 */

export type RGBA = [number, number, number, number];

export function hexToRgba(hex: string, alpha = 255): RGBA {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

export function rgbaToHex([r, g, b]: RGBA): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Lighten (amount > 0) or darken (amount < 0) a color by mixing toward white/black. */
export function shade(color: RGBA | string, amount: number): RGBA {
  const c = typeof color === 'string' ? hexToRgba(color) : color;
  const t = amount < 0 ? 0 : 255;
  const p = Math.min(1, Math.abs(amount));
  return [Math.round(c[0] + (t - c[0]) * p), Math.round(c[1] + (t - c[1]) * p), Math.round(c[2] + (t - c[2]) * p), c[3]];
}

/** Mix two colors (t = 0 → a, t = 1 → b). */
export function mix(a: RGBA | string, b: RGBA | string, t: number): RGBA {
  const x = typeof a === 'string' ? hexToRgba(a) : a;
  const y = typeof b === 'string' ? hexToRgba(b) : b;
  return [0, 1, 2, 3].map((i) => Math.round(x[i]! + (y[i]! - x[i]!) * t)) as RGBA;
}

export class PixelBuffer {
  readonly data: Uint8ClampedArray;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  private c(color: RGBA | string): RGBA {
    return typeof color === 'string' ? hexToRgba(color) : color;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Set a pixel, alpha-blending over what is already there. */
  px(x: number, y: number, color: RGBA | string): this {
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this.inBounds(x, y)) return this;
    const [r, g, b, a] = this.c(color);
    const i = (y * this.width + x) * 4;
    if (a >= 255) {
      this.data[i] = r;
      this.data[i + 1] = g;
      this.data[i + 2] = b;
      this.data[i + 3] = 255;
      return this;
    }
    if (a <= 0) return this;
    const da = this.data[i + 3]! / 255;
    const sa = a / 255;
    const oa = sa + da * (1 - sa);
    this.data[i] = Math.round((r * sa + this.data[i]! * da * (1 - sa)) / oa);
    this.data[i + 1] = Math.round((g * sa + this.data[i + 1]! * da * (1 - sa)) / oa);
    this.data[i + 2] = Math.round((b * sa + this.data[i + 2]! * da * (1 - sa)) / oa);
    this.data[i + 3] = Math.round(oa * 255);
    return this;
  }

  get(x: number, y: number): RGBA {
    const i = (y * this.width + x) * 4;
    return [this.data[i]!, this.data[i + 1]!, this.data[i + 2]!, this.data[i + 3]!];
  }

  clear(x: number, y: number): this {
    if (!this.inBounds(x, y)) return this;
    const i = (y * this.width + x) * 4;
    this.data[i] = this.data[i + 1] = this.data[i + 2] = this.data[i + 3] = 0;
    return this;
  }

  rect(x: number, y: number, w: number, h: number, color: RGBA | string): this {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.px(xx, yy, color);
    return this;
  }

  /** Rectangle outline. */
  frame(x: number, y: number, w: number, h: number, color: RGBA | string): this {
    this.hline(x, y, w, color).hline(x, y + h - 1, w, color);
    this.vline(x, y, h, color).vline(x + w - 1, y, h, color);
    return this;
  }

  hline(x: number, y: number, len: number, color: RGBA | string): this {
    return this.rect(x, y, len, 1, color);
  }

  vline(x: number, y: number, len: number, color: RGBA | string): this {
    return this.rect(x, y, 1, len, color);
  }

  /** Bresenham line. */
  line(x0: number, y0: number, x1: number, y1: number, color: RGBA | string): this {
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.px(x0, y0, color);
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

  /** Filled ellipse centred at (cx, cy) with radii rx, ry. */
  ellipse(cx: number, cy: number, rx: number, ry: number, color: RGBA | string): this {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny <= 1) this.px(x, y, color);
      }
    return this;
  }

  circle(cx: number, cy: number, r: number, color: RGBA | string): this {
    return this.ellipse(cx, cy, r, r, color);
  }

  /** Checkerboard dither fill (classic pixel-art texture). */
  dither(x: number, y: number, w: number, h: number, color: RGBA | string, phase = 0): this {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if ((xx + yy + phase) % 2 === 0) this.px(xx, yy, color);
    return this;
  }

  /** Copy another buffer onto this one (alpha-blended), optionally mirrored horizontally. */
  blit(src: PixelBuffer, dx: number, dy: number, opts: { flipX?: boolean } = {}): this {
    for (let y = 0; y < src.height; y++)
      for (let x = 0; x < src.width; x++) {
        const c = src.get(opts.flipX ? src.width - 1 - x : x, y);
        if (c[3] > 0) this.px(dx + x, dy + y, c);
      }
    return this;
  }

  /** Draw a 1-px outline around every opaque pixel that touches transparency (sprite outline). */
  outline(color: RGBA | string): this {
    const col = this.c(color);
    const mark: number[] = [];
    for (let y = 0; y < this.height; y++)
      for (let x = 0; x < this.width; x++) {
        if (this.get(x, y)[3] > 0) continue;
        const neighbours = [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ];
        if (neighbours.some(([nx, ny]) => this.inBounds(nx!, ny!) && this.get(nx!, ny!)[3] > 128)) mark.push(x, y);
      }
    for (let i = 0; i < mark.length; i += 2) this.px(mark[i]!, mark[i + 1]!, col);
    return this;
  }

  clone(): PixelBuffer {
    const b = new PixelBuffer(this.width, this.height);
    b.data.set(this.data);
    return b;
  }
}

/** Deterministic per-pixel noise in [0,1) for texture variation. */
export function noise2(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
