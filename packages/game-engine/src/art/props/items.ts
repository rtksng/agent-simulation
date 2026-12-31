/**
 * Small tabletop items shared by several prop painters (cups, papers, vases, lamps, books…).
 * All coordinates are in footprint space of the calling prop.
 */
import type { RGBA } from '@pixel/character-assets';
import { lerp, withAlpha, type Ramp } from '../util';
import { BOOK_COLORS, halo, note, type PropCtx } from './kit';

export function cup(c: PropCtx, x: number, y: number, r?: Ramp): void {
  const L = c.b;
  const m = r ?? c.R(c.t.paper);
  L.rect(x, y, 3, 3, m.l1).hline(x, y + 2, 3, m.b).px(x + 2, y + 1, m.b).px(x + 3, y + 1, m.d1);
  L.hline(x, y, 3, lerp(c.R('#6b4430').b, m.l1, 0.2));
}

export function paper(c: PropCtx, x: number, y: number, w = 5, h = 4, color?: string): void {
  note(c.b, x, y, w, h, c.R(color ?? c.t.paper));
}

export function openBook(c: PropCtx, x: number, y: number, color?: string): void {
  const L = c.b;
  const cover = c.R(color ?? c.rnd.pick(BOOK_COLORS));
  const pg = c.R(c.t.paper);
  L.rect(x, y + 1, 9, 4, cover.d1);
  L.rect(x, y, 4, 4, pg.l1).rect(x + 5, y, 4, 4, pg.l1);
  L.vline(x + 4, y, 4, pg.d1);
  L.hline(x + 1, y + 1, 2, pg.d1).hline(x + 6, y + 1, 2, pg.d1).hline(x + 1, y + 2, 3, withAlpha(pg.d1, 160)).hline(x + 5, y + 2, 2, withAlpha(pg.d1, 160));
}

export function bookFlat(c: PropCtx, x: number, y: number, color?: string): void {
  const L = c.b;
  const r = c.R(color ?? c.rnd.pick(BOOK_COLORS));
  const pg = c.R(c.t.paper);
  L.rect(x, y, 6, 3, r.b).hline(x, y, 6, r.l1).hline(x, y + 3, 6, pg.l1).px(x + 5, y + 3, pg.b);
}

export function bookStack(c: PropCtx, x: number, yBottom: number, n = 3): void {
  for (let i = 0; i < n; i++) bookFlat(c, x + c.rnd.int(-1, 1), yBottom - 3 - i * 3);
}

export function vase(c: PropCtx, x: number, y: number): void {
  const L = c.b;
  const pot = c.R(c.t.accent2);
  const leaf = c.R(c.t.leaf);
  // stems & blooms (above), vase (below)
  L.px(x, y - 3, leaf.b).px(x - 1, y - 4, leaf.b).px(x + 1, y - 4, leaf.l1);
  const fl = c.t.flowers;
  const f1 = c.R(fl[0 % fl.length]!);
  const f2 = c.R(fl[1 % fl.length]!);
  L.px(x - 2, y - 6, f1.b).px(x - 1, y - 6, f1.l1).px(x - 2, y - 5, f1.d1);
  L.px(x + 1, y - 7, f2.l1).px(x + 2, y - 7, f2.b).px(x + 1, y - 6, f2.b);
  L.px(x, y - 5, leaf.l1);
  L.rect(x - 1, y - 2, 3, 3, pot.b).px(x - 1, y - 2, pot.l1).px(x + 1, y, pot.d1).hline(x - 1, y - 3, 3, pot.l1);
}

export function plant(c: PropCtx, x: number, y: number): void {
  const L = c.b;
  const pot = c.R(c.t.pot);
  const leaf = c.R(c.t.leaf);
  L.rect(x, y - 2, 4, 3, pot.b).hline(x, y - 2, 4, pot.l1).px(x + 3, y, pot.d1);
  L.px(x + 1, y - 3, leaf.b).px(x, y - 4, leaf.l1).px(x + 3, y - 4, leaf.b).px(x + 2, y - 5, leaf.l1).px(x + 1, y - 5, leaf.b).px(x + 3, y - 3, leaf.d1);
}

