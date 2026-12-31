/**
 * Plants, trees, water features and outdoor / park / sports-field props.
 */
import { PixelBuffer, type RGBA } from '@pixel/character-assets';
import { Layer, Rng, lerp, withAlpha, type Ramp } from '../util';
import { animates, centerText, halo, panel, post, pulse, slab, sway, type PropCtx, type PropSpec } from './kit';

/** Paint into a scratch layer, then copy into the body with a per-row horizontal shift (sway). */
function swayed(c: PropCtx, draw: (L: Layer) => void, shiftFor: (y: number) => number): void {
  const tmp = new Layer(new PixelBuffer(c.b.buf.width, c.b.buf.height), c.b.ox, c.b.oy);
  draw(tmp);
  const src = tmp.buf;
  for (let Y = 0; Y < src.height; Y++) {
    const dx = shiftFor(Y - c.b.oy);
    for (let X = 0; X < src.width; X++) {
      const i = (Y * src.width + X) * 4;
      if (src.data[i + 3]! === 0) continue;
      c.b.buf.px(X + dx, Y, [src.data[i]!, src.data[i + 1]!, src.data[i + 2]!, src.data[i + 3]!]);
    }
  }
}

/** A leaf: small ellipse with a light top-left and darker underside. */
function leaf(L: Layer, x: number, y: number, rx: number, ry: number, r: Ramp): void {
  L.ellipse(x, y + 0.5, rx, ry, r.d1);
  L.ellipse(x - 0.4, y, rx - 0.3, ry - 0.3, r.b);
  L.px(Math.floor(x - rx / 2), Math.floor(y - ry / 2), r.l1);
  if (rx >= 3) L.px(Math.floor(x - rx / 2) + 1, Math.floor(y - ry / 2), r.l1);
}

/** Leafy canopy: union of blobs, shaded in leaf clumps lit from the top-left. */
function canopy(L: Layer, blobs: Array<[number, number, number, number]>, r: Ramp, seed: number, extra?: (x: number, y: number) => RGBA | null): void {
  const inside = (x: number, y: number) => blobs.some(([bx, by, rx, ry]) => Layer.inEllipse(x, y, bx, by, rx, ry));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [bx, by, rx, ry] of blobs) {
    minX = Math.min(minX, Math.floor(bx - rx));
    maxX = Math.max(maxX, Math.ceil(bx + rx));
    minY = Math.min(minY, Math.floor(by - ry));
    maxY = Math.max(maxY, Math.ceil(by + ry));
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const hw = Math.max(1, (maxX - minX) / 2);
  const hh = Math.max(1, (maxY - minY) / 2);
  const rnd = new Rng(seed);
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      if (!inside(x, y)) continue;
      // clump-level lighting
      const kx = Math.floor((x - minX + ((Math.floor((y - minY) / 3) % 2) * 2)) / 4);
      const ky = Math.floor((y - minY) / 3);
      const ccx = minX + kx * 4 + 1.5;
      const ccy = minY + ky * 3 + 1;
      const light = -((ccx - cx) / hw) * 0.55 - ((ccy - cy) / hh) * 0.85 + (((kx * 7 + ky * 13 + seed) % 5) - 2) * 0.12;
      let tone = light > 0.55 ? 2 : light > 0.05 ? 1 : light > -0.55 ? 0 : -1;
      const lx = (x - minX + ((Math.floor((y - minY) / 3) % 2) * 2)) % 4;
      const ly = (y - minY) % 3;
      if (lx === 0 && ly === 0) tone += 1;
      else if (lx === 3 && ly === 2) tone -= 1;
      if (!inside(x, y + 2) || !inside(x, y + 1)) tone = Math.min(tone, -1);
      if (!inside(x, y + 1)) tone = -2;
      const col = tone >= 3 ? r.l2 : tone === 2 ? r.l1 : tone === 1 ? r.b : tone === 0 ? lerp(r.b, r.d1, 0.5) : tone === -1 ? r.d1 : r.d2;
      L.set(x, y, col);
      const e = extra?.(x, y);
      if (e) L.set(x, y, e);
    }
  for (let i = 0; i < 6; i++) {
    const x = Math.round(cx - hw * 0.5 + rnd.range(-hw * 0.3, hw * 0.4));
    const y = Math.round(cy - hh * 0.55 + rnd.range(-hh * 0.25, hh * 0.3));
    if (inside(x, y)) L.set(x, y, r.l2);
  }
}

