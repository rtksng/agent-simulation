/**
 * Browser-safe whole-image helpers on PixelBuffer: crop, nearest-neighbour upscale, mirror, Scale2x smoothing,
 * and sprite-sheet frame extraction.
 */
import { SPRITE_FRAME_SIZE, type SpriteDirection, type spriteSheetLayout } from '@pixel/shared';
import { PixelBuffer } from './pixel';

/** Copy a rectangle out of a buffer (areas outside the source stay transparent). */
export function cropBuffer(src: PixelBuffer, x: number, y: number, w: number, h: number): PixelBuffer {
  const out = new PixelBuffer(w, h);
  for (let yy = 0; yy < h; yy++)
    for (let xx = 0; xx < w; xx++) {
      const sx = x + xx;
      const sy = y + yy;
      if (!src.inBounds(sx, sy)) continue;
      const si = (sy * src.width + sx) * 4;
      const di = (yy * w + xx) * 4;
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  return out;
}

/** Nearest-neighbour integer upscale (crisp pixel art). */
export function upscaleNearest(src: PixelBuffer, factor: number): PixelBuffer {
  const f = Math.max(1, Math.floor(factor));
  const out = new PixelBuffer(src.width * f, src.height * f);
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++) {
      const si = (Math.floor(y / f) * src.width + Math.floor(x / f)) * 4;
      const di = (y * out.width + x) * 4;
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  return out;
}

/** Mirror a buffer horizontally. */
export function flipBufferX(src: PixelBuffer): PixelBuffer {
  const out = new PixelBuffer(src.width, src.height);
  for (let y = 0; y < src.height; y++)
    for (let x = 0; x < src.width; x++) {
      const si = (y * src.width + (src.width - 1 - x)) * 4;
      const di = (y * src.width + x) * 4;
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  return out;
}

/** Copy pixels verbatim (no blending) from src into dst at (dx, dy). */
export function pasteBuffer(dst: PixelBuffer, src: PixelBuffer, dx: number, dy: number): void {
  for (let y = 0; y < src.height; y++)
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      const ty = dy + y;
      if (!dst.inBounds(tx, ty)) continue;
      const si = (y * src.width + x) * 4;
      const di = (ty * dst.width + tx) * 4;
      dst.data[di] = src.data[si]!;
      dst.data[di + 1] = src.data[si + 1]!;
      dst.data[di + 2] = src.data[si + 2]!;
      dst.data[di + 3] = src.data[si + 3]!;
    }
}

function samePixel(d: Uint8ClampedArray, i: number, j: number): boolean {
  return d[i] === d[j] && d[i + 1] === d[j + 1] && d[i + 2] === d[j + 2] && d[i + 3] === d[j + 3];
}

/** Scale2x / AdvMAME2x: doubles resolution while rounding off diagonal staircases (good for portraits). */
export function scale2x(src: PixelBuffer): PixelBuffer {
  const w = src.width;
  const h = src.height;
  const out = new PixelBuffer(w * 2, h * 2);
  const d = src.data;
  const idx = (x: number, y: number): number => (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4;
  const put = (x: number, y: number, si: number): void => {
    const di = (y * out.width + x) * 4;
    out.data[di] = d[si]!;
    out.data[di + 1] = d[si + 1]!;
    out.data[di + 2] = d[si + 2]!;
    out.data[di + 3] = d[si + 3]!;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = idx(x, y);
      const a = idx(x, y - 1);
      const b = idx(x + 1, y);
      const c = idx(x - 1, y);
      const dd = idx(x, y + 1);
      let e0 = p;
      let e1 = p;
      let e2 = p;
      let e3 = p;
      if (!samePixel(d, c, b) && !samePixel(d, a, dd)) {
        if (samePixel(d, a, c)) e0 = a;
        if (samePixel(d, a, b)) e1 = b;
        if (samePixel(d, dd, c)) e2 = c;
        if (samePixel(d, dd, b)) e3 = dd;
      }
      put(2 * x, 2 * y, e0);
      put(2 * x + 1, 2 * y, e1);
      put(2 * x, 2 * y + 1, e2);
      put(2 * x + 1, 2 * y + 1, e3);
    }
  return out;
}

/** Extract one frame from a composed sheet by animation key, direction and frame index. */
export function extractFrame(
  sheet: PixelBuffer,
  layout: ReturnType<typeof spriteSheetLayout>,
  animation: string,
  direction: SpriteDirection | 'front',
  frame: number,
): PixelBuffer {
  const row =
    layout.rows.find((r) => r.animation === animation && r.direction === direction) ??
    layout.rows.find((r) => r.animation === animation);
  if (!row) throw new Error(`unknown animation "${animation}"`);
  const f = Math.max(0, Math.min(row.frames - 1, frame));
  return cropBuffer(sheet, f * SPRITE_FRAME_SIZE, row.row * SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE);
}
