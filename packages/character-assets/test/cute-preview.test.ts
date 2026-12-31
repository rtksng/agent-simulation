/**
 * Visual QA for the smooth "cute" renderer — writes packages/character-assets/preview/cute-*.png, only when
 * CHAR_PREVIEW=1:   CHAR_PREVIEW=1 npx vitest run packages/character-assets/test/cute-preview.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, type Canvas, type SKRSContext2D } from '@napi-rs/canvas';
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

const enabled = process.env.CHAR_PREVIEW === '1';
const OUT = fileURLToPath(new URL('../preview/', import.meta.url));
const BG = ['#eef3e4', '#e4ecd6'];

function save(name: string, canvas: Canvas): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}${name}`, canvas.toBuffer('image/png'));
}

type Cell = { d: AppearanceDescriptor; anim: string; dir: CuteDirection | 'front'; frame: number };

/** Grid of frames at `scale`, cells on a soft two-tone background. */
function grid(name: string, rows: Cell[][], scale: number, shadow = true): void {
  const cw = Math.ceil(CUTE_FRAME.width * scale);
  const ch = Math.ceil(CUTE_FRAME.height * scale);
  const cols = Math.max(...rows.map((r) => r.length));
  const canvas = createCanvas(cols * cw, rows.length * ch);
  const ctx = canvas.getContext('2d');
  rows.forEach((row, r) =>
    row.forEach((c, i) => {
      ctx.fillStyle = BG[(r + i) % 2]!;
      ctx.fillRect(i * cw, r * ch, cw, ch);
      drawCuteCharacter(ctx as unknown as CuteCtx, c.d, c.anim, c.dir, c.frame, i * cw + CUTE_FRAME.footX * scale, r * ch + CUTE_FRAME.footY * scale, scale, { shadow });
    }),
  );
  save(name, canvas);
}

const DIRS: CuteDirection[] = ['down', 'left', 'right', 'up'];
const chars = (): AppearanceDescriptor[] => [
  ...Array.from({ length: 12 }, (_, i) => appearanceFromSeed(i + 1)),
  npcAppearance('Barista Bo', '#e07a5f'),
  npcAppearance('Librarian Lu', '#5b8def'),
];

