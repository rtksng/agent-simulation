import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import {
  ACCESSORIES,
  type AppearanceDescriptor,
  BOTTOM_STYLES,
  DEFAULT_APPEARANCE,
  EYE_COLORS,
  FACIAL_HAIR,
  GLASSES,
  HAIR_COLORS,
  HAIR_STYLES,
  SKIN_TONES,
  SPRITE_ANIMATIONS,
  TOP_STYLES,
} from '@pixel/shared';
import {
  CUTE_ANIMATIONS,
  CUTE_FRAME,
  type CuteCtx,
  type CuteDirection,
  appearanceFromSeed,
  drawCuteCharacter,
  drawCutePortrait,
  npcAppearance,
  renderCuteAnimation,
} from '../src/index';

const SCALE = 3;
const CW = Math.ceil(CUTE_FRAME.width * SCALE);
const CH = Math.ceil(CUTE_FRAME.height * SCALE);
const BASELINE = CUTE_FRAME.footY * SCALE;
const MARGIN = 24;
const DIRS: CuteDirection[] = ['down', 'left', 'right', 'up'];

/** Render one frame into a cell with a transparent margin around it; returns RGBA pixels of the whole canvas. */
function frame(d: AppearanceDescriptor, anim: string, dir: CuteDirection | 'front', f: number, shadow = false): Uint8ClampedArray {
  const canvas = createCanvas(CW + MARGIN * 2, CH + MARGIN * 2);
  const ctx = canvas.getContext('2d');
  drawCuteCharacter(ctx as unknown as CuteCtx, d, anim, dir, f, MARGIN + CUTE_FRAME.footX * SCALE, MARGIN + BASELINE, SCALE, { shadow });
  return ctx.getImageData(0, 0, CW + MARGIN * 2, CH + MARGIN * 2).data;
}

const W = CW + MARGIN * 2;
const H = CH + MARGIN * 2;

function opaque(px: Uint8ClampedArray, x: number, y: number, min = 128): boolean {
  return px[(y * W + x) * 4 + 3]! >= min;
}

function count(px: Uint8ClampedArray, min = 128): number {
  let n = 0;
  for (let i = 3; i < px.length; i += 4) if (px[i]! >= min) n++;
  return n;
}

function lowestRow(px: Uint8ClampedArray): number {
  for (let y = H - 1; y >= 0; y--) for (let x = 0; x < W; x++) if (opaque(px, x, y)) return y - MARGIN;
  return -1;
}

