/**
 * People-shaped props: the standing NPC chibi, theatre audience rows (seen from behind) and sports bleachers.
 * A full character composer lives in @pixel/character-assets; these are self-contained, lightweight stand-ins.
 */
import { Rng, hashStr, lerp, withAlpha, type Ramp } from '../util';
import { CLOTHES, HAIR, SKIN, post, tinyPerson, type PropCtx, type PropSpec } from './kit';

const EYE: [number, number, number, number] = [42, 30, 44, 255];

function npcHair(c: PropCtx, ox: number, hy: number, hair: Ramp, style: number, back: boolean): void {
  const L = c.b;
  if (back) {
    // hair that falls behind the shoulders (drawn before the head/torso)
    if (style === 2) L.rrect(ox + 1, hy + 2, 14, 15, hair.d1, 2);
    if (style === 5) L.rect(ox + 13, hy + 3, 3, 10, hair.d1).px(ox + 14, hy + 13, hair.d1);
    return;
  }
  L.rrect(ox + 2, hy - 3, 12, 6, hair.b, 2);
  L.hline(ox + 4, hy - 3, 8, hair.l1).hline(ox + 3, hy - 2, 4, hair.l1).px(ox + 4, hy - 1, hair.l2);
  // bangs
  for (let x = ox + 3; x < ox + 13; x++) if ((x - ox) % 3 !== 1) L.px(x, hy + 3, hair.b);
  L.px(ox + 5, hy + 4, hair.d1).px(ox + 10, hy + 4, hair.d1);
  // sides
  const sideLen = style === 1 || style === 2 ? 9 : 4;
  L.vline(ox + 2, hy + 2, sideLen, hair.b).vline(ox + 13, hy + 2, sideLen, hair.d1);
  if (style === 1 || style === 2) L.vline(ox + 1, hy + 3, sideLen - 1, hair.d1).vline(ox + 14, hy + 3, sideLen - 1, hair.d1);
  if (style === 3) L.ellipse(ox + 8, hy - 4, 2.8, 2.4, hair.b).px(ox + 7, hy - 5, hair.l1);
  if (style === 4) for (let x = ox + 3; x < ox + 13; x += 2) L.px(x, hy - 4, hair.b).px(x + 1, hy - 5, hair.l1);
  if (style === 5) L.px(ox + 13, hy + 1, c.R(c.t.accent).l1).px(ox + 14, hy + 2, c.R(c.t.accent).b);
}

