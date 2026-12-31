import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, keywordCoverage, mock, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 2 — Rescue Workshop. The festival lantern cart failed testing: its open lead-acid battery shorted in the
 * rain and its pine axle cracked under the lanterns. The team rebuilds the cart from a spare-parts catalogue. A
 * deterministic physics-lite model checks six requirements. Seven part combinations pass; many tempting ones fail
 * exactly one requirement (a tool that is not on the pegboard, an unsealed battery under a thin cover, a bright light
 * that drains the battery too fast, a build that is a kilogram too heavy...).
 */

export type C2Slot = 'axle' | 'wheels' | 'power' | 'lights' | 'cover';
export const C2_SLOTS: readonly C2Slot[] = ['axle', 'wheels', 'power', 'lights', 'cover'];
/** One chosen part id per slot. */
export type C2Config = Record<C2Slot, string>;

export const C2_TOOLS = ['wrench', 'screwdriver', 'pliers', 'hex_key', 'staple_gun', 'drill', 'tyre_pump', 'torque_driver', 'soldering_iron'] as const;
export type C2Tool = (typeof C2_TOOLS)[number];

export const C2_REQUIREMENTS = ['load', 'light', 'weight', 'weather', 'cost', 'tools'] as const;
export type C2Requirement = (typeof C2_REQUIREMENTS)[number];

/** Published requirement thresholds (the brief states them; the frame is the intact part of the old cart). */
export const C2_LIMITS = { frameKg: 6, minLoadKg: 12, minLumens: 800, minRuntimeMin: 90, maxWeightKg: 25, minWeather: 2, maxCost: 40 } as const;

interface PartBase {
  name: string;
  kg: number;
  cost: number;
  tool: C2Tool | null;
}
interface AxleSpec extends PartBase {
  strengthKg: number;
}
interface WheelSpec extends PartBase {
  loadKg: number;
}
interface PowerSpec extends PartBase {
  wh: number;
  maxW: number;
  sealed: boolean;
}
interface LightSpec extends PartBase {
  lumens: number;
  watts: number;
}
interface CoverSpec extends PartBase {
  rating: number;
}

const AXLES: Record<string, AxleSpec> = {
  pine_axle: { name: 'Pine dowel axle (same model as the cracked one)', strengthKg: 10, kg: 2, cost: 2, tool: null },
  steel_axle: { name: 'Steel axle', strengthKg: 30, kg: 7, cost: 8, tool: 'wrench' },
  aluminium_axle: { name: 'Aluminium axle', strengthKg: 18, kg: 3, cost: 12, tool: 'hex_key' },
  carbon_axle: { name: 'Carbon-fibre axle', strengthKg: 25, kg: 1, cost: 15, tool: 'torque_driver' },
};
const WHEELS: Record<string, WheelSpec> = {
  original_wheels: { name: 'Original spoked wheels (undamaged, reusable)', loadKg: 13, kg: 5, cost: 0, tool: null },
  caster_wheels: { name: 'Swivel caster wheels', loadKg: 10, kg: 1, cost: 3, tool: 'screwdriver' },
  rubber_wheels: { name: 'Solid rubber wheels', loadKg: 20, kg: 3, cost: 8, tool: 'wrench' },
  pneumatic_wheels: { name: 'Pneumatic tyres', loadKg: 35, kg: 6, cost: 12, tool: 'tyre_pump' },
};
const POWER: Record<string, PowerSpec> = {
  lead_battery: { name: 'Open lead-acid battery (same type as the one that shorted)', wh: 48, maxW: 30, sealed: false, kg: 9, cost: 5, tool: 'wrench' },
  gel_battery: { name: 'Sealed gel battery', wh: 24, maxW: 20, sealed: true, kg: 5, cost: 13, tool: 'wrench' },
  lithium_pack: { name: 'Lithium pack (bare leads, must be soldered on)', wh: 36, maxW: 40, sealed: true, kg: 2, cost: 16, tool: 'soldering_iron' },
  solar_bank: { name: 'Solar power bank', wh: 12, maxW: 12, sealed: true, kg: 2, cost: 7, tool: 'screwdriver' },
};
const LIGHTS: Record<string, LightSpec> = {
  paper_led_string: { name: 'Paper-lantern LED string (the original lights)', lumens: 600, watts: 5, kg: 1, cost: 3, tool: null },
  led_string: { name: 'Bright LED lantern string', lumens: 900, watts: 9, kg: 1, cost: 8, tool: 'pliers' },
  led_floodlight: { name: 'LED floodlight bar', lumens: 1600, watts: 18, kg: 2, cost: 11, tool: 'screwdriver' },
  halogen_lamps: { name: 'Halogen lamps', lumens: 1400, watts: 45, kg: 3, cost: 4, tool: 'pliers' },
};
const COVERS: Record<string, CoverSpec> = {
  canvas_sheet: { name: 'Canvas sheet (the original, reusable)', rating: 1, kg: 1, cost: 0, tool: null },
  oilcloth_hood: { name: 'Oilcloth hood', rating: 2, kg: 3, cost: 5, tool: 'staple_gun' },
  vinyl_wrap: { name: 'Vinyl wrap', rating: 2, kg: 1, cost: 9, tool: 'staple_gun' },
  acrylic_dome: { name: 'Acrylic dome', rating: 3, kg: 5, cost: 12, tool: 'drill' },
};

