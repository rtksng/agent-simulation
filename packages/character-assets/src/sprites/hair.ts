/**
 * Hair styles. Every HAIR_STYLES value has hand-authored ASCII masks for the front, back and profile (facing left)
 * views, split into an `under` layer (painted before the body: hair hanging behind the shoulders) and an `over`
 * layer (painted after the face). Mask coordinates are head-local (see head.ts).
 *
 * Legend: o outline · d deep · s shadow · b base · h highlight · w shine (hair ramp)
 *         k skin shadow · K skin base · H skin highlight · L skin light · a/A accessory base/shadow (hair ties)
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import type { RGBA } from '../pixel';
import { noise2 } from '../pixel';
import { type ArtBlock, type Legend, MAT, type Mat, Pen, block } from './layer';
import type { Ctx, View } from './types';

type HairStyle = AppearanceDescriptor['hairStyle'];

interface HairLayer {
  readonly block: ArtBlock;
  /** Optional coil texture: scatter highlight/shadow curls over base pixels. */
  readonly coils?: boolean;
  /** Under-layers are normally darkened (they hang in shadow behind the body); `lit` keeps the full ramp. */
  readonly lit?: boolean;
}

interface HairView {
  readonly under?: HairLayer;
  readonly over?: HairLayer;
}

export interface HairArt {
  readonly front: HairView;
  readonly back: HairView;
  readonly side: HairView;
}

const L = (b: ArtBlock, coils = false, lit = false): HairLayer => ({ block: b, coils, lit });

const join = (...parts: readonly string[][]): string => parts.flat().join('\n');

// Shared dome rows (origin x = -2, first row y = -1). 18 columns: x -2..15.
const DOME_F = ['.....bhhhbbbs.....', '...bhwwhbbbbbbs...', '..bhwhhbbbbbbbbs..', '.bbhhbbbbbbbbbbss.'];
const DOME_S = ['......bhhbbbs.....', '....bhwwhbbbbbs...', '...bhwhhbbbbbbbs..', '..bhhbbbbbbbbbbbs.'];

/** A plain hanging mass for under-layers (behind the body). */
function backMass(rows: number, inset = 1): string {
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    const last = r === rows - 1;
    const pad = last ? inset + 1 : inset;
    const w = 18 - pad * 2;
    out.push('.'.repeat(pad) + (last ? 'd'.repeat(w) : 'd' + 's'.repeat(w - 2) + 'd') + '.'.repeat(pad));
  }
  return out.join('\n');
}

