import { describe, expect, it } from 'vitest';
import type { PixelBuffer } from '@pixel/character-assets';
import type { PropAnimation, TileKind } from '@pixel/sim-core';
import { PROP_KINDS } from '@pixel/challenge-engine';
import {
  THEMES,
  TILE_KINDS,
  TILE_SIZE,
  defaultPropAnimation,
  defaultPropFootprint,
  hasPropPainter,
  paintProp,
  paintTile,
  resolveTheme,
  tileSignature,
  tileVariantCount,
} from '../src/art';

const THEME_KEYS = ['society', 'lounge', 'workshop', 'auditorium', 'detective', 'temple', 'library', 'garage', 'sports', 'lab', 'campus', 'council', 'command', 'studio', 'maze', 'park'];

const same = (a: PixelBuffer, b: PixelBuffer) => a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);
const visible = (b: PixelBuffer) => {
  let n = 0;
  for (let i = 3; i < b.data.length; i += 4) if (b.data[i]! > 0) n++;
  return n;
};
const alphaRange = (b: PixelBuffer) => {
  let min = 255;
  let max = 0;
  for (let i = 3; i < b.data.length; i += 4) {
    min = Math.min(min, b.data[i]!);
    max = Math.max(max, b.data[i]!);
  }
  return { min, max };
};

describe('themes', () => {
  it('defines all 16 theme palettes', () => {
    for (const k of THEME_KEYS) {
      expect(THEMES[k], k).toBeDefined();
      expect(THEMES[k]!.name).toBe(k);
      expect(THEMES[k]!.flowers.length).toBeGreaterThan(0);
    }
  });

  it('falls back to society for unknown themes', () => {
    expect(resolveTheme('no-such-theme').name).toBe('society');
    expect(same(paintTile('grass', 'no-such-theme', 1), paintTile('grass', 'society', 1))).toBe(true);
    const a = paintProp({ kind: 'sofa', w: 3, h: 1 }, 'no-such-theme').frames[0]!;
    const b = paintProp({ kind: 'sofa', w: 3, h: 1 }, 'society').frames[0]!;
    expect(same(a, b)).toBe(true);
  });
});