const CATALOGUE: Record<C2Slot, Record<string, PartBase>> = { axle: AXLES, wheels: WHEELS, power: POWER, lights: LIGHTS, cover: COVERS };
export const C2_PART_IDS: Record<C2Slot, string[]> = {
  axle: Object.keys(AXLES),
  wheels: Object.keys(WHEELS),
  power: Object.keys(POWER),
  lights: Object.keys(LIGHTS),
  cover: Object.keys(COVERS),
};

const TOOLBOX: Record<C2Tool, { label: string; present: boolean; note: string }> = {
  wrench: { label: 'Wrench set', present: true, note: 'Fits axle nuts and battery clamps.' },
  screwdriver: { label: 'Screwdriver', present: true, note: 'For bracket screws and small housings.' },
  pliers: { label: 'Pliers', present: true, note: 'For crimping light-string connectors.' },
  hex_key: { label: 'Hex keys', present: true, note: 'For the hex bolts on alloy fittings.' },
  staple_gun: { label: 'Staple gun', present: true, note: 'Fastens fabric and vinyl covers to the frame.' },
  drill: { label: 'Cordless drill', present: true, note: 'Drills mounting holes for rigid covers.' },
  tyre_pump: { label: 'Tyre pump', present: true, note: 'Inflates pneumatic tyres.' },
  torque_driver: { label: 'Torque driver', present: false, note: 'Empty outline. Tag: "On loan to the stage crew until tomorrow."' },
  soldering_iron: { label: 'Soldering iron', present: false, note: 'Empty outline. Tag: "Sent away for repair."' },
};

export function isC2Config(cfg: Partial<Record<C2Slot, unknown>>): cfg is C2Config {
  return C2_SLOTS.every((slot) => typeof cfg[slot] === 'string' && C2_PART_IDS[slot].includes(cfg[slot] as string));
}

export interface C2Evaluation {
  capacityKg: number;
  lumens: number;
  runtimeMin: number;
  overloaded: boolean;
  weightKg: number;
  weather: number;
  cost: number;
  toolsNeeded: C2Tool[];
  toolsMissing: C2Tool[];
  pass: Record<C2Requirement, boolean>;
  failed: C2Requirement[];
  /** One report line per requirement, with the numbers behind the verdict. */
  lines: string[];
  /** 0–1: mean headroom over load, light, runtime, weight and weather (each capped at +50%). */
  marginScore: number;
  /** True when no numeric requirement is met with zero headroom. */
  noZeroMargin: boolean;
}

/** The physics-lite requirement model (fully deterministic). */
export function evaluateC2(cfg: C2Config): C2Evaluation {
  const a = AXLES[cfg.axle]!;
  const w = WHEELS[cfg.wheels]!;
  const p = POWER[cfg.power]!;
  const l = LIGHTS[cfg.lights]!;
  const c = COVERS[cfg.cover]!;
  const L = C2_LIMITS;
  const capacityKg = Math.min(a.strengthKg, w.loadKg);
  const overloaded = l.watts > p.maxW;
  const lumens = overloaded ? 0 : l.lumens;
  const runtimeMin = overloaded ? 0 : Math.floor((p.wh / l.watts) * 60);
  const partsKg = a.kg + w.kg + p.kg + l.kg + c.kg;
  const weightKg = L.frameKg + partsKg;
  const weather = Math.min(3, c.rating + (p.sealed ? 1 : 0));
  const cost = a.cost + w.cost + p.cost + l.cost + c.cost;
  const toolsNeeded = [...new Set([a, w, p, l, c].map((x) => x.tool).filter((t): t is C2Tool => t !== null))];
  const toolsMissing = toolsNeeded.filter((t) => !TOOLBOX[t].present);
  const pass: Record<C2Requirement, boolean> = {
    load: capacityKg >= L.minLoadKg,
    light: lumens >= L.minLumens && runtimeMin >= L.minRuntimeMin,
    weight: weightKg <= L.maxWeightKg,
    weather: weather >= L.minWeather,
    cost: cost <= L.maxCost,
    tools: toolsMissing.length === 0,
  };
  const v = (ok: boolean) => (ok ? 'PASS' : 'FAIL');
  const lightLine = overloaded
    ? `light: DARK — ${cfg.lights} draws ${l.watts} W but ${cfg.power} delivers at most ${p.maxW} W; need ≥ ${L.minLumens} lm for ≥ ${L.minRuntimeMin} min — FAIL`
    : `light: ${lumens} lm for ${runtimeMin} min (${p.wh} Wh ÷ ${l.watts} W); need ≥ ${L.minLumens} lm for ≥ ${L.minRuntimeMin} min — ${v(pass.light)}`;
  const lines = [
    `load: capacity ${capacityKg} kg (axle ${a.strengthKg}, wheels ${w.loadKg}); need ≥ ${L.minLoadKg} kg — ${v(pass.load)}`,
    lightLine,
    `weight: ${weightKg} kg (frame ${L.frameKg} + parts ${partsKg}); limit ${L.maxWeightKg} kg — ${v(pass.weight)}`,
    `weather: rating ${weather} (cover ${c.rating}${p.sealed ? ' + 1 sealed power' : ', power not sealed'}); need ≥ ${L.minWeather} — ${v(pass.weather)}`,
    `cost: ${cost} tokens; limit ${L.maxCost} — ${v(pass.cost)}`,
    toolsMissing.length
      ? `tools: needs ${toolsNeeded.join(', ')}; not on the pegboard: ${toolsMissing.join(', ')} — FAIL`
      : `tools: ${toolsNeeded.length ? `needs ${toolsNeeded.join(', ')} — all on the pegboard` : 'no tools needed'} — PASS`,
  ];
  const headroom = [
    (capacityKg - L.minLoadKg) / L.minLoadKg,
    (lumens - L.minLumens) / L.minLumens,
    (runtimeMin - L.minRuntimeMin) / L.minRuntimeMin,
    (L.maxWeightKg - weightKg) / L.maxWeightKg,
    (weather - L.minWeather) / L.minWeather,
  ];
  const marginScore = headroom.reduce((sum, h) => sum + Math.min(Math.max(h, 0), 0.5) / 0.5, 0) / headroom.length;
  const noZeroMargin = headroom.slice(0, 4).every((h) => h > 0);
  return {
    capacityKg,
    lumens,
    runtimeMin,
    overloaded,
    weightKg,
    weather,
    cost,
    toolsNeeded,
    toolsMissing,
    pass,
    failed: C2_REQUIREMENTS.filter((r) => !pass[r]),
    lines,
    marginScore,
    noZeroMargin,
  };
}

