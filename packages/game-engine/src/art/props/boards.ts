/**
 * Boards and displays: whiteboards, cork/chalk/notice boards, planning boards, scoreboards and clocks.
 */
import type { RGBA } from '@pixel/character-assets';
import { Rng, fitText, lerp, textWidth, withAlpha, type Ramp } from '../util';
import { halo, label, note, post, type PropCtx, type PropSpec } from './kit';
import { screen } from './screens';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A framed board on two short legs. Returns the inner (surface) rectangle. */
function board(c: PropCtx, surface: Ramp, frame: Ramp, opts: { top?: number; bottom?: number; legs?: boolean; tray?: boolean } = {}): Box {
  const { b: L, W } = c;
  const top = opts.top ?? -7;
  const bottom = opts.bottom ?? 9;
  c.s.softRect(2, 12, W - 2, 3);
  if (opts.legs !== false) {
    for (const x of [3, W - 5]) {
      post(L, x, bottom, 15 - bottom, frame);
      L.hline(x - 1, 14, 4, frame.d1);
    }
  }
  L.rect(1, top, W - 2, bottom - top + 1, frame.b);
  L.hline(1, top, W - 2, frame.l1).vline(1, top, bottom - top + 1, frame.l1);
  L.hline(1, bottom, W - 2, frame.d2).vline(W - 2, top + 1, bottom - top, frame.d1);
  const box = { x: 3, y: top + 2, w: W - 6, h: bottom - top - 3 };
  L.rect(box.x, box.y, box.w, box.h, surface.b);
  L.hline(box.x, box.y, box.w, lerp(surface.b, surface.d1, 0.7));
  L.vline(box.x, box.y, box.h, lerp(surface.b, surface.d1, 0.4));
  if (opts.tray) {
    L.hline(2, bottom + 1, W - 4, frame.l1).hline(2, bottom + 2, W - 4, frame.d1);
    const pens = ['#3f7fbf', '#d9433f', '#3f9a5a', '#2b2b33'];
    for (let i = 0; i < Math.min(4, Math.floor((W - 8) / 4)); i++) L.hline(4 + i * 4, bottom, 3, c.R(pens[i]!).b);
  }
  return box;
}

const pin = (c: PropCtx, x: number, y: number, col?: string): void => {
  const r = c.R(col ?? c.rnd.pick(['#d9433f', '#3f7fbf', '#f2c443', '#3f9a5a']));
  c.b.px(x, y, r.l1).px(x, y + 1, r.d1);
};

const NOTE_COLORS = ['#fff3a6', '#ffd1dc', '#c9ecff', '#d4f5c4', '#ffe0b2'];

/** Scatter notes/photos over a board surface without overlapping too much. */
function scatter(c: PropCtx, box: Box, opts: { photos?: number; notes?: number; ink?: RGBA } = {}): Array<[number, number]> {
  const L = c.b;
  const spots: Array<[number, number]> = [];
  const cellW = 9;
  const cols = Math.max(1, Math.floor((box.w - 1) / cellW));
  const rows = Math.max(1, Math.floor((box.h - 1) / 8));
  for (let r = 0; r < rows; r++)
    for (let k = 0; k < cols; k++) {
      if (c.rnd.chance(0.18)) continue;
      const x = box.x + 1 + k * cellW + c.rnd.int(0, Math.max(0, cellW - 7));
      const y = box.y + 1 + r * 8 + c.rnd.int(0, 1);
      const isPhoto = c.rnd.chance(opts.photos ?? 0.25);
      if (isPhoto) {
        L.rect(x, y, 7, 6, c.R('#f4f1ea').l1);
        const sky = c.R(c.rnd.pick(['#8fcdf0', '#f2b880', '#b8a8e8']));
        L.rect(x + 1, y + 1, 5, 3, sky.b);
        L.rect(x + 1, y + 3, 5, 1, c.R(c.t.grass).b);
        L.px(x + 3, y + 2, c.R('#3a3040').b);
      } else {
        note(L, x, y, 6, 6, c.R(c.rnd.pick(NOTE_COLORS)), { ink: opts.ink });
      }
      pin(c, x + 3, y - 1);
      spots.push([x + 3, y]);
    }
  return spots;
}

