/**
 * Hair for the cute renderer: every HAIR_STYLES value in front, back and 3/4 profile (facing left). Each style is a
 * few static paths (head-local units, origin at the head centre) painted with cel shading, a glossy "angel ring"
 * sheen and strand lines. Long parts sway with the pose (secondary motion) through the path deformation.
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import { CZ, type Deform, LN, MV, type PathData, QD, CB, curve, dot, paintEllipse, paintPath, trace } from './geom';
import type { CutePalette, CuteTone } from './palette';
import { RIG } from './pose';
import type { CuteCtx, CutePose, CuteView } from './types';

type HairStyle = AppearanceDescriptor['hairStyle'];
const LW = RIG.lw;

interface Sheen {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  a0: number;
  a1: number;
}

/** One painted hair piece. */
interface Piece {
  path: PathData;
  /** Sway weighting start (head-local y); pieces above it stay rigid. */
  swayFrom?: number;
  sheen?: Sheen;
  strands?: PathData;
  /** Paint without the outer outline; stroke only this edge (hairline) instead. */
  edge?: PathData;
  coils?: readonly number[];
  /** Use the buzz-cut tone. */
  buzz?: boolean;
}

interface StyleView {
  under?: readonly Piece[];
  over?: readonly Piece[];
}

type StyleArt = Record<CuteView, StyleView>;

const P = (...n: number[]): PathData => n;
const ring = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Sheen => ({ cx, cy, rx, ry, a0, a1 });
const FRONT_SHEEN = ring(-1.0, -1.8, 8.4, 7.6, Math.PI * 1.13, Math.PI * 1.43);
const SIDE_SHEEN = ring(1.0, -1.6, 8.6, 7.8, Math.PI * 1.2, Math.PI * 1.5);
const BACK_SHEEN = ring(0, -1.2, 8.6, 7.6, Math.PI * 1.18, Math.PI * 1.55);

// ----- shared shapes -------------------------------------------------------------------------------------------

/** Back view: plain cover down to the nape with a soft tufted edge. */
const BACK_SHORT = P(
  MV, -11.3, 0.6,
  CB, -11.8, -6.4, -7.0, -11.0, 0, -11.0,
  CB, 7.0, -11.0, 11.8, -6.4, 11.3, 0.6,
  QD, 11.0, 4.6, 8.6, 6.4,
  QD, 6.0, 7.6, 4.2, 6.6,
  QD, 2.2, 8.4, 0, 7.0,
  QD, -2.2, 8.4, -4.2, 6.6,
  QD, -6.0, 7.6, -8.6, 6.4,
  QD, -11.0, 4.6, -11.3, 0.6,
  CZ,
);
const BACK_STRANDS_SHORT = P(MV, 0, -8.6, QD, -2.4, -2.0, -3.6, 5.6, MV, 0.4, -8.4, QD, 2.8, -2.0, 3.8, 5.4, MV, -4.4, -7.4, QD, -7.4, -2.6, -7.6, 3.4, MV, 4.6, -7.2, QD, 7.4, -2.6, 7.8, 3.2);

/** 3/4 profile cap: top + back of the head, sideburn in front of the ear, fringe tufts toward the face. */
function sideCap(backBottom: number, napeX: number): PathData {
  return P(
    MV, -10.0, -1.2,
    QD, -11.6, -6.0, -6.6, -10.2,
    CB, -3.0, -11.6, 4.6, -11.6, 8.6, -8.0,
    CB, 11.8, -5.0, 12.2, 0.8, 10.6, backBottom - 1.6,
    QD, 9.4, backBottom + 0.4, napeX, backBottom,
    QD, 5.4, 5.0, 5.6, 3.6,
    QD, 5.4, 0.4, 4.0, -1.4,
    QD, 2.6, -1.0, 1.8, 0.6,
    QD, 1.0, -1.6, 0.4, -2.8,
    QD, -0.8, -1.0, -2.6, -0.6,
    QD, -2.8, -3.0, -4.6, -3.2,
    QD, -5.4, -1.0, -7.2, -0.8,
    QD, -7.6, -2.6, -8.6, -2.4,
    QD, -9.2, -1.0, -10.0, -1.2,
    CZ,
  );
}
const SIDE_STRANDS = P(MV, -3.0, -9.6, QD, 1.0, -7.0, 2.2, -2.6, MV, 3.0, -10.2, QD, 7.4, -6.6, 8.2, 1.0);

/** Behind-the-body mass for long hair (front view under-layer). */
function backMass(bottom: number, wave: boolean): PathData {
  if (wave)
    return P(
      MV, -11.0, -3.0,
      CB, -13.2, 2.0, -11.6, 6.0, -12.8, 9.0,
      QD, -13.6, 12.6, -11.2, bottom,
      QD, -5.6, bottom + 2.0, 0, bottom + 1.2,
      QD, 5.6, bottom + 2.0, 11.2, bottom,
      QD, 13.6, 12.6, 12.8, 9.0,
      CB, 11.6, 6.0, 13.2, 2.0, 11.0, -3.0,
      CZ,
    );
  return P(
    MV, -11.0, -3.0,
    CB, -12.8, 4.0, -12.6, 12.0, -11.4, bottom,
    QD, -6.0, bottom + 2.2, 0, bottom + 1.6,
    QD, 6.0, bottom + 2.2, 11.4, bottom,
    CB, 12.6, 12.0, 12.8, 4.0, 11.0, -3.0,
    CZ,
  );
}

// ----- the styles ----------------------------------------------------------------------------------------------

