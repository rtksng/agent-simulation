import { z } from 'zod';
import { MapBuilder, Rng } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, normalizeText, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 5 — Puzzle Temple. Four pedestals (north, east, south, west) each need a different crystal.
 * A seeded generator picks the hidden arrangement and keeps adding true clues until exactly one of the 24
 * permutations survives (brute force). The clues are split between the east and west wing tablets (neither is enough
 * on its own) and a hidden tablet behind a stone block that only moves once BOTH teammates have pushed it. The
 * combination lock answers Mastermind-style (how many crystals stand on their true pedestal) for at most five team
 * attempts. Everything is deterministic for a given seed.
 */

export const C5_COLOURS = ['ruby', 'sapphire', 'emerald', 'amber'] as const;
export type C5Colour = (typeof C5_COLOURS)[number];
export const C5_POSITIONS = ['north', 'east', 'south', 'west'] as const;
export type C5Position = (typeof C5_POSITIONS)[number];
export type C5Layout = Record<C5Position, C5Colour>;

const FLAME_STONES = ['ruby', 'amber'] as const;
const TIDE_STONES = ['sapphire', 'emerald'] as const;
const MAX_ATTEMPTS = 5;

export type C5Clue =
  | { kind: 'not_at'; colour: C5Colour; position: C5Position }
  | { kind: 'at'; colour: C5Colour; position: C5Position }
  | { kind: 'clockwise_of'; colour: C5Colour; other: C5Colour }
  | { kind: 'opposite'; colour: C5Colour; other: C5Colour }
  | { kind: 'adjacent'; colour: C5Colour; other: C5Colour }
  | { kind: 'axis'; colour: C5Colour; axis: 'north-south' | 'east-west' }
  | { kind: 'pair'; group: 'flame' | 'tide'; relation: 'opposite' | 'adjacent' };

export interface C5Puzzle {
  solution: C5Layout;
  /** Clues carved on the east wing tablet. */
  east: C5Clue[];
  /** Clues carved on the west wing tablet. */
  west: C5Clue[];
  /** The decisive clue behind the stone block: east + west + hidden leave exactly one layout. */
  hidden: C5Clue;
  /** Extra true hint on the moon panel (never decisive on top of both wing tablets). */
  moonHint: C5Clue | null;
}

// ───────────────────────── Puzzle logic ─────────────────────────

function slot(layout: C5Layout, colour: C5Colour): number {
  return C5_POSITIONS.findIndex((p) => layout[p] === colour);
}

/** Does the clue hold for this arrangement? Clockwise runs north → east → south → west → north. */
export function clueHolds(clue: C5Clue, layout: C5Layout): boolean {
  switch (clue.kind) {
    case 'not_at':
      return layout[clue.position] !== clue.colour;
    case 'at':
      return layout[clue.position] === clue.colour;
    case 'clockwise_of':
      return slot(layout, clue.colour) === (slot(layout, clue.other) + 1) % 4;
    case 'opposite':
      return (slot(layout, clue.colour) + 2) % 4 === slot(layout, clue.other);
    case 'adjacent': {
      const d = Math.abs(slot(layout, clue.colour) - slot(layout, clue.other));
      return d === 1 || d === 3;
    }
    case 'axis':
      return slot(layout, clue.colour) % 2 === (clue.axis === 'north-south' ? 0 : 1);
    case 'pair': {
      const [a, b] = clue.group === 'flame' ? FLAME_STONES : TIDE_STONES;
      const facing = (slot(layout, a) + 2) % 4 === slot(layout, b);
      return clue.relation === 'opposite' ? facing : !facing;
    }
    default:
      return false;
  }
}

export function clueText(clue: C5Clue): string {
  switch (clue.kind) {
    case 'not_at':
      return `The ${clue.colour} crystal does not rest on the ${clue.position} pedestal.`;
    case 'at':
      return `The ${clue.colour} crystal rests on the ${clue.position} pedestal.`;
    case 'clockwise_of':
      return `The ${clue.colour} crystal sits directly clockwise of the ${clue.other} crystal.`;
    case 'opposite':
      return `The ${clue.colour} and ${clue.other} crystals face each other across the chamber.`;
    case 'adjacent':
      return `The ${clue.colour} and ${clue.other} crystals stand on neighbouring pedestals.`;
    case 'axis':
      return `The ${clue.colour} crystal lies on the ${clue.axis} axis.`;
    case 'pair':
      return `The two ${clue.group}-stones ${clue.relation === 'opposite' ? 'face each other across the chamber' : 'stand on neighbouring pedestals'}.`;
    default:
      return '';
  }
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  const out: T[][] = [];
  items.forEach((item, i) => {
    for (const rest of permutations([...items.slice(0, i), ...items.slice(i + 1)])) out.push([item, ...rest]);
  });
  return out;
}

function toLayout(order: readonly C5Colour[]): C5Layout {
  return { north: order[0]!, east: order[1]!, south: order[2]!, west: order[3]! };
}

/** All 24 arrangements of four different crystals. */
export const C5_LAYOUTS: readonly C5Layout[] = permutations(C5_COLOURS).map(toLayout);

export function layoutsMatching(clues: readonly C5Clue[]): C5Layout[] {
  return C5_LAYOUTS.filter((l) => clues.every((c) => clueHolds(c, l)));
}

/** Number of crystals on their true pedestal (the lock's feedback). */
export function correctCount(guess: C5Layout, solution: C5Layout): number {
  return C5_POSITIONS.filter((p) => guess[p] === solution[p]).length;
}