const STYLES: Readonly<Record<HairStyle, HairArt>> = {
  short: {
    front: {
      over: L(
        block(-2, -1, join(DOME_F, [
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbsbbbbsbbbss.',
          '.bs.sbb.sbbb.sbss.',
          '.bs............ss.',
        ])),
      ),
    },
    back: {
      over: L(
        block(-2, -1, join(DOME_F, [
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbsbbbbbsbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '..bbbbbbbbbbbbbs..',
          '..sbbbbbbbbbbbss..',
          '..ssbbbsbbbbbsss..',
          '...ssbsssbsssss...',
        ])),
      ),
    },
    side: {
      over: L(
        block(-2, -1, join(DOME_S, [
          '.bbbbbbbbbbbbbbbs.',
          '.bbbsbbbbbbbbbbbs.',
          '.bs.sbbsbbbbbbbbs.',
          '.....ssbbbbbbbbbs.',
          '........sb..bbbbs.',
          '........s...bbbbs.',
          '............sbbs..',
          '.............ss...',
        ])),
      ),
    },
  },

  long: {
    front: {
      under: L(block(-2, 3, backMass(15))),
      over: L(
        block(-2, -1, [
          '.....bhhhbbbs.....',
          '...bhwwhbdbbbbs...',
          '..bhwhhbbdhbbbbs..',
          '.bbhhbbbdbhbbbbss.',
          '.bbbbbbsdsbbbbbss.',
          '.bbbbbs....sbbbss.',
          '.bbbbs......sbbss.',
          '.bbbs........sbss.',
          '.bhbs........sbbs.',
          '.bbs..........sbs.',
          '.bhs..........sbs.',
          '.bbs..........sbs.',
          '.bbs..........sbs.',
          '.bss..........sss.',
          '.ss............ss.',
        ].join('\n')),
      ),
    },
    back: {
      over: L(
        block(-2, -1, join(DOME_F, [
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbsbbbbbbbss.',
          '.bbbbbbsbbbbsbbss.',
          '.bbbbbsbbbbbsbbss.',
          '.bbbbbsbbbbbsbbss.',
          '.bbbbbsbbbbsbbbss.',
          '.bbbbbsbbbbsbbbss.',
          '.bbbbsbbbbbsbbbss.',
          '..bbbsbbbbbsbbss..',
          '..bbbsbbbbsbbbss..',
          '..sbbsbbbbsbbbss..',
          '...sbsbbbbsbbss...',
          '...ssssbbssssss...',
        ])),
      ),
    },
    side: {
      over: L(
        block(-2, -1, join(DOME_S, [
          '.bbbbbbbbbbbbbbbs.',
          '.bbbsbbbbbbbbbbbs.',
          '.bs.sbbbbbbbbbbbs.',
          '.....sbbbbbbbbbbs.',
          '.......sbbbbbbbbs.',
          '........sbbbbbbbs.',
          '........sbbbsbbbs.',
          '.........sbbbbbbs.',
          '..........sbsbbbs.',
          '..........sbbbbs..',
          '..........sbbsbs..',
          '...........sbbbs..',
          '...........sbbs...',
          '............ss....',
        ])),
      ),
    },
  },

  bob: {
    front: {
      over: L(
        block(-2, -1, join(DOME_F, [
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbssssssssssssbs.',
          '.bbs..........sbs.',
          '.bhs..........sbs.',
          '.bbs..........sbs.',
          '.bbs..........sbs.',
          'bbbs..........sbbs',
          'sss............sss',
        ])),
      ),
    },
    back: {
      over: L(
        block(-2, -1, join(DOME_F, [
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          'bbbbbbbbbbbbbbbbss',
          'ssssssssssssssssss',
        ])),
      ),
    },
    side: {
      over: L(
        block(-2, -1, join(DOME_S, [
          '.bbbbbbbbbbbbbbbs.',
          '.bbbbbbbbbbbbbbbs.',
          '.ssssssbbbbbbbbbs.',
          '.....sbbbbbbbbbbs.',
          '.......sbbbbbbbbs.',
          '.......sbbbbbbbbs.',
          '.......sbhbbbbbbs.',
          '.......sbbbbbbbbbs',
          '.......sssssssssss',
        ])),
      ),
    },
  },

  curly: {
    front: {
      over: L(
        block(-3, -2, [
          '......bhb.bhbs......',
          '....bhwhbbhwbbbs....',
          '...bhwhbbhbbbsbbs...',
          '..bhhbbhbbbbsbbbbs..',
          '.bbhbbbbsbbbbbsbbbs.',
          '.bhbbbsbbbbsbbbbsbs.',
          'bbbbsbbbbsbbbbsbbbss',
          'bbsbbs.sbbs.sbbsbbss',
          'sbbs............sbbs',
          'bhbs............sbhb',
          'bbss............ssbb',
          'bhbs............sbhb',
          'sbbs............sbbs',
          'bhbs............sbhs',
          'sbs..............sbs',
          '.s................s.',
        ].join('\n')),
        true,
      ),
    },
    back: {
      over: L(
        block(-3, -2, [
          '......bhb.bhbs......',
          '....bhwhbbhwbbbs....',
          '...bhwhbbhbbbsbbs...',
          '..bhhbbhbbbbsbbbbs..',
          '.bbhbbbbsbbbbbsbbbs.',
          '.bhbbbsbbbbsbbbbsbs.',
          'bbbbsbbbbsbbbbsbbbss',
          'bhbbbbsbbbbsbbbbsbbs',
          'bbbsbbbbhbbbbsbbbhbs',
          'bbhbbbsbbbbhbbbsbbss',
          'bbbbsbbbhbbbsbbbbsbs',
          'sbhbbbbsbbbbbhbbsbbs',
          'bbbbsbbbbsbbbbbsbbss',
          '.bsbbbsbbbbsbbbbsbs.',
          '.sbsbsbbsbsbbsbsbss.',
          '..s.s.ss.s.ss.s.s...',
        ].join('\n')),
        true,
      ),
    },
    side: {
      over: L(
        block(-3, -2, [
          '.......bhb.bhs......',
          '.....bhwhbbhwbbs....',
          '....bhwhbbhbbbsbbs..',
          '...bhhbbhbbbbsbbbbs.',
          '..bbhbbbbsbbbbbsbbbs',
          '..bhbbbsbbbbsbbbbsbs',
          '..bbsbbbbsbbbbsbbbbs',
          '..sbbs.bbsbbbbsbbbbs',
          '......sbbbsbbbbsbbbs',
          '.......sbbbbhbbbbhbs',
          '.......sbhbbbbsbbbbs',
          '........sbbbsbbbhbbs',
          '........sbbhbbbbsbbs',
          '.........sbbbsbbbbs.',
          '.........sbsbbsbbs..',
          '..........s.ss.s....',
        ].join('\n')),
        true,
      ),
    },
  },

  spiky: {
    front: {
      over: L(
        block(-2, -4, [
          '..........h.......',
          '....h....hb...h...',
          '....bh..hbb..hbs..',
          '...bbhbhbbbbhbbs..',
          '...bhwwhbbbbbbs...',
          '..bhwhhbbbbbbbbs..',
          '.bbhhbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbsbbbsbbbsbbbss.',
          '.bs.sbs.sbs.sbsss.',
          '.s...s...s....ss..',
        ].join('\n')),
      ),
    },
    back: {
      over: L(
        block(-2, -4, [
          '.......h..........',
          '...h...bh....h....',
          '..sbh..bbh..hb....',
          '..sbbhbbbbhbbb....',
          '...bhwwhbbbbbbs...',
          '..bhwhhbbbbbbbbs..',
          '.bbhhbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbbbss.',
          '..bbbbbbbbbbbbbs..',
          '..sbbbbbbbbbbbss..',
          '..sbsbsbbsbsbsss..',
          '...s.s.ss.s.s.s...',
        ].join('\n')),
      ),
    },
    side: {
      over: L(
        block(-2, -4, [
          '.........h........',
          '......h..hb...h...',
          '......bh.bbh.hbb..',
          '....h.bbhbbbhbbbh.',
          '....bhwwhbbbbbbbs.',
          '...bhwhhbbbbbbbbs.',
          '..bhhbbbbbbbbbbbs.',
          '.bbbbbbbbbbbbbbbs.',
          '.bbbsbbbbbbbbbbbs.',
          'bs.sbsbbbbbbbbbbs.',
          '.....ssbbbbbbbbbs.',
          '........sb..bbbbs.',
          '........s...bbbbs.',
          '............sbbs..',
          '.............ss...',
        ].join('\n')),
      ),
    },
  },

  ponytail: {
    front: {
      under: L(
        block(-2, 2, [
          '................sb..',
          '.................hs.',
          '.................bs.',
          '.................hs.',
          '.................bs.',
          '.................bs.',
          '.................ss.',
          '................sbs.',
          '................ss..',
          '................s...',
        ].join('\n')),
        false,
        true,
      ),
      over: L(
        block(-2, -1, join(DOME_F, [
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbbbbbbsbss.',
          '.bbbbbbbs....sbss.',
          '.bbbss.........ss.',
        ])),
      ),
    },
    back: {
      over: L(
        block(-2, -1, [
          '.....bhhhbbbs.....',
          '...bhwwhbbbbbbs...',
          '..bhwhhbbbbbbbbs..',
          '.bbhhbbsAAsbbbbss.',
          '.bbbbbsbhbsbbbbss.',
          '.bbbbsbbhbbsbbbss.',
          '.bbbsbbbhbbbsbbss.',
          '.bbbbbbbhbbbbbbss.',
          '..bbbbbbhbbbbbbs..',
          '..sbbbbbhbbbbbss..',
          '..ssbbbbhbbbbsss..',
          '...sssbbhbbssss...',
          '.......bhbs.......',
          '.......bhbs.......',
          '.......sbs........',
          '........s.........',
        ].join('\n')),
      ),
    },
    side: {
      over: L(
        block(-2, -1, [
          '......bhhbbbs.......',
          '....bhwwhbbbbbs.....',
          '...bhwhhbbbbbbbsAA..',
          '..bhhbbbbbbbbbbsAAs.',
          '.bbbbbbbbbbbbbbsbhs.',
          '.bbbsbbbbbbbbbbsbhs.',
          '.bs.sbbsbbbbbbbsbbs.',
          '.....ssbbbbbbbbsbbs.',
          '........sb..bbbsbbs.',
          '........s...bbbsbbs.',
          '............sbbsbs..',
          '.............ssbbs..',
          '...............sbs..',
          '...............ss...',
        ].join('\n')),
      ),
    },
  },

  bun: {
    front: {
      over: L(
        block(-2, -5, join(
          [
            '.......bhhs.......',
            '......bhwhbs......',
            '......hwhbbs......',
            '......sbbbss......',
            '.....bhhAAbbs.....',
          ],
          [
            '...bhwwhbbbbbbs...',
            '..bhwhhbbbbbbbbs..',
            '.bbhhbbbbbbbbbbss.',
            '.bbbbbbbbbbbbbbss.',
            '.bbbbbsbbbbsbbbss.',
            '.bbs.sbbsbbbb.sss.',
            '.bs............s..',
          ],
        )),
      ),
    },
    back: {
      over: L(
        block(-2, -5, join(
          [
            '.......bhhs.......',
            '......bhwhbs......',
            '......hwhbbs......',
            '......sbbbss......',
            '.....bhhAAbbs.....',
          ],
          [
            '...bhwwhbbbbbbs...',
            '..bhwhhbbsbbbbbs..',
            '.bbhhbbbsbbbbbbss.',
            '.bbbbbbsbbbbbbbss.',
            '.bbbbbbsbbbbbbbss.',
            '.bbbbbbsbbbbbbbss.',
            '.bbbbbbsbbbbbbbss.',
            '..bbbbbsbbbbbbbs..',
            '..sbbbbsbbbbbbss..',
            '..ssbbbsbbbbbsss..',
            '...sssssssssss....',
          ],
        )),
      ),
    },
    side: {
      over: L(
        block(-2, -5, join(
          [
            '..........bhhs....',
            '.........bhwhbs...',
            '.........hwhbbs...',
            '.........sbbbss...',
            '......bhhbAAbs....',
          ],
          [
            '....bhwwhbbbbbs...',
            '...bhwhhbbbbbbbs..',
            '..bhhbbbbbbbbbbbs.',
            '.bbbbbbbbbbbbbbbs.',
            '.bbbsbbbbbbbbbbbs.',
            '.bs.sbbsbbbbbbbbs.',
            '.....ssbbbbbbbbbs.',
            '........sb..bbbbs.',
            '........s...bbbbs.',
            '............sbbs..',
            '.............ss...',
          ],
        )),
      ),
    },
  },

  buzz: {
    front: {
      over: L(
        block(-2, 0, [
          '.....bhhbbbbs.....',
          '...bhhbbsbbbbbs...',
          '..bhbbbbbbsbbbbs..',
          '..bbbsbbbbbbbsbs..',
          '..ss..........ss..',
        ].join('\n')),
      ),
    },
    back: {
      over: L(
        block(-2, 0, [
          '.....bhhbbbbs.....',
          '...bhhbbsbbbbbs...',
          '..bhbbbbbbsbbbbs..',
          '..bbbsbbbbbbbsbs..',
          '..bbbbbbsbbbbbbs..',
          '..bsbbbbbbbbsbbs..',
          '..bbbbbsbbbbbbss..',
          '...bbbbbbbsbbbs...',
          '...sbbbsbbbbbss...',
          '....ssssssssss....',
        ].join('\n')),
      ),
    },
    side: {
      over: L(
        block(-2, 0, [
          '.....bhhbbbbs.....',
          '...bhhbbsbbbbbs...',
          '..bhbbbbbbsbbbbs..',
          '..sbbbbbsbbbbbbs..',
          '.......bbbsbbbbs..',
          '........sb..bbbs..',
          '............bbbs..',
          '............sbbs..',
          '.............ss...',
        ].join('\n')),
      ),
    },
  },

  bald: {
    front: { over: L(block(0, 0, ['...HHL.', '.HLLH..', '.HH....'].join('\n'))) },
    back: { over: L(block(0, 0, ['...HHL.', '.HLLH..', '.HH....'].join('\n'))) },
    side: { over: L(block(0, 0, ['...HHLL', '..HLLH.', '.HH....'].join('\n'))) },
  },

  wavy: {
    front: {
      under: L(block(-2, 4, backMass(11))),
      over: L(
        block(-2, -1, [
          '.....bhhhbbbs.....',
          '...bhwwhbbbdbbs...',
          '..bhwhhbbbbdhbbs..',
          '.bbhhbbbbbbsbhbss.',
          '.bbbbbbbbbsbbbbss.',
          '.bbbbbbbbs.sbbbss.',
          '.bbbbbbs....sbbss.',
          '.bbhbs.......sbs..',
          '.bbs..........sbs.',
          'bbs............sbb',
          'bhs............shb',
          '.bbs..........sbs.',
          '.bhs..........shs.',
          'bbs............sbb',
          'ss..............ss',
        ].join('\n')),
      ),
    },
    back: {
      over: L(
        block(-2, -1, join(DOME_F, [
          '.bbbbbbbbbbbbbbss.',
          '.bbbbbbbsbbbbbbss.',
          '.bbbbbbsbbbbbbbss.',
          '.bbbbsbbbbbsbbbss.',
          'bbbbbsbbbbsbbbbbss',
          'bhbbsbbbbbsbbbbbhs',
          '.bbbbsbbbbbsbbbss.',
          '.bbbbbsbbbbbsbbss.',
          'bbbbbsbbbbbsbbbbss',
          '.sbbsbbbbbsbbbbs..',
          '..ssssbbsbbssss...',
        ])),
      ),
    },
    side: {
      over: L(
        block(-2, -1, join(DOME_S, [
          '.bbbbbbbbbbbbbbbs.',
          '.bbbsbbbbbbbbbbbs.',
          '.bs.sbbbbbbbbbbbs.',
          '.....sbbbbbbbbbbs.',
          '.......sbbbbbbbbs.',
          '........sbbbsbbbbs',
          '........sbbbbsbbhs',
          '.......sbbbbsbbbs.',
          '.......sbbbbbsbbs.',
          '........sbbbsbbbbs',
          '.........sbbsbbs..',
          '..........ssss....',
        ])),
      ),
    },
  },

  afro: {
    front: {
      over: L(
        block(-4, -4, [
          '.......bhhhbbbs.......',
          '....bbhhwwhbbbbbbs....',
          '..bbhhwwhhbbbbbbbbss..',
          '.bbhhwhhbbbbbbbbbbbss.',
          '.bhhhhbbbbbbbbbbbbbbs.',
          'bbhhbbbbbbbbbbbbbbbbss',
          'bbhbbbbbbbbbbbbbbbbbss',
          'bbbbbbbbbbbbbbbbbbbbss',
          'bbbbbbsbbbbbbsbbbbbbss',
          'bbbbbs..........sbbbss',
          'bbbbs............sbbss',
          'bbbbs............sbbbs',
          'bbbbs............sbbbs',
          'sbbbs............sbbs.',
          '.sbbs............sbs..',
          '..sss............ss...',
        ].join('\n')),
        true,
      ),
    },
    back: {
      over: L(
        block(-4, -4, [
          '.......bhhhbbbs.......',
          '....bbhhwwhbbbbbbs....',
          '..bbhhwwhhbbbbbbbbss..',
          '.bbhhwhhbbbbbbbbbbbss.',
          '.bhhhhbbbbbbbbbbbbbbs.',
          'bbhhbbbbbbbbbbbbbbbbss',
          'bbhbbbbbbbbbbbbbbbbbss',
          'bbbbbbbbbbbbbbbbbbbbss',
          'bbbbbbbbbbbbbbbbbbbbss',
          'bbbbbbbbbbbbbbbbbbbbss',
          'bbbbbbbbbbbbbbbbbbbbss',
          'bbbbbbbbbbbbbbbbbbbbss',
          'sbbbbbbbbbbbbbbbbbbss.',
          '.sbbbbbbbbbbbbbbbbss..',
          '..sssbbbbbbbbbbssss...',
          '.....ssssssssssss.....',
        ].join('\n')),
        true,
      ),
    },
    side: {
      over: L(
        block(-4, -4, [
          '........bhhhbbbs......',
          '.....bbhhwwhbbbbbbs...',
          '...bbhhwwhhbbbbbbbbss.',
          '..bbhhwhhbbbbbbbbbbbs.',
          '.bbhhhbbbbbbbbbbbbbbss',
          '.bhhbbbbbbbbbbbbbbbbss',
          'bbhbbbbbbbbbbbbbbbbbss',
          'bbbbbbbbbbbbbbbbbbbbss',
          'bbbbbsbbbbbbbbbbbbbbss',
          '.sbs.....sbbbbbbbbbbss',
          '..........sbbbbbbbbbss',
          '...........sbbbbbbbbs.',
          '...........sbbbbbbbbs.',
          '............sbbbbbbs..',
          '.............sbbbbs...',
          '..............ssss....',
        ].join('\n')),
        true,
      ),
    },
  },

  braids: {
    front: {
      over: L(
        block(-2, -1, [
          '.....bhhhbbbs.....',
          '...bhwwhbdbbbbs...',
          '..bhwhhbbdhbbbbs..',
          '.bbhhbbbdbhbbbbss.',
          '.bbbbbbsdsbbbbbss.',
          '.bbbbbs....sbbbss.',
          '.bbbs........sbss.',
          '.bbs..........sbs.',
          '.bbs..........sbs.',
          '.bs............sb.',
          '.hb............bh.',
          '.bs............sb.',
          '.sd............ds.',
          '.hb............bh.',
          '.bs............sb.',
          '.sd............ds.',
          '.hb............bh.',
          '.bs............sb.',
          '.AA............AA.',
          '.bs............sb.',
        ].join('\n')),
      ),
    },
    back: {
      over: L(
        block(-2, -1, [
          '.....bhhhbbbs.....',
          '...bhwwhbdbbbbs...',
          '..bhwhhbbdbbbbbs..',
          '.bbhhbbbdbbbbbbss.',
          '.bbbbbbbdbbbbbbss.',
          '.bbbbbbbdbbbbbbss.',
          '.bbbbbbbdbbbbbbss.',
          '.bbbbbbbdbbbbbbss.',
          '..bbbbbbdbbbbbbs..',
          '..sbbbbbdbbbbbss..',
          '..ssbbbbdbbbbsss..',
          '...hbsssdssssbh...',
          '...bs........sb...',
          '...sd........ds...',
          '...hb........bh...',
          '...bs........sb...',
          '...sd........ds...',
          '...hb........bh...',
          '...AA........AA...',
          '...bs........sb...',
        ].join('\n')),
      ),
    },
    side: {
      over: L(
        block(-2, -1, join(DOME_S, [
          '.bbbbbbbbbbbbbbbs.',
          '.bbbsbbbbbbbbbbbs.',
          '.bs.sbbsbbbbbbbbs.',
          '.....ssbbbbbbbbbs.',
          '.......sbbbbbbbbs.',
          '........sbbbbbbbs.',
          '.........sbbbbbs..',
          '..........hbbss...',
          '..........bs......',
          '..........sd......',
          '..........hb......',
          '..........bs......',
          '..........sd......',
          '..........hb......',
          '..........AA......',
          '..........bs......',
        ])),
      ),
    },
  },
};

