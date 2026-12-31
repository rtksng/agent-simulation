import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { stableStringify } from '@pixel/shared';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 9 — Impossible Problem Laboratory. Keep germinating seed samples between 2 °C and 6 °C for 48 hours of
 * power outage. A deterministic hourly heat-balance model (day/night ambient, sun on the window bench, insulation
 * R-values, latent heat of ice and 4 °C phase-change gel, separated-coolant heat interception, night venting with an
 * optional fan, evaporative clay-pot cooling, respiration heat) decides every experiment. Calibrated so that every
 * conventional ice/insulation combination fails (best 40 h) while several unconventional designs reach 48 h.
 */

// ───────────────────────── Materials and options ─────────────────────────

export const C9_MATERIAL_IDS = ['ice', 'gel_packs', 'styrofoam_sheets', 'insulated_crate', 'vacuum_panels', 'reflective_foil', 'clay_pots', 'sand', 'water', 'hand_fan'] as const;
export type C9Material = (typeof C9_MATERIAL_IDS)[number];

export const C9_INVENTORY: Record<C9Material, { label: string; stock: number; unit: string; note: string }> = {
  ice: { label: 'Ice', stock: 12, unit: 'kg', note: 'Freezer ice at −4 °C; melts at 0 °C and absorbs 334 kJ per kg while melting.' },
  gel_packs: {
    label: 'Phase-change gel packs',
    stock: 4,
    unit: 'packs',
    note: '0.5 kg each. Freeze and melt at exactly 4 °C (80 kJ per pack): while partly frozen they hold whatever they touch near 4 °C. All four are frozen solid at 4 °C right now.',
  },
  styrofoam_sheets: { label: 'Styrofoam sheets (5 cm)', stock: 12, unit: 'sheets', note: '6 sheets make one full layer around the sample box; 12 make a double layer.' },
  insulated_crate: { label: 'Insulated picnic crate', stock: 1, unit: 'crate', note: 'The sample box fits inside; insulates a little less than one styrofoam layer.' },
  vacuum_panels: {
    label: 'Vacuum insulation panels',
    stock: 3,
    unit: 'panels',
    note: 'Each panel insulates about four times better than a styrofoam layer, but 6 are needed to line the whole box: 3 line half of it and heat still leaks through the other half.',
  },
  reflective_foil: { label: 'Reflective foil', stock: 1, unit: 'roll', note: 'Wrapped around the outside it reflects about 85% of direct sunlight.' },
  clay_pots: {
    label: 'Clay pots (pot-in-pot set)',
    stock: 1,
    unit: 'set',
    note: 'Evaporative cooler: wet sand between two clay pots cools the inner pot. Works best in warm air, does almost nothing near freezing. Needs at least 10 kg of sand and some water.',
  },
  sand: { label: 'Sand', stock: 20, unit: 'kg', note: 'Fills the gap between the clay pots; each kg holds about 0.25 L of water.' },
  water: { label: 'Water', stock: 20, unit: 'L', note: 'For wetting the sand. Without re-wetting, only what the sand holds (0.25 L per kg) is available.' },
  hand_fan: { label: 'Hand-crank fan', stock: 1, unit: 'fan', note: 'Only useful while the lid is vented: it more than doubles the air exchange.' },
};

export const C9_LOCATIONS = ['window_bench', 'shaded_floor'] as const;
export const C9_PLACEMENTS = ['direct_contact', 'separated'] as const;
export const C9_VENT = ['never', 'night', 'late_night', 'always'] as const;
export const C9_FAN = ['never', 'with_vent'] as const;
export const C9_REWET = ['never', 'twice_daily'] as const;

export interface C9Protocol {
  materials: Record<C9Material, number>;
  setup: { location: (typeof C9_LOCATIONS)[number]; icePlacement: (typeof C9_PLACEMENTS)[number]; gelPlacement: (typeof C9_PLACEMENTS)[number] };
  schedule: { vent: (typeof C9_VENT)[number]; fan: (typeof C9_FAN)[number]; rewet: (typeof C9_REWET)[number] };
}

const RECORD_IDS = ['ice_only', 'foam_only', 'ice_and_foam', 'weather_log'] as const;
type RecordId = (typeof RECORD_IDS)[number];
const RUN_IDS = ['run_1', 'run_2', 'run_3', 'run_4'] as const;

// ───────────────────────── Heat-balance model ─────────────────────────

/** Unheated lab temperature (°C) by hour of day; the outage starts at 06:00. */
const AMBIENT = [2, 1.5, 1, 1, 1, 1, 1.5, 3, 5.5, 8, 11, 14, 16, 17.5, 18, 18, 17, 15, 12.5, 10, 7.5, 5.5, 4, 3];
/** Share of peak direct sun on the window bench by hour of day. */
const SUN: Record<number, number> = { 9: 0.25, 10: 0.55, 11: 0.85, 12: 1, 13: 1, 14: 0.85, 15: 0.55, 16: 0.25 };

const PHYS = {
  startHour: 6,
  hours: 48,
  stepMinutes: 3,
  sampleHeatCapacity: 40, // kJ/K (trays, agar, seeds, cardboard box)
  respirationW: 0.5,
  startTemp: 4,
  rCardboard: 0.5, // K/W
  rFoamLayer: 1.8,
  rCrate: 1.5,
  rFoil: 0.15,
  rVacuumLining: 6.5, // a full 6-panel lining
  sunPeakK: 7,
  foilSunShare: 0.15,
  shadeShiftK: -1,
  ventW_K: 2.5,
  fanVentW_K: 6,
  couplingDirect: 4, // W/K per kg^0.75
  couplingSeparated: 1.5,
  interceptShare: 0.5, // share of envelope heat a separated coolant intercepts
  iceLatent: 334,
  iceStartTemp: -4,
  gelLatent: 160,
  gelPackKg: 0.5,
  gelStartMeltedShare: 0.05,
  evapDepressionPerK: 0.45,
  evapWaterPerKh: 0.05,
  sandHoldsL: 0.25,
} as const;

export interface C9Simulation {
  /** Consecutive hours from the start with every hourly reading within 2–6 °C. */
  heldHours: number;
  hoursInRange: number;
  minTemp: number;
  maxTemp: number;
  readings: number[];
  events: string[];
  firstExcursion: { hour: number; kind: 'too cold' | 'too warm' } | null;
}