const STYLES: Readonly<Record<HairStyle, StyleArt>> = {
  short: {
    front: {
      over: [
        {
          path: P(
            MV, -11.3, 0.8,
            CB, -11.8, -6.4, -7.0, -11.0, 0, -11.0,
            CB, 7.0, -11.0, 11.8, -6.4, 11.3, 0.8,
            QD, 10.9, 1.3, 10.2, 0.4,
            QD, 9.9, -1.6, 9.2, -2.6,
            QD, 8.4, -1.2, 7.2, -1.0,
            QD, 7.0, -3.0, 5.0, -3.6,
            QD, 4.6, -1.6, 2.8, -0.9,
            QD, 2.4, -3.4, 0.0, -3.8,
            QD, -0.6, -1.6, -2.6, -0.8,
            QD, -3.0, -3.2, -5.2, -3.4,
            QD, -5.8, -1.5, -7.6, -1.2,
            QD, -8.2, -2.6, -9.3, -2.4,
            QD, -9.9, -1.4, -10.2, 0.4,
            QD, -10.9, 1.3, -11.3, 0.8,
            CZ,
          ),
          sheen: FRONT_SHEEN,
          strands: P(MV, 1.2, -9.6, QD, 0.0, -6.8, -1.6, -3.4, MV, 5.6, -8.6, QD, 5.0, -6.0, 3.6, -3.4),
        },
      ],
    },
    back: { over: [{ path: BACK_SHORT, sheen: BACK_SHEEN, strands: BACK_STRANDS_SHORT }] },
    side: { over: [{ path: sideCap(6.8, 6.6), sheen: SIDE_SHEEN, strands: SIDE_STRANDS }] },
  },

  long: {
    front: {
      under: [{ path: backMass(18.0, false), swayFrom: 0 }],
      over: [
        {
          path: P(
            MV, -11.4, 12.8,
            CB, -12.6, 6.0, -12.8, -5.6, -8.2, -9.4,
            CB, -5.2, -11.8, 5.2, -11.8, 8.2, -9.4,
            CB, 12.8, -5.6, 12.6, 6.0, 11.4, 12.8,
            QD, 10.6, 14.6, 8.8, 13.6,
            CB, 9.6, 8.6, 9.8, 2.4, 8.6, -1.4,
            QD, 6.0, -2.4, 3.4, -4.6,
            QD, 1.2, -6.6, 0.3, -8.2,
            QD, -1.0, -6.4, -3.4, -4.6,
            QD, -6.0, -2.4, -8.6, -1.4,
            CB, -9.8, 2.4, -9.6, 8.6, -8.8, 13.6,
            QD, -10.6, 14.6, -11.4, 12.8,
            CZ,
          ),
          swayFrom: 2,
          sheen: FRONT_SHEEN,
          strands: P(MV, -10.6, 2.0, QD, -11.0, 8.0, -10.0, 12.6, MV, 10.6, 2.0, QD, 11.0, 8.0, 10.0, 12.6, MV, 0.3, -8.4, QD, 3.8, -8.0, 6.8, -6.0),
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -11.4, 0,
            CB, -11.8, -6.4, -7.0, -11.0, 0, -11.0,
            CB, 7.0, -11.0, 11.8, -6.4, 11.4, 0,
            CB, 11.8, 5.0, 9.6, 10.0, 8.8, 18.4,
            QD, 4.6, 20.4, 0, 19.6,
            QD, -4.6, 20.4, -8.8, 18.4,
            CB, -9.6, 10.0, -11.8, 5.0, -11.4, 0,
            CZ,
          ),
          swayFrom: 4,
          sheen: BACK_SHEEN,
          strands: P(MV, 0, -9.0, QD, -2.4, 4.0, -3.8, 18.4, MV, 0.2, -9.0, QD, 2.8, 4.0, 4.0, 18.4, MV, -5.6, -7.0, QD, -9.2, 4.0, -7.6, 16.4, MV, 5.8, -7.0, QD, 9.4, 4.0, 7.8, 16.4),
        },
      ],
    },
    side: {
      over: [
        {
          path: P(
            MV, -10.0, -1.0,
            QD, -11.6, -6.0, -6.6, -10.2,
            CB, -3.0, -11.6, 4.6, -11.6, 8.6, -8.2,
            CB, 12.4, -4.6, 12.8, 4.0, 12.0, 10.0,
            CB, 11.6, 14.0, 10.6, 17.0, 9.4, 19.0,
            QD, 7.0, 19.8, 4.4, 18.4,
            CB, 4.6, 13.0, 4.4, 8.0, 3.2, 4.0,
            QD, 2.4, 1.0, 1.6, -0.6,
            QD, 0.8, -2.2, 0.0, -2.8,
            QD, -1.0, -1.0, -2.6, -0.6,
            QD, -2.8, -3.0, -4.6, -3.2,
            QD, -5.4, -1.0, -7.2, -0.8,
            QD, -7.6, -2.6, -8.6, -2.4,
            QD, -9.2, -1.0, -10.0, -1.0,
            CZ,
          ),
          swayFrom: 3,
          sheen: SIDE_SHEEN,
          strands: P(MV, 3.4, -10.0, QD, 8.6, -4.0, 7.8, 8.0, MV, 6.6, 0.0, QD, 8.6, 9.0, 7.4, 17.6, MV, -3.0, -9.6, QD, 1.0, -7.0, 2.0, -2.0),
        },
      ],
    },
  },

  bob: {
    front: {
      over: [
        {
          path: P(
            MV, -12.2, 7.8,
            CB, -12.9, 0, -12.6, -6.6, -8.2, -9.9,
            CB, -5.2, -12.0, 5.2, -12.0, 8.2, -9.9,
            CB, 12.6, -6.6, 12.9, 0, 12.2, 7.8,
            QD, 11.8, 9.6, 9.6, 9.4,
            QD, 9.9, 4.0, 9.2, -0.6,
            QD, 8.8, -1.8, 7.4, -1.6,
            QD, 5.6, -2.5, 3.7, -1.5,
            QD, 1.9, -2.5, 0, -1.5,
            QD, -1.9, -2.5, -3.7, -1.5,
            QD, -5.6, -2.5, -7.4, -1.6,
            QD, -8.8, -1.8, -9.2, -0.6,
            QD, -9.9, 4.0, -9.6, 9.4,
            QD, -11.8, 9.6, -12.2, 7.8,
            CZ,
          ),
          swayFrom: 3,
          sheen: FRONT_SHEEN,
          strands: P(MV, -10.8, 1.0, QD, -11.4, 5.0, -10.6, 8.6, MV, 10.8, 1.0, QD, 11.4, 5.0, 10.6, 8.6, MV, 0, -10.6, QD, -1.0, -6.0, -1.8, -2.2, MV, 4.4, -10.0, QD, 4.0, -6.0, 2.4, -2.2),
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -11.6, 0,
            CB, -12.0, -6.4, -7.0, -11.6, 0, -11.6,
            CB, 7.0, -11.6, 12.0, -6.4, 11.6, 0,
            CB, 12.6, 3.0, 12.8, 6.6, 12.2, 8.6,
            QD, 12.0, 10.2, 9.8, 10.0,
            QD, 0, 10.8, -9.8, 10.0,
            QD, -12.0, 10.2, -12.2, 8.6,
            CB, -12.8, 6.6, -12.6, 3.0, -11.6, 0,
            CZ,
          ),
          swayFrom: 4,
          sheen: BACK_SHEEN,
          strands: P(MV, 0, -9.6, QD, -1.6, 0, -2.4, 9.4, MV, 0.2, -9.6, QD, 2.0, 0, 2.8, 9.4, MV, -6.0, -7.4, QD, -9.4, 0, -8.6, 9.2, MV, 6.2, -7.4, QD, 9.6, 0, 8.8, 9.2),
        },
      ],
    },
    side: {
      over: [
        {
          path: P(
            MV, -10.2, -1.2,
            QD, -11.8, -6.4, -6.8, -10.4,
            CB, -3.0, -12.0, 4.8, -12.0, 9.0, -8.4,
            CB, 12.6, -5.0, 13.2, 3.0, 12.6, 8.2,
            QD, 12.4, 10.2, 10.2, 10.0,
            LN, 3.4, 10.0,
            QD, 2.0, 9.8, 2.0, 8.2,
            QD, 2.2, 2.0, 1.2, -1.0,
            QD, -1.4, -2.2, -3.6, -1.4,
            QD, -5.8, -2.4, -7.8, -1.4,
            QD, -9.2, -1.8, -10.2, -1.2,
            CZ,
          ),
          swayFrom: 4,
          sheen: SIDE_SHEEN,
          strands: P(MV, 5.0, -9.6, QD, 8.8, -3.0, 7.6, 9.4, MV, 2.6, 0, QD, 4.0, 5.0, 4.0, 9.4),
        },
      ],
    },
  },

  curly: {
    front: {
      over: [
        {
          path: P(
            MV, -12.4, 9.6,
            QD, -14.6, 8.4, -13.4, 6.0,
            QD, -15.0, 3.4, -13.6, 1.0,
            QD, -15.0, -2.0, -13.0, -4.2,
            QD, -13.8, -8.0, -10.2, -9.2,
            QD, -9.2, -12.6, -5.6, -12.0,
            QD, -3.4, -14.2, 0, -12.8,
            QD, 3.4, -14.2, 5.6, -12.0,
            QD, 9.2, -12.6, 10.2, -9.2,
            QD, 13.8, -8.0, 13.0, -4.2,
            QD, 15.0, -2.0, 13.6, 1.0,
            QD, 15.0, 3.4, 13.4, 6.0,
            QD, 14.6, 8.4, 12.4, 9.6,
            QD, 11.0, 11.2, 9.6, 9.8,
            QD, 8.4, 9.0, 9.0, 7.0,
            QD, 9.6, 4.0, 9.0, 1.2,
            QD, 9.6, -0.6, 8.6, -1.6,
            QD, 7.8, -0.2, 6.6, -2.8,
            QD, 5.4, -0.4, 3.8, -3.0,
            QD, 2.6, -0.6, 1.2, -3.1,
            QD, 0, -0.8, -1.2, -3.1,
            QD, -2.6, -0.6, -3.8, -3.0,
            QD, -5.4, -0.4, -6.6, -2.8,
            QD, -7.8, -0.2, -8.6, -1.6,
            QD, -9.6, -0.6, -9.0, 1.2,
            QD, -9.6, 4.0, -9.0, 7.0,
            QD, -8.4, 9.0, -9.6, 9.8,
            QD, -11.0, 11.2, -12.4, 9.6,
            CZ,
          ),
          swayFrom: 3,
          sheen: ring(-1.0, -3.0, 9.6, 8.4, Math.PI * 1.15, Math.PI * 1.42),
          coils: [-7.4, -7.0, -3.0, -9.8, 2.4, -9.6, 7.2, -7.0, 10.6, -2.6, -10.8, -2.4, -11.6, 3.6, 11.4, 3.6, -11.2, 7.8, 11.0, 7.8, 0, -6.4, -4.6, -5.0, 4.8, -5.0],
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -12.6, 8.8,
            QD, -14.8, 7.2, -13.6, 4.6,
            QD, -15.2, 1.6, -13.4, -1.2,
            QD, -14.6, -5.4, -11.4, -7.4,
            QD, -11.0, -11.6, -6.6, -11.6,
            QD, -4.0, -14.4, 0, -13.0,
            QD, 4.0, -14.4, 6.6, -11.6,
            QD, 11.0, -11.6, 11.4, -7.4,
            QD, 14.6, -5.4, 13.4, -1.2,
            QD, 15.2, 1.6, 13.6, 4.6,
            QD, 14.8, 7.2, 12.6, 8.8,
            QD, 12.4, 11.6, 9.2, 11.2,
            QD, 7.4, 13.0, 4.6, 11.6,
            QD, 2.4, 13.2, 0, 11.8,
            QD, -2.4, 13.2, -4.6, 11.6,
            QD, -7.4, 13.0, -9.2, 11.2,
            QD, -12.4, 11.6, -12.6, 8.8,
            CZ,
          ),
          swayFrom: 4,
          sheen: ring(0, -2.0, 9.8, 8.6, Math.PI * 1.18, Math.PI * 1.55),
          coils: [-7.0, -7.4, -2.2, -9.6, 3.6, -9.0, 8.2, -6.4, -10.6, -1.6, 10.8, -1.4, -6.0, 2.0, 0, 0, 6.2, 2.4, -10.6, 6.0, 10.6, 6.2, -4.0, 8.4, 4.0, 8.6, -1.6, 4.6, 2.0, -4.0],
        },
      ],
    },
    side: {
      over: [
        {
          path: P(
            MV, -10.4, -0.8,
            QD, -12.8, -2.6, -11.6, -5.2,
            QD, -12.6, -9.0, -8.6, -10.4,
            QD, -7.0, -13.6, -2.6, -12.6,
            QD, 0.6, -14.6, 3.8, -12.4,
            QD, 8.2, -13.0, 9.6, -9.4,
            QD, 13.4, -8.6, 13.0, -4.6,
            QD, 15.2, -2.0, 13.8, 1.0,
            QD, 15.2, 4.0, 13.4, 6.4,
            QD, 14.4, 9.4, 11.8, 10.2,
            QD, 10.4, 12.2, 8.0, 10.8,
            QD, 6.0, 11.8, 4.8, 9.6,
            QD, 3.0, 8.6, 3.8, 6.2,
            QD, 2.6, 4.0, 3.4, 2.0,
            QD, 2.0, -0.4, 0.6, -2.2,
            QD, -0.2, -0.4, -1.8, -2.8,
            QD, -3.0, -0.6, -4.6, -3.0,
            QD, -5.8, -0.8, -7.4, -2.6,
            QD, -8.6, -0.4, -10.4, -0.8,
            CZ,
          ),
          swayFrom: 3,
          sheen: ring(1.4, -3.0, 9.6, 8.4, Math.PI * 1.2, Math.PI * 1.5),
          coils: [-6.4, -7.6, -1.6, -9.8, 4.0, -9.6, 8.6, -6.6, 11.2, -1.0, 11.0, 4.6, 7.6, 1.4, 6.8, 7.2, 3.6, -5.6, -3.6, -6.0],
        },
      ],
    },
  },

  spiky: {
    front: {
      over: [
        {
          path: P(
            MV, -11.0, 0.6,
            LN, -12.8, -4.0, LN, -11.0, -6.2, LN, -12.0, -10.6, LN, -8.0, -9.4, LN, -7.0, -14.2, LN, -3.6, -11.0,
            LN, -0.6, -15.4, LN, 1.8, -11.2, LN, 5.4, -14.4, LN, 6.8, -10.4, LN, 11.0, -11.6, LN, 10.4, -7.0,
            LN, 13.2, -4.4, LN, 11.0, 0.6,
            QD, 10.6, 1.4, 10.0, 0.4,
            QD, 9.8, -1.6, 9.0, -2.6,
            LN, 7.8, -0.2, LN, 6.4, -3.4, LN, 4.6, 0.2, LN, 3.0, -3.6, LN, 1.0, 0.0, LN, -0.8, -3.6, LN, -2.8, -0.2,
            LN, -4.4, -3.4, LN, -6.4, -0.4, LN, -7.8, -3.0, LN, -9.0, -1.0, LN, -9.6, -2.6,
            QD, -10.0, -1.0, -10.0, 0.4,
            QD, -10.6, 1.4, -11.0, 0.6,
            CZ,
          ),
          sheen: ring(-1.0, -2.6, 8.4, 7.6, Math.PI * 1.13, Math.PI * 1.42),
          strands: P(MV, -0.6, -13.6, LN, 0.2, -6.0, MV, 5.0, -12.6, LN, 3.6, -6.4, MV, -6.6, -12.4, LN, -4.8, -6.6),
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -11.3, 0.6,
            LN, -12.8, -4.2, LN, -11.0, -6.4, LN, -11.8, -10.8, LN, -7.6, -9.6, LN, -6.6, -14.2, LN, -3.2, -11.2,
            LN, 0.2, -15.4, LN, 2.6, -11.2, LN, 6.0, -14.4, LN, 7.4, -10.2, LN, 11.6, -11.0, LN, 10.8, -6.6,
            LN, 13.2, -4.2, LN, 11.3, 0.6,
            QD, 11.0, 4.6, 8.6, 6.4,
            LN, 6.6, 5.4, LN, 4.6, 7.4, LN, 2.4, 5.8, LN, 0, 7.6, LN, -2.4, 5.8, LN, -4.6, 7.4, LN, -6.6, 5.4,
            LN, -8.6, 6.4,
            QD, -11.0, 4.6, -11.3, 0.6,
            CZ,
          ),
          sheen: BACK_SHEEN,
          strands: P(MV, 0.2, -13.4, LN, 0, -2.0, MV, -6.0, -12.4, LN, -4.0, -4.0, MV, 6.0, -12.6, LN, 4.2, -4.0),
        },
      ],
    },
    side: {
      over: [
        {
          path: P(
            MV, -10.0, -1.2,
            LN, -12.6, -4.0, LN, -10.6, -7.2, LN, -11.8, -11.4, LN, -6.8, -10.4, LN, -4.4, -15.0, LN, -1.0, -11.4,
            LN, 2.6, -15.4, LN, 4.6, -11.0, LN, 9.4, -13.0, LN, 9.4, -8.6, LN, 14.4, -8.0, LN, 11.6, -4.0,
            LN, 15.0, -1.0, LN, 11.4, 1.6,
            QD, 11.2, 5.6, 8.0, 6.6,
            QD, 5.4, 5.0, 5.6, 3.6,
            QD, 5.4, 0.4, 4.0, -1.4,
            QD, 2.6, -1.0, 1.8, 0.6,
            QD, 1.0, -1.6, 0.4, -2.8,
            LN, -1.4, 0.0, LN, -2.8, -3.4, LN, -4.6, -0.2, LN, -6.0, -3.2, LN, -7.8, -0.4, LN, -8.6, -2.6,
            QD, -9.2, -1.0, -10.0, -1.2,
            CZ,
          ),
          sheen: SIDE_SHEEN,
          strands: P(MV, 2.6, -13.6, LN, 1.6, -5.0, MV, 9.0, -11.0, LN, 6.0, -4.0),
        },
      ],
    },
  },

  ponytail: {
    front: {
      under: [
        {
          path: P(MV, 7.4, -8.6, QD, 13.6, -10.0, 14.6, -3.0, QD, 15.6, 3.0, 13.0, 9.6, QD, 12.2, 11.0, 11.2, 10.2, QD, 12.6, 4.0, 11.2, -1.0, QD, 10.4, -5.0, 7.4, -8.6, CZ),
          swayFrom: -4,
          strands: P(MV, 10.6, -6.6, QD, 14.0, -2.0, 12.6, 8.0),
        },
      ],
      over: [
        {
          path: P(
            MV, -11.0, 0.8,
            CB, -11.5, -6.2, -6.8, -10.7, 0, -10.7,
            CB, 6.8, -10.7, 11.5, -6.2, 11.0, 0.8,
            QD, 10.6, 1.4, 10.0, 0.4,
            QD, 9.6, -2.0, 8.0, -3.4,
            QD, 3.0, -5.6, -2.0, -3.2,
            QD, -5.6, -1.6, -8.4, -0.6,
            QD, -8.6, -2.6, -9.6, -2.0,
            QD, -10.0, -0.8, -10.0, 0.4,
            QD, -10.6, 1.4, -11.0, 0.8,
            CZ,
          ),
          sheen: FRONT_SHEEN,
          strands: P(MV, 6.6, -8.6, QD, 2.0, -6.0, -3.6, -3.0, MV, 9.0, -6.0, QD, 4.0, -4.6, 0.4, -4.2),
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -11.2, 0.6,
            CB, -11.6, -6.4, -6.8, -10.9, 0, -10.9,
            CB, 6.8, -10.9, 11.6, -6.4, 11.2, 0.6,
            QD, 10.8, 4.4, 8.4, 6.0,
            QD, 4.0, 7.6, 0, 6.6,
            QD, -4.0, 7.6, -8.4, 6.0,
            QD, -10.8, 4.4, -11.2, 0.6,
            CZ,
          ),
          sheen: BACK_SHEEN,
          strands: P(MV, -7.0, -6.0, QD, -3.6, -6.0, -1.2, -4.6, MV, 7.0, -6.0, QD, 3.6, -6.0, 1.2, -4.6, MV, -8.6, 2.0, QD, -4.0, -1.0, -1.4, -3.6, MV, 8.6, 2.0, QD, 4.0, -1.0, 1.4, -3.6),
        },
        {
          path: P(MV, -1.7, -4.4, QD, -4.6, 2.0, -2.8, 9.0, QD, -1.2, 13.2, 0.4, 13.6, QD, 2.2, 12.6, 2.8, 8.6, QD, 4.2, 2.0, 1.7, -4.4, CZ),
          swayFrom: -3,
          strands: P(MV, 0, -3.0, QD, -1.6, 4.0, -0.4, 11.4),
        },
      ],
    },
    side: {
      over: [
        { path: sideCap(6.6, 6.6), sheen: SIDE_SHEEN, strands: SIDE_STRANDS },
        {
          path: P(MV, 9.0, -6.6, QD, 15.4, -6.0, 15.0, 2.0, QD, 14.6, 8.4, 12.0, 11.4, QD, 11.4, 8.0, 11.6, 3.6, QD, 11.8, -1.6, 9.0, -4.4, CZ),
          swayFrom: -5,
          strands: P(MV, 11.0, -5.4, QD, 14.2, -1.0, 12.6, 8.6),
        },
      ],
    },
  },

  bun: {
    front: {
      over: [
        {
          path: P(
            MV, -11.0, 0.8,
            CB, -11.5, -6.2, -6.8, -10.7, 0, -10.7,
            CB, 6.8, -10.7, 11.5, -6.2, 11.0, 0.8,
            QD, 10.6, 1.4, 10.0, 0.4,
            QD, 9.6, -2.0, 8.2, -2.8,
            QD, 5.6, -2.4, 3.4, -4.0,
            QD, 1.2, -5.6, 0.2, -7.0,
            QD, -1.0, -5.0, -3.6, -3.4,
            QD, -5.6, -1.6, -8.0, -1.2,
            QD, -9.0, -1.6, -9.6, -0.8,
            QD, -10.0, 0, -10.0, 0.4,
            QD, -10.6, 1.4, -11.0, 0.8,
            CZ,
          ),
          sheen: FRONT_SHEEN,
          strands: P(MV, 0.2, -10.4, LN, 0.2, -7.4, MV, -4.0, -9.4, QD, -3.2, -6.0, -5.4, -3.0),
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -11.2, 0.6,
            CB, -11.6, -6.4, -6.8, -10.9, 0, -10.9,
            CB, 6.8, -10.9, 11.6, -6.4, 11.2, 0.6,
            QD, 10.8, 4.4, 8.4, 6.0,
            QD, 4.0, 7.6, 0, 6.6,
            QD, -4.0, 7.6, -8.4, 6.0,
            QD, -10.8, 4.4, -11.2, 0.6,
            CZ,
          ),
          sheen: BACK_SHEEN,
          strands: P(MV, -7.4, 3.0, QD, -4.6, -4.0, -1.4, -8.6, MV, 7.4, 3.0, QD, 4.6, -4.0, 1.4, -8.6, MV, 0, 5.6, LN, 0, -8.6),
        },
      ],
    },
    side: { over: [{ path: sideCap(6.6, 6.6), sheen: SIDE_SHEEN, strands: SIDE_STRANDS }] },
  },

  buzz: {
    front: {
      over: [
        {
          path: P(
            MV, -10.6, -0.4,
            CB, -11.0, -6.0, -6.4, -10.1, 0, -10.1,
            CB, 6.4, -10.1, 11.0, -6.0, 10.6, -0.4,
            QD, 9.8, 0, 9.4, -1.8,
            QD, 8.6, -4.0, 6.4, -4.5,
            QD, 3.2, -5.3, 0, -5.1,
            QD, -3.2, -5.3, -6.4, -4.5,
            QD, -8.6, -4.0, -9.4, -1.8,
            QD, -9.8, 0, -10.6, -0.4,
            CZ,
          ),
          buzz: true,
          coils: [-6.0, -7.2, -2.0, -8.6, 2.4, -8.4, 6.2, -7.0, -8.4, -3.6, 8.4, -3.6, -4.0, -6.0, 0.4, -6.6, 4.4, -6.0],
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -10.7, 0,
            CB, -11.0, -6.0, -6.4, -10.1, 0, -10.1,
            CB, 6.4, -10.1, 11.0, -6.0, 10.7, 0,
            QD, 10.4, 4.0, 8.0, 5.6,
            QD, 4.0, 6.8, 0, 6.4,
            QD, -4.0, 6.8, -8.0, 5.6,
            QD, -10.4, 4.0, -10.7, 0,
            CZ,
          ),
          buzz: true,
          coils: [-6.0, -6.6, -2.0, -8.4, 2.4, -8.2, 6.2, -6.4, -8.2, -1.4, 8.4, -1.4, -4.4, 2.6, 0, 0, 4.4, 2.6, -2.0, -4.0, 2.4, -4.4],
        },
      ],
    },
    side: {
      over: [
        {
          path: P(
            MV, -8.8, -4.2,
            QD, -9.8, -7.4, -6.0, -9.6,
            CB, -2.4, -10.6, 4.6, -10.6, 8.4, -7.6,
            CB, 11.0, -5.0, 11.2, 1.0, 9.6, 4.4,
            QD, 8.4, 6.2, 6.6, 5.6,
            QD, 5.4, 4.0, 5.6, 3.0,
            QD, 5.2, 0.4, 4.0, -1.2,
            QD, 2.6, -1.2, 2.0, 0.2,
            QD, 1.0, -2.6, -1.4, -3.6,
            QD, -5.4, -4.6, -8.8, -4.2,
            CZ,
          ),
          buzz: true,
          coils: [-5.6, -7.4, -1.4, -8.6, 3.2, -8.2, 7.0, -5.4, 8.4, -0.6, 4.2, -4.6, 0, -6.0],
        },
      ],
    },
  },

  bald: { front: {}, back: {}, side: {} },

  wavy: {
    front: {
      under: [{ path: backMass(14.6, true), swayFrom: 0 }],
      over: [
        {
          path: P(
            MV, -11.6, 11.6,
            CB, -13.2, 9.0, -11.0, 7.6, -12.4, 5.0,
            CB, -13.6, 2.0, -12.8, -6.0, -8.4, -9.6,
            CB, -5.0, -12.0, 5.4, -12.0, 8.6, -9.6,
            CB, 12.8, -6.0, 13.6, 2.0, 12.4, 5.0,
            CB, 11.0, 7.6, 13.2, 9.0, 11.6, 11.6,
            QD, 10.6, 13.4, 9.0, 12.4,
            CB, 10.0, 9.4, 8.6, 7.6, 9.6, 4.6,
            QD, 10.2, 1.0, 8.6, -1.4,
            QD, 6.0, -3.0, 3.4, -5.6,
            QD, 2.6, -6.8, 2.2, -7.8,
            QD, 0.0, -4.4, -4.6, -2.6,
            QD, -7.6, -1.6, -8.8, 0.6,
            CB, -9.6, 3.4, -8.4, 5.6, -9.4, 8.4,
            QD, -9.8, 11.0, -9.0, 12.6,
            QD, -10.6, 13.4, -11.6, 11.6,
            CZ,
          ),
          swayFrom: 2,
          sheen: FRONT_SHEEN,
          strands: P(MV, 2.2, -10.6, QD, -1.0, -6.0, -6.4, -3.4, MV, -11.4, 2.0, QD, -10.4, 5.4, -11.8, 8.8, MV, 11.4, 2.0, QD, 10.4, 5.4, 11.8, 8.8),
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -11.4, 0,
            CB, -11.8, -6.4, -7.0, -11.0, 0, -11.0,
            CB, 7.0, -11.0, 11.8, -6.4, 11.4, 0,
            CB, 12.6, 3.4, 9.6, 6.6, 10.6, 9.6,
            QD, 11.6, 13.0, 9.0, 14.4,
            QD, 7.0, 16.0, 4.6, 14.8,
            QD, 2.4, 16.4, 0, 15.0,
            QD, -2.4, 16.4, -4.6, 14.8,
            QD, -7.0, 16.0, -9.0, 14.4,
            QD, -11.6, 13.0, -10.6, 9.6,
            CB, -9.6, 6.6, -12.6, 3.4, -11.4, 0,
            CZ,
          ),
          swayFrom: 3,
          sheen: BACK_SHEEN,
          strands: P(MV, -0.4, -9.4, CB, -3.0, -2.0, 0.6, 4.0, -2.6, 13.6, MV, 0.4, -9.4, CB, 3.4, -2.0, 0.0, 4.0, 3.2, 13.6, MV, -7.0, -6.6, CB, -10.6, 0.0, -8.0, 6.0, -9.4, 12.6, MV, 7.0, -6.6, CB, 10.6, 0.0, 8.0, 6.0, 9.4, 12.6),
        },
      ],
    },
    side: {
      over: [
        {
          path: P(
            MV, -10.0, -1.0,
            QD, -11.6, -6.0, -6.6, -10.2,
            CB, -3.0, -11.6, 4.6, -11.6, 8.6, -8.2,
            CB, 12.4, -4.6, 13.6, 1.0, 12.4, 4.6,
            CB, 11.4, 7.6, 14.0, 9.0, 12.4, 12.4,
            QD, 11.4, 14.6, 8.6, 14.4,
            QD, 6.0, 15.4, 4.6, 13.0,
            CB, 5.8, 10.4, 3.4, 8.6, 4.0, 5.6,
            QD, 3.0, 1.6, 1.6, -0.6,
            QD, 0.8, -2.2, 0.0, -2.8,
            QD, -1.0, -1.0, -2.6, -0.6,
            QD, -2.8, -3.0, -4.6, -3.2,
            QD, -5.4, -1.0, -7.2, -0.8,
            QD, -7.6, -2.6, -8.6, -2.4,
            QD, -9.2, -1.0, -10.0, -1.0,
            CZ,
          ),
          swayFrom: 3,
          sheen: SIDE_SHEEN,
          strands: P(MV, 3.4, -10.0, QD, 9.6, -4.0, 8.4, 4.0, MV, 7.4, 2.0, CB, 9.6, 6.0, 7.0, 9.0, 8.8, 13.6),
        },
      ],
    },
  },

  afro: {
    front: {
      under: [
        {
          path: P(
            MV, -13.0, 7.6,
            QD, -15.6, 6.6, -14.4, 3.6,
            QD, -16.4, 0.6, -14.6, -2.4,
            QD, -16.0, -6.0, -13.2, -8.2,
            QD, -13.2, -12.6, -9.0, -13.2,
            QD, -6.8, -16.0, -2.8, -15.2,
            QD, 0, -16.6, 2.8, -15.2,
            QD, 6.8, -16.0, 9.0, -13.2,
            QD, 13.2, -12.6, 13.2, -8.2,
            QD, 16.0, -6.0, 14.6, -2.4,
            QD, 16.4, 0.6, 14.4, 3.6,
            QD, 15.6, 6.6, 13.0, 7.6,
            QD, 11.0, 9.6, 9.0, 7.6,
            LN, -9.0, 7.6,
            QD, -11.0, 9.6, -13.0, 7.6,
            CZ,
          ),
          sheen: ring(-1.6, -4.6, 11.6, 10.0, Math.PI * 1.13, Math.PI * 1.42),
          coils: [-9.6, -9.6, -4.4, -12.6, 1.0, -13.4, 6.4, -11.8, 10.8, -8.0, -12.8, -4.0, 13.0, -3.8, -13.4, 2.2, 13.4, 2.0, -11.8, 5.6, 11.8, 5.6, -6.0, -8.6, 0, -9.8, 6.0, -8.4],
        },
      ],
      over: [
        {
          path: P(
            MV, -12.0, 6.0,
            LN, -12.0, -6.0,
            QD, -9.0, -12.0, 0, -12.0,
            QD, 9.0, -12.0, 12.0, -6.0,
            LN, 12.0, 6.0,
            LN, 9.4, 6.0,
            QD, 9.8, 1.2, 8.8, -1.2,
            QD, 7.6, -3.4, 4.6, -3.8,
            QD, 0, -4.6, -4.6, -3.8,
            QD, -7.6, -3.4, -8.8, -1.2,
            QD, -9.8, 1.2, -9.4, 6.0,
            CZ,
          ),
          edge: P(MV, 9.4, 6.0, QD, 9.8, 1.2, 8.8, -1.2, QD, 7.6, -3.4, 4.6, -3.8, QD, 0, -4.6, -4.6, -3.8, QD, -7.6, -3.4, -8.8, -1.2, QD, -9.8, 1.2, -9.4, 6.0),
          coils: [-10.6, 2.0, 10.6, 2.0, -7.0, -5.6, 7.0, -5.6, -2.6, -6.8, 2.6, -6.8],
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -13.2, 7.0,
            QD, -15.8, 5.6, -14.6, 2.4,
            QD, -16.4, -0.8, -14.6, -3.6,
            QD, -15.6, -7.6, -12.4, -9.4,
            QD, -12.0, -13.4, -7.6, -13.6,
            QD, -4.6, -16.4, 0, -15.4,
            QD, 4.6, -16.4, 7.6, -13.6,
            QD, 12.0, -13.4, 12.4, -9.4,
            QD, 15.6, -7.6, 14.6, -3.6,
            QD, 16.4, -0.8, 14.6, 2.4,
            QD, 15.8, 5.6, 13.2, 7.0,
            QD, 12.6, 10.4, 9.0, 10.0,
            QD, 6.4, 12.4, 3.2, 10.8,
            QD, 0, 12.6, -3.2, 10.8,
            QD, -6.4, 12.4, -9.0, 10.0,
            QD, -12.6, 10.4, -13.2, 7.0,
            CZ,
          ),
          sheen: ring(0, -3.6, 11.8, 10.2, Math.PI * 1.18, Math.PI * 1.55),
          coils: [-9.6, -9.6, -4.4, -12.6, 1.0, -13.4, 6.4, -11.8, 10.8, -8.0, -12.8, -4.0, 13.0, -3.8, -13.4, 2.2, 13.4, 2.0, -6.0, -4.0, 0, -6.6, 6.0, -4.4, -8.6, 4.6, -2.6, 2.4, 3.2, 2.8, 8.8, 5.2, -3.0, 8.0, 3.4, 8.4],
        },
      ],
    },
    side: {
      under: [
        {
          path: P(
            MV, -8.0, 6.4,
            QD, -11.4, 5.2, -11.0, 2.0,
            QD, -14.0, -1.4, -12.0, -5.0,
            QD, -13.6, -9.6, -9.4, -11.6,
            QD, -7.4, -15.6, -2.4, -15.2,
            QD, 1.4, -17.0, 5.0, -15.0,
            QD, 9.8, -15.0, 11.4, -11.0,
            QD, 15.8, -9.4, 15.2, -5.2,
            QD, 17.4, -1.6, 15.6, 2.2,
            QD, 16.8, 6.0, 13.6, 7.4,
            QD, 12.4, 10.6, 8.8, 10.0,
            QD, 6.0, 11.4, 3.6, 9.4,
            LN, -8.0, 6.4,
            CZ,
          ),
          sheen: ring(1.0, -4.6, 11.8, 10.2, Math.PI * 1.15, Math.PI * 1.45),
          coils: [-8.4, -9.4, -3.0, -12.8, 3.0, -13.6, 8.6, -11.4, 12.6, -6.6, 14.0, -1.0, 13.2, 4.6, 9.0, 7.6, 6.0, -8.6, 9.6, -2.6, 6.4, 3.4, -10.6, -2.6],
        },
      ],
      over: [
        {
          path: P(
            MV, -9.2, -1.6,
            QD, -10.8, -7.0, -6.0, -10.8,
            QD, 2.0, -13.4, 9.0, -9.0,
            QD, 12.6, -4.0, 11.6, 6.4,
            LN, 3.4, 6.4,
            QD, 1.2, 4.4, 1.2, 1.0,
            QD, 1.0, -2.2, -0.8, -3.4,
            QD, -4.6, -4.6, -9.2, -1.6,
            CZ,
          ),
          edge: P(MV, 3.4, 6.4, QD, 1.2, 4.4, 1.2, 1.0, QD, 1.0, -2.2, -0.8, -3.4, QD, -4.6, -4.6, -9.2, -1.6),
          coils: [-5.6, -6.4, 0.4, -7.6, 5.6, -5.2, 8.4, 1.4],
        },
      ],
    },
  },

  braids: {
    front: {
      over: [
        {
          path: P(
            MV, -10.9, 3.0,
            CB, -11.6, -6.0, -6.8, -10.8, 0, -10.8,
            CB, 6.8, -10.8, 11.6, -6.0, 10.9, 3.0,
            QD, 10.2, 3.4, 9.8, 2.0,
            QD, 9.6, -1.0, 8.0, -2.4,
            QD, 4.6, -3.6, 2.0, -6.0,
            QD, 0.8, -7.4, 0.2, -8.2,
            QD, -0.8, -7.4, -2.0, -6.0,
            QD, -4.6, -3.6, -8.0, -2.4,
            QD, -9.6, -1.0, -9.8, 2.0,
            QD, -10.2, 3.4, -10.9, 3.0,
            CZ,
          ),
          sheen: FRONT_SHEEN,
          strands: P(MV, 0.2, -10.4, LN, 0.2, -8.4, MV, -5.6, -8.6, QD, -7.6, -5.0, -9.4, -0.6, MV, 5.8, -8.6, QD, 7.8, -5.0, 9.6, -0.6),
        },
      ],
    },
    back: {
      over: [
        {
          path: P(
            MV, -11.2, 0.6,
            CB, -11.6, -6.4, -6.8, -10.9, 0, -10.9,
            CB, 6.8, -10.9, 11.6, -6.4, 11.2, 0.6,
            QD, 10.8, 4.4, 8.4, 6.0,
            QD, 4.0, 7.6, 0, 6.6,
            QD, -4.0, 7.6, -8.4, 6.0,
            QD, -10.8, 4.4, -11.2, 0.6,
            CZ,
          ),
          sheen: BACK_SHEEN,
          strands: P(MV, 0, -10.4, LN, 0, 6.2, MV, -2.0, -9.6, QD, -5.6, -2.0, -4.4, 5.6, MV, 2.0, -9.6, QD, 5.6, -2.0, 4.4, 5.6),
        },
      ],
    },
    side: { over: [{ path: sideCap(6.6, 6.2), sheen: SIDE_SHEEN, strands: SIDE_STRANDS }] },
  },
};