describe('paintTile', () => {
  it('paints every TileKind × theme × variant as a 16×16 tile (opaque, except void which is transparent)', () => {
    for (const theme of THEME_KEYS)
      for (const kind of TILE_KINDS)
        for (let v = 0; v < tileVariantCount(kind); v++) {
          const t = paintTile(kind, theme, v);
          expect(t.width).toBe(TILE_SIZE);
          expect(t.height).toBe(TILE_SIZE);
          const { min, max } = alphaRange(t);
          if (kind === 'void') expect(max, `${theme}/${kind}`).toBe(0);
          else expect(min, `${theme}/${kind}/${v}`).toBe(255);
        }
  });

  it('is deterministic for (kind, theme, variant, neighbours)', () => {
    const nb = { n: 'wall', s: 'grass', e: 'path', w: 'water' } as const;
    for (const kind of TILE_KINDS) {
      expect(same(paintTile(kind, 'park', 2, nb), paintTile(kind, 'park', 2, nb)), kind).toBe(true);
      expect(same(paintTile(kind, 'lab', 0), paintTile(kind, 'lab', 0)), kind).toBe(true);
    }
  });

  it('offers 1–4 variants, and variants differ', () => {
    for (const kind of TILE_KINDS) {
      const n = tileVariantCount(kind);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(4);
      if (n > 1) expect(same(paintTile(kind, 'society', 0), paintTile(kind, 'society', 1)), kind).toBe(false);
    }
  });

  it('wraps out-of-range and non-finite variants', () => {
    expect(same(paintTile('grass', 'society', tileVariantCount('grass') + 1), paintTile('grass', 'society', 1))).toBe(true);
    expect(same(paintTile('grass', 'society', -1), paintTile('grass', 'society', tileVariantCount('grass') - 1))).toBe(true);
    expect(same(paintTile('grass', 'society', Number.NaN), paintTile('grass', 'society', 0))).toBe(true);
  });

  it('draws a wall front face only when the south neighbour is open ground', () => {
    const run = { n: 'wall', e: 'wall', w: 'wall' } as const;
    const faced = paintTile('wall', 'society', 0, { ...run, s: 'floor_wood' });
    const capOnly = paintTile('wall', 'society', 0, { ...run, s: 'wall' });
    expect(same(faced, capOnly)).toBe(false);
    expect(tileSignature('wall', { ...run, s: 'floor_wood' })).toContain('face');
    expect(tileSignature('wall', { ...run, s: 'wall' })).not.toContain('face');
    expect(tileSignature('wall', { ...run, s: 'hedge' })).not.toContain('face');
    // map edge (missing neighbour) = more of the same: no face, no rim
    expect(tileSignature('wall', { n: 'wall', e: 'wall', w: 'wall' })).toBe('wall|');
    // rims where the wall meets something else
    expect(tileSignature('wall', { n: 'floor_wood', e: 'wall', w: 'grass', s: 'wall' })).toBe('wall|edge_n,edge_w');
  });

  it('adds neighbour-aware transitions and shadows to the ground', () => {
    const plain = paintTile('path', 'society', 0, { n: 'path', s: 'path', e: 'path', w: 'path' });
    const grassy = paintTile('path', 'society', 0, { n: 'grass', s: 'path', e: 'path', w: 'path' });
    expect(same(plain, grassy)).toBe(false);
    expect(tileSignature('path', { n: 'grass' })).toContain('grass_n');
    expect(tileSignature('floor_wood', { n: 'wall', w: 'hedge' })).toBe('floor_wood|shadow_n,shadow_w');
    expect(tileSignature('grass', { s: 'water' })).toContain('bank_s');
    expect(tileSignature('rug', { n: 'floor_wood', e: 'rug', s: 'rug', w: 'carpet' })).toBe('rug|edge_n,edge_w');
    expect(tileSignature('water', { n: 'grass', s: 'water', e: 'bridge', w: 'water' })).toBe('water|edge_n');
    expect(tileSignature('stage', { s: 'floor_wood' })).toContain('edge_s');
    expect(tileSignature('bridge', { e: 'water', w: 'water' })).toBe('bridge|rail_e,rail_w');
    // the neighbour set only matters through its signature
    const a = paintTile('floor_tile', 'lounge', 1, { n: 'wall', s: 'floor_tile', e: 'carpet', w: 'rug' });
    const b = paintTile('floor_tile', 'lounge', 1, { n: 'wall', s: 'grass', e: 'floor_wood', w: 'path' });
    expect(tileSignature('floor_tile', { n: 'wall', s: 'floor_tile', e: 'carpet', w: 'rug' })).toBe(tileSignature('floor_tile', { n: 'wall', s: 'grass', e: 'floor_wood', w: 'path' }));
    expect(same(a, b)).toBe(true);
  });

  it('paints unknown kinds instead of throwing', () => {
    const t = paintTile('lava' as TileKind, 'society', 0);
    expect(alphaRange(t).min).toBe(255);
  });
});