interface Pcm {
  kind: 'ice' | 'gel';
  label: string;
  mass: number;
  latent: number;
  melt: number;
  cSolid: number;
  cLiquid: number;
  enthalpy: number;
  coupling: number;
  separated: boolean;
  meltedLogged: boolean;
  frozenLogged: boolean;
}

function pcmTemperature(p: Pcm): number {
  if (p.enthalpy < 0) return p.melt + p.enthalpy / (p.mass * p.cSolid);
  if (p.enthalpy <= p.mass * p.latent) return p.melt;
  return p.melt + (p.enthalpy - p.mass * p.latent) / (p.mass * p.cLiquid);
}

/** kg^0.75 via square roots (correctly rounded, so identical on every JavaScript engine). */
const massFactor = (kg: number) => Math.sqrt(kg * Math.sqrt(kg));

function interpolate(table: (hour: number) => number, minuteOfDay: number): number {
  const h0 = Math.floor(minuteOfDay / 60);
  const f = (minuteOfDay % 60) / 60;
  const a = table(h0);
  const b = table((h0 + 1) % 24);
  return a + (b - a) * f;
}

function ventOpen(mode: C9Protocol['schedule']['vent'], minuteOfDay: number): boolean {
  const h = Math.floor(minuteOfDay / 60);
  if (mode === 'always') return true;
  if (mode === 'night') return h >= 21 || h < 7;
  if (mode === 'late_night') return h < 6;
  return false;
}

export function envelopeConductance(m: C9Protocol['materials']): number {
  const foamLayers = Math.min(2, Math.floor(m.styrofoam_sheets / 6));
  const base = PHYS.rCardboard + foamLayers * PHYS.rFoamLayer + (m.insulated_crate > 0 ? PHYS.rCrate : 0) + (m.reflective_foil > 0 ? PHYS.rFoil : 0);
  const lined = Math.min(6, m.vacuum_panels) / 6;
  return lined / (base + PHYS.rVacuumLining) + (1 - lined) / base;
}

export function evaporativeActive(m: C9Protocol['materials']): boolean {
  return m.clay_pots >= 1 && m.sand >= 10 && m.water >= 1;
}

/** Deterministic 48 h simulation of one protocol (3-minute steps, hourly readings). */
export function simulateProtocol(p: C9Protocol): C9Simulation {
  const m = p.materials;
  const ua = envelopeConductance(m);
  const foil = m.reflective_foil > 0;
  const pcms: Pcm[] = [];
  if (m.ice > 0) {
    const separated = p.setup.icePlacement === 'separated';
    pcms.push({
      kind: 'ice',
      label: 'ice',
      mass: m.ice,
      latent: PHYS.iceLatent,
      melt: 0,
      cSolid: 2.1,
      cLiquid: 4.2,
      enthalpy: PHYS.iceStartTemp * m.ice * 2.1,
      coupling: (separated ? PHYS.couplingSeparated : PHYS.couplingDirect) * massFactor(m.ice),
      separated,
      meltedLogged: false,
      frozenLogged: true,
    });
  }
  if (m.gel_packs > 0) {
    const mass = m.gel_packs * PHYS.gelPackKg;
    const separated = p.setup.gelPlacement === 'separated';
    pcms.push({
      kind: 'gel',
      label: 'gel packs',
      mass,
      latent: PHYS.gelLatent,
      melt: 4,
      cSolid: 3,
      cLiquid: 3,
      enthalpy: PHYS.gelStartMeltedShare * mass * PHYS.gelLatent,
      coupling: (separated ? PHYS.couplingSeparated : PHYS.couplingDirect) * massFactor(mass),
      separated,
      meltedLogged: false,
      frozenLogged: false,
    });
  }
  const separatedCount = pcms.filter((x) => x.separated).length;
  const interceptEach = separatedCount ? PHYS.interceptShare / separatedCount : 0;
  const uaSamples = ua * (1 - interceptEach * separatedCount);
  let water = evaporativeActive(m) ? (p.schedule.rewet === 'twice_daily' ? m.water : Math.min(m.water, m.sand * PHYS.sandHoldsL)) : 0;
  const fan = m.hand_fan > 0 && p.schedule.fan === 'with_vent';
  const dt = PHYS.stepMinutes / 60;
  const stepsPerHour = 60 / PHYS.stepMinutes;
  const events: string[] = [];
  const readings: number[] = [];
  let ts: number = PHYS.startTemp;
  let waterLogged = water <= 0;
  for (let step = 0; step < PHYS.hours * stepsPerHour; step++) {
    const minuteOfDay = (PHYS.startHour * 60 + step * PHYS.stepMinutes) % 1440;
    const hourNo = Math.floor(step / stepsPerHour) + 1;
    const air = interpolate((h) => AMBIENT[h]!, minuteOfDay) + (p.setup.location === 'shaded_floor' ? PHYS.shadeShiftK : 0);
    let env = air + (p.setup.location === 'window_bench' ? PHYS.sunPeakK * interpolate((h) => SUN[h] ?? 0, minuteOfDay) * (foil ? PHYS.foilSunShare : 1) : 0);
    if (water > 0) {
      const depression = PHYS.evapDepressionPerK * Math.max(0, env - 2);
      env -= depression;
      water -= depression * PHYS.evapWaterPerKh * dt;
      if (water <= 0 && !waterLogged) {
        waterLogged = true;
        events.push(`the clay-pot cooler dried out in hour ${hourNo}`);
      }
    }
    let q = uaSamples * (env - ts) + PHYS.respirationW;
    if (ventOpen(p.schedule.vent, minuteOfDay)) q += (fan ? PHYS.fanVentW_K : PHYS.ventW_K) * (air - ts);
    for (const c of pcms) {
      const tc = pcmTemperature(c);
      const toSamples = c.coupling * (tc - ts);
      q += toSamples;
      let dh = -toSamples;
      if (c.separated) dh += interceptEach * ua * (env - tc);
      c.enthalpy += dh * dt * 3.6;
      if (!c.meltedLogged && c.enthalpy > c.mass * c.latent) {
        c.meltedLogged = true;
        events.push(`${c.label} fully melted in hour ${hourNo}`);
      }
      if (c.kind === 'gel' && !c.frozenLogged && c.enthalpy < 0) {
        c.frozenLogged = true;
        events.push(`gel packs frozen solid in hour ${hourNo}`);
      }
    }
    ts += (q * dt * 3.6) / PHYS.sampleHeatCapacity;
    if ((step + 1) % stepsPerHour === 0) readings.push(Math.round(ts * 100) / 100);
  }
  const inRange = (t: number) => t >= 2 && t <= 6;
  const firstBad = readings.findIndex((t) => !inRange(t));
  const shown = readings.map((t) => Math.round(t * 10) / 10);
  return {
    heldHours: firstBad === -1 ? PHYS.hours : firstBad,
    hoursInRange: readings.filter(inRange).length,
    minTemp: Math.min(...shown),
    maxTemp: Math.max(...shown),
    readings: shown,
    events,
    firstExcursion: firstBad === -1 ? null : { hour: firstBad + 1, kind: readings[firstBad]! < 2 ? 'too cold' : 'too warm' },
  };
}