// ----- painting --------------------------------------------------------------------------------------------------

const DEF: Deform = { sway: 0, bounce: 0, y0: 0, span: 14 };

function paintPiece(ctx: CuteCtx, pal: CutePalette, piece: Piece, pose: CutePose, under: boolean): void {
  const tone: CuteTone = piece.buzz ? pal.buzz : under && !piece.edge && piece.swayFrom !== undefined && !piece.sheen ? pal.hairBack : pal.hair;
  let def: Deform | null = null;
  if (piece.swayFrom !== undefined) {
    DEF.sway = pose.hairSway;
    DEF.bounce = pose.hairBounce;
    DEF.y0 = piece.swayFrom;
    DEF.span = 14;
    def = DEF;
  }
  paintPath(ctx, piece.path, def, tone, { lw: piece.edge ? 0 : LW, sx: 1.0, sy: 0.9 });
  const needsClip = piece.sheen || piece.strands || piece.coils;
  if (needsClip) {
    ctx.save();
    ctx.beginPath();
    trace(ctx, piece.path, def);
    ctx.clip();
    if (piece.strands) {
      ctx.beginPath();
      trace(ctx, piece.strands, def);
      ctx.lineWidth = 0.42;
      ctx.strokeStyle = tone.shade;
      ctx.stroke();
    }
    if (piece.coils) {
      const c = piece.coils;
      for (let i = 0; i + 1 < c.length; i += 2) {
        const x = c[i]!;
        const y = c[i + 1]!;
        if (piece.buzz) {
          dot(ctx, x, y, 0.32, 0.32, tone.shade);
          continue;
        }
        ctx.beginPath();
        ctx.arc(x, y, 1.05, Math.PI * 0.15, Math.PI * 1.35);
        ctx.lineWidth = 0.42;
        ctx.strokeStyle = tone.shade;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x - 0.25, y - 0.25, 0.55, Math.PI * 1.0, Math.PI * 1.7);
        ctx.lineWidth = 0.32;
        ctx.strokeStyle = tone.light;
        ctx.stroke();
      }
    }
    if (piece.sheen) {
      const s = piece.sheen;
      ctx.beginPath();
      ctx.ellipse(s.cx, s.cy, s.rx, s.ry, 0, s.a0, s.a1);
      ctx.lineWidth = 1.15;
      ctx.lineCap = 'round';
      ctx.strokeStyle = pal.hair.sheen;
      ctx.stroke();
    }
    ctx.restore();
  }
  if (piece.edge) {
    ctx.beginPath();
    trace(ctx, piece.edge, def);
    ctx.lineWidth = LW;
    ctx.strokeStyle = tone.line;
    ctx.stroke();
  }
}