describe('paintProp', () => {
  const FOOTPRINTS: Array<[number, number]> = [
    [1, 1],
    [2, 1],
    [3, 2],
  ];

  it('has a dedicated painter for every PROP_KINDS kind', () => {
    expect(PROP_KINDS.filter((k) => !hasPropPainter(k))).toEqual([]);
  });

  it('paints every PROP_KINDS kind for 1×1, 2×1 and 3×2 footprints with consistent frames', () => {
    for (const kind of PROP_KINDS)
      for (const [w, h] of FOOTPRINTS) {
        const art = paintProp({ kind, w, h }, 'society');
        const label = `${kind} ${w}x${h}`;
        expect(art.frames.length, label).toBeGreaterThanOrEqual(1);
        const [f0] = art.frames;
        for (const f of art.frames) {
          expect(f.width, label).toBe(f0!.width);
          expect(f.height, label).toBe(f0!.height);
        }
        // the frame always contains the footprint
        expect(art.offsetX, label).toBeLessThanOrEqual(0);
        expect(art.offsetY, label).toBeLessThanOrEqual(0);
        expect(f0!.width + art.offsetX, label).toBeGreaterThanOrEqual(w * TILE_SIZE);
        expect(f0!.height + art.offsetY, label).toBeGreaterThanOrEqual(h * TILE_SIZE);
        expect(visible(f0!), label).toBeGreaterThan(0);
        expect(art.frameDurationMs, label).toBeGreaterThan(0);
      }
  });

  it('animated props return several frames that differ', () => {
    const anims: Array<[PropAnimation, number]> = [
      ['sway', 4],
      ['flicker', 4],
      ['glow', 4],
      ['screen', 4],
      ['water', 4],
      ['spin', 4],
      ['bob', 2],
    ];
    for (const kind of PROP_KINDS) {
      const [w, h] = defaultPropFootprint(kind);
      for (const [animation, n] of anims) {
        const art = paintProp({ kind, w, h, animation }, 'lounge');
        expect(art.frames.length, `${kind}/${animation}`).toBe(n);
        expect(art.frames.slice(1).some((f) => !same(f, art.frames[0]!)), `${kind}/${animation}`).toBe(true);
        expect(art.frameDurationMs).toBeGreaterThanOrEqual(120);
        expect(art.frameDurationMs).toBeLessThanOrEqual(460);
      }
    }
  });

  it('animates naturally-animated kinds by default and keeps static ones to a single frame', () => {
    for (const kind of PROP_KINDS) {
      const [w, h] = defaultPropFootprint(kind);
      const art = paintProp({ kind, w, h }, 'society');
      if (defaultPropAnimation(kind) === 'none') expect(art.frames.length, kind).toBe(1);
      else expect(art.frames.length, kind).toBeGreaterThan(1);
    }
    expect(defaultPropAnimation('portal')).toBe('glow');
    expect(defaultPropAnimation('fountain')).toBe('water');
    expect(defaultPropAnimation('sofa')).toBe('none');
    expect(paintProp({ kind: 'lamp_post', w: 1, h: 1, animation: 'none' }, 'society').frames.length).toBe(1);
  });

  it('is deterministic', () => {
    for (const kind of ['bookshelf', 'tree', 'notice_board', 'audience_seat', 'portal', 'npc']) {
      const a = paintProp({ kind, w: 2, h: 1, label: 'X' }, 'temple');
      const b = paintProp({ kind, w: 2, h: 1, label: 'X' }, 'temple');
      a.frames.forEach((f, i) => expect(same(f, b.frames[i]!), kind).toBe(true));
    }
  });

  it('uses the tint as the main accent colour', () => {
    const red = paintProp({ kind: 'armchair', w: 1, h: 1, tint: '#c96f6f' }, 'lounge').frames[0]!;
    const blue = paintProp({ kind: 'armchair', w: 1, h: 1, tint: '#6f8fc9' }, 'lounge').frames[0]!;
    expect(same(red, blue)).toBe(false);
    const npcA = paintProp({ kind: 'npc', w: 1, h: 1, tint: '#c96f6f', label: 'Mara' }, 'lounge');
    expect(npcA.frames.length).toBe(2);
    expect(npcA.frames[0]!.height + npcA.offsetY).toBeGreaterThanOrEqual(16);
    expect(-npcA.offsetY).toBeGreaterThanOrEqual(16);
  });

  it('extends tall art above the footprint (tree 1×1 → 32×40 at −8, −24)', () => {
    const tree = paintProp({ kind: 'tree', w: 1, h: 1 }, 'society');
    expect(tree.frames[0]!.width).toBe(32);
    expect(tree.frames[0]!.height).toBe(40);
    expect(tree.offsetX).toBe(-8);
    expect(tree.offsetY).toBe(-24);
    const shelf = paintProp({ kind: 'bookshelf', w: 2, h: 1 }, 'library');
    expect(shelf.offsetY).toBeLessThan(-16);
  });

  it('scales furniture to its footprint (wider/deeper footprints → bigger frames)', () => {
    const small = paintProp({ kind: 'table', w: 2, h: 1 }, 'society').frames[0]!;
    const big = paintProp({ kind: 'table', w: 4, h: 2 }, 'society').frames[0]!;
    expect(big.width).toBe(small.width + 32);
    expect(big.height).toBe(small.height + 16);
    const seats = paintProp({ kind: 'audience_seat', w: 10, h: 3, label: 'Shop owners' }, 'auditorium').frames[0]!;
    expect(seats.width).toBeGreaterThanOrEqual(160);
  });

  it('falls back to a labelled crate for unknown kinds', () => {
    expect(hasPropPainter('mystery_widget')).toBe(false);
    const art = paintProp({ kind: 'mystery_widget', w: 1, h: 1, label: 'Gizmo' }, 'garage');
    expect(art.frames.length).toBe(1);
    expect(visible(art.frames[0]!)).toBeGreaterThan(100);
    const anim = paintProp({ kind: 'mystery_widget', w: 2, h: 1, animation: 'glow' }, 'garage');
    expect(anim.frames.length).toBe(4);
    expect(same(anim.frames[0]!, anim.frames[1]!)).toBe(false);
  });

  it('ignores malformed tints and sizes', () => {
    const art = paintProp({ kind: 'sofa', w: 0, h: Number.NaN, tint: 'not-a-colour' }, 'society');
    expect(art.frames[0]!.width + art.offsetX).toBeGreaterThanOrEqual(16);
    expect(visible(art.frames[0]!)).toBeGreaterThan(0);
  });
});