export const PEOPLE: Record<string, PropSpec> = {
  npc: {
    across: 'center',
    top: 20,
    foot: [1, 1],
    anim: 'bob',
    accent: (t) => t.accent,
    paint(c) {
      const { b: L, W, A, frame } = c;
      const h = hashStr(c.label || 'npc');
      const skin = c.R(SKIN[h % SKIN.length]!);
      const hair = c.R(HAIR[(h >>> 5) % HAIR.length]!);
      const style = (h >>> 11) % 6;
      const pants = c.R(lerp(A.d2, '#353a52', 0.55));
      const shoes = c.R('#3b2f33');
      const bob = c.frames > 1 && frame % 2 === 1 ? 1 : 0;
      const ox = Math.floor(W / 2) - 8;
      c.s.soft(ox + 8.5, 14.2, 5.5, 1.4);
      const hy = -14 + bob;
      npcHair(c, ox, hy, hair, style, true);
      // legs + shoes (stay planted)
      L.rect(ox + 5, 6, 3, 6, pants.b).vline(ox + 5, 6, 6, pants.l1);
      L.rect(ox + 8, 6, 3, 6, pants.d1);
      L.rect(ox + 4, 12, 4, 2, shoes.b).hline(ox + 4, 12, 3, shoes.l1);
      L.rect(ox + 8, 12, 4, 2, shoes.b).hline(ox + 9, 12, 2, shoes.l1);
      // torso + arms (bob)
      const ty = -3 + bob;
      L.rrect(ox + 4, ty, 8, 10 - bob, A.b, 1);
      L.vline(ox + 4, ty + 1, 7, A.l1).vline(ox + 11, ty + 1, 7, A.d1).hline(ox + 5, ty + 8 - bob, 6, A.d1);
      L.px(ox + 7, ty, skin.b).px(ox + 8, ty, skin.d1).px(ox + 6, ty, A.l2).px(ox + 9, ty, A.l1);
      L.rect(ox + 2, ty + 1, 2, 6, A.b).vline(ox + 2, ty + 1, 6, A.l1);
      L.rect(ox + 12, ty + 1, 2, 6, A.d1);
      L.rect(ox + 2, ty + 7, 2, 2, skin.b).rect(ox + 12, ty + 7, 2, 2, skin.d1);
      // head
      L.rrect(ox + 2, hy, 12, 11, skin.b, 3);
      L.vline(ox + 13, hy + 3, 6, skin.d1).hline(ox + 5, hy + 10, 6, skin.d1);
      L.px(ox + 3, hy + 4, skin.l1).px(ox + 4, hy + 3, skin.l1);
      // face
      L.rect(ox + 4, hy + 6, 2, 2, EYE).rect(ox + 10, hy + 6, 2, 2, EYE);
      L.px(ox + 4, hy + 6, [255, 255, 255, 255]).px(ox + 10, hy + 6, [255, 255, 255, 255]);
      L.px(ox + 3, hy + 8, withAlpha('#ff7f8f', 150)).px(ox + 12, hy + 8, withAlpha('#ff7f8f', 150));
      L.px(ox + 7, hy + 9, c.R('#b0505a').b).px(ox + 8, hy + 9, c.R('#b0505a').d1);
      npcHair(c, ox, hy, hair, style, false);
    },
  },

  audience_seat: {
    top: 13,
    foot: [6, 1],
    accent: (t) => t.fabric,
    paint(c) {
      const { b: L, W, A } = c;
      const wood = c.R(c.t.furniture);
      const gold = c.R(lerp('#d8a842', c.t.accent2, 0.2));
      c.s.softRect(0, 11, W + 1, 4);
      for (let i = 0; i < c.w; i++) {
        const ox = i * 16;
        const r = new Rng(hashStr(`${c.label}|seat${i}`) ^ c.seed);
        const empty = r.chance(0.12);
        if (!empty) {
          const hair = c.R(r.pick(HAIR));
          const shirt = c.R(r.pick(CLOTHES));
          const skin = c.R(r.pick(SKIN));
          const style = r.int(0, 4);
          const sx = ox + r.int(-1, 1);
          L.rrect(sx + 3, -3, 10, 7, shirt.b, 2);
          L.hline(sx + 4, -3, 8, shirt.l1).vline(sx + 12, -2, 5, shirt.d1);
          L.rect(sx + 7, -5, 2, 2, skin.d1);
          L.px(sx + 3, -9, skin.b).px(sx + 12, -9, skin.d1);
          L.ellipse(sx + 8, -9, 4.2, 4.4, hair.b);
          L.px(sx + 6, -12, hair.l1).px(sx + 7, -13, hair.l1).px(sx + 5, -11, hair.l1);
          L.hline(sx + 6, -5, 4, hair.d1);
          if (style === 1) L.vline(sx + 8, -5, 4, hair.d1).px(sx + 8, -1, hair.d1);
          if (style === 2) L.ellipse(sx + 8, -13.5, 2, 1.8, hair.d1);
          if (style === 3) {
            const hat = c.R(r.pick(CLOTHES));
            L.rect(sx + 4, -14, 8, 3, hat.b).hline(sx + 3, -11, 10, hat.d1).hline(sx + 5, -14, 6, hat.l1);
          }
          if (style === 4) L.vline(sx + 4, -8, 6, hair.d1).vline(sx + 12, -8, 6, hair.d1);
        }
        // seat back (between us and the seated person)
        L.rrect(ox + 1, 0, 14, 11, A.b, 2);
        L.hline(ox + 3, 0, 10, A.l1).vline(ox + 1, 2, 7, A.l1).vline(ox + 14, 2, 7, A.d1).hline(ox + 1, 10, 14, A.d2);
        L.hline(ox + 4, 4, 8, withAlpha(A.d1, 150));
        L.px(ox + 7, 2, gold.l1).px(ox + 8, 2, gold.b);
        L.rect(ox, 2, 1, 11, wood.d1).px(ox, 1, wood.b);
        L.hline(ox + 1, 11, 14, wood.d2);
        L.rect(ox + 2, 12, 2, 2, wood.d1).rect(ox + 12, 12, 2, 2, wood.d1);
      }
      L.rect(W - 1, 2, 1, 11, wood.d1).px(W - 1, 1, wood.b);
    },
  },

  stands: {
    deep: 'any',
    top: 16,
    foot: [6, 2],
    paint(c) {
      const { b: L, W, H } = c;
      const metal = c.R(c.t.metalProp);
      const wood = c.R(lerp(c.t.furniture, '#c8955a', 0.3));
      const acc = c.R(c.t.accent2);
      c.s.softRect(0, H - 4, W + 1, 4);
      const tiers = Math.max(2, Math.round((H + 8) / 14));
      for (let t = tiers - 1; t >= 0; t--) {
        const seatY = H - 6 - t * 14;
        // structure under this tier
        for (let x = 2; x < W - 1; x += 10) post(L, x, seatY + 4, Math.min(14, H - seatY - 4), metal);
        // bench + riser
        L.rect(0, seatY + 1, W, 2, wood.l1).hline(0, seatY + 1, W, wood.l2);
        L.rect(0, seatY + 3, W, 3, acc.b).hline(0, seatY + 3, W, acc.l1).hline(0, seatY + 5, W, acc.d1);
        for (let x = 6; x < W; x += 12) L.vline(x, seatY + 3, 3, acc.d2);
        // spectators sitting on the bench, legs over the riser
        for (let x = 1; x + 7 < W; x += 8) {
          const r = new Rng(hashStr(`${c.label}|${t}|${x}`) ^ c.seed);
          if (r.chance(0.22)) continue;
          const px = x + r.int(0, 1);
          tinyPerson(c, px, seatY + 1, r.int(0, 1 << 30));
          const legs = c.R(r.pick(['#3a3f55', '#5a4a3a', '#2f4f6f']));
          L.rect(px + 2, seatY + 1, 1, 4, legs.b).rect(px + 4, seatY + 1, 1, 4, legs.d1);
        }
      }
      L.hline(0, H - 1, W, metal.d1);
    },
  },
};