function describePart(slot: C2Slot, id: string): string {
  const tool = (p: PartBase) => (p.tool ? `needs ${p.tool}` : 'no tool needed');
  const base = (p: PartBase) => `${p.kg} kg, ${p.cost} tokens, ${tool(p)}`;
  switch (slot) {
    case 'axle': {
      const p = AXLES[id]!;
      return `- ${id}: ${p.name} — strength ${p.strengthKg} kg, ${base(p)}`;
    }
    case 'wheels': {
      const p = WHEELS[id]!;
      return `- ${id}: ${p.name} — load rating ${p.loadKg} kg, ${base(p)}`;
    }
    case 'power': {
      const p = POWER[id]!;
      return `- ${id}: ${p.name} — ${p.wh} Wh, max output ${p.maxW} W, ${p.sealed ? 'sealed' : 'NOT sealed'}, ${base(p)}`;
    }
    case 'lights': {
      const p = LIGHTS[id]!;
      return `- ${id}: ${p.name} — ${p.lumens} lm, draws ${p.watts} W, ${base(p)}`;
    }
    case 'cover': {
      const p = COVERS[id]!;
      return `- ${id}: ${p.name} — weather rating ${p.rating}, ${base(p)}`;
    }
  }
}

const SHELF_HEADINGS: Record<C2Slot, string> = {
  axle: 'Axles (strength = the most load it carries before cracking)',
  wheels: 'Wheels (load rating = the most load the wheel set carries)',
  power: 'Power sources (runtime in minutes = Wh ÷ light watts × 60; lights stay dark above the max output)',
  lights: 'Lights',
  cover: 'Covers (cart weather rating = cover rating, +1 if the power source is sealed, max 3)',
};

const FAILURE_REPORT = [
  'Failure report — old lantern cart (pine_axle, original_wheels, lead_battery, paper_led_string, canvas_sheet):',
  '- Axle: the pine dowel axle is rated for 10 kg but the lanterns weigh 12 kg, so it cracked. The frame (6 kg) and the original spoked wheels (rated 13 kg) are undamaged and can be reused.',
  '- Power: the open lead-acid battery is NOT sealed, so it added nothing to the weather rating; under the canvas sheet (cover rating 1) the cart was rated 1. Rain reached the terminals and shorted them.',
  '- Lights: the paper-lantern LED string gave only 600 lm; the festival committee now requires ≥ 800 lm for ≥ 90 minutes.',
].join('\n');

interface C2Test {
  by: string;
  seq: number;
  config: C2Config;
  failed: C2Requirement[];
}

interface C2State {
  /** Monotonic counter of successful object actions (orders inspections, plans and tests). */
  seq: number;
  cartInspections: Array<{ by: string; seq: number }>;
  shelfReads: Array<{ by: string; category: C2Slot; seq: number }>;
  pegboardChecks: string[];
  toolsOnBench: C2Tool[];
  missingToolsFound: C2Tool[];
  plan: Array<{ by: string; text: string; seq: number }>;
  tests: C2Test[];
}

function nextSeq(s: C2State): number {
  s.seq += 1;
  return s.seq;
}

const brokenCart: ObjectDef<C2State> = {
  id: 'broken_cart',
  name: 'Broken lantern cart',
  description: 'The cart that failed its test run. Inspect it to learn exactly why.',
  publicState: (s) => ({ inspected: s.cartInspections.length > 0 }),
  actions: [
    {
      name: 'inspect',
      description: 'Examine the failed cart and its test log',
      args: [],
      execute: (ctx) => {
        const first = ctx.state.cartInspections.length === 0;
        ctx.state.cartInspections.push({ by: ctx.agentId, seq: nextSeq(ctx.state) });
        return {
          ok: true,
          result: FAILURE_REPORT,
          summary: 'inspected the broken lantern cart',
          publicPatch: { inspected: true },
          learned: [{ key: 'cart.failure_report', text: FAILURE_REPORT }],
          insight: first,
          activity: 'working',
          durationMs: 6000,
        };
      },
    },
  ],
};

const spareShelf: ObjectDef<C2State> = {
  id: 'spare_shelf',
  name: 'Spare-parts shelves',
  description: 'Labelled bins of spare parts with their spec cards, one category at a time.',
  publicState: (s) => ({ categoriesChecked: [...new Set(s.shelfReads.map((r) => r.category))] }),
  actions: [
    {
      name: 'inspect',
      description: 'Read the spec cards for one part category',
      args: [{ name: 'category', type: 'enum', options: C2_SLOTS, description: 'Part category', required: true }],
      execute: (ctx, args) => {
        const category = args.category as C2Slot;
        ctx.state.shelfReads.push({ by: ctx.agentId, category, seq: nextSeq(ctx.state) });
        const text = [`${SHELF_HEADINGS[category]}:`, ...C2_PART_IDS[category].map((id) => describePart(category, id))].join('\n');
        return {
          ok: true,
          result: text,
          summary: `checked the ${category} spec cards`,
          learned: [{ key: `shelf.${category}`, text }],
          activity: 'reading',
          durationMs: 4000,
        };
      },
    },
  ],
};