describe.skipIf(!enabled)('cute preview (CHAR_PREVIEW=1)', () => {
  it('contact sheet: 14 varied characters, idle in 4 directions + a walk cycle', () => {
    const rows = chars().map((d) => [
      ...DIRS.map((dir) => ({ d, anim: 'idle', dir, frame: 0 })),
      ...Array.from({ length: 8 }, (_, f) => ({ d, anim: 'walk', dir: 'down' as const, frame: f })),
    ]);
    grid('cute-contact-sheet.png', rows, 2.5);
    expect(rows.length).toBe(14);
  });

  it('every animation strip for two characters', () => {
    for (const [tag, d] of [
      ['a', appearanceFromSeed(5)],
      ['b', appearanceFromSeed(11)],
    ] as const) {
      const groups = [CUTE_ANIMATIONS.slice(0, 4), CUTE_ANIMATIONS.slice(4, 8), CUTE_ANIMATIONS.slice(8)];
      groups.forEach((g, gi) => {
        const strips = g.map((a) => renderCuteAnimation((w, h) => createCanvas(w, h), d, a.key, 2.5));
        const w = Math.max(...strips.map((s) => s.canvas.width));
        const h = strips.reduce((sum, s) => sum + s.canvas.height, 0);
        const sheet = createCanvas(w, h);
        const ctx = sheet.getContext('2d');
        ctx.fillStyle = BG[0]!;
        ctx.fillRect(0, 0, w, h);
        let y = 0;
        for (const s of strips) {
          ctx.drawImage(s.canvas, 0, y);
          y += s.canvas.height;
        }
        save(`cute-anim-${tag}-${gi + 1}.png`, sheet);
      });
    }
  });

  it('portraits', () => {
    const list = chars();
    const size = 128;
    const canvas = createCanvas(7 * size, 2 * size);
    const ctx = canvas.getContext('2d');
    list.forEach((d, i) => {
      const x = (i % 7) * size;
      const y = Math.floor(i / 7) * size;
      ctx.fillStyle = BG[i % 2]!;
      ctx.fillRect(x, y, size, size);
      ctx.save();
      ctx.translate(x, y);
      drawCutePortrait(ctx as unknown as CuteCtx, d, size);
      ctx.restore();
    });
    save('cute-portraits.png', canvas);
  });

  it('game-size composite on a plain floor', () => {
    const scale = 2;
    const canvas = createCanvas(760, 300);
    const ctx = canvas.getContext('2d') as SKRSContext2D;
    ctx.fillStyle = '#d9c7a3';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(120,90,60,0.18)';
    for (let x = 0; x < canvas.width; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    const list = chars();
    const anims: [string, CuteDirection | 'front', number][] = [
      ['idle', 'down', 0], ['walk', 'right', 2], ['talk', 'left', 1], ['work', 'down', 3], ['think', 'front', 2],
      ['read', 'front', 1], ['celebrate', 'front', 2], ['walk', 'up', 5], ['sit', 'down', 0], ['handshake', 'right', 1],
      ['run', 'left', 3], ['write', 'front', 4], ['interact', 'down', 3], ['idle', 'left', 2],
    ];
    list.forEach((d, i) => {
      const [anim, dir, f] = anims[i]!;
      const x = 50 + (i % 7) * 104;
      const y = 130 + Math.floor(i / 7) * 150;
      drawCuteCharacter(ctx as unknown as CuteCtx, d, anim, dir, f, x, y, scale);
    });
    save('cute-game-size.png', canvas);
  });

  it('review sheets: hairstyles, outfits, faces and accessories', () => {
    const DIR3: (CuteDirection | 'front')[] = ['down', 'left', 'up'];
    const hair = HAIR_STYLES.map((s, i) => ({ ...DEFAULT_APPEARANCE, hairStyle: s, hairColor: HAIR_COLORS[i % HAIR_COLORS.length]!, skinTone: SKIN_TONES[i % 6]! }));
    grid('cute-review-hair-1.png', [hair.slice(0, 4).flatMap((d) => DIR3.map((dir) => ({ d, anim: 'idle', dir, frame: 0 })))], 4);
    grid('cute-review-hair-2.png', [hair.slice(4, 8).flatMap((d) => DIR3.map((dir) => ({ d, anim: 'idle', dir, frame: 0 })))], 4);
    grid('cute-review-hair-3.png', [hair.slice(8).flatMap((d) => DIR3.map((dir) => ({ d, anim: 'idle', dir, frame: 0 })))], 4);
    const tops = TOP_STYLES.map((t, i) => ({ ...DEFAULT_APPEARANCE, topStyle: t, topColor: ['#e06c5a', '#4a90d9', '#7bc47f', '#9a6ad6', '#f0a04b', '#d672b0', '#ece6da', '#3d4a6b'][i]!, bottomStyle: BOTTOM_STYLES[i % 4]! }));
    grid('cute-review-tops.png', [tops.slice(0, 4).flatMap((d) => DIR3.map((dir) => ({ d, anim: 'idle', dir, frame: 0 }))), tops.slice(4).flatMap((d) => DIR3.map((dir) => ({ d, anim: 'idle', dir, frame: 0 })))], 3);
    const faces = [...GLASSES.map((g) => ({ ...DEFAULT_APPEARANCE, glasses: g })), ...FACIAL_HAIR.map((f) => ({ ...DEFAULT_APPEARANCE, facialHair: f, hairColor: 'dark_brown' as const }))];
    grid('cute-review-faces.png', [faces.flatMap((d) => [{ d, anim: 'idle', dir: 'down' as const, frame: 0 }, { d, anim: 'talk', dir: 'left' as const, frame: 0 }])].map((r) => r.slice(0, 18)), 3);
    const acc = ACCESSORIES.map((a) => ({ ...DEFAULT_APPEARANCE, accessory: a, hairStyle: 'bob' as const, accessoryColor: '#e05a5a' }));
    grid('cute-review-accessories.png', [acc.slice(0, 5).flatMap((d) => DIRS.map((dir) => ({ d, anim: 'idle', dir, frame: 0 }))), acc.slice(5).flatMap((d) => DIRS.map((dir) => ({ d, anim: 'idle', dir, frame: 0 })))], 2.5);
    const m = appearanceFromSeed(5);
    grid(
      'cute-review-motion.png',
      (['walk', 'run'] as const).flatMap((a) => (['left', 'down'] as const).map((dir) => Array.from({ length: 8 }, (_, f) => ({ d: m, anim: a, dir, frame: f })))),
      3.5,
    );
    grid(
      'cute-review-actions.png',
      [appearanceFromSeed(9), appearanceFromSeed(5)].flatMap((d) =>
        (['think', 'read', 'write', 'celebrate'] as const).map((a) => [0, 2, 4, 6].map((f) => ({ d, anim: a, dir: 'front' as const, frame: f }))),
      ).reduce<Cell[][]>((rows, r, i) => (i % 2 === 0 ? [...rows, r] : [...rows.slice(0, -1), [...rows[rows.length - 1]!, ...r]]), []),
      3.5,
    );
    grid('cute-review-front.png', [chars().slice(0, 7).map((d) => ({ d, anim: 'idle', dir: 'down' as const, frame: 0 })), chars().slice(7).map((d) => ({ d, anim: 'idle', dir: 'down' as const, frame: 0 }))], 4);
  });
});