/** Hair pieces that sit behind the body/head (front view long hair, tails peeking out). */
export function drawHairUnder(ctx: CuteCtx, pal: CutePalette, style: HairStyle, pose: CutePose): void {
  const art = STYLES[style][pose.view];
  if (art.under) for (const piece of art.under) paintPiece(ctx, pal, piece, pose, true);
}

export function drawHairOver(ctx: CuteCtx, pal: CutePalette, d: AppearanceDescriptor, pose: CutePose): void {
  const style = d.hairStyle;
  if (style === 'bun') drawBun(ctx, pal, d, pose, 'before');
  const art = STYLES[style][pose.view];
  if (art.over) for (const piece of art.over) paintPiece(ctx, pal, piece, pose, false);
  if (style === 'bun') drawBun(ctx, pal, d, pose, 'after');
  if (style === 'ponytail') drawTie(ctx, pal, d, pose);
  if (style === 'braids') drawBraids(ctx, pal, d, pose);
}

function tieTone(pal: CutePalette, d: AppearanceDescriptor): CuteTone {
  return d.accessory === 'none' ? pal.hairBack : pal.acc;
}

function drawTie(ctx: CuteCtx, pal: CutePalette, d: AppearanceDescriptor, pose: CutePose): void {
  if (pose.view === 'back') paintEllipse(ctx, 0, -4.4, 2.1, 1.05, tieTone(pal, d), LW, 0.2);
  else if (pose.view === 'side') paintEllipse(ctx, 9.6, -5.6, 1.1, 1.8, tieTone(pal, d), LW, 0.2);
}