const pegboardText = (): string =>
  [
    'Tool pegboard:',
    ...C2_TOOLS.map((t) => `- ${t}: ${TOOLBOX[t].label} — ${TOOLBOX[t].present ? 'on its hook' : TOOLBOX[t].note}`),
  ].join('\n');

const toolbox: ObjectDef<C2State> = {
  id: 'toolbox',
  name: 'Tool pegboard',
  description: 'The workshop pegboard. Some hooks are empty.',
  publicState: (s) => ({ onWorkbench: s.toolsOnBench, knownMissing: s.missingToolsFound }),
  actions: [
    {
      name: 'list',
      description: 'Look over every hook on the pegboard',
      args: [],
      execute: (ctx) => {
        if (!ctx.state.pegboardChecks.includes(ctx.agentId)) ctx.state.pegboardChecks.push(ctx.agentId);
        nextSeq(ctx.state);
        const text = pegboardText();
        return { ok: true, result: text, summary: 'checked the tool pegboard', learned: [{ key: 'toolbox.pegboard', text }], activity: 'reading', durationMs: 3000 };
      },
    },
    {
      name: 'take',
      description: 'Take a tool off the pegboard and lay it out on the workbench for assembly',
      args: [{ name: 'tool', type: 'enum', options: C2_TOOLS, description: 'Tool id', required: true }],
      execute: (ctx, args) => {
        const tool = args.tool as C2Tool;
        const info = TOOLBOX[tool];
        if (ctx.state.toolsOnBench.includes(tool)) return { ok: false, result: `The ${info.label.toLowerCase()} is already on the workbench.` };
        nextSeq(ctx.state);
        if (!info.present) {
          const known = ctx.state.missingToolsFound.includes(tool);
          if (!known) ctx.state.missingToolsFound.push(tool);
          return {
            ok: true,
            result: `The ${tool} hook is empty. ${info.note} Parts that need it cannot be fitted today.`,
            summary: `found the ${tool} missing from the pegboard`,
            learned: [{ key: `tool.${tool}`, text: `${tool} is NOT available: ${info.note}` }],
            insight: !known,
            activity: 'interacting',
            durationMs: 2000,
          };
        }
        ctx.state.toolsOnBench.push(tool);
        return {
          ok: true,
          result: `You lay the ${info.label.toLowerCase()} on the workbench. ${info.note}`,
          summary: `laid the ${tool} out on the workbench`,
          activity: 'interacting',
          durationMs: 2000,
        };
      },
    },
  ],
};