export function layoutLabel(l: Partial<Record<C5Position, string>>): string {
  return C5_POSITIONS.map((p) => `${p} ${l[p] ?? '?'}`).join(', ');
}

/** Every clue (except the blunt "rests on" form) that is true for the solution. */
function trueClues(solution: C5Layout): C5Clue[] {
  const out: C5Clue[] = [];
  for (const colour of C5_COLOURS)
    for (const position of C5_POSITIONS) if (solution[position] !== colour) out.push({ kind: 'not_at', colour, position });
  for (const colour of C5_COLOURS)
    for (const other of C5_COLOURS) {
      if (colour === other) continue;
      const cw: C5Clue = { kind: 'clockwise_of', colour, other };
      if (clueHolds(cw, solution)) out.push(cw);
      if (colour < other) {
        const opp: C5Clue = { kind: 'opposite', colour, other };
        if (clueHolds(opp, solution)) out.push(opp);
        const adj: C5Clue = { kind: 'adjacent', colour, other };
        if (clueHolds(adj, solution)) out.push(adj);
      }
    }
  for (const colour of C5_COLOURS) out.push({ kind: 'axis', colour, axis: slot(solution, colour) % 2 === 0 ? 'north-south' : 'east-west' });
  for (const group of ['flame', 'tide'] as const)
    for (const relation of ['opposite', 'adjacent'] as const) {
      const pair: C5Clue = { kind: 'pair', group, relation };
      if (clueHolds(pair, solution)) out.push(pair);
    }
  return out;
}

const sameClue = (a: C5Clue, b: C5Clue) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Seeded puzzle generator. Clues (all true for the hidden solution) are added from a shuffled pool only when they
 * strictly reduce the surviving layouts, until 2–4 layouts remain; one more clue that leaves exactly one layout goes
 * behind the stone block. The wing tablets alternate clues and must each leave ≥ 4 layouts on their own.
 */
export function generatePuzzle(seed: number): C5Puzzle {
  const rng = new Rng(seed).fork('c05-puzzle');
  for (let attempt = 0; attempt < 80; attempt++) {
    const solution = toLayout(rng.shuffle(C5_COLOURS));
    const pool = rng.shuffle(trueClues(solution));
    const chosen: C5Clue[] = [];
    let remaining = C5_LAYOUTS.length;
    for (const clue of pool) {
      if (clue.kind === 'not_at' && chosen.filter((c) => c.kind === 'not_at').length >= 2) continue;
      const next = layoutsMatching([...chosen, clue]).length;
      if (next < remaining && next >= 2) {
        chosen.push(clue);
        remaining = next;
      }
      if (chosen.length >= 4 && remaining <= 3) break;
    }
    if (chosen.length < 4 || remaining > 4) continue;
    const unused = pool.filter((c) => !chosen.some((x) => sameClue(x, c)));
    const hidden = unused.find((c) => layoutsMatching([...chosen, c]).length === 1);
    if (!hidden) continue;
    const east = chosen.filter((_, i) => i % 2 === 0);
    const west = chosen.filter((_, i) => i % 2 === 1);
    if (layoutsMatching(east).length < 4 || layoutsMatching(west).length < 4) continue;
    const spare = unused.filter((c) => !sameClue(c, hidden));
    const moonHint =
      spare.find((c) => {
        const n = layoutsMatching([...chosen, c]).length;
        return n >= 2 && n < remaining;
      }) ??
      spare.find((c) => layoutsMatching([...chosen, c]).length === remaining) ??
      null;
    return { solution, east, west, hidden, moonHint };
  }
  // Fallback (practically unreachable): greedy clues until unique; the decisive clue goes behind the block.
  const solution = toLayout(rng.shuffle(C5_COLOURS));
  const clues: C5Clue[] = [];
  for (const clue of trueClues(solution)) {
    if (layoutsMatching([...clues, clue]).length < layoutsMatching(clues).length) clues.push(clue);
    if (layoutsMatching(clues).length === 1) break;
  }
  const hidden = clues.pop()!;
  return { solution, east: clues.filter((_, i) => i % 2 === 0), west: clues.filter((_, i) => i % 2 === 1), hidden, moonHint: null };
}

// ───────────────────────── State & objects ─────────────────────────

interface C5State {
  puzzle: C5Puzzle;
  /** Agent ids per readable object, one entry per read (duplicates are re-reads). */
  reads: Record<string, string[]>;
  block: { pushers: string[]; pushes: number; moved: boolean };
  attempts: Array<{ by: string; guess: C5Layout; correct: number }>;
  doorOpen: boolean;
  slate: Array<{ by: string; text: string }>;
}

const READABLE_IDS = ['tablet_east', 'tablet_west', 'tablet_hidden', 'symbol_panel_sun', 'symbol_panel_moon'] as const;
const TABLET_IDS = ['tablet_east', 'tablet_west', 'tablet_hidden'] as const;

function markRead(s: C5State, objectId: string, agentId: string): void {
  (s.reads[objectId] ??= []).push(agentId);
}

function readersOf(s: C5State, objectId: string): Set<string> {
  return new Set(s.reads[objectId] ?? []);
}

