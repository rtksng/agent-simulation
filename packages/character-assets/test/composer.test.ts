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
  SPRITE_FRAME_SIZE,
  TOP_STYLES,
  spriteSheetLayout,
} from '@pixel/shared';
import {
  PORTRAIT_SIZE,
  type PixelBuffer,
  appearanceFromSeed,
  composeCharacter,
  composeFrame,
  composePortrait,
  cropBuffer,
  flipBufferX,
} from '../src/index';

const F = SPRITE_FRAME_SIZE;
const layout = spriteSheetLayout();
const base = composeCharacter(DEFAULT_APPEARANCE);

function cell(sheet: PixelBuffer, row: number, col: number): PixelBuffer {
  return cropBuffer(sheet, col * F, row * F, F, F);
}

function opaqueCount(b: PixelBuffer): number {
  let n = 0;
  for (let i = 3; i < b.data.length; i += 4) if (b.data[i]! > 0) n++;
  return n;
}

function same(a: PixelBuffer, b: PixelBuffer): boolean {
  if (a.data.length !== b.data.length) return false;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

/** Lowest row holding a fully opaque pixel (the ground shadow is translucent, the figure + outline are not). */
function lowestOpaqueRow(b: PixelBuffer): number {
  for (let y = b.height - 1; y >= 0; y--) for (let x = 0; x < b.width; x++) if (b.get(x, y)[3] === 255) return y;
  return -1;
}

describe('composeCharacter: sheet layout', () => {
  it('sheet size equals spriteSheetLayout()', () => {
    expect(base.layout).toEqual(layout);
    expect(base.sheet.width).toBe(layout.width);
    expect(base.sheet.height).toBe(layout.height);
    expect(base.sheet.width).toBe(layout.columns * F);
    expect(base.sheet.height).toBe(layout.rows.length * F);
  });

  it('every used frame has pixels and transparent corners; unused cells are empty', () => {
    for (const row of layout.rows) {
      for (let col = 0; col < layout.columns; col++) {
        const c = cell(base.sheet, row.row, col);
        if (col >= row.frames) {
          expect(opaqueCount(c), `${row.animation}/${row.direction} unused col ${col}`).toBe(0);
          continue;
        }
        expect(opaqueCount(c), `${row.animation}/${row.direction} frame ${col}`).toBeGreaterThan(150);
        for (const [x, y] of [
          [0, 0],
          [F - 1, 0],
          [0, F - 1],
          [F - 1, F - 1],
        ] as const) {
          expect(c.get(x, y)[3], `${row.animation}/${row.direction} frame ${col} corner ${x},${y}`).toBe(0);
        }
      }
    }
  });

  it('feet sit on the same baseline in every grounded frame (only celebrate jumps)', () => {
    const baselines = new Set<number>();
    for (const row of layout.rows) {
      for (let f = 0; f < row.frames; f++) {
        const y = lowestOpaqueRow(cell(base.sheet, row.row, f));
        if (row.animation === 'celebrate') {
          expect(y).toBeLessThanOrEqual(30);
          expect(y).toBeGreaterThanOrEqual(27);
        } else {
          baselines.add(y);
        }
      }
    }
    expect([...baselines]).toEqual([30]);
  });

  it('is deterministic for the same descriptor', () => {
    const again = composeCharacter({ ...DEFAULT_APPEARANCE });
    expect(same(again.sheet, base.sheet)).toBe(true);
    const seeded = appearanceFromSeed(42);
    expect(same(composeCharacter(seeded).sheet, composeCharacter(appearanceFromSeed(42)).sheet)).toBe(true);
  });

  it('hex colour case does not change the output', () => {
    const upper = composeCharacter({ ...DEFAULT_APPEARANCE, topColor: DEFAULT_APPEARANCE.topColor.toUpperCase() });
    expect(same(upper.sheet, base.sheet)).toBe(true);
  });

  it('different descriptors produce different pixels', () => {
    const variants: Partial<AppearanceDescriptor>[] = [
      { hairStyle: 'afro' },
      { hairStyle: 'ponytail' },
      { glasses: 'round' },
      { glasses: 'sunglasses' },
      { facialHair: 'beard' },
      { accessory: 'cap' },
      { topStyle: 'hoodie' },
      { topColor: '#e06c5a' },
      { bottomStyle: 'skirt' },
      { skinTone: 'deep' },
      { hairColor: 'pink' },
      { eyeColor: 'green' },
    ];
    for (const v of variants) {
      const other = composeCharacter({ ...DEFAULT_APPEARANCE, ...v });
      expect(same(other.sheet, base.sheet), JSON.stringify(v)).toBe(false);
    }
  });

  it('animations actually animate: every row has distinct frames, motion rows change on every frame', () => {
    const everyFrame = new Set(['walk', 'run', 'talk', 'work', 'interact', 'handshake', 'think', 'read', 'write', 'celebrate']);
    for (const d of [DEFAULT_APPEARANCE, appearanceFromSeed(5), { ...DEFAULT_APPEARANCE, hairStyle: 'long' as const }]) {
      const { sheet } = composeCharacter(d);
      for (const row of layout.rows) {
        const frames = Array.from({ length: row.frames }, (_, f) => cell(sheet, row.row, f));
        const distinct = frames.filter((fr, i) => frames.findIndex((g) => same(g, fr)) === i).length;
        expect(distinct, `${row.animation}/${row.direction}`).toBeGreaterThanOrEqual(2);
        if (everyFrame.has(row.animation)) {
          for (let f = 0; f < frames.length; f++) {
            const next = frames[(f + 1) % frames.length]!;
            expect(same(frames[f]!, next), `${row.animation}/${row.direction} frame ${f}→${(f + 1) % frames.length}`).toBe(false);
          }
        }
      }
    }
  });

  it('right-facing frames mirror left-facing ones for a symmetric look', () => {
    for (const anim of ['idle', 'walk', 'run', 'sit', 'work']) {
      const left = layout.rows.find((r) => r.animation === anim && r.direction === 'left')!;
      const right = layout.rows.find((r) => r.animation === anim && r.direction === 'right')!;
      for (let f = 0; f < left.frames; f++) {
        expect(same(flipBufferX(cell(base.sheet, left.row, f)), cell(base.sheet, right.row, f)), `${anim} ${f}`).toBe(true);
      }
    }
  });

  it('one-sided accessories are handled per side instead of blindly mirrored', () => {
    const d: AppearanceDescriptor = { ...DEFAULT_APPEARANCE, accessory: 'flower', accessoryColor: '#e05a5a' };
    const left = composeFrame(d, 'idle', 'left', 0);
    const right = composeFrame(d, 'idle', 'right', 0);
    expect(same(flipBufferX(left), right)).toBe(false);
  });

  it('composeFrame matches the corresponding sheet cell', () => {
    for (const [anim, dir, f] of [
      ['idle', 'down', 0],
      ['walk', 'left', 2],
      ['celebrate', 'front', 1],
      ['sit', 'up', 1],
    ] as const) {
      const row = layout.rows.find((r) => r.animation === anim && r.direction === dir)!;
      expect(same(composeFrame(DEFAULT_APPEARANCE, anim, dir, f), cell(base.sheet, row.row, f))).toBe(true);
    }
  });

  it('renders every enum value of every descriptor field without throwing', () => {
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
    for (const [field, values] of fields) {
      for (const value of values) {
        const d = { ...DEFAULT_APPEARANCE, [field]: value } as AppearanceDescriptor;
        const { sheet } = composeCharacter(d);
        expect(opaqueCount(sheet), `${field}=${value}`).toBeGreaterThan(5000);
      }
    }
  });

  it('survives hostile input (unknown enums, bad colours) by falling back to defaults', () => {
    const weird = { ...DEFAULT_APPEARANCE, hairStyle: 'mohawk', topColor: 'blue', glasses: 'monocle' } as unknown as AppearanceDescriptor;
    expect(() => composeCharacter(weird)).not.toThrow();
  });
});

describe('composePortrait', () => {
  it('is a deterministic, non-empty 48×48 bust with transparent corners', () => {
    for (const d of [DEFAULT_APPEARANCE, appearanceFromSeed(3), { ...DEFAULT_APPEARANCE, hairStyle: 'afro' as const, accessory: 'beanie' as const }]) {
      const p = composePortrait(d);
      expect(p.width).toBe(PORTRAIT_SIZE);
      expect(p.height).toBe(PORTRAIT_SIZE);
      expect(opaqueCount(p)).toBeGreaterThan(800);
      expect(p.get(0, 0)[3]).toBe(0);
      expect(p.get(PORTRAIT_SIZE - 1, 0)[3]).toBe(0);
      expect(same(p, composePortrait(d))).toBe(true);
    }
    expect(same(composePortrait(DEFAULT_APPEARANCE), composePortrait({ ...DEFAULT_APPEARANCE, glasses: 'square' }))).toBe(false);
  });
});
