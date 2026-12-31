/**
 * Visual QA for the world art. Skipped unless ART_PREVIEW=1:
 *   PowerShell: $env:ART_PREVIEW='1'; npx vitest run packages/game-engine/test/art-preview.test.ts
 *   Bash:       ART_PREVIEW=1 npx vitest run packages/game-engine/test/art-preview.test.ts
 * Writes PNGs (nearest-neighbour upscaled) to packages/game-engine/preview/.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { PixelBuffer, hexToRgba } from '@pixel/character-assets';
import { LEGEND, PROP_KINDS, SOCIETY_ENVIRONMENT, getChallenge } from '@pixel/challenge-engine';
import { THEMES, TILE_KINDS, defaultPropAnimation, defaultPropFootprint, paintProp, paintTile, tileVariantCount } from '../src/art';
import { Layer, drawText } from '../src/art/util';
import { crop, encodePng, fill, renderEnvironment, renderTiles, scaleNearest } from './art-helpers';

const OUT = fileURLToPath(new URL('../preview/', import.meta.url));
const enabled = process.env.ART_PREVIEW === '1';

function save(name: string, buf: PixelBuffer, scale = 3): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}${name}.png`, encodePng(scale === 1 ? buf : scaleNearest(buf, scale)));
}

function label(buf: PixelBuffer, x: number, y: number, s: string, hex = '#f4efe4'): void {
  drawText(new Layer(buf), x, y, s.replace(/_/g, ' '), hexToRgba(hex));
}

/** A small map exercising neighbour transitions: rooms, rugs, carpet, doors, paths, pond + bridge, hedges, beds, stage. */
const DEMO = [
  'hhhhhhhhhhhhhhhhhhhhhhhh',
  'h,,,,,,,,,,,,,,,,,,,,,,h',
  'h,#########,,#######,*,h',
  'h,#.......#,,#_____#,*,h',
  'h,#.rrrr.c#,,#_mmm_#,,,h',
  'h,#.rrrr.c#,,#_mmm_#,,,h',
  'h,#.....cc#,,##_####,,,h',
  'h,####.####,,,,=,,,,,,,h',
  'h,,,,,=,,,,,,,,=,,,,,,,h',
  'h=====================,h',
  'h,,,::::,,dddd,,~~b~~,,h',
  'h,,,::::,,ggg,,~~b~~,,,h',
  'h,***,,,,,ggg,sss,pppp,h',
  'h,***,hhh,,,,,sss,pppp,h',
  'hhhhhhhhhhhhhhhhhhhhhhhh',
];

describe.skipIf(!enabled)('art previews', () => {
  it('tile swatches per theme (variants + neighbour transitions)', () => {
    for (const theme of Object.keys(THEMES)) {
      const kinds = TILE_KINDS;
      const colW = 50 + 4 * 17;
      const sw = 6 + colW * 2;
      const sh = 6 + Math.ceil(kinds.length / 2) * 18 + 8 + DEMO.length * 16 + 6;
      const out = new PixelBuffer(Math.max(sw, DEMO[0]!.length * 16 + 12), sh);
      fill(out, THEMES[theme]!.backdrop);
      kinds.forEach((kind, i) => {
        const x0 = 6 + (i % 2) * colW;
        const y0 = 6 + Math.floor(i / 2) * 18;
        label(out, x0, y0 + 6, kind);
        for (let v = 0; v < tileVariantCount(kind); v++) out.blit(paintTile(kind, theme, v), x0 + 50 + v * 17, y0);
      });
      const dy = 6 + Math.ceil(kinds.length / 2) * 18 + 8;
      renderTiles(out, DEMO, LEGEND, theme, 6, dy);
      save(`tiles-${theme}`, out);
    }
  });

  it('prop contact sheets (first frame, typical footprints)', () => {
    for (const theme of ['society', 'lounge', 'temple', 'command', 'park', 'auditorium']) {
      const maxW = 880;
      const placed: Array<{ kind: string; x: number; y: number; art: ReturnType<typeof paintProp> }> = [];
      let x = 8;
      let y = 8;
      let rowH = 0;
      for (const kind of [...PROP_KINDS, 'unknown_gizmo']) {
        const [w, h] = defaultPropFootprint(kind);
        const art = paintProp({ kind, w, h, label: kind === 'notice_board' ? 'Challenge Board' : kind === 'sign' ? 'Cafe' : kind.replace(/_/g, ' ') }, theme);
        const fw = art.frames[0]!.width;
        const fh = art.frames[0]!.height;
        const cellW = Math.max(fw, kind.length * 4) + 8;
        if (x + cellW > maxW) {
          x = 8;
          y += rowH + 12;
          rowH = 0;
        }
        placed.push({ kind, x, y, art });
        x += cellW;
        rowH = Math.max(rowH, fh);
      }
      const out = new PixelBuffer(maxW, y + rowH + 20);
      // floor under the props: the theme's wood floor
      for (let ty = 0; ty < out.height; ty += 16) for (let tx = 0; tx < out.width; tx += 16) out.blit(paintTile('floor_wood', theme, ((tx >> 4) * 7 + (ty >> 4) * 3) % 4), tx, ty);
      for (const p of placed) {
        out.blit(p.art.frames[0]!, p.x, p.y);
        label(out, p.x, p.y + p.art.frames[0]!.height + 2, p.kind, '#ffffff');
      }
      save(`props-${theme}`, out, 2);
    }
  });

  it('animation strips (all frames of every animated prop)', () => {
    const rows = PROP_KINDS.filter((k) => defaultPropAnimation(k) !== 'none');
    const arts = rows.map((kind) => {
      const [w, h] = defaultPropFootprint(kind);
      return { kind, art: paintProp({ kind, w, h, label: kind }, 'society') };
    });
    const cellW = Math.max(...arts.map((a) => a.art.frames[0]!.width)) + 6;
    const perRow = 3;
    const rowHs = arts.map((a) => a.art.frames[0]!.height + 12);
    const lines: number[] = [];
    for (let i = 0; i < arts.length; i += perRow) lines.push(Math.max(...rowHs.slice(i, i + perRow)));
    const out = new PixelBuffer(perRow * (cellW * 4 + 12) + 8, lines.reduce((a, b) => a + b, 8));
    fill(out, '#2a2a33');
    let y = 6;
    arts.forEach(({ kind, art }, i) => {
      const col = i % perRow;
      if (i > 0 && col === 0) y += lines[i / perRow - 1]!;
      const x0 = 6 + col * (cellW * 4 + 12);
      label(out, x0, y, `${kind} ${defaultPropAnimation(kind)}`);
      art.frames.forEach((f, k) => out.blit(f, x0 + k * cellW, y + 8));
    });
    save('anim-society', out, 2);
  });

  it('environment renders: society + all 15 challenges', () => {
    const society = renderEnvironment(SOCIETY_ENVIRONMENT);
    save('env-society', society, 3);
    // detail crops at 3× for close review
    const hw = Math.ceil(society.width / 2);
    const hh = Math.ceil(society.height / 2);
    save('env-society-nw', crop(society, 0, 0, hw, hh), 3);
    save('env-society-ne', crop(society, hw, 0, hw, hh), 3);
    save('env-society-sw', crop(society, 0, hh, hw, hh), 3);
    save('env-society-se', crop(society, hw, hh, hw, hh), 3);
    for (let n = 1; n <= 15; n++) {
      const env = getChallenge(n).environment;
      save(`env-c${String(n).padStart(2, '0')}-${env.theme}`, renderEnvironment(env), 3);
    }
  });
});