export function hairArt(style: HairStyle): HairArt {
  return STYLES[style];
}

function hairLegend(ctx: Ctx): Legend {
  const { hair, skin, accessory } = ctx.pal;
  const e = (c: RGBA, m: Mat): readonly [RGBA, Mat] => [c, m];
  return {
    o: e(hair.outline, MAT.hair),
    d: e(hair.deep, MAT.hair),
    s: e(hair.shadow, MAT.hair),
    b: e(hair.base, MAT.hair),
    h: e(hair.highlight, MAT.hair),
    w: e(hair.light, MAT.hair),
    k: e(skin.shadow, MAT.skin),
    K: e(skin.base, MAT.skin),
    H: e(skin.highlight, MAT.skin),
    L: e(skin.light, MAT.skin),
    a: e(accessory.base, MAT.accessory),
    A: e(ctx.d.accessory === 'none' ? hair.outline : accessory.shadow, MAT.accessory),
  };
}

/** Under layers are darker (in the shadow behind the body). */
function underLegend(ctx: Ctx): Legend {
  const { hair } = ctx.pal;
  return {
    o: [hair.outline, MAT.hair],
    d: [hair.outline, MAT.hair],
    s: [hair.deep, MAT.hair],
    b: [hair.shadow, MAT.hair],
    h: [hair.base, MAT.hair],
    w: [hair.highlight, MAT.hair],
  };
}

