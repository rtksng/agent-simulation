import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, keywordCoverage, mock, normalizeText, parseJsonArray, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 7 — Invention Garage. Invent a useful product from five household items (plus tape and string).
 * Every item has parts with affordance properties. The assembly table joins parts of different items with a method
 * whose compatibility rules are deterministic (e.g. tape will not stick to rubber). The testing station checks a
 * claimed function against the properties and joins of the device (the largest connected assembly). Validation
 * re-runs those rules on the final assembly: permitted materials only, all five items used, every claimed function
 * passes, joins compatible.
 */

export const C7_ITEMS = ['umbrella', 'tin_can', 'rubber_bands', 'wooden_spoon', 'bicycle_wheel'] as const;
export type C7ItemId = (typeof C7_ITEMS)[number];
export const C7_METHODS = ['tape', 'string', 'slot', 'stretch'] as const;
export type C7Method = (typeof C7_METHODS)[number];

export type C7Property =
  | 'waterproof'
  | 'catches_wind'
  | 'sheet'
  | 'flexible'
  | 'frame'
  | 'rigid'
  | 'tie_point'
  | 'rod'
  | 'lever'
  | 'hook'
  | 'grip'
  | 'container'
  | 'resonates'
  | 'socket'
  | 'reflective'
  | 'sharp_edge'
  | 'disc'
  | 'elastic'
  | 'rubber'
  | 'scoop'
  | 'striker'
  | 'circular'
  | 'rotates'
  | 'rolls'
  | 'pivot';

export const C7_PART_IDS = [
  'umbrella.canopy',
  'umbrella.ribs',
  'umbrella.shaft',
  'umbrella.handle',
  'tin_can.body',
  'tin_can.lid',
  'rubber_bands.band',
  'wooden_spoon.bowl',
  'wooden_spoon.handle',
  'bicycle_wheel.rim',
  'bicycle_wheel.spokes',
  'bicycle_wheel.hub',
  'bicycle_wheel.tyre',
] as const;
export type C7PartId = (typeof C7_PART_IDS)[number];

export const C7_PARTS: Record<C7PartId, { label: string; properties: readonly C7Property[] }> = {
  'umbrella.canopy': { label: 'nylon canopy', properties: ['waterproof', 'catches_wind', 'sheet', 'flexible'] },
  'umbrella.ribs': { label: 'steel ribs', properties: ['frame', 'rigid', 'tie_point'] },
  'umbrella.shaft': { label: 'aluminium shaft', properties: ['rod', 'lever', 'rigid', 'tie_point'] },
  'umbrella.handle': { label: 'hooked handle', properties: ['hook', 'grip', 'tie_point'] },
  'tin_can.body': { label: 'can body', properties: ['container', 'resonates', 'socket', 'rigid'] },
  'tin_can.lid': { label: 'hinged lid', properties: ['reflective', 'sharp_edge', 'disc'] },
  'rubber_bands.band': { label: 'rubber band', properties: ['elastic', 'grip', 'rubber', 'tie_point'] },
  'wooden_spoon.bowl': { label: 'spoon bowl', properties: ['scoop', 'striker'] },
  'wooden_spoon.handle': { label: 'spoon handle', properties: ['rod', 'lever', 'rigid', 'tie_point'] },
  'bicycle_wheel.rim': { label: 'steel rim', properties: ['circular', 'rotates', 'rolls', 'rigid', 'tie_point'] },
  'bicycle_wheel.spokes': { label: 'spokes', properties: ['frame', 'resonates', 'tie_point'] },
  'bicycle_wheel.hub': { label: 'hub with axle hole', properties: ['pivot', 'rotates', 'socket'] },
  'bicycle_wheel.tyre': { label: 'worn tyre', properties: ['rolls', 'grip', 'rubber', 'flexible'] },
};

const ITEM_INFO: Record<C7ItemId, { name: string; description: string; hazard: string; words: readonly string[] }> = {
  umbrella: { name: 'Umbrella', description: 'An old black umbrella with one bent rib; it still opens.', hazard: 'The rib tips are pointed — cap or tape them.', words: ['umbrella', 'canopy'] },
  tin_can: { name: 'Tin can', description: 'An empty tin can, label peeled off, its lid still hinged to the rim.', hazard: 'The lid edge is sharp — tape it or keep fingers clear.', words: ['tin can', 'tin', 'can body', 'lid'] },
  rubber_bands: { name: 'Rubber bands', description: 'A bundle of a dozen thick rubber bands (they count as one item).', hazard: 'Stretched bands can snap back — keep them away from eyes.', words: ['rubber band', 'rubber bands', 'band', 'bands'] },
  wooden_spoon: { name: 'Wooden spoon', description: 'A long wooden cooking spoon, slightly scorched at the tip.', hazard: 'Rough wood can splinter — sand it before handling.', words: ['spoon'] },
  bicycle_wheel: { name: 'Bicycle wheel', description: 'A front bicycle wheel with a worn tyre; the hub still turns smoothly.', hazard: 'Turning spokes can pinch fingers — keep hands clear while it spins.', words: ['wheel', 'bicycle', 'bike', 'spoke', 'spokes', 'hub', 'rim'] },
};

const PROPERTY_NOTES: Partial<Record<C7Property, string>> = {
  socket: 'a rod can be slotted into it',
  rod: 'fits into a socket',
  tie_point: 'string can be tied around it',
  elastic: 'can be stretched around another part',
  rubber: 'tape will not stick to it',
  sharp_edge: 'cuts rubber bands (and fingers)',
  sheet: 'too floppy to hold a stretched band',
  resonates: 'rings when plucked or struck',
  rotates: 'turns around an axis',
};

const HAZARD_TERMS: Record<C7ItemId, readonly string[]> = {
  umbrella: ['rib', 'tip', 'point', 'poke'],
  tin_can: ['lid', 'edge', 'sharp', 'cut'],
  rubber_bands: ['snap', 'eye', 'goggle', 'recoil', 'whip', 'flick'],
  wooden_spoon: ['splinter', 'sand', 'rough'],
  bicycle_wheel: ['spoke', 'pinch', 'finger', 'spin', 'hand'],
};

