/**
 * Decor: lights, wall decorations, fireplace, theatre pieces, temple / mystic objects, signage and small objects.
 */
import { noise2, type RGBA } from '@pixel/character-assets';
import { Layer, fitText, hashStr, lerp, withAlpha, type Ramp } from '../util';
import { animates, centerText, cone, flick, halo, inset, panel, post, pulse, slab, sway, type PropCtx, type PropSpec } from './kit';

const PORTAL_COLORS = ['#7fd8ff', '#b77bff', '#ff8fcf', '#ffd36b', '#6fe3a0', '#7f9bff', '#ff9a6b'];

/** Small landscape / portrait / abstract picture used by paintings and easels. */
function picture(c: PropCtx, x: number, y: number, w: number, h: number, kind: number): void {
  const L = c.b;
  if (w < 3 || h < 3) return;
  const sky = c.R('#8fcdf0');
  const hill = c.R(c.t.grass);
  const sun = c.R('#ffd36b');
  switch (kind % 4) {
    case 0: {
      L.rect(x, y, w, h, sky.b).hline(x, y, w, sky.l1);
      for (let xx = 0; xx < w; xx++) {
        const hy = Math.round(h * 0.55 + Math.sin(xx * 0.7) * 1.2);
        L.rect(x + xx, y + hy, 1, h - hy, xx % 4 === 0 ? hill.l1 : hill.b);
      }
      L.rect(x + w - 4, y + 1, 2, 2, sun.l1);
      break;
    }
    case 1: {
      const sea = c.R('#4f9fd0');
      L.rect(x, y, w, Math.ceil(h / 2), c.R('#f2b880').l1);
      L.rect(x, y + Math.ceil(h / 2), w, Math.floor(h / 2), sea.b);
      L.hline(x + 1, y + Math.ceil(h / 2) + 1, Math.max(1, w - 3), sea.l1);
      L.px(x + Math.floor(w / 2), y + Math.ceil(h / 2) - 1, c.R('#ffffff').b).px(x + Math.floor(w / 2) - 1, y + Math.ceil(h / 2) - 1, c.R('#8a5a3a').b);
      L.rect(x + 2, y + 1, 2, 2, sun.b);
      break;
    }
    case 2: {
      const bg = c.R(lerp(c.t.accent2, '#2a2a3a', 0.5));
      const skin = c.R('#efc3a0');
      L.rect(x, y, w, h, bg.b);
      const cx = x + Math.floor(w / 2);
      L.rect(cx - 2, y + h - 2, 5, 2, c.R(c.t.accent).b);
      L.rect(cx - 1, y + 1, 3, Math.max(1, h - 3), skin.b).hline(cx - 1, y + 1, 3, c.R('#4a3022').b);
      break;
    }
    default: {
      const cols = [c.t.accent, c.t.accent2, '#f2c443', '#f4f0e6'];
      L.rect(x, y, w, h, c.R(cols[3]!).b);
      L.rect(x, y, Math.ceil(w / 2), Math.ceil(h / 2), c.R(cols[0]!).b);
      L.rect(x + Math.ceil(w / 2), y + Math.ceil(h / 2), Math.floor(w / 2), Math.floor(h / 2), c.R(cols[1]!).b);
      L.rect(x + Math.floor(w / 3), y + Math.floor(h / 3), 2, 2, c.R(cols[2]!).b);
    }
  }
}

/** Stone-block texture fill for fireplaces, plinths, doors. */
function blocks(L: Layer, x: number, y: number, w: number, h: number, r: Ramp, bw = 6, bh = 4): void {
  for (let yy = 0; yy < h; yy++) {
    const course = Math.floor(yy / bh);
    for (let xx = 0; xx < w; xx++) {
      const joint = yy % bh === bh - 1 || (xx + (course % 2) * Math.floor(bw / 2)) % bw === bw - 1;
      const top = yy % bh === 0;
      L.px(x + xx, y + yy, joint ? r.d1 : top ? lerp(r.b, r.l1, 0.5) : r.b);
    }
  }
}

function flame(L: Layer, x: number, yBase: number, h: number, wide: number): void {
  const outer: RGBA = [232, 86, 42, 255];
  const mid: RGBA = [245, 154, 42, 255];
  const inner: RGBA = [255, 216, 106, 255];
  const tip: RGBA = [255, 242, 176, 255];
  for (let i = 0; i < h; i++) {
    const t = i / Math.max(1, h - 1);
    const half = Math.max(0, Math.round(wide * (1 - t * t)));
    const y = yBase - i;
    for (let dx = -half; dx <= half; dx++) {
      const edge = Math.abs(dx) === half;
      L.px(x + dx, y, edge ? outer : t > 0.7 ? tip : Math.abs(dx) < half - 1 ? inner : mid);
    }
  }
}

