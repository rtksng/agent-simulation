/**
 * Furniture: seating, tables, desks, storage and work surfaces.
 */
import { Layer, lerp, withAlpha } from '../util';
import { books, grain, inset, label, panel, post, slab, type PropCtx, type PropSpec } from './kit';
import { bankersLamp, bookFlat, bookStack, cup, deskLamp, flask, glassOf, mug, openBook, paper, pencilCup, plant, plateOfCookies, teapot, vase } from './items';
import { screen } from './screens';

/** Highlight the front rim of an ellipse (the edge facing the viewer catches the light). */
function ellipseFrontRim(L: Layer, cx: number, cy: number, rx: number, ry: number, c: [number, number, number, number]): void {
  for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
    let last = -9999;
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) if (Layer.inEllipse(x, y, cx, cy, rx, ry)) last = y;
    if (last > -9999 && Math.abs(x + 0.5 - cx) < rx * 0.85) L.px(x, last, c);
  }
}

function sofaPaint(c: PropCtx, seats: number): void {
  const { b: L, W, A } = c;
  const wood = c.R(c.t.furniture);
  c.s.softRect(1, 11, W, 4);
  // back rest
  L.rrect(1, -7, W - 2, 12, A.b, 2);
  L.hline(3, -7, W - 6, A.l1);
  L.hline(2, -6, W - 4, lerp(A.b, A.l1, 0.5));
  const inner0 = 5;
  const inner1 = W - 5;
  const cw = (inner1 - inner0) / seats;
  for (let i = 1; i < seats; i++) L.vline(Math.round(inner0 + i * cw) - 1, -4, 7, A.d1);
  for (let i = 0; i < seats; i++) L.px(Math.round(inner0 + (i + 0.5) * cw) - 1, -2, A.d1);
  L.hline(4, 3, W - 8, A.d2);
  // seat cushions
  for (let i = 0; i < seats; i++) {
    const x0 = Math.round(inner0 + i * cw);
    const x1 = Math.round(inner0 + (i + 1) * cw);
    slab(L, x0, 4, x1 - x0 - (i < seats - 1 ? 1 : 0), 4, 5, A);
  }
  // armrests
  for (const ax of [0, W - 5]) {
    L.rrect(ax, -2, 5, 15, A.b, 1);
    L.rect(ax, -2, 5, 4, A.l1).hline(ax + 1, -2, 3, A.l2);
    L.vline(ax + 4, 2, 10, A.d1).vline(ax, 2, 10, lerp(A.b, A.l1, 0.4));
    L.hline(ax, 12, 5, A.d2);
  }
  L.hline(5, 12, W - 10, A.d2);
  L.rect(2, 13, 2, 2, wood.d1).rect(W - 4, 13, 2, 2, wood.d1);
  // throw pillow
  const pil = c.R(c.tint ? c.t.paper : c.t.accent);
  L.rrect(5, -2, 6, 6, pil.b, 1).hline(6, -2, 4, pil.l1).px(7, 1, pil.d1).px(10, 3, pil.d1);
}

function tableTop(c: PropCtx, topH: number, apron: number): void {
  const { b: L, W, H, rnd } = c;
  const wood = c.R(c.t.furniture);
  c.s.softRect(1, H - 6, W, 5);
  slab(L, 0, 1, W, topH, apron, wood);
  grain(L, 1, 2, W - 2, topH - 2, wood, rnd, 0.05);
  const legY = 1 + topH + apron;
  post(L, 1, legY, H - legY, wood);
  post(L, W - 3, legY, H - legY, wood);
  if (c.w >= 3) post(L, Math.floor(W / 2) - 1, legY, H - legY - 1, wood);
}

