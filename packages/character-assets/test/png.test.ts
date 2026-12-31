import { crc32 as zlibCrc32, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE } from '@pixel/shared';
import { PixelBuffer, composeCharacter } from '../src/index';
import { crc32, encodePng } from '../src/node/png';

/** Minimal PNG decoder for RGBA8 (all five filter types) used to verify the encoder round-trips. */
function decodePng(png: Buffer): { width: number; height: number; data: Uint8Array } {
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let off = 8;
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  const types: string[] = [];
  while (off < png.length) {
    const len = png.readUInt32BE(off);
    const type = png.toString('ascii', off + 4, off + 8);
    const data = png.subarray(off + 8, off + 8 + len);
    const crc = png.readUInt32BE(off + 8 + len);
    expect(crc).toBe(zlibCrc32(png.subarray(off + 4, off + 8 + len)) >>> 0);
    types.push(type);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      expect([...data.subarray(8)]).toEqual([8, 6, 0, 0, 0]);
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  expect(types[0]).toBe('IHDR');
  expect(types[types.length - 1]).toBe('IEND');
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const ft = raw[y * (stride + 1)]!;
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i]!;
      const a = i >= 4 ? out[y * stride + i - 4]! : 0;
      const b = y > 0 ? out[(y - 1) * stride + i]! : 0;
      const c = i >= 4 && y > 0 ? out[(y - 1) * stride + i - 4]! : 0;
      let pred = 0;
      if (ft === 1) pred = a;
      else if (ft === 2) pred = b;
      else if (ft === 3) pred = (a + b) >> 1;
      else if (ft === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + i] = (x + pred) & 0xff;
    }
  }
  return { width, height, data: out };
}

describe('encodePng (node-only)', () => {
  it('implements standard CRC-32', () => {
    const bytes = Buffer.from('123456789', 'ascii');
    expect(crc32(bytes)).toBe(0xcbf43926);
    expect(crc32(bytes)).toBe(zlibCrc32(bytes) >>> 0);
  });

  it('round-trips a small image with transparency exactly', () => {
    const img = new PixelBuffer(7, 5);
    img.rect(1, 1, 3, 2, [200, 40, 90, 255]).px(6, 4, [10, 220, 30, 128]).px(0, 0, [255, 255, 255, 1]);
    const decoded = decodePng(encodePng(img));
    expect(decoded.width).toBe(7);
    expect(decoded.height).toBe(5);
    expect(Buffer.from(decoded.data).equals(Buffer.from(img.data))).toBe(true);
  });

  it('round-trips a full sprite sheet', () => {
    const { sheet } = composeCharacter(DEFAULT_APPEARANCE);
    const png = encodePng(sheet);
    const decoded = decodePng(png);
    expect(decoded.width).toBe(sheet.width);
    expect(decoded.height).toBe(sheet.height);
    expect(Buffer.from(decoded.data).equals(Buffer.from(sheet.data))).toBe(true);
    expect(png.length).toBeLessThan(sheet.data.length / 4);
  });

  it('rejects inconsistent input', () => {
    expect(() => encodePng({ width: 2, height: 2, data: new Uint8Array(3) })).toThrow();
    expect(() => encodePng({ width: 0, height: 2, data: new Uint8Array(0) })).toThrow();
  });
});

describe('browser safety', () => {
  it('src/index.ts does not pull in Node modules', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = new URL('../src/', import.meta.url);
    const rootPath = decodeURIComponent(root.pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) {
          if (f !== 'node') walk(p);
        } else if (p.endsWith('.ts')) files.push(p);
      }
    };
    walk(rootPath);
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/from ['"](node:|fs|path|zlib|crypto)['"/]/);
      expect(src, f).not.toMatch(/from ['"]\.\/node\//);
    }
  });
});