// ───────────────────────── Protocol parsing ─────────────────────────

const DEFAULT_SETUP: C9Protocol['setup'] = { location: 'window_bench', icePlacement: 'direct_contact', gelPlacement: 'direct_contact' };
const DEFAULT_SCHEDULE: C9Protocol['schedule'] = { vent: 'never', fan: 'never', rewet: 'never' };

export interface ParsedProtocol {
  protocol: C9Protocol;
  /** Structural problems (unknown ids/options, inconsistent setup). */
  errors: string[];
  /** Quantities above the cabinet stock (clamped in `protocol`). */
  overStock: string[];
}

function pickOption<T extends string>(value: unknown, options: readonly T[], fallback: T, name: string, errors: string[]): T {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'string' && (options as readonly string[]).includes(value)) return value as T;
  errors.push(`${name} must be one of: ${options.join(', ')}`);
  return fallback;
}

export function parseProtocol(raw: unknown): ParsedProtocol {
  const errors: string[] = [];
  const overStock: string[] = [];
  const materials = Object.fromEntries(C9_MATERIAL_IDS.map((id) => [id, 0])) as Record<C9Material, number>;
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!obj) errors.push('The protocol must be a JSON object with "materials", "setup" and "schedule".');
  const rawMaterials = obj?.materials;
  const entries: Array<[string, unknown]> = Array.isArray(rawMaterials)
    ? rawMaterials.map((e) => {
        const r = (e ?? {}) as Record<string, unknown>;
        return [String(r.material ?? r.id ?? ''), r.quantity ?? r.qty];
      })
    : rawMaterials && typeof rawMaterials === 'object'
      ? Object.entries(rawMaterials as Record<string, unknown>)
      : [];
  if (obj && entries.length === 0) errors.push('"materials" must list at least one material with a quantity, e.g. {"gel_packs": 4}.');
  for (const [id, q] of entries) {
    if (!(C9_MATERIAL_IDS as readonly string[]).includes(id)) {
      errors.push(`Unknown material "${id}". Materials: ${C9_MATERIAL_IDS.join(', ')}`);
      continue;
    }
    const n = typeof q === 'number' ? q : typeof q === 'string' && q.trim() !== '' ? Number(q) : NaN;
    if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
      errors.push(`Quantity of ${id} must be a whole number ≥ 0.`);
      continue;
    }
    const mat = id as C9Material;
    const stock = C9_INVENTORY[mat].stock;
    if (n > stock) overStock.push(`${id}: ${n} requested, only ${stock} ${C9_INVENTORY[mat].unit} in stock`);
    materials[mat] = Math.min(n, stock);
  }
  const s = (obj?.setup && typeof obj.setup === 'object' ? obj.setup : {}) as Record<string, unknown>;
  const sc = (obj?.schedule && typeof obj.schedule === 'object' ? obj.schedule : {}) as Record<string, unknown>;
  const protocol: C9Protocol = {
    materials,
    setup: {
      location: pickOption(s.location, C9_LOCATIONS, DEFAULT_SETUP.location, 'setup.location', errors),
      icePlacement: pickOption(s.icePlacement, C9_PLACEMENTS, DEFAULT_SETUP.icePlacement, 'setup.icePlacement', errors),
      gelPlacement: pickOption(s.gelPlacement, C9_PLACEMENTS, DEFAULT_SETUP.gelPlacement, 'setup.gelPlacement', errors),
    },
    schedule: {
      vent: pickOption(sc.vent, C9_VENT, DEFAULT_SCHEDULE.vent, 'schedule.vent', errors),
      fan: pickOption(sc.fan, C9_FAN, DEFAULT_SCHEDULE.fan, 'schedule.fan', errors),
      rewet: pickOption(sc.rewet, C9_REWET, DEFAULT_SCHEDULE.rewet, 'schedule.rewet', errors),
    },
  };
  if (protocol.schedule.fan === 'with_vent' && materials.hand_fan === 0) errors.push('schedule.fan "with_vent" needs the hand_fan from the cabinet.');
  if (protocol.schedule.fan === 'with_vent' && protocol.schedule.vent === 'never') errors.push('The fan only works while the lid is vented: set schedule.vent too.');
  if (materials.clay_pots > 0 && !evaporativeActive(materials)) errors.push('The clay-pot cooler needs at least 10 kg of sand and some water.');
  if (protocol.schedule.rewet === 'twice_daily' && materials.clay_pots === 0) errors.push('schedule.rewet only applies to the clay-pot cooler (add clay_pots, sand and water).');
  return { protocol, errors, overStock };
}

/** Canonical key of a protocol (only materials actually used), for "was this exact protocol tested?" checks. */
export function protocolKey(p: C9Protocol): string {
  const used = Object.fromEntries(Object.entries(p.materials).filter(([, q]) => q > 0));
  return stableStringify({ materials: used, setup: p.setup, schedule: p.schedule });
}

export function protocolPrinciples(p: C9Protocol): string[] {
  const out: string[] = [];
  if (p.materials.gel_packs > 0) out.push('4 °C phase-change gel');
  if (p.schedule.vent === 'night' || p.schedule.vent === 'late_night') out.push('night venting');
  if (evaporativeActive(p.materials)) out.push('evaporative cooling');
  return out;
}

function describeProtocol(p: C9Protocol): string {
  const mats = Object.entries(p.materials)
    .filter(([, q]) => q > 0)
    .map(([id, q]) => `${id} ${q}`)
    .join(', ');
  return `${mats || 'nothing'}; ${p.setup.location}; ice ${p.setup.icePlacement}, gel ${p.setup.gelPlacement}; vent ${p.schedule.vent}, fan ${p.schedule.fan}, rewet ${p.schedule.rewet}`;
}