describe('paintProp({ bakedText: false })', () => {
  type Placement = Parameters<typeof paintProp>[0];
  const TEXT_PROPS: Array<[Placement, string, RegExp]> = [
    [{ kind: 'sign', w: 3, h: 1, label: 'Cafe' }, 'society', /^Cafe$/],
    [{ kind: 'notice_board', w: 7, h: 1, label: 'Challenge Board' }, 'society', /^Challenge Board$/],
    [{ kind: 'scoreboard', w: 5, h: 1, label: 'Tournament scoreboard', animation: 'screen' }, 'society', /^Tournament scoreboard$/],
    [{ kind: 'banner', w: 6, h: 1, label: 'Wrenford Town Forum' }, 'auditorium', /^Wrenford Town Forum$/],
    [{ kind: 'crate', w: 2, h: 1, label: 'Fragile goods' }, 'garage', /^Fragile goods$/],
    [{ kind: 'tv', w: 3, h: 1 }, 'lounge', /^LIVE$/],
    [{ kind: 'countdown_clock', w: 2, h: 1 }, 'command', /^09:59$/],
    [{ kind: 'proposal_display', w: 4, h: 1 }, 'council', /^A$/],
    [{ kind: 'case_files', w: 1, h: 1 }, 'detective', /^Case files$/],
    [{ kind: 'activity_tent', w: 2, h: 2, label: 'Clubs fair' }, 'campus', /^Clubs fair$/],
    [{ kind: 'sign', w: 2, h: 1, label: 'EXIT', animation: 'glow' }, 'auditorium', /^EXIT$/],
    [{ kind: 'mystery_widget', w: 1, h: 1, label: 'Gizmo' }, 'garage', /^Gizmo$/],
  ];

  it('returns labels instead of painting bitmap text — frames differ from the baked ones only inside label boxes', () => {
    for (const [prop, theme, expected] of TEXT_PROPS) {
      const baked = paintProp(prop, theme);
      const plain = paintProp(prop, theme, { bakedText: false });
      const where = `${prop.kind} ${prop.label ?? ''}`;
      expect(baked.labels, where).toBeUndefined();
      expect(plain.labels?.length, where).toBeGreaterThan(0);
      expect(plain.labels!.some((l) => expected.test(l.text)), `${where}: ${JSON.stringify(plain.labels)}`).toBe(true);
      expect(plain.frames.length).toBe(baked.frames.length);
      expect([plain.offsetX, plain.offsetY]).toEqual([baked.offsetX, baked.offsetY]);
      const f0 = baked.frames[0]!;
      const p0 = plain.frames[0]!;
      for (const l of plain.labels!) {
        expect(l.width, where).toBeGreaterThan(0);
        expect(l.height, where).toBeGreaterThan(0);
        expect(l.color, where).toMatch(/^#[0-9a-f]{6}$/);
        expect(['left', 'center', 'right']).toContain(l.align);
        expect(l.x, where).toBeGreaterThanOrEqual(0);
        expect(l.y, where).toBeGreaterThanOrEqual(0);
        expect(l.x + l.width, where).toBeLessThanOrEqual(p0.width);
        expect(l.y + l.height, where).toBeLessThanOrEqual(p0.height);
      }
      // the only pixels that change are the removed glyphs, and they all sit inside the label boxes
      const inBox = (x: number, y: number) => plain.labels!.some((l) => x >= l.x && x < l.x + l.width && y >= l.y && y < l.y + l.height);
      let changed = 0;
      for (let y = 0; y < f0.height; y++)
        for (let x = 0; x < f0.width; x++) {
          const i = (y * f0.width + x) * 4;
          if (f0.data[i] === p0.data[i] && f0.data[i + 1] === p0.data[i + 1] && f0.data[i + 2] === p0.data[i + 2] && f0.data[i + 3] === p0.data[i + 3]) continue;
          changed++;
          expect(inBox(x, y), `${where}: changed pixel (${x},${y}) outside every label box`).toBe(true);
        }
      expect(changed, where).toBeGreaterThan(0);
    }
  });

  it('changes nothing for props without text, and stays deterministic', () => {
    for (const kind of PROP_KINDS) {
      const [w, h] = defaultPropFootprint(kind);
      const plain = paintProp({ kind, w, h }, 'society', { bakedText: false });
      const again = paintProp({ kind, w, h }, 'society', { bakedText: false });
      plain.frames.forEach((f, i) => expect(same(f, again.frames[i]!), kind).toBe(true));
      expect(JSON.stringify(plain.labels)).toBe(JSON.stringify(again.labels));
      if (plain.labels!.length === 0) {
        const baked = paintProp({ kind, w, h }, 'society');
        baked.frames.forEach((f, i) => expect(same(f, plain.frames[i]!), kind).toBe(true));
      }
    }
  });
});
