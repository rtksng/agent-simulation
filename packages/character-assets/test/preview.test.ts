/**
 * Visual QA: renders preview PNGs into packages/character-assets/preview/ — only when CHAR_PREVIEW=1.
 *   CHAR_PREVIEW=1 npx vitest run packages/character-assets/test/preview.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCESSORIES,
  type AppearanceDescriptor,
  BOTTOM_STYLES,
  DEFAULT_APPEARANCE,
  FACIAL_HAIR,
  GLASSES,
  HAIR_COLORS,
  HAIR_STYLES,
  SKIN_TONES,
  TOP_STYLES,
} from '@pixel/shared';
import {
  PixelBuffer,
  appearanceFromSeed,
  composeCharacter,
  composePortrait,
  extractFrame,
  hexToRgba,
  upscaleNearest,
} from '../src/index';
import { encodePng } from '../src/node/png';

const enabled = process.env.CHAR_PREVIEW === '1';
const OUT = fileURLToPath(new URL('../preview/', import.meta.url));

const BG_A = hexToRgba('#cfe0b4');
const BG_B = hexToRgba('#c3d6a6');

/** Lay out cells (rows of equal-size buffers) on a soft two-tone background, scaled with nearest-neighbour. */
function grid(rows: PixelBuffer[][], scale: number, gap = 2): PixelBuffer {
  const cw = rows[0]![0]!.width;
  const ch = rows[0]![0]!.height;
  const cols = Math.max(...rows.map((r) => r.length));
  const img = new PixelBuffer(cols * (cw + gap) + gap, rows.length * (ch + gap) + gap);
  img.rect(0, 0, img.width, img.height, hexToRgba('#8fa77a'));
  rows.forEach((row, r) =>
    row.forEach((cell, c) => {
      const x = gap + c * (cw + gap);
      const y = gap + r * (ch + gap);
      img.rect(x, y, cw, ch, (r + c) % 2 === 0 ? BG_A : BG_B);
      img.blit(cell, x, y);
    }),
  );
  return upscaleNearest(img, scale);
}

function save(name: string, buf: PixelBuffer): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}${name}`, encodePng(buf));
}

function frames(d: AppearanceDescriptor, spec: readonly (readonly [string, string, number])[]): PixelBuffer[] {
  const { sheet, layout } = composeCharacter(d);
  return spec.map(([anim, dir, f]) => extractFrame(sheet, layout, anim, dir as 'down', f));
}

const WALK = (['down', 'left', 'right', 'up'] as const).flatMap((dir) => [0, 1, 2, 3].map((f) => ['walk', dir, f] as const));
const FRONT_ONLY = (['think', 'read', 'write', 'celebrate'] as const).flatMap((a) => [0, 1, 2, 3].map((f) => [a, 'front', f] as const));

describe.skipIf(!enabled)('character preview (CHAR_PREVIEW=1)', () => {
  it('contact sheet: 12 seeded characters — idle, walk ×4 directions, front-only animations', () => {
    const rows = Array.from({ length: 12 }, (_, i) =>
      frames(appearanceFromSeed(i + 1), [['idle', 'down', 0], ...WALK, ...FRONT_ONLY]),
    );
    save('contact-sheet.png', grid(rows, 4));
    expect(rows.length).toBe(12);
  });

  it('full sprite sheet of one character (1× and 3×)', () => {
    const { sheet } = composeCharacter(appearanceFromSeed(3));
    save('sheet-full.png', sheet);
    const bg = new PixelBuffer(sheet.width, sheet.height);
    for (let y = 0; y < sheet.height; y += 32) for (let x = 0; x < sheet.width; x += 32) bg.rect(x, y, 32, 32, ((x + y) / 32) % 2 === 0 ? BG_A : BG_B);
    bg.blit(sheet, 0, 0);
    save('sheet-full-3x.png', upscaleNearest(bg, 3));
  });

  it('review sheets: views, hairstyles, outfits, accessories, animations, portraits', () => {
    const chars = Array.from({ length: 12 }, (_, i) => appearanceFromSeed(i + 1));
    const DIRS4 = [['idle', 'down', 0], ['idle', 'left', 0], ['idle', 'right', 0], ['idle', 'up', 0]] as const;
    /** Save cells as rows of 12 at 6× (fits a ~2500 px wide viewer without downscaling). */
    const saveRows = (name: string, cells: PixelBuffer[], perRow = 12, scale = 6): void => {
      const rows: PixelBuffer[][] = [];
      for (let i = 0; i < cells.length; i += perRow) rows.push(cells.slice(i, i + perRow));
      save(name, grid(rows, scale));
    };
    saveRows('review-views-a.png', chars.slice(0, 6).flatMap((d) => frames(d, DIRS4)));
    saveRows('review-views-b.png', chars.slice(6).flatMap((d) => frames(d, DIRS4)));
    const hairCells = HAIR_STYLES.flatMap((style, i) =>
      frames({ ...DEFAULT_APPEARANCE, hairStyle: style, hairColor: HAIR_COLORS[i % HAIR_COLORS.length]!, skinTone: SKIN_TONES[i % 6]! }, DIRS4),
    );
    saveRows('review-hair-a.png', hairCells.slice(0, 24));
    saveRows('review-hair-b.png', hairCells.slice(24));
    const topColors = ['#e06c5a', '#4a90d9', '#7bc47f', '#9a6ad6', '#f0a04b', '#d672b0', '#ece6da', '#3d4a6b'];
    const topCells = TOP_STYLES.flatMap((t, i) =>
      frames({ ...DEFAULT_APPEARANCE, topStyle: t, topColor: topColors[i]!, bottomStyle: BOTTOM_STYLES[i % 4]! }, [['idle', 'down', 0], ['idle', 'left', 0], ['idle', 'up', 0]]),
    );
    saveRows('review-tops.png', topCells);
    const accCells = ACCESSORIES.flatMap((acc) =>
      frames({ ...DEFAULT_APPEARANCE, accessory: acc, hairStyle: 'bob', accessoryColor: '#e05a5a' }, DIRS4),
    );
    saveRows('review-accessories.png', accCells);
    const faceCells = [
      ...GLASSES.flatMap((g) => frames({ ...DEFAULT_APPEARANCE, glasses: g }, [['idle', 'down', 0], ['idle', 'left', 0]])),
      ...FACIAL_HAIR.flatMap((f) => frames({ ...DEFAULT_APPEARANCE, facialHair: f, hairColor: 'dark_brown' }, [['idle', 'down', 0], ['talk', 'left', 0]])),
    ];
    saveRows('review-faces.png', faceCells, 9);
    const d = appearanceFromSeed(5);
    const anim = (a: string, dir: string): PixelBuffer[] => frames(d, [0, 1, 2, 3].map((f) => [a, dir, f] as const));
    const animCells = ['idle', 'walk', 'run', 'sit', 'talk', 'work', 'interact', 'handshake'].flatMap((a) => [
      ...anim(a, 'down').slice(0, a === 'sit' ? 2 : 4),
      ...anim(a, 'left').slice(0, a === 'sit' ? 2 : 4),
      ...anim(a, 'up').slice(0, a === 'sit' ? 2 : 4),
    ]);
    saveRows('review-animations-a.png', animCells.slice(0, 48));
    saveRows('review-animations-b.png', [...animCells.slice(48), ...frames(d, FRONT_ONLY)]);
    const ports = chars.map((c) => composePortrait(c));
    save('portraits.png', grid([ports.slice(0, 6), ports.slice(6)], 6));
    expect(ports[0]!.width).toBe(48);
  });
});