function wingTablet(wing: 'east' | 'west'): ObjectDef<C5State> {
  const id = `tablet_${wing}`;
  const Wing = wing === 'east' ? 'East' : 'West';
  return {
    id,
    name: `${Wing} wing tablet`,
    description: `A weathered stele in the ${wing} wing, carved with clues about the crystals.`,
    publicState: (s) => ({ readers: readersOf(s, id).size }),
    actions: [
      {
        name: 'read',
        description: 'Read the carved clues (private to you until you share them)',
        args: [],
        execute: (ctx) => {
          const clues = ctx.state.puzzle[wing];
          markRead(ctx.state, id, ctx.agentId);
          return {
            ok: true,
            result: `The ${wing} wing tablet reads:\n${clues.map((c, i) => `${i + 1}. ${clueText(c)}`).join('\n')}`,
            summary: `read the ${wing} wing tablet`,
            learned: [{ key: `tablet.${wing}`, text: `${Wing} tablet: ${clues.map(clueText).join(' ')}` }],
            activity: 'reading',
            durationMs: 5000,
          };
        },
      },
    ],
  };
}

const hiddenTablet: ObjectDef<C5State> = {
  id: 'tablet_hidden',
  name: 'Hidden tablet',
  description: 'A small tablet in a niche of the south wall, sealed behind the stone block until the block is moved.',
  publicState: (s) => ({ revealed: s.block.moved, readers: readersOf(s, 'tablet_hidden').size }),
  actions: [
    {
      name: 'read',
      description: 'Read the hidden tablet (only once the stone block has been moved)',
      args: [],
      precondition: (ctx) => (ctx.state.block.moved ? null : 'The niche is still sealed behind the stone block. Both of you must push the block first.'),
      execute: (ctx) => {
        const clue = ctx.state.puzzle.hidden;
        markRead(ctx.state, 'tablet_hidden', ctx.agentId);
        return {
          ok: true,
          result: `The hidden tablet reads:\n1. ${clueText(clue)}`,
          summary: 'read the hidden tablet',
          learned: [{ key: 'tablet.hidden', text: `Hidden tablet: ${clueText(clue)}` }],
          activity: 'reading',
          durationMs: 4000,
        };
      },
    },
  ],
};

const SUN_PANEL_TEXT =
  'Glyph legend: a flame marks the flame-stones (ruby and amber); a wave marks the tide-stones (sapphire and emerald). ' +
  'The sun walks north → east → south → west and back to north; "directly clockwise of X" means the next pedestal after X on that walk. ' +
  'Hint: if the lock glows 0, every crystal in that try stood on a wrong pedestal.';

function moonPanelText(p: C5Puzzle): string {
  const hint = p.moonHint ? `Beneath the crescent is carved: "${clueText(p.moonHint)}"` : 'The crescent beneath is worn smooth; no hint survives.';
  return `Glyph legend: a long bar marks an axis. The north-south axis joins the north and south pedestals, the east-west axis joins east and west; pedestals on one axis face each other, every other pair are neighbours. ${hint}`;
}

function symbolPanel(which: 'sun' | 'moon'): ObjectDef<C5State> {
  const id = `symbol_panel_${which}`;
  return {
    id,
    name: which === 'sun' ? 'Sun panel' : 'Moon panel',
    description: which === 'sun' ? 'A carved panel of sun, flame and wave glyphs in the west wing.' : 'A carved panel of moon and axis glyphs in the east wing.',
    publicState: (s) => ({ inspected: readersOf(s, id).size }),
    actions: [
      {
        name: 'inspect',
        description: 'Study the glyphs (a legend and a hint)',
        args: [],
        execute: (ctx) => {
          markRead(ctx.state, id, ctx.agentId);
          const text = which === 'sun' ? SUN_PANEL_TEXT : moonPanelText(ctx.state.puzzle);
          return {
            ok: true,
            result: text,
            summary: `studied the ${which} panel`,
            learned: [{ key: `panel.${which}`, text: `${which === 'sun' ? 'Sun' : 'Moon'} panel: ${text}` }],
            activity: 'reading',
            durationMs: 4000,
          };
        },
      },
    ],
  };
}

const stoneBlock: ObjectDef<C5State> = {
  id: 'stone_block',
  name: 'Stone block',
  description: 'A massive sandstone block in front of the south niche. One person cannot move it.',
  publicState: (s) => ({ moved: s.block.moved, pushedBy: s.block.pushers.length }),
  actions: [
    {
      name: 'push',
      description: 'Put your shoulder to the block (it slides only once both teammates have pushed)',
      args: [],
      precondition: (ctx) => (ctx.state.block.moved ? 'The block has already been slid aside; the niche is open.' : null),
      execute: (ctx) => {
        const b = ctx.state.block;
        b.pushes++;
        const firstPush = !b.pushers.includes(ctx.agentId);
        if (firstPush) b.pushers.push(ctx.agentId);
        if (b.pushers.length >= 2) {
          b.moved = true;
          return {
            ok: true,
            result: 'With both of you pushing, the block grinds aside and uncovers a niche in the south wall: tablet_hidden can now be read.',
            summary: 'slid the stone block aside together — a hidden tablet is revealed',
            activity: 'working',
            durationMs: 6000,
          };
        }
        return {
          ok: true,
          result: firstPush
            ? 'The block shifts a finger’s width, then settles back. It is far too heavy for one person — your teammate must push too.'
            : 'You push again, alone. The block will not move until your teammate pushes as well.',
          summary: 'pushed the stone block (it needs both teammates)',
          activity: 'working',
          durationMs: 4000,
        };
      },
    },
  ],
};

