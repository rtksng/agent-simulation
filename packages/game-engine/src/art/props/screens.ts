/**
 * Animated screen contents (code, charts, live feeds, arcade games, maps, votes, oscilloscopes…). The frame index
 * drives the animation, so every frame of a 'screen' prop shows different pixels.
 */
import { Rng, lerp, textWidth, withAlpha } from '../util';
import { label, type PropCtx } from './kit';

export type ScreenStyle = 'code' | 'chart' | 'feed' | 'game' | 'data' | 'map' | 'vote' | 'wave' | 'split' | 'text' | 'clock' | 'slide';

export function screen(c: PropCtx, x: number, y: number, w: number, h: number, style: ScreenStyle, tint?: string): void {
  const L = c.b;
  const S = c.R(tint ?? c.t.screen);
  const f = c.frame;
  const bg = lerp(S.d3, c.P.ink, 0.5);
  if (w <= 0 || h <= 0) return;
  L.rect(x, y, w, h, bg);
  const A1 = c.R(c.t.accent).l1;
  const A2 = c.R(c.t.accent2).l1;
  const green = c.R('#5fd38a').l1;
  const amber = c.R('#f2b33a').l1;
  const red = c.R('#f0605a').l1;
  switch (style) {
    case 'code': {
      const cols = [S.l1, A1, A2, S.b];
      for (let row = 0; row * 2 + 1 < h; row++) {
        const r2 = new Rng(c.seed + (row + f) * 97 + 13);
        let xx = x + 1 + (r2.chance(0.35) ? 2 : 0);
        while (xx < x + w - 1) {
          const len = Math.min(r2.int(1, 4), x + w - 1 - xx);
          L.hline(xx, y + 1 + row * 2, len, r2.pick(cols));
          xx += len + 1;
          if (r2.chance(0.25)) break;
        }
      }
      if (f % 2 === 0) L.px(x + w - 2, y + h - 2, S.l2);
      break;
    }
    case 'chart': {
      const bars = Math.max(2, Math.floor((w - 1) / 2));
      for (let i = 0; i < bars; i++) {
        const r2 = new Rng(c.seed + i * 31);
        const base = r2.int(1, Math.max(1, h - 3));
        const hh = Math.max(1, Math.min(h - 2, base + ((i + f) % 3) - 1));
        L.vline(x + 1 + i * 2, y + h - 1 - hh, hh, i % 3 === 0 ? A1 : i % 3 === 1 ? S.l1 : A2);
      }
      L.hline(x, y + h - 1, w, withAlpha(S.b, 200));
      break;
    }
    case 'feed': {
      const sky = c.R('#7fc6ee');
      const ground = c.R(c.t.grass);
      const horizon = y + Math.floor(h * 0.45);
      L.rect(x, y, w, horizon - y, sky.b).hline(x, y, w, sky.l1);
      L.rect(x, horizon, w, y + h - horizon, ground.b).hline(x, horizon, w, ground.l1);
      // little arena in the distance
      L.rect(x + Math.floor(w * 0.55), horizon - 2, Math.max(3, Math.floor(w * 0.25)), 2, c.R(c.t.stoneProp).l1);
      L.px(x + 2 + ((f * 3) % Math.max(1, w - 4)), y + 2, sky.l2);
      const people = ['#d9534f', '#3f7fbf', '#f2d16b', '#8e5bb5'];
      for (let i = 0; i < Math.min(4, Math.floor(w / 5)); i++) {
        const px = x + 1 + ((i * 7 + f * (i % 2 ? 2 : 1)) % Math.max(1, w - 2));
        const py = horizon + 1 + (i % 2) * 2;
        if (py + 2 >= y + h) continue;
        L.px(px, py, c.R('#f2c9a8').b).px(px, py + 1, c.R(people[i]!).b).px(px, py + 2, c.R(people[i]!).d1);
      }
      if (f % 2 === 0 && w >= 8) L.rect(x + 1, y + 1, 2, 2, red);
      if (w >= 14) label(c, x + 4, y + 1, w - 5, 'LIVE', [255, 255, 255, 220], 'left');
      break;
    }
    case 'game': {
      for (let i = 0; i < 6; i++) {
        const r2 = new Rng(c.seed + i * 17);
        const sx = x + r2.int(0, w - 1);
        const sy = y + ((r2.int(0, h - 1) + f) % h);
        L.px(sx, sy, withAlpha(S.l2, (i + f) % 3 === 0 ? 255 : 120));
      }
      const inv = [A1, A2, green];
      const shift = f % 2;
      for (let row = 0; row < 2; row++)
        for (let i = 0; i < Math.floor((w - 2) / 3); i++) {
          const ix = x + 1 + i * 3 + shift;
          if (ix + 1 >= x + w) continue;
          L.px(ix, y + 1 + row * 2, inv[(row + i) % 3]!).px(ix + 1, y + 1 + row * 2, inv[(row + i) % 3]!);
        }
      const shipX = x + 1 + ((f * 2) % Math.max(1, w - 3));
      L.hline(shipX, y + h - 2, 3, S.l1).px(shipX + 1, y + h - 3, S.l2);
      if (h > 5) L.px(shipX + 1, y + h - 4 - f, amber);
      break;
    }
    case 'data': {
      for (let row = 0; row * 2 + 1 < h; row++) {
        const r2 = new Rng(c.seed + row * 53);
        const yy = y + 1 + row * 2;
        const status = r2.pick([green, green, amber, red]);
        const blink = status === red && f % 2 === 1;
        L.px(x + 1, yy, blink ? bg : status);
        const len = Math.max(1, Math.min(w - 5, r2.int(2, w - 4) + ((row + f) % 3) - 1));
        L.hline(x + 3, yy, len, withAlpha(S.l1, 210));
      }
      break;
    }
    case 'map': {
      const land = c.R('#6fae6a');
      const water = c.R('#4f9fd0');
      L.rect(x, y, w, h, land.b);
      for (let yy = y; yy < y + h; yy++)
        for (let xx = x; xx < x + w; xx++) if ((xx - x) + (yy - y) * 1.6 > w * 1.1) L.px(xx, yy, water.b);
      L.line(x + 1, y + h - 2, x + Math.floor(w / 2), y + 1, land.l2);
      L.line(x + Math.floor(w / 2), y + 1, x + w - 2, y + Math.floor(h / 2), land.l2);
      for (let i = 0; i < w; i += 2) L.px(x + i, y + Math.floor(h / 2) + ((i >> 1) % 2), withAlpha(amber, 200));
      const px = x + 2 + ((f * 2) % Math.max(1, w - 4));
      L.px(px, y + 2, red).px(px, y + 3, c.R('#f0605a').d1);
      break;
    }
    case 'vote': {
      const bw = Math.max(2, Math.floor((w - 3) / 2));
      const yes = c.R('#4fbf6a');
      const no = c.R('#e0524a');
      const by = y + Math.max(1, Math.floor(h / 2) - 1);
      const bh = Math.max(2, Math.min(4, y + h - 1 - by));
      L.rect(x + 1, by, bw, bh, f % 2 === 0 ? yes.l1 : yes.b);
      L.rect(x + 2 + bw, by, bw, bh, f % 2 === 1 ? no.l1 : no.b);
      L.hline(x + 1, y + 1, w - 2, withAlpha(S.l1, 200));
      break;
    }
    case 'wave': {
      for (let xx = 0; xx < w; xx += 3) L.vline(x + xx, y, h, withAlpha(S.b, 70));
      const mid = y + (h - 1) / 2;
      for (let xx = 0; xx < w; xx++) {
        const yy = Math.round(mid + Math.sin((xx + f * 2) * 0.9) * (h / 2 - 1));
        L.px(x + xx, yy, S.l2);
      }
      break;
    }
    case 'split': {
      const half = Math.floor(w / 2);
      const pa = c.R(c.t.accent);
      const pb = c.R(c.t.accent2);
      L.rect(x + 1, y + 1, half - 2, h - 2, withAlpha(pa.b, 120));
      L.rect(x + half + 1, y + 1, w - half - 2, h - 2, withAlpha(pb.b, 120));
      label(c, x + 2, y + 2, Math.max(3, half - 4), 'A', pa.l2, 'left');
      if (half + 6 < w) label(c, x + half + 2, y + 2, Math.max(3, w - half - 4), 'B', pb.l2, 'left');
      for (let i = 0; i < 3; i++) {
        const ha = 1 + ((i + f) % 3);
        const hb = 1 + ((i + 2 + f) % 3);
        L.vline(x + 7 + i * 2, y + h - 2 - ha, ha, pa.l1);
        if (x + half + 7 + i * 2 < x + w - 1) L.vline(x + half + 7 + i * 2, y + h - 2 - hb, hb, pb.l1);
      }
      break;
    }
    case 'slide': {
      // projected presentation: title bar, bullet points (current one highlighted) and a small chart
      const paper = c.R('#f4f2ec');
      const acc = c.R(c.t.accent);
      const acc2 = c.R(c.t.accent2);
      L.rect(x, y, w, h, paper.l1);
      L.rect(x + 1, y + 1, w - 2, 3, acc.b).hline(x + 1, y + 1, w - 2, acc.l1);
      const chartW = w >= 48 ? Math.floor(w * 0.32) : 0;
      const rows = Math.max(1, Math.floor((h - 5) / 3));
      for (let r = 0; r < rows; r++) {
        const yy = y + 5 + r * 3;
        if (yy >= y + h - 1) break;
        const cur = r === f % rows;
        L.px(x + 2, yy, cur ? acc.b : acc2.b);
        const len = Math.max(3, Math.min(w - chartW - 7, 8 + ((r * 7 + c.seed) % Math.max(1, w - chartW - 14))));
        L.hline(x + 4, yy, len, cur ? acc.d1 : withAlpha(paper.d2, 200));
      }
      if (chartW) {
        const cx0 = x + w - chartW - 2;
        L.hline(cx0, y + h - 2, chartW, paper.d1);
        for (let i = 0; i < Math.floor(chartW / 3); i++) {
          const bh = 2 + ((i * 5 + c.seed + (i === f % 4 ? 2 : 0)) % Math.max(2, h - 8));
          L.rect(cx0 + 1 + i * 3, y + h - 2 - bh, 2, bh, i % 2 ? acc2.l1 : acc.l1);
        }
      }
      break;
    }
    case 'clock': {
      const ss = String(59 - f).padStart(2, '0');
      let str = textWidth(`09:${ss}`) <= w - 2 ? `09:${ss}` : textWidth(`9:${ss}`) <= w - 2 ? `9:${ss}` : ss;
      if (f % 2 === 1) str = str.replace(':', ' ');
      label(c, x + 1, y + Math.floor((h - 5) / 2), w - 2, `09:${ss}`, c.R(tint ?? '#ff5a4a').l1, 'center', str);
      break;
    }
    case 'text':
    default: {
      for (let row = 0; row * 2 + 1 < h; row++) {
        const r2 = new Rng(c.seed + row * 11);
        const len = Math.max(1, r2.int(Math.floor(w / 3), w - 2));
        L.hline(x + 1, y + 1 + row * 2, len, withAlpha(S.l1, (row + f) % 4 === 0 ? 255 : 190));
      }
    }
  }
  // glass sheen in the top-left corner
  L.px(x, y, withAlpha(S.l2, 110)).px(x + 1, y, withAlpha(S.l2, 60)).px(x, y + 1, withAlpha(S.l2, 60));
}