export const FURNITURE: Record<string, PropSpec> = {
  sofa: {
    top: 9,
    foot: [3, 1],
    accent: (t) => t.fabric,
    paint: (c) => sofaPaint(c, Math.max(1, c.w)),
  },

  armchair: {
    across: 'repeat',
    top: 9,
    foot: [1, 1],
    accent: (t) => t.fabric,
    paint(c) {
      const { b: L, W, A } = c;
      const wood = c.R(c.t.furniture);
      c.s.softRect(1, 11, W, 4);
      L.rrect(2, -8, W - 4, 13, A.b, 2);
      L.hline(4, -8, W - 8, A.l1).hline(3, -7, W - 6, lerp(A.b, A.l1, 0.5));
      L.px(Math.floor(W / 2) - 1, -3, A.d1).px(Math.floor(W / 2), -3, A.d1);
      L.hline(4, 3, W - 8, A.d2);
      slab(L, 4, 3, W - 8, 5, 4, A);
      for (const ax of [0, W - 4]) {
        L.rrect(ax, -3, 4, 15, A.b, 1);
        L.rect(ax, -3, 4, 4, A.l1).hline(ax + 1, -3, 2, A.l2);
        L.vline(ax + 3, 1, 10, A.d1);
        L.hline(ax, 11, 4, A.d2);
      }
      L.hline(4, 11, W - 8, A.d2);
      L.rect(2, 12, 2, 2, wood.d1).rect(W - 4, 12, 2, 2, wood.d1);
    },
  },

  chair: {
    across: 'repeat',
    top: 8,
    foot: [1, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(c.t.furniture);
      c.s.softRect(2, 11, W - 3, 4);
      post(L, 3, -7, 12, wood);
      post(L, W - 5, -7, 12, wood);
      L.rect(3, -7, W - 6, 3, wood.b).hline(3, -7, W - 6, wood.l1).hline(3, -5, W - 6, wood.d1);
      L.rect(4, -2, W - 8, 2, wood.b).hline(4, -2, W - 8, wood.l1);
      slab(L, 2, 4, W - 4, 5, 2, wood);
      L.rrect(3, 4, W - 6, 4, c.A.l1, 1).hline(4, 7, W - 8, c.A.b);
      post(L, 2, 10, 5, wood);
      post(L, W - 4, 10, 5, wood);
    },
  },

  table: {
    deep: 'any',
    top: 7,
    foot: [4, 2],
    paint(c) {
      const { b: L, W, H, rnd } = c;
      const topH = Math.max(5, H - 9);
      tableTop(c, topH, 3);
      const midY = 1 + Math.floor(topH / 2);
      if (c.w >= 3 && topH >= 8) {
        const run = c.R(c.t.accent);
        L.rect(5, midY - 2, W - 10, 5, run.l1).hline(5, midY - 2, W - 10, run.l2).hline(5, midY + 2, W - 10, run.b);
        for (let x = 6; x < W - 6; x += 3) L.px(x, midY, run.b);
      }
      vase(c, Math.floor(W / 2), midY + 1);
      if (W >= 32) {
        const spots = Math.floor(W / 16);
        for (let i = 0; i < spots; i++) {
          const x = 3 + i * 16 + rnd.int(0, 6);
          if (Math.abs(x + 2 - W / 2) < 6) continue;
          const roll = rnd.next();
          const y = topH > 10 ? (rnd.chance(0.5) ? 3 : topH - 4) : 2;
          if (roll < 0.4) paper(c, x, y);
          else if (roll < 0.7) cup(c, x, y + 1);
          else bookFlat(c, x, y);
        }
      }
    },
  },

  round_table: {
    deep: 'any',
    top: 6,
    foot: [2, 1],
    paint(c) {
      const { b: L, W, H, rnd } = c;
      const wood = c.R(lerp(c.t.furniture, c.t.paper, 0.12));
      const cx = W / 2;
      const ry = Math.max(4, (H - 7) / 2);
      const rx = W / 2 - 1;
      const cy = ry + 1;
      c.s.soft(cx + 1, H - 2, rx * 0.6, 2);
      if (c.w >= 3) {
        post(L, 5, cy + 2, H - cy - 3, wood);
        post(L, W - 7, cy + 2, H - cy - 3, wood);
      }
      L.rect(cx - 1, cy, 3, H - cy - 1, wood.d1).vline(cx - 1, cy, H - cy - 1, wood.b);
      L.ellipse(cx, H - 2, 5, 1.5, wood.d1);
      L.ellipse(cx, cy + 2, rx, ry, wood.d2);
      L.ellipse(cx, cy + 1, rx, ry, wood.b);
      L.ellipse(cx, cy, rx, ry, wood.l1);
      L.ellipse(cx - 1, cy - 1, rx - 3, ry - 2, lerp(wood.l1, wood.l2, 0.3));
      ellipseFrontRim(L, cx, cy, rx, ry, wood.l2);
      // items
      if (c.w >= 3) {
        teapot(c, Math.floor(cx) - 4, Math.floor(cy) - 2);
        plateOfCookies(c, Math.floor(cx) + 6, Math.floor(cy) + 1);
        cup(c, Math.floor(cx) - 12, Math.floor(cy));
        cup(c, Math.floor(cx) + 12, Math.floor(cy) - 2);
        if (c.h >= 2) paper(c, Math.floor(cx) - 3, Math.floor(cy) + 4, 6, 4);
      } else {
        cup(c, Math.floor(cx) - 6, Math.floor(cy) - 1);
        if (rnd.chance(0.7)) cup(c, Math.floor(cx) + 3, Math.floor(cy), c.R(c.t.accent));
        else plateOfCookies(c, Math.floor(cx) + 2, Math.floor(cy) - 1);
        if (W >= 32) vase(c, Math.floor(cx), Math.floor(cy) + 1);
      }
    },
  },

  desk: {
    top: 9,
    foot: [2, 1],
    paint(c) {
      const { b: L, W, rnd } = c;
      const wood = c.R(c.t.furniture);
      c.s.softRect(0, 11, W + 1, 4);
      slab(L, 0, 2, W, 6, 7, wood);
      const pw = Math.min(12, Math.max(6, Math.floor(W * 0.38)));
      panel(L, 1, 9, pw, 3, wood);
      panel(L, 1, 12, pw, 2, wood);
      L.hline(Math.floor(pw / 2) - 1, 10, 3, wood.l2).hline(Math.floor(pw / 2) - 1, 12, 3, wood.l2);
      L.rect(pw + 2, 9, W - pw - 5, 6, wood.d3);
      post(L, W - 3, 9, 6, wood);
      const doc = /doc|agree|contract|draft|deliver|report|artifact/i.test(c.label);
      if (doc) {
        const pg = c.R(c.t.paper);
        L.rect(W / 2 - 5, 2, 10, 5, pg.l1).hline(W / 2 - 5, 6, 10, pg.b);
        for (let y = 3; y < 6; y++) L.hline(W / 2 - 4, y, 7 - (y % 2) * 2, withAlpha(pg.d2, 170));
        L.px(W / 2 + 3, 5, c.R(c.t.accent).b).px(W / 2 + 4, 5, c.R(c.t.accent).d1);
        L.line(W / 2 + 6, 1, W / 2 + 9, -3, c.R(c.t.ink).l1);
        L.px(W / 2 + 9, -4, c.R(c.t.paper).l1);
      } else {
        paper(c, 3, 2, 6, 4);
        if (W >= 24) pencilCup(c, W - 6, 4);
      }
      if (W >= 32) {
        if (rnd.chance(0.5) || doc) deskLamp(c, 1, 3);
        else mug(c, W - 10, 3);
      }
    },
  },

  desk_computer: {
    top: 12,
    foot: [1, 1],
    anim: 'screen',
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(c.t.furniture);
      const bez = c.R(lerp(c.t.ink, c.t.metalProp, 0.25));
      const key = c.R(lerp(c.t.paper, c.t.metalProp, 0.35));
      c.s.softRect(0, 11, W + 1, 4);
      slab(L, 0, 2, W, 6, 7, wood);
      L.rect(2, 9, W - 10, 6, wood.d3);
      panel(L, W - 7, 9, 6, 3, wood);
      L.hline(W - 5, 10, 2, wood.l2);
      post(L, W - 7, 12, 3, wood);
      post(L, W - 3, 12, 3, wood);
      for (let i = 0; i < c.w; i++) {
        const x0 = i * 16;
        // monitor
        L.rect(x0 + 2, -10, 12, 10, bez.b).hline(x0 + 2, -10, 12, bez.l1).vline(x0 + 13, -9, 9, bez.d1).hline(x0 + 2, -1, 12, bez.d2);
        screen(c, x0 + 3, -9, 10, 7, i % 2 === 0 ? 'code' : 'chart');
        L.rect(x0 + 7, 0, 2, 2, bez.d1).hline(x0 + 5, 2, 6, bez.b);
        // keyboard + mouse
        L.rect(x0 + 3, 4, 8, 2, key.l1).hline(x0 + 3, 5, 8, key.b);
        for (let k = 0; k < 4; k++) L.px(x0 + 4 + k * 2, 4, key.d1);
        L.rect(x0 + 12, 4, 2, 2, key.l1).px(x0 + 13, 5, key.d1);
      }
      if (c.w >= 2) mug(c, W - 6, 3);
    },
  },

  bookshelf: {
    top: 26,
    foot: [2, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(c.t.furniture);
      c.s.softRect(0, 10, W + 1, 5);
      const y0 = -25;
      L.rect(0, y0, W, 40, wood.b);
      slab(L, 0, y0, W, 3, 0, wood);
      L.vline(0, y0 + 3, 37, wood.l1).vline(W - 1, y0 + 3, 37, wood.d2).vline(W - 2, y0 + 3, 37, wood.d1);
      let y = y0 + 3;
      for (let i = 0; i < 3; i++) {
        L.rect(2, y, W - 4, 9, wood.d3);
        L.hline(2, y, W - 4, lerp(wood.d3, c.P.ink, 0.4));
        L.vline(2, y, 9, lerp(wood.d3, c.P.ink, 0.25));
        books(c, 3, y + 8, W - 5, 8);
        y += 9;
        L.hline(1, y, W - 2, wood.l1).hline(1, y + 1, W - 2, wood.d1);
        y += 2;
      }
      for (let i = 1; i < c.w; i++) L.vline(i * 16 - 1, y0 + 3, 33, wood.l1).vline(i * 16, y0 + 3, 33, wood.d1);
      L.rect(0, y, W, 15 - y, wood.d1).hline(0, y, W, wood.b).hline(0, 14, W, wood.d2);
    },
  },

  cabinet: {
    top: 13,
    foot: [1, 1],
    paint(c) {
      const { b: L, W, rnd } = c;
      const wood = c.R(c.t.furniture);
      const metal = c.R(c.t.metalProp);
      c.s.softRect(0, 10, W + 1, 5);
      slab(L, 0, -10, W, 3, 25, wood);
      const doors = c.w * 2;
      const dw = (W - 2) / doors;
      for (let i = 0; i < doors; i++) {
        const x = Math.round(1 + i * dw);
        const w = Math.round(1 + (i + 1) * dw) - x - 1;
        inset(L, x, -5, w, 17, wood);
        panel(L, x + 1, -4, w - 2, 15, wood);
        L.px(i % 2 === 0 ? x + w - 2 : x + 1, 3, metal.l2).px(i % 2 === 0 ? x + w - 2 : x + 1, 4, metal.d1);
      }
      L.hline(0, 13, W, wood.d1).hline(0, 14, W, wood.d2);
      if (rnd.chance(0.6)) vase(c, Math.floor(W / 2), -11);
      else bookStack(c, Math.floor(W / 2) - 3, -8, 2);
    },
  },

  filing_cabinet: {
    top: 13,
    foot: [1, 1],
    paint(c) {
      const { b: L } = c;
      const metal = c.R(lerp(c.t.metalProp, '#7f9488', 0.25));
      const pg = c.R(c.t.paper);
      for (let i = 0; i < c.w; i++) {
        const x0 = i * 16 + 2;
        c.s.softRect(x0, 10, 13, 5);
        slab(L, x0, -12, 12, 3, 27, metal);
        for (let k = 0; k < 4; k++) {
          const y = -8 + k * 6;
          panel(L, x0 + 1, y, 10, 5, metal);
          L.hline(x0 + 4, y + 3, 4, metal.d2).hline(x0 + 4, y + 2, 4, metal.l2);
          L.rect(x0 + 4, y + 1, 4, 1, pg.l1);
        }
      }
    },
  },

  counter: {
    top: 14,
    foot: [5, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(c.t.furniture);
      const top = c.R(lerp(c.t.paper, c.t.stoneProp, 0.45));
      const metal = c.R(c.t.metalProp);
      const acc = c.R(c.t.accent);
      c.s.softRect(0, 10, W + 1, 5);
      slab(L, 0, -2, W, 6, 0, top);
      L.rect(0, 4, W, 11, wood.b);
      for (let x = 0; x < W; x += 4) L.vline(x, 6, 7, wood.d1).vline(x + 1, 6, 7, lerp(wood.b, wood.l1, 0.35));
      L.hline(0, 4, W, wood.d2);
      for (let x = 0; x < W; x++) L.px(x, 5, (x >> 1) % 2 === 0 ? acc.b : top.l1);
      L.hline(0, 13, W, wood.d1).hline(0, 14, W, wood.d2);
      // register
      L.rect(2, -7, 9, 6, metal.b).hline(2, -7, 9, metal.l1).vline(10, -6, 5, metal.d1);
      L.rect(3, -6, 5, 2, c.R(c.t.screen).l1);
      for (let k = 0; k < 3; k++) L.px(3 + k * 2, -3, metal.d2);
      // cake under a glass dome
      if (W >= 48) {
        const cx = Math.floor(W / 2);
        L.ellipse(cx, 0, 6, 1.5, top.d1);
        L.rect(cx - 4, -5, 8, 4, c.R('#f2b8c6').b).hline(cx - 4, -5, 8, c.R('#fbe3ea').l1).hline(cx - 4, -3, 8, c.R('#8a5a3a').b);
        L.px(cx - 1, -6, '#d9343f');
        for (let x = -6; x <= 6; x++) {
          const yy = Math.round(-1 - Math.sqrt(Math.max(0, 36 - x * x)) * 1.2);
          L.px(cx + x, yy, withAlpha('#eaf6ff', 150));
        }
        L.px(cx - 3, -7, withAlpha('#ffffff', 220)).px(cx - 4, -6, withAlpha('#ffffff', 200));
      }
      // jars + cups
      const jx = W - 16;
      if (jx > 14) {
        for (let k = 0; k < 2; k++) {
          const x = jx + k * 5;
          L.rect(x, -6, 4, 5, withAlpha('#e6f4ff', 190)).hline(x, -7, 4, c.R(c.t.accent2).b);
          L.px(x + 1, -4, '#c98a4a').px(x + 2, -3, '#a86a3a').px(x + 1, -2, '#c98a4a');
        }
      }
      cup(c, W - 6, -3);
      cup(c, W - 6, -6);
    },
  },

  bench: {
    top: 8,
    foot: [2, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(lerp(c.t.furniture, '#c08a50', 0.35));
      const iron = c.R(lerp(c.t.ink, c.t.metalProp, 0.3));
      c.s.softRect(1, 11, W, 4);
      for (const y of [-6, -3]) L.rect(1, y, W - 2, 2, wood.b).hline(1, y, W - 2, wood.l1);
      for (const x of [2, W - 4]) L.vline(x, -7, 16, iron.b).vline(x + 1, -7, 16, iron.d1);
      for (let i = 0; i < 3; i++) {
        const y = 2 + i * 2;
        L.rect(0, y, W, 2, i === 0 ? wood.l1 : wood.b).hline(0, y, W, i === 0 ? wood.l2 : wood.l1);
      }
      L.hline(0, 8, W, wood.d1);
      for (const x of [0, W - 2]) L.rect(x, -1, 2, 3, iron.b).px(x, -2, iron.l1).px(x + 1, -2, iron.b);
      for (const x of [2, W - 4]) L.rect(x, 9, 2, 5, iron.d1).hline(x - 1, 14, 4, iron.d2);
    },
  },

  broken_bench: {
    top: 8,
    foot: [2, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(lerp(lerp(c.t.furniture, '#c08a50', 0.3), '#8a8478', 0.45));
      const iron = c.R(lerp(lerp(c.t.ink, c.t.metalProp, 0.3), '#8a5a3a', 0.3));
      c.s.softRect(1, 11, W, 4);
      L.rect(1, -6, W - 2, 2, wood.b).hline(1, -6, W - 2, wood.l1);
      L.line(4, -3, W - 6, 0, wood.b);
      L.line(4, -2, W - 6, 1, wood.d1);
      for (const x of [2, W - 4]) L.vline(x, -7, 16, iron.b).vline(x + 1, -7, 16, iron.d1);
      L.rect(0, 2, W, 2, wood.l1).hline(0, 2, W, wood.l2);
      L.rect(0, 6, Math.floor(W / 2) - 2, 2, wood.b).hline(0, 6, Math.floor(W / 2) - 2, wood.l1);
      L.rect(Math.floor(W / 2) + 1, 7, W - Math.floor(W / 2) - 1, 2, wood.d1);
      L.px(Math.floor(W / 2) - 4, 3, wood.d2).px(Math.floor(W / 2) - 3, 2, wood.d2).px(Math.floor(W / 2) - 2, 3, wood.d2);
      L.hline(0, 8, Math.floor(W / 2) - 2, wood.d1);
      L.rect(2, 9, 2, 5, iron.d1).hline(1, 14, 4, iron.d2);
      L.line(W - 4, 10, W - 2, 14, iron.d1);
      // weeds through the slats
      const leaf = c.R(c.t.grass);
      L.px(Math.floor(W / 2), 5, leaf.l1).px(Math.floor(W / 2) - 1, 4, leaf.b).px(Math.floor(W / 2) + 1, 3, leaf.b);
    },
  },

  beanbag: {
    top: 3,
    foot: [1, 1],
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, W, A } = c;
      const cx = W / 2;
      const rx = W / 2 - 1.5;
      c.s.soft(cx + 1, 13, rx + 0.5, 2.2);
      // slouched back cushion
      L.ellipse(cx + 1, 4.5, rx - 2, 4.2, A.d1);
      L.ellipse(cx + 0.5, 4, rx - 2.5, 3.8, A.b);
      L.ellipse(cx - 1, 2.8, rx - 5, 2, A.l1);
      // wide, low seat body
      L.ellipse(cx, 10, rx, 4.6, A.d1);
      L.ellipse(cx - 0.5, 9.4, rx - 0.6, 4.1, A.b);
      L.ellipse(cx - 0.5, 8.3, rx - 3.5, 2.1, lerp(A.b, A.d1, 0.5));
      L.ellipse(cx - 2, 11.5, rx - 4, 1.4, lerp(A.b, A.l1, 0.45));
      L.px(Math.floor(cx) - 4, 2, A.l2).px(Math.floor(cx) - 3, 2, A.l2);
      L.line(Math.floor(cx) - 5, 12, Math.floor(cx) - 3, 13, A.d1);
      L.line(Math.floor(cx) + 4, 13, Math.floor(cx) + 5, 11, A.d1);
    },
  },

  pingpong_table: {
    deep: 'any',
    top: 6,
    foot: [3, 2],
    paint(c) {
      const { b: L, W, H } = c;
      const tbl = c.R(lerp('#2f7a6a', c.t.accent2, 0.2));
      const white = c.R('#f4f4ee');
      const metal = c.R(c.t.metalProp);
      c.s.softRect(1, H - 6, W, 5);
      const topH = Math.max(6, H - 9);
      const mid = 1 + Math.floor(topH / 2);
      post(L, 3, topH + 2, H - topH - 2, metal);
      post(L, W - 5, topH + 2, H - topH - 2, metal);
      slab(L, 0, 1, W, topH, 2, tbl);
      L.hline(1, 1, W - 2, white.l1).hline(1, topH, W - 2, white.b).vline(1, 2, topH - 1, white.b).vline(W - 2, 2, topH - 1, white.b);
      L.hline(2, mid, W - 4, withAlpha(white.b, 200));
      const nx = Math.floor(W / 2) - 1;
      for (let y = -2; y <= topH + 1; y++) L.px(nx, y, y % 2 === 0 ? white.l1 : withAlpha(white.d1, 200)).px(nx + 1, y, withAlpha(white.d1, 160));
      L.hline(nx, -3, 2, white.l2);
      L.rect(nx, -3, 2, 1, white.l2).rect(nx, topH + 1, 2, 2, metal.d1).rect(nx, -4, 2, 2, metal.d1);
      const red = c.R('#d9433f');
      const blk = c.R('#3a3a44');
      L.ellipse(Math.floor(W / 4), mid + 4, 2.5, 2, red.b).px(Math.floor(W / 4) - 1, mid + 3, red.l1).hline(Math.floor(W / 4) + 2, mid + 5, 3, c.R(c.t.furniture).b);
      L.ellipse(Math.floor((3 * W) / 4), mid - 3, 2.5, 2, blk.b).px(Math.floor((3 * W) / 4) - 1, mid - 4, blk.l1).hline(Math.floor((3 * W) / 4) - 5, mid - 2, 3, c.R(c.t.furniture).b);
      L.px(Math.floor(W * 0.62), mid - 5, white.l2);
      c.s.dot(Math.floor(W * 0.62) + 1, mid - 3, 200);
    },
  },

  workbench: {
    deep: 'any',
    top: 9,
    foot: [3, 1],
    paint(c) {
      const { b: L, W, H } = c;
      const wood = c.R(lerp(c.t.furniture, '#c8955a', 0.3));
      const metal = c.R(c.t.metalProp);
      const topH = Math.max(5, H - 11);
      const shelfY = H - 5;
      c.s.softRect(0, H - 5, W + 1, 4);
      post(L, 1, topH + 3, H - topH - 3, wood);
      post(L, W - 3, topH + 3, H - topH - 3, wood);
      L.rect(1, shelfY, W - 2, 2, wood.d1).hline(1, shelfY, W - 2, wood.b);
      for (let x = 5; x < W - 6; x += 9) L.rect(x, shelfY - 3, 6, 3, c.R('#c49a6c').b).hline(x, shelfY - 3, 6, c.R('#c49a6c').l1);
      slab(L, 0, 1, W, topH, 3, wood);
      grain(L, 1, 2, W - 2, topH - 2, wood, c.rnd, 0.07);
      if (topH >= 12) {
        // blueprint + a part being assembled on deep benches
        const bp = c.R('#9cc4e8');
        L.rect(Math.floor(W / 2) - 8, 6, 14, 9, bp.l1).hline(Math.floor(W / 2) - 8, 14, 14, bp.b);
        for (let y = 8; y < 14; y += 2) L.hline(Math.floor(W / 2) - 6, y, 9 - (y % 4), withAlpha(bp.d2, 170));
        L.rect(W - 14, topH - 6, 8, 5, c.R(c.t.accent).b).hline(W - 14, topH - 6, 8, c.R(c.t.accent).l1).px(W - 10, topH - 4, metal.l2);
      }
      // vise
      L.rect(1, -3, 6, 5, metal.b).hline(1, -3, 6, metal.l1).vline(6, -2, 4, metal.d1);
      L.hline(0, -1, 9, metal.d1).px(-1, -1, metal.l1).px(8, -1, metal.l1);
      // hammer
      const hx = Math.floor(W / 2) - 4;
      L.hline(hx, 3, 7, c.R('#b07a45').b).rect(hx + 6, 1, 2, 4, metal.d1).px(hx + 6, 1, metal.l1);
      // saw
      if (W >= 40) {
        const sx = W - 16;
        for (let i = 0; i < 9; i++) L.px(sx + i, 2 + (i >> 2), metal.l1).px(sx + i, 3 + (i >> 2), i % 2 ? metal.b : metal.d1);
        L.rect(sx - 3, 1, 3, 3, c.R(c.t.accent).b);
      }
      // shavings & screws
      L.px(10, 4, wood.l2).px(11, 3, wood.l2).px(W - 8, 4, metal.l2).px(W - 6, 2, metal.l2);
      L.rect(W - 7, -2, 5, 3, c.R('#d9b98a').b).hline(W - 7, -2, 5, c.R('#d9b98a').l1);
    },
  },

  shelf: {
    top: 19,
    foot: [2, 1],
    paint(c) {
      const { b: L, W, rnd } = c;
      const frame = c.R(c.t.metalProp);
      const box = c.R('#c49a6c');
      c.s.softRect(0, 11, W + 1, 4);
      for (const x of [0, W - 2]) L.vline(x, -18, 32, frame.b).vline(x + 1, -18, 32, frame.d1);
      const levels = [-11, -3, 5, 13];
      for (const y of levels) L.hline(0, y, W, frame.l1).hline(0, y + 1, W, frame.d1);
      L.hline(0, -18, W, frame.l1);
      for (let li = 0; li < 3; li++) {
        const yb = levels[li]! - 1;
        let x = 2;
        while (x < W - 4) {
          const roll = rnd.next();
          if (roll < 0.35) {
            const w = rnd.int(5, 7);
            const h = rnd.int(4, 6);
            if (x + w > W - 2) break;
            L.rect(x, yb - h + 1, w, h, box.b).hline(x, yb - h + 1, w, box.l1).vline(x + w - 1, yb - h + 2, h - 1, box.d1);
            L.hline(x + 1, yb - h + 3, w - 2, withAlpha(box.d1, 160));
            x += w + 1;
          } else if (roll < 0.65) {
            const jr = c.R(rnd.pick([c.t.accent, c.t.accent2, '#e8c33a', '#7fb8d8']));
            L.rect(x, yb - 3, 3, 4, jr.b).px(x, yb - 3, jr.l1).hline(x, yb - 4, 3, frame.l1);
            x += 4;
          } else if (roll < 0.8) {
            plant(c, x, yb);
            x += 5;
          } else x += 2;
        }
      }
    },
  },

  reading_table: {
    deep: 'any',
    top: 11,
    foot: [3, 2],
    paint(c) {
      const { W, H } = c;
      const topH = Math.max(5, H - 9);
      tableTop(c, topH, 3);
      const mid = 1 + Math.floor(topH / 2);
      bankersLamp(c, Math.floor(W / 2) - 1, Math.min(mid, 6));
      openBook(c, 3, Math.max(2, mid - 1));
      if (W >= 40) openBook(c, W - 13, Math.max(3, mid + 1));
      bookStack(c, W - 8, Math.max(5, mid - 1), 2);
      if (H >= 32) paper(c, Math.floor(W / 2) + 5, topH - 4);
    },
  },

  study_desk: {
    top: 10,
    foot: [2, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(lerp(c.t.furniture, c.t.paper, 0.15));
      c.s.softRect(0, 11, W + 1, 4);
      slab(L, 0, 2, W, 6, 7, wood);
      panel(L, W - 12, 9, 10, 3, wood);
      L.hline(W - 8, 10, 3, wood.l2);
      L.rect(2, 9, W - 15, 6, wood.d3);
      post(L, W - 12, 12, 3, wood);
      post(L, W - 3, 12, 3, wood);
      bookStack(c, 1, 5, 3);
      openBook(c, Math.floor(W / 2) - 4, 3, c.t.accent2);
      pencilCup(c, W - 5, 5);
      deskLamp(c, W - 11, 3, c.R(c.t.accent));
    },
  },

  council_table: {
    deep: 'any',
    top: 5,
    foot: [6, 2],
    paint(c) {
      const { b: L, W, H } = c;
      const wood = c.R(c.t.furniture);
      const brass = c.R(c.t.metalProp);
      const pg = c.R(c.t.paper);
      c.s.softRect(1, H - 6, W, 5);
      const topH = Math.max(6, H - 8);
      post(L, 3, topH, H - topH, wood);
      post(L, W - 5, topH, H - topH, wood);
      L.rect(4, topH + 1, W - 8, H - topH - 3, wood.d2);
      L.rrect(0, 1, W, topH + 3, wood.d1, 3);
      L.rrect(0, 0, W, topH + 2, wood.b, 3);
      L.rrect(1, 1, W - 2, topH, wood.l1, 2);
      L.rrect(3, 3, W - 6, topH - 4, lerp(wood.l1, wood.b, 0.5), 2);
      L.frame(2, 2, W - 4, topH - 2, withAlpha(brass.l1, 200));
      L.hline(2, topH + 1, W - 4, wood.l2);
      const seats = Math.max(2, Math.floor(W / 14));
      for (let i = 0; i < seats; i++) {
        const x = Math.round(((i + 0.5) * W) / seats);
        L.rect(x - 3, topH - 2, 6, 2, pg.l1).hline(x - 2, topH - 2, 4, brass.b);
        paper(c, x - 3, Math.max(3, topH - 8), 5, 4);
        glassOf(c, x + 3, Math.max(3, topH - 7));
        L.vline(x + 1, Math.max(2, topH - 11), 3, c.R(c.t.ink).l1).px(x + 1, Math.max(1, topH - 12), c.R(c.t.ink).l2);
      }
      if (topH >= 14) {
        const cx = Math.floor(W / 2);
        L.ellipse(cx, Math.floor(topH / 2) + 1, 5, 2.5, brass.b).ellipse(cx, Math.floor(topH / 2), 3, 1.4, brass.l1);
      }
    },
  },

  paint_table: {
    top: 7,
    foot: [3, 1],
    paint(c) {
      const { b: L, W, rnd } = c;
      const wood = c.R(lerp(c.t.furniture, c.t.paper, 0.2));
      c.s.softRect(0, 11, W + 1, 4);
      slab(L, 0, 2, W, 6, 3, wood);
      post(L, 1, 11, 4, wood);
      post(L, W - 3, 11, 4, wood);
      const splash = [c.t.accent, c.t.accent2, '#f2c443', '#5aa0e0', '#e05a8a', '#6abf69'];
      for (let i = 0; i < W / 3; i++) L.px(rnd.int(1, W - 2), rnd.int(3, 7), c.R(rnd.pick(splash)).b);
      for (let i = 0; i < Math.max(2, Math.floor(W / 10)); i++) {
        const x = 2 + i * 9;
        if (x > W - 6) break;
        const pr = c.R(splash[i % splash.length]!);
        L.rect(x, -1, 4, 5, c.R(c.t.metalProp).b).hline(x, -1, 4, pr.l1).hline(x, 0, 4, pr.b).vline(x + 3, 0, 4, c.R(c.t.metalProp).d1);
        if (i % 2 === 1) L.line(x + 1, -1, x + 3, -5, c.R('#b07a45').b).px(x + 3, -6, c.R(c.t.ink).l1);
      }
      const px = W - 12;
      if (px > 8) {
        const pal = c.R('#d9b98a');
        L.ellipse(px + 4, 4, 5, 2.2, pal.l1).px(px + 6, 4, pal.d1);
        L.px(px + 1, 3, c.R(splash[0]!).b).px(px + 3, 3, c.R(splash[2]!).b).px(px + 5, 3, c.R(splash[3]!).b).px(px + 7, 4, c.R(splash[1]!).b).px(px + 2, 5, c.R(splash[4]!).b);
      }
    },
  },

  lab_bench: {
    top: 10,
    foot: [3, 1],
    paint(c) {
      const { b: L, W, rnd } = c;
      const top = c.R(lerp('#3a4150', c.t.ink, 0.2));
      const body = c.R(lerp(c.t.furniture, '#e8eef0', 0.6));
      c.s.softRect(0, 11, W + 1, 4);
      slab(L, 0, 2, W, 5, 0, top);
      L.rect(0, 7, W, 8, body.b);
      L.hline(0, 7, W, body.d1).hline(0, 14, W, body.d2);
      for (let x = 0; x + 8 <= W; x += 8) {
        panel(L, x + 1, 8, 7, 6, body);
        L.hline(x + 3, 10, 3, body.d2);
      }
      const liquids = [c.R(c.t.energy), c.R(c.t.accent2), c.R(c.t.accent), c.R('#f2c443')];
      let x = 2;
      let k = 0;
      while (x < W - 5) {
        const roll = rnd.next();
        if (roll < 0.25 && x < W - 10) {
          // microscope
          const m = c.R(c.t.metalProp);
          L.rect(x, 3, 6, 2, m.d1).vline(x + 4, -4, 7, m.b).rect(x + 1, -5, 3, 2, m.l1).px(x + 2, -3, m.d2).hline(x + 1, 1, 3, m.l1);
          x += 8;
        } else {
          flask(c, x, roll < 0.55 ? 0 : 1, liquids[k++ % liquids.length]!, roll > 0.75);
          x += 5;
        }
      }
    },
  },

  resource_cabinet: {
    top: 19,
    foot: [2, 1],
    paint(c) {
      const { b: L, W, rnd } = c;
      const wood = c.R(c.t.furniture);
      const glass = withAlpha('#dff2ff', 90);
      c.s.softRect(0, 10, W + 1, 5);
      slab(L, 0, -18, W, 3, 33, wood);
      const doors = Math.max(2, c.w * 2);
      const dw = (W - 2) / doors;
      for (let i = 0; i < doors; i++) {
        const x = Math.round(1 + i * dw);
        const w = Math.round(1 + (i + 1) * dw) - x - 1;
        L.rect(x, -14, w, 15, wood.d3);
        for (const sy of [-8, 0]) L.hline(x, sy, w, wood.d1);
        for (const sy of [-9, -1]) {
          let xx = x + 1;
          while (xx < x + w - 2) {
            const bw = rnd.int(2, 4);
            const bh = rnd.int(3, 5);
            const r = c.R(rnd.pick([c.t.accent, c.t.accent2, c.t.paper, '#e8c33a', '#7fb8d8']));
            L.rect(xx, sy - bh + 1, Math.min(bw, x + w - 1 - xx), bh, r.b).hline(xx, sy - bh + 1, Math.min(bw, x + w - 1 - xx), r.l1);
            xx += bw + 1;
          }
        }
        L.rect(x, -14, w, 15, glass);
        L.line(x + 1, -13, x + 3, -11, withAlpha('#ffffff', 150));
        L.frame(x - 1, -15, w + 2, 17, wood.b);
      }
      const pg = c.R(c.t.paper);
      for (let i = 0; i < c.w * 2; i++) {
        const x = Math.round(1 + (i * (W - 2)) / (c.w * 2));
        const w = Math.round((W - 2) / (c.w * 2)) - 1;
        panel(L, x, 4, w, 4, wood);
        panel(L, x, 9, w, 4, wood);
        L.rect(x + Math.floor(w / 2) - 1, 5, 3, 1, pg.l1).rect(x + Math.floor(w / 2) - 1, 10, 3, 1, pg.l1);
      }
    },
  },

  parts_shelf: {
    top: 19,
    foot: [2, 1],
    paint(c) {
      const { b: L, W, rnd } = c;
      const frame = c.R(lerp(c.t.metalProp, '#5f6b78', 0.3));
      c.s.softRect(0, 11, W + 1, 4);
      for (const x of [0, W - 2]) L.vline(x, -18, 32, frame.b).vline(x + 1, -18, 32, frame.d1);
      const levels = [-11, -3, 5, 13];
      L.hline(0, -18, W, frame.l1);
      for (const y of levels) L.hline(0, y, W, frame.l1).hline(0, y + 1, W, frame.d1);
      const bins = [c.t.accent, c.t.accent2, '#e8c33a', '#3f86c8', '#6abf69'];
      for (let li = 0; li < 3; li++) {
        const yb = levels[li]! - 1;
        for (let x = 2; x + 6 <= W - 2; x += 7) {
          const r = c.R(bins[(li * 3 + Math.floor(x / 7) + rnd.int(0, 1)) % bins.length]!);
          L.rect(x, yb - 4, 6, 5, r.b).hline(x, yb - 4, 6, r.l1).vline(x + 5, yb - 3, 4, r.d1);
          L.rect(x + 1, yb - 2, 4, 2, c.R(c.t.paper).l1);
          const m = c.R(c.t.metalProp);
          const kind = rnd.int(0, 2);
          if (kind === 0) L.px(x + 1, yb - 5, m.l1).px(x + 2, yb - 6, m.b).px(x + 3, yb - 5, m.l1).px(x + 2, yb - 5, m.d2);
          else if (kind === 1) L.px(x + 2, yb - 5, '#d9a23a').px(x + 3, yb - 6, '#d9a23a').px(x + 4, yb - 5, '#d9a23a');
          else L.px(x + 1, yb - 5, '#d9433f').px(x + 2, yb - 6, '#3f86c8').px(x + 4, yb - 5, '#6abf69');
        }
      }
    },
  },

  equipment_rack: {
    top: 11,
    foot: [2, 1],
    paint(c) {
      const { b: L, W } = c;
      const frame = c.R(c.t.metalProp);
      c.s.softRect(0, 11, W + 1, 4);
      for (const x of [0, W - 2]) L.vline(x, -10, 25, frame.b).vline(x + 1, -10, 25, frame.d1);
      L.hline(0, -10, W, frame.l1).hline(0, -1, W, frame.l1).hline(0, 0, W, frame.d1).hline(0, 9, W, frame.l1).hline(0, 10, W, frame.d1);
      const balls = [
        ['#f4f4ee', '#3a3a44'],
        ['#e8833a', '#8a3a1a'],
        ['#f2d16b', '#3f86c8'],
      ];
      for (let x = 3, i = 0; x + 5 <= W - 2; x += 7, i++) {
        const [a, b2] = balls[i % balls.length]!;
        const r = c.R(a!);
        L.ellipse(x + 2.5, -5, 3, 3, r.b).px(x + 1, -7, r.l2).px(x + 3, -4, c.R(b2!).b).px(x + 2, -6, c.R(b2!).b);
      }
      for (let x = 3, i = 0; x + 4 <= W - 2; x += 6, i++) {
        const r = c.R(i % 2 ? '#c98a4a' : c.t.accent);
        L.ellipse(x + 2, 3, 2, 2.5, r.b).vline(x + 2, 5, 4, c.R('#7a5a3a').b).px(x + 1, 2, r.l1);
      }
      const cone = c.R('#f07f2a');
      L.rect(W - 8, 11, 5, 3, cone.b).hline(W - 7, 10, 3, cone.l1).hline(W - 9, 13, 7, cone.d1);
    },
  },

  case_files: {
    top: 8,
    foot: [1, 1],
    paint(c) {
      const { b: L, W } = c;
      const box = c.R('#c9a46c');
      const folder = c.R('#e8c98a');
      c.s.softRect(0, 10, W + 1, 5);
      for (let i = 0; i < 4; i++) L.rect(2 + i * 2, -4 - (i % 2), 6, 6, i % 2 ? folder.b : folder.l1).hline(2 + i * 2, -4 - (i % 2), 3, folder.d1);
      slab(L, 1, 0, Math.min(W - 2, 13), 3, 11, box);
      L.rect(4, 7, 7, 4, c.R(c.t.paper).l1);
      label(c, 4, 7, 7, 'Case files', c.R(c.t.ink).l1, 'center', 'CS');
      L.hline(1, 3, Math.min(W - 2, 13), box.d1);
      if (W >= 24) {
        for (let i = 0; i < 3; i++) L.rect(16, 9 - i * 2, 7, 2, i % 2 ? folder.b : folder.l1).hline(16, 10 - i * 2, 7, folder.d1);
      }
    },
  },
};
