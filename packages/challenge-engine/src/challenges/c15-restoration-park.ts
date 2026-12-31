import { z } from 'zod';
import type { Decision } from '@pixel/shared';
import { MapBuilder, type PropPlacement } from '@pixel/sim-core';
import { defineChallenge, type ActionContext, type ActionResult, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, parseJsonArray, pct, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 15 — Community Restoration Park (docs/09-challenges.md §15).
 *
 * Restore paths, benches, flower beds and the fountain of a neglected park. Repairs need the right tools (one of each,
 * a tool carried by one teammate is unavailable to the other until returned) and materials from a shared stock that
 * is deliberately too small for everything — the community needs board sets the priorities (safety first).
 *
 * Scoring is team-only and comes from the real park state: restored items weighted by community priority, safety
 * hazards finished first, no scarce materials spent on lower priorities that blocked higher ones, nothing stranded in
 * half-finished jobs, and every tool returned. There is deliberately no per-agent contribution metric.
 */

// ───────────────────────── Tools, materials, items ─────────────────────────

export type Tool = 'rake' | 'shovel' | 'hammer' | 'wrench' | 'watering_can' | 'wheelbarrow';
export const TOOLS: readonly Tool[] = ['rake', 'shovel', 'hammer', 'wrench', 'watering_can', 'wheelbarrow'];
export type Material = 'gravel_bags' | 'planks' | 'nails' | 'seeds' | 'compost' | 'sealant' | 'pump_part';
export const MATERIALS: readonly Material[] = ['gravel_bags', 'planks', 'nails', 'seeds', 'compost', 'sealant', 'pump_part'];
/** Shared stock: enough for the safety hazards and some of the rest, never for everything. */
export const INITIAL_STOCK: Readonly<Record<Material, number>> = { gravel_bags: 3, planks: 3, nails: 2, seeds: 3, compost: 2, sealant: 1, pump_part: 1 };
export const MAX_TOOLS_CARRIED = 2;
/** Waterings per filled watering can. */
export const CAN_CAPACITY = 2;
/** The tap is rationed. */
export const TAP_FILLS = 2;

export type ItemId =
  | 'path_playground'
  | 'bench_playground'
  | 'path_entrance'
  | 'fountain_station'
  | 'path_pond'
  | 'bed_north'
  | 'bed_east'
  | 'bed_south'
  | 'bed_west'
  | 'bench_pond';
export type Category = 'safety' | 'access' | 'community' | 'beauty' | 'comfort';
type MaterialList = Readonly<Partial<Record<Material, number>>>;

export interface RepairStep {
  action: string;
  /** Past-tense phrase used in results and summaries ("filled the hole in" the playground path). */
  done: string;
  tools: readonly Tool[];
  materials: MaterialList;
  needsWater?: boolean;
  durationMs: number;
  description: string;
}

export interface ParkItem {
  id: ItemId;
  label: string;
  category: Category;
  /** Community priority rank (1 = most important). */
  rank: number;
  /** Scoring weight derived from the community priority. */
  weight: number;
  need: string;
  steps: readonly RepairStep[];
  /** Status after 0…n completed steps. */
  statuses: readonly string[];
}

const gravelRepair = (fix: string, done: string): RepairStep => ({
  action: 'repair',
  done,
  tools: ['shovel', 'wheelbarrow'],
  materials: { gravel_bags: 2 },
  durationMs: 7000,
  description: `${fix} — carry shovel + wheelbarrow; uses 2 gravel_bags`,
});
const slatRepair = (what: string): RepairStep => ({
  action: 'repair',
  done: 'repaired',
  tools: ['hammer'],
  materials: { planks: 1, nails: 1 },
  durationMs: 6000,
  description: `${what} — carry the hammer; uses 1 planks + 1 nails`,
});
const BED_STEPS: readonly RepairStep[] = [
  { action: 'prepare', done: 'prepared', tools: ['shovel'], materials: { compost: 1 }, durationMs: 5000, description: 'Dig compost into the dry soil — carry the shovel; uses 1 compost' },
  { action: 'plant', done: 'planted', tools: ['rake'], materials: { seeds: 1 }, durationMs: 4000, description: 'Sow seeds in the prepared bed — carry the rake; uses 1 seeds' },
  { action: 'water', done: 'watered', tools: ['watering_can'], materials: {}, needsWater: true, durationMs: 3000, description: 'Water the planted bed — carry a filled watering_can (fill it at the tap)' },
];
const FOUNTAIN_STEPS: readonly RepairStep[] = [
  { action: 'replace_pump', done: 'replaced the pump of', tools: ['wrench'], materials: { pump_part: 1 }, durationMs: 7000, description: 'Swap the broken pump — carry the wrench; uses 1 pump_part' },
  { action: 'seal', done: 'sealed', tools: [], materials: { sealant: 1 }, durationMs: 5000, description: 'Seal the cracked basin (after the pump is replaced); uses 1 sealant' },
  { action: 'refill', done: 'refilled', tools: [], materials: {}, durationMs: 4000, description: 'Open the water main and refill the basin (after sealing)' },
];
const BED_NEED = 'BEAUTY — the garden club asks for the four flower beds around the fountain to bloom again (each finished bed counts).';
const bed = (id: ItemId, side: string): ParkItem => ({
  id,
  label: `${side} flower bed`,
  category: 'beauty',
  rank: 6,
  weight: 4,
  need: BED_NEED,
  steps: BED_STEPS,
  statuses: ['dry', 'prepared', 'planted', 'restored'],
});

/** Items in community priority order (see the needs board). */
export const PARK_ITEMS: readonly ParkItem[] = [
  {
    id: 'path_playground',
    label: 'Playground path',
    category: 'safety',
    rank: 1,
    weight: 30,
    need: 'URGENT SAFETY — a deep hole in the path to the playground; a child tripped and fell last week.',
    steps: [gravelRepair('Fill the hole', 'filled the hole in')],
    statuses: ['hole in the path', 'restored'],
  },
  {
    id: 'bench_playground',
    label: 'Playground bench',
    category: 'safety',
    rank: 2,
    weight: 20,
    need: 'SAFETY — the bench where parents watch the playground has a split slat with nails sticking out.',
    steps: [slatRepair('Replace the split slat')],
    statuses: ['split slat, nails sticking out', 'restored'],
  },
  {
    id: 'path_entrance',
    label: 'Entrance path',
    category: 'access',
    rank: 3,
    weight: 15,
    need: 'ACCESS — the cracked, uneven entrance path; wheelchair and stroller users struggle to get in.',
    steps: [gravelRepair('Re-level the cracked slabs', 're-levelled')],
    statuses: ['cracked and uneven', 'restored'],
  },
  {
    id: 'fountain_station',
    label: 'Fountain',
    category: 'community',
    rank: 4,
    weight: 12,
    need: "COMMUNITY — the dry fountain; the seniors' walking group and families want it running again.",
    steps: FOUNTAIN_STEPS,
    statuses: ['dry, broken pump', 'pump replaced', 'sealed', 'restored'],
  },
  {
    id: 'path_pond',
    label: 'Pond boardwalk',
    category: 'access',
    rank: 5,
    weight: 8,
    need: 'ACCESS — rotten planks on the pond boardwalk.',
    steps: [{ action: 'repair', done: 'repaired', tools: ['hammer'], materials: { planks: 2, nails: 1 }, durationMs: 7000, description: 'Replace the rotten boardwalk planks — carry the hammer; uses 2 planks + 1 nails' }],
    statuses: ['rotten planks', 'restored'],
  },
  bed('bed_north', 'North'),
  bed('bed_east', 'East'),
  bed('bed_south', 'South'),
  bed('bed_west', 'West'),
  {
    id: 'bench_pond',
    label: 'Pond bench',
    category: 'comfort',
    rank: 7,
    weight: 3,
    need: 'COMFORT — the wobbly bench by the pond.',
    steps: [slatRepair('Fix the wobbly slat')],
    statuses: ['wobbly', 'restored'],
  },
];
const ITEM_BY_ID = new Map(PARK_ITEMS.map((i) => [i.id, i]));
const SAFETY_ITEMS = PARK_ITEMS.filter((i) => i.category === 'safety');

const emptyMaterials = (): Record<Material, number> => Object.fromEntries(MATERIALS.map((m) => [m, 0])) as Record<Material, number>;
function needsOf(item: ParkItem, fromStep = 0): Record<Material, number> {
  const out = emptyMaterials();
  for (const step of item.steps.slice(fromStep)) for (const m of MATERIALS) out[m] += step.materials[m] ?? 0;
  return out;
}
const fits = (need: Readonly<Record<Material, number>>, stock: Readonly<Record<Material, number>>) => MATERIALS.every((m) => need[m] <= stock[m]);
const sumOf = (list: MaterialList) => MATERIALS.reduce((a, m) => a + (list[m] ?? 0), 0);
const listMaterials = (list: MaterialList) =>
  MATERIALS.filter((m) => (list[m] ?? 0) > 0)
    .map((m) => `${list[m]} ${m}`)
    .join(' + ');

export const TOTAL_WEIGHT = PARK_ITEMS.reduce((a, i) => a + i.weight, 0);
/** Best priority weight the stock allows (every subset of items checked; action limits ignored). */
export const MAX_ACHIEVABLE_WEIGHT = (() => {
  let best = 0;
  for (let mask = 1; mask < 1 << PARK_ITEMS.length; mask++) {
    const need = emptyMaterials();
    let weight = 0;
    PARK_ITEMS.forEach((item, i) => {
      if (!(mask & (1 << i))) return;
      weight += item.weight;
      const n = needsOf(item);
      for (const m of MATERIALS) need[m] += n[m];
    });
    if (weight > best && fits(need, INITIAL_STOCK)) best = weight;
  }
  return best;
})();

// ───────────────────────── State ─────────────────────────

export interface C15State {
  /** Who carries each tool (null = in the toolshed). */
  tools: Record<Tool, string | null>;
  /** Waterings left in the watering can. */
  canWater: number;
  stock: Record<Material, number>;
  stepsDone: Record<ItemId, number>;
  /** Materials consumed per item (to detect stranded materials and priority conflicts). */
  used: Record<ItemId, Partial<Record<Material, number>>>;
  /** Items in the order they were fully restored. */
  completed: ItemId[];
  boardReads: number;
  stockInspected: boolean;
  /** Materials that ran out, with how many items were restored at that moment. */
  stockOuts: Array<{ material: Material; completedAtTheTime: number }>;
}

function initialState(): C15State {
  return {
    tools: Object.fromEntries(TOOLS.map((t) => [t, null])) as Record<Tool, string | null>,
    canWater: 0,
    stock: { ...INITIAL_STOCK },
    stepsDone: Object.fromEntries(PARK_ITEMS.map((i) => [i.id, 0])) as Record<ItemId, number>,
    used: Object.fromEntries(PARK_ITEMS.map((i) => [i.id, {}])) as Record<ItemId, Partial<Record<Material, number>>>,
    completed: [],
    boardReads: 0,
    stockInspected: false,
    stockOuts: [],
  };
}

const isRestored = (s: C15State, item: ParkItem) => s.stepsDone[item.id] >= item.steps.length;
const carriedBy = (s: C15State, agentId: string) => TOOLS.filter((t) => s.tools[t] === agentId);
const stockLine = (s: C15State) => MATERIALS.map((m) => `${m} ${s.stock[m]}`).join(', ');

/** Unfinished higher-priority items that a restored lower-priority item made impossible by using up shared materials. */
export function priorityConflicts(s: C15State): Array<{ restored: ItemId; blocked: ItemId }> {
  const out: Array<{ restored: ItemId; blocked: ItemId }> = [];
  for (const low of PARK_ITEMS) {
    if (!isRestored(s, low)) continue;
    for (const high of PARK_ITEMS) {
      if (high.weight <= low.weight || isRestored(s, high)) continue;
      const need = needsOf(high, s.stepsDone[high.id]);
      if (fits(need, s.stock)) continue; // still possible: the lower item did not block it
      const withLow = emptyMaterials();
      for (const m of MATERIALS) withLow[m] = s.stock[m] + (s.used[low.id][m] ?? 0);
      if (fits(need, withLow)) out.push({ restored: low.id, blocked: high.id });
    }
  }
  return out;
}

/** Material units sitting in jobs that were started but not finished. */
const strandedMaterials = (s: C15State) => PARK_ITEMS.filter((i) => !isRestored(s, i)).reduce((a, i) => a + sumOf(s.used[i.id]), 0);

// ───────────────────────── Objects ─────────────────────────

const NEEDS_TEXT = [
  'COMMUNITY NEEDS BOARD — ranked by the residents (safety first)',
  ...PARK_ITEMS.filter((i, idx, all) => all.findIndex((o) => o.rank === i.rank) === idx).map((i) => {
    const ids = PARK_ITEMS.filter((o) => o.rank === i.rank).map((o) => o.id);
    return `${i.rank}. ${i.need} → ${ids.join(', ')}`;
  }),
  'Residents\' note: "Fix what keeps people safe first. A half-finished job helps nobody, and please put the tools back."',
].join('\n');
const NEEDS_SUMMARY = `Community priorities (highest first): ${PARK_ITEMS.map((i) => `${i.rank}. ${i.id}`).join(', ')}.`;

const needsBoard: ObjectDef<C15State> = {
  id: 'needs_board',
  name: 'Community needs board (your restoration report is pinned here too)',
  description: 'The residents ranked what the park needs most; the team report is drafted here.',
  publicState: (s) => ({ timesRead: s.boardReads, itemsRestored: s.completed.length }),
  actions: [
    {
      name: 'read',
      description: 'Read the community needs, ranked by priority (safety first)',
      args: [],
      execute: (ctx) => {
        ctx.state.boardReads++;
        return {
          ok: true,
          result: NEEDS_TEXT,
          learned: [{ key: 'park.needs', text: NEEDS_SUMMARY }],
          summary: 'read the community needs board',
          activity: 'reading',
          durationMs: 3000,
        };
      },
    },
  ],
};

const toolArg = { name: 'tool', type: 'enum' as const, options: TOOLS, description: 'Tool name', required: true };

const toolshed: ObjectDef<C15State> = {
  id: 'toolshed',
  name: 'Toolshed (one of each tool)',
  description: `Rake, shovel, hammer, wrench, watering can and wheelbarrow. Carry at most ${MAX_TOOLS_CARRIED}; return them when done.`,
  publicState: (s) => ({
    inShed: TOOLS.filter((t) => s.tools[t] === null),
    carried: Object.fromEntries(TOOLS.filter((t) => s.tools[t] !== null).map((t) => [t, s.tools[t]])),
    wateringCan: s.canWater > 0 ? `${s.canWater} watering${s.canWater === 1 ? '' : 's'} left` : 'empty',
  }),
  actions: [
    {
      name: 'take',
      description: `Take a tool (carry at most ${MAX_TOOLS_CARRIED}; a tool your teammate carries is unavailable until they return it)`,
      args: [toolArg],
      precondition: (ctx, args) => {
        const tool = args.tool as Tool;
        const holder = ctx.state.tools[tool];
        if (holder === ctx.agentId) return `You already carry the ${tool}.`;
        if (holder !== null) return `Your teammate carries the ${tool}. It is unavailable until they return it to the shed.`;
        const carried = carriedBy(ctx.state, ctx.agentId);
        if (carried.length >= MAX_TOOLS_CARRIED) return `Your hands are full (${carried.join(', ')}). Return a tool first.`;
        return null;
      },
      execute: (ctx, args) => {
        const tool = args.tool as Tool;
        ctx.state.tools[tool] = ctx.agentId;
        return {
          ok: true,
          result: `You take the ${tool}. You now carry: ${carriedBy(ctx.state, ctx.agentId).join(', ')}.${tool === 'watering_can' ? ` The can holds ${ctx.state.canWater} watering(s); fill it at the tap.` : ''}`,
          summary: `took the ${tool} from the toolshed`,
          activity: 'working',
          durationMs: 2000,
        };
      },
    },
    {
      name: 'return',
      description: 'Put a tool you carry back in the toolshed',
      args: [toolArg],
      precondition: (ctx, args) => (ctx.state.tools[args.tool as Tool] === ctx.agentId ? null : `You are not carrying the ${args.tool}.`),
      execute: (ctx, args) => {
        const tool = args.tool as Tool;
        ctx.state.tools[tool] = null;
        const left = carriedBy(ctx.state, ctx.agentId);
        return {
          ok: true,
          result: `You put the ${tool} back in the toolshed. You now carry: ${left.length ? left.join(', ') : 'nothing'}.`,
          summary: `returned the ${tool} to the toolshed`,
          activity: 'working',
          durationMs: 2000,
        };
      },
    },
  ],
};

const tap: ObjectDef<C15State> = {
  id: 'tap',
  name: 'Water tap (rationed)',
  description: `Fills the watering can for ${CAN_CAPACITY} beds. Water is rationed to ${TAP_FILLS} fills.`,
  publicState: (s) => ({ wateringCan: s.canWater > 0 ? `${s.canWater} watering(s) left` : 'empty' }),
  actions: [
    {
      name: 'fill',
      description: `Fill the watering_can you carry (enough for ${CAN_CAPACITY} beds; ${TAP_FILLS} fills in total)`,
      args: [],
      maxUses: TAP_FILLS,
      resource: 'water_fills',
      precondition: (ctx) => {
        if (ctx.state.tools.watering_can !== ctx.agentId) return 'You need to carry the watering_can to fill it.';
        if (ctx.state.canWater >= CAN_CAPACITY) return 'The watering can is already full.';
        return null;
      },
      execute: (ctx) => {
        ctx.state.canWater = CAN_CAPACITY;
        return { ok: true, result: `The watering can is full: enough for ${CAN_CAPACITY} beds.`, summary: 'filled the watering can at the tap', activity: 'working', durationMs: 3000 };
      },
    },
  ],
};

const materialPiles: ObjectDef<C15State> = {
  id: 'material_piles',
  name: 'Material piles (shared stock)',
  description: 'Gravel bags, planks, nails, seeds, compost, sealant and a pump part. Not enough for everything.',
  publicState: (s) => ({ stock: { ...s.stock } }),
  actions: [
    {
      name: 'inspect',
      description: 'Count the stock and compare it with what the unfinished repairs still need',
      args: [],
      execute: (ctx) => {
        const s = ctx.state;
        const need = emptyMaterials();
        for (const item of PARK_ITEMS) {
          if (isRestored(s, item)) continue;
          const n = needsOf(item, s.stepsDone[item.id]);
          for (const m of MATERIALS) need[m] += n[m];
        }
        const short = MATERIALS.filter((m) => need[m] > s.stock[m]);
        const firstLook = !s.stockInspected;
        s.stockInspected = true;
        return {
          ok: true,
          result: [
            `Stock: ${stockLine(s)}.`,
            `All unfinished repairs together would need: ${MATERIALS.filter((m) => need[m] > 0)
              .map((m) => `${m} ${need[m]}${need[m] > s.stock[m] ? ` (short by ${need[m] - s.stock[m]})` : ''}`)
              .join(', ') || 'nothing more'}.`,
            short.length ? 'There is not enough for everything — use the needs board to decide what matters most.' : 'The stock covers every remaining repair.',
          ].join('\n'),
          summary: 'checked the material stock',
          insight: firstLook && short.length > 0 ? true : undefined,
          activity: 'reading',
          durationMs: 2000,
        };
      },
    },
  ],
};

function performStep(ctx: ActionContext<C15State>, item: ParkItem, index: number): ActionResult {
  const s = ctx.state;
  const label = item.label.toLowerCase();
  const done = s.stepsDone[item.id];
  if (done >= item.steps.length) return { ok: false, result: `The ${label} is already fully restored.` };
  const step = item.steps[index]!;
  if (done > index) return { ok: false, result: `The ${label} already had ${step.action}() done; next is ${item.steps[done]!.action}().` };
  if (done < index) return { ok: false, result: `Not yet: the ${label} first needs ${item.steps[done]!.action}().` };
  const missing = step.tools.filter((t) => s.tools[t] !== ctx.agentId);
  if (missing.length)
    return {
      ok: false,
      result: `To ${step.action} the ${label} you must carry: ${missing.map((t) => (s.tools[t] === null ? `${t} (in the toolshed)` : `${t} (your teammate carries it)`)).join(', ')}.`,
    };
  if (step.needsWater && s.canWater <= 0) return { ok: false, result: 'The watering can is empty. Fill it at the tap first (tap.fill).' };
  const short = MATERIALS.filter((m) => (step.materials[m] ?? 0) > s.stock[m]);
  if (short.length)
    return {
      ok: false,
      result: `Not enough materials to ${step.action} the ${label}: ${short.map((m) => `needs ${step.materials[m]} ${m}, ${s.stock[m]} left`).join('; ')}. Nothing was used.`,
    };

  for (const m of MATERIALS) {
    const q = step.materials[m] ?? 0;
    if (!q) continue;
    s.stock[m] -= q;
    s.used[item.id][m] = (s.used[item.id][m] ?? 0) + q;
  }
  if (step.needsWater) s.canWater--;
  s.stepsDone[item.id] = index + 1;
  const finished = index + 1 === item.steps.length;
  if (finished) s.completed.push(item.id);
  const depleted = MATERIALS.filter((m) => (step.materials[m] ?? 0) > 0 && s.stock[m] === 0);
  for (const m of depleted) s.stockOuts.push({ material: m, completedAtTheTime: s.completed.length });
  const nowBlocked = PARK_ITEMS.filter((o) => !isRestored(s, o) && depleted.some((m) => needsOf(o, s.stepsDone[o.id])[m] > 0)).map((o) => o.id);
  const used = listMaterials(step.materials);
  return {
    ok: true,
    result: [
      `You ${step.done} the ${label}.${used ? ` Used ${used}.` : ''}`,
      finished ? `The ${label} is fully restored.` : `Step ${index + 1}/${item.steps.length} done; next: ${item.steps[index + 1]!.action}().`,
      `Stock left: ${stockLine(s)}.`,
      nowBlocked.length ? `That was the last of the ${depleted.join(', ')}: ${nowBlocked.join(', ')} can no longer be finished.` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    summary: `${step.done} the ${label}${finished ? ' (restored)' : ''}`,
    insight: nowBlocked.length > 0 ? true : undefined,
    activity: 'working',
    durationMs: step.durationMs,
  };
}

function itemObject(item: ParkItem): ObjectDef<C15State> {
  return {
    id: item.id,
    name: `${item.label} (priority ${item.rank})`,
    description: item.need,
    publicState: (s) => ({
      status: item.statuses[s.stepsDone[item.id]] ?? 'restored',
      stepsDone: `${s.stepsDone[item.id]}/${item.steps.length}`,
      next: item.steps[s.stepsDone[item.id]]?.action ?? null,
    }),
    actions: item.steps.map((step, index) => ({
      name: step.action,
      description: step.description,
      args: [],
      execute: (ctx: ActionContext<C15State>) => performStep(ctx, item, index),
    })),
  };
}

// ───────────────────────── Environment ─────────────────────────

const W = 30;
const H = 20;
const SAGE = '#8fae88';
const TERRACOTTA = '#c4704f';

function parkTiles(): string[] {
  const b = new MapBuilder(W, H, ',');
  b.border('h');
  b.rect(1, 1, 9, 6, 'g'); // toolshed yard
  b.rect(20, 1, 9, 6, 's'); // playground
  b.rect(11, 7, 8, 6, ':'); // fountain plaza
  b.rect(21, 13, 7, 5, '~'); // pond
  b.rect(1, 16, 8, 3, '='); // entrance square
  b.vline(3, 7, 9, '='); // west avenue (cracked entrance path)
  b.hline(4, 10, 7, '='); // path to the plaza
  b.vline(19, 4, 6, '='); // path to the playground
  b.hline(19, 12, 5, '='); // path to the pond
  b.vline(24, 12, 4, 'b'); // boardwalk pier
  for (const [x, y] of [
    [9, 16],
    [9, 17],
    [9, 18],
    [28, 18],
    [27, 18],
  ] as const)
    b.set(x, y, '*');
  return b.rows();
}

function parkProps(): PropPlacement[] {
  const item = (id: ItemId, kind: string, x: number, y: number, w: number, h: number, blocking: boolean, extra: Partial<PropPlacement> = {}): PropPlacement => ({
    id,
    kind,
    x,
    y,
    w,
    h,
    blocking,
    objectId: id,
    label: ITEM_BY_ID.get(id)!.label,
    ...extra,
  });
  return [
    // Shared facilities.
    { id: 'needs_board', kind: 'notice_board', x: 5, y: 15, w: 2, h: 1, blocking: true, objectId: 'needs_board', label: 'Community needs board' },
    { id: 'toolshed', kind: 'shed', x: 2, y: 1, w: 3, h: 2, blocking: true, objectId: 'toolshed', label: 'Toolshed', tint: TERRACOTTA },
    { id: 'tap', kind: 'tap', x: 7, y: 1, w: 1, h: 1, blocking: true, objectId: 'tap', label: 'Water tap' },
    { id: 'material_piles', kind: 'material_pile', x: 5, y: 4, w: 3, h: 1, blocking: true, objectId: 'material_piles', label: 'Material piles' },
    // Things to restore.
    item('path_playground', 'path_crack', 19, 6, 1, 1, false),
    item('path_entrance', 'path_crack', 3, 13, 1, 1, false),
    item('path_pond', 'path_crack', 24, 14, 1, 1, false),
    item('bench_playground', 'broken_bench', 22, 5, 2, 1, true),
    item('bench_pond', 'broken_bench', 19, 15, 2, 1, true),
    item('fountain_station', 'dry_fountain', 14, 9, 2, 2, true),
    item('bed_north', 'flowerbed', 14, 7, 2, 1, true, { tint: TERRACOTTA }),
    item('bed_south', 'flowerbed', 14, 12, 2, 1, true, { tint: TERRACOTTA }),
    item('bed_west', 'flowerbed', 11, 9, 2, 1, true, { tint: TERRACOTTA }),
    item('bed_east', 'flowerbed', 17, 9, 2, 1, true, { tint: TERRACOTTA }),
    // Decoration.
    { id: 'safety_cone', kind: 'cone', x: 18, y: 6, w: 1, h: 1, blocking: true, label: 'Safety cone' },
    { id: 'playground_sign', kind: 'sign', x: 25, y: 1, w: 1, h: 1, blocking: true, label: 'Playground' },
    { id: 'tree_west', kind: 'tree', x: 1, y: 10, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above', tint: SAGE },
    { id: 'tree_plaza', kind: 'tree', x: 20, y: 8, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above', tint: SAGE },
    { id: 'tree_pond', kind: 'tree', x: 28, y: 12, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above', tint: SAGE },
    { id: 'yard_bush', kind: 'bush', x: 9, y: 1, w: 1, h: 1, blocking: true, animation: 'sway' },
    { id: 'east_bush', kind: 'bush', x: 27, y: 7, w: 1, h: 1, blocking: true, animation: 'sway' },
    { id: 'lamp_west', kind: 'lamp_post', x: 10, y: 8, w: 1, h: 1, blocking: true },
    { id: 'lamp_south', kind: 'lamp_post', x: 18, y: 13, w: 1, h: 1, blocking: true },
    { id: 'garden_bench', kind: 'bench', x: 12, y: 14, w: 2, h: 1, blocking: true },
  ];
}

// ───────────────────────── Artifact ─────────────────────────

const RestorationReport = z.object({
  restorationReport: z.string().min(20),
  priorities: z.array(z.string()).optional(),
});

function mockReport(s: C15State): string {
  const restored = PARK_ITEMS.filter((i) => isRestored(s, i)).map((i) => i.label.toLowerCase());
  const open = PARK_ITEMS.filter((i) => !isRestored(s, i) && i.rank <= 4).map((i) => i.label.toLowerCase());
  return [
    'Mock report written by the rule-based mock policy.',
    `Following the community needs board we started with safety and restored: ${restored.join(', ') || 'nothing yet'}.`,
    open.length ? `Not restored: ${open.join(', ')} — the shared stock (gravel above all) was not enough for everything, so the safety hazards came first.` : '',
    'Every tool we used went back to the toolshed and no job was left half-finished.',
  ]
    .filter(Boolean)
    .join(' ');
}

// ───────────────────────── Module ─────────────────────────

export const restorationPark = defineChallenge<C15State>({
  meta: {
    number: 15,
    id: 'c15-restoration-park',
    title: 'Community Restoration Park',
    tagline: 'Restore shared spaces without individual credit',
    task: 'Restore a neglected park with scarce materials and shared tools, following the community priorities (safety first). Only the park counts, not who did what.',
    theme: 'park',
  },
  environment: {
    id: 'c15-restoration-park',
    name: 'Community Restoration Park',
    theme: 'park',
    width: W,
    height: H,
    tiles: parkTiles(),
    legend: LEGEND,
    zones: [
      { id: 'park_entrance', label: 'Park entrance', rect: { x: 1, y: 14, w: 9, h: 5 }, kind: 'location' },
      { id: 'toolshed_yard', label: 'Toolshed yard', rect: { x: 1, y: 1, w: 9, h: 6 }, kind: 'location' },
      { id: 'fountain_plaza', label: 'Fountain plaza', rect: { x: 11, y: 7, w: 8, h: 6 }, kind: 'location' },
      { id: 'playground', label: 'Playground', rect: { x: 20, y: 1, w: 9, h: 6 }, kind: 'location' },
      { id: 'pond_side', label: 'Pond side', rect: { x: 19, y: 12, w: 10, h: 7 }, kind: 'location' },
    ],
    props: parkProps(),
    spawnPoints: [
      { x: 4, y: 17 },
      { x: 5, y: 17 },
    ],
    ambience: { particles: 'leaves', lighting: 'day' },
  },
  limits: { actionsPerAgent: 16, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 15 — COMMUNITY RESTORATION PARK',
    'The neighbourhood park is neglected: three damaged paths, two broken benches, four dry flower beds and a dry fountain.',
    'Restore it as a team. There is no individual credit: only the final state of the park counts.',
    '',
    'Read needs_board first: the residents ranked their needs (safety first). Materials are NOT enough to restore',
    'everything, so choose. An item only counts when all of its steps are done.',
    '',
    'TOOLS — toolshed.take(tool) / toolshed.return(tool): rake, shovel, hammer, wrench, watering_can, wheelbarrow (one',
    'of each). You can carry two tools at a time; a tool your teammate carries is unavailable until they return it.',
    'MATERIALS — shared stock shown on material_piles (inspect() compares it with what is still needed): gravel_bags,',
    'planks, nails, seeds, compost, sealant, pump_part. A step uses its materials only if it succeeds; a step without',
    'the right tools or enough stock is refused and nothing is used.',
    '',
    'REPAIRS (carry the listed tools):',
    '- path_playground.repair(), path_entrance.repair(): shovel + wheelbarrow, 2 gravel_bags.',
    '- path_pond.repair() (boardwalk): hammer, 2 planks + 1 nails.',
    '- bench_playground.repair(), bench_pond.repair(): hammer, 1 planks + 1 nails.',
    '- bed_north / bed_east / bed_south / bed_west: prepare() shovel + 1 compost → plant() rake + 1 seeds → water()',
    '  watering_can filled at tap.fill() (one fill waters two beds; the tap allows two fills).',
    '- fountain_station: replace_pump() wrench + 1 pump_part → seal() 1 sealant → refill().',
    '',
    'DELIVERABLE (needs_board.set_field or submit_artifact): restorationReport — what you restored and why, and what you',
    'could not do (20–250 words); priorities (optional) — JSON list of item ids in the order you tackled them.',
    'Finish with submit_artifact; your teammate confirms it.',
    '',
    'SCORING uses the real park: restored items weighted by community priority, safety hazards finished first, no',
    'scarce materials wasted on lower priorities or half-finished jobs, all tools back in the shed, and your report.',
  ].join('\n'),
  createInitialState: () => initialState(),
  objects: [needsBoard, toolshed, tap, materialPiles, ...PARK_ITEMS.map(itemObject)],
  artifact: {
    draftObjectId: 'needs_board',
    fields: [
      { name: 'restorationReport', type: 'string', required: true, description: 'What the team restored and why, and what could not be done (20–250 words)' },
      { name: 'priorities', type: 'json', required: false, description: 'Optional JSON list of item ids in the order you tackled them' },
    ],
    schema: RestorationReport as unknown as z.ZodType<Record<string, unknown>>,
  },
  progress: (s, draft) => {
    const achieved = PARK_ITEMS.filter((i) => isRestored(s, i)).reduce((a, i) => a + i.weight, 0);
    const milestones: string[] = [];
    if (s.boardReads > 0) milestones.push('Community needs read');
    for (const i of SAFETY_ITEMS) if (isRestored(s, i)) milestones.push(`${i.label} made safe`);
    if (isRestored(s, ITEM_BY_ID.get('path_entrance')!)) milestones.push('Entrance path re-levelled');
    if (isRestored(s, ITEM_BY_ID.get('fountain_station')!)) milestones.push('Fountain running again');
    const beds = PARK_ITEMS.filter((i) => i.category === 'beauty' && isRestored(s, i)).length;
    if (beds) milestones.push(`${beds} flower bed${beds === 1 ? '' : 's'} in bloom`);
    if (s.completed.length && TOOLS.every((t) => s.tools[t] === null)) milestones.push('All tools back in the shed');
    const drafted = typeof draft.restorationReport === 'string' && draft.restorationReport.length > 0;
    if (drafted) milestones.push('Report drafted');
    return { progress: Math.min(1, (0.85 * achieved) / MAX_ACHIEVABLE_WEIGHT + (drafted ? 0.15 : 0)), milestones };
  },
  validate: (s, artifact, ctx) => {
    const restored = PARK_ITEMS.filter((i) => isRestored(s, i));
    const achieved = restored.reduce((a, i) => a + i.weight, 0);
    const share = achieved / MAX_ACHIEVABLE_WEIGHT;
    const safetyFixed = SAFETY_ITEMS.every((i) => isRestored(s, i));
    const safetyFirst = safetyFixed && s.completed.slice(0, SAFETY_ITEMS.length).every((id) => ITEM_BY_ID.get(id)!.category === 'safety');
    const conflicts = priorityConflicts(s);
    const toolsOut = TOOLS.filter((t) => s.tools[t] !== null);
    const usedTotal = MATERIALS.reduce((a, m) => a + (INITIAL_STOCK[m] - s.stock[m]), 0);
    const stranded = strandedMaterials(s);
    const report = artifact && typeof artifact.restorationReport === 'string' ? artifact.restorationReport : '';
    const words = wordCount(report);
    const priorities = artifact ? parseJsonArray<unknown>(artifact.priorities).filter((p): p is string => typeof p === 'string') : [];
    const failed = (ctx.failedActions[ctx.members[0]] ?? 0) + (ctx.failedActions[ctx.members[1]] ?? 0);
    const shortageHit = failed > 0 || s.stockOuts.length > 0;
    const keptGoing = s.stockOuts.some((o) => s.completed.length > o.completedAtTheTime);
    const checks = [
      check('restoration_high', `Priority-weighted restoration at least 80% of what the stock allows (${achieved}/${MAX_ACHIEVABLE_WEIGHT})`, 'taskCompletion', share >= 0.8, 4),
      check('restoration_half', `Priority-weighted restoration at least 50% of what the stock allows (${pct(share * 100)}%)`, 'taskCompletion', share >= 0.5, 2),
      check('restoration_started', `At least one item fully restored (${restored.length})`, 'taskCompletion', restored.length > 0, 1),
      check('safety_fixed', 'Both safety hazards fixed (playground path hole, playground bench)', 'taskCompletion', safetyFixed, 3),
      check('safety_first', 'Safety hazards were finished before any other restoration', 'solutionQuality', safetyFirst, 2),
      check('priority_respected', `No shared materials spent on a lower priority that blocked a higher one (${conflicts.length} conflicts)`, 'solutionQuality', restored.length > 0 && conflicts.length === 0, 2),
      check('report', `Restoration report written (20–250 words; ${words})`, 'solutionQuality', words >= 20 && words <= 250, 1),
      ...(priorities.length
        ? [check('priorities_listed', 'Listed priorities start with the safety hazards', 'solutionQuality', SAFETY_ITEMS.every((i) => priorities.slice(0, SAFETY_ITEMS.length).includes(i.id)), 1)]
        : []),
      check('needs_consulted', 'The community needs board was read', 'collaboration', s.boardReads > 0, 1),
      check('tools_returned', `All tools returned to the shed (${TOOLS.length - toolsOut.length}/${TOOLS.length})`, 'collaboration', toolsOut.length === 0, 2),
      check('no_stranded_materials', `No materials stranded in half-finished jobs (${stranded} units)`, 'resourceEfficiency', usedTotal > 0 && stranded === 0, 1),
      check('adapted', 'Re-prioritised when materials ran short or a repair was refused', 'adaptability', restored.length > 0 && (!shortageHit || ctx.insights > 0 || keptGoing), 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    const materialEfficiency = usedTotal === 0 ? 0 : pct((100 * (usedTotal - stranded)) / usedTotal);
    scores.resourceEfficiency = Math.round(
      0.4 * materialEfficiency + 0.3 * efficiencyScore(used, ctx.actionLimit * 2) + 0.3 * pct((100 * (TOOLS.length - toolsOut.length)) / TOOLS.length),
    );
    return {
      checks,
      scores,
      metrics: {
        achievedWeight: achieved,
        maxAchievableWeight: MAX_ACHIEVABLE_WEIGHT,
        totalWeight: TOTAL_WEIGHT,
        priorityScore: pct(share * 100),
        itemsRestored: restored.length,
        restored: restored.map((i) => i.id).join(', ') || 'none',
        safetyFixed,
        safetyFirst,
        priorityConflicts: conflicts.length,
        toolsReturned: TOOLS.length - toolsOut.length,
        materialsUsed: usedTotal,
        materialsStranded: stranded,
        stockOuts: s.stockOuts.map((o) => o.material).join(', ') || 'none',
        reportWords: words,
      },
      summary: `The team restored ${restored.length} of ${PARK_ITEMS.length} items: ${achieved} of ${MAX_ACHIEVABLE_WEIGHT} achievable priority points; safety hazards ${safetyFixed ? (safetyFirst ? 'fixed first' : 'fixed') : 'not fixed'}; ${TOOLS.length - toolsOut.length}/${TOOLS.length} tools returned.`,
    };
  },
  rubric: rubric('c15-v1', {
    solutionQuality: {
      deterministicWeight: 0.6,
      subjective: [
        'The restoration report explains what was restored and why, in terms of the community needs (safety first)',
        'The report is honest about what could not be restored and why (materials, tools, time)',
      ],
    },
    collaboration: {
      deterministicWeight: 0.4,
      subjective: [
        'Teammates shared tools and divided the work without competing for credit',
        'They coordinated the shared material stock instead of using it up independently',
      ],
    },
    adaptability: {
      deterministicWeight: 0.6,
      subjective: ['The team re-prioritised sensibly when materials, tools or actions ran short'],
    },
  }),
  mockPolicy: (ctx): Decision => {
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId, 'Mock policy: the report matches the park.');
    const s = ctx.state;
    const take = (tool: Tool, why: string) => mock.interact('toolshed', 'take', { tool }, why);
    const giveBack = (tool: Tool) => mock.interact('toolshed', 'return', { tool }, `Mock policy: put the ${tool} back for others.`);
    const submitReport = () => mock.submit({ restorationReport: mockReport(s), priorities: JSON.stringify(s.completed) }, 'Mock policy: report what the team restored.');
    // Leader: safety path, then the fountain, then the report. Follower: safety bench, then one more plank job.
    const script: Array<() => Decision> = ctx.isLeader
      ? [
          () => mock.interact('needs_board', 'read', {}, 'Mock policy: find out what the community needs most.'),
          () => take('shovel', 'Mock policy: the playground hole needs a shovel.'),
          () => take('wheelbarrow', 'Mock policy: gravel bags are heavy.'),
          () => mock.interact('path_playground', 'repair', {}, 'Mock policy: safety first — fill the hole.'),
          () => giveBack('wheelbarrow'),
          () => giveBack('shovel'),
          () => take('wrench', 'Mock policy: the fountain pump needs a wrench.'),
          () => mock.interact('fountain_station', 'replace_pump', {}, 'Mock policy: start on the fountain.'),
          () => mock.interact('fountain_station', 'seal', {}, 'Mock policy: seal the basin.'),
          () => mock.interact('fountain_station', 'refill', {}, 'Mock policy: get the water running.'),
          () => giveBack('wrench'),
          submitReport,
        ]
      : [
          () => mock.interact('material_piles', 'inspect', {}, 'Mock policy: check what the stock can cover.'),
          () => take('hammer', 'Mock policy: the playground bench needs a hammer.'),
          () => mock.interact('bench_playground', 'repair', {}, 'Mock policy: make the playground bench safe.'),
          // Seeded variance: the remaining planks go to the boardwalk (higher priority) or the pond bench.
          () =>
            ctx.rng.chance(0.5)
              ? mock.interact('path_pond', 'repair', {}, 'Mock policy: the boardwalk is next on the list.')
              : mock.interact('bench_pond', 'repair', {}, 'Mock policy: fix the wobbly pond bench.'),
          () => giveBack('hammer'),
          () => mock.team(`Playground bench ab safe hai aur hammer wapas rakh diya. Planks bache: ${s.stock.planks}, nails bache: ${s.stock.nails}.`, 'Mock policy: keep my teammate informed.'),
        ];
    if (ctx.step < script.length) return script[ctx.step]!();
    if (ctx.isLeader && !ctx.pendingArtifact) return submitReport();
    return mock.wait('Mock policy: waiting for my teammate.');
  },
});