const combinationLock: ObjectDef<C5State> = {
  id: 'combination_lock',
  name: 'Combination lock',
  description: 'The crystal altar on the dais: set one crystal per pedestal and it glows once per correctly placed crystal.',
  publicState: (s) => ({
    attemptsUsed: s.attempts.length,
    attemptsLeft: MAX_ATTEMPTS - s.attempts.length,
    history: s.attempts.map((a) => `${layoutLabel(a.guess)} → ${a.correct}/4 glow`),
    doorOpen: s.doorOpen,
  }),
  actions: [
    {
      name: 'try',
      description: 'Try a full arrangement of four different crystals; reports how many stand on their true pedestal (max 5 team attempts)',
      args: C5_POSITIONS.map((p) => ({ name: p, type: 'enum' as const, options: C5_COLOURS, description: `Crystal for the ${p} pedestal`, required: true })),
      maxUses: MAX_ATTEMPTS,
      resource: 'attempts',
      precondition: (ctx, args) => {
        if (ctx.state.doorOpen) return 'The door is already open — the lock no longer turns.';
        if (new Set(C5_POSITIONS.map((p) => args[p])).size !== 4) return 'Each crystal can stand on only one pedestal: use four different colours.';
        return null;
      },
      execute: (ctx, args) => {
        const guess = { north: args.north, east: args.east, south: args.south, west: args.west } as C5Layout;
        const correct = correctCount(guess, ctx.state.puzzle.solution);
        ctx.state.attempts.push({ by: ctx.agentId, guess, correct });
        const n = ctx.state.attempts.length;
        if (correct === 4) {
          ctx.state.doorOpen = true;
          return {
            ok: true,
            result: `All four crystals blaze turquoise and the sealed door grinds open! (${layoutLabel(guess)}; attempt ${n})`,
            summary: `opened the sealed door on attempt ${n}`,
            activity: 'working',
            durationMs: 6000,
          };
        }
        return {
          ok: true,
          result: `The lock hums: ${correct} of 4 crystals glow — that many stand on their true pedestals (the lock never says which). Attempts left: ${MAX_ATTEMPTS - n}.`,
          summary: `tried the lock (${correct}/4 crystals glow)`,
          insight: true,
          activity: 'working',
          durationMs: 5000,
        };
      },
    },
  ],
};

const sealedDoor: ObjectDef<C5State> = {
  id: 'sealed_door',
  name: 'Sealed door',
  description: 'A carved stone door in the north wall, linked to the combination lock.',
  publicState: (s) => ({ open: s.doorOpen }),
  actions: [
    {
      name: 'inspect',
      description: 'Examine the door',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.doorOpen
          ? 'The door stands open and cool air flows in from the passage beyond. Record your solution and reasoning at the scribe_lectern.'
          : 'Four empty sockets ring the door, one for each pedestal direction. It opens only when the combination lock is set correctly.',
        activity: 'interacting',
        durationMs: 2000,
      }),
    },
  ],
};