function same(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function spec(anim: string): { frames: number; directional: boolean } {
  return CUTE_ANIMATIONS.find((a) => a.key === anim)!;
}

const LOOKS: AppearanceDescriptor[] = [
  DEFAULT_APPEARANCE,
  appearanceFromSeed(5),
  { ...DEFAULT_APPEARANCE, hairStyle: 'afro', accessory: 'beanie', topStyle: 'dress', bottomStyle: 'jeans' },
  { ...DEFAULT_APPEARANCE, hairStyle: 'bun', accessory: 'headphones', glasses: 'round', facialHair: 'beard' },
  { ...DEFAULT_APPEARANCE, hairStyle: 'spiky', accessory: 'cap', topStyle: 'hoodie', bottomStyle: 'shorts' },
];

describe('cute renderer: API', () => {
  it('mirrors the sprite animation keys and directionality with smoother cycles', () => {
    expect(CUTE_ANIMATIONS.map((a) => a.key)).toEqual(SPRITE_ANIMATIONS.map((a) => a.key));
    for (const a of CUTE_ANIMATIONS) {
      const s = SPRITE_ANIMATIONS.find((x) => x.key === a.key)!;
      expect(a.directional).toBe(s.directional);
      expect(a.repeat).toBe(true);
      expect(a.frames).toBe(a.key === 'sit' ? 4 : 8);
      expect(a.frameRate).toBeGreaterThan(0);
    }
    expect(CUTE_FRAME.footX).toBe(CUTE_FRAME.width / 2);
    expect(CUTE_FRAME.footY).toBeLessThan(CUTE_FRAME.height);
    expect(CUTE_FRAME.footY).toBeGreaterThan(CUTE_FRAME.height * 0.85);
  });

  it('renderCuteAnimation lays frames out as documented', () => {
    const walk = renderCuteAnimation((w, h) => createCanvas(w, h), DEFAULT_APPEARANCE, 'walk', 2);
    expect(walk.rows).toEqual(['down', 'left', 'right', 'up']);
    expect(walk.frames).toBe(8);
    expect(walk.cellW).toBe(Math.ceil(CUTE_FRAME.width * 2));
    expect(walk.canvas.width).toBe(walk.cellW * 8);
    expect(walk.canvas.height).toBe(walk.cellH * 4);
    expect(walk.frameRate).toBe(spec('walk') && CUTE_ANIMATIONS.find((a) => a.key === 'walk')!.frameRate);
    const think = renderCuteAnimation((w, h) => createCanvas(w, h), DEFAULT_APPEARANCE, 'think', 2);
    expect(think.rows).toEqual(['front']);
    const unknown = renderCuteAnimation((w, h) => createCanvas(w, h), DEFAULT_APPEARANCE, 'moonwalk', 1);
    expect(unknown.frames).toBe(8);
    expect(unknown.rows.length).toBe(4);
  });
});

describe('cute renderer: frames', () => {
  it('every frame is non-empty and stays inside its CUTE_FRAME cell (no bleeding into atlas neighbours)', () => {
    for (const d of LOOKS) {
      for (const a of CUTE_ANIMATIONS) {
        const dirs: (CuteDirection | 'front')[] = a.directional ? DIRS : ['front'];
        for (const dir of dirs)
          for (let f = 0; f < a.frames; f++) {
            const px = frame(d, a.key, dir, f, true);
            expect(count(px), `${a.key}/${dir}/${f}`).toBeGreaterThan(2500);
            for (let y = 0; y < H; y++)
              for (let x = 0; x < W; x++) {
                const inside = x >= MARGIN && x < MARGIN + CW && y >= MARGIN && y < MARGIN + CH;
                if (!inside && opaque(px, x, y, 8)) throw new Error(`${a.key}/${dir}/${f} paints outside its cell at ${x - MARGIN},${y - MARGIN}`);
              }
          }
      }
    }
  });

  it('feet sit on the baseline in every grounded frame; celebrate hops above it', () => {
    for (const d of LOOKS.slice(0, 3)) {
      const grounded: number[] = [];
      for (const a of CUTE_ANIMATIONS) {
        const dirs: (CuteDirection | 'front')[] = a.directional ? DIRS : ['front'];
        for (const dir of dirs)
          for (let f = 0; f < a.frames; f++) {
            const y = lowestRow(frame(d, a.key, dir, f));
            if (a.key === 'celebrate') expect(y, `celebrate ${f}`).toBeLessThanOrEqual(BASELINE + 3);
            else grounded.push(y);
          }
      }
      expect(Math.min(...grounded)).toBeGreaterThanOrEqual(BASELINE);
      expect(Math.max(...grounded)).toBeLessThanOrEqual(BASELINE + 3);
      // The hop really leaves the ground on its airborne frames.
      expect(lowestRow(frame(d, 'celebrate', 'front', 2))).toBeLessThan(BASELINE - 4);
    }
  });

  it('is deterministic', () => {
    for (const d of LOOKS.slice(0, 3))
      for (const [a, dir, f] of [
        ['walk', 'left', 3],
        ['celebrate', 'front', 2],
        ['idle', 'up', 5],
      ] as const)
        expect(same(frame(d, a, dir, f, true), frame({ ...d }, a, dir, f, true))).toBe(true);
  });

  it('frames within a cycle differ from one frame to the next', () => {
    for (const d of LOOKS.slice(0, 2)) {
      for (const a of CUTE_ANIMATIONS) {
        const dirs: (CuteDirection | 'front')[] = a.directional ? DIRS : ['front'];
        for (const dir of dirs) {
          const frames = Array.from({ length: a.frames }, (_, f) => frame(d, a.key, dir, f));
          for (let f = 0; f < a.frames; f++) {
            expect(same(frames[f]!, frames[(f + 1) % a.frames]!), `${a.key}/${dir} ${f}→${(f + 1) % a.frames}`).toBe(false);
          }
        }
      }
    }
  });

  it('right-facing frames mirror left-facing ones (one-sided items excepted)', () => {
    const d: AppearanceDescriptor = { ...DEFAULT_APPEARANCE, hairStyle: 'long', glasses: 'square', topStyle: 'jacket' };
    for (const a of CUTE_ANIMATIONS.filter((x) => x.directional && x.key !== 'handshake')) {
      for (let f = 0; f < a.frames; f += 3) {
        const l = frame(d, a.key, 'left', f);
        const r = frame(d, a.key, 'right', f);
        let bad = 0;
        let total = 0;
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            const j = (y * W + (W - 1 - x)) * 4;
            if (l[i + 3]! < 8 && r[j + 3]! < 8) continue;
            total++;
            const diff = Math.abs(l[i]! - r[j]!) + Math.abs(l[i + 1]! - r[j + 1]!) + Math.abs(l[i + 2]! - r[j + 2]!) + Math.abs(l[i + 3]! - r[j + 3]!);
            if (diff > 48) bad++;
          }
        expect(bad / total, `${a.key} ${f}`).toBeLessThan(0.01);
      }
    }
    // The offered hand and one-sided accessories are deliberately not mirrored.
    const flower = { ...DEFAULT_APPEARANCE, accessory: 'flower' as const };
    const l = frame(flower, 'idle', 'left', 0);
    const r = frame(flower, 'idle', 'right', 0);
    let diffs = 0;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const j = (y * W + (W - 1 - x)) * 4;
        let sum = 0;
        for (let c = 0; c < 4; c++) sum += Math.abs(l[i + c]! - r[j + c]!);
        if (sum > 96) diffs++;
      }
    expect(diffs).toBeGreaterThan(40);
  });

  it('renders every descriptor value without throwing', () => {
    const fields: [keyof AppearanceDescriptor, readonly string[]][] = [
      ['skinTone', SKIN_TONES],
      ['hairStyle', HAIR_STYLES],
      ['hairColor', HAIR_COLORS],
      ['facialHair', FACIAL_HAIR],
      ['glasses', GLASSES],
      ['eyeColor', EYE_COLORS],
      ['topStyle', TOP_STYLES],
      ['bottomStyle', BOTTOM_STYLES],
      ['accessory', ACCESSORIES],
    ];
    for (const [field, values] of fields)
      for (const value of values) {
        const d = { ...DEFAULT_APPEARANCE, [field]: value } as AppearanceDescriptor;
        for (const [a, dir, f] of [
          ['idle', 'down', 0],
          ['idle', 'left', 0],
          ['idle', 'right', 0],
          ['idle', 'up', 0],
          ['walk', 'left', 2],
          ['sit', 'down', 1],
          ['think', 'front', 1],
          ['read', 'front', 4],
          ['write', 'front', 2],
          ['celebrate', 'front', 2],
        ] as const)
          expect(count(frame(d, a, dir, f)), `${field}=${value} ${a}/${dir}`).toBeGreaterThan(2500);
      }
    const weird = { ...DEFAULT_APPEARANCE, hairStyle: 'mohawk', topColor: 'blue' } as unknown as AppearanceDescriptor;
    expect(() => frame(weird, 'idle', 'down', 0)).not.toThrow();
    expect(count(frame(npcAppearance('Barista Bo', '#e07a5f'), 'talk', 'down', 2))).toBeGreaterThan(2500);
  });
});