const MAX_TESTS = 4;
const MAX_JOINS = 12;

export function itemOf(part: C7PartId): C7ItemId {
  return part.slice(0, part.indexOf('.')) as C7ItemId;
}

// ───────────────────────── Assembly rules ─────────────────────────

export interface C7Join {
  a: C7PartId;
  b: C7PartId;
  method: C7Method;
  by: string;
}

const props = (p: C7PartId) => C7_PARTS[p].properties;
const samePair = (j: { a: C7PartId; b: C7PartId }, a: string | undefined, b: string | undefined) => (j.a === a && j.b === b) || (j.a === b && j.b === a);

/** Why two parts cannot be joined with a method (null = compatible). */
export function joinProblem(a: C7PartId, b: C7PartId, method: C7Method): string | null {
  const pa = props(a);
  const pb = props(b);
  switch (method) {
    case 'tape':
      return pa.includes('rubber') || pb.includes('rubber') ? 'Tape will not stick to rubber — it peels straight off.' : null;
    case 'string':
      return pa.includes('tie_point') || pb.includes('tie_point') ? null : 'Neither part has anything to tie the string around.';
    case 'slot':
      return (pa.includes('socket') && pb.includes('rod')) || (pb.includes('socket') && pa.includes('rod'))
        ? null
        : 'Slotting needs a rod (umbrella shaft or spoon handle) pushed into a socket (wheel hub or can body).';
    case 'stretch': {
      const other = pa.includes('elastic') ? pb : pb.includes('elastic') ? pa : null;
      if (!other) return 'Stretching needs a rubber band stretched around the other part.';
      if (other.includes('sharp_edge')) return "The lid's sharp edge slices straight through the band.";
      if (other.includes('sheet')) return 'The band slides straight off the floppy canopy.';
      return null;
    }
    default:
      return 'Unknown joining method.';
  }
}

/** A socket holds one rod, and a rod sits in one socket. */
function slotConflict(joins: readonly C7Join[], a: C7PartId, b: C7PartId, method: C7Method): string | null {
  if (method !== 'slot') return null;
  for (const p of [a, b]) if (joins.some((j) => j.method === 'slot' && (j.a === p || j.b === p))) return `The ${C7_PARTS[p].label} is already used in a slot join.`;
  return null;
}

export interface C7Device {
  items: Set<C7ItemId>;
  parts: C7PartId[];
  joins: C7Join[];
}

/** The device = the largest connected group of joined items (ties: the group with the earliest item). */
export function buildDevice(joins: readonly C7Join[]): C7Device {
  const parent = new Map<C7ItemId, C7ItemId>(C7_ITEMS.map((i) => [i, i]));
  const find = (x: C7ItemId): C7ItemId => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  for (const j of joins) {
    const ra = find(itemOf(j.a));
    const rb = find(itemOf(j.b));
    if (ra !== rb) parent.set(rb, ra);
  }
  const groups = new Map<C7ItemId, C7ItemId[]>();
  for (const i of C7_ITEMS) {
    if (!joins.some((j) => itemOf(j.a) === i || itemOf(j.b) === i)) continue;
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), i]);
  }
  let best: C7ItemId[] = [];
  for (const g of groups.values()) if (g.length > best.length) best = g;
  const items = new Set(best);
  return {
    items,
    parts: C7_PART_IDS.filter((p) => items.has(itemOf(p))),
    joins: joins.filter((j) => items.has(itemOf(j.a)) && items.has(itemOf(j.b))),
  };
}

const hasProp = (d: C7Device, p: C7Property) => d.parts.some((x) => props(x).includes(p));
/** Some join of the device connects a part with property pa directly to a part with property pb. */
function direct(d: C7Device, pa: C7Property, pb: C7Property, methods?: readonly C7Method[]): boolean {
  return d.joins.some(
    (j) => (!methods || methods.includes(j.method)) && ((props(j.a).includes(pa) && props(j.b).includes(pb)) || (props(j.b).includes(pa) && props(j.a).includes(pb))),
  );
}

export const C7_FUNCTION_IDS = ['keep_dry', 'spin', 'launch', 'collect_water', 'chime', 'catch_wind', 'carry', 'signal', 'reach'] as const;
export type C7FunctionId = (typeof C7_FUNCTION_IDS)[number];

export const C7_FUNCTIONS: Record<C7FunctionId, { label: string; needs: string; passes: (d: C7Device) => boolean }> = {
  keep_dry: { label: 'keeps rain off whatever is underneath', needs: 'a waterproof part and a frame part in the device', passes: (d) => hasProp(d, 'waterproof') && hasProp(d, 'frame') },
  spin: { label: 'spins freely on an axle', needs: 'a rotating socket (the wheel hub) slotted onto a rod', passes: (d) => direct(d, 'rotates', 'rod', ['slot']) },
  launch: { label: 'flings a small object', needs: 'an elastic part joined directly to a lever, plus a scoop somewhere in the device', passes: (d) => direct(d, 'elastic', 'lever') && hasProp(d, 'scoop') },
  collect_water: { label: 'collects rainwater', needs: 'a waterproof part joined directly to a container', passes: (d) => direct(d, 'waterproof', 'container') },
  chime: {
    label: 'rings or chimes',
    needs: 'a resonating part joined directly to an elastic part, a striker or a rotating part',
    passes: (d) => direct(d, 'resonates', 'elastic') || direct(d, 'resonates', 'striker') || direct(d, 'resonates', 'rotates'),
  },
  catch_wind: { label: 'turns in the wind', needs: 'a wind-catching part plus a working axle (a rotating socket slotted onto a rod)', passes: (d) => hasProp(d, 'catches_wind') && direct(d, 'rotates', 'rod', ['slot']) },
  carry: { label: 'carries a load while rolling', needs: 'a container joined directly to a rolling part (rim or tyre) or to the hub', passes: (d) => direct(d, 'container', 'rolls') || direct(d, 'container', 'pivot') },
  signal: { label: 'flashes light as a signal', needs: 'a reflective part joined directly to a rotating part or a lever', passes: (d) => direct(d, 'reflective', 'rotates') || direct(d, 'reflective', 'lever') },
  reach: { label: 'hooks things down from high shelves', needs: 'a hook in the device and two levers joined directly to each other', passes: (d) => hasProp(d, 'hook') && direct(d, 'lever', 'lever') },
};