function drawBun(ctx: CuteCtx, pal: CutePalette, d: AppearanceDescriptor, pose: CutePose, when: 'before' | 'after'): void {
  const view = pose.view;
  const bx = view === 'side' ? 3.6 : 0;
  const by = (view === 'side' ? -11.8 : -12.2) - pose.hairBounce * 0.25;
  const behind = view === 'front';
  if ((when === 'before') !== behind) {
    if (when === 'after') paintEllipse(ctx, bx, by + 2.6, 2.7, 0.9, tieTone(pal, d), LW, 0.2);
    return;
  }
  paintEllipse(ctx, bx, by, 4.3, 3.9, pal.hair, LW, 0.2);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(bx, by, 4.3, 3.9, 0, 0, Math.PI * 2);
  ctx.clip();
  curve(ctx, bx - 2.6, by - 1.2, bx, by - 3.0, bx + 2.4, by - 1.6, pal.hair.sheen, 0.9);
  curve(ctx, bx - 3.0, by + 1.0, bx - 0.4, by - 0.6, bx + 2.6, by + 1.6, pal.hair.shade, 0.42);
  ctx.restore();
  if (when === 'after') paintEllipse(ctx, bx, by + 2.6, 2.7, 0.9, tieTone(pal, d), LW, 0.2);
}