function applyCoils(ctx: Ctx, b: ArtBlock, ox: number, oy: number): void {
  const { hair } = ctx.pal;
  const layer = ctx.layer;
  const seed = 17;
  for (let r = 0; r < b.rows.length; r++) {
    const row = b.rows[r]!;
    for (let c = 0; c < row.length; c++) {
      if (row[c] !== 'b') continue;
      const x = ox + b.x + c;
      const y = oy + b.y + r;
      if (layer.matAt(x, y) !== MAT.hair) continue;
      const n = noise2(c, r, seed);
      if (n < 0.16) layer.set(x, y, r < b.rows.length * 0.6 && c < row.length * 0.65 ? hair.highlight : hair.base, MAT.hair);
      else if (n > 0.8) layer.set(x, y, hair.shadow, MAT.hair);
    }
  }
}

export function drawHair(ctx: Ctx, which: 'under' | 'over'): void {
  const view: View = ctx.pose.view;
  const art = STYLES[ctx.d.hairStyle][view];
  const layer = which === 'under' ? art.under : art.over;
  if (!layer) return;
  const pen = new Pen(ctx.layer, ctx.a.headX, ctx.a.headY, MAT.hair);
  pen.art(layer.block.x, layer.block.y, layer.block.rows, which === 'under' && !layer.lit ? underLegend(ctx) : hairLegend(ctx));
  if (layer.coils) applyCoils(ctx, layer.block, ctx.a.headX, ctx.a.headY);
}