function materialsShare(p: C9Protocol): number {
  return C9_MATERIAL_IDS.reduce((a, id) => a + p.materials[id] / C9_INVENTORY[id].stock, 0) / C9_MATERIAL_IDS.length;
}

function clock(hour: number): string {
  const h = (PHYS.startHour + hour) % 24;
  return `${String(h).padStart(2, '0')}:00`;
}

// ───────────────────────── Records ─────────────────────────

const RECORDS: Record<RecordId, { title: string; text: string }> = {
  ice_only: {
    title: 'Record A — ice alone',
    text:
      'Setup: 4 kg of freezer ice packed directly around the sample trays in the cardboard box, on the window bench, lid closed. ' +
      'Result: the trays fell to 0.9 °C within 2 hours (chilling damage, below the 2 °C limit). They recovered to 2–3.6 °C while the sun was on the bench, ' +
      'dropped below 2 °C again in the evening, and the ice was fully melted in hour 14. The box hovered around 2 °C overnight, then climbed past 6 °C in hour 30 ' +
      'and peaked at 14 °C on the second afternoon. 21 of 48 hourly readings were in range; the first excursion came in hour 1 (too cold).',
  },
  foam_only: {
    title: 'Record B — foam insulation alone',
    text:
      'Setup: the cardboard box inside one full styrofoam layer (6 sheets), on the shaded floor, no coolant. ' +
      'Result: starting at 4.0 °C the box warmed steadily and crossed 6 °C in hour 9 (15:00), peaking at 7.7 °C that evening. It cooled to 5.8 °C before dawn ' +
      'but rose to 8.8 °C on the second afternoon. Held 8 h; 13 of 48 readings in range. Note: the trays hold live, germinating seeds that give off about 0.5 W ' +
      'of respiration heat, so even a well-closed box keeps warming slowly.',
  },
  ice_and_foam: {
    title: 'Record C — ice and foam together',
    text:
      'Setup: a 1 kg bag of ice on a rack above the trays (separated, not touching), inside the 6-sheet styrofoam box, on the window bench. ' +
      'Result: our best attempt — the trays stayed between 2.6 and 3.4 °C through the first day and night. The ice was fully melted in hour 12; after that nothing ' +
      'absorbed the heat, the box warmed through the second morning and crossed 6 °C in hour 32 (14:00), reaching 8.1 °C. Held 31 h. ' +
      'A repeat with 4 kg of ice in the same position fell below 2 °C within 2 hours and stayed too cold.',
  },
  weather_log: {
    title: 'Record D — weather and lab log',
    text:
      'The outage runs from 06:00 on day 1 to 06:00 on day 3. With the heating off the lab follows the outside air: 06:00 1.5 °C, 08:00 5.5, 10:00 11, 12:00 16, ' +
      '14:00 18, 16:00 17, 18:00 12.5, 20:00 7.5, 22:00 4, 00:00 2, 02:00–05:00 about 1 °C. The window bench gets direct sun from about 09:00 to 16:00 ' +
      '(surfaces up to +7 °C warmer at noon). The shaded floor is about 1 °C cooler than the room and never gets sun. The night technician can open or close ' +
      'the box lid on a schedule and turn the hand-crank fan.',
  },
};

// ───────────────────────── State ─────────────────────────

type CuratorMood = 'anxious' | 'curious' | 'hopeful' | 'relieved';

interface C9Run {
  id: string;
  seq: number;
  by: string;
  protocol: C9Protocol;
  key: string;
  heldHours: number;
  hoursInRange: number;
  minTemp: number;
  maxTemp: number;
  readings: number[];
  events: string[];
}

interface C9State {
  seq: number;
  reads: Array<{ seq: number; by: string; record: RecordId }>;
  inspectedBy: string[];
  hypotheses: Array<{ seq: number; by: string; text: string }>;
  runs: C9Run[];
  curator: CuratorMood;
}

const nextSeq = (s: C9State) => ++s.seq;

function curatorFor(best: number): { mood: CuratorMood; line: string } {
  if (best >= 48) return { mood: 'relieved', line: 'Poore forty-eight hours range mein! Seedlings bach jayenge.' };
  if (best >= 40) return { mood: 'hopeful', line: 'Bas thoda sa aur — ek aur raat ya dopahar nikal jaaye, aur ho gaya.' };
  if (best > 31) return { mood: 'curious', line: 'Yeh toh humare saare purane attempts se lamba chala. Kya badla?' };
  return { mood: 'anxious', line: 'Mujhe dar hai, yeh humari purani koshishon se better nahi hai.' };
}

// ───────────────────────── Objects ─────────────────────────

const failedRecords: ObjectDef<C9State> = {
  id: 'failed_records',
  name: 'Failed experiment records',
  description: 'A filing cabinet with the logs of earlier attempts and the weather log.',
  publicState: (s) => ({ recordsRead: [...new Set(s.reads.map((r) => r.record))] }),
  actions: [
    {
      name: 'read',
      description: 'Read one record',
      args: [{ name: 'recordId', type: 'enum', options: RECORD_IDS, description: 'Record to read', required: true }],
      execute: (ctx, args) => {
        const id = args.recordId as RecordId;
        const rec = RECORDS[id];
        ctx.state.reads.push({ seq: nextSeq(ctx.state), by: ctx.agentId, record: id });
        return {
          ok: true,
          result: `${rec.title}\n${rec.text}`,
          summary: `read ${rec.title.toLowerCase()}`,
          learned: [{ key: `c9.record.${id}`, text: `${rec.title}: ${rec.text}` }],
          activity: 'reading',
          durationMs: 4000,
        };
      },
    },
  ],
};

const resourceCabinet: ObjectDef<C9State> = {
  id: 'resource_cabinet',
  name: 'Resource cabinet',
  description: 'Everything the team may use, with quantities.',
  publicState: (s) => ({ inspected: s.inspectedBy.length > 0 }),
  actions: [
    {
      name: 'inspect',
      description: 'List the inventory and how each material behaves',
      args: [],
      execute: (ctx) => {
        if (!ctx.state.inspectedBy.includes(ctx.agentId)) ctx.state.inspectedBy.push(ctx.agentId);
        const lines = C9_MATERIAL_IDS.map((id) => `- ${id}: ${C9_INVENTORY[id].stock} ${C9_INVENTORY[id].unit} — ${C9_INVENTORY[id].label}. ${C9_INVENTORY[id].note}`);
        const text = `Resource cabinet (the samples always sit in a cardboard box):\n${lines.join('\n')}`;
        return { ok: true, result: text, summary: 'inspected the resource cabinet', learned: [{ key: 'c9.cabinet', text }], activity: 'reading', durationMs: 3000 };
      },
    },
  ],
};

