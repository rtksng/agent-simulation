/**
 * Technology: displays, computers, terminals, machines, arcade cabinets, appliances and lab equipment.
 */
import { hashStr, lerp, withAlpha } from '../util';
import { animates, halo, inset, panel, post, pulse, slab, type PropCtx, type PropSpec } from './kit';
import { cup } from './items';
import { screen } from './screens';

function bezel(c: PropCtx, x: number, y: number, w: number, h: number): void {
  const bz = c.R(lerp(c.t.ink, c.t.metalProp, 0.28));
  c.b.rect(x, y, w, h, bz.b);
  c.b.hline(x, y, w, bz.l1).vline(x, y, h, lerp(bz.b, bz.l1, 0.5)).vline(x + w - 1, y + 1, h - 1, bz.d1).hline(x, y + h - 1, w, bz.d2);
}

export const TECH: Record<string, PropSpec> = {
  screen: {
    top: 17,
    foot: [3, 1],
    anim: 'screen',
    paint(c) {
      const { b: L, W } = c;
      const bz = c.R(lerp(c.t.ink, c.t.metalProp, 0.28));
      c.s.softRect(2, 12, W - 2, 3);
      L.rect(Math.floor(W / 2) - 1, 1, 3, 11, bz.d1).vline(Math.floor(W / 2) - 1, 1, 11, bz.b);
      L.ellipse(W / 2, 13, Math.min(9, W / 3), 1.7, bz.b).ellipse(W / 2, 12.6, Math.min(7, W / 4), 1.1, bz.l1);
      bezel(c, 0, -16, W, 17);
      if (W >= 96 || /present|slide|lecture|keynote|talk/i.test(c.label)) screen(c, 2, -14, W - 4, 13, 'slide');
      else if (W >= 40) {
        const split = Math.floor((W - 4) * 0.58);
        screen(c, 2, -14, split, 13, 'chart');
        screen(c, 3 + split, -14, W - 5 - split, 13, 'data');
      } else screen(c, 2, -14, W - 4, 13, 'chart');
      L.px(W - 3, 0, c.R('#5fd38a').l1);
    },
  },

  tv: {
    top: 20,
    foot: [3, 1],
    anim: 'screen',
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(c.t.furniture);
      c.s.softRect(0, 11, W + 1, 4);
      slab(L, 0, 4, W, 3, 8, wood);
      const doors = Math.max(2, c.w);
      for (let i = 0; i < doors; i++) {
        const dw = Math.floor((W - 2) / doors);
        const x = 1 + i * dw;
        if (i % 2 === 0) {
          inset(L, x + 1, 8, dw - 2, 5, wood);
          for (let yy = 9; yy < 12; yy++) for (let xx = x + 2; xx < x + dw - 2; xx += 2) L.px(xx, yy, wood.d2);
        } else {
          panel(L, x + 1, 8, dw - 2, 5, wood);
          L.hline(x + Math.floor(dw / 2) - 1, 10, 2, wood.l2);
        }
      }
      L.hline(0, 14, W, wood.d2);
      L.rect(Math.floor(W / 2) - 4, 2, 8, 2, c.R(lerp(c.t.ink, c.t.metalProp, 0.28)).d1);
      bezel(c, 1, -18, W - 2, 20);
      screen(c, 3, -16, W - 6, 16, 'feed');
      if (W >= 40) {
        L.rect(W - 8, 2, 4, 2, c.R(c.t.pot).b);
        L.px(W - 7, 1, c.R(c.t.leaf).l1).px(W - 6, 0, c.R(c.t.leaf).b).px(W - 5, 1, c.R(c.t.leaf).b);
      }
    },
  },

  computer: {
    across: 'repeat',
    top: 13,
    foot: [1, 1],
    anim: 'screen',
    paint(c) {
      const { b: L } = c;
      const metal = c.R(c.t.metalProp);
      const beige = c.R('#d9d0b9');
      c.s.softRect(1, 11, 15, 4);
      slab(L, 0, 4, 16, 3, 3, metal);
      post(L, 1, 10, 5, metal);
      post(L, 13, 10, 5, metal);
      L.hline(2, 12, 12, metal.d1);
      L.rect(2, -11, 12, 13, beige.b).hline(2, -11, 12, beige.l1).vline(2, -10, 12, beige.l1).vline(13, -10, 12, beige.d1).hline(2, 1, 12, beige.d2);
      L.rect(3, -10, 10, 9, beige.d1);
      screen(c, 4, -9, 8, 7, 'code', '#7fe08a');
      L.px(11, 0, c.R('#5fd38a').l1);
      L.rect(3, 4, 10, 2, beige.l1).hline(3, 5, 10, beige.b);
      for (let k = 0; k < 4; k++) L.px(4 + k * 2, 4, beige.d1);
    },
  },

  terminal: {
    across: 'repeat',
    top: 15,
    foot: [1, 1],
    anim: 'screen',
    paint(c) {
      const { b: L, g: G } = c;
      const body = c.R(lerp(c.t.metalProp, c.t.ink, 0.15));
      const acc = c.R(c.t.accent2);
      c.s.softRect(1, 11, 15, 4);
      slab(L, 2, 9, 12, 2, 4, body);
      L.rect(5, -1, 6, 10, body.b).vline(5, -1, 10, body.l1).vline(10, -1, 10, body.d1);
      L.hline(5, 4, 6, acc.l1);
      bezel(c, 1, -14, 14, 12);
      screen(c, 3, -12, 10, 7, 'data');
      L.rect(4, -4, 8, 2, body.d1);
      for (let k = 0; k < 4; k++) L.px(5 + k * 2, -4, body.l2);
      halo(G, 8, -8, 7, 5, c.t.screen, 0.25);
    },
  },

  machine: {
    deep: 'front',
    top: 19,
    foot: [2, 1],
    anim: 'glow',
    paint(c) {
      const { b: L, g: G, W, frame: f } = c;
      const metal = c.R(c.t.metalProp);
      const dark = c.R(lerp(c.t.metalProp, c.t.ink, 0.45));
      const acc = c.R(c.t.accent);
      const acc2 = c.R(c.t.accent2);
      const live = animates(c, 'glow', 'flicker', 'screen');
      c.s.softRect(0, 11, W + 1, 4);
      // pipes on top
      L.rect(3, -19, 3, 7, dark.b).vline(3, -19, 7, dark.l1).rect(3, -19, 7, 2, dark.b).hline(3, -19, 7, dark.l1);
      L.rect(W - 8, -18, 4, 6, metal.d1).hline(W - 8, -18, 4, metal.l1);
      slab(L, 0, -14, W, 3, 29, metal);
      inset(L, 2, -9, Math.floor(W / 2) - 3, 13, metal);
      // gauges
      for (let i = 0; i < 2; i++) {
        const cx = 5 + i * 6;
        if (cx + 3 > Math.floor(W / 2) - 1) break;
        L.ellipse(cx, -5, 2.6, 2.6, c.R(c.t.paper).l1);
        const ang = Math.PI * (1.1 + 0.2 * ((f + i) % 4));
        L.line(cx, -5, Math.round(cx + Math.cos(ang) * 2), Math.round(-5 + Math.sin(ang) * 2), c.R('#d9433f').b);
      }
      // lights
      const lights = ['#5fd38a', '#f2c443', '#f0605a', '#7fd8ff'];
      for (let i = 0; i < 4; i++) {
        const on = !live || (i + f) % 3 !== 0;
        L.px(4 + i * 3, 1, on ? c.R(lights[i]!).l2 : c.R(lights[i]!).d2);
        if (on && live) halo(G, 4.5 + i * 3, 1.5, 2.5, 2.5, lights[i]!, 0.5);
      }
      // small display + vent
      const sx = Math.floor(W / 2) + 1;
      screen(c, sx, -9, W - sx - 3, 6, 'wave');
      for (let y = -1; y < 9; y += 2) L.hline(sx, y, W - sx - 3, dark.d1);
      // hazard foot
      for (let x = 0; x < W; x++) L.px(x, 12, (x + 12) % 4 < 2 ? acc2.b : c.P.ink).px(x, 13, (x + 13) % 4 < 2 ? acc2.d1 : c.P.ink);
      L.hline(0, 11, W, acc.b);
      if (live) {
        const sy = -20 - ((f * 2) % 6);
        G.px(4, sy, withAlpha('#ffffff', 150)).px(5, sy - 1, withAlpha('#ffffff', 110)).px(3, sy - 2, withAlpha('#ffffff', 80));
      }
    },
  },

  arcade: {
    across: 'repeat',
    deep: 'front',
    top: 24,
    side: 4,
    foot: [1, 1],
    anim: 'screen',
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, g: G, A } = c;
      const dark = c.R(lerp(c.t.ink, '#2a2a3a', 0.3));
      const marquee = c.R(c.t.accent2);
      c.s.softRect(1, 12, 15, 3);
      L.rect(1, -22, 14, 37, dark.b);
      L.rect(1, -22, 2, 37, A.b).vline(1, -22, 37, A.l1).rect(13, -22, 2, 37, A.d1).vline(14, -22, 37, A.d2);
      L.rect(3, -22, 10, 5, marquee.l1).hline(3, -22, 10, marquee.l2).hline(3, -18, 10, marquee.b);
      L.px(5, -20, A.b).px(7, -20, A.b).px(9, -20, A.b).px(11, -20, A.b);
      halo(G, 8, -20, 7, 4, marquee.l1, animates(c, 'screen', 'glow') ? pulse(c.frame) : 0.7);
      L.rect(3, -16, 10, 10, c.P.ink);
      screen(c, 4, -15, 8, 8, 'game');
      L.rect(2, -5, 12, 4, dark.l1).hline(2, -5, 12, lerp(dark.l1, A.l1, 0.4)).hline(2, -2, 12, dark.d1);
      L.vline(5, -7, 2, c.R('#c0c4cc').b).px(5, -8, c.R('#e0524a').l1);
      L.px(9, -4, c.R('#f2c443').l1).px(11, -4, c.R('#3f86c8').l1).px(10, -3, c.R('#5fbf6a').l1);
      L.rect(5, 2, 6, 6, dark.d1).px(7, 3, c.R('#f2c443').b).px(7, 5, c.R('#f2c443').b).px(9, 4, c.R('#e0524a').b);
      L.hline(1, 14, 14, dark.d2);
    },
  },

  coffee_machine: {
    across: 'repeat',
    top: 15,
    side: 3,
    foot: [1, 1],
    anim: 'glow',
    paint(c) {
      const { b: L, g: G, frame: f } = c;
      const cab = c.R(c.t.furniture);
      const chrome = c.R(c.t.metalProp);
      const acc = c.R(c.t.accent);
      const live = c.frames > 1;
      c.s.softRect(0, 11, 17, 4);
      slab(L, 0, 3, 16, 3, 12, cab);
      inset(L, 2, 7, 12, 6, cab);
      L.hline(6, 9, 4, cab.l2);
      // machine
      L.rect(2, -10, 12, 13, chrome.b).hline(2, -11, 12, chrome.l2).hline(2, -10, 12, chrome.l1).vline(2, -10, 13, chrome.l1).vline(13, -10, 13, chrome.d1);
      L.rect(3, -9, 10, 3, acc.b).hline(3, -9, 10, acc.l1);
      L.rect(9, -8, 3, 1, c.R(c.t.screen).l1);
      L.px(4, -8, live && f % 2 === 1 ? c.R('#5fd38a').d1 : c.R('#5fd38a').l2);
      L.rect(6, -4, 4, 2, chrome.d1).px(7, -2, chrome.d2).px(8, -2, chrome.d2);
      L.hline(4, 2, 8, chrome.d1);
      cup(c, 6, -1);
      for (let i = 0; i < 3; i++) L.rect(4 + i * 3, -14, 2, 3, c.R(c.t.paper).l1).px(4 + i * 3, -14, c.R(c.t.paper).b);
      if (live) {
        for (let k = 0; k < 3; k++) {
          const y = -3 - ((f + k * 2) % 6);
          const x = 7 + ((k + f) % 2);
          G.px(x, y, withAlpha('#ffffff', 170 - k * 40));
        }
      }
      halo(G, 8, -8, 6, 4, c.t.glow, live ? pulse(f) * 0.6 : 0.4);
    },
  },

  vending_machine: {
    across: 'repeat',
    deep: 'front',
    top: 24,
    side: 4,
    foot: [1, 1],
    anim: 'glow',
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, g: G, A, frame: f } = c;
      const glass = c.R('#2a3344');
      const k = animates(c, 'glow', 'flicker') ? pulse(f) : 0.8;
      c.s.softRect(1, 12, 15, 3);
      slab(L, 1, -23, 14, 2, 36, A);
      L.rect(2, -20, 12, 3, c.R(c.t.paper).l1).hline(2, -19, 12, A.l1);
      L.rect(3, -16, 8, 19, glass.b);
      const items = ['#e0524a', '#3f86c8', '#f2c443', '#5fbf6a', '#c94f7c', '#f08a3a'];
      for (let row = 0; row < 4; row++) {
        const y = -15 + row * 5;
        L.hline(3, y + 3, 8, glass.l1);
        for (let i = 0; i < 3; i++) {
          const r = c.R(items[(row * 3 + i + hashStr(c.label)) % items.length]!);
          L.rect(4 + i * 2 + (i > 0 ? i - 1 : 0), y, 2, 3, r.b).px(4 + i * 2 + (i > 0 ? i - 1 : 0), y, r.l1);
        }
      }
      L.rect(3, -16, 8, 19, withAlpha(c.R(c.t.glow).l2, 30 + 30 * k));
      L.line(4, -15, 6, -12, withAlpha('#ffffff', 120));
      L.rect(12, -15, 2, 8, A.d1);
      for (let y = -14; y < -8; y += 2) L.px(12, y, c.R(c.t.paper).l1).px(13, y, c.R(c.t.paper).b);
      L.rect(3, 6, 8, 4, c.P.ink).hline(3, 6, 8, A.d2);
      halo(G, 7, -6, 8, 13, c.t.glow, 0.25 * k);
    },
  },

  cooler: {
    across: 'repeat',
    top: 15,
    foot: [1, 1],
    paint(c) {
      const { b: L, frame: f } = c;
      const white = c.R('#e9eef2');
      const water = c.R('#8fd0f0');
      c.s.softRect(3, 12, 11, 3);
      slab(L, 3, -2, 10, 2, 16, white);
      L.px(5, 3, c.R('#3f86c8').b).px(10, 3, c.R('#e0524a').b).hline(5, 4, 6, white.d1);
      L.rect(4, 7, 8, 1, white.d2);
      L.rect(6, -3, 4, 2, withAlpha(water.d1, 220));
      L.rrect(4, -13, 8, 10, withAlpha(water.b, 215), 2);
      L.hline(5, -10, 6, withAlpha(water.l1, 230));
      L.vline(5, -12, 8, withAlpha('#ffffff', 170));
      const bub = c.frames > 1 ? (f * 2) % 7 : 3;
      L.px(9, -5 - bub, withAlpha('#ffffff', 220)).px(8, -7 - ((bub + 3) % 5), withAlpha('#ffffff', 180));
      L.rect(13, 0, 2, 4, c.R(c.t.paper).b).px(13, 0, c.R(c.t.paper).l1);
    },
  },

  voting_terminal: {
    across: 'center',
    deep: 'front',
    top: 19,
    foot: [1, 1],
    anim: 'screen',
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, A } = c;
      const wood = c.R(c.t.furniture);
      const back = c.R(lerp(c.t.paper, c.t.metalProp, 0.35));
      c.s.softRect(0, 12, 17, 3);
      L.rect(2, -15, 12, 30, back.b).hline(2, -15, 12, back.l1);
      L.rect(1, -18, 14, 4, A.b).hline(1, -18, 14, A.l1);
      L.px(6, -16, c.R('#ffffff').b).px(7, -15, c.R('#ffffff').b).px(8, -16, c.R('#ffffff').b).px(9, -17, c.R('#ffffff').b);
      bezel(c, 3, -12, 10, 9);
      screen(c, 4, -11, 8, 7, 'vote');
      slab(L, 1, -2, 14, 2, 3, wood);
      L.rect(3, 3, 10, 11, lerp(A.d1, wood.d1, 0.4)).hline(3, 13, 10, A.d2);
      L.rect(0, -16, 2, 31, A.b).vline(0, -16, 31, A.l1);
      L.rect(14, -16, 2, 31, A.d1).vline(15, -16, 31, A.d2);
    },
  },

  planner_kiosk: {
    across: 'repeat',
    deep: 'front',
    top: 21,
    foot: [1, 1],
    anim: 'screen',
    accent: (t) => t.accent2,
    paint(c) {
      const { b: L, g: G, A } = c;
      const body = c.R(lerp(c.t.paper, c.t.metalProp, 0.3));
      c.s.softRect(1, 11, 15, 4);
      slab(L, 2, 10, 12, 2, 4, body);
      L.rect(4, -6, 8, 16, body.b).vline(4, -6, 16, body.l1).vline(11, -6, 16, body.d1);
      L.rect(4, -2, 8, 2, A.b).hline(4, -2, 8, A.l1);
      L.rrect(1, -20, 14, 15, body.b, 3);
      L.hline(3, -20, 10, body.l1).vline(14, -18, 11, body.d1);
      L.rect(1, -20, 14, 3, A.b);
      L.hline(3, -20, 10, A.l1);
      screen(c, 3, -16, 10, 9, 'map');
      L.rect(5, 2, 6, 4, body.d1);
      L.rect(6, 1, 2, 3, c.R(c.t.accent).l1).rect(8, 1, 2, 3, c.R('#f2c443').l1);
      halo(G, 8, -12, 7, 6, c.t.screen, 0.25);
    },
  },

  test_station: {
    deep: 'any',
    top: 13,
    foot: [2, 1],
    anim: 'screen',
    paint(c) {
      const { b: L, W, H } = c;
      const top = c.R(lerp(c.t.metalProp, '#5a6070', 0.35));
      const metal = c.R(c.t.metalProp);
      const topH = Math.max(4, H - 12);
      c.s.softRect(0, H - 5, W + 1, 4);
      post(L, 1, topH + 4, H - topH - 4, metal);
      post(L, W - 3, topH + 4, H - topH - 4, metal);
      L.hline(1, H - 4, W - 2, metal.d1);
      slab(L, 0, 2, W, topH, 3, top);
      if (topH >= 12) {
        // device under test + scattered parts on deep benches
        const acc = c.R(c.t.accent);
        L.rect(Math.floor(W / 2) - 5, topH - 6, 10, 6, acc.b).hline(Math.floor(W / 2) - 5, topH - 6, 10, acc.l1).vline(Math.floor(W / 2) + 4, topH - 5, 5, acc.d1);
        L.rect(Math.floor(W / 2) - 3, topH - 4, 6, 2, c.R(c.t.screen).l1);
        L.line(4, topH - 2, Math.floor(W / 2) - 5, topH - 4, c.R('#d9433f').b).line(W - 5, topH, Math.floor(W / 2) + 4, topH - 3, c.P.ink);
        for (let i = 0; i < 4; i++) L.px(5 + i * 5, topH + 1 - (i % 2) * 3, metal.l2);
      }
      bezel(c, 2, -10, 12, 11);
      screen(c, 3, -9, 8, 7, 'wave', '#7fe08a');
      L.px(12, -8, metal.l2).px(12, -5, metal.l2).px(12, -2, c.R('#e0524a').l1);
      const yel = c.R('#f2c443');
      L.rect(16, -5, 6, 9, yel.b).hline(16, -5, 6, yel.l1).vline(21, -4, 8, yel.d1);
      L.rect(17, -4, 4, 2, c.R('#c9e8c0').l1);
      L.px(18, 0, c.P.ink).px(19, 1, c.P.ink);
      if (W >= 32) {
        L.rect(W - 9, -1, 7, 3, metal.b).hline(W - 9, -1, 7, metal.l1);
        L.rect(W - 7, -4, 3, 3, c.R(c.t.accent).b).px(W - 7, -4, c.R(c.t.accent).l1);
        L.line(14, 1, W - 9, 0, c.R('#d9433f').b);
        L.line(20, 3, W - 6, 2, c.P.ink);
      }
    },
  },

  lab_chamber: {
    deep: 'front',
    top: 23,
    side: 5,
    foot: [1, 1],
    anim: 'glow',
    accent: (t) => t.energy,
    paint(c) {
      const { b: L, g: G, W, A, frame: f } = c;
      const metal = c.R(c.t.metalProp);
      const k = animates(c, 'glow', 'flicker', 'water') ? pulse(f) : 0.8;
      const tw = Math.min(W - 2, 12 + (c.w - 1) * 10);
      const x0 = Math.round((W - tw) / 2);
      c.s.softRect(x0, 12, tw + 2, 3);
      slab(L, x0 - 1, 9, tw + 2, 2, 5, metal);
      L.rect(x0, -16, tw, 25, withAlpha('#dff4ff', 90));
      L.rect(x0 + 1, -10, tw - 2, 19, lerp(A.b, A.l1, k - 0.5));
      L.hline(x0 + 1, -10, tw - 2, A.l2);
      L.vline(x0, -16, 25, withAlpha(metal.d1, 220)).vline(x0 + tw - 1, -16, 25, withAlpha(metal.d2, 220));
      L.vline(x0 + 2, -15, 23, withAlpha('#ffffff', 150));
      for (let i = 0; i < 4; i++) {
        const bx = x0 + 3 + ((i * 3) % Math.max(1, tw - 5));
        const by = 7 - ((i * 5 + f * 3) % 17);
        L.px(bx, by, withAlpha('#ffffff', 220)).px(bx + 1, by - 1, withAlpha(A.l2, 200));
      }
      slab(L, x0 - 1, -21, tw + 2, 3, 3, metal);
      L.rect(x0 + tw + 1, -18, 3, 2, metal.d1).rect(x0 + tw + 2, -18, 2, 20, metal.d1).vline(x0 + tw + 2, -18, 20, metal.b);
      halo(G, W / 2, -3, tw / 2 + 6, 15, A.l1, k * 0.8);
    },
  },

  switch: {
    across: 'repeat',
    top: 11,
    side: 3,
    foot: [1, 1],
    paint(c) {
      const { b: L, g: G, frame: f } = c;
      const metal = c.R(c.t.metalProp);
      const dark = c.R(lerp(c.t.metalProp, c.t.ink, 0.45));
      const on = c.frames > 1 ? f % 2 === 0 : hashStr(c.label || 'switch') % 2 === 0;
      c.s.softRect(4, 12, 9, 3);
      post(L, 6, 2, 13, metal, 4);
      slab(L, 2, -6, 12, 2, 9, dark);
      L.rect(6, -3, 4, 5, c.P.ink);
      if (on) {
        L.line(8, 0, 10, -7, metal.l1).px(10, -8, c.R('#e0524a').l1).px(11, -8, c.R('#e0524a').b);
      } else {
        L.line(8, -2, 10, 4, metal.l1).px(10, 5, c.R('#e0524a').l1).px(11, 5, c.R('#e0524a').b);
      }
      const light = c.R(on ? '#5fd38a' : '#f0605a');
      L.px(4, -4, light.l2);
      halo(G, 4.5, -3.5, 3, 3, light.l1, 0.7);
    },
  },
};