export const DECOR: Record<string, PropSpec> = {
  lamp: {
    across: 'repeat',
    top: 14,
    side: 6,
    foot: [1, 1],
    anim: 'flicker',
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, g: G, A } = c;
      const wood = c.R(c.t.furniture);
      const k = animates(c, 'flicker', 'glow') ? flick(c.frame) : 0.9;
      const glow = c.R(c.t.glow);
      c.s.soft(9, 14, 5, 1.6);
      L.rect(7, 5, 2, 9, wood.b).vline(8, 5, 9, wood.d1);
      L.ellipse(8, 14, 4, 1.2, wood.d1);
      L.ellipse(8, 5, 6, 2.5, wood.d1);
      L.ellipse(8, 4, 6, 2.5, wood.l1);
      L.ellipse(8, 2, 2.5, 1.5, c.R(c.t.accent2).b).px(7, 1, c.R(c.t.accent2).l1);
      L.vline(8, -4, 5, c.R(c.t.metalProp).b);
      for (let y = -11; y <= -5; y++) {
        const half = 3 + Math.round(((y + 11) * 2) / 6);
        L.hline(8 - half, y, half * 2, A.b);
        L.px(8 - half, y, A.l1).px(8 - half + 1, y, lerp(A.b, A.l1, 0.5)).px(8 + half - 1, y, A.d1);
      }
      L.hline(5, -11, 6, A.l2);
      L.hline(3, -4, 10, lerp(glow.l2, A.l1, 0.3));
      halo(G, 8, -5, 9, 8, glow.l1, k);
      G.ellipse(8, 4, 5, 1.6, withAlpha(glow.l2, 60 * k));
    },
  },

  floor_lamp: {
    across: 'repeat',
    top: 25,
    side: 8,
    foot: [1, 1],
    anim: 'flicker',
    accent: (t) => lerp(t.paper, t.glow, 0.35),
    paint(c) {
      const { b: L, g: G, A } = c;
      const metal = c.R(lerp(c.t.ink, c.t.metalProp, 0.45));
      const glow = c.R(c.t.glow);
      const k = animates(c, 'flicker', 'glow') ? flick(c.frame) : 0.9;
      c.s.soft(9, 14, 4.5, 1.5);
      L.ellipse(8, 13, 4, 1.6, metal.d1).ellipse(8, 12.5, 3.2, 1.1, metal.b);
      L.vline(8, -13, 26, metal.b).vline(9, -13, 26, metal.d1);
      L.hline(7, -1, 4, metal.l1);
      for (let y = -22; y <= -14; y++) {
        const half = 3 + Math.round(((y + 22) * 2.5) / 8);
        L.hline(9 - half, y, half * 2 - 1, A.b);
        L.px(9 - half, y, A.l1).px(9 - half + 1, y, A.l1).px(9 + half - 2, y, A.d1);
      }
      L.hline(6, -22, 5, A.l2);
      L.hline(4, -13, 9, glow.l2);
      halo(G, 8.5, -15, 11, 10, glow.l1, k);
      G.ellipse(8.5, 13, 7, 2, withAlpha(glow.l2, 50 * k));
    },
  },

  lamp_post: {
    across: 'repeat',
    top: 40,
    side: 9,
    foot: [1, 1],
    anim: 'flicker',
    paint(c) {
      const { b: L, g: G } = c;
      const iron = c.R(lerp(c.t.ink, c.t.metalProp, 0.32));
      const glow = c.R(c.t.glow);
      const k = animates(c, 'flicker', 'glow') ? flick(c.frame) : 0.9;
      c.s.soft(9, 14, 4, 1.4);
      L.rect(4, 12, 8, 3, iron.d1).hline(4, 12, 8, iron.b);
      L.rect(5, 8, 6, 4, iron.b).hline(5, 8, 6, iron.l1).vline(10, 9, 3, iron.d1);
      L.vline(7, -22, 30, iron.l1).vline(8, -22, 30, iron.d1);
      for (const y of [-2, -14]) L.hline(6, y, 4, iron.b).px(6, y, iron.l1);
      L.hline(5, -23, 6, iron.b);
      // lantern
      L.rect(4, -31, 8, 8, iron.d1);
      L.rect(5, -30, 6, 6, glow.l1);
      L.rect(6, -29, 4, 4, glow.l2);
      L.vline(7, -30, 6, withAlpha(iron.b, 200)).vline(8, -30, 6, withAlpha(iron.d1, 120));
      L.hline(3, -32, 10, iron.b).hline(4, -33, 8, iron.b).hline(5, -34, 6, iron.l1).px(7, -35, iron.b).px(8, -35, iron.b).px(7, -36, iron.l1);
      halo(G, 8, -27, 13, 12, glow.l1, k);
      G.ellipse(8, 13, 8, 2.4, withAlpha(glow.l2, 45 * k));
    },
  },

  window: {
    top: 2,
    foot: [2, 1],
    paint(c) {
      const { b: L, W, A } = c;
      const frame = c.R(lerp(c.t.paper, c.t.wallTrim, 0.25));
      const sky = c.R('#8fd0f2');
      const hills = c.R(c.t.grass);
      const rod = c.R(c.t.metalProp);
      L.rect(2, 4, W - 4, 10, frame.b);
      L.rect(3, 5, W - 6, 8, sky.b);
      L.hline(3, 5, W - 6, sky.l1);
      for (let x = 3; x < W - 3; x++) {
        const hy = 10 + Math.round(Math.sin(x * 0.45) * 0.8);
        L.rect(x, hy, 1, 13 - hy, x % 5 === 0 ? hills.l1 : hills.b);
      }
      L.rect(5, 6, 3, 1, c.R('#ffffff').b).rect(6, 7, 3, 1, withAlpha('#ffffff', 200));
      for (let i = 0; i < c.w; i++) {
        L.vline(i * 16 + 8, 5, 8, frame.d1);
        L.line(i * 16 + 4, 11, i * 16 + 7, 6, withAlpha('#ffffff', 110));
      }
      L.hline(3, 8, W - 6, frame.d1);
      L.hline(1, 13, W - 2, frame.l1).hline(1, 14, W - 2, frame.d1);
      L.hline(0, 3, W, rod.b);
      for (const x0 of [0, W - 4]) {
        L.rect(x0, 3, 4, 11, A.b);
        L.vline(x0 + 1, 4, 10, A.l1).vline(x0 + 3, 4, 10, A.d1);
        L.hline(x0, 13, 4, A.d1);
      }
    },
  },

  painting: {
    top: 1,
    foot: [2, 1],
    paint(c) {
      const { b: L, W } = c;
      const gold = c.R(lerp('#c9a24a', c.t.wallTrim, 0.15));
      const x0 = 2;
      const w = W - 4;
      L.rect(x0, 4, w, 10, gold.b).hline(x0, 4, w, gold.l2).vline(x0, 4, 10, gold.l1).hline(x0, 13, w, gold.d2).vline(x0 + w - 1, 5, 9, gold.d1);
      L.rect(x0 + 1, 5, w - 2, 8, gold.d1);
      picture(c, x0 + 2, 6, w - 4, 6, hashStr(c.label || c.t.name));
      c.s.rect(x0 + 1, 14, w, 1, 140);
    },
  },

  clock: {
    across: 'repeat',
    top: 21,
    foot: [1, 1],
    paint(c) {
      const { b: L, frame: f } = c;
      const wood = c.R(c.t.furniture);
      const brass = c.R('#d4a73c');
      const face = c.R(c.t.paper);
      c.s.softRect(3, 12, 11, 3);
      slab(L, 3, -20, 10, 2, 34, wood);
      L.rect(2, -21, 12, 2, wood.l1).hline(2, -21, 12, wood.l2);
      L.ellipse(8, -13, 4.2, 4.2, brass.b);
      L.ellipse(8, -13, 3.3, 3.3, face.l1);
      L.vline(8, -16, 3, c.P.ink).hline(8, -13, 3, c.P.ink);
      inset(L, 5, -6, 6, 15, wood);
      const swing = c.frames > 1 ? [0, 1, 0, -1][f % 4]! : 0;
      L.vline(8, -5, 9, brass.d1);
      L.ellipse(8 + swing, 5, 1.8, 1.8, brass.l1);
      L.hline(3, 13, 10, wood.d2);
    },
  },

  fireplace: {
    top: 19,
    side: 7,
    foot: [3, 1],
    anim: 'flicker',
    paint(c) {
      const { b: L, g: G, W, frame: f } = c;
      const st = c.R(lerp(c.t.stoneProp, c.t.wallTop, 0.2));
      const wood = c.R(c.t.furniture);
      const glow = c.R(c.t.glow);
      const k = animates(c, 'flicker', 'glow') ? flick(f) : 0.9;
      c.s.softRect(0, 12, W + 1, 3);
      // chimney breast
      L.rect(4, -18, W - 8, 16, st.b);
      blocks(L, 4, -18, W - 8, 16, st, 7, 4);
      L.vline(4, -18, 16, st.l1).vline(W - 5, -18, 16, st.d1);
      // surround
      L.rect(0, 0, W, 15, st.b);
      blocks(L, 0, 0, W, 15, st, 6, 4);
      L.vline(0, 0, 15, st.l1).vline(W - 1, 0, 15, st.d2);
      // firebox
      const fw = Math.max(10, Math.min(W - 10, 20));
      const fx = Math.floor((W - fw) / 2);
      L.rrect(fx, 3, fw, 12, c.P.ink, 2);
      L.rect(fx + 1, 4, fw - 2, 10, lerp(c.P.ink, '#5a2a22', 0.45));
      for (let y = 5; y < 13; y += 3) L.hline(fx + 1, y, fw - 2, lerp(c.P.ink, '#6a3228', 0.35));
      // flames
      const tongues = Math.max(2, Math.floor(fw / 5));
      for (let i = 0; i < tongues; i++) {
        const x = fx + 3 + Math.round((i * (fw - 6)) / Math.max(1, tongues - 1));
        const h = 5 + ((i + f) % 3) + (i % 2 === 0 ? 1 : 0);
        flame(L, x, 12, h, 2);
      }
      // logs + embers
      L.rect(fx + 2, 12, fw - 4, 2, wood.d1).hline(fx + 2, 12, fw - 4, wood.b);
      L.line(fx + 3, 13, fx + fw - 5, 11, wood.d2);
      for (let i = 0; i < 4; i++) L.px(fx + 3 + ((i * 5 + f * 3) % (fw - 5)), 13, [255, 180, 80, 255]);
      // hearth + mantel
      L.rect(-1, 14, W + 2, 1, st.l1);
      slab(L, -1, -3, W + 2, 2, 2, wood);
      // mantel decor: candles + clock/vase
      for (const x of [3, W - 5]) {
        L.rect(x, -7, 2, 4, c.R(c.t.paper).l1).px(x + 1, -6, c.R(c.t.paper).b);
        L.px(x, -8 - (f % 2), glow.l2).px(x, -9, withAlpha(glow.l1, 200));
        halo(G, x + 0.5, -8, 3, 3, glow.l1, 0.6 * k);
      }
      const brass = c.R('#d4a73c');
      L.ellipse(W / 2, -6, 3, 3, brass.b).ellipse(W / 2, -6, 2, 2, c.R(c.t.paper).l1).px(Math.floor(W / 2), -7, c.P.ink);
      halo(G, W / 2, 9, W * 0.42, 10, glow.l1, k);
    },
  },

  curtain: {
    top: 24,
    foot: [4, 1],
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, W, A } = c;
      const gold = c.R(lerp('#d8a842', c.t.accent2, 0.2));
      const parted = W >= 48;
      const gap = parted ? Math.max(6, Math.floor(W * 0.28)) : 0;
      const g0 = Math.floor((W - gap) / 2);
      const g1 = g0 + gap;
      if (parted) {
        L.rect(g0, -17, gap, 31, lerp(c.P.ink, A.d2, 0.35));
        L.rect(g0, 10, gap, 4, lerp(c.P.ink, A.d1, 0.25));
      }
      const fold = [A.l1, A.b, A.b, A.d1, A.d2, A.d1];
      const backstage = lerp(c.P.ink, A.d2, 0.35);
      for (let x = 0; x < W; x++)
        for (let y = -17; y < 14; y++) {
          if (parted) {
            // tie-backs pull the inner edges outward around y = 2, opening a curved gap
            const pull = Math.round(Math.max(0, 1 - Math.abs(y - 3) / 11) * 5);
            if (x >= g0 - pull && x < g1 + pull) {
              L.px(x, y, backstage);
              continue;
            }
            if (x === g0 - pull - 1 || x === g1 + pull) {
              L.px(x, y, x < g0 ? A.l2 : A.d2);
              continue;
            }
          }
          L.px(x, y, fold[(x + 6) % 6]!);
        }
      L.hline(0, 13, W, A.d2);
      for (let x = 1; x < W; x += 3) L.px(x, 14, gold.b);
      // valance with scallops + gold trim
      for (let x = -1; x <= W; x++) {
        const s = Math.round(2 * Math.abs(Math.sin(((x + 1) / 8) * Math.PI)));
        for (let y = -23; y <= -18 + s; y++) L.px(x, y, y <= -22 ? gold.b : y === -21 ? gold.d1 : A.b);
        L.px(x, -18 + s, A.d1);
        L.px(x, -23, gold.l1);
      }
      for (let x = 7; x < W; x += 8) L.px(x, -16, gold.b).px(x, -15, gold.d1);
      if (parted)
        for (const x of [g0 - 8, g1 + 5]) {
          L.hline(x, 2, 4, gold.l1).hline(x, 3, 4, gold.d1);
          L.px(x + 1, 4, gold.b).px(x + 2, 5, gold.d1);
        }
    },
  },

  spotlight: {
    across: 'repeat',
    deep: 'front',
    top: 13,
    side: 10,
    foot: [1, 1],
    anim: 'glow',
    paint(c) {
      const { b: L, g: G } = c;
      const metal = c.R(lerp(c.t.ink, c.t.metalProp, 0.4));
      const glow = c.R(c.t.glow);
      const k = animates(c, 'glow', 'flicker') ? pulse(c.frame) : 0.85;
      c.s.soft(9, 14, 5, 1.3);
      L.line(8, 0, 3, 14, metal.b).line(8, 0, 13, 14, metal.d1).line(8, 0, 8, 14, metal.b);
      L.rect(6, -1, 5, 2, metal.d1);
      L.rect(3, -9, 9, 7, metal.b).hline(3, -9, 9, metal.l1).hline(3, -3, 9, metal.d2).vline(3, -8, 5, metal.l1);
      L.rect(11, -10, 3, 9, metal.d1);
      L.ellipse(13, -5.5, 2, 3.4, glow.l2);
      L.px(4, -11, metal.b).px(5, -10, metal.b);
      cone(G, 14, -5, 22, 10, 2, 7, glow.l1, 46 * k);
      halo(G, 13, -5, 6, 6, glow.l2, k);
    },
  },

  banner: {
    top: 26,
    foot: [1, 1],
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, A, W } = c;
      const metal = c.R(lerp(c.t.ink, c.t.metalProp, 0.4));
      const gold = c.R(lerp('#d8a842', c.t.accent2, 0.2));
      const sw = animates(c, 'sway') ? sway(c.frame) : 0;
      if (W >= 32) {
        // wide cloth banner between two poles, with the label lettered across it
        c.s.softRect(0, 12, W + 1, 3);
        for (const x of [0, W - 3]) {
          L.rect(x, 12, 3, 3, metal.d1).hline(x, 12, 3, metal.b);
          L.vline(x + 1, -22, 35, metal.b).vline(x + 2, -22, 35, metal.d1);
          L.ellipse(x + 1.5, -23, 1.6, 1.6, gold.l1);
        }
        const y0 = -19;
        const y1 = -8;
        for (let x = 3; x < W - 3; x++) {
          const sag = Math.round(Math.sin(((x - 3) / (W - 6)) * Math.PI) * 1.5) + (sw && x > 6 && x < W - 6 ? (x % 7 === 0 ? sw : 0) : 0);
          for (let y = y0 + sag; y <= y1 + sag; y++) L.px(x, y, y === y0 + sag ? A.l1 : y === y1 + sag ? A.d1 : A.b);
          L.px(x, y0 + sag + 1, gold.b).px(x, y1 + sag - 1, gold.b);
          if ((x - 3) % 6 < 3) L.px(x, y1 + sag + 1, A.d1);
          if ((x - 3) % 6 === 1) L.px(x, y1 + sag + 2, A.d2);
        }
        const text = (c.label || '').trim();
        if (text) centerText(c, W / 2, y0 + 4, text, gold.l2, W - 12);
        else for (let x = 8; x < W - 8; x += 8) L.ellipse(x, y0 + 6, 1.8, 1.8, gold.l1);
        return;
      }
      c.s.soft(5, 14, 4, 1.3);
      L.rect(1, 12, 4, 3, metal.d1).hline(1, 12, 4, metal.b);
      L.vline(2, -24, 37, metal.b).vline(3, -24, 37, metal.d1);
      L.ellipse(2.5, -25, 1.6, 1.6, gold.l1);
      L.hline(2, -22, 12, metal.b);
      for (let y = -21; y <= -1; y++) {
        const bottomCut = y > -5 ? Math.abs(y + 5) : 0;
        const dx = y > -12 ? sw : 0;
        for (let x = 4; x <= 13; x++) {
          if (y > -5 && Math.abs(x - 8.5) < bottomCut + 0.5 && y >= -4 + 0) continue;
          const col = x === 4 ? A.l1 : x === 13 ? A.d1 : x === 5 ? lerp(A.b, A.l1, 0.4) : A.b;
          L.px(x + dx, y, col);
        }
      }
      L.hline(4, -21, 10, gold.b);
      const ex = 8 + (sw !== 0 ? sw : 0);
      L.ellipse(ex + 0.5, -12, 2.6, 2.6, gold.b).px(ex, -13, gold.l2).px(ex + 1, -11, gold.d1);
    },
  },

  statue: {
    across: 'repeat',
    deep: 'front',
    top: 25,
    foot: [1, 1],
    paint(c) {
      const { b: L, W } = c;
      const st = c.R(c.t.stoneProp);
      const kind = hashStr(c.label || 'statue') % 3;
      c.s.softRect(1, 11, W, 4);
      slab(L, 1, 2, W - 2, 3, 12, st);
      inset(L, 4, 7, W - 8, 5, st);
      const cx = Math.floor(W / 2);
      if (kind === 2) {
        // bust on a column
        L.rect(cx - 2, -8, 5, 10, st.b).vline(cx - 2, -8, 10, st.l1).vline(cx + 2, -8, 10, st.d1);
        L.rect(cx - 4, -11, 9, 3, st.b).hline(cx - 4, -11, 9, st.l1);
        L.ellipse(cx + 0.5, -15, 3.2, 3.6, st.b).px(cx - 1, -17, st.l1).px(cx, -17, st.l1).px(cx + 2, -14, st.d1);
        return;
      }
      for (let y = -15; y <= 1; y++) {
        const half = 2 + Math.round(((y + 15) * 3) / 16);
        L.hline(cx - half, y, half * 2 + 1, st.b);
        L.px(cx - half, y, st.l1).px(cx + half, y, st.d1);
        if (y > -10 && (y + 15) % 4 === 0) L.px(cx + 1, y, st.d1);
      }
      L.ellipse(cx + 0.5, -18, 3, 3.2, st.b).px(cx - 1, -20, st.l1).px(cx, -20, st.l1).px(cx + 2, -17, st.d1);
      if (kind === 0) {
        L.line(cx + 3, -13, cx + 5, -21, st.b);
        L.ellipse(cx + 5.5, -23, 1.6, 1.6, c.R(c.t.glow).l1);
      } else {
        L.rect(cx - 5, -10, 4, 3, c.R(c.t.paper).b).px(cx - 5, -10, c.R(c.t.paper).l1);
      }
    },
  },

  pedestal: {
    across: 'repeat',
    top: 11,
    side: 4,
    foot: [1, 1],
    paint(c) {
      const { b: L, g: G, A } = c;
      const st = c.R(c.t.stoneProp);
      c.s.softRect(2, 12, 13, 3);
      slab(L, 1, 10, 14, 2, 3, st);
      for (let x = 4; x < 12; x++) L.vline(x, -2, 12, x === 4 ? st.l1 : x === 11 ? st.d1 : (x - 4) % 2 === 0 ? lerp(st.b, st.l1, 0.3) : st.b);
      slab(L, 2, -6, 12, 2, 3, st);
      const glowing = animates(c, 'glow', 'flicker');
      const k = glowing ? pulse(c.frame) : 0.7;
      L.ellipse(8, -8, 2.8, 2.8, A.b).px(7, -9, A.l2).px(9, -7, A.d1);
      halo(G, 8, -8, 6, 6, A.l1, k * (glowing ? 1 : 0.6));
    },
    accent: (t) => t.energy,
  },

  crystal: {
    across: 'repeat',
    top: 17,
    side: 6,
    foot: [1, 1],
    anim: 'glow',
    accent: (t) => t.energy,
    paint(c) {
      const { b: L, g: G, A, frame: f } = c;
      const rock = c.R(c.t.stoneProp);
      const k = animates(c, 'glow', 'flicker') ? pulse(f) : 0.8;
      c.s.soft(9, 13, 6, 1.8);
      L.ellipse(8, 11, 7, 3.5, rock.d1);
      L.ellipse(8, 10, 6.5, 3, rock.b);
      L.ellipse(6, 9, 3.5, 1.5, rock.l1);
      const shards: Array<[number, number, number, number, number]> = [
        [8, 10, 18, 5, 0],
        [4, 11, 10, 4, -2],
        [12, 11, 12, 4, 2],
        [10, 12, 6, 3, 1],
      ];
      const bright = lerp(A.l1, A.l2, k - 0.5);
      for (const [x, base, h, w, lean] of shards) {
        for (let i = 0; i <= h; i++) {
          const t = i / h;
          const y = base - i;
          const half = Math.max(0, Math.round((w / 2) * Math.min(1, (1 - t) * 2.6)));
          const cx = Math.round(x + lean * t);
          for (let dx = -half; dx <= half; dx++) L.px(cx + dx, y, dx < 0 ? bright : dx === 0 ? A.l2 : dx === half ? A.d1 : A.b);
        }
      }
      for (let i = 0; i < 3; i++) {
        const sx = 3 + ((i * 5 + f * 3) % 11);
        const sy = -4 - ((i * 4 + f * 2) % 10);
        G.px(sx, sy, withAlpha('#ffffff', 220)).px(sx - 1, sy, withAlpha(A.l2, 120)).px(sx + 1, sy, withAlpha(A.l2, 120));
      }
      halo(G, 8, 0, 9, 12, A.l1, k);
    },
  },

  portal: {
    across: 'repeat',
    top: 27,
    side: 6,
    foot: [1, 1],
    anim: 'glow',
    paint(c) {
      const { b: L, g: G, W, frame: f } = c;
      const E = c.tint ? c.A : c.R(PORTAL_COLORS[hashStr(c.label || 'portal') % PORTAL_COLORS.length]!);
      const st = c.R(c.t.stoneProp);
      const k = animates(c, 'glow', 'flicker', 'spin') ? pulse(f) : 0.85;
      const cx = W / 2;
      c.s.softRect(-1, 12, W + 2, 3);
      // energy field
      for (let y = -20; y <= 11; y++)
        for (let x = 3; x < W - 3; x++) {
          const inArch = y > -15 || Layer.inEllipse(x, y, cx, -15, cx - 3, 6);
          if (!inArch) continue;
          const dx = x + 0.5 - cx;
          const dy = (y + 0.5 - -4) * 0.55;
          const r = Math.sqrt(dx * dx + dy * dy);
          const ang = Math.atan2(dy, dx);
          const v = ang * 1.6 + r * 0.75 - f * 1.4;
          const band = ((Math.floor(v) % 3) + 3) % 3;
          const col = r < 1.6 ? E.l2 : [E.d1, E.b, E.l1][band]!;
          L.px(x, y, lerp(col, E.l2, r < 3 ? 0.35 * k : 0));
        }
      // pillars
      for (const px of [0, W - 4]) {
        L.rect(px, -16, 4, 28, st.b).vline(px, -16, 28, st.l1).vline(px + 3, -16, 28, st.d1);
        for (let y = -14; y < 10; y += 6) L.hline(px, y, 4, st.d1);
        L.px(px + 1, -10, E.l1).px(px + 2, -4, E.l1).px(px + 1, 2, E.l1);
      }
      // arch
      for (let y = -25; y <= -15; y++)
        for (let x = 0; x < W; x++) {
          if (!Layer.inEllipse(x, y, cx, -15, cx, 10) || Layer.inEllipse(x, y, cx, -15, cx - 3.5, 6.5)) continue;
          L.px(x, y, x < cx - 4 ? st.l1 : x > cx + 3 ? st.d1 : st.b);
        }
      L.rect(cx - 2, -27, 4, 4, st.l1).px(cx - 1, -26, E.l2).px(cx, -26, E.l1);
      slab(L, -1, 11, W + 2, 2, 2, st);
      for (let i = 0; i < 3; i++) {
        const sx = Math.round(cx - 4 + ((i * 3 + f * 2) % 9));
        const sy = 8 - ((i * 7 + f * 4) % 24);
        G.px(sx, sy, withAlpha('#ffffff', 200));
      }
      halo(G, cx, -5, 12, 17, E.l1, k);
    },
  },

  globe: {
    across: 'repeat',
    top: 13,
    foot: [1, 1],
    anim: 'spin',
    paint(c) {
      const { b: L, frame: f } = c;
      const wood = c.R(c.t.furniture);
      const brass = c.R('#c9a24a');
      const sea = c.R('#4f8fd0');
      const land = c.R('#7fbf6a');
      c.s.soft(9, 14, 5, 1.5);
      L.ellipse(8, 13, 5, 1.6, wood.d1).ellipse(8, 12.5, 4, 1.2, wood.b);
      L.rect(7, 4, 2, 9, wood.b).vline(8, 4, 9, wood.d1);
      L.hline(5, 4, 6, wood.l1);
      const cx = 8;
      const cy = -3;
      const r = 6;
      const off = c.frames > 1 ? f * 4 : 0;
      for (let y = cy - r; y <= cy + r; y++)
        for (let x = cx - r; x <= cx + r; x++) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          if (dx * dx + dy * dy > r * r) continue;
          const span = Math.sqrt(Math.max(0.01, r * r - dy * dy));
          const lon = Math.floor((Math.asin(Math.max(-1, Math.min(1, dx / span))) / Math.PI) * 16 + 8 + off);
          const isLand = noise2(((lon % 16) + 16) % 16, Math.floor((dy + r) / 2.5), 4242) > 0.55;
          const base = isLand ? land : sea;
          const lit = dx + dy < -3 ? base.l1 : dx + dy > 4 ? base.d1 : base.b;
          L.px(x, y, lit);
        }
      L.px(cx - 3, cy - 3, withAlpha('#ffffff', 200));
      for (let a = -60; a <= 150; a += 6) {
        const rad = (a * Math.PI) / 180;
        L.px(Math.round(cx + Math.cos(rad) * (r + 1.3)), Math.round(cy + Math.sin(rad) * (r + 1.3)), brass.b);
      }
      L.px(cx, cy - r - 2, brass.l1).px(cx, cy + r + 1, brass.d1);
    },
  },

  stone_block: {
    across: 'repeat',
    top: 8,
    foot: [1, 1],
    paint(c) {
      const { b: L, W } = c;
      const st = c.R(c.t.stoneProp);
      const moss = c.R(c.t.hedge);
      c.s.softRect(1, 11, W, 4);
      slab(L, 1, -5, W - 2, 6, 13, st);
      L.line(4, -3, 7, -1, st.d1);
      inset(L, 4, 4, W - 8, 7, st);
      L.rect(6, 6, W - 12, 3, st.d1).px(7, 7, st.l1);
      L.line(W - 5, 2, W - 7, 6, st.d2);
      for (let x = 1; x < W - 1; x++) if (noise2(x, 1, c.seed) > 0.62) L.px(x, 1, moss.b).px(x, 2, noise2(x, 2, c.seed) > 0.5 ? moss.d1 : st.b);
    },
  },

  sealed_door: {
    deep: 'front',
    top: 25,
    side: 4,
    foot: [2, 1],
    paint(c) {
      const { b: L, g: G, W, A } = c;
      const st = c.R(c.t.stoneProp);
      const door = c.R(lerp(c.t.stoneProp, c.t.metalProp, 0.55));
      const metal = c.R(lerp(c.t.ink, c.t.metalProp, 0.4));
      const glowing = animates(c, 'glow', 'flicker');
      const k = glowing ? pulse(c.frame) : 0.75;
      c.s.softRect(0, 12, W + 1, 3);
      // frame
      for (const x of [0, W - 4]) {
        L.rect(x, -20, 4, 35, st.b).vline(x, -20, 35, st.l1).vline(x + 3, -20, 35, st.d1);
        for (let y = -16; y < 14; y += 6) L.hline(x, y, 4, st.d1);
      }
      slab(L, -1, -25, W + 2, 2, 4, st);
      // door leaves
      L.rect(4, -19, W - 8, 34, door.b);
      for (let y = -19; y < 15; y += 7) L.hline(4, y, W - 8, door.l1).hline(4, y + 1, W - 8, door.d1);
      L.vline(Math.floor(W / 2) - 1, -19, 34, door.d2).vline(Math.floor(W / 2), -19, 34, door.l1);
      for (let y = -17; y < 14; y += 7) for (const x of [6, W - 7]) L.px(x, y, door.l2);
      // chains
      L.line(5, -12, W - 6, 6, metal.b);
      L.line(W - 6, -12, 5, 6, metal.b);
      // seal
      const cx = W / 2;
      L.ellipse(cx, -3, 6, 6, metal.d1);
      L.ellipse(cx, -3, 5, 5, lerp(c.R('#d4a73c').b, metal.b, 0.2));
      L.ellipse(cx, -3, 3, 3, glowing ? lerp(A.b, A.l2, k - 0.5) : A.d1);
      L.px(Math.floor(cx), -6, A.l2).px(Math.floor(cx) - 3, -3, A.l1).px(Math.floor(cx) + 2, -3, A.l1).px(Math.floor(cx), 0, A.l1);
      halo(G, cx, -3, 9, 9, A.l1, glowing ? k : 0.35);
    },
    accent: (t) => t.energy,
  },

  lock: {
    across: 'repeat',
    top: 11,
    foot: [1, 1],
    paint(c) {
      const { b: L } = c;
      const st = c.R(c.t.stoneProp);
      const brass = c.R('#d4a73c');
      const steel = c.R(c.t.metalProp);
      c.s.softRect(2, 12, 13, 3);
      slab(L, 3, 4, 10, 2, 9, st);
      for (let a = 0; a <= 180; a += 10) {
        const rad = (a * Math.PI) / 180;
        const x = Math.round(8 - Math.cos(rad) * 3.4);
        const y = Math.round(-5 - Math.sin(rad) * 4.5);
        L.px(x, y, steel.l1).px(x, y + 1, steel.d1);
      }
      L.vline(4, -5, 3, steel.b).vline(11, -5, 3, steel.b);
      L.rrect(2, -3, 12, 9, brass.b, 2);
      L.hline(3, -3, 10, brass.l2).vline(2, -2, 7, brass.l1).vline(13, -2, 7, brass.d1).hline(3, 5, 10, brass.d2);
      L.ellipse(8, 0, 1.4, 1.4, c.P.ink).vline(8, 1, 2, c.P.ink);
      for (const x of [4, 11]) L.px(x, 3, brass.d1);
      if (animates(c, 'glow', 'flicker')) {
        const E = c.R(c.t.energy);
        const k = pulse(c.frame);
        for (let a = 0; a < 12; a++) {
          if ((a + c.frame) % 3 === 0) continue;
          const ang = (a / 12) * Math.PI * 2;
          c.g.px(Math.round(8 + Math.cos(ang) * 6.5), Math.round(1 + Math.sin(ang) * 6), withAlpha(E.l2, 200 * k));
        }
        halo(c.g, 8, 1, 8, 8, E.l1, 0.6 * k);
      }
    },
  },

  symbol_panel: {
    top: 15,
    foot: [2, 1],
    accent: (t) => t.energy,
    paint(c) {
      const { b: L, g: G, W, A } = c;
      const st = c.R(c.t.stoneProp);
      const glowing = animates(c, 'glow', 'flicker', 'screen');
      c.s.softRect(1, 11, W, 4);
      slab(L, 1, -14, W - 2, 3, 28, st);
      inset(L, 3, -9, W - 6, 17, st);
      const n = Math.max(1, Math.floor((W - 6) / 8));
      for (let i = 0; i < n; i++) {
        const x = Math.round(3 + ((i + 0.5) * (W - 6)) / n);
        const y = -1;
        const k = glowing ? pulse(c.frame + i) : 0.75;
        const col = lerp(A.b, A.l2, k - 0.4);
        L.rect(x - 3, y - 4, 7, 8, st.d1);
        switch ((i + hashStr(c.label)) % 4) {
          case 0:
            for (let a = 0; a < 24; a++) L.px(Math.round(x + Math.cos((a / 24) * 6.283) * 2.4), Math.round(y + Math.sin((a / 24) * 6.283) * 2.4), col);
            break;
          case 1:
            L.line(x - 2, y + 2, x, y - 2, col).line(x, y - 2, x + 2, y + 2, col).hline(x - 2, y + 2, 5, col);
            break;
          case 2:
            L.frame(x - 2, y - 2, 5, 5, col);
            L.px(x, y, col);
            break;
          default:
            L.vline(x, y - 3, 7, col).hline(x - 2, y, 5, col).px(x - 1, y - 2, col).px(x + 1, y + 2, col);
        }
        halo(G, x + 0.5, y, 5, 5, A.l1, glowing ? k : 0.3);
      }
    },
  },

  tablet: {
    across: 'repeat',
    top: 15,
    foot: [1, 1],
    paint(c) {
      const { b: L } = c;
      const st = c.R(c.t.stoneProp);
      const base = c.R(lerp(c.t.stoneProp, c.t.ink, 0.25));
      c.s.softRect(2, 12, 13, 3);
      slab(L, 1, 9, 14, 2, 4, base);
      for (let y = -13; y <= 9; y++) {
        const half = y < -10 ? Math.round(Math.sqrt(Math.max(0, 9 - (y + 10) * (y + 10))) * 1.6) : 5;
        if (half <= 0) continue;
        L.hline(8 - half, y, half * 2, st.b);
        L.px(8 - half, y, st.l1).px(8 + half - 1, y, st.d1);
      }
      for (let y = -9; y <= 6; y += 3) {
        const len = 4 + ((y * 7) % 3);
        L.hline(5, y, len, st.d1).hline(5, y + 1, len, st.l1);
      }
      L.line(10, -6, 11, -3, st.d2);
    },
  },

  podium: {
    across: 'repeat',
    deep: 'front',
    top: 12,
    foot: [1, 1],
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, W, A } = c;
      const wood = c.R(c.t.furniture);
      const metal = c.R(lerp(c.t.ink, c.t.metalProp, 0.4));
      c.s.softRect(1, 12, W, 3);
      L.rect(2, 0, W - 4, 14, wood.b).vline(2, 0, 14, wood.l1).vline(W - 3, 0, 14, wood.d1).hline(2, 13, W - 4, wood.d2);
      L.ellipse(W / 2, 6, 3, 3, A.b).px(Math.floor(W / 2) - 1, 5, A.l1);
      L.rect(1, 13, W - 2, 2, wood.d1);
      slab(L, 1, -4, W - 2, 3, 2, wood);
      L.rect(4, -4, 6, 3, c.R(c.t.paper).l1);
      L.line(W - 4, -4, W - 3, -9, metal.b);
      L.ellipse(W - 3, -10, 1.6, 1.8, metal.d1).px(W - 4, -11, metal.l1);
    },
  },

  microphone: {
    across: 'repeat',
    deep: 'front',
    top: 19,
    foot: [1, 1],
    paint(c) {
      const { b: L } = c;
      const metal = c.R(lerp(c.t.ink, c.t.metalProp, 0.45));
      c.s.soft(9, 14, 5, 1.3);
      L.line(8, 10, 3, 14, metal.b).line(8, 10, 13, 14, metal.d1).line(8, 10, 8, 14, metal.b);
      L.vline(8, -12, 23, metal.b).vline(9, -12, 23, metal.d1);
      L.rect(7, -13, 3, 2, metal.d2);
      L.ellipse(8.5, -16, 2.5, 3.2, metal.d1);
      L.px(7, -18, metal.l2).px(8, -17, metal.l1).px(7, -16, metal.l1).px(9, -15, metal.b);
      L.hline(6, -14, 5, c.R(c.t.accent).b);
      L.line(9, 13, 14, 14, withAlpha(c.P.ink, 200));
    },
  },

  stage_steps: {
    deep: 'front',
    top: 4,
    foot: [2, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(c.t.stage);
      const trim = c.R(c.t.accent2);
      c.s.softRect(0, 12, W + 1, 3);
      slab(L, 0, -3, W, 3, 4, wood);
      slab(L, 0, 2, W, 3, 4, wood);
      slab(L, 0, 7, W, 3, 6, wood);
      for (const y of [-1, 4, 9]) L.hline(0, y, W, trim.l1);
      L.vline(0, -3, 16, wood.l1).vline(W - 1, -3, 16, wood.d2);
    },
  },

  sign: {
    deep: 'front',
    top: 15,
    foot: [1, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(lerp(c.t.furniture, '#b5824e', 0.3));
      const ink = c.R(lerp(c.t.ink, c.t.furniture, 0.2));
      c.s.soft(W / 2 + 1, 14, Math.max(3, W / 4), 1.3);
      if (W <= 16) post(L, 7, -5, 19, wood);
      else {
        post(L, 3, -5, 19, wood);
        post(L, W - 5, -5, 19, wood);
      }
      L.rrect(1, -14, W - 2, 10, wood.b, 1);
      L.hline(2, -14, W - 4, wood.l1).hline(2, -5, W - 4, wood.d2).vline(1, -13, 8, wood.l1).vline(W - 2, -13, 8, wood.d1);
      L.hline(3, -12, W - 6, withAlpha(wood.d1, 120));
      if (animates(c, 'glow', 'flicker')) {
        // marquee bulbs chasing around the board
        let i = 0;
        const bulb = (x: number, y: number) => {
          const on = (i++ + c.frame) % 3 !== 0;
          L.px(x, y, on ? c.R(c.t.glow).l2 : c.R(c.t.glow).d1);
          if (on) halo(c.g, x + 0.5, y + 0.5, 2, 2, c.t.glow, 0.5);
        };
        for (let x = 2; x < W - 2; x += 3) bulb(x, -15);
        for (let x = 2; x < W - 2; x += 3) bulb(x, -4);
      }
      const word = (c.label || '').trim();
      const fitted = fitText(word, W - 6);
      if (word && (!c.bakedText || (fitted.text && !fitted.cut))) {
        centerText(c, W / 2, -11, word, ink.b, W - 6);
      } else {
        L.hline(4, -9, W - 9, ink.b);
        L.px(W - 6, -10, ink.b).px(W - 6, -8, ink.b).px(W - 5, -9, ink.b);
      }
    },
  },

  document: {
    across: 'repeat',
    top: 9,
    foot: [1, 1],
    paint(c) {
      const { b: L } = c;
      const wood = c.R(c.t.furniture);
      const pg = c.R(c.t.paper);
      const seal = c.R(c.t.accent);
      c.s.softRect(2, 12, 13, 3);
      L.line(4, 14, 11, 3, wood.d1).line(12, 14, 5, 3, wood.b);
      slab(L, 2, -1, 12, 4, 2, wood);
      L.rect(3, -6, 10, 8, pg.l1).hline(3, 1, 10, pg.b).vline(12, -6, 8, pg.b);
      for (let y = -4; y < 0; y++) L.hline(4, y, 7 - (y % 2 === 0 ? 2 : 0), withAlpha(pg.d2, 160));
      L.ellipse(11, 0, 1.6, 1.6, seal.b).px(10, -1, seal.l1);
      L.line(14, -2, 15, -8, c.R(c.t.paper).l2).px(14, -1, c.P.ink);
    },
  },

  household_item: {
    across: 'repeat',
    top: 9,
    foot: [1, 1],
    paint(c) {
      const { b: L } = c;
      const label = c.label.toLowerCase();
      const pick = /basket|laundry|cloth/.test(label)
        ? 0
        : /broom|sweep|clean/.test(label)
          ? 1
          : /kettle|tea|pot|cook/.test(label)
            ? 2
            : /box|parcel|package/.test(label)
              ? 3
              : hashStr(c.label || 'item') % 4;
      c.s.soft(9, 13, 6, 1.6);
      if (pick === 0) {
        const wicker = c.R('#c8a46a');
        L.ellipse(8, 9, 6.5, 5, wicker.b);
        for (let y = 5; y < 14; y += 2) L.hline(2, y, 13, withAlpha(wicker.d1, 170));
        for (let x = 3; x < 14; x += 3) L.vline(x, 5, 9, withAlpha(wicker.l1, 140));
        L.ellipse(8, 5, 5.5, 2, wicker.d2);
        L.ellipse(6, 4, 3, 2, c.R(c.t.accent).l1).ellipse(10, 3.5, 3, 2, c.R(c.t.accent2).l1).ellipse(8, 2.5, 2, 1.5, c.R(c.t.paper).b);
      } else if (pick === 1) {
        const stick = c.R('#b07a45');
        const bristle = c.R('#d9b55a');
        L.line(11, -7, 6, 9, stick.b);
        L.rect(3, 9, 6, 4, bristle.b).hline(3, 9, 6, bristle.l1);
        for (let x = 3; x < 9; x++) L.px(x, 13, x % 2 ? bristle.d1 : bristle.b);
        const pan = c.R(c.t.accent2);
        L.rect(9, 10, 5, 4, pan.b).hline(9, 10, 5, pan.l1).vline(13, 6, 4, pan.d1);
      } else if (pick === 2) {
        const stool = c.R(c.t.furniture);
        const kettle = c.R(c.t.accent);
        slab(L, 2, 6, 12, 3, 2, stool);
        L.rect(3, 11, 2, 4, stool.d1).rect(11, 11, 2, 4, stool.d1);
        L.ellipse(8, 2, 4, 3, kettle.b).px(6, 0, kettle.l1).px(7, -1, kettle.l1);
        L.px(12, 1, kettle.b).px(13, 0, kettle.b).px(8, -2, kettle.d1).hline(6, -3, 4, c.P.ink);
      } else {
        const box = c.R('#c9a46c');
        slab(L, 2, 2, 12, 4, 8, box);
        L.vline(8, 2, 4, box.d1).hline(2, 5, 12, box.d1);
        L.line(2, 2, 0, 0, box.l1).line(13, 2, 15, 0, box.b);
        L.rect(5, 0, 3, 2, c.R(c.t.accent2).l1).rect(9, -1, 2, 3, c.R(c.t.accent).b);
      }
    },
  },

  easel: {
    across: 'repeat',
    deep: 'front',
    top: 18,
    foot: [1, 1],
    paint(c) {
      const { b: L } = c;
      const wood = c.R(lerp(c.t.furniture, '#c8955a', 0.3));
      const canvas = c.R('#f4efe4');
      c.s.soft(9, 14, 5, 1.4);
      L.line(8, -15, 8, 13, wood.d1);
      L.line(3, 14, 6, -15, wood.b).line(13, 14, 10, -15, wood.b);
      L.hline(2, 2, 13, wood.l1).hline(2, 3, 13, wood.d1);
      L.hline(4, 8, 9, wood.d1);
      L.rect(2, -13, 13, 15, canvas.l1);
      L.vline(14, -12, 14, canvas.d1).hline(2, 1, 13, canvas.b);
      picture(c, 3, -12, 11, 12, hashStr(c.label || 'easel') + 1);
      L.px(4, 1, c.R(c.t.accent).b).px(9, 1, c.R(c.t.accent2).b);
    },
  },

  barrel: {
    top: 5,
    foot: [1, 1],
    paint(c) {
      const { b: L } = c;
      const wood = c.R(lerp(c.t.furniture, '#a0683a', 0.3));
      const hoop = c.R(lerp(c.t.ink, c.t.metalProp, 0.4));
      for (let i = 0; i < c.w; i++) {
        const o = i * 16;
        c.s.soft(o + 9, 14, 6, 1.6);
        for (let y = -1; y < 15; y++) {
          const t = (y - 6.5) / 8;
          const half = Math.round(6 + (1 - t * t) * 1.2);
          for (let dx = -half; dx < half; dx++) {
            const x = o + 8 + dx;
            const stave = (dx + 16) % 3 === 0;
            L.px(x, y, dx <= -half + 1 ? wood.l1 : dx >= half - 2 ? wood.d1 : stave ? lerp(wood.b, wood.d1, 0.5) : wood.b);
          }
        }
        for (const y of [2, 10]) {
          L.hline(o + 1, y, 14, hoop.b);
          L.px(o + 2, y, hoop.l1);
        }
        L.ellipse(o + 8, -1, 6, 2.2, wood.d1);
        L.ellipse(o + 8, -1.4, 5, 1.6, wood.l1);
        L.hline(o + 5, -1, 6, withAlpha(wood.d1, 170));
      }
    },
  },

  crate: {
    top: 5,
    foot: [1, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(lerp(c.t.furniture, '#c8955a', 0.35));
      c.s.softRect(1, 11, W, 4);
      slab(L, 1, -3, W - 2, 5, 13, wood);
      for (let y = -2; y < 2; y += 2) L.hline(2, y, W - 4, withAlpha(wood.b, 150));
      const fy = 2;
      L.frame(1, fy, W - 2, 13, wood.d1);
      L.rect(2, fy + 1, W - 4, 11, wood.b);
      for (let y = fy + 4; y < fy + 12; y += 4) L.hline(2, y, W - 4, wood.d1);
      L.line(3, fy + 11, W - 4, fy + 1, wood.l1);
      L.line(3, fy + 12, W - 4, fy + 2, wood.d1);
      for (const [x, y] of [
        [2, fy + 1],
        [W - 3, fy + 1],
        [2, fy + 11],
        [W - 3, fy + 11],
      ] as const)
        L.px(x, y, wood.d2);
      if (c.label && W >= 32) centerText(c, W / 2, fy + 4, c.label, wood.d2, W - 8, c.label.split(/\s+/)[0] ?? '');
    },
  },

  toolbox: {
    across: 'repeat',
    top: 4,
    foot: [1, 1],
    accent: () => '#d9433f',
    paint(c) {
      const { b: L, A } = c;
      const metal = c.R(c.t.metalProp);
      c.s.softRect(1, 12, 15, 3);
      L.line(4, 3, 1, -2, c.R('#e8c33a').b).px(1, -3, c.R('#e8c33a').l1);
      L.line(11, 3, 13, -2, metal.l1).px(14, -3, metal.b).px(12, -3, metal.b);
      slab(L, 1, 3, 14, 3, 9, A);
      L.hline(1, 8, 14, A.d1);
      L.rect(5, 0, 6, 1, metal.b).vline(5, 1, 2, metal.d1).vline(10, 1, 2, metal.d1);
      L.rect(7, 7, 2, 2, metal.l1);
    },
  },

  cart_broken: {
    deep: 'front',
    top: 17,
    side: 4,
    foot: [2, 1],
    anim: 'none',
    paint(c) {
      const { b: L, g: G, W, frame: f } = c;
      const wood = c.R(lerp(c.t.furniture, '#b5824e', 0.3));
      const metal = c.R(c.t.metalProp);
      const sparking = animates(c, 'flicker', 'glow');
      c.s.softRect(0, 11, W + 2, 4);
      // dropped wheel lying flat
      L.ellipse(5, 13, 5, 1.8, wood.d1).ellipse(5, 12.5, 3.5, 1.1, wood.b).px(5, 12, metal.l1);
      // tilted bed
      for (let x = 2; x < W - 1; x++) {
        const tilt = Math.round(((W - 1 - x) / W) * 3);
        for (let y = 1 + tilt; y < 8 + tilt; y++) L.px(x, y, y === 1 + tilt ? wood.l1 : y < 4 + tilt ? lerp(wood.l1, wood.b, 0.5) : (x % 5 === 0 ? wood.d1 : wood.b));
        L.px(x, 8 + tilt, wood.d2);
      }
      // cracked axle
      L.line(3, 11, W - 6, 9, wood.d2);
      L.px(Math.floor(W / 2), 9, c.P.ink).px(Math.floor(W / 2) + 1, 11, c.P.ink);
      // intact wheel
      const wx = W - 6;
      for (let a = 0; a < 32; a++) L.px(Math.round(wx + Math.cos((a / 32) * 6.283) * 4.2), Math.round(10 + Math.sin((a / 32) * 6.283) * 4.2), wood.d1);
      L.line(wx - 3, 10, wx + 3, 10, wood.b).line(wx, 7, wx, 13, wood.b).px(wx, 10, metal.l1);
      // lantern pole + lanterns
      L.vline(W - 3, -15, 17, wood.d1).hline(W - 16, -15, 14, wood.b);
      const lan = ['#f2a65a', '#e8604a', '#f2d16b'];
      for (let i = 0; i < 3; i++) {
        const lx = W - 15 + i * 5;
        const broken = i === 1;
        const r = c.R(broken ? '#7a6a5a' : lan[i]!);
        L.vline(lx + 1, -14, 2, wood.d1);
        L.rrect(lx, -12, 4, 5, r.b, 1);
        L.px(lx + 1, -11, r.l1);
        if (broken) L.line(lx, -12, lx + 3, -8, c.P.ink);
        else if (!sparking || f % 2 === 0) halo(G, lx + 2, -10, 4, 4, c.t.glow, 0.45);
      }
      // battery box (+ sparks)
      L.rect(4, -3, 6, 4, c.R('#3a4150').b).hline(4, -3, 6, c.R('#3a4150').l1).px(5, -4, '#d9433f').px(8, -4, '#3f86c8');
      if (sparking) {
        const sx = 7 + (f % 3) - 1;
        G.px(sx, -6, withAlpha('#fff2a0', 255)).px(sx + 1, -7, withAlpha('#ffd84a', 220)).px(sx - 1, -5, withAlpha('#ffd84a', 200));
        halo(G, sx, -6, 4, 4, '#ffe066', 0.7);
      }
    },
  },
};