describe('cute portrait', () => {
  it('fills its box on a transparent background', () => {
    for (const d of [DEFAULT_APPEARANCE, ...LOOKS.slice(2), appearanceFromSeed(7)]) {
      const size = 96;
      const canvas = createCanvas(size, size);
      const ctx = canvas.getContext('2d');
      drawCutePortrait(ctx as unknown as CuteCtx, d, size);
      const px = ctx.getImageData(0, 0, size, size).data;
      let minX = size;
      let maxX = -1;
      let minY = size;
      let maxY = -1;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++)
          if (px[(y * size + x) * 4 + 3]! > 128) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          }
      const w = maxX - minX + 1;
      const h = maxY - minY + 1;
      expect(Math.max(w, h)).toBeGreaterThanOrEqual(size * 0.9);
      expect(maxY).toBe(size - 1);
      expect(px[3]).toBe(0);
      expect(px[(size - 1) * 4 + 3]).toBe(0);
    }
  });
});

describe('cute renderer: performance', () => {
  it('draws a frame at scale 3 quickly (Skia CPU; browsers are faster)', () => {
    const canvas = createCanvas(CW, CH);
    const ctx = canvas.getContext('2d') as unknown as CuteCtx;
    const d = appearanceFromSeed(9);
    drawCuteCharacter(ctx, d, 'walk', 'down', 0, CW / 2, BASELINE, SCALE);
    const n = 120;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) drawCuteCharacter(ctx, d, 'walk', DIRS[i % 4]!, i % 8, CW / 2, BASELINE, SCALE);
    const ms = (performance.now() - t0) / n;
    console.log(`cute frame: ${ms.toFixed(3)} ms`);
    expect(ms).toBeLessThan(10);
  });
});