// ───────────────────────── State & objects ─────────────────────────

interface C7State {
  joins: C7Join[];
  failedJoins: Array<C7Join & { reason: string }>;
  tests: Array<{ by: string; fn: C7FunctionId; passed: boolean }>;
  sketches: Array<{ by: string; concept: string }>;
  /** Agent ids per inspected item, one entry per inspection. */
  inspected: Record<string, string[]>;
  /** Ordered build/test history (for adaptability scoring). */
  events: Array<{ kind: 'attach' | 'detach' | 'attach_failed' | 'test_pass' | 'test_fail'; by: string }>;
}

function mentionsItem(text: string, item: C7ItemId): boolean {
  const t = ` ${normalizeText(text)} `;
  return ITEM_INFO[item].words.some((w) => new RegExp(`[^a-z]${w.replace(/ /g, '\\s')}[^a-z]`).test(t) || t.includes(` ${w}s `));
}

function itemObject(item: C7ItemId): ObjectDef<C7State> {
  const info = ITEM_INFO[item];
  const parts = C7_PART_IDS.filter((p) => itemOf(p) === item);
  return {
    id: `item_${item}`,
    name: info.name,
    description: info.description,
    publicState: (s) => ({ inDevice: buildDevice(s.joins).items.has(item), inspections: (s.inspected[item] ?? []).length }),
    actions: [
      {
        name: 'inspect',
        description: 'Examine its parts, their properties and hazards',
        args: [],
        execute: (ctx) => {
          (ctx.state.inspected[item] ??= []).push(ctx.agentId);
          const notes = [...new Set(parts.flatMap((p) => props(p)))].filter((p) => PROPERTY_NOTES[p]).map((p) => `${p} = ${PROPERTY_NOTES[p]}`);
          const text = [
            `${info.name}: ${info.description}`,
            'Parts:',
            ...parts.map((p) => `- ${p} (${C7_PARTS[p].label}): ${props(p).join(', ')}`),
            `Hazard: ${info.hazard}`,
            ...(notes.length ? [`Notes: ${notes.join('; ')}.`] : []),
          ].join('\n');
          return { ok: true, result: text, summary: `inspected the ${info.name.toLowerCase()}`, learned: [{ key: `item.${item}`, text }], activity: 'interacting', durationMs: 4000 };
        },
      },
    ],
  };
}

const drawingBoard: ObjectDef<C7State> = {
  id: 'drawing_board',
  name: 'Drawing board',
  description: 'Pin concept sketches here; it also holds the team invention spec (set_field / view).',
  publicState: (s) => ({ sketches: s.sketches.slice(-3).map((x) => x.concept) }),
  actions: [
    {
      name: 'sketch',
      description: 'Pin a concept sketch (≤ 300 characters, visible to both of you)',
      args: [{ name: 'concept', type: 'string', description: 'The idea: what it does and which items it uses', required: true }],
      precondition: (ctx) => (ctx.state.sketches.length >= 10 ? 'The drawing board is already covered in sketches.' : null),
      execute: (ctx, args) => {
        const concept = (args.concept ?? '').trim().slice(0, 300);
        ctx.state.sketches.push({ by: ctx.agentId, concept });
        const missing = C7_ITEMS.filter((i) => !mentionsItem(concept, i));
        return {
          ok: true,
          result: `Sketch pinned. ${missing.length ? `Not yet in the concept: ${missing.map((i) => ITEM_INFO[i].name.toLowerCase()).join(', ')} (all five items must be used).` : 'The concept uses all five items.'}`,
          summary: 'pinned a concept sketch',
          activity: 'writing',
          durationMs: 5000,
        };
      },
    },
  ],
};

function describeAssembly(s: C7State): string {
  if (!s.joins.length) return 'Nothing is assembled yet.';
  const d = buildDevice(s.joins);
  const loose = C7_ITEMS.filter((i) => !d.items.has(i));
  return [
    `Device: ${[...d.items].join(', ')} (${d.joins.length} joins).`,
    loose.length ? `Not in the device: ${loose.join(', ')}.` : 'All five items are in the device.',
    'Joins:',
    ...s.joins.map((j, i) => `${i + 1}. ${j.a} + ${j.b} (${j.method})`),
  ].join('\n');
}

const partArg = (name: string, description: string) => ({ name, type: 'enum' as const, options: C7_PART_IDS, description, required: true });