function scribbles(c: PropCtx, box: Box, colors: string[]): void {
  const L = c.b;
  for (let y = box.y + 2; y < box.y + box.h - 1; y += 3) {
    let x = box.x + 2;
    const col = c.R(c.rnd.pick(colors)).b;
    while (x < box.x + box.w - 3) {
      const len = c.rnd.int(2, 5);
      L.hline(x, y, Math.min(len, box.x + box.w - 2 - x), col);
      x += len + c.rnd.int(1, 2);
      if (c.rnd.chance(0.2)) break;
    }
  }
}

const WHITE = '#f3f5f6';
const CORK = '#c89a64';
const CHALK = '#2f5a47';

export const BOARDS: Record<string, PropSpec> = {
  whiteboard: {
    top: 9,
    foot: [4, 1],
    paint(c) {
      const box = board(c, c.R(WHITE), c.R(c.t.metalProp), { tray: true });
      const L = c.b;
      const half = Math.floor(box.w / 2);
      // chart on the left
      const blue = c.R('#3f7fbf');
      L.vline(box.x + 2, box.y + 2, box.h - 4, blue.d1).hline(box.x + 2, box.y + box.h - 3, Math.min(half - 3, 18), blue.d1);
      for (let i = 0; i < Math.min(5, Math.floor((half - 5) / 3)); i++) {
        const h = 2 + ((i * 5 + c.seed) % Math.max(1, box.h - 7));
        L.vline(box.x + 4 + i * 3, box.y + box.h - 3 - h, h, c.R(i % 2 ? '#d9433f' : '#3f9a5a').b);
      }
      scribbles(c, { x: box.x + half, y: box.y, w: box.w - half, h: box.h }, ['#3f7fbf', '#d9433f', '#2b2b33']);
      if (box.w >= 40) note(L, box.x + box.w - 8, box.y + 1, 6, 6, c.R(NOTE_COLORS[0]!));
      L.line(box.x + half - 2, box.y + 4, box.x + half + 3, box.y + 4, c.R('#d9433f').b);
      L.px(box.x + half + 2, box.y + 3, c.R('#d9433f').b).px(box.x + half + 2, box.y + 5, c.R('#d9433f').b);
    },
  },

  corkboard: {
    top: 9,
    foot: [4, 1],
    paint(c) {
      const cork = c.R(CORK);
      const box = board(c, cork, c.R(c.t.furniture));
      for (let i = 0; i < (box.w * box.h) / 6; i++) c.b.px(box.x + c.rnd.int(0, box.w - 1), box.y + c.rnd.int(0, box.h - 1), c.rnd.chance(0.5) ? cork.d1 : cork.l1);
      const spots = scatter(c, box, { photos: 0.2 });
      if (spots.length >= 2) c.b.line(spots[0]![0], spots[0]![1], spots[1]![0], spots[1]![1], withAlpha('#d9433f', 200));
    },
  },

  chalkboard: {
    top: 9,
    foot: [3, 1],
    paint(c) {
      const box = board(c, c.R(CHALK), c.R(c.t.furniture), { tray: false });
      const L = c.b;
      const chalk = c.R('#eef2ea');
      scribbles(c, { x: box.x, y: box.y, w: Math.floor(box.w * 0.6), h: box.h }, ['#eef2ea', '#eef2ea', '#ffd1dc', '#c9ecff']);
      const cx = box.x + Math.floor(box.w * 0.8);
      const cy = box.y + Math.floor(box.h / 2);
      for (let a = 0; a < 20; a++) L.px(Math.round(cx + Math.cos((a / 20) * 6.283) * 3), Math.round(cy + Math.sin((a / 20) * 6.283) * 3), withAlpha(chalk.l1, 220));
      L.line(cx - 3, cy + 4, cx + 3, cy - 4, withAlpha(chalk.l1, 160));
      L.hline(2, box.y + box.h + 1, c.W - 4, c.R(c.t.furniture).l1);
      L.px(6, box.y + box.h, chalk.l2).px(7, box.y + box.h, chalk.l2);
    },
  },

  notice_board: {
    deep: 'front',
    top: 29,
    side: 3,
    foot: [7, 1],
    paint(c) {
      const { b: L, W } = c;
      const wood = c.R(lerp(c.t.furniture, '#9a6a40', 0.2));
      const roof = c.R(lerp(c.t.accent, '#7a4a3a', 0.4));
      const cork = c.R(CORK);
      const pg = c.R(c.t.paper);
      c.s.softRect(1, 12, W, 3);
      for (const x of [1, W - 4]) {
        post(L, x, -22, 37, wood, 3);
        L.hline(x - 1, 14, 5, wood.d1);
      }
      // roof
      for (let y = -29; y <= -23; y++) {
        const inset = Math.max(0, -26 - y);
        const tone = y === -29 ? roof.l2 : (y + 29) % 2 === 0 ? roof.l1 : roof.b;
        L.hline(-2 + inset, y, W + 4 - inset * 2, tone);
        if ((y + 29) % 2 === 1) for (let x = -2 + inset + ((y + 29) % 4 === 1 ? 0 : 2); x < W + 2 - inset; x += 4) L.px(x, y, roof.d1);
      }
      L.hline(-2, -22, W + 4, roof.d2);
      // header plaque with the label
      const text = fitText(c.label || 'NOTICES', W - 14).text;
      const tw = Math.max(textWidth(text), 12);
      const px0 = Math.floor((W - tw) / 2) - 3;
      L.rect(px0, -21, tw + 6, 8, wood.d1);
      L.rect(px0 + 1, -20, tw + 4, 6, pg.l1).hline(px0 + 1, -15, tw + 4, pg.b);
      label(c, px0 + 1, -19, tw + 4, c.label || 'Notices', c.R(c.t.accent).d2, 'center', text);
      // board
      L.rect(3, -13, W - 6, 18, wood.b).hline(3, -13, W - 6, wood.l1).hline(3, 4, W - 6, wood.d2).vline(W - 4, -12, 17, wood.d1);
      const box = { x: 5, y: -11, w: W - 10, h: 14 };
      L.rect(box.x, box.y, box.w, box.h, cork.b);
      for (let i = 0; i < (box.w * box.h) / 6; i++) L.px(box.x + c.rnd.int(0, box.w - 1), box.y + c.rnd.int(0, box.h - 1), c.rnd.chance(0.5) ? cork.d1 : cork.l1);
      L.hline(box.x, box.y, box.w, cork.d1);
      // notices: a featured poster + many notes
      const acc = c.R(c.t.accent);
      const pw = Math.min(16, Math.floor(box.w / 4));
      const fx = box.x + Math.floor(box.w / 2) - Math.floor(pw / 2);
      L.rect(fx, box.y + 1, pw, 12, pg.l1).rect(fx, box.y + 1, pw, 3, acc.b).hline(fx, box.y + 1, pw, acc.l1);
      L.px(fx + Math.floor(pw / 2) - 1, box.y + 6, c.R('#f2c443').b).px(fx + Math.floor(pw / 2), box.y + 6, c.R('#f2c443').l1);
      for (let y = box.y + 9; y < box.y + 12; y += 2) L.hline(fx + 2, y, pw - 4, withAlpha(pg.d2, 170));
      pin(c, fx + Math.floor(pw / 2), box.y, '#d9433f');
      const leftBox = { x: box.x, y: box.y, w: fx - box.x - 1, h: box.h };
      const rightBox = { x: fx + pw + 1, y: box.y, w: box.x + box.w - fx - pw - 1, h: box.h };
      scatter(c, leftBox, { photos: 0.15 });
      scatter(c, rightBox, { photos: 0.15 });
      // lanterns under the roof
      halo(c.g, 4, -21, 4, 4, c.t.glow, 0.5);
      halo(c.g, W - 5, -21, 4, 4, c.t.glow, 0.5);
      L.rect(3, -22, 3, 3, c.R(c.t.glow).l1).rect(W - 6, -22, 3, 3, c.R(c.t.glow).l1);
    },
  },

  mood_board: {
    top: 9,
    foot: [4, 1],
    paint(c) {
      const box = board(c, c.R('#ebe7e2'), c.R(lerp(c.t.furniture, c.t.paper, 0.3)));
      const L = c.b;
      const swatches = [c.t.accent, c.t.accent2, ...c.t.flowers, c.t.fabric];
      const n = Math.max(3, Math.floor((box.w - 2) / 4));
      for (let i = 0; i < n; i++) {
        const r = c.R(swatches[i % swatches.length]!);
        L.rect(box.x + 1 + i * 4, box.y + box.h - 4, 3, 3, r.b).px(box.x + 1 + i * 4, box.y + box.h - 4, r.l1);
      }
      scatter(c, { x: box.x, y: box.y, w: box.w, h: box.h - 5 }, { photos: 0.7 });
    },
  },

  kanban: {
    top: 9,
    foot: [4, 1],
    paint(c) {
      const box = board(c, c.R(WHITE), c.R(c.t.metalProp));
      const L = c.b;
      const heads = ['#9aa3ad', '#3f7fbf', '#3f9a5a'];
      const cw = Math.floor(box.w / 3);
      for (let k = 0; k < 3; k++) {
        const x0 = box.x + k * cw;
        L.rect(x0 + 1, box.y + 1, cw - 2, 2, c.R(heads[k]!).b);
        if (k > 0) L.vline(x0, box.y, box.h, c.R(WHITE).d1);
        const count = [3, 2, 2][k]! + (c.w > 4 ? 1 : 0);
        for (let i = 0; i < count; i++) {
          const nx = x0 + 2 + (i % Math.max(1, Math.floor((cw - 2) / 6))) * 6;
          const ny = box.y + 4 + Math.floor(i / Math.max(1, Math.floor((cw - 2) / 6))) * 5;
          if (nx + 5 > x0 + cw || ny + 4 > box.y + box.h) continue;
          note(L, nx, ny, 5, 4, c.R(NOTE_COLORS[(i + k) % NOTE_COLORS.length]!), { lines: false });
          L.hline(nx + 1, ny + 1, 3, withAlpha('#5a5a6a', 150));
          if (k === 2) L.px(nx + 3, ny + 2, c.R('#3f9a5a').d1);
        }
      }
    },
  },

  calendar: {
    top: 8,
    foot: [1, 1],
    paint(c) {
      const { W } = c;
      const box = board(c, c.R(c.t.paper), c.R(lerp(c.t.paper, c.t.metalProp, 0.4)), { top: -6, bottom: 9 });
      const L = c.b;
      const acc = c.R(c.t.accent);
      L.rect(box.x, box.y, box.w, 3, acc.b).hline(box.x, box.y, box.w, acc.l1);
      for (let x = box.x + 2; x < box.x + box.w - 1; x += 4) L.px(x, box.y - 2, c.R(c.t.metalProp).l1).px(x, box.y - 1, c.R(c.t.metalProp).d1);
      for (let y = box.y + 4; y < box.y + box.h - 1; y += 2)
        for (let x = box.x + 1; x < box.x + box.w - 1; x += 2) L.px(x, y, withAlpha(c.R(c.t.paper).d2, 150));
      const mx = box.x + 1 + 2 * ((c.seed % Math.max(1, Math.floor((box.w - 2) / 2))) | 0);
      L.px(mx, box.y + 6, '#d9433f').px(mx + 1, box.y + 6, '#d9433f');
      void W;
    },
  },

  evidence_board: {
    top: 9,
    foot: [4, 1],
    paint(c) {
      const cork = c.R(CORK);
      const box = board(c, cork, c.R(c.t.furniture));
      const L = c.b;
      for (let i = 0; i < (box.w * box.h) / 6; i++) L.px(box.x + c.rnd.int(0, box.w - 1), box.y + c.rnd.int(0, box.h - 1), c.rnd.chance(0.5) ? cork.d1 : cork.l1);
      // map scrap
      if (box.w >= 30) {
        const mx = box.x + box.w - 11;
        L.rect(mx, box.y + 1, 10, 8, c.R('#e8dcb8').l1);
        L.line(mx + 1, box.y + 7, mx + 8, box.y + 2, c.R('#3f7fbf').b);
        L.px(mx + 6, box.y + 4, '#d9433f');
      }
      const spots = scatter(c, { x: box.x, y: box.y, w: box.w - (box.w >= 30 ? 12 : 0), h: box.h }, { photos: 0.55 });
      const red = withAlpha('#d9433f', 230);
      for (let i = 1; i < spots.length; i++) if (i % 2 === 1 || c.rnd.chance(0.4)) L.line(spots[i - 1]![0], spots[i - 1]![1], spots[i]![0], spots[i]![1], red);
    },
  },

  status_board: {
    top: 9,
    foot: [4, 1],
    anim: 'screen',
    paint(c) {
      const box = board(c, c.R(c.t.ink), c.R(lerp(c.t.metalProp, c.t.ink, 0.3)));
      screen(c, box.x, box.y, box.w, box.h, 'data');
    },
  },

  dependency_wall: {
    top: 9,
    foot: [5, 1],
    paint(c) {
      const box = board(c, c.R(WHITE), c.R(c.t.metalProp));
      const L = c.b;
      const nodes: Array<[number, number]> = [];
      const cols = Math.max(2, Math.floor(box.w / 12));
      for (let k = 0; k < cols; k++)
        for (let r = 0; r < 2; r++) {
          if (c.rnd.chance(0.2)) continue;
          const x = box.x + 2 + k * 12 + c.rnd.int(0, 2);
          const y = box.y + 2 + r * 8;
          if (x + 8 > box.x + box.w || y + 5 > box.y + box.h) continue;
          nodes.push([x, y]);
        }
      const ink = c.R('#5a6273');
      for (let i = 1; i < nodes.length; i++) {
        const [ax, ay] = nodes[i - 1]!;
        const [bx, by] = nodes[i]!;
        L.line(ax + 7, ay + 2, bx, by + 2, ink.b);
        L.px(bx - 1, by + 1, ink.b).px(bx - 1, by + 3, ink.b);
      }
      nodes.forEach(([x, y], i) => {
        const r = c.R([c.t.accent, c.t.accent2, '#f2c443', '#8e5bb5'][i % 4]!);
        L.rect(x, y, 7, 5, r.l1).hline(x, y, 7, r.l2).hline(x, y + 4, 7, r.b).hline(x + 1, y + 2, 4, withAlpha(r.d2, 180));
      });
    },
  },

  resource_panel: {
    top: 9,
    foot: [3, 1],
    anim: 'screen',
    paint(c) {
      const metal = c.R(lerp(c.t.metalProp, c.t.ink, 0.25));
      const box = board(c, metal, c.R(lerp(c.t.metalProp, c.t.ink, 0.45)), { top: -7 });
      const L = c.b;
      const f = c.frame;
      const gauges = Math.max(1, Math.floor((box.w - 10) / 10));
      for (let i = 0; i < gauges; i++) {
        const cx = box.x + 5 + i * 10;
        const cy = box.y + 5;
        L.ellipse(cx, cy, 4, 4, c.R(c.t.paper).l1);
        L.ellipse(cx, cy, 4, 4, withAlpha(metal.d2, 60));
        const ang = Math.PI * (0.85 + 0.25 * ((i + f) % 4)) + i;
        L.line(cx, cy, Math.round(cx + Math.cos(ang) * 3), Math.round(cy + Math.sin(ang) * 3), c.R('#d9433f').b);
        L.px(cx, cy, c.P.ink);
      }
      const bars = Math.max(2, Math.floor((box.w - 4) / 4));
      const greens = ['#5fd38a', '#f2c443', '#5fd38a', '#f0605a'];
      for (let i = 0; i < bars; i++) {
        const x = box.x + 2 + i * 4;
        const h = 2 + ((i * 3 + f) % 4);
        L.rect(x, box.y + box.h - 1 - 5, 2, 5, c.R(c.t.ink).b);
        L.rect(x, box.y + box.h - 1 - h, 2, h, c.R(greens[i % 4]!).l1);
      }
    },
  },

  proposal_display: {
    top: 9,
    foot: [4, 1],
    anim: 'screen',
    paint(c) {
      const box = board(c, c.R(c.t.ink), c.R(lerp(c.t.metalProp, c.t.ink, 0.35)));
      screen(c, box.x, box.y, box.w, box.h, 'split');
    },
  },

  feedback_board: {
    top: 9,
    foot: [4, 1],
    paint(c) {
      const box = board(c, c.R(WHITE), c.R(c.t.metalProp));
      const L = c.b;
      const faces: Array<[string, number]> = [
        ['#5fbf6a', 1],
        ['#f2c443', 0],
        ['#e0524a', -1],
      ];
      faces.forEach(([col, mood], i) => {
        const cx = box.x + 5 + i * 9;
        if (cx + 4 > box.x + box.w) return;
        const cy = box.y + 5;
        const r = c.R(col);
        L.ellipse(cx, cy, 3.6, 3.6, r.b).px(cx - 2, cy - 2, r.l1);
        L.px(cx - 1, cy - 1, c.P.ink).px(cx + 1, cy - 1, c.P.ink);
        if (mood > 0) L.px(cx - 1, cy + 1, c.P.ink).px(cx, cy + 2, c.P.ink).px(cx + 1, cy + 1, c.P.ink);
        else if (mood === 0) L.hline(cx - 1, cy + 1, 3, c.P.ink);
        else L.px(cx - 1, cy + 2, c.P.ink).px(cx, cy + 1, c.P.ink).px(cx + 1, cy + 2, c.P.ink);
      });
      const rest = { x: box.x + 28, y: box.y, w: box.w - 28, h: box.h };
      if (rest.w > 8) scatter(c, rest, { photos: 0 });
      for (let i = 0; i < 3; i++) {
        const sx = box.x + 2 + i * 5;
        const sy = box.y + box.h - 4;
        const st = c.R('#f2c443');
        L.px(sx + 1, sy, st.l1).hline(sx, sy + 1, 3, st.b).px(sx, sy + 2, st.d1).px(sx + 2, sy + 2, st.d1);
      }
    },
  },

  goal_board: {
    top: 9,
    foot: [4, 1],
    paint(c) {
      const box = board(c, c.R(WHITE), c.R(c.t.metalProp));
      const L = c.b;
      const cx = box.x + 6;
      const cy = box.y + Math.floor(box.h / 2);
      L.ellipse(cx, cy, 5, 5, c.R('#e0524a').b).ellipse(cx, cy, 3.6, 3.6, c.R('#f4f4ee').l1).ellipse(cx, cy, 2.2, 2.2, c.R('#e0524a').b).ellipse(cx, cy, 1, 1, c.R('#f4f4ee').l1);
      L.line(cx + 6, cy - 5, cx + 1, cy, c.R(c.t.furniture).d1);
      for (let i = 0; i < Math.min(4, Math.floor((box.h - 2) / 3)); i++) {
        const y = box.y + 2 + i * 3;
        const x = box.x + 14;
        if (x + 10 > box.x + box.w) break;
        L.rect(x, y, 2, 2, c.R('#c9ced4').b);
        if (i < 2) L.px(x, y, c.R('#3f9a5a').b).px(x + 1, y + 1, c.R('#3f9a5a').b);
        L.hline(x + 3, y + 1, Math.min(10, box.x + box.w - x - 5), withAlpha('#5a5a6a', 170));
      }
      const bw = box.w - 16;
      if (bw > 6) {
        L.rect(box.x + 14, box.y + box.h - 3, bw, 2, c.R('#c9ced4').b);
        L.rect(box.x + 14, box.y + box.h - 3, Math.round(bw * 0.6), 2, c.R('#3f9a5a').l1);
      }
    },
  },

  pegboard: {
    top: 9,
    foot: [3, 1],
    paint(c) {
      const surf = c.R('#c8a77a');
      const box = board(c, surf, c.R(c.t.furniture));
      const L = c.b;
      for (let y = box.y + 1; y < box.y + box.h; y += 3) for (let x = box.x + 1; x < box.x + box.w; x += 3) L.px(x, y, surf.d2);
      const metal = c.R(c.t.metalProp);
      const handle = c.R(c.t.accent);
      let x = box.x + 2;
      let i = 0;
      while (x < box.x + box.w - 5) {
        const y = box.y + 2;
        switch (i % 5) {
          case 0:
            L.vline(x + 1, y + 2, 9, c.R('#b07a45').b).rect(x, y, 4, 2, metal.b).px(x, y, metal.l1);
            x += 6;
            break;
          case 1:
            L.vline(x + 1, y, 9, metal.b).px(x, y, metal.b).px(x + 2, y, metal.b).px(x, y + 9, metal.b).px(x + 2, y + 9, metal.b);
            x += 5;
            break;
          case 2:
            L.vline(x + 1, y, 4, handle.b).vline(x + 1, y + 4, 7, metal.l1);
            x += 4;
            break;
          case 3:
            L.ellipse(x + 2, y + 3, 2.5, 2.5, c.R('#f2c443').b).ellipse(x + 2, y + 3, 1, 1, surf.d1);
            x += 6;
            break;
          default:
            for (let k = 0; k < 6; k++) L.px(x + (k % 2), y + 2 + k, metal.l1);
            L.rect(x, y, 3, 2, handle.b);
            x += 5;
        }
        i++;
      }
    },
  },

  scoreboard: {
    top: 27,
    foot: [5, 1],
    anim: 'screen',
    paint(c) {
      const { b: L, g: G, W, frame: f } = c;
      const frame = c.R(lerp(c.t.metalProp, c.t.ink, 0.45));
      const led = c.R(c.t.screen);
      c.s.softRect(2, 12, W - 2, 3);
      for (const x of [4, W - 6]) post(L, x, 0, 15, frame);
      L.rect(0, -26, W, 26, frame.b).hline(0, -26, W, frame.l1).hline(0, -1, W, frame.d2).vline(W - 1, -25, 25, frame.d1).vline(0, -25, 25, frame.l1);
      const sx = 2;
      const sy = -24;
      const sw = W - 4;
      const sh = 22;
      L.rect(sx, sy, sw, sh, lerp(c.P.ink, led.d3, 0.3));
      // chasing marquee lights around the screen
      for (let x = sx; x < sx + sw; x += 2) {
        L.px(x, sy, (x / 2 + f) % 4 === 0 ? led.l2 : withAlpha(led.d1, 200));
        L.px(x, sy + sh - 1, (x / 2 + f + 2) % 4 === 0 ? led.l2 : withAlpha(led.d1, 200));
      }
      const title = c.label && W >= 64 ? c.label : 'SCORE';
      label(c, sx + 3, sy + 2, sw - 6, c.label || 'Score', led.l2, 'center', title);
      L.hline(sx + 3, sy + 8, sw - 6, withAlpha(led.b, 120));
      const teams = ['#d9534f', '#3f7fbf', '#f2c443', '#5fbf6a'];
      const rows = 3;
      for (let r = 0; r < rows; r++) {
        const y = sy + 10 + r * 4;
        L.rect(sx + 3, y, 3, 3, c.R(teams[r]!).l1);
        const rr = new Rng(c.seed + r);
        const barW = Math.max(4, Math.min(sw - 22, rr.int(8, sw - 20) + (r === f % rows ? 2 : 0)));
        L.rect(sx + 8, y + 1, barW, 1, withAlpha(led.l1, 200));
        const score = String((rr.int(10, 89) + (r === 0 ? f : 0)) % 100).padStart(2, '0');
        label(c, sx + sw - 13, y - 1, 10, score, led.l2, 'right');
      }
      halo(G, W / 2, -13, W / 2 + 2, 15, led.l1, 0.18);
    },
  },

  countdown_clock: {
    top: 8,
    foot: [2, 1],
    anim: 'screen',
    paint(c) {
      const box = board(c, c.R(c.t.ink), c.R(lerp(c.t.metalProp, c.t.ink, 0.35)), { top: -6, bottom: 8 });
      screen(c, box.x, box.y, box.w, box.h, 'clock', '#ff5a4a');
      halo(c.g, c.W / 2, box.y + box.h / 2, c.W / 2, 8, '#ff7a5a', 0.25);
    },
  },
};