function braid(ctx: CuteCtx, pal: CutePalette, d: AppearanceDescriptor, x0: number, y0: number, x1: number, y1: number, sway: number): void {
  const n = 5;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const x = x0 + (x1 - x0) * t + sway * t * t;
    const y = y0 + (y1 - y0) * t;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(i % 2 === 0 ? 0.42 : -0.42);
    paintEllipse(ctx, 0, 0, 1.75, 1.95, pal.hair, LW * 0.9, 0.18);
    ctx.restore();
  }
  const tx = x1 + sway;
  paintEllipse(ctx, tx, y1 + 1.6, 1.35, 0.7, tieTone(pal, d), LW * 0.9, 0.2);
  ctx.beginPath();
  ctx.moveTo(tx - 1.2, y1 + 2.2);
  ctx.quadraticCurveTo(tx, y1 + 4.6, tx + 1.2, y1 + 2.2);
  ctx.closePath();
  ctx.fillStyle = pal.hair.fill;
  ctx.fill();
  ctx.lineWidth = LW * 0.9;
  ctx.strokeStyle = pal.hair.line;
  ctx.stroke();
}

function drawBraids(ctx: CuteCtx, pal: CutePalette, d: AppearanceDescriptor, pose: CutePose): void {
  const s = pose.hairSway;
  if (pose.view === 'front') {
    braid(ctx, pal, d, -10.0, 4.2, -8.6, 15.4, s);
    braid(ctx, pal, d, 10.0, 4.2, 8.6, 15.4, s);
  } else if (pose.view === 'back') {
    braid(ctx, pal, d, -3.8, 7.2, -3.4, 17.4, s);
    braid(ctx, pal, d, 3.8, 7.2, 3.4, 17.4, s);
  } else {
    braid(ctx, pal, d, 5.6, 5.6, 6.4, 16.0, s);
  }
}