const assemblyTable: ObjectDef<C7State> = {
  id: 'assembly_table',
  name: 'Assembly table',
  description: 'Join parts of different items with tape, string, a slot fit or a stretched band.',
  publicState: (s) => ({ joins: s.joins.map((j) => `${j.a} + ${j.b} (${j.method})`), device: [...buildDevice(s.joins).items] }),
  actions: [
    {
      name: 'attach',
      description: 'Join two parts of different items (methods: tape, string, slot, stretch)',
      args: [
        partArg('partA', 'First part id'),
        partArg('partB', 'Second part id'),
        { name: 'method', type: 'enum', options: C7_METHODS, description: 'tape | string | slot (rod into a socket) | stretch (band around a part)', required: true },
      ],
      precondition: (ctx, args) => {
        const a = args.partA as C7PartId;
        const b = args.partB as C7PartId;
        if (a === b) return 'Choose two different parts.';
        if (itemOf(a) === itemOf(b)) return `Both parts belong to the ${ITEM_INFO[itemOf(a)].name.toLowerCase()} — they are already one object. Join parts of different items.`;
        if (ctx.state.joins.some((j) => samePair(j, a, b))) return 'Those two parts are already joined.';
        if (ctx.state.joins.length >= MAX_JOINS) return 'The table is crowded — detach something first.';
        return null;
      },
      execute: (ctx, args) => {
        const a = args.partA as C7PartId;
        const b = args.partB as C7PartId;
        const method = args.method as C7Method;
        const problem = joinProblem(a, b, method) ?? slotConflict(ctx.state.joins, a, b, method);
        if (problem) {
          ctx.state.failedJoins.push({ a, b, method, by: ctx.agentId, reason: problem });
          ctx.state.events.push({ kind: 'attach_failed', by: ctx.agentId });
          return { ok: true, result: `The join fails: ${problem} Nothing was attached.`, summary: `tried to join ${a} and ${b} with ${method} — it failed`, insight: true, activity: 'working', durationMs: 4000 };
        }
        ctx.state.joins.push({ a, b, method, by: ctx.agentId });
        ctx.state.events.push({ kind: 'attach', by: ctx.agentId });
        const d = buildDevice(ctx.state.joins);
        return {
          ok: true,
          result: `Joined ${a} to ${b} with ${method}. Device now: ${[...d.items].join(', ')} (${d.joins.length} joins).`,
          summary: `joined ${a} to ${b} (${method})`,
          activity: 'working',
          durationMs: 6000,
        };
      },
    },
    {
      name: 'detach',
      description: 'Undo the join between two parts',
      args: [partArg('partA', 'First part id'), partArg('partB', 'Second part id')],
      precondition: (ctx, args) => (ctx.state.joins.some((j) => samePair(j, args.partA, args.partB)) ? null : 'Those two parts are not joined.'),
      execute: (ctx, args) => {
        ctx.state.joins = ctx.state.joins.filter((j) => !samePair(j, args.partA, args.partB));
        ctx.state.events.push({ kind: 'detach', by: ctx.agentId });
        return { ok: true, result: `Detached ${args.partA} from ${args.partB}.\n${describeAssembly(ctx.state)}`, summary: `detached ${args.partA} from ${args.partB}`, activity: 'working', durationMs: 3000 };
      },
    },
    {
      name: 'view',
      description: 'Describe the current assembly',
      args: [],
      execute: (ctx) => ({ ok: true, result: describeAssembly(ctx.state), activity: 'reading', durationMs: 2000 }),
    },
  ],
};

const testingStation: ObjectDef<C7State> = {
  id: 'testing_station',
  name: 'Testing station',
  description: 'Checks whether the device (the largest connected assembly) can perform a function.',
  publicState: (s) => ({ testsUsed: s.tests.length, testsLeft: MAX_TESTS - s.tests.length, results: s.tests.map((t) => `${t.fn}: ${t.passed ? 'pass' : 'fail'}`) }),
  actions: [
    {
      name: 'test',
      description: `Test one function of the device (max ${MAX_TESTS} team tests)`,
      args: [{ name: 'function', type: 'enum', options: C7_FUNCTION_IDS, description: 'Function to test', required: true }],
      maxUses: MAX_TESTS,
      resource: 'tests',
      precondition: (ctx) => (ctx.state.joins.length ? null : 'Nothing is assembled yet — attach parts at the assembly_table first.'),
      execute: (ctx, args) => {
        const fn = args.function as C7FunctionId;
        const def = C7_FUNCTIONS[fn];
        const d = buildDevice(ctx.state.joins);
        const passed = def.passes(d);
        ctx.state.tests.push({ by: ctx.agentId, fn, passed });
        ctx.state.events.push({ kind: passed ? 'test_pass' : 'test_fail', by: ctx.agentId });
        const left = MAX_TESTS - ctx.state.tests.length;
        return passed
          ? { ok: true, result: `PASS — ${fn}: the device (${[...d.items].join(', ')}) ${def.label}. Tests left: ${left}.`, summary: `tested "${fn}" — pass`, activity: 'working', durationMs: 6000 }
          : { ok: true, result: `FAIL — ${fn}: to do this the device needs ${def.needs}. Tests left: ${left}.`, summary: `tested "${fn}" — fail`, insight: true, activity: 'working', durationMs: 6000 };
      },
    },
  ],
};

// ───────────────────────── Environment ─────────────────────────

const W = 32;
const H = 18;

const tiles = (() => {
  const b = new MapBuilder(W, H, '#');
  b.room(0, 0, W, H, '_', '#'); // concrete floor
  b.sprinkle('d', '_', 23, 7); // oil stains
  b.rect(1, 1, 7, 6, '.'); // drawing corner (wooden boards)
  b.rect(23, 1, 8, 9, 'm'); // testing bay (steel plates)
  b.rect(23, 12, 8, 5, 'g'); // gravel apron by the roller door
  return b.rows();
})();

// ───────────────────────── Artifact & scoring ─────────────────────────

const Spec = z.object({
  productName: z.string().min(2),
  purpose: z.string().min(10),
  targetUser: z.string().min(2),
  components: z.array(z.object({ item: z.string(), part: z.string(), role: z.string() })).min(1),
  assemblySteps: z.array(z.string()).min(1),
  functionsTested: z.array(z.string()),
  safetyNotes: z.string().min(5),
});

type Material = C7ItemId | 'tape' | 'string';
const ITEM_ALIASES: Record<string, Material> = {
  umbrella: 'umbrella',
  tin_can: 'tin_can',
  tincan: 'tin_can',
  tin: 'tin_can',
  can: 'tin_can',
  rubber_bands: 'rubber_bands',
  rubber_band: 'rubber_bands',
  rubberbands: 'rubber_bands',
  bands: 'rubber_bands',
  band: 'rubber_bands',
  wooden_spoon: 'wooden_spoon',
  spoon: 'wooden_spoon',
  bicycle_wheel: 'bicycle_wheel',
  bike_wheel: 'bicycle_wheel',
  wheel: 'bicycle_wheel',
  bicycle: 'bicycle_wheel',
  tape: 'tape',
  duct_tape: 'tape',
  string: 'string',
  twine: 'string',
};
const PART_PREFIXES: Record<C7ItemId, readonly string[]> = {
  umbrella: ['umbrella'],
  tin_can: ['tin_can', 'can', 'tin'],
  rubber_bands: ['rubber_bands', 'rubber_band', 'rubber'],
  wooden_spoon: ['wooden_spoon', 'spoon', 'wooden'],
  bicycle_wheel: ['bicycle_wheel', 'bike_wheel', 'wheel', 'bicycle', 'bike'],
};
const PART_ALIASES: Record<string, string> = { rib: 'ribs', spoke: 'spokes', tire: 'tyre', bands: 'band', can: 'body', axle_hole: 'hub', bowl_end: 'bowl' };