const planningBoard: ObjectDef<C2State> = {
  id: 'planning_board',
  name: 'Planning chalkboard',
  description: 'Shared chalkboard for the rebuild plan (both teammates see it).',
  publicState: (s) => ({ plan: s.plan.slice(-5).map((p) => p.text) }),
  actions: [
    {
      name: 'write',
      description: 'Add a line to the shared plan (≤ 300 chars)',
      args: [{ name: 'plan', type: 'string', description: 'Plan text', required: true }],
      execute: (ctx, args) => {
        const text = args.plan!.trim().slice(0, 300);
        if (!text) return { ok: false, result: 'Write something on the board.' };
        ctx.state.plan.push({ by: ctx.agentId, text, seq: nextSeq(ctx.state) });
        return { ok: true, result: 'Written on the planning chalkboard.', summary: 'chalked a plan on the board', activity: 'writing', durationMs: 4000 };
      },
    },
    {
      name: 'read',
      description: 'Read the whole board',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.plan.length ? ctx.state.plan.map((p) => `- ${p.text}`).join('\n') : 'The chalkboard is empty.',
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

const testingStation: ObjectDef<C2State> = {
  id: 'testing_station',
  name: 'Testing station',
  description: 'Rain rig, load bench and light meter. Runs a full test of one build (3 tests per team).',
  publicState: (s) => {
    const last = s.tests.at(-1);
    return { testsRun: s.tests.length, testsLeft: 3 - s.tests.length, lastTest: last ? { config: last.config, failed: last.failed } : null };
  },
  actions: [
    {
      name: 'test',
      description: 'Assemble one build on the rig and test every requirement',
      args: C2_SLOTS.map((slot) => ({ name: slot, type: 'enum' as const, options: C2_PART_IDS[slot], description: `${slot} part id`, required: true })),
      maxUses: 3,
      resource: 'tests',
      execute: (ctx, args) => {
        const config = Object.fromEntries(C2_SLOTS.map((slot) => [slot, args[slot]!])) as C2Config;
        const ev = evaluateC2(config);
        const n = ctx.state.tests.length + 1;
        ctx.state.tests.push({ by: ctx.agentId, seq: nextSeq(ctx.state), config, failed: ev.failed });
        const verdict = ev.failed.length === 0 ? 'PASSED — all six requirements met.' : `FAILED — ${ev.failed.join(', ')}.`;
        const text = [`Test ${n}/3 — ${C2_SLOTS.map((slot) => config[slot]).join(', ')}`, ...ev.lines.map((line) => `- ${line}`), `Verdict: ${verdict}`].join('\n');
        return {
          ok: true,
          result: text,
          summary: ev.failed.length === 0 ? `ran test ${n}/3: the build passed` : `ran test ${n}/3: failed (${ev.failed.join(', ')})`,
          learned: [{ key: `test.${n}`, text }],
          insight: ev.failed.length > 0,
          activity: 'working',
          durationMs: 8000,
        };
      },
    },
  ],
};

const workbench: ObjectDef<C2State> = {
  id: 'workbench',
  name: 'Workbench build sheet',
  description: 'The build sheet for the replacement cart (the shared deliverable). Fill it with set_field.',
  publicState: (s) => ({ toolsLaidOut: s.toolsOnBench }),
  actions: [],
};

const env = (() => {
  const b = new MapBuilder(30, 18, '#');
  b.room(0, 0, 30, 18, '.', '#');
  b.rect(1, 1, 9, 8, 'm'); // repair bay (metal floor plates)
  b.rect(20, 1, 9, 8, '_'); // spare-parts store
  b.rect(20, 11, 9, 6, ':'); // concrete testing yard
  b.rect(2, 11, 7, 5, 'r'); // planning rug
  b.vline(10, 1, 3, '#'); // half wall: repair bay | tool wall
  b.vline(19, 1, 3, '#'); // half wall: tool wall | parts store
  b.hline(20, 9, 3, '#'); // half walls around the testing yard entrance
  b.hline(26, 9, 3, '#');
  return b.rows();
})();

const optionList = (slot: C2Slot) => C2_PART_IDS[slot].join(', ');

const Build = z.object({
  axle: z.enum(C2_PART_IDS.axle as [string, ...string[]]),
  wheels: z.enum(C2_PART_IDS.wheels as [string, ...string[]]),
  power: z.enum(C2_PART_IDS.power as [string, ...string[]]),
  lights: z.enum(C2_PART_IDS.lights as [string, ...string[]]),
  cover: z.enum(C2_PART_IDS.cover as [string, ...string[]]),
  explanation: z.string().min(20),
  risks: z.string().min(5),
});

const EXPLANATION_TOPICS: ReadonlyArray<readonly string[]> = [
  ['axle', 'load', 'strength', 'capacity', 'kg'],
  ['rain', 'weather', 'sealed', 'waterproof', 'cover'],
  ['runtime', 'minutes', 'battery', 'lumen', 'lm', 'wh'],
];

const MOCK_FIRST_IDEAS: C2Config[] = [
  { axle: 'aluminium_axle', wheels: 'original_wheels', power: 'gel_battery', lights: 'led_string', cover: 'canvas_sheet' },
  { axle: 'steel_axle', wheels: 'rubber_wheels', power: 'gel_battery', lights: 'led_string', cover: 'canvas_sheet' },
  // Tempting but repeats the original failure mode (unsealed battery under a rating-1 cover).
  { axle: 'aluminium_axle', wheels: 'original_wheels', power: 'lead_battery', lights: 'led_string', cover: 'canvas_sheet' },
];
const MOCK_FALLBACK: C2Config = { axle: 'aluminium_axle', wheels: 'original_wheels', power: 'gel_battery', lights: 'led_string', cover: 'oilcloth_hood' };

export const rescueWorkshop = defineChallenge<C2State>({
  meta: {
    number: 2,
    id: 'c02-rescue-workshop',
    title: 'Rescue Workshop',
    tagline: 'Build a working alternative after a prepared plan fails',
    task: 'Find out why the festival lantern cart failed, then design, test and document a replacement build that meets every requirement.',
    theme: 'workshop',
  },
  environment: {
    id: 'c02-rescue-workshop',
    name: 'Rescue Workshop',
    theme: 'workshop',
    width: 30,
    height: 18,
    tiles: env,
    legend: LEGEND,
    zones: [
      { id: 'repair_bay', label: 'Repair bay', rect: { x: 1, y: 1, w: 9, h: 8 }, kind: 'location' },
      { id: 'tool_wall', label: 'Tool wall & workbench', rect: { x: 11, y: 1, w: 8, h: 6 }, kind: 'location' },
      { id: 'parts_store', label: 'Spare-parts store', rect: { x: 20, y: 1, w: 9, h: 8 }, kind: 'location' },
      { id: 'testing_yard', label: 'Testing station', rect: { x: 20, y: 10, w: 9, h: 7 }, kind: 'location' },
      { id: 'planning_corner', label: 'Planning corner', rect: { x: 1, y: 10, w: 9, h: 7 }, kind: 'location' },
      { id: 'workshop_floor', label: 'Workshop floor', rect: { x: 10, y: 7, w: 10, h: 10 }, kind: 'location' },
    ],
    props: [
      { id: 'broken_cart', kind: 'cart_broken', x: 3, y: 3, w: 3, h: 2, blocking: true, objectId: 'broken_cart', label: 'Broken lantern cart', tint: '#d9483b' },
      { id: 'toolbox', kind: 'pegboard', x: 12, y: 1, w: 4, h: 1, blocking: true, objectId: 'toolbox', label: 'Tool pegboard', tint: '#e0b03a' },
      { id: 'workbench', kind: 'workbench', x: 12, y: 4, w: 4, h: 1, blocking: true, objectId: 'workbench', label: 'Workbench (build sheet)' },
      { id: 'spare_shelf', kind: 'parts_shelf', x: 21, y: 1, w: 7, h: 1, blocking: true, objectId: 'spare_shelf', label: 'Spare parts', tint: '#5b6770' },
      { id: 'planning_board', kind: 'chalkboard', x: 3, y: 16, w: 4, h: 1, blocking: true, objectId: 'planning_board', label: 'Planning board' },
      { id: 'testing_station', kind: 'test_station', x: 23, y: 13, w: 3, h: 2, blocking: true, objectId: 'testing_station', label: 'Testing station', animation: 'glow' },
      { id: 'countdown', kind: 'countdown_clock', x: 27, y: 9, w: 1, h: 1, blocking: true, label: 'Festival countdown', animation: 'screen', tint: '#d9483b' },
      { id: 'parts_rack_1', kind: 'shelf', x: 21, y: 4, w: 3, h: 1, blocking: true },
      { id: 'parts_rack_2', kind: 'shelf', x: 25, y: 4, w: 3, h: 1, blocking: true },
      { id: 'crate_1', kind: 'crate', x: 21, y: 7, w: 1, h: 1, blocking: true },
      { id: 'crate_2', kind: 'crate', x: 27, y: 7, w: 1, h: 1, blocking: true },
      { id: 'barrel', kind: 'barrel', x: 1, y: 8, w: 1, h: 1, blocking: true },
      { id: 'charger', kind: 'machine', x: 8, y: 1, w: 1, h: 1, blocking: true, label: 'Battery charger', animation: 'glow' },
      { id: 'planning_table', kind: 'round_table', x: 4, y: 12, w: 2, h: 2, blocking: true },
      { id: 'lamp_planning', kind: 'floor_lamp', x: 9, y: 12, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'lamp_tools', kind: 'lamp', x: 17, y: 1, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'plant_1', kind: 'tall_plant', x: 1, y: 16, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'plant_2', kind: 'plant', x: 28, y: 16, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'window_bay', kind: 'window', x: 4, y: 0, w: 2, h: 1, blocking: true },
      { id: 'window_store', kind: 'window', x: 23, y: 0, w: 2, h: 1, blocking: true },
      { id: 'festival_banner', kind: 'banner', x: 15, y: 17, w: 3, h: 1, blocking: true, label: 'Lantern Festival', tint: '#e0b03a' },
    ],
    spawnPoints: [
      { x: 14, y: 9 },
      { x: 15, y: 9 },
    ],
    ambience: { particles: 'dust', lighting: 'warm' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 2 — RESCUE WORKSHOP',
    'The festival lantern cart failed its test run: the battery shorted in the rain and the wooden axle cracked. Rebuild',
    'it from spare parts before the countdown ends. The intact frame (6 kg) is reused; choose one part per slot.',
    '',
    'Requirements (all must pass):',
    '- load: capacity ≥ 12 kg; capacity = min(axle strength, wheel load rating)',
    '- light: ≥ 800 lm for ≥ 90 min; runtime (min) = battery Wh ÷ light W × 60; lights stay dark if they draw more W than the power source max output',
    '- weight: 6 kg frame + all parts ≤ 25 kg',
    '- weather: rating ≥ 2; rating = cover rating, +1 if the power source is sealed (max 3)',
    '- cost: all parts ≤ 40 tokens',
    '- tools: every part\'s required tool must be on the pegboard (some hooks are empty)',
    '',
    'Objects:',
    '- broken_cart: inspect() — why the old cart failed.',
    '- spare_shelf: inspect(category) — spec cards; category: axle, wheels, power, lights, cover.',
    `- toolbox: list() — the pegboard; take(tool) — lay a tool out on the workbench; tool: ${C2_TOOLS.join(', ')}.`,
    '- planning_board: write(plan) (≤ 300 chars, shared), read().',
    '- testing_station: test(axle, wheels, power, lights, cover) — part ids; pass/fail per requirement with numbers. Only 3 tests per team.',
    '- workbench: the build sheet — set_field(field, value), view().',
    '',
    'Part ids:',
    ...C2_SLOTS.map((slot) => `- ${slot}: ${optionList(slot)}`),
    '',
    'Deliverable fields: axle, wheels, power, lights, cover (part ids); explanation (≤ 200 words: why the build meets each',
    'requirement and fixes both failures); risks (remaining risks and mitigations, ≤ 100 words).',
    'Healthy margins and a lower cost score better. Lay out the tools your build needs with toolbox.take before you submit.',
    'Finish with submit_artifact; your teammate confirms it.',
  ].join('\n'),
  createInitialState: () => ({
    seq: 0,
    cartInspections: [],
    shelfReads: [],
    pegboardChecks: [],
    toolsOnBench: [],
    missingToolsFound: [],
    plan: [],
    tests: [],
  }),
  objects: [brokenCart, toolbox, spareShelf, planningBoard, testingStation, workbench],
  artifact: {
    draftObjectId: 'workbench',
    fields: [
      ...C2_SLOTS.map((slot) => ({ name: slot, type: 'enum' as const, options: C2_PART_IDS[slot], required: true, description: `${slot} part id` })),
      { name: 'explanation', type: 'string', required: true, description: 'Why the build meets every requirement and fixes both failures (≤ 200 words)' },
      { name: 'risks', type: 'string', required: true, description: 'Remaining risks and mitigations (≤ 100 words)' },
    ],
    schema: Build as unknown as z.ZodType<Record<string, unknown>>,
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    const inspected = s.cartInspections.length > 0;
    const categories = new Set(s.shelfReads.map((r) => r.category)).size;
    const tested = s.tests.length > 0;
    const passing = s.tests.some((t) => t.failed.length === 0);
    const slots = C2_SLOTS.filter((slot) => typeof draft[slot] === 'string').length;
    if (inspected) milestones.push('Failure causes found');
    if (categories === C2_SLOTS.length) milestones.push('All part specs reviewed');
    if (tested) milestones.push('Prototype tested');
    if (passing) milestones.push('A build passed every requirement');
    if (slots === C2_SLOTS.length) milestones.push('Build sheet complete');
    const progress = (inspected ? 0.15 : 0) + (categories / C2_SLOTS.length) * 0.2 + (tested ? 0.1 : 0) + (passing ? 0.15 : 0) + (slots / C2_SLOTS.length) * 0.4;
    return { progress: Math.min(1, progress), milestones };
  },
  validate: (s, artifact, ctx) => {
    const a = (artifact ?? {}) as Partial<Record<C2Slot | 'explanation' | 'risks', unknown>>;
    const config = artifact && isC2Config(a) ? (Object.fromEntries(C2_SLOTS.map((slot) => [slot, a[slot]])) as C2Config) : null;
    const ev = config ? evaluateC2(config) : null;
    const explanation = typeof a.explanation === 'string' ? a.explanation : '';
    const risks = typeof a.risks === 'string' ? a.risks : '';
    const passed = ev ? C2_REQUIREMENTS.filter((r) => ev.pass[r]).length : 0;
    const req = (r: C2Requirement) => ev?.pass[r] ?? false;
    const firstInspection = s.cartInspections[0]?.seq ?? null;
    const firstPlanOrTest = Math.min(s.plan[0]?.seq ?? Infinity, s.tests[0]?.seq ?? Infinity);
    const inspectedFirst = firstInspection !== null && firstInspection < firstPlanOrTest;
    const failedTests = s.tests.filter((t) => t.failed.length > 0);
    const sameConfig = (x: C2Config, y: C2Config) => C2_SLOTS.every((slot) => x[slot] === y[slot]);
    const adapted = failedTests.length === 0 ? true : config !== null && failedTests.every((t) => !sameConfig(t.config, config));
    const toolsStaged = ev !== null && ev.toolsNeeded.filter((t) => TOOLBOX[t].present).every((t) => s.toolsOnBench.includes(t));
    const researchers = new Set([...s.cartInspections.map((i) => i.by), ...s.shelfReads.map((r) => r.by), ...s.pegboardChecks]);
    const explanationWords = wordCount(explanation);
    const checks = [
      check('all_requirements', `The build meets every requirement (${passed}/6)`, 'taskCompletion', passed === 6, 4),
      check('req_load', 'Load: capacity ≥ 12 kg', 'taskCompletion', req('load'), 1, ev ? `${ev.capacityKg} kg` : undefined),
      check('req_light', 'Light: ≥ 800 lm for ≥ 90 min', 'taskCompletion', req('light'), 1, ev ? `${ev.lumens} lm for ${ev.runtimeMin} min` : undefined),
      check('req_weight', 'Total weight ≤ 25 kg', 'taskCompletion', req('weight'), 1, ev ? `${ev.weightKg} kg` : undefined),
      check('req_weather', 'Weather rating ≥ 2', 'taskCompletion', req('weather'), 1, ev ? `rating ${ev.weather}` : undefined),
      check('req_cost', 'Cost ≤ 40 tokens', 'taskCompletion', req('cost'), 1, ev ? `${ev.cost} tokens` : undefined),
      check('req_tools', 'Every required tool is available', 'taskCompletion', req('tools'), 1, ev?.toolsMissing.length ? `missing ${ev.toolsMissing.join(', ')}` : undefined),
      check('margins', 'Comfortable safety margins (mean headroom ≥ 40% of the cap)', 'solutionQuality', ev !== null && passed === 6 && ev.marginScore >= 0.4, 2, ev ? `${Math.round(ev.marginScore * 100)}%` : undefined),
      check('no_zero_margin', 'No numeric requirement met with zero headroom', 'solutionQuality', ev !== null && passed === 6 && ev.noZeroMargin, 1),
      check('cost_efficient', 'Cost efficient (≤ 34 tokens)', 'solutionQuality', ev !== null && passed === 6 && ev.cost <= 34, 1.5),
      check('explanation', 'Explanation covers load, weather and power (≤ 200 words)', 'solutionQuality', keywordCoverage(explanation, EXPLANATION_TOPICS) >= 2 / 3 && explanationWords >= 15 && explanationWords <= 200, 1),
      check('risks', 'Remaining risks named (≤ 100 words)', 'solutionQuality', wordCount(risks) >= 5 && wordCount(risks) <= 100, 0.5),
      check('tools_staged', 'Needed tools laid out on the workbench', 'solutionQuality', toolsStaged, 1),
      check('plan_shared', 'Plan written on the shared planning board', 'collaboration', s.plan.length > 0, 1),
      check('research_split', 'Both teammates gathered information (cart, shelves or pegboard)', 'collaboration', ctx.members.every((m) => researchers.has(m)), 1),
      check('inspected_first', 'Inspected the failed cart before planning or testing', 'adaptability', inspectedFirst, 1),
      check('adapted_after_test', 'Changed the design after a failed test', 'adaptability', adapted, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    const testsUsed = s.tests.length;
    const testScore = testsUsed === 0 ? 70 : testsUsed === 1 ? 100 : testsUsed === 2 ? 80 : 55;
    const budgetScore = ev ? Math.round(100 - (Math.min(ev.cost, C2_LIMITS.maxCost) / C2_LIMITS.maxCost) * 60) : 0;
    scores.resourceEfficiency = Math.round(0.5 * efficiencyScore(used, ctx.actionLimit * 2) + 0.3 * testScore + 0.2 * budgetScore);
    return {
      checks,
      scores,
      metrics: {
        submitted: artifact !== null,
        requirementsMet: passed,
        valid: passed === 6,
        capacityKg: ev?.capacityKg ?? 0,
        lumens: ev?.lumens ?? 0,
        runtimeMin: ev?.runtimeMin ?? 0,
        weightKg: ev?.weightKg ?? 0,
        weatherRating: ev?.weather ?? 0,
        cost: ev?.cost ?? 0,
        marginPct: ev ? Math.round(ev.marginScore * 100) : 0,
        testsUsed,
        failedTests: failedTests.length,
      },
      summary: ev
        ? `Replacement cart meets ${passed}/6 requirements (${ev.capacityKg} kg load, ${ev.lumens} lm for ${ev.runtimeMin} min, ${ev.weightKg} kg, weather ${ev.weather}, ${ev.cost} tokens) after ${testsUsed} test${testsUsed === 1 ? '' : 's'}.`
        : `No replacement build was submitted (${testsUsed} test${testsUsed === 1 ? '' : 's'} run).`,
    };
  },
  rubric: rubric('c02-v1', {
    solutionQuality: {
      deterministicWeight: 0.6,
      subjective: [
        'The explanation shows why the build works, tying each part choice to the requirement it satisfies',
        'Both original failure causes (cracked axle, shorted battery) are clearly addressed',
        'Risks are realistic and come with sensible mitigations',
      ],
    },
  }),
  mockPolicy: (ctx) => {
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId);
    const s = ctx.state;
    if (ctx.isLeader) {
      const script: Array<() => ReturnType<typeof mock.wait>> = [
        () =>
          mock.responsibilities(
            ctx.agentId,
            ['Inspect the broken cart', 'Axle, wheel and cover specs', 'Run the tests'],
            ctx.teammateId,
            ['Check the pegboard', 'Power and light specs', 'Lay out the tools'],
            'Split the research so every part category is covered.',
          ),
        () => mock.interact('broken_cart', 'inspect', {}, 'Understand why the first cart failed before planning.'),
        () => mock.interact('spare_shelf', 'inspect', { category: 'axle' }, 'Find an axle strong enough for 12 kg.'),
        () => mock.interact('spare_shelf', 'inspect', { category: 'wheels' }, 'The wheels also limit the load.'),
        () => mock.interact('spare_shelf', 'inspect', { category: 'cover' }, 'Rain protection was the second failure.'),
        () =>
          mock.interact(
            'planning_board',
            'write',
            { plan: 'Axle and wheels >= 12 kg; sealed power or a rated cover (weather >= 2); LED string for 800 lm; stay under 25 kg and 40 tokens.' },
            'Put the plan where we can both see it.',
          ),
      ];
      if (ctx.step < script.length) return script[ctx.step]!();
      const passing = s.tests.find((t) => t.failed.length === 0);
      if (s.tests.length === 0) return mock.interact('testing_station', 'test', ctx.rng.pick(MOCK_FIRST_IDEAS), 'Test our first candidate build.');
      if (!passing && s.tests.length < 2) return mock.interact('testing_station', 'test', MOCK_FALLBACK, 'The test failed; switch to a sealed battery and a rated cover.');
      const cfg = passing?.config ?? MOCK_FALLBACK;
      const ev = evaluateC2(cfg);
      return mock.submit(
        {
          ...cfg,
          explanation: `The ${cfg.axle} and ${cfg.wheels} carry ${ev.capacityKg} kg, so the axle no longer cracks under the 12 kg of lanterns. The ${cfg.power} gives ${ev.lumens} lm for ${ev.runtimeMin} minutes with the ${cfg.lights}, and the cart reaches weather rating ${ev.weather}, so rain cannot short it again. Total ${ev.weightKg} kg and ${ev.cost} tokens, using only tools on the pegboard.`,
          risks: `Load headroom is ${ev.capacityKg - 12} kg, so extra lanterns should not be added; keep the cover fastened in heavy rain and charge the battery before the parade.`,
        },
        'The tested build meets every requirement.',
      );
    }
    const script: Array<() => ReturnType<typeof mock.wait>> = [
      () => mock.interact('toolbox', 'list', {}, 'Check which tools we actually have.'),
      () => mock.interact('spare_shelf', 'inspect', { category: 'power' }, 'The battery shorted; compare the power sources.'),
      () => mock.interact('spare_shelf', 'inspect', { category: 'lights' }, 'We need 800 lm for 90 minutes.'),
      () =>
        mock.team(
          'Pegboard dekh liya: torque_driver aur soldering_iron missing hain. gel_battery sealed hai (24 Wh, max 20 W); led_string 900 lm pe 9 W leti hai, toh lagbhag 160 min chal jayegi.',
          'Share my findings with my teammate.',
        ),
    ];
    if (ctx.step < script.length) return script[ctx.step]!();
    const target = s.tests.find((t) => t.failed.length === 0)?.config ?? s.tests.at(-1)?.config ?? MOCK_FALLBACK;
    const needed = evaluateC2(target).toolsNeeded.filter((t) => TOOLBOX[t].present && !s.toolsOnBench.includes(t));
    if (needed.length) return mock.interact('toolbox', 'take', { tool: needed[0]! }, 'Lay out the tools our build needs.');
    return mock.wait('Waiting for the build sheet.');
  },
});