function fountainBasin(c: PropCtx, dry: boolean): void {
  const { b: L, g: G, W, H, frame: f } = c;
  const st = c.R(c.t.stoneProp);
  const wt = c.R(c.t.water);
  const cx = W / 2;
  const rx = W / 2 - 1;
  const ry = Math.min(H * 0.34, rx * 0.62);
  const cy = H - ry - 5;
  c.s.soft(cx + 2, cy + ry * 0.6, rx, ry * 0.75);
  L.ellipse(cx, cy + 4, rx, ry, st.d2);
  L.ellipse(cx, cy + 3, rx, ry, st.d1);
  L.ellipse(cx, cy + 2, rx, ry, st.b);
  L.ellipse(cx, cy, rx, ry, st.l1);
  // stone joints on the front face
  for (let i = 1; i < 8; i++) {
    const x = Math.round(cx - rx + (i * 2 * rx) / 8);
    const dx = (x + 0.5 - cx) / rx;
    const yb = Math.round(cy + ry * Math.sqrt(Math.max(0, 1 - dx * dx)));
    L.px(x, yb + 1, st.d2).px(x, yb + 2, st.d2);
  }
  const irx = rx - 3;
  const iry = ry - 2.5;
  if (!dry) {
    L.ellipse(cx, cy, irx, iry, wt.b);
    // shadowed back wall of the basin
    for (let x = Math.floor(cx - irx); x <= Math.ceil(cx + irx); x++) {
      let top = 9999;
      for (let y = Math.floor(cy - iry); y <= Math.ceil(cy + iry); y++) if (Layer.inEllipse(x, y, cx, cy, irx, iry)) top = Math.min(top, y);
      if (top < 9999) L.set(x, top, wt.d2).set(x, top + 1, lerp(wt.b, wt.d1, 0.7));
    }
    // ripples expanding from the centre
    for (let k = 0; k < 2; k++) {
      const t = (((f + k * 2) % 4) + 1) / 4.6;
      const rr = irx * t;
      const rv = iry * t;
      for (let a = 0; a < 40; a++) {
        const ang = (a / 40) * Math.PI * 2;
        const px = Math.round(cx + Math.cos(ang) * rr);
        const py = Math.round(cy + 1 + Math.sin(ang) * rv);
        if (Layer.inEllipse(px, py, cx, cy, irx - 1, iry - 1) && (a + k) % 3 !== 0) L.set(px, py, t > 0.7 ? wt.l1 : wt.l2);
      }
    }
    for (let i = 0; i < 3; i++) {
      const sx = Math.round(cx - irx * 0.6 + ((i * 11 + f * 5) % Math.max(1, Math.floor(irx * 1.2))));
      const sy = Math.round(cy + iry * 0.35 - (i % 2) * 2);
      if (Layer.inEllipse(sx, sy, cx, cy, irx - 1, iry - 1)) L.set(sx, sy, wt.l2).set(sx + 1, sy, wt.l1);
    }
  } else {
    const dirt = c.R(c.t.dirt);
    L.ellipse(cx, cy, irx, iry, dirt.d1);
    L.ellipse(cx - 1, cy + 1, irx - 2, iry - 2, lerp(dirt.b, st.d1, 0.4));
    const leafR = c.R('#c98a3a');
    const rnd = new Rng(c.seed + 5);
    for (let i = 0; i < 10; i++) {
      const lx = Math.round(cx + rnd.range(-irx * 0.8, irx * 0.8));
      const ly = Math.round(cy + rnd.range(-iry * 0.5, iry * 0.7));
      if (Layer.inEllipse(lx, ly, cx, cy, irx - 1, iry - 1)) L.px(lx, ly, rnd.chance(0.5) ? leafR.b : leafR.d1);
    }
    for (let i = 0; i < 4; i++) {
      const x0 = Math.round(cx - rx * 0.7 + i * rx * 0.45);
      L.line(x0, Math.round(cy + ry - 1), x0 + 2, Math.round(cy + ry + 2), st.d2);
    }
    const moss = c.R(c.t.hedge);
    for (let i = 0; i < 14; i++) {
      const a = rnd.range(Math.PI * 0.1, Math.PI * 0.9);
      L.px(Math.round(cx + Math.cos(a) * rx * 0.97), Math.round(cy + 2 + Math.sin(a) * ry), rnd.chance(0.5) ? moss.b : moss.l1);
    }
  }
  // central pillar + upper bowl
  const top = cy - Math.min(16, H * 0.45);
  L.rect(cx - 2, top, 4, cy - top + 1, st.b).vline(cx - 2, top, cy - top + 1, st.l1).vline(cx + 1, top, cy - top + 1, st.d1);
  L.ellipse(cx, cy, 4, 1.6, st.d1);
  L.ellipse(cx, top + 1, 8, 2.6, st.d1);
  L.ellipse(cx, top, 8, 2.6, st.l1);
  L.ellipse(cx, top - 0.5, 6, 1.5, dry ? st.d1 : wt.l1);
  if (dry) {
    L.line(cx - 1, top + 4, cx + 1, top + 9, st.d2);
    return;
  }
  // jet and falling water
  const jetH = 5 + (f % 2);
  L.vline(cx, top - jetH, jetH, wt.l2);
  L.px(cx - 1, top - jetH + 1, wt.l1).px(cx + 1, top - jetH + 1, wt.l1);
  for (let k = 0; k < 3; k++) {
    const d = (f + k * 2) % 6;
    L.px(cx - 2 - (d >> 1), top - jetH + d, withAlpha(wt.l2, 220));
    L.px(cx + 2 + (d >> 1), top - jetH + d, withAlpha(wt.l2, 220));
  }
  for (const side of [-1, 1]) {
    const x = Math.round(cx + side * 8);
    for (let y = Math.round(top + 2); y < cy - 1; y++) if ((y + f) % 3 !== 0) L.px(x + (y > cy - 4 ? side : 0), y, withAlpha(wt.l1, 220));
  }
  G.px(cx, top - jetH - 1, withAlpha('#ffffff', 160));
  halo(G, cx, cy - 2, rx * 0.7, ry * 0.7, wt.l2, 0.25);
}