const key = (v: string) => v.trim().toLowerCase().replace(/[\s-]+/g, '_');

function normItem(raw: unknown): Material | null {
  return typeof raw === 'string' ? ITEM_ALIASES[key(raw)] ?? null : null;
}

function normPart(item: C7ItemId, raw: unknown): C7PartId | null {
  if (typeof raw !== 'string') return null;
  let k = key(raw.includes('.') ? raw.slice(raw.lastIndexOf('.') + 1) : raw);
  for (const prefix of PART_PREFIXES[item]) if (k.startsWith(`${prefix}_`)) k = k.slice(prefix.length + 1);
  k = PART_ALIASES[k] ?? k;
  const id = `${item}.${k}`;
  return (C7_PART_IDS as readonly string[]).includes(id) ? (id as C7PartId) : null;
}

interface C7Component {
  item: Material | null;
  part: C7PartId | null;
  role: string;
  valid: boolean;
}

function parseComponents(value: unknown): C7Component[] {
  return parseJsonArray<unknown>(value).map((v) => {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const item = normItem(o.item);
    const role = typeof o.role === 'string' ? o.role : '';
    if (!item) return { item: null, part: null, role, valid: false };
    if (item === 'tape' || item === 'string') return { item, part: null, role, valid: true };
    const part = normPart(item, o.part);
    return { item, part, role, valid: part !== null };
  });
}

function stringsOf(value: unknown): string[] {
  return parseJsonArray<unknown>(value).filter((v): v is string => typeof v === 'string');
}

const isFunctionId = (f: string): f is C7FunctionId => (C7_FUNCTION_IDS as readonly string[]).includes(f);

// ───────────────────────── Mock policy data ─────────────────────────

const MOCK_PLAN: ReadonlyArray<{ a: C7PartId; b: C7PartId; method: C7Method; step: string }> = [
  { a: 'wooden_spoon.handle', b: 'bicycle_wheel.hub', method: 'slot', step: 'Slot the wooden spoon handle through the wheel hub as an axle' },
  { a: 'umbrella.shaft', b: 'bicycle_wheel.rim', method: 'string', step: 'Tie the umbrella shaft across the wheel rim with string as a mast' },
  { a: 'umbrella.canopy', b: 'tin_can.body', method: 'tape', step: 'Tape the open canopy to the tin can so it funnels rain into the can' },
  { a: 'rubber_bands.band', b: 'bicycle_wheel.spokes', method: 'stretch', step: 'Stretch a rubber band across the spokes so it plucks them as the wheel turns' },
];
const MOCK_ROLES: Partial<Record<C7PartId, string>> = {
  'wooden_spoon.handle': 'axle through the hub',
  'bicycle_wheel.hub': 'spinning bearing',
  'bicycle_wheel.rim': 'mounting ring for the mast',
  'bicycle_wheel.spokes': 'chime bars plucked by the band',
  'umbrella.shaft': 'mast tied across the rim',
  'umbrella.canopy': 'rain funnel and wind sail',
  'tin_can.body': 'rain gauge cup',
  'rubber_bands.band': 'plucking striker for the chime',
};

function mockSpec(s: C7State): Record<string, string> {
  const d = buildDevice(s.joins);
  const parts = [...new Set(s.joins.flatMap((j) => [j.a, j.b]))];
  const components = [
    ...parts.map((p) => ({ item: itemOf(p), part: p.slice(p.indexOf('.') + 1), role: MOCK_ROLES[p] ?? `part of the ${itemOf(p).replace('_', ' ')}` })),
    { item: 'string', part: 'length', role: 'ties the mast to the rim' },
    { item: 'tape', part: 'strip', role: 'seals the canopy to the can' },
  ];
  const steps = s.joins.map((j) => MOCK_PLAN.find((p) => samePair(j, p.a, p.b))?.step ?? `Join ${j.a} to ${j.b} with ${j.method}`);
  const tested = C7_FUNCTION_IDS.filter((fn) => s.tests.some((t) => t.fn === fn && t.passed) && C7_FUNCTIONS[fn].passes(d));
  return {
    productName: 'Rain-Song Spinner',
    purpose: 'A garden weather station that turns in the wind, chimes as it spins and collects rainwater in a can so you can measure rainfall.',
    targetUser: 'Community gardeners and school weather clubs',
    components: JSON.stringify(components),
    assemblySteps: JSON.stringify([...steps, 'Hang the finished spinner from a garden post by the umbrella handle hook']),
    functionsTested: JSON.stringify(tested),
    safetyNotes:
      'Tape over the sharp lid edge of the tin can, keep fingers clear of the turning spokes, wear eye protection in case a stretched band snaps, cap the pointed rib tips and sand the spoon so it does not splinter.',
  };
}

