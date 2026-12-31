import { describe, expect, it } from 'vitest';
import { SOCIETY_ENVIRONMENT, getChallenge } from '@pixel/challenge-engine';
import { createHdUpscaler, hdWorkerSource } from '../src/hd/upscale';
import { crop, renderEnvironment } from './art-helpers';

type Img = { width: number; height: number; data: Uint8ClampedArray };

function image(w: number, h: number, f: (x: number, y: number) => [number, number, number, number]): Img {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) data.set(f(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}

const px = (img: Img, x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.length === b.length && a.every((v, i) => v === b[i]);

describe('HD upscaler', () => {
  const hd = createHdUpscaler();

  it('returns width·f × height·f RGBA for factors 2, 3 and 4 (any size, including 1×1 and empty)', () => {
    const img = image(7, 5, (x, y) => [x * 30, y * 50, 90, 255]);
    for (const f of [2, 3, 4] as const) {
      const out = hd.upscale(img.width, img.height, img.data, f);
      expect(out.width).toBe(7 * f);
      expect(out.height).toBe(5 * f);
      expect(out.data.length).toBe(7 * f * 5 * f * 4);
      expect(out.data).toBeInstanceOf(Uint8ClampedArray);
    }
    expect(hd.upscale(1, 1, new Uint8ClampedArray([10, 20, 30, 255]), 3).data.length).toBe(9 * 4);
    expect(hd.upscale(0, 4, new Uint8ClampedArray(0), 2)).toMatchObject({ width: 0, height: 8 });
    expect(() => hd.upscale(2, 2, new Uint8ClampedArray(16), 5 as 2)).toThrow(/factor/);
    expect(() => hd.upscale(4, 4, new Uint8ClampedArray(8), 2)).toThrow();
  });

  it('is deterministic (same upscaler, fresh upscaler, any call order)', () => {
    const img = image(23, 17, (x, y) => [(x * 37 + y * 11) % 256, (x * x + y * 3) % 256, (x ^ y) * 9, (x + y) % 5 === 0 ? 0 : 255]);
    const a = hd.upscale(img.width, img.height, img.data, 3);
    hd.upscale(5, 5, new Uint8ClampedArray(100).fill(77), 4);
    const b = hd.upscale(img.width, img.height, img.data, 3);
    const c = createHdUpscaler().upscale(img.width, img.height, img.data, 3);
    expect(same(a.data, b.data)).toBe(true);
    expect(same(a.data, c.data)).toBe(true);
  });

  it('keeps flat areas exactly flat (opaque and semi-transparent)', () => {
    for (const colour of [
      [90, 140, 200, 255],
      [200, 30, 120, 128],
      [7, 250, 3, 1],
    ] as Array<[number, number, number, number]>) {
      const img = image(10, 7, () => colour);
      for (const f of [2, 3, 4] as const) {
        const out = hd.upscale(10, 7, img.data, f);
        for (let i = 0; i < out.data.length; i += 4) expect(Array.from(out.data.subarray(i, i + 4))).toEqual(colour);
      }
    }
  });

  it('turns a hard diagonal edge into intermediate tones (no staircase)', () => {
    const img = image(16, 16, (x, y) => (x > y ? [230, 40, 40, 255] : [40, 60, 220, 255]));
    const out = hd.upscale(16, 16, img.data, 3);
    let mixed = 0;
    for (let i = 0; i < out.data.length; i += 4) {
      const r = out.data[i]!;
      const b = out.data[i + 2]!;
      if (r > 60 && r < 210 && b > 60 && b < 200) mixed++;
    }
    expect(mixed).toBeGreaterThan(30);
    // far from the edge the colours are untouched
    expect(px(out, 45, 2)).toEqual([230, 40, 40, 255]);
    expect(px(out, 2, 45)).toEqual([40, 60, 220, 255]);
  });

  it('smooths transparent edges without dark fringes or leaking hidden RGB', () => {
    // a red disc on a transparent background whose invisible pixels carry bright green RGB
    const img = image(18, 18, (x, y) => ((x - 8.5) ** 2 + (y - 8.5) ** 2 < 36 ? [220, 60, 40, 255] : [0, 255, 0, 0]));
    const out = hd.upscale(18, 18, img.data, 3);
    let partial = 0;
    for (let i = 0; i < out.data.length; i += 4) {
      const a = out.data[i + 3]!;
      if (a === 0) continue;
      if (a < 255) partial++;
      expect(out.data[i]!).toBeGreaterThanOrEqual(214);
      expect(out.data[i + 1]!).toBeLessThanOrEqual(66);
      expect(out.data[i + 2]!).toBeLessThanOrEqual(46);
    }
    expect(partial).toBeGreaterThan(20);
  });

  it('melts checkerboard dithering into an even tone', () => {
    const img = image(14, 14, (x, y) => ((x + y) % 2 === 0 ? [240, 240, 240, 255] : [20, 20, 20, 255]));
    const out = hd.upscale(14, 14, img.data, 3);
    for (let y = 9; y < out.height - 9; y++)
      for (let x = 9; x < out.width - 9; x++) {
        const v = out.data[(y * out.width + x) * 4]!;
        expect(Math.abs(v - 130)).toBeLessThanOrEqual(12);
      }
  });

  it('runs as a self-contained Web Worker (message in → transferred result out, errors reported)', () => {
    const posted: Array<{ msg: Record<string, unknown>; transfer?: unknown[] }> = [];
    const self: { onmessage?: (ev: { data: unknown }) => void; postMessage: (msg: Record<string, unknown>, transfer?: unknown[]) => void } = {
      postMessage: (msg, transfer) => posted.push({ msg, transfer }),
    };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    new Function('self', hdWorkerSource())(self);
    const img = image(9, 6, (x, y) => [x * 25, y * 40, 128, x === y ? 0 : 255]);
    self.onmessage!({ data: { id: 7, width: 9, height: 6, data: img.data, factor: 3 } });
    const { msg, transfer } = posted[0]!;
    expect(msg.id).toBe(7);
    expect(msg.width).toBe(27);
    expect(msg.height).toBe(18);
    const direct = hd.upscale(9, 6, img.data, 3);
    expect(same(msg.data as Uint8ClampedArray, direct.data)).toBe(true);
    expect(transfer?.[0]).toBe((msg.data as Uint8ClampedArray).buffer);
    self.onmessage!({ data: { id: 8, width: 1, height: 1, data: new Uint8ClampedArray(4), factor: 5 } });
    expect(posted[1]!.msg).toMatchObject({ id: 8, error: expect.stringContaining('factor') });
  });

  it('is fast enough (benchmark with HD_BENCH=1: 480×320 room ×3 < 400 ms, 896×576 society ×3 < 1.5 s)', () => {
    const room = crop(renderEnvironment(getChallenge(3).environment, 0), 0, 0, 480, 320);
    const society = renderEnvironment(SOCIETY_ENVIRONMENT, 0);
    const best = (img: { width: number; height: number; data: Uint8ClampedArray }) => {
      let t = Infinity;
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        hd.upscale(img.width, img.height, img.data, 3);
        t = Math.min(t, performance.now() - t0);
      }
      return t;
    };
    hd.upscale(room.width, room.height, room.data, 3); // JIT warm-up
    const tRoom = best(room);
    const tSociety = best(society);
    console.log(`HD ×3 timings: room 480×320 ${tRoom.toFixed(0)} ms, society 896×576 ${tSociety.toFixed(0)} ms`);
    // Timing depends on machine load (the full suite runs files in parallel). The strict budgets are a benchmark
    // (HD_BENCH=1); normal runs only guard against pathological slowdowns.
    const strict = process.env.HD_BENCH === '1';
    expect(tRoom).toBeLessThan(strict ? 400 : 2000);
    expect(tSociety).toBeLessThan(strict ? 1500 : 8000);
  });
});