function flowerHead(L: Layer, x: number, y: number, r: Ramp, center: RGBA): void {
  L.px(x, y - 1, r.l1).px(x - 1, y, r.b).px(x + 1, y, r.b).px(x, y + 1, r.d1).px(x, y, center);
}

export const NATURE: Record<string, PropSpec> = {
  plant: {
    top: 9,
    foot: [1, 1],
    anim: 'sway',
    paint(c) {
      const { b: L, W } = c;
      const pot = c.R(c.t.pot);
      const lf = c.R(c.t.leaf);
      const sw = animates(c, 'sway') ? sway(c.frame) : 0;
      for (let i = 0; i < c.w; i++) {
        const ox = i * 16;
        c.s.soft(ox + 9, 14, 5, 1.6);
        // leaves first (behind the rim), then the pot
        const tips: Array<[number, number, number]> = [
          [3, 3, 0],
          [13, 3, 0],
          [5, -1, 1],
          [11, -2, 1],
          [8, -4, 1],
          [2, 0, 1],
          [14, 0, 1],
        ];
        for (const [tx, ty, top] of tips) L.line(ox + 8, 8, ox + tx + (top ? sw : 0), ty + 1, lf.d1);
        for (const [tx, ty, top] of tips) leaf(L, ox + tx + (top ? sw : 0), ty, 2.6, 1.8, lf);
        L.rect(ox + 4, 8, 8, 2, pot.l1).hline(ox + 4, 8, 8, pot.l2).hline(ox + 5, 8, 6, lerp(c.R(c.t.dirt).d1, pot.d2, 0.3));
        for (let y = 10; y < 15; y++) {
          const inset = y > 12 ? 1 : 0;
          L.hline(ox + 4 + inset, y, 8 - inset * 2, pot.b);
          L.px(ox + 4 + inset, y, pot.l1).px(ox + 11 - inset, y, pot.d1);
        }
        L.hline(ox + 5, 14, 6, pot.d2);
      }
      void W;
    },
  },

  tall_plant: {
    top: 23,
    foot: [1, 1],
    anim: 'sway',
    paint(c) {
      const { b: L } = c;
      const pot = c.R(c.t.pot);
      const lf = c.R(lerp(c.t.leaf, c.t.hedge, 0.25));
      const sw = animates(c, 'sway') ? sway(c.frame) : 0;
      for (let i = 0; i < c.w; i++) {
        const ox = i * 16;
        c.s.soft(ox + 9, 14, 6, 1.8);
        swayed(
          c,
          (T) => {
            T.line(ox + 8, 4, ox + 8, -12, lf.d2);
            T.line(ox + 8, -4, ox + 4, -9, lf.d2);
            T.line(ox + 8, -8, ox + 12, -13, lf.d2);
            const big: Array<[number, number]> = [
              [3, -1],
              [13, -2],
              [4, -8],
              [12, -9],
              [6, -14],
              [11, -17],
              [8, -19],
              [2, -12],
              [14, -13],
            ];
            for (const [x, y] of big) leaf(T, ox + x, y, 3.4, 2.4, lf);
            T.px(ox + 7, -20, lf.l2).px(ox + 3, -13, lf.l2).px(ox + 12, -18, lf.l2);
          },
          (y) => (y < -10 ? sw : 0),
        );
        L.rect(ox + 3, 4, 10, 2, pot.l1).hline(ox + 3, 4, 10, pot.l2).hline(ox + 4, 4, 8, lerp(c.R(c.t.dirt).d1, pot.d2, 0.3));
        for (let y = 6; y < 15; y++) {
          L.hline(ox + 4, y, 8, pot.b);
          L.px(ox + 4, y, pot.l1).px(ox + 11, y, pot.d1);
        }
        L.hline(ox + 4, 9, 8, pot.d1).hline(ox + 4, 10, 8, pot.l1);
        L.hline(ox + 4, 14, 8, pot.d2);
      }
    },
  },

  tree: {
    deep: 'any',
    top: (w, h) => Math.max(8, 31 * Math.min(w, h) + 9 - 16 * h),
    side: (w, h) => Math.max(3, 12 * Math.min(w, h) + 4 - 8 * w),
    bottom: 0,
    foot: [1, 1],
    anim: 'sway',
    paint(c) {
      const { b: L, W, H } = c;
      const s = Math.min(c.w, c.h);
      const lf = c.R(c.t.leaf);
      const bark = c.R(lerp(c.t.furniture, '#6b4a33', 0.5));
      const cx = W / 2;
      const ground = H - 2;
      const ccy = ground - 20 * s;
      const rx = 12 * s;
      const ry = 11 * s;
      c.s.soft(cx + 3 * s, ground - 1, rx * 0.85, 3.5 * s);
      // trunk with root flare
      const tw = 4 * s;
      const tx = Math.round(cx - tw / 2);
      for (let y = Math.round(ccy + ry * 0.4); y <= ground; y++) {
        const flare = y >= ground - 1 ? 1 : 0;
        L.hline(tx - flare, y, tw + flare * 2, bark.b);
        L.px(tx - flare, y, bark.l1).px(tx + tw - 1 + flare, y, bark.d1);
        if ((y * 3) % 5 === 0) L.px(tx + 1, y, bark.d1);
      }
      L.hline(tx - 1, ground, tw + 2, bark.d1);
      const blossom = c.rnd.next();
      const fl = c.R(c.t.flowers[0] ?? '#f5a3c0');
      const fruit = c.R('#e0523f');
      const sw = animates(c, 'sway') ? sway(c.frame) : 0;
      swayed(
        c,
        (T) =>
          canopy(
            T,
            [
              [cx, ccy, rx, ry],
              [cx - rx * 0.55, ccy + ry * 0.35, rx * 0.55, ry * 0.52],
              [cx + rx * 0.55, ccy + ry * 0.3, rx * 0.55, ry * 0.52],
              [cx - rx * 0.32, ccy - ry * 0.55, rx * 0.5, ry * 0.45],
              [cx + rx * 0.35, ccy - ry * 0.5, rx * 0.5, ry * 0.45],
            ],
            lf,
            c.seed,
            (x, y) => {
              const k = ((x * 31 + y * 17 + c.seed) >>> 0) % 41;
              if (blossom < 0.3 && k === 0) return fl.l1;
              if (blossom > 0.8 && k === 0) return fruit.b;
              return null;
            },
          ),
        (y) => (y < ccy - ry * 0.15 ? sw : 0),
      );
    },
  },

  bush: {
    top: 6,
    foot: [1, 1],
    anim: 'none',
    paint(c) {
      const { b: L, W } = c;
      const lf = c.R(lerp(c.t.hedge, c.t.leaf, 0.4));
      c.s.soft(W / 2 + 1, 13, W / 2 - 1, 2.2);
      const blobs: Array<[number, number, number, number]> = [];
      for (let i = 0; i < c.w; i++) {
        const ox = i * 16;
        blobs.push([ox + 8, 6, 7.5, 6.5], [ox + 4, 9, 4.5, 4], [ox + 12, 9, 4.5, 4], [ox + 8, 1, 5, 4]);
      }
      const sw = animates(c, 'sway') ? sway(c.frame) : 0;
      const berry = c.R(c.rnd.pick(c.t.flowers));
      const berries = c.rnd.chance(0.6);
      swayed(
        c,
        (T) =>
          canopy(T, blobs, lf, c.seed, (x, y) => (berries && ((x * 13 + y * 7 + c.seed) >>> 0) % 23 === 0 ? berry.l1 : null)),
        (y) => (y < 3 ? sw : 0),
      );
      void L;
    },
  },

  flowerbed: {
    deep: 'any',
    top: 8,
    foot: [3, 2],
    anim: 'sway',
    paint(c) {
      const { b: L, W, H, rnd } = c;
      const wood = c.R(lerp(c.t.bridge, c.t.furniture, 0.4));
      const soil = c.R(c.t.dirt);
      const lf = c.R(c.t.leaf);
      const sw = animates(c, 'sway') ? c.frame : -1;
      c.s.softRect(1, H - 5, W, 4);
      const front = Math.min(6, Math.max(4, Math.floor(H / 4)));
      // box
      L.rect(0, 3, W, H - 3, wood.b);
      L.rect(0, 3, W, 2, wood.l1).hline(0, 3, W, wood.l2);
      L.rect(3, 5, W - 6, H - front - 6, soil.d1);
      for (let y = 5; y < H - front - 1; y++) for (let x = 3; x < W - 3; x++) if ((x * 7 + y * 3) % 11 === 0) L.px(x, y, soil.d2);
      L.vline(0, 5, H - 5, wood.l1).vline(W - 1, 5, H - 5, wood.d1);
      L.rect(0, H - front - 1, W, front + 1, wood.b);
      L.hline(0, H - front - 1, W, wood.l2);
      for (let y = H - front + 1; y < H - 1; y += 2) L.hline(0, y, W, wood.d1);
      for (let x = 0; x < W; x += 16) L.vline(x + 1, H - front, front - 1, wood.d2);
      L.hline(0, H - 1, W, wood.d2);
      // flowers in rows
      const cols = c.t.flowers;
      const rowsY: number[] = [];
      for (let y = H - front - 3; y >= 4; y -= 5) rowsY.push(y);
      rowsY.reverse();
      rowsY.forEach((ry, ri) => {
        for (let x = 4 + (ri % 2) * 2; x < W - 4; x += 5) {
          const r = c.R(cols[(Math.floor(x / 5) + ri * 2 + rnd.int(0, 1)) % cols.length]!);
          const stem = 3 + ((x + ri) % 2);
          const dx = sw >= 0 ? [0, 1, 0, -1][(sw + x + ri) % 4]! : 0;
          L.vline(x, ry - stem + 1, stem, lf.d1);
          L.px(x - 1, ry - 1, lf.b).px(x + 1, ry - 2, lf.l1);
          flowerHead(L, x + dx, ry - stem, r, r.b[0] > 200 && r.b[1] > 170 && r.b[2] < 150 ? c.R('#d9692f').b : c.R('#ffe680').b);
        }
      });
    },
  },

  fountain: {
    deep: 'any',
    top: 18,
    side: 3,
    foot: [3, 3],
    anim: 'water',
    paint: (c) => fountainBasin(c, false),
  },

  dry_fountain: {
    deep: 'any',
    top: 18,
    side: 3,
    foot: [3, 3],
    paint: (c) => fountainBasin(c, true),
  },

  tap: {
    across: 'repeat',
    top: 10,
    foot: [1, 1],
    paint(c) {
      const { b: L, frame: f } = c;
      const metal = c.R(c.t.metalProp);
      const wt = c.R(c.t.water);
      const red = c.R('#d9433f');
      c.s.softRect(3, 12, 12, 3);
      L.rect(5, 12, 7, 3, c.R(c.t.stoneProp).b).hline(5, 12, 7, c.R(c.t.stoneProp).l1);
      post(L, 6, -5, 18, metal, 3);
      L.rect(6, -6, 3, 1, metal.l1);
      L.rect(9, -4, 4, 2, metal.b).hline(9, -4, 4, metal.l1).px(12, -2, metal.d1);
      L.hline(5, -9, 5, red.b).px(7, -8, red.d1).px(7, -7, metal.d1).px(5, -9, red.l1);
      // bucket
      const bk = c.R(lerp(c.t.accent2, '#7f8c99', 0.4));
      L.rect(9, 7, 6, 6, bk.b).hline(9, 7, 6, bk.l1).vline(14, 8, 5, bk.d1).hline(10, 8, 4, wt.b);
      L.line(9, 6, 11, 4, bk.d1).line(11, 4, 13, 4, bk.d1).line(13, 4, 14, 6, bk.d1);
      if (c.frames > 1) {
        const y = -1 + ((f * 2) % 8);
        L.px(12, y, wt.l1).px(12, y + 1, wt.b);
      } else L.px(12, 0, wt.l1);
    },
  },

  path_crack: {
    deep: 'any',
    top: 0,
    side: 0,
    bottom: 0,
    flat: true,
    foot: [2, 1],
    paint(c) {
      const { b: L, W, H, rnd } = c;
      const dark = withAlpha(c.P.ink, 170);
      const mid = withAlpha(c.P.ink, 80);
      const light = withAlpha(c.t.light, 120);
      const walk = (x0: number, y0: number, len: number) => {
        let x = x0;
        let y = y0;
        for (let i = 0; i < len && x < W - 1 && x > 0; i++) {
          L.px(x, y, dark).px(x, y + 1, mid).px(x, y - 1, light);
          x += 1;
          if (rnd.chance(0.45)) y += rnd.chance(0.5) ? 1 : -1;
          y = Math.max(2, Math.min(H - 3, y));
          if (rnd.chance(0.08)) walk(x, y, rnd.int(3, 6));
        }
      };
      walk(1, Math.floor(H / 2), W - 2);
      for (let i = 0; i < Math.max(2, c.w * 2); i++) {
        const x = rnd.int(2, W - 4);
        const y = rnd.int(2, H - 4);
        L.px(x, y, withAlpha(c.P.ink, 120)).px(x + 1, y, light).px(x, y + 1, mid);
      }
      const g = c.R(c.t.grass);
      for (let i = 0; i < Math.max(1, c.w); i++) {
        const x = rnd.int(3, W - 4);
        const y = rnd.int(4, H - 3);
        L.px(x, y, g.b).px(x - 1, y - 1, g.l1).px(x + 1, y - 1, g.b).px(x, y - 2, g.l1);
      }
    },
  },

  material_pile: {
    top: 8,
    foot: [2, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(lerp(c.t.furniture, '#d0a060', 0.4));
      const brick = c.R('#b95d44');
      const sack = c.R('#c8ad7f');
      c.s.softRect(0, 11, W + 1, 4);
      // planks
      for (let i = 0; i < 4; i++) {
        const y = 12 - i * 3;
        const x0 = 1 + (i % 2);
        const len = Math.min(W - 2, 13 + (i % 3) * 3);
        L.rect(x0, y - 2, len, 3, wood.b).hline(x0, y - 2, len, wood.l1).hline(x0, y, len, wood.d1).vline(x0 + len - 1, y - 2, 3, wood.d2);
        L.px(x0 + 2, y - 1, wood.d2);
      }
      if (W >= 32) {
        // bricks
        const bx = W - 15;
        for (let row = 0; row < 3; row++)
          for (let k = 0; k < 3 - row; k++) {
            const x = bx + k * 4 + row * 2;
            const y = 11 - row * 3;
            L.rect(x, y, 4, 3, brick.b).hline(x, y, 4, brick.l1).vline(x + 3, y, 3, brick.d1);
          }
      }
      // sack
      const sx = W >= 32 ? Math.floor(W / 2) - 2 : W - 8;
      L.ellipse(sx + 3, 9, 4, 5, sack.b).ellipse(sx + 2, 7, 2.5, 3, sack.l1).px(sx + 3, 3, sack.d1).px(sx + 2, 4, sack.d1).px(sx + 4, 4, sack.d1);
      L.hline(sx + 1, 11, 4, sack.d1);
    },
  },

  hedge_gate: {
    deep: 'front',
    top: 20,
    foot: [2, 1],
    paint(c) {
      const { b: L, g: G, W } = c;
      const hd = c.R(c.t.hedge);
      const iron = c.R(lerp(c.t.ink, c.t.metalProp, 0.35));
      const gold = c.R(c.t.accent);
      c.s.softRect(0, 11, W + 1, 4);
      // gate bars
      for (let x = 6; x < W - 6; x += 2) L.vline(x, -6, 20, iron.b).px(x, -7, iron.l1);
      L.hline(5, -5, W - 10, iron.l1).hline(5, 4, W - 10, iron.b).hline(5, 12, W - 10, iron.d1);
      L.rect(Math.floor(W / 2) - 1, 2, 2, 3, gold.b).px(Math.floor(W / 2) - 1, 2, gold.l1);
      // hedge pillars + arch
      canopy(
        L,
        [
          [2.5, 2, 3.5, 13],
          [W - 2.5, 2, 3.5, 13],
          [W / 2, -14, W / 2 + 1, 6],
          [3, -10, 4, 6],
          [W - 3, -10, 4, 6],
        ],
        hd,
        c.seed,
      );
      // carve the arch opening
      for (let y = -12; y <= -6; y++)
        for (let x = 5; x < W - 5; x++)
          if (Layer.inEllipse(x, y, W / 2, -6, W / 2 - 5, 6) && y > -12) L.set(x, y, [0, 0, 0, 0]);
      for (let x = 6; x < W - 6; x += 2) for (let y = -11; y < -6; y++) if (Layer.inEllipse(x, y, W / 2, -6, W / 2 - 5, 6)) L.set(x, y, iron.b);
      // lanterns
      for (const lx of [2, W - 3]) {
        L.rect(lx - 1, -21, 3, 3, gold.b).px(lx, -22, iron.b).px(lx, -20, c.R(c.t.glow).l2);
        halo(G, lx + 0.5, -19.5, 5, 5, c.t.glow, 0.8);
      }
    },
  },

  shed: {
    deep: 'any',
    top: 13,
    foot: [2, 2],
    paint(c) {
      const { b: L, W, H } = c;
      const roof = c.R(lerp(c.t.accent, '#7a4a3a', 0.35));
      const wood = c.R(lerp(c.t.bridge, c.t.furniture, 0.3));
      const glass = c.R('#9fd4ef');
      c.s.softRect(1, H - 5, W + 1, 5);
      const wallTop = H - 15;
      // front wall planks
      L.rect(1, wallTop, W - 2, 15, wood.b);
      for (let x = 1; x < W - 1; x += 3) L.vline(x, wallTop, 15, wood.d1).vline(x + 1, wallTop, 15, lerp(wood.b, wood.l1, 0.4));
      L.hline(1, H - 1, W - 2, wood.d2);
      // door
      const dx = Math.floor(W / 2) - 4;
      panel(L, dx, wallTop + 3, 8, 12, c.R(lerp(c.t.accent2, c.t.furniture, 0.35)));
      L.line(dx + 1, wallTop + 4, dx + 6, wallTop + 13, c.R(c.t.accent2).d1);
      L.px(dx + 6, wallTop + 9, c.R(c.t.metalProp).l2);
      // window + flower box
      if (W >= 32) {
        L.rect(3, wallTop + 3, 7, 6, wood.d2).rect(4, wallTop + 4, 5, 4, glass.b).px(4, wallTop + 4, glass.l2).vline(6, wallTop + 4, 4, wood.d1);
        L.rect(3, wallTop + 9, 7, 2, c.R(c.t.pot).b);
        const fl = c.t.flowers;
        for (let i = 0; i < 3; i++) L.px(4 + i * 2, wallTop + 8, c.R(fl[i % fl.length]!).l1);
      }
      // roof (shingles), overhanging the wall
      const r0 = -12;
      const r1 = wallTop - 1;
      for (let y = r0; y <= r1; y++) {
        const row = Math.floor((y - r0) / 3);
        const tone = y === r0 ? roof.l2 : (y - r0) % 3 === 2 ? roof.d1 : row % 2 === 0 ? roof.l1 : roof.b;
        L.hline(-1, y, W + 2, tone);
        if ((y - r0) % 3 === 2) for (let x = -1 + (row % 2) * 2; x < W + 1; x += 4) L.px(x, y, roof.d2);
      }
      L.hline(-1, r1 + 1, W + 2, roof.d2);
      L.hline(1, wallTop, W - 2, withAlpha(c.P.shadowColor, 130));
      L.rect(Math.floor(W / 2) - 1, r0 - 1, 3, 2, roof.d1);
    },
  },

  field_lines: {
    deep: 'any',
    top: 0,
    side: 0,
    bottom: 0,
    flat: true,
    foot: [8, 5],
    paint(c) {
      const { b: L, W, H } = c;
      // Also used as an invisible object footprint over whole areas (e.g. the C14 hedge maze): only real sports
      // fields get chalk lines — everything else stays fully transparent so it never reads as a solid object.
      if (c.t.name === 'maze' || /maze|hedge|zone|area|region|navigator|grid/i.test(c.label)) return;
      const chalk = withAlpha('#ffffff', 175);
      L.frame(1, 1, W - 2, H - 2, chalk);
      const horizontal = W >= H;
      if (horizontal) {
        L.vline(Math.floor(W / 2), 1, H - 2, chalk);
        const r = Math.max(3, Math.min(W, H) / 5);
        for (let a = 0; a < 64; a++) {
          const ang = (a / 64) * Math.PI * 2;
          L.px(Math.round(W / 2 + Math.cos(ang) * r), Math.round(H / 2 + Math.sin(ang) * r), chalk);
        }
        if (W >= 64 && H >= 32) {
          const bw = Math.floor(W / 8);
          const bh = Math.floor(H / 2);
          L.frame(1, Math.floor((H - bh) / 2), bw, bh, chalk);
          L.frame(W - 1 - bw, Math.floor((H - bh) / 2), bw, bh, chalk);
        }
      } else {
        L.hline(1, Math.floor(H / 2), W - 2, chalk);
        const r = Math.max(3, Math.min(W, H) / 5);
        for (let a = 0; a < 64; a++) {
          const ang = (a / 64) * Math.PI * 2;
          L.px(Math.round(W / 2 + Math.cos(ang) * r), Math.round(H / 2 + Math.sin(ang) * r), chalk);
        }
      }
      L.px(Math.floor(W / 2), Math.floor(H / 2), chalk);
    },
  },

  goal: {
    deep: 'any',
    top: 15,
    foot: [2, 1],
    paint(c) {
      const { b: L, W, H } = c;
      const white = c.R('#f4f4ee');
      const net = withAlpha('#e8eef2', 150);
      if (H > W) {
        // Side-on goal (at the east/west end of a field): posts at the north and south ends, crossbar between their
        // tops, net box behind.
        const cx = Math.floor(W / 2) - 1;
        c.s.softRect(1, 2, W - 2, H - 3);
        for (let y = -10; y < H - 2; y++) for (let x = 2; x < W - 2; x++) if ((x + y) % 2 === 0) L.px(x, y, net);
        L.vline(2, 1, H - 3, withAlpha(white.d1, 220)).vline(W - 3, 1, H - 3, withAlpha(white.d1, 220));
        L.rect(cx, -12, 2, 13, white.l1).vline(cx + 1, -11, 12, white.b);
        L.rect(cx, -12, 2, H - 2, white.l1).vline(cx + 1, -12, H - 2, white.b);
        L.rect(cx, H - 15, 2, 14, white.l1).vline(cx + 1, H - 14, 13, white.d1);
        L.hline(cx - 1, H - 1, 4, white.d1);
        return;
      }
      c.s.softRect(1, 11, W, 4);
      // net (behind the frame)
      for (let y = -11; y < 13; y++)
        for (let x = 2; x < W - 2; x++) if (x % 3 === 0 || y % 3 === 0) L.px(x, y, withAlpha('#e8eef2', 125));
      for (let x = 2; x < W - 2; x++) L.px(x, -11, withAlpha(white.d1, 200));
      // frame
      L.rect(0, -13, 2, 27, white.l1).vline(1, -12, 26, white.b);
      L.rect(W - 2, -13, 2, 27, white.b).vline(W - 1, -12, 26, white.d1);
      L.rect(0, -13, W, 2, white.l1).hline(0, -12, W, white.b);
      L.hline(0, 13, 2, white.d1).hline(W - 2, 13, 2, white.d1);
    },
  },

  cone: {
    top: 4,
    foot: [1, 1],
    accent: () => '#f07f2a',
    paint(c) {
      const { b: L, A } = c;
      const white = c.R('#f4f4ee');
      for (let i = 0; i < c.w; i++) {
        const ox = i * 16;
        c.s.softRect(ox + 3, 12, 11, 3);
        L.rect(ox + 2, 11, 12, 3, A.d1).hline(ox + 2, 11, 12, A.b).hline(ox + 2, 13, 12, A.d2);
        for (let y = -2; y < 11; y++) {
          const half = 1 + Math.floor(((y + 2) * 4) / 13);
          const stripe = (y >= 2 && y <= 3) || (y >= 6 && y <= 7);
          const r = stripe ? white : A;
          L.hline(ox + 8 - half, y, half * 2, r.b);
          L.px(ox + 8 - half, y, r.l1).px(ox + 8 + half - 1, y, r.d1);
        }
        L.px(ox + 7, -2, A.l2);
      }
    },
  },

  activity_tent: {
    deep: 'any',
    top: 16,
    foot: [2, 2],
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, W, H, A } = c;
      const white = c.R('#f6f2ea');
      const pole = c.R(c.t.metalProp);
      const wood = c.R(c.t.furniture);
      c.s.softRect(1, H - 6, W + 1, 6);
      // poles
      for (const x of [1, W - 3]) post(L, x, -2, H - 1, pole);
      // table under the canopy
      slab(L, 4, H - 12, W - 8, 4, 3, wood);
      post(L, 5, H - 5, 4, wood);
      post(L, W - 7, H - 5, 4, wood);
      L.rect(7, H - 14, 4, 3, c.R(c.t.paper).l1);
      L.rect(W - 12, H - 15, 3, 4, c.R(c.t.accent2).b).px(W - 12, H - 15, c.R(c.t.accent2).l1);
      // canopy roof (striped)
      const r0 = -14;
      const r1 = Math.min(H - 20, 2);
      for (let y = r0; y <= r1; y++) {
        const t = (y - r0) / Math.max(1, r1 - r0);
        const inset = Math.round((1 - t) * W * 0.22);
        for (let x = -1 + inset; x <= W - inset; x++) {
          const stripe = Math.floor(((x - W / 2) / Math.max(1, W + 2 - inset * 2)) * 8 + 8) % 2 === 0;
          const r = stripe ? A : white;
          L.px(x, y, y === r0 ? r.l2 : t > 0.8 ? r.b : r.l1);
        }
      }
      // scalloped valance
      for (let x = -1; x <= W; x++) {
        const stripe = Math.floor((x + 1) / 4) % 2 === 0;
        const r = stripe ? A : white;
        L.px(x, r1 + 1, r.b).px(x, r1 + 2, r.b);
        if ((x + 1) % 4 === 1 || (x + 1) % 4 === 2) L.px(x, r1 + 3, r.d1);
      }
      L.px(Math.floor(W / 2), r0 - 1, A.d1).px(Math.floor(W / 2), r0 - 2, A.b);
      if (c.label && W >= 32) centerText(c, W / 2, r1 - 5, c.label, A.d2, W - 8, c.label.split(/\s+/)[0] ?? '');
    },
  },

  marker: {
    across: 'repeat',
    deep: 'front',
    top: 10,
    foot: [1, 1],
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, A } = c;
      const wood = c.R(lerp(c.t.furniture, '#c08a50', 0.4));
      const st = c.R(c.t.stoneProp);
      c.s.softRect(4, 12, 9, 3);
      L.rect(4, 12, 3, 2, st.b).px(4, 12, st.l1).rect(10, 12, 3, 2, st.d1).px(10, 12, st.b);
      post(L, 7, -6, 20, wood);
      L.rect(3, -9, 10, 5, A.b).hline(3, -9, 10, A.l1).hline(3, -5, 10, A.d1);
      L.px(13, -7, A.b).px(14, -7, A.d1);
      L.hline(5, -7, 6, A.l2).px(9, -8, A.l2).px(9, -6, A.l2);
    },
  },

  checkpoint: {
    across: 'repeat',
    deep: 'front',
    top: 20,
    side: 5,
    foot: [1, 1],
    accent: (t) => t.accent2,
    paint(c) {
      const { b: L, g: G, A } = c;
      const pole = c.R(c.t.metalProp);
      const k = animates(c, 'glow', 'flicker') ? pulse(c.frame) : 0.8;
      for (let a = 0; a < 48; a++) {
        const ang = (a / 48) * Math.PI * 2;
        G.px(Math.round(8 + Math.cos(ang) * 7), Math.round(12 + Math.sin(ang) * 3), withAlpha(A.l1, 200 * k));
      }
      halo(G, 8, 12, 9, 4, A.l1, 0.5 * k);
      c.s.soft(7, 13, 3, 1.2);
      post(L, 5, -18, 32, pole);
      for (let y = 0; y < 6; y++)
        for (let x = 0; x < 9; x++) L.px(7 + x, -18 + y + (x > 6 ? 1 : 0), (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0 ? c.R('#f4f4ee').b : c.R('#2b2b33').b);
      L.px(5, -19, A.l1).px(6, -19, A.b);
    },
  },

  tower: {
    deep: 'any',
    top: (w, h) => 46 - 16 * (h - 1),
    side: 6,
    foot: [1, 1],
    anim: 'flicker',
    paint(c) {
      const { b: L, g: G, W, H } = c;
      const st = c.R(c.t.stoneProp);
      const fire = c.R(c.t.glow);
      const k = animates(c, 'flicker', 'glow') ? (c.anim === 'glow' ? pulse(c.frame) : [1, 0.8, 0.95, 0.72][c.frame % 4]!) : 0.9;
      c.s.softRect(1, H - 5, W + 2, 5);
      const top = H - 46;
      for (let y = top + 8; y < H; y++) {
        const course = Math.floor((y - top) / 4);
        for (let x = 1; x < W - 1; x++) {
          const joint = (y - top) % 4 === 0 || (x + course * 3) % 7 === 0;
          L.px(x, y, joint ? st.d1 : x < 4 ? st.l1 : x > W - 5 ? lerp(st.b, st.d1, 0.5) : st.b);
        }
      }
      L.rect(Math.floor(W / 2) - 1, top + 18, 2, 5, c.P.ink);
      L.rect(-1, top + 4, W + 2, 4, st.l1).hline(-1, top + 7, W + 2, st.d1);
      for (let x = -1; x < W + 1; x += 4) L.rect(x, top + 1, 2, 3, st.b).px(x, top + 1, st.l1);
      L.rect(Math.floor(W / 2) - 3, top - 2, 6, 6, fire.b).rect(Math.floor(W / 2) - 2, top - 3, 4, 3, fire.l1).px(Math.floor(W / 2) - 1, top - 4, fire.l2);
      halo(G, W / 2, top, 9, 9, c.t.glow, k);
      void H;
    },
  },
};