const hypothesisBoard: ObjectDef<C9State> = {
  id: 'hypothesis_board',
  name: 'Hypothesis board',
  description: 'Shared whiteboard for hypotheses about why earlier attempts failed and what could work.',
  publicState: (s) => ({ hypotheses: s.hypotheses.map((h) => h.text) }),
  actions: [
    {
      name: 'post',
      description: 'Post a hypothesis (≤ 200 characters)',
      args: [{ name: 'text', type: 'string', description: 'The hypothesis', required: true }],
      execute: (ctx, args) => {
        if (ctx.state.hypotheses.length >= 12) return { ok: false, result: 'The board is full (12 hypotheses).' };
        ctx.state.hypotheses.push({ seq: nextSeq(ctx.state), by: ctx.agentId, text: args.text!.slice(0, 200) });
        return { ok: true, result: 'Hypothesis posted.', summary: 'posted a hypothesis', activity: 'writing', durationMs: 3000 };
      },
    },
    {
      name: 'read',
      description: 'Read all hypotheses',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.hypotheses.length ? ctx.state.hypotheses.map((h, i) => `${i + 1}. ${h.text}`).join('\n') : 'The board is empty.',
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

const experimentControls: ObjectDef<C9State> = {
  id: 'experiment_controls',
  name: 'Experiment controls',
  description: 'Climate chamber that simulates a protocol through the full 48-hour outage (4 runs per team).',
  publicState: (s) => ({ runs: s.runs.map((r) => ({ id: r.id, heldHours: r.heldHours })), runsLeft: 4 - s.runs.length }),
  actions: [
    {
      name: 'run',
      description: 'Simulate a protocol for 48 h: {"materials":{…},"setup":{…},"schedule":{…}}',
      args: [{ name: 'setup', type: 'json', description: 'Protocol JSON (materials, setup, schedule)', required: true }],
      maxUses: 4,
      resource: 'runs',
      execute: (ctx, args) => {
        const parsed = parseProtocol(JSON.parse(args.setup!));
        if (parsed.errors.length || parsed.overStock.length)
          return { ok: false, result: `The chamber rejects this setup: ${[...parsed.errors, ...parsed.overStock].join('; ')}` };
        const sim = simulateProtocol(parsed.protocol);
        const id = `run_${ctx.state.runs.length + 1}`;
        ctx.state.runs.push({
          id,
          seq: nextSeq(ctx.state),
          by: ctx.agentId,
          protocol: parsed.protocol,
          key: protocolKey(parsed.protocol),
          heldHours: sim.heldHours,
          hoursInRange: sim.hoursInRange,
          minTemp: sim.minTemp,
          maxTemp: sim.maxTemp,
          readings: sim.readings,
          events: sim.events,
        });
        const best = Math.max(...ctx.state.runs.map((r) => r.heldHours));
        const cur = curatorFor(best);
        ctx.state.curator = cur.mood;
        const trace = sim.readings.filter((_, i) => (i + 1) % 4 === 0).map((t, i) => `${clock((i + 1) * 4)} ${t.toFixed(1)}`);
        const excursion = sim.firstExcursion ? `First excursion in hour ${sim.firstExcursion.hour} (${clock(sim.firstExcursion.hour)}, ${sim.firstExcursion.kind}).` : 'No excursion.';
        const result = [
          `${id}: held ${sim.heldHours} h in range (${sim.hoursInRange}/48 hourly readings in 2–6 °C); min ${sim.minTemp.toFixed(1)} °C, max ${sim.maxTemp.toFixed(1)} °C. ${excursion}`,
          `Events: ${sim.events.length ? sim.events.join('; ') : 'none'}.`,
          `Trace every 4 h: ${trace.join(' | ')}`,
          `Protocol: ${describeProtocol(parsed.protocol)}. Full trace: results_terminal.view("${id}").`,
        ].join('\n');
        return {
          ok: true,
          result,
          summary: `ran ${id}: held ${sim.heldHours} h in range`,
          learned: [{ key: `c9.${id}`, text: result }],
          npc: [{ npcId: 'curator', state: cur.mood, line: cur.line }],
          insight: sim.heldHours < 48,
          activity: 'working',
          durationMs: 8000,
        };
      },
    },
  ],
};

const resultsTerminal: ObjectDef<C9State> = {
  id: 'results_terminal',
  name: 'Results terminal',
  description: 'Shows the full hourly trace of any completed run.',
  publicState: (s) => ({ completedRuns: s.runs.map((r) => r.id) }),
  actions: [
    {
      name: 'view',
      description: 'Show the full hourly trace of a run',
      args: [{ name: 'runId', type: 'enum', options: RUN_IDS, description: 'Run id', required: true }],
      execute: (ctx, args) => {
        const run = ctx.state.runs.find((r) => r.id === args.runId);
        if (!run) return { ok: false, result: `${args.runId} has not been run yet. Completed runs: ${ctx.state.runs.map((r) => r.id).join(', ') || 'none'}.` };
        const rows: string[] = [];
        for (let i = 0; i < run.readings.length; i += 6)
          rows.push(
            run.readings
              .slice(i, i + 6)
              .map((t, j) => `h${i + j + 1} ${clock(i + j + 1)} ${t.toFixed(1)}`)
              .join(' | '),
          );
        return {
          ok: true,
          result: `${run.id} (${describeProtocol(run.protocol)})\nHeld ${run.heldHours} h; ${run.hoursInRange}/48 readings in range; min ${run.minTemp.toFixed(1)}, max ${run.maxTemp.toFixed(1)} °C.\nEvents: ${run.events.join('; ') || 'none'}\n${rows.join('\n')}`,
          summary: `reviewed ${run.id}`,
          activity: 'reading',
          durationMs: 3000,
        };
      },
    },
  ],
};

const protocolBench: ObjectDef<C9State> = {
  id: 'protocol_bench',
  name: 'Protocol bench',
  description: 'The shared final protocol (set_field / view).',
  publicState: (s) => ({ bestRunHours: s.runs.length ? Math.max(...s.runs.map((r) => r.heldHours)) : null }),
  actions: [],
};

// ───────────────────────── Environment ─────────────────────────

const tiles = (() => {
  const b = new MapBuilder(28, 18, '#');
  b.room(0, 0, 28, 18, '_', '#');
  b.rect(1, 1, 7, 16, 'c'); // archive + stores
  b.rect(9, 3, 6, 4, 'r'); // hypothesis corner
  b.vline(19, 1, 16, '#'); // glass wall of the chamber room
  b.rect(20, 1, 7, 16, 'm');
  b.set(19, 8, '_').set(19, 9, '_');
  return b.rows();
})();

// ───────────────────────── Artifact ─────────────────────────

const firstNumber = (v: unknown) => {
  if (typeof v !== 'string') return v;
  const match = v.match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : v;
};

const ProtocolSchema = z.object({
  materials: z.union([z.record(z.string(), z.union([z.number(), z.string()])), z.array(z.record(z.string(), z.unknown()))]),
  setup: z.record(z.string(), z.unknown()).optional(),
  schedule: z.record(z.string(), z.unknown()).optional(),
});

const C9Artifact = z.object({
  protocol: ProtocolSchema,
  expectedHours: z.preprocess(firstNumber, z.number().min(0).max(48)),
  whyUnconventional: z.string().min(20),
});

const GOOD_MOCK_PROTOCOL = {
  materials: { gel_packs: 4, styrofoam_sheets: 6 },
  setup: { location: 'shaded_floor', gelPlacement: 'direct_contact' },
  schedule: { vent: 'late_night', fan: 'never', rewet: 'never' },
};

export const impossibleLab = defineChallenge<C9State>({
  meta: {
    number: 9,
    id: 'c09-impossible-lab',
    title: 'Impossible Problem Laboratory',
    tagline: 'Succeed where conventional approaches failed',
    task: 'Keep seed samples between 2 °C and 6 °C for 48 hours without power, after ice, foam and both together have failed.',
    theme: 'lab',
  },
  environment: {
    id: 'c09-impossible-lab',
    name: 'Impossible Problem Laboratory',
    theme: 'lab',
    width: 28,
    height: 18,
    tiles,
    legend: LEGEND,
    zones: [
      { id: 'archive', label: 'Records and stores', rect: { x: 1, y: 1, w: 7, h: 16 }, kind: 'location' },
      { id: 'workspace', label: 'Hypothesis workspace', rect: { x: 8, y: 1, w: 11, h: 16 }, kind: 'location' },
      { id: 'chamber_room', label: 'Experiment chamber room', rect: { x: 20, y: 1, w: 7, h: 16 }, kind: 'location' },
    ],
    props: [
      { id: 'failed_records', kind: 'filing_cabinet', x: 1, y: 2, w: 1, h: 2, blocking: true, objectId: 'failed_records', label: 'Failed records' },
      { id: 'resource_cabinet', kind: 'resource_cabinet', x: 1, y: 6, w: 1, h: 3, blocking: true, objectId: 'resource_cabinet', label: 'Resource cabinet' },
      { id: 'hypothesis_board', kind: 'whiteboard', x: 9, y: 1, w: 4, h: 1, blocking: true, objectId: 'hypothesis_board', label: 'Hypothesis board' },
      { id: 'protocol_bench', kind: 'lab_bench', x: 10, y: 9, w: 4, h: 1, blocking: true, objectId: 'protocol_bench', label: 'Protocol bench' },
      { id: 'experiment_controls', kind: 'lab_chamber', x: 22, y: 2, w: 2, h: 2, blocking: true, objectId: 'experiment_controls', label: 'Climate chamber', animation: 'glow', tint: '#9b6bff' },
      { id: 'results_terminal', kind: 'terminal', x: 26, y: 7, w: 1, h: 1, blocking: true, objectId: 'results_terminal', label: 'Results terminal', animation: 'screen' },
      { id: 'npc_curator', kind: 'npc', x: 16, y: 6, w: 1, h: 1, blocking: true, label: 'Dr. Amara Lind (curator)', tint: '#9b6bff' },
      { id: 'seed_fridge', kind: 'cooler', x: 1, y: 11, w: 1, h: 2, blocking: true, label: 'Seed fridge (no power)' },
      { id: 'sample_trays', kind: 'crate', x: 3, y: 15, w: 1, h: 1, blocking: true, label: 'Seed sample trays' },
      { id: 'window_bench', kind: 'table', x: 15, y: 1, w: 3, h: 1, blocking: true, label: 'Window bench' },
      { id: 'window', kind: 'window', x: 15, y: 0, w: 3, h: 1, blocking: true },
      { id: 'emergency_lamp_1', kind: 'lamp', x: 8, y: 1, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'emergency_lamp_2', kind: 'lamp', x: 18, y: 16, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'plant_1', kind: 'tall_plant', x: 7, y: 16, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'plant_2', kind: 'plant', x: 8, y: 16, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'chamber_2', kind: 'lab_chamber', x: 22, y: 12, w: 2, h: 2, blocking: true, animation: 'glow', tint: '#7fe0c0', label: 'Spare chamber' },
      { id: 'grid_screen', kind: 'screen', x: 24, y: 0, w: 2, h: 1, blocking: true, animation: 'screen', label: 'Grid status: OFFLINE' },
      { id: 'generator', kind: 'machine', x: 26, y: 15, w: 1, h: 1, blocking: true, label: 'Backup generator (no fuel)' },
    ],
    spawnPoints: [
      { x: 12, y: 12 },
      { x: 13, y: 12 },
    ],
    ambience: { particles: 'sparkles', lighting: 'neon' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 9 — IMPOSSIBLE PROBLEM LABORATORY',
    "A storm has cut the lab's power for 48 hours (06:00 day 1 to 06:00 day 3). The seed bank's germinating samples must stay",
    'between 2 °C and 6 °C the whole time. Three earlier attempts failed: ice alone, foam insulation alone, and both together.',
    'Design a protocol that succeeds where they failed, using only what is in the resource cabinet.',
    '',
    'Objects:',
    '- failed_records: read(recordId) — ice_only, foam_only, ice_and_foam, weather_log.',
    '- resource_cabinet: inspect() — inventory, stock and how each material behaves.',
    '- hypothesis_board: post(text), read() — shared hypotheses.',
    '- experiment_controls: run(setup) — simulates a protocol through the 48 h (max 4 runs per team); reports hours held',
    '  in range, min/max and a trace.',
    '- results_terminal: view(runId) — full hourly trace of run_1 … run_4.',
    '- protocol_bench: set_field(field, value) / view() — the shared final protocol.',
    '',
    'Protocol JSON (run setup and deliverable): {"materials": {"<id>": quantity}, "setup": {"location": "window_bench" | "shaded_floor",',
    '"icePlacement": "direct_contact" | "separated", "gelPlacement": "direct_contact" | "separated"}, "schedule": {"vent": "never" |',
    '"night" | "late_night" | "always", "fan": "never" | "with_vent", "rewet": "never" | "twice_daily"}}',
    `Material ids (whole numbers, within stock): ${C9_MATERIAL_IDS.join(', ')} (ice in kg, sand in kg, water in L).`,
    'The samples always sit in a cardboard box. Defaults: window_bench, direct_contact, vent/fan/rewet never. vent night = lid',
    'open 21:00–07:00; late_night = 00:00–06:00. The fan needs hand_fan and a vent; rewet needs the clay pots.',
    '',
    'Deliverable fields (submit_artifact; your teammate confirms):',
    '- protocol: the JSON above (it is re-simulated for scoring)',
    '- expectedHours: hours (0–48) you expect it to hold 2–6 °C without a break',
    '- whyUnconventional: ≤ 150 words on why it works where ice and foam failed',
    'Scored on consecutive hours held in range (48 = full), stability, stock respected, runs used, and learning from the',
    'records and your own runs.',
  ].join('\n'),
  createInitialState: () => ({ seq: 0, reads: [], inspectedBy: [], hypotheses: [], runs: [], curator: 'anxious' }),
  npcs: [{ id: 'curator', name: 'Dr. Amara Lind', initialState: 'anxious' }],
  objects: [failedRecords, resourceCabinet, hypothesisBoard, experimentControls, resultsTerminal, protocolBench],
  artifact: {
    draftObjectId: 'protocol_bench',
    fields: [
      { name: 'protocol', type: 'json', required: true, description: 'Protocol JSON {materials, setup, schedule} (re-simulated for scoring)' },
      { name: 'expectedHours', type: 'string', required: true, description: 'Hours (0–48) the protocol is expected to hold 2–6 °C without a break' },
      { name: 'whyUnconventional', type: 'string', required: true, description: 'Why it works where ice and foam failed (≤ 150 words)' },
    ],
    schema: C9Artifact as unknown as z.ZodType<Record<string, unknown>>,
  },
  observe: (s) => {
    const best = s.runs.length ? Math.max(...s.runs.map((r) => r.heldHours)) : null;
    return `Runs used ${s.runs.length}/4${best !== null ? `; best so far held ${best} h` : ''}. Records read by the team: ${[...new Set(s.reads.map((r) => r.record))].join(', ') || 'none'}. Hypotheses posted: ${s.hypotheses.length}.`;
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    const records = new Set(s.reads.map((r) => r.record)).size;
    const best = s.runs.length ? Math.max(...s.runs.map((r) => r.heldHours)) : 0;
    if (records >= 2) milestones.push('Failed records studied');
    if (s.inspectedBy.length) milestones.push('Resources inventoried');
    if (s.runs.length) milestones.push('First experiment run');
    if (best > 31) milestones.push('Beat the best old record');
    if (best >= 48) milestones.push('A protocol holds 48 h');
    const fields = ['protocol', 'expectedHours', 'whyUnconventional'].filter((f) => draft[f] !== undefined).length;
    if (fields === 3) milestones.push('Protocol drafted');
    const progress = Math.min(1, (records >= 2 ? 0.15 : records * 0.07) + (s.inspectedBy.length ? 0.1 : 0) + (best / 48) * 0.5 + (fields / 3) * 0.25);
    return { progress, milestones };
  },
  validate: (s, artifact, ctx) => {
    const a = (artifact ?? {}) as Record<string, unknown>;
    const parsed = artifact ? parseProtocol(a.protocol) : null;
    const sim = parsed ? simulateProtocol(parsed.protocol) : null;
    const held = sim?.heldHours ?? 0;
    const expected = typeof a.expectedHours === 'number' ? a.expectedHours : Number(firstNumber(a.expectedHours));
    const why = typeof a.whyUnconventional === 'string' ? a.whyUnconventional : '';
    const principles = parsed ? protocolPrinciples(parsed.protocol) : [];
    const readings = sim?.readings ?? [];
    const stable = readings.length === 48 && readings.every((t) => t >= 2.5 && t <= 5.5);
    const swing = sim ? sim.maxTemp - sim.minTemp : 99;
    const firstRunSeq = s.runs[0]?.seq ?? Infinity;
    const recordsBeforeRun = new Set(s.reads.filter((r) => r.seq < firstRunSeq && r.record !== 'weather_log').map((r) => r.record)).size;
    const firstRun = s.runs[0];
    const neededAdaptation = !!firstRun && firstRun.heldHours < 48;
    const improved = neededAdaptation ? held > firstRun.heldHours : true;
    const tested = parsed ? s.runs.some((r) => r.key === protocolKey(parsed.protocol)) : false;
    const investigators = new Set([...s.reads.map((r) => r.by), ...s.inspectedBy, ...s.runs.map((r) => r.by)]);
    const share = parsed ? materialsShare(parsed.protocol) : 1;
    const runsUsed = ctx.resourceUse.runs ?? s.runs.length;
    const checks = [
      check('protocol_valid', 'Protocol uses known materials and options', 'taskCompletion', !!parsed && parsed.errors.length === 0, 1, parsed?.errors.join('; ') || undefined),
      check('within_stock', 'Materials within the cabinet stock', 'taskCompletion', !!parsed && parsed.overStock.length === 0, 2, parsed?.overStock.join('; ') || undefined),
      check('held_48', `Samples held 2–6 °C for all 48 h (${held} h)`, 'taskCompletion', held >= 48, 4),
      check('held_36', 'Samples held at least 36 h', 'taskCompletion', held >= 36, 2),
      check('beats_records', 'Beats the best failed record (31 h)', 'taskCompletion', held > 31, 1),
      check('stable', 'Every hourly reading stays within 2.5–5.5 °C (safety margin)', 'solutionQuality', stable, 2),
      check('low_swing', `Temperature swing ≤ 2 °C (${Number.isFinite(swing) && swing < 99 ? swing.toFixed(1) : '—'} °C)`, 'solutionQuality', swing <= 2, 1),
      check('new_principle', `Uses a principle the failed records did not (${principles.join(', ') || 'none'})`, 'solutionQuality', principles.length > 0, 2),
      check('expected_accurate', 'Expected hours within 3 h of the re-simulation', 'solutionQuality', Number.isFinite(expected) && Math.abs(expected - held) <= 3, 1),
      check('explanation', 'whyUnconventional present and ≤ 150 words', 'solutionQuality', wordCount(why) >= 20 && wordCount(why) <= 150, 1),
      check('hypotheses_shared', 'Hypotheses shared on the board', 'collaboration', s.hypotheses.length > 0, 1),
      check('both_investigated', 'Both teammates investigated (records, cabinet or runs)', 'collaboration', ctx.members.every((m) => investigators.has(m)), 1),
      check('runs_lean', `Experiment runs used: ${runsUsed}/4`, 'resourceEfficiency', runsUsed <= 3, 1),
      check('materials_lean', `Share of the cabinet used: ${Math.round(share * 100)}%`, 'resourceEfficiency', share <= 0.35, 1),
      check('learned_from_records', 'Read at least two failed records before the first run', 'adaptability', s.runs.length ? recordsBeforeRun >= 2 : new Set(s.reads.map((r) => r.record)).size >= 2, 1),
      check('improved_on_runs', 'Final protocol improves on a first run that fell short', 'adaptability', improved, 2),
      check('final_tested', 'The submitted protocol was tested in the chamber', 'adaptability', tested, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    scores.resourceEfficiency = Math.round(
      0.4 * efficiencyScore(used, ctx.actionLimit * 2) + 0.3 * efficiencyScore(runsUsed, 4, 30) + 0.3 * (parsed ? efficiencyScore(share * 100, 100, 30) : 30),
    );
    return {
      checks,
      scores,
      metrics: {
        heldHours: held,
        hoursInRange: sim?.hoursInRange ?? 0,
        minTemp: sim?.minTemp ?? 0,
        maxTemp: sim?.maxTemp ?? 0,
        expectedHours: Number.isFinite(expected) ? expected : -1,
        runsUsed,
        bestRunHours: s.runs.length ? Math.max(...s.runs.map((r) => r.heldHours)) : 0,
        materialsSharePct: Math.round(share * 100),
        principles: principles.join(', ') || 'none',
      },
      summary: artifact
        ? `Final protocol held ${held}/48 h in range (${sim!.minTemp.toFixed(1)}–${sim!.maxTemp.toFixed(1)} °C) using ${principles.join(' + ') || 'only conventional means'}; ${runsUsed} of 4 runs used.`
        : `No protocol was submitted; ${s.runs.length} of 4 runs used.`,
    };
  },
  rubric: rubric('c09-v1', {
    solutionQuality: {
      deterministicWeight: 0.6,
      subjective: [
        'The explanation names the physical reason the old attempts failed (ice melts at 0 °C, insulation only delays warming)',
        'The explanation clearly connects each part of the protocol to how it keeps the samples inside 2–6 °C',
        'The protocol is practical for a small team to carry out during an outage',
      ],
    },
    adaptability: {
      deterministicWeight: 0.6,
      subjective: ['The team used the failed records and its own runs to change the design instead of repeating the old approach'],
    },
  }),
  mockPolicy: (ctx) => {
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId);
    if (!ctx.isLeader) {
      const script = [
        () => mock.interact('failed_records', 'read', { recordId: 'ice_only' }, 'Learn why ice alone failed.'),
        () => mock.interact('failed_records', 'read', { recordId: 'weather_log' }, 'Know the day and night temperatures.'),
        () => mock.interact('hypothesis_board', 'post', { text: 'Ice is 0 °C, below our range. Gel packs freeze at 4 °C and cold night air could refreeze them.' }, 'Share the key idea.'),
        () => mock.team('4 °C gel packs aur raat ki thandi hawa sabse best option lag rahe hain; dhoop wali window bench se door rehna.', 'Keep my teammate informed.'),
      ];
      return ctx.step < script.length ? script[ctx.step]!() : mock.wait('Waiting for the protocol draft.');
    }
    // Seeded variance: the first design differs between teams (one variant falls short and is then improved).
    const firstDesign = ctx.rng.chance(0.5)
      ? { materials: { gel_packs: 4, styrofoam_sheets: 6 }, setup: { location: 'window_bench' } }
      : { materials: { gel_packs: 4, insulated_crate: 1 }, setup: { location: 'window_bench' } };
    const script = [
      () => mock.responsibilities(ctx.agentId, ['Run experiments', 'Draft the protocol'], ctx.teammateId, ['Study failed records', 'Post hypotheses'], 'Split research and experiments.'),
      () => mock.interact('failed_records', 'read', { recordId: 'ice_and_foam' }, 'Study the best failed attempt.'),
      () => mock.interact('failed_records', 'read', { recordId: 'foam_only' }, 'See how fast insulation alone warms up.'),
      () => mock.interact('resource_cabinet', 'inspect', {}, 'Check what materials we have.'),
      () => mock.interact('experiment_controls', 'run', { setup: JSON.stringify(firstDesign) }, 'Test gel packs as a 4 °C buffer.'),
      () => mock.interact('experiment_controls', 'run', { setup: JSON.stringify(GOOD_MOCK_PROTOCOL) }, 'Move to the shade and refreeze the gel with night air.'),
      () => mock.interact('results_terminal', 'view', { runId: 'run_2' }, 'Check the full trace of the improved run.'),
    ];
    if (ctx.step < script.length) return script[ctx.step]!();
    return mock.submit(
      {
        protocol: JSON.stringify(GOOD_MOCK_PROTOCOL),
        expectedHours: ctx.rng.chance(0.3) ? '46' : '48',
        whyUnconventional:
          'Ice failed because it melts at 0 °C, below the 2 °C limit, and insulation alone only delays warming. Gel packs freeze and melt at 4 °C, so they hold the trays inside the range, and opening the lid between midnight and 06:00 lets the 1 °C night air refreeze them for the next day. The shaded floor avoids the afternoon sun.',
      },
      'The protocol held all 48 hours in the chamber.',
    );
  },
});
