/**
 * Test helpers for the world-art previews: a tiny PNG encoder (node:zlib deflate + inline CRC32, RGBA 8-bit),
 * nearest-neighbour scaling and an environment renderer (tiles + props, sorted by depth).
 */
import { deflateSync } from 'node:zlib';
import { PixelBuffer, hexToRgba } from '@pixel/character-assets';
import type { EnvironmentDefinition, TileKind } from '@pixel/sim-core';
import { THEMES, TILE_SIZE, paintProp, paintTile, tileSignature, tileVariantAt, type TileNeighbors } from '../src/art';

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

export function encodePng(buf: PixelBuffer): Buffer {
  const { width: w, height: h } = buf;
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    for (let i = 0; i < stride; i++) raw[y * (stride + 1) + 1 + i] = buf.data[y * stride + i]!;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

export function scaleNearest(src: PixelBuffer, k: number): PixelBuffer {
  const out = new PixelBuffer(src.width * k, src.height * k);
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++) {
      const si = (Math.floor(y / k) * src.width + Math.floor(x / k)) * 4;
      const di = (y * out.width + x) * 4;
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  return out;
}

export function crop(src: PixelBuffer, x0: number, y0: number, w: number, h: number): PixelBuffer {
  const out = new PixelBuffer(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      const sy = y0 + y;
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
      const si = (sy * src.width + sx) * 4;
      const di = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) out.data[di + k] = src.data[si + k]!;
    }
  return out;
}

export function fill(buf: PixelBuffer, hex: string): void {
  const c = hexToRgba(hex);
  for (let i = 0; i < buf.data.length; i += 4) {
    buf.data[i] = c[0];
    buf.data[i + 1] = c[1];
    buf.data[i + 2] = c[2];
    buf.data[i + 3] = 255;
  }
}

/** Render a tile map (rows of legend codes) into `out` at (ox, oy). */
export function renderTiles(out: PixelBuffer, rows: string[], legend: Record<string, { kind: TileKind }>, theme: string, ox = 0, oy = 0): void {
  const kindAt = (x: number, y: number): TileKind | undefined => {
    const ch = rows[y]?.[x];
    return ch === undefined ? undefined : (legend[ch]?.kind ?? 'void');
  };
  const cache = new Map<string, PixelBuffer>();
  for (let y = 0; y < rows.length; y++)
    for (let x = 0; x < rows[y]!.length; x++) {
      const kind = kindAt(x, y)!;
      const nb: TileNeighbors = { n: kindAt(x, y - 1), s: kindAt(x, y + 1), e: kindAt(x + 1, y), w: kindAt(x - 1, y) };
      const v = tileVariantAt(kind, x, y);
      const key = `${v}|${tileSignature(kind, nb)}`;
      let tile = cache.get(key);
      if (!tile) {
        tile = paintTile(kind, theme, v, nb);
        cache.set(key, tile);
      }
      out.blit(tile, ox + x * TILE_SIZE, oy + y * TILE_SIZE);
    }
}

/** Props in draw order: by depth (bottom edge), 'above' layer last. */
export function sortedProps(env: EnvironmentDefinition): EnvironmentDefinition['props'] {
  return [...env.props].sort((a, b) => {
    const la = a.layer === 'above' ? 1 : 0;
    const lb = b.layer === 'above' ? 1 : 0;
    return la - lb || a.y + a.h - (b.y + b.h) || a.x - b.x;
  });
}

/** Full environment render: backdrop margin, tiles, then props by depth (frame 0), 'above' layer last. */
export function renderEnvironment(env: EnvironmentDefinition, margin = 24, opts: { bakedText?: boolean; props?: boolean } = {}): PixelBuffer {
  const out = new PixelBuffer(env.width * TILE_SIZE + margin * 2, env.height * TILE_SIZE + margin * 2);
  fill(out, (THEMES[env.theme] ?? THEMES.society!).backdrop);
  renderTiles(out, env.tiles, env.legend, env.theme, margin, margin);
  if (opts.props === false) return out;
  for (const p of sortedProps(env)) {
    // (At runtime NPCs are drawn as composed characters; the preview uses the stand-in chibi painter.)
    const art = paintProp(p, env.theme, { bakedText: opts.bakedText });
    out.blit(art.frames[0]!, margin + p.x * TILE_SIZE + art.offsetX, margin + p.y * TILE_SIZE + art.offsetY);
  }
  return out;
}

type Upscaler = { upscale(w: number, h: number, d: Uint8ClampedArray, f: 2 | 3 | 4): { width: number; height: number; data: Uint8ClampedArray } };

export function upscaleBuffer(hd: Upscaler, src: PixelBuffer, f: 2 | 3 | 4): PixelBuffer {
  const r = hd.upscale(src.width, src.height, new Uint8ClampedArray(src.data), f);
  const out = new PixelBuffer(r.width, r.height);
  out.data.set(r.data);
  return out;
}

/**
 * HD render the way the game composites it: the tile layer is smoothed as one image, every prop frame is smoothed
 * on its own (transparent background), then everything is composited at f× (no baked pixel text).
 */
export function renderEnvironmentHd(env: EnvironmentDefinition, hd: Upscaler, f: 2 | 3 | 4 = 3, margin = 24): PixelBuffer {
  const base = renderEnvironment(env, margin, { props: false });
  const out = upscaleBuffer(hd, base, f);
  for (const p of sortedProps(env)) {
    const art = paintProp(p, env.theme, { bakedText: false });
    const big = upscaleBuffer(hd, art.frames[0]!, f);
    out.blit(big, (margin + p.x * TILE_SIZE + art.offsetX) * f, (margin + p.y * TILE_SIZE + art.offsetY) * f);
  }
  return out;
}

export function sideBySide(a: PixelBuffer, b: PixelBuffer, gap = 12, bg = '#101014'): PixelBuffer {
  const out = new PixelBuffer(a.width + gap + b.width, Math.max(a.height, b.height));
  fill(out, bg);
  out.blit(a, 0, 0);
  out.blit(b, a.width + gap, 0);
  return out;
}