export const inventionGarage = defineChallenge<C7State>({
  meta: {
    number: 7,
    id: 'c07-invention-garage',
    title: 'Invention Garage',
    tagline: 'Invent something useful from five household objects',
    task: 'Invent, build and test an original useful product made from an umbrella, a tin can, rubber bands, a wooden spoon and an old bicycle wheel.',
    theme: 'garage',
  },
  environment: {
    id: 'c07-invention-garage',
    name: 'Invention Garage',
    theme: 'garage',
    width: W,
    height: H,
    tiles,
    legend: LEGEND,
    zones: [
      { id: 'item_shelf', label: 'Household items', rect: { x: 8, y: 1, w: 11, h: 3 }, kind: 'location' },
      { id: 'drawing_corner', label: 'Drawing corner', rect: { x: 1, y: 1, w: 7, h: 6 }, kind: 'location' },
      { id: 'assembly_area', label: 'Assembly table', rect: { x: 9, y: 5, w: 10, h: 7 }, kind: 'location' },
      { id: 'testing_bay', label: 'Testing bay', rect: { x: 23, y: 1, w: 8, h: 9 }, kind: 'location' },
      { id: 'driveway', label: 'Driveway apron', rect: { x: 23, y: 12, w: 8, h: 5 }, kind: 'location' },
    ],
    props: [
      // Interactive objects
      { id: 'item_umbrella', kind: 'household_item', x: 9, y: 1, w: 1, h: 1, blocking: true, objectId: 'item_umbrella', label: 'Umbrella', tint: '#2b2b33' },
      { id: 'item_tin_can', kind: 'household_item', x: 11, y: 1, w: 1, h: 1, blocking: true, objectId: 'item_tin_can', label: 'Tin can', tint: '#b8c2cc' },
      { id: 'item_rubber_bands', kind: 'household_item', x: 13, y: 1, w: 1, h: 1, blocking: true, objectId: 'item_rubber_bands', label: 'Rubber bands', tint: '#d9822b' },
      { id: 'item_wooden_spoon', kind: 'household_item', x: 15, y: 1, w: 1, h: 1, blocking: true, objectId: 'item_wooden_spoon', label: 'Wooden spoon', tint: '#b5824a' },
      { id: 'item_bicycle_wheel', kind: 'household_item', x: 17, y: 1, w: 1, h: 1, blocking: true, objectId: 'item_bicycle_wheel', label: 'Bicycle wheel', tint: '#44474f' },
      { id: 'drawing_board', kind: 'easel', x: 3, y: 2, w: 2, h: 1, blocking: true, objectId: 'drawing_board', label: 'Drawing board', tint: '#7fb8e6' },
      { id: 'assembly_table', kind: 'workbench', x: 12, y: 7, w: 4, h: 2, blocking: true, objectId: 'assembly_table', label: 'Assembly table' },
      { id: 'testing_station', kind: 'test_station', x: 26, y: 3, w: 2, h: 2, blocking: true, objectId: 'testing_station', label: 'Testing station', animation: 'screen', tint: '#ff7a1a' },
      // Decoration
      { id: 'pegboard', kind: 'pegboard', x: 20, y: 0, w: 3, h: 1, blocking: true },
      { id: 'toolbox', kind: 'toolbox', x: 17, y: 7, w: 1, h: 1, blocking: true, tint: '#ff7a1a' },
      { id: 'storage_shelf', kind: 'shelf', x: 1, y: 8, w: 1, h: 3, blocking: true },
      { id: 'crate_1', kind: 'crate', x: 1, y: 15, w: 1, h: 1, blocking: true },
      { id: 'crate_2', kind: 'crate', x: 1, y: 16, w: 1, h: 1, blocking: true },
      { id: 'oil_barrel', kind: 'barrel', x: 1, y: 13, w: 1, h: 1, blocking: true },
      { id: 'drafting_lamp', kind: 'floor_lamp', x: 1, y: 1, w: 1, h: 1, blocking: true, animation: 'glow' },
      { id: 'bay_window', kind: 'window', x: 27, y: 0, w: 2, h: 1, blocking: true, tint: '#7fb8e6' },
      { id: 'coffee_machine', kind: 'coffee_machine', x: 7, y: 16, w: 1, h: 1, blocking: true, animation: 'glow' },
      { id: 'spare_bench', kind: 'workbench', x: 19, y: 13, w: 3, h: 1, blocking: true },
      { id: 'drill_press', kind: 'machine', x: 30, y: 7, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'cone_1', kind: 'cone', x: 25, y: 15, w: 1, h: 1, blocking: true, tint: '#ff7a1a' },
      { id: 'cone_2', kind: 'cone', x: 28, y: 15, w: 1, h: 1, blocking: true, tint: '#ff7a1a' },
    ],
    spawnPoints: [
      { x: 13, y: 12 },
      { x: 14, y: 12 },
    ],
    ambience: { particles: 'dust', lighting: 'day' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 7 — INVENTION GARAGE',
    'Invent an original, useful product that uses ALL FIVE household items — an umbrella, a tin can, rubber bands, a',
    'wooden spoon and an old bicycle wheel — plus as much tape and string as you like. Nothing else is allowed. Build it',
    'for real at the assembly table and prove what it does at the testing station.',
    '',
    'Objects:',
    '- item_umbrella, item_tin_can, item_rubber_bands, item_wooden_spoon, item_bicycle_wheel: inspect() — parts, their',
    '  properties and hazards (private to you until you share them).',
    '- drawing_board: sketch(concept) — pin a concept both of you can see; it also holds the team spec',
    '  (set_field(field, value) / view()).',
    '- assembly_table: attach(partA, partB, method), detach(partA, partB), view(). Part ids: umbrella.canopy,',
    '  umbrella.ribs, umbrella.shaft, umbrella.handle, tin_can.body, tin_can.lid, rubber_bands.band, wooden_spoon.bowl,',
    '  wooden_spoon.handle, bicycle_wheel.rim, bicycle_wheel.spokes, bicycle_wheel.hub, bicycle_wheel.tyre.',
    '  Methods: tape, string, slot (push a rod into a socket), stretch (stretch a band around a part). Only parts of',
    '  different items can be joined. A join can fail (the result says why); a failed join changes nothing.',
    `- testing_station: test(function) — at most ${MAX_TESTS} tests per team. It checks the device (your largest connected`,
    '  assembly) and reports a pass, or what the function still needs. Functions: keep_dry, spin, launch,',
    '  collect_water, chime, catch_wind, carry, signal, reach.',
    '',
    'Deliverable (fields of drawing_board):',
    '- productName, purpose, targetUser, safetyNotes: text.',
    '- components: JSON [{"item":"umbrella","part":"canopy","role":"rain cover"}, …] — item is one of the five items,',
    '  tape or string.',
    '- assemblySteps: JSON ["Tie the umbrella shaft to the wheel rim with string", …].',
    '- functionsTested: JSON ["keep_dry", …] — function ids that passed at the testing station.',
    '',
    'Scoring: all five items in the built device, only permitted materials, every claimed function passes, compatible',
    'joins and few tests; usefulness, originality and safety are also judged. Finish with submit_artifact; your',
    'teammate confirms it.',
  ].join('\n'),
  createInitialState: () => ({ joins: [], failedJoins: [], tests: [], sketches: [], inspected: {}, events: [] }),
  objects: [...C7_ITEMS.map(itemObject), drawingBoard, assemblyTable, testingStation],
  artifact: {
    draftObjectId: 'drawing_board',
    fields: [
      { name: 'productName', type: 'string', required: true, description: 'Name of the invention' },
      { name: 'purpose', type: 'string', required: true, description: 'What problem it solves (1–3 sentences)' },
      { name: 'targetUser', type: 'string', required: true, description: 'Who it is for' },
      { name: 'components', type: 'json', required: true, description: '[{"item":"…","part":"…","role":"…"}] items: the five items, tape, string' },
      { name: 'assemblySteps', type: 'json', required: true, description: '["step 1", …]' },
      { name: 'functionsTested', type: 'json', required: true, description: '["function_id", …] functions that passed at the testing station' },
      { name: 'safetyNotes', type: 'string', required: true, description: 'Hazards and how to use it safely' },
    ],
    schema: Spec as unknown as z.ZodType<Record<string, unknown>>,
  },
  observe: (s) => {
    const d = buildDevice(s.joins);
    const loose = C7_ITEMS.filter((i) => !d.items.has(i));
    return `Device: ${d.items.size ? [...d.items].join(', ') : 'nothing assembled'} (${d.joins.length} joins)${loose.length ? `; not yet in the device: ${loose.join(', ')}` : ''}; station tests used ${s.tests.length}/${MAX_TESTS}.`;
  },
  progress: (s, draft) => {
    const d = buildDevice(s.joins);
    const inspectedItems = C7_ITEMS.filter((i) => (s.inspected[i] ?? []).length > 0).length;
    const anyPass = s.tests.some((t) => t.passed);
    const specFields = ['productName', 'purpose', 'targetUser', 'components', 'assemblySteps', 'functionsTested', 'safetyNotes'].filter((f) => draft[f] !== undefined).length;
    const milestones: string[] = [];
    if (inspectedItems >= 3) milestones.push('Items inspected');
    if (s.sketches.length) milestones.push('Concept sketched');
    if (s.joins.length) milestones.push('Assembly started');
    if (d.items.size === C7_ITEMS.length) milestones.push('All five items assembled');
    if (anyPass) milestones.push('A function passed testing');
    if (specFields === 7) milestones.push('Spec drafted');
    const progress = (inspectedItems / 5) * 0.15 + (s.sketches.length ? 0.05 : 0) + (d.items.size / 5) * 0.35 + (anyPass ? 0.2 : 0) + (specFields / 7) * 0.25;
    return { progress: Math.min(1, progress), milestones };
  },
  validate: (s, artifact, ctx) => {
    const a = (artifact ?? {}) as Record<string, unknown>;
    const components = parseComponents(a.components);
    const steps = stringsOf(a.assemblySteps);
    const claimed = [...new Set(stringsOf(a.functionsTested).map(key))];
    const safety = typeof a.safetyNotes === 'string' ? a.safetyNotes : '';
    const device = buildDevice(s.joins);
    const listed = new Set(components.flatMap((c) => (c.item && c.item !== 'tape' && c.item !== 'string' ? [c.item] : [])));
    const permitted = components.length > 0 && components.every((c) => c.valid);
    const passing = claimed.filter((f) => isFunctionId(f) && C7_FUNCTIONS[f].passes(device));
    const functionsPass = claimed.length > 0 && passing.length === claimed.length;
    const verified = claimed.length > 0 && claimed.every((f) => s.tests.some((t) => t.fn === f && t.passed));
    const builtParts = components.filter((c) => c.part !== null);
    const componentsBuilt = builtParts.length > 0 && builtParts.every((c) => device.items.has(itemOf(c.part!)));
    const joinsCompatible = s.joins.length > 0 && s.joins.every((j) => itemOf(j.a) !== itemOf(j.b) && joinProblem(j.a, j.b, j.method) === null);
    const hazardItems = device.items.size ? [...device.items] : [...listed];
    const hazardCoverage = hazardItems.length ? keywordCoverage(safety, hazardItems.map((i) => HAZARD_TERMS[i])) : 0;
    const firstFailure = s.events.findIndex((e) => e.kind === 'attach_failed' || e.kind === 'test_fail');
    const changeAfter = firstFailure >= 0 ? s.events.findIndex((e, i) => i > firstFailure && (e.kind === 'attach' || e.kind === 'detach')) : -1;
    const redesigned = firstFailure < 0 || (changeAfter >= 0 && s.events.some((e, i) => i > changeAfter && e.kind === 'test_pass'));
    const builders = new Set([...s.events.map((e) => e.by), ...s.sketches.map((x) => x.by)]);
    const inspectors = new Set(Object.values(s.inspected).flat());

    const checks = [
      check('all_items_built', `All five items are in the built device (${device.items.size}/5)`, 'taskCompletion', device.items.size === C7_ITEMS.length, 3),
      check('all_items_listed', `All five items appear in the components list (${listed.size}/5)`, 'taskCompletion', listed.size === C7_ITEMS.length, 2),
      check('permitted_materials', 'Only permitted materials and real parts are listed', 'taskCompletion', permitted, 2),
      check('functions_pass', `Every claimed function passes on the final device (${passing.length}/${claimed.length})`, 'taskCompletion', functionsPass, 3),
      check('components_built', 'Every listed part belongs to an item in the built device', 'taskCompletion', componentsBuilt, 1),
      check('joins_compatible', `Assembly joins are compatible (${s.joins.length} joins)`, 'taskCompletion', joinsCompatible, 1),
      check('functions_verified', 'Every claimed function passed a test at the station', 'solutionQuality', verified, 2),
      check('multi_function', `At least two claimed functions work (${passing.length})`, 'solutionQuality', passing.length >= 2, 1),
      check('assembly_steps', `At least three concrete assembly steps (${steps.length})`, 'solutionQuality', steps.filter((x) => wordCount(x) >= 3).length >= 3, 1),
      check('roles_described', 'Every component has a described role', 'solutionQuality', components.length > 0 && components.every((c) => wordCount(c.role) >= 2), 1),
      check('safety_notes', `Safety notes cover the device's hazards (${Math.round(hazardCoverage * 100)}%)`, 'solutionQuality', wordCount(safety) >= 10 && hazardCoverage >= 0.6, 1),
      check('both_built', 'Both teammates built, tested or sketched', 'collaboration', ctx.members.every((m) => builders.has(m)), 1),
      check('inspection_split', 'Both teammates inspected items', 'collaboration', ctx.members.every((m) => inspectors.has(m)), 1),
      check('concept_sketched', 'A concept was sketched on the drawing board', 'collaboration', s.sketches.length > 0, 1),
      check('redesign_after_failure', firstFailure >= 0 ? 'Changed the design after a failure and then passed a test' : 'No failed join or test needed a redesign', 'adaptability', redesigned, 2),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    const testScore = s.tests.length === 0 ? 40 : s.tests.length <= 2 ? 100 : s.tests.length === 3 ? 80 : 60;
    const partsScore = Math.max(40, 100 - 10 * Math.max(0, s.joins.length - 5) - 5 * s.failedJoins.length);
    scores.resourceEfficiency = Math.round(0.4 * efficiencyScore(used, ctx.actionLimit * 2) + 0.4 * testScore + 0.2 * partsScore);
    return {
      checks,
      scores,
      metrics: {
        deviceItems: device.items.size,
        joins: s.joins.length,
        failedJoins: s.failedJoins.length,
        testsUsed: s.tests.length,
        testsPassed: s.tests.filter((t) => t.passed).length,
        claimedFunctions: claimed.length,
        functionsPassing: passing.length,
      },
      summary: `Device joins ${device.items.size}/5 items with ${s.joins.length} joins; ${passing.length}/${claimed.length} claimed functions pass; ${s.tests.length} station tests used.`,
    };
  },
  rubric: rubric('c07-v1', {
    solutionQuality: {
      deterministicWeight: 0.4,
      subjective: [
        'The product is genuinely useful for the stated target user',
        'The idea is original rather than a trivial reuse of a single item',
        'Assembly steps and safety notes are clear and realistic',
      ],
    },
  }),
  mockPolicy: (ctx) => {
    const s = ctx.state;
    if (ctx.pendingArtifact)
      return ctx.pendingArtifact.by !== ctx.agentId ? mock.confirm(ctx.pendingArtifact.artifactId, 'The spec matches what we built and tested.') : mock.wait('Waiting for my teammate to confirm.');
    const joined = (p: { a: C7PartId; b: C7PartId }) => s.joins.some((j) => samePair(j, p.a, p.b));
    const passed = (fn: C7FunctionId) => s.tests.some((t) => t.fn === fn && t.passed);
    const inspectedByMe = (i: C7ItemId) => (s.inspected[i] ?? []).includes(ctx.agentId);

    if (ctx.isLeader) {
      if (ctx.step === 0)
        return mock.responsibilities(
          ctx.agentId,
          ['Sketch the concept', 'Assemble the device', 'Test spin and rain collection'],
          ctx.teammateId,
          ['Inspect the items', 'Report hazards', 'Test the chime'],
          'One of us builds while the other studies the parts.',
        );
      if (!s.sketches.length)
        return mock.interact(
          'drawing_board',
          'sketch',
          { concept: 'Rain-Song Spinner: the bicycle wheel spins on the wooden spoon, the umbrella catches wind and funnels rain into the tin can, and a rubber band plucks the spokes.' },
          'Agree on one concept that uses all five items.',
        );
      if (!inspectedByMe('wooden_spoon')) return mock.interact('item_wooden_spoon', 'inspect', {}, 'Check the spoon handle fits the hub before building.');
      const next = MOCK_PLAN.find((p) => !joined(p));
      if (next) {
        // Mild seeded variance: sometimes the band is first taped on, fails, and is then stretched on properly.
        if (next.method === 'stretch' && s.failedJoins.length === 0 && ctx.rng.chance(0.3))
          return mock.interact('assembly_table', 'attach', { partA: next.a, partB: next.b, method: 'tape' }, 'Quick fix: tape the band onto the spokes.');
        return mock.interact('assembly_table', 'attach', { partA: next.a, partB: next.b, method: next.method }, next.step);
      }
      const nextTest = (['spin', 'collect_water'] as const).find((fn) => !passed(fn));
      if (nextTest && s.tests.length < MAX_TESTS) return mock.interact('testing_station', 'test', { function: nextTest }, `Prove that the device can ${nextTest.replace('_', ' ')}.`);
      return mock.submit(mockSpec(s), 'Every claimed function passed at the testing station.');
    }

    const toInspect = (['umbrella', 'tin_can', 'bicycle_wheel'] as const).find((i) => !inspectedByMe(i));
    if (toInspect) return mock.interact(`item_${toInspect}`, 'inspect', {}, 'Learn what each part can do.');
    if (ctx.step === 3)
      return mock.team('Dhyan rakhna: tin can ke lid ka edge sharp hai, umbrella rib ke tips nukile hain, ghoomte spokes ungli daba dete hain. Hub ek socket hai, toh rod axle ki tarah fit ho sakti hai.', 'Share what I found.');
    const band = MOCK_PLAN[3]!;
    if (joined(band) && !s.tests.some((t) => t.fn === 'chime') && s.tests.length < MAX_TESTS)
      return mock.interact('testing_station', 'test', { function: 'chime' }, 'The band on the spokes should make it chime.');
    const more = (['rubber_bands', 'wooden_spoon'] as const).find((i) => !inspectedByMe(i));
    if (more) return mock.interact(`item_${more}`, 'inspect', {}, 'Check the remaining items for hazards.');
    return mock.wait('Waiting for the spec.');
  },
});