/** Widest half-extent of a style's silhouette (front), used by portraits and headwear. */
export function hairHalfWidth(style: HairStyle): number {
  switch (style) {
    case 'afro':
      return 16.4;
    case 'curly':
      return 15.0;
    case 'bob':
    case 'wavy':
      return 13.6;
    case 'long':
      return 12.8;
    default:
      return 11.8;
  }
}

/** Top of the hair dome (head-local y) at the crown — where hats, bands and bows sit. Spikes / buns are ignored. */
export function hairTop(style: HairStyle): number {
  switch (style) {
    case 'afro':
      return -15.9;
    case 'curly':
      return -13.4;
    case 'spiky':
      return -11.8;
    case 'bob':
      return -11.5;
    case 'wavy':
      return -11.4;
    case 'long':
      return -11.2;
    case 'short':
      return -11.0;
    case 'braids':
      return -10.8;
    case 'ponytail':
    case 'bun':
      return -10.7;
    case 'buzz':
      return -10.1;
    default:
      return -9.6;
  }
}

/** Highest visible point of the hair including spikes and buns (portrait framing). */
export function hairExtentTop(style: HairStyle): number {
  if (style === 'spiky') return -15.6;
  if (style === 'bun') return -16.4;
  return hairTop(style) - 0.4;
}

/** Half-width of the hair at ear height (headphone cups sit here). */
export function hairEarWidth(style: HairStyle): number {
  switch (style) {
    case 'afro':
      return 14.6;
    case 'curly':
      return 13.8;
    case 'bob':
    case 'wavy':
      return 12.6;
    case 'long':
      return 12.4;
    case 'spiky':
      return 11.6;
    case 'short':
      return 11.3;
    case 'buzz':
    case 'bald':
      return 10.6;
    default:
      return 11.0;
  }
}