export function mug(c: PropCtx, x: number, y: number): void {
  cup(c, x, y, c.R(c.t.accent));
}

export function teapot(c: PropCtx, x: number, y: number): void {
  const L = c.b;
  const r = c.R(c.t.accent2);
  L.ellipse(x + 3, y + 2, 3.2, 2.4, r.b);
  L.px(x + 1, y + 1, r.l1).px(x + 2, y, r.l1);
  L.px(x + 6, y + 1, r.b).px(x + 7, y, r.b);
  L.px(x - 1, y + 1, r.d1).px(x - 1, y + 2, r.d1);
  L.px(x + 3, y - 1, r.d1).px(x + 3, y - 2, r.l1);
}

export function plateOfCookies(c: PropCtx, x: number, y: number): void {
  const L = c.b;
  const plate = c.R(c.t.paper);
  const cookie = c.R('#c98a4a');
  L.ellipse(x + 3, y + 1.5, 3.5, 1.8, plate.l1);
  L.px(x + 1, y + 1, cookie.b).px(x + 2, y + 1, cookie.l1).px(x + 4, y, cookie.b).px(x + 5, y + 1, cookie.d1).px(x + 3, y + 2, cookie.b);
}

/** Banker's lamp (green glass shade, brass stand) with a warm pool of light. */
export function bankersLamp(c: PropCtx, x: number, y: number): void {
  const L = c.b;
  const brass = c.R('#c9a24a');
  const shade = c.R('#3f8a5a');
  L.hline(x - 1, y, 5, brass.d1).vline(x + 1, y - 3, 3, brass.b);
  L.rect(x - 2, y - 6, 7, 3, shade.b).hline(x - 1, y - 7, 5, shade.l1).hline(x - 2, y - 4, 7, shade.d1);
  L.px(x - 1, y - 6, shade.l2);
  halo(c.g, x + 1, y - 2, 7, 5, c.t.glow, 0.7);
}

export function deskLamp(c: PropCtx, x: number, y: number, r?: Ramp): void {
  const L = c.b;
  const m = r ?? c.R(c.t.accent);
  L.hline(x, y, 4, m.d1);
  L.line(x + 1, y - 1, x + 3, y - 5, m.b);
  L.line(x + 3, y - 5, x + 6, y - 6, m.b);
  L.rect(x + 5, y - 7, 3, 2, m.l1).px(x + 7, y - 5, m.d1);
  halo(c.g, x + 6, y - 3, 5, 3, c.t.glow, 0.6);
}

export function pencilCup(c: PropCtx, x: number, y: number): void {
  const L = c.b;
  const r = c.R(c.t.metalProp);
  L.rect(x, y - 2, 3, 3, r.b).hline(x, y - 2, 3, r.l1);
  L.px(x, y - 4, '#e8c33a').px(x, y - 3, '#e8c33a').px(x + 2, y - 4, '#d9534f').px(x + 2, y - 3, '#d9534f').px(x + 1, y - 5, '#3f7fbf').px(x + 1, y - 4, '#3f7fbf');
}

export function glassOf(c: PropCtx, x: number, y: number): void {
  const L = c.b;
  L.rect(x, y, 2, 3, withAlpha('#d8f0ff', 200)).px(x, y, withAlpha('#ffffff', 230)).px(x + 1, y + 2, withAlpha('#7fb8d8', 220));
}

export function flask(c: PropCtx, x: number, y: number, liquid: Ramp, round = false): void {
  const L = c.b;
  const glass: RGBA = withAlpha('#e6f6ff', 210);
  if (round) {
    L.ellipse(x + 2, y + 2, 2.6, 2.4, glass).ellipse(x + 2, y + 3, 2, 1.4, liquid.b).vline(x + 2, y - 2, 3, glass).px(x + 1, y + 1, liquid.l2);
  } else {
    L.rect(x + 1, y - 2, 2, 2, glass).rect(x, y, 4, 3, glass).rect(x, y + 1, 4, 2, liquid.b).px(x, y + 1, liquid.l1).px(x + 3, y + 2, liquid.d1);
  }
}