const clueSlate: ObjectDef<C5State> = {
  id: 'clue_slate',
  name: 'Clue slate',
  description: 'A shared chalk slate for copying clues so both teammates can see them.',
  publicState: (s) => ({ lines: s.slate.map((l) => l.text) }),
  actions: [
    {
      name: 'write',
      description: 'Chalk one line on the slate (≤ 200 characters, visible to both of you)',
      args: [{ name: 'text', type: 'string', description: 'What to write', required: true }],
      precondition: (ctx) => (ctx.state.slate.length >= 16 ? 'The slate is full.' : null),
      execute: (ctx, args) => {
        ctx.state.slate.push({ by: ctx.agentId, text: (args.text ?? '').trim().slice(0, 200) });
        return { ok: true, result: `Written as line ${ctx.state.slate.length} of the clue slate.`, summary: 'chalked a line on the clue slate', activity: 'writing', durationMs: 3000 };
      },
    },
    {
      name: 'read',
      description: 'Read everything on the slate',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.slate.length ? ctx.state.slate.map((l, i) => `${i + 1}. ${l.text}`).join('\n') : 'The slate is blank.',
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

const scribeLectern: ObjectDef<C5State> = {
  id: 'scribe_lectern',
  name: "Scribe's lectern",
  description: 'Holds the team record of the solution and reasoning (set_field / view).',
  publicState: (s) => ({ doorOpen: s.doorOpen, attemptsUsed: s.attempts.length }),
  actions: [
    {
      name: 'review_attempts',
      description: 'List every lock attempt with its glow count',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.attempts.length
          ? ctx.state.attempts.map((a, i) => `${i + 1}. ${layoutLabel(a.guess)} → ${a.correct}/4 glow`).join('\n')
          : 'No lock attempts yet.',
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

// ───────────────────────── Environment ─────────────────────────

const W = 30;
const H = 20;

const tiles = (() => {
  const b = new MapBuilder(W, H, '#');
  b.room(0, 0, W, H, ':', '#'); // sandstone floor, outer walls
  b.rect(1, 1, 8, 18, 's'); // west wing: swept sand
  b.rect(21, 1, 8, 18, 'g'); // east wing: gravel
  b.vline(9, 1, 18, '#');
  b.vline(20, 1, 18, '#');
  for (const y of [5, 6, 13, 14]) {
    b.set(9, y, ':');
    b.set(20, y, ':');
  }
  b.rect(14, 1, 3, 6, 'c'); // processional carpet to the sealed door
  b.rect(12, 7, 7, 5, '_'); // polished crystal dais
  b.rect(2, 15, 3, 3, '~'); // west reflecting pool
  b.rect(25, 15, 3, 3, '~'); // east reflecting pool
  return b.rows();
})();

const SANDSTONE = '#d8c08a';

// ───────────────────────── Artifact & scoring ─────────────────────────

const Colour = z.enum(C5_COLOURS);
const Solution = z.object({
  solution: z.object({ north: Colour, east: Colour, south: Colour, west: Colour }),
  reasoning: z.string().min(10),
});

const GROUNDING_TERMS = ['clockwise', 'opposite', 'face each other', 'facing', 'neighbour', 'neighbor', 'adjacent', 'axis', 'not on', 'not rest', 'tablet', 'clue', 'glow', 'flame', 'tide'];
const ATTEMPT_SCORES = [100, 100, 85, 70, 55, 40];

function readLayout(value: unknown): Partial<Record<C5Position, string>> {
  let v: unknown = value;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return {};
    }
  }
  if (!v || typeof v !== 'object') return {};
  const out: Partial<Record<C5Position, string>> = {};
  for (const p of C5_POSITIONS) {
    const c = (v as Record<string, unknown>)[p];
    if (typeof c === 'string') out[p] = c.trim().toLowerCase();
  }
  return out;
}

function isLayout(l: Partial<Record<C5Position, string>>): l is C5Layout {
  return C5_POSITIONS.every((p) => (C5_COLOURS as readonly string[]).includes(l[p] ?? '')) && new Set(C5_POSITIONS.map((p) => l[p])).size === 4;
}

/** Layouts consistent with the given clues and with every lock feedback so far. */
function consistentLayouts(clues: readonly C5Clue[], attempts: C5State['attempts']): C5Layout[] {
  return layoutsMatching(clues).filter((l) => attempts.every((a) => correctCount(l, a.guess) === a.correct));
}

function mockArtifact(s: C5State): Record<string, string> {
  const openIdx = s.attempts.findIndex((a) => a.correct === 4);
  const usedHidden = (s.reads.tablet_hidden ?? []).length > 0;
  const known = [...s.puzzle.east, ...s.puzzle.west, ...(usedHidden ? [s.puzzle.hidden] : [])];
  const fromWings = layoutsMatching([...s.puzzle.east, ...s.puzzle.west]).length;
  const layout = openIdx >= 0 ? s.attempts[openIdx]!.guess : consistentLayouts(known, s.attempts)[0] ?? C5_LAYOUTS[0]!;
  const pooled = `We pooled the east tablet (${s.puzzle.east.length} clues) and the west tablet (${s.puzzle.west.length} clues)${usedHidden ? ', then pushed the stone block together and read the hidden tablet' : ''}.`;
  const deduction = usedHidden ? 'Only one arrangement satisfies every clue' : `The wing clues left ${fromWings} arrangements, so we used the lock's glow counts to rule out the others`;
  const confirmed = openIdx >= 0 ? `The lock confirmed it on attempt ${openIdx + 1}.` : 'The lock has not confirmed it yet.';
  const reasoning = `${pooled} ${deduction}: north ${layout.north}, east ${layout.east}, south ${layout.south}, west ${layout.west}. ${confirmed}`;
  return { solution: JSON.stringify(layout), reasoning };
}

export const puzzleTemple = defineChallenge<C5State>({
  meta: {
    number: 5,
    id: 'c05-puzzle-temple',
    title: 'Puzzle Temple',
    tagline: 'Solve an ancient logic puzzle',
    task: 'Gather the clues scattered across the temple, deduce which crystal belongs on each pedestal and open the sealed door.',
    theme: 'temple',
  },
  environment: {
    id: 'c05-puzzle-temple',
    name: 'Puzzle Temple',
    theme: 'temple',
    width: W,
    height: H,
    tiles,
    legend: LEGEND,
    zones: [
      { id: 'central_hall', label: 'Central hall', rect: { x: 10, y: 1, w: 10, h: 18 }, kind: 'location' },
      { id: 'sealed_door', label: 'Sealed door', rect: { x: 12, y: 1, w: 7, h: 3 }, kind: 'location' },
      { id: 'crystal_dais', label: 'Crystal dais', rect: { x: 12, y: 7, w: 7, h: 5 }, kind: 'location' },
      { id: 'block_niche', label: 'Stone block niche', rect: { x: 12, y: 15, w: 7, h: 4 }, kind: 'location' },
      { id: 'west_wing', label: 'West wing', rect: { x: 1, y: 1, w: 8, h: 18 }, kind: 'location' },
      { id: 'east_wing', label: 'East wing', rect: { x: 21, y: 1, w: 8, h: 18 }, kind: 'location' },
    ],
    props: [
      // Interactive objects
      { id: 'sealed_door', kind: 'sealed_door', x: 14, y: 0, w: 3, h: 1, blocking: true, objectId: 'sealed_door', label: 'Sealed door', animation: 'glow', tint: '#3a3f8f' },
      { id: 'combination_lock', kind: 'lock', x: 15, y: 9, w: 1, h: 1, blocking: true, objectId: 'combination_lock', label: 'Combination lock', animation: 'glow', tint: '#40e0d0' },
      { id: 'tablet_west', kind: 'tablet', x: 4, y: 8, w: 1, h: 1, blocking: true, objectId: 'tablet_west', label: 'West tablet', tint: SANDSTONE },
      { id: 'tablet_east', kind: 'tablet', x: 25, y: 8, w: 1, h: 1, blocking: true, objectId: 'tablet_east', label: 'East tablet', tint: SANDSTONE },
      { id: 'tablet_hidden', kind: 'tablet', x: 15, y: 19, w: 1, h: 1, blocking: true, objectId: 'tablet_hidden', label: 'Hidden niche', tint: '#8a7a5a' },
      { id: 'symbol_panel_sun', kind: 'symbol_panel', x: 4, y: 0, w: 1, h: 1, blocking: true, objectId: 'symbol_panel_sun', label: 'Sun panel', animation: 'glow', tint: '#e0a030' },
      { id: 'symbol_panel_moon', kind: 'symbol_panel', x: 25, y: 0, w: 1, h: 1, blocking: true, objectId: 'symbol_panel_moon', label: 'Moon panel', animation: 'glow', tint: '#7fa8e0' },
      { id: 'stone_block', kind: 'stone_block', x: 15, y: 17, w: 1, h: 1, blocking: true, objectId: 'stone_block', label: 'Stone block', tint: SANDSTONE },
      { id: 'clue_slate', kind: 'chalkboard', x: 18, y: 3, w: 2, h: 1, blocking: true, objectId: 'clue_slate', label: 'Clue slate' },
      { id: 'scribe_lectern', kind: 'podium', x: 11, y: 3, w: 1, h: 1, blocking: true, objectId: 'scribe_lectern', label: "Scribe's lectern" },
      // Pedestals around the lock
      { id: 'pedestal_north', kind: 'pedestal', x: 15, y: 7, w: 1, h: 1, blocking: true, label: 'North pedestal', animation: 'glow', tint: SANDSTONE },
      { id: 'pedestal_east', kind: 'pedestal', x: 17, y: 9, w: 1, h: 1, blocking: true, label: 'East pedestal', animation: 'glow', tint: SANDSTONE },
      { id: 'pedestal_south', kind: 'pedestal', x: 15, y: 11, w: 1, h: 1, blocking: true, label: 'South pedestal', animation: 'glow', tint: SANDSTONE },
      { id: 'pedestal_west', kind: 'pedestal', x: 13, y: 9, w: 1, h: 1, blocking: true, label: 'West pedestal', animation: 'glow', tint: SANDSTONE },
      // Decoration
      { id: 'guardian_west', kind: 'statue', x: 10, y: 1, w: 1, h: 1, blocking: true, label: 'Guardian statue' },
      { id: 'guardian_east', kind: 'statue', x: 19, y: 1, w: 1, h: 1, blocking: true, label: 'Guardian statue' },
      { id: 'brazier_west', kind: 'lamp', x: 12, y: 1, w: 1, h: 1, blocking: true, animation: 'flicker', tint: '#ff9a3c' },
      { id: 'brazier_east', kind: 'lamp', x: 17, y: 1, w: 1, h: 1, blocking: true, animation: 'flicker', tint: '#ff9a3c' },
      { id: 'vines_west', kind: 'tall_plant', x: 1, y: 1, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'vines_east', kind: 'tall_plant', x: 28, y: 1, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'crystal_cluster_west', kind: 'crystal', x: 7, y: 17, w: 1, h: 1, blocking: true, animation: 'glow', tint: '#c2334d' },
      { id: 'crystal_cluster_east', kind: 'crystal', x: 22, y: 17, w: 1, h: 1, blocking: true, animation: 'glow', tint: '#2f5fbf' },
      { id: 'torch_west', kind: 'lamp', x: 1, y: 12, w: 1, h: 1, blocking: true, animation: 'flicker', tint: '#ff9a3c' },
      { id: 'torch_east', kind: 'lamp', x: 28, y: 12, w: 1, h: 1, blocking: true, animation: 'flicker', tint: '#ff9a3c' },
    ],
    spawnPoints: [
      { x: 14, y: 13 },
      { x: 16, y: 13 },
    ],
    ambience: { particles: 'sparkles', lighting: 'dim' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 5 — PUZZLE TEMPLE',
    'Four pedestals — north, east, south and west — must each receive a different crystal: ruby, sapphire, emerald or',
    'amber. Exactly one arrangement opens the sealed door. The clues are carved on tablets spread across the chamber and',
    'no single tablet is enough: read, share and reason together. Clockwise runs north → east → south → west → north.',
    '',
    'Objects:',
    '- tablet_west (west wing) / tablet_east (east wing): read() — that tablet\'s clues. What you read is private to you',
    '  until you share it (team message or clue_slate).',
    '- symbol_panel_sun (west wing) / symbol_panel_moon (east wing): inspect() — glyph legend (e.g. what flame-stones and',
    '  tide-stones are) and an extra hint.',
    '- stone_block (south of the dais): push() — too heavy for one person; it slides only once BOTH of you have pushed',
    '  it, revealing tablet_hidden.',
    '- tablet_hidden: read() — readable after the block has moved.',
    '- combination_lock (centre of the dais): try(north, east, south, west) — each argument is ruby, sapphire, emerald or',
    '  amber, all four different. At most 5 attempts for the whole team. The lock reports how many crystals stand on',
    '  their true pedestal (never which). The right arrangement opens the door.',
    '- sealed_door: inspect().',
    '- clue_slate: write(text) / read() — shared chalk slate (≤ 200 characters per line).',
    '- scribe_lectern: the shared deliverable — set_field(field, value) / view(); review_attempts() lists lock attempts.',
    '',
    'Deliverable (fields of scribe_lectern):',
    '- solution: JSON {"north":"<colour>","east":"<colour>","south":"<colour>","west":"<colour>"}',
    '- reasoning: how the clues and any lock feedback lead to the answer (≤ 150 words).',
    '',
    'Scoring rewards opening the door, a correct recorded solution, few lock attempts, attempts that respect earlier',
    'feedback and reasoning grounded in the clues. Finish with submit_artifact; your teammate confirms it.',
  ].join('\n'),
  createInitialState: (seed) => ({
    puzzle: generatePuzzle(seed),
    reads: {},
    block: { pushers: [], pushes: 0, moved: false },
    attempts: [],
    doorOpen: false,
    slate: [],
  }),
  objects: [
    wingTablet('west'),
    wingTablet('east'),
    hiddenTablet,
    symbolPanel('sun'),
    symbolPanel('moon'),
    stoneBlock,
    combinationLock,
    sealedDoor,
    clueSlate,
    scribeLectern,
  ],
  artifact: {
    draftObjectId: 'scribe_lectern',
    fields: [
      { name: 'solution', type: 'json', required: true, description: 'Crystal per pedestal: {"north":"…","east":"…","south":"…","west":"…"}' },
      { name: 'reasoning', type: 'string', required: true, description: 'How the clues lead to the solution (≤ 150 words)' },
    ],
    schema: Solution as unknown as z.ZodType<Record<string, unknown>>,
  },
  observe: (s, agentId) =>
    `Chamber: door ${s.doorOpen ? 'OPEN' : 'sealed'}; stone block ${
      s.block.moved ? 'slid aside (tablet_hidden revealed)' : `in place (pushed by ${s.block.pushers.length}/2${s.block.pushers.includes(agentId) ? ', including you' : ''})`
    }; lock attempts used ${s.attempts.length}/${MAX_ATTEMPTS}.`,
  progress: (s, draft) => {
    const read = (id: string) => (s.reads[id] ?? []).length > 0;
    const milestones: string[] = [];
    if (read('tablet_east') && read('tablet_west')) milestones.push('Both wing tablets read');
    if (s.block.moved) milestones.push('Stone block moved together');
    if (read('tablet_hidden')) milestones.push('Hidden tablet read');
    if (s.attempts.length) milestones.push('Lock attempted');
    if (s.doorOpen) milestones.push('Sealed door opened');
    if (draft.solution !== undefined) milestones.push('Solution recorded');
    const progress =
      (read('tablet_east') ? 0.12 : 0) +
      (read('tablet_west') ? 0.12 : 0) +
      (s.block.moved ? 0.08 : 0) +
      (read('tablet_hidden') ? 0.08 : 0) +
      (s.doorOpen ? 0.4 : 0) +
      (draft.solution !== undefined ? 0.1 : 0) +
      (typeof draft.reasoning === 'string' ? 0.1 : 0);
    return { progress: Math.min(1, progress), milestones };
  },
  validate: (s, artifact, ctx) => {
    const a = (artifact ?? {}) as { solution?: unknown; reasoning?: unknown };
    const recorded = readLayout(a.solution);
    const sol = s.puzzle.solution;
    const correctPositions = C5_POSITIONS.filter((p) => recorded[p] === sol[p]).length;
    const valid = isLayout(recorded);
    const reasoning = typeof a.reasoning === 'string' ? a.reasoning : '';
    const words = wordCount(reasoning);
    const norm = normalizeText(reasoning);
    const coloursNamed = C5_COLOURS.filter((c) => norm.includes(c)).length;
    const grounded = coloursNamed >= 3 && GROUNDING_TERMS.some((t) => norm.includes(t));
    const attempts = s.attempts.length;
    const openedOn = s.attempts.findIndex((x) => x.correct === 4) + 1;
    const wingClues = [...s.puzzle.east, ...s.puzzle.west];
    const first = s.attempts[0];
    const informedFirstTry = first !== undefined && wingClues.every((c) => clueHolds(c, first.guess));
    const feedbackRespected = s.attempts.every((att, i) => s.attempts.slice(0, i).every((prev) => correctCount(att.guess, prev.guess) === prev.correct));
    const repeated = new Set(s.attempts.map((x) => layoutLabel(x.guess))).size !== attempts;
    const eastReaders = readersOf(s, 'tablet_east');
    const westReaders = readersOf(s, 'tablet_west');
    const splitReading = [...eastReaders].some((e) => [...westReaders].some((w) => w !== e));
    const tabletReaders = new Set(TABLET_IDS.flatMap((id) => s.reads[id] ?? []));
    const bothReadTablets = ctx.members.every((m) => tabletReaders.has(m));
    const totalReads = READABLE_IDS.reduce((n, id) => n + (s.reads[id]?.length ?? 0), 0);
    const distinctTablets = TABLET_IDS.filter((id) => (s.reads[id] ?? []).length > 0).length;

    const checks = [
      check('door_opened', 'The sealed door was opened', 'taskCompletion', s.doorOpen, 5),
      check('solution_correct', `Recorded solution is correct (${correctPositions}/4 pedestals)`, 'taskCompletion', correctPositions === 4, 4),
      check('solution_valid', 'Recorded solution uses four different crystals', 'taskCompletion', valid, 1),
      check('few_attempts', `Door opened within two lock attempts (${attempts} used)`, 'solutionQuality', s.doorOpen && openedOn > 0 && openedOn <= 2, 2),
      check('informed_first_try', 'First lock attempt already satisfied every wing-tablet clue', 'solutionQuality', informedFirstTry, 2),
      check('reasoning_length', `Reasoning present and within 150 words (${words})`, 'solutionQuality', words >= 15 && words <= 150, 1),
      check('reasoning_grounded', 'Reasoning names the crystals and the clue relations', 'solutionQuality', grounded, 1),
      check('both_wings_read', 'Both wing tablets were read', 'collaboration', eastReaders.size > 0 && westReaders.size > 0, 1),
      check('reading_split', 'The wing tablets were read by different teammates and both read clues', 'collaboration', splitReading && bothReadTablets, 1),
      check('block_moved', 'Both teammates pushed the stone block together', 'collaboration', s.block.moved, 1),
      check('feedback_respected', 'Every lock attempt was consistent with earlier glow counts', 'adaptability', feedbackRespected, 2),
      check('no_repeats', 'No arrangement was tried twice', 'adaptability', !repeated, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    const attemptScore = s.doorOpen ? ATTEMPT_SCORES[Math.min(attempts, MAX_ATTEMPTS)]! : attempts > 0 ? 20 : 0;
    const readScore = efficiencyScore(Math.max(0, totalReads - READABLE_IDS.length), 10, 30);
    scores.resourceEfficiency = Math.round(0.4 * efficiencyScore(used, ctx.actionLimit * 2) + 0.4 * attemptScore + 0.2 * readScore);
    return {
      checks,
      scores,
      metrics: {
        doorOpen: s.doorOpen,
        attempts,
        openedOnAttempt: openedOn,
        correctPositions,
        blockMoved: s.block.moved,
        tabletsRead: distinctTablets,
        totalReads,
        clueCount: wingClues.length + 1,
        slateLines: s.slate.length,
      },
      summary: `Door ${s.doorOpen ? `opened on attempt ${openedOn}` : 'still sealed'}; recorded solution ${correctPositions}/4 correct; ${distinctTablets}/3 tablets read.`,
    };
  },
  rubric: rubric('c05-v1', {
    solutionQuality: {
      deterministicWeight: 0.7,
      subjective: [
        'The reasoning explains how the clues rule out the alternative arrangements',
        'The reasoning is concise and accurate (no invented clues)',
      ],
    },
    collaboration: {
      deterministicWeight: 0.5,
      subjective: ['Teammates exchanged the clues each of them read and coordinated the joint push of the stone block'],
    },
  }),
  mockPolicy: (ctx) => {
    const s = ctx.state;
    if (ctx.pendingArtifact)
      return ctx.pendingArtifact.by !== ctx.agentId ? mock.confirm(ctx.pendingArtifact.artifactId, 'The recorded arrangement opened the door.') : mock.wait('Waiting for my teammate to confirm.');
    const iRead = (id: string) => (s.reads[id] ?? []).includes(ctx.agentId);
    const anyRead = (id: string) => (s.reads[id] ?? []).length > 0;
    const pushedByMe = s.block.pushers.includes(ctx.agentId);

    if (ctx.isLeader) {
      if (ctx.step === 0)
        return mock.responsibilities(
          ctx.agentId,
          ['Read the east tablet', 'Push the block', 'Work the combination lock'],
          ctx.teammateId,
          ['Read the west tablet', 'Push the block', 'Inspect the moon panel', 'Copy clues to the slate'],
          'Split the wings so every clue gets read.',
        );
      if (!iRead('tablet_east')) return mock.interact('tablet_east', 'read', {}, 'Collect the east wing clues.');
      if (!s.block.moved && !pushedByMe) return mock.interact('stone_block', 'push', {}, 'The block only moves if both of us push.');
      if (s.doorOpen) return mock.submit(mockArtifact(s), 'The door is open; record the arrangement and why it works.');
      if (!s.block.moved)
        return iRead('symbol_panel_sun')
          ? mock.team('Stone block push kar diya — tum bhi push karo na, tab hidden tablet padh payenge.', 'The block needs both of us.')
          : mock.interact('symbol_panel_sun', 'inspect', {}, 'Learn the glyphs while the block waits for a second push.');
      // Mild seeded variance: sometimes the leader goes straight to the lock instead of reading the hidden tablet.
      if (!iRead('tablet_hidden') && s.attempts.length === 0 && ctx.rng.chance(0.75))
        return mock.interact('tablet_hidden', 'read', {}, 'Read the clue the block was hiding.');
      if (s.attempts.length < MAX_ATTEMPTS) {
        const known = [
          ...s.puzzle.east,
          ...(anyRead('tablet_west') ? s.puzzle.west : []),
          ...(anyRead('tablet_hidden') ? [s.puzzle.hidden] : []),
          ...(anyRead('symbol_panel_moon') && s.puzzle.moonHint ? [s.puzzle.moonHint] : []),
        ];
        const tried = new Set(s.attempts.map((x) => layoutLabel(x.guess)));
        const options = consistentLayouts(known, s.attempts);
        const guess = options.length ? ctx.rng.pick(options) : C5_LAYOUTS.find((l) => !tried.has(layoutLabel(l))) ?? C5_LAYOUTS[0]!;
        return mock.interact('combination_lock', 'try', guess, options.length === 1 ? 'Only one arrangement fits every clue.' : 'This arrangement fits every clue and glow count so far.');
      }
      return mock.submit(mockArtifact(s), 'Out of attempts; record our best deduction.');
    }

    if (!iRead('tablet_west')) return mock.interact('tablet_west', 'read', {}, 'Collect the west wing clues.');
    if (!s.block.moved && !pushedByMe) return mock.interact('stone_block', 'push', {}, 'Push the block together with my teammate.');
    if (ctx.step <= 2) return mock.team(`West tablet ke clues: ${s.puzzle.west.map(clueText).join(' ')}`.slice(0, 480), 'Share my clues.');
    if (!iRead('symbol_panel_moon')) return mock.interact('symbol_panel_moon', 'inspect', {}, 'The moon panel may hold an extra hint.');
    if (!s.slate.some((l) => l.by === ctx.agentId))
      return mock.interact('clue_slate', 'write', { text: `West: ${s.puzzle.west.map(clueText).join(' ')}`.slice(0, 200) }, 'Keep the clues visible for both of us.');
    return mock.wait('Waiting for the lock result.');
  },
});
