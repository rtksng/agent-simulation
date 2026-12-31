import { z } from 'zod';
import { MapBuilder, Rng, deriveSeed } from '@pixel/sim-core';
import { stableStringify } from '@pixel/shared';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 8 — Sports Innovation Arena. Design a brand-new playable team sport (Red vs Blue). A deterministic coherence
 * analyser checks the configuration (zones, equipment, scoring paths per side, ending, players, safety) and a seeded
 * match simulator (seed derived from the instance seed and the configuration) plays test matches. Validation re-analyses
 * and re-simulates the submitted specification; fun, originality and clarity are judged by the subjective rubric.
 */

// ───────────────────────── Catalogues ─────────────────────────

export const C8_SHAPES = ['rectangle', 'circle', 'hexagon'] as const;
export const C8_SIDES = ['both', 'neutral', 'red', 'blue'] as const;

export const C8_ZONE_TYPES = {
  goal: 'goal mouth (goal_shot, bat_drive)',
  end_zone: 'end zone (end_zone_catch, end_zone_run)',
  ring: 'landing ring (ring_landing)',
  target: 'hoop target area (target_hit, bat_drive; needs hoop_targets)',
  bonus: 'bonus zone (bonus_catch)',
  centre: 'centre circle for restarts',
  no_go: 'restricted crease (enforce it with the no_go_violation foul)',
  safe_base: 'safe base where nobody can be tagged',
} as const;
type ZoneType = keyof typeof C8_ZONE_TYPES;
const ZONE_TYPE_IDS = Object.keys(C8_ZONE_TYPES) as ZoneType[];

type EquipKind = 'ball' | 'disc' | 'beanbag' | 'target' | 'flags' | 'bat' | 'protection' | 'marker' | 'boards';
export const C8_EQUIPMENT_IDS = ['foam_ball', 'rubber_ball', 'flying_disc', 'beanbags', 'hoop_targets', 'flag_belts', 'paddle_bats', 'padded_vests', 'cones', 'rebound_boards'] as const;
export type C8Equipment = (typeof C8_EQUIPMENT_IDS)[number];
export const C8_EQUIPMENT: Record<C8Equipment, { label: string; kind: EquipKind; pace: number; note: string }> = {
  foam_ball: { label: 'Foam ball', kind: 'ball', pace: 1, note: 'Soft ball, safe to throw or kick.' },
  rubber_ball: { label: 'Bouncy rubber ball', kind: 'ball', pace: 1.1, note: 'Fast and bouncy: quicker play, harder to catch.' },
  flying_disc: { label: 'Flying disc', kind: 'disc', pace: 1.05, note: 'Long floating passes; great for catches.' },
  beanbags: { label: 'Beanbags', kind: 'beanbag', pace: 0.9, note: 'Accurate short throws that do not roll.' },
  hoop_targets: { label: 'Hoop targets on poles', kind: 'target', pace: 1, note: 'Fixture required by target zones (target_hit, bat_drive at a target).' },
  flag_belts: { label: 'Flag belts', kind: 'flags', pace: 1, note: 'Tag by pulling a flag (flag_pull) instead of tackling.' },
  paddle_bats: { label: 'Paddle bats', kind: 'bat', pace: 1.05, note: 'Hit a ball far (bat_drive); swinging bats need the safe_swing_zone foul.' },
  padded_vests: { label: 'Padded vests', kind: 'protection', pace: 1, note: 'Required for tackle contact.' },
  cones: { label: 'Cones', kind: 'marker', pace: 1, note: 'Mark zones and lines.' },
  rebound_boards: { label: 'Rebound boards', kind: 'boards', pace: 1, note: 'Low boards around the field; required by the rebound_boards boundary rule.' },
};

export const C8_EVENT_IDS = ['goal_shot', 'end_zone_catch', 'end_zone_run', 'ring_landing', 'target_hit', 'bonus_catch', 'flag_pull', 'bat_drive'] as const;
export type C8Event = (typeof C8_EVENT_IDS)[number];
export const C8_EVENTS: Record<C8Event, { label: string; zones: readonly ZoneType[] | 'any'; implements: readonly EquipKind[]; base: number; fit: Partial<Record<C8Equipment, number>> }> = {
  goal_shot: { label: 'Throw or kick a ball into a goal', zones: ['goal'], implements: ['ball'], base: 0.3, fit: { rubber_ball: 1.1 } },
  end_zone_catch: { label: 'Catch a pass inside an end zone', zones: ['end_zone'], implements: ['ball', 'disc'], base: 0.26, fit: { flying_disc: 1.15, rubber_ball: 0.9 } },
  end_zone_run: { label: 'Carry the ball or disc into an end zone', zones: ['end_zone'], implements: ['ball', 'disc'], base: 0.22, fit: { foam_ball: 1.05, flying_disc: 0.9 } },
  ring_landing: { label: 'Land a disc or beanbag inside a ring', zones: ['ring'], implements: ['disc', 'beanbag'], base: 0.3, fit: { beanbags: 1.2 } },
  target_hit: { label: 'Hit a hoop target (needs hoop_targets)', zones: ['target'], implements: ['ball', 'disc', 'beanbag'], base: 0.24, fit: { beanbags: 1.15, foam_ball: 0.9, flying_disc: 0.9 } },
  bonus_catch: { label: 'Complete a catch inside a bonus zone', zones: ['bonus'], implements: ['ball', 'disc'], base: 0.25, fit: { flying_disc: 1.1, rubber_ball: 0.9 } },
  flag_pull: { label: "Pull an opponent's flag belt (zone optional)", zones: 'any', implements: ['flags'], base: 0.32, fit: {} },
  bat_drive: { label: 'Bat a ball into a goal or target (needs a ball too)', zones: ['goal', 'target'], implements: ['bat'], base: 0.26, fit: {} },
};

export const C8_FOUL_IDS = [
  'no_head_contact',
  'no_tackle_from_behind',
  'two_hand_touch_only',
  'stop_on_fall',
  'max_two_defenders',
  'no_diving',
  'safe_swing_zone',
  'three_second_hold',
  'offside_line',
  'no_go_violation',
] as const;
export type C8Foul = (typeof C8_FOUL_IDS)[number];
export const C8_FOULS: Record<C8Foul, { label: string; contactSafety: boolean }> = {
  no_head_contact: { label: 'No contact above the shoulders', contactSafety: true },
  no_tackle_from_behind: { label: 'No tackling from behind', contactSafety: true },
  two_hand_touch_only: { label: 'Two-hand touch instead of tackling', contactSafety: true },
  stop_on_fall: { label: 'Play stops whenever a player falls', contactSafety: true },
  max_two_defenders: { label: 'At most two defenders on the ball carrier', contactSafety: true },
  no_diving: { label: 'No diving for the ball', contactSafety: true },
  safe_swing_zone: { label: 'Bats are only swung inside an empty 2 m circle', contactSafety: false },
  three_second_hold: { label: 'Release the ball within 3 seconds', contactSafety: false },
  offside_line: { label: 'Attackers may not wait behind the last defender', contactSafety: false },
  no_go_violation: { label: 'Entering a no_go zone gives the ball away', contactSafety: false },
};

export const C8_BOUNDARIES = ['throw_in', 'possession_change', 'penalty_point', 'rebound_boards'] as const;
export const C8_CONTACT = ['none', 'incidental', 'tackle'] as const;
export const C8_WIN = ['most_points_at_time', 'first_to_cap', 'cap_or_time'] as const;
export const C8_TIEBREAK = ['golden_point', 'extra_time', 'shootout', 'draw_allowed'] as const;
const RULE_FIELDS = ['objective', 'scoring', 'playersPerSide', 'duration', 'scoreCap', 'boundaries', 'contact', 'fouls', 'winCondition', 'tiebreak'] as const;
type RuleField = (typeof RULE_FIELDS)[number];

const isEquipment = (x: string): x is C8Equipment => (C8_EQUIPMENT_IDS as readonly string[]).includes(x);
const isEvent = (x: string): x is C8Event => (C8_EVENT_IDS as readonly string[]).includes(x);
const isFoul = (x: string): x is C8Foul => (C8_FOUL_IDS as readonly string[]).includes(x);
const inList = (list: readonly string[], x: unknown): x is string => typeof x === 'string' && list.includes(x);

// ───────────────────────── Configuration model ─────────────────────────

export interface C8Zone {
  id: string;
  type: string;
  side: string;
}
export interface C8Arena {
  shape: string;
  length: number;
  width: number;
  zones: C8Zone[];
}
export interface C8Scoring {
  event: string;
  points: number;
  zone?: string;
  equipment?: string;
}
export interface C8Rules {
  objective?: string;
  scoring?: C8Scoring[];
  playersPerSide?: number;
  duration?: number;
  scoreCap?: number;
  boundaries?: string;
  contact?: string;
  fouls?: string[];
  winCondition?: string;
  tiebreak?: string;
}
export interface C8Config {
  arena: C8Arena | null;
  equipment: string[];
  rules: C8Rules;
}

type Team = 'red' | 'blue';
const TEAMS: Team[] = ['red', 'blue'];
const teamName = (t: Team) => (t === 'red' ? 'Red' : 'Blue');

export interface C8Issue {
  code: string;
  blocking: boolean;
  text: string;
}
interface Path {
  rule: number;
  event: C8Event;
  points: number;
  p: number;
  implement: C8Equipment;
}
export interface C8Analysis {
  issues: C8Issue[];
  paths: Record<Team, Path[]>;
  attemptsPerMin: number;
  expectedPerMin: Record<Team, number>;
  balance: number;
  eventsPer10: number;
  injuryRiskPerMin: number;
  areaPerPlayer: number;
  timeEnds: boolean;
  capEnds: boolean;
  duration: number | null;
  scoreCap: number | null;
  tiebreak: string | null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;
const isWhole = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;

/** Deterministic coherence analysis + derived match parameters for a configuration. */
export function analyzeSport(cfg: C8Config): C8Analysis {
  const issues: C8Issue[] = [];
  const add = (code: string, blocking: boolean, text: string) => {
    if (!issues.some((i) => i.code === code && i.text === text)) issues.push({ code, blocking, text });
  };
  const r = cfg.rules;
  // Arena and zones.
  const zones = new Map<string, C8Zone>();
  let shape = 'rectangle';
  let length = 40;
  let width = 30;
  if (!cfg.arena) add('arena_missing', true, 'No arena is configured (arena_editor.set).');
  else {
    const a = cfg.arena;
    if (!inList(C8_SHAPES, a.shape)) add('arena_invalid', true, `Unknown arena shape "${a.shape}".`);
    else shape = a.shape;
    if (!(a.length >= 20 && a.length <= 60) || !(a.width >= 20 && a.width <= 60)) add('arena_invalid', true, 'Arena length and width must be 20–60 m.');
    length = clamp(Number.isFinite(a.length) ? a.length : 40, 20, 60);
    width = clamp(Number.isFinite(a.width) ? a.width : 30, 20, 60);
    if (a.zones.length > 8) add('zone_invalid', true, 'An arena may have at most 8 zones.');
    for (const z of a.zones.slice(0, 8)) {
      if (!z.id || zones.has(z.id)) add('zone_invalid', true, `Zone ids must be unique and non-empty ("${z.id}").`);
      else if (!inList(ZONE_TYPE_IDS, z.type)) add('zone_invalid', true, `Zone "${z.id}" has unknown type "${z.type}".`);
      else if (!inList(C8_SIDES, z.side)) add('zone_invalid', true, `Zone "${z.id}" has unknown side "${z.side}" (both, neutral, red, blue).`);
      else zones.set(z.id, z);
    }
  }
  const zoneTypes = new Set([...zones.values()].map((z) => z.type));
  // Equipment.
  const chosen = [...new Set(cfg.equipment)].filter(isEquipment);
  const unknownEquipment = cfg.equipment.filter((e) => !isEquipment(e));
  if (unknownEquipment.length) add('equipment_invalid', true, `Unknown equipment: ${unknownEquipment.join(', ')}.`);
  if (chosen.length === 0) add('equipment_invalid', true, 'No equipment chosen.');
  if (chosen.length > 4) add('equipment_invalid', true, 'At most 4 equipment types may be chosen.');
  const kinds = new Set(chosen.map((e) => C8_EQUIPMENT[e].kind));
  // Objective, players.
  if (wordCount(r.objective ?? '') < 6) add('objective_missing', true, 'The objective is missing or too short to tell players what they are trying to do.');
  const playersOk = isWhole(r.playersPerSide, 2, 8);
  if (!playersOk) add('players_illegal', true, r.playersPerSide === undefined ? 'Players per side is not set (2–8).' : 'Players per side must be a whole number from 2 to 8.');
  const pps = playersOk ? r.playersPerSide! : clamp(Math.round(Number(r.playersPerSide) || 5), 2, 8);
  // Fouls.
  const fouls = [...new Set(r.fouls ?? [])];
  const unknownFouls = fouls.filter((f) => !isFoul(f));
  if (unknownFouls.length) add('unknown_foul', true, `Unknown fouls: ${unknownFouls.join(', ')}.`);
  const has = (f: C8Foul) => fouls.includes(f);
  // Density.
  const shapeFactor = shape === 'circle' ? 0.785 : shape === 'hexagon' ? 0.75 : 1;
  const areaPerPlayer = (length * width * shapeFactor) / (2 * pps);
  const crowded = areaPerPlayer < 30;
  const sparse = areaPerPlayer > 200;
  const crowdF = crowded ? 0.8 : sparse ? 1.2 : 1;
  const defenseF = 1.1 - 0.04 * pps;
  // Scoring paths.
  const paths: Record<Team, Path[]> = { red: [], blue: [] };
  const scoring = r.scoring ?? [];
  if (scoring.length === 0) add('no_scoring', true, 'No scoring rules: nobody can score.');
  scoring.forEach((sr, i) => {
    const n = i + 1;
    if (!isEvent(sr.event)) return add('unknown_event', true, `Scoring rule ${n}: unknown event "${sr.event}".`);
    const ev = C8_EVENTS[sr.event];
    if (!isWhole(sr.points, 1, 10)) return add('bad_points', true, `Scoring rule ${n}: points must be a whole number from 1 to 10.`);
    let zone: C8Zone | undefined;
    if (sr.zone) {
      zone = zones.get(sr.zone);
      if (!zone) return add('zone_missing', true, `Scoring rule ${n} (${sr.event}) references zone "${sr.zone}", which is not in the arena.`);
    }
    if (ev.zones !== 'any') {
      if (!zone) return add('zone_required', true, `Scoring rule ${n} (${sr.event}) needs a zone of type ${ev.zones.join(' or ')}.`);
      if (!(ev.zones as readonly string[]).includes(zone.type)) return add('zone_type_mismatch', true, `Scoring rule ${n} (${sr.event}) needs a ${ev.zones.join(' or ')} zone; "${zone.id}" is a ${zone.type}.`);
    }
    let implement: C8Equipment | undefined;
    if (sr.equipment) {
      if (!isEquipment(sr.equipment) || !chosen.includes(sr.equipment)) return add('equipment_not_chosen', true, `Scoring rule ${n} uses "${sr.equipment}", which is not in the chosen equipment.`);
      if (!ev.implements.includes(C8_EQUIPMENT[sr.equipment].kind)) return add('equipment_incompatible', true, `Scoring rule ${n} (${sr.event}) cannot be scored with ${sr.equipment}.`);
      implement = sr.equipment;
    } else {
      implement = chosen.find((e) => ev.implements.includes(C8_EQUIPMENT[e].kind));
      if (!implement) return add('equipment_not_chosen', true, `Scoring rule ${n} (${sr.event}) needs ${ev.implements.join(' or ')} equipment, and none is chosen.`);
    }
    if ((sr.event === 'target_hit' || (sr.event === 'bat_drive' && zone?.type === 'target')) && !kinds.has('target'))
      return add('fixture_missing', true, `Scoring rule ${n} (${sr.event}) needs hoop_targets to be chosen.`);
    if (sr.event === 'bat_drive' && !kinds.has('ball')) return add('fixture_missing', true, `Scoring rule ${n} (bat_drive) needs a ball to hit.`);
    let p = ev.base * (ev.fit[implement] ?? 1) * defenseF;
    p *= sr.event === 'flag_pull' ? (crowded ? 1.2 : sparse ? 0.8 : 1) : crowdF;
    if (sr.event === 'end_zone_catch' || sr.event === 'end_zone_run') p *= clamp(40 / length, 0.7, 1.3);
    if (sr.event === 'goal_shot' || sr.event === 'bat_drive') p *= clamp(45 / length, 0.75, 1.2);
    if (has('max_two_defenders')) p *= 1.08;
    if (has('offside_line')) p *= 0.92;
    if (sr.event === 'goal_shot' && zoneTypes.has('no_go')) p *= 0.9;
    if (sr.event === 'flag_pull' && zoneTypes.has('safe_base')) p *= 0.85;
    if (sr.event === 'flag_pull' && zone) p *= 0.6;
    const path: Path = { rule: n, event: sr.event, points: sr.points, p: round(clamp(p, 0.03, 0.85), 3), implement };
    const scorers: Team[] = !zone || zone.side === 'both' || zone.side === 'neutral' ? TEAMS : zone.side === 'red' ? ['blue'] : ['red'];
    for (const t of scorers) paths[t].push(path);
  });
  if (scoring.length > 0)
    for (const t of TEAMS) if (paths[t].length === 0) add(`${t}_cannot_score`, true, `${teamName(t)} has no valid way to score.`);
  // Ending and winner.
  const durationOk = isWhole(r.duration, 4, 60);
  const capOk = isWhole(r.scoreCap, 1, 50);
  if (r.duration !== undefined && !durationOk) add('duration_invalid', true, 'Duration must be a whole number of minutes from 4 to 60.');
  if (r.scoreCap !== undefined && !capOk) add('cap_invalid', true, 'The score cap must be a whole number from 1 to 50.');
  if (!durationOk && !capOk) add('no_end', true, 'No duration and no score cap: the match never ends.');
  let timeEnds = durationOk;
  let capEnds = capOk;
  if (!inList(C8_WIN, r.winCondition)) add('win_condition_missing', true, r.winCondition ? `Unknown win condition "${r.winCondition}".` : 'No win condition is defined.');
  else if (r.winCondition === 'most_points_at_time') {
    capEnds = false;
    if (!durationOk) add('win_condition_mismatch', true, 'most_points_at_time needs a duration.');
  } else if (r.winCondition === 'first_to_cap') {
    timeEnds = false;
    if (!capOk) add('win_condition_mismatch', true, 'first_to_cap needs a score cap.');
  } else if (!durationOk || !capOk) add('win_condition_mismatch', true, 'cap_or_time needs both a duration and a score cap.');
  const tiebreak = inList(C8_TIEBREAK, r.tiebreak) ? r.tiebreak : null;
  if (timeEnds && !tiebreak) add('tiebreak_missing', false, 'A timed match can end level, but no tiebreak is defined.');
  // Boundaries, contact and safety.
  if (!inList(C8_BOUNDARIES, r.boundaries)) add('boundaries_missing', true, 'Out-of-bounds handling (boundaries) is not defined.');
  else if (r.boundaries === 'rebound_boards' && !chosen.includes('rebound_boards')) add('boundary_equipment', true, 'The rebound_boards boundary rule needs the rebound_boards equipment.');
  let contact = 'none';
  if (r.contact !== undefined) {
    if (inList(C8_CONTACT, r.contact)) contact = r.contact;
    else add('contact_invalid', true, `Unknown contact level "${r.contact}".`);
  }
  const safetyFouls = fouls.filter((f) => isFoul(f) && C8_FOULS[f].contactSafety);
  if (contact === 'incidental' && safetyFouls.length === 0) add('unsafe_contact', true, 'Incidental contact is allowed but no contact-safety foul is defined (e.g. no_head_contact, stop_on_fall).');
  if (contact === 'tackle') {
    const missing: string[] = [];
    if (!chosen.includes('padded_vests')) missing.push('padded_vests');
    if (!has('no_head_contact')) missing.push('no_head_contact');
    if (!has('no_tackle_from_behind') && !has('stop_on_fall')) missing.push('no_tackle_from_behind or stop_on_fall');
    if (missing.length) add('unsafe_contact', true, `Tackling needs ${missing.join(', ')}.`);
    if (has('two_hand_touch_only')) add('contradictory_rules', true, 'Contact "tackle" contradicts the two_hand_touch_only foul.');
  }
  if (chosen.includes('paddle_bats') && !has('safe_swing_zone')) add('unsafe_equipment', true, 'Paddle bats are chosen but the safe_swing_zone foul is missing.');
  if (has('no_go_violation') && !zoneTypes.has('no_go')) add('rule_needs_zone', true, 'The no_go_violation foul needs a no_go zone in the arena.');
  if (zoneTypes.has('no_go') && !has('no_go_violation')) add('no_go_unenforced', false, 'The no_go zone is not enforced by any foul (no_go_violation).');
  // Equipment without a role.
  const allPaths = [...paths.red, ...paths.blue];
  for (const e of chosen) {
    const kind = C8_EQUIPMENT[e].kind;
    const used =
      allPaths.some((p) => p.implement === e) ||
      (kind === 'target' && allPaths.some((p) => p.event === 'target_hit' || p.event === 'bat_drive')) ||
      (kind === 'ball' && allPaths.some((p) => p.event === 'bat_drive')) ||
      (kind === 'protection' && contact !== 'none') ||
      (kind === 'marker' && zones.size > 0) ||
      (kind === 'boards' && r.boundaries === 'rebound_boards');
    if (!used) add('unused_equipment', false, `${e} has no role in the rules.`);
  }
  if (crowded) add('crowded', false, `Very crowded: ${Math.round(areaPerPlayer)} m² per player — collisions and few clean chances.`);
  if (sparse) add('sparse', false, `Very spread out: ${Math.round(areaPerPlayer)} m² per player — tiring and thin defence.`);
  // Pace, expected scoring, balance, risk.
  const flow = shape === 'circle' ? 1.1 : shape === 'hexagon' ? 1.05 : 1;
  const bound = r.boundaries === 'rebound_boards' ? 1.1 : r.boundaries === 'penalty_point' ? 0.95 : 1;
  const usedImplements = [...new Set(allPaths.map((p) => p.implement))];
  const pace = usedImplements.length ? usedImplements.reduce((a, e) => a + C8_EQUIPMENT[e].pace, 0) / usedImplements.length : 1;
  const attemptsPerMin = round(flow * bound * (has('three_second_hold') ? 1.1 : 1) * (has('offside_line') ? 0.9 : 1) * pace, 3);
  const sum = (ps: Path[], f: (p: Path) => number) => ps.reduce((a, p) => a + f(p), 0);
  const perMin = (ps: Path[], f: (p: Path) => number) => {
    const total = sum(ps, (p) => p.p);
    return total > 0 ? (attemptsPerMin * sum(ps, f)) / total : 0;
  };
  const expectedPerMin = { red: round(perMin(paths.red, (p) => p.p * p.p * p.points), 3), blue: round(perMin(paths.blue, (p) => p.p * p.p * p.points), 3) };
  const top = Math.max(expectedPerMin.red, expectedPerMin.blue);
  const balance = top > 0 ? round(Math.min(expectedPerMin.red, expectedPerMin.blue) / top, 3) : 0;
  const eventsPer10 = round(10 * (perMin(paths.red, (p) => p.p * p.p) + perMin(paths.blue, (p) => p.p * p.p)), 1);
  if (paths.red.length && paths.blue.length && balance < 0.85) add('imbalanced', false, `One team scores far more easily than the other (balance ${Math.round(balance * 100)}%).`);
  if (allPaths.length && eventsPer10 < 2) add('low_scoring', false, `Very few scores expected (${eventsPer10} per 10 min).`);
  if (eventsPer10 > 14) add('high_scoring', false, `Scores come so often they lose meaning (${eventsPer10} per 10 min).`);
  let risk = contact === 'tackle' ? 0.05 : contact === 'incidental' ? 0.02 : 0.004;
  if (crowded) risk *= 1.8;
  if (chosen.includes('paddle_bats')) risk *= has('safe_swing_zone') ? 1.1 : 2;
  for (let k = 0; k < Math.min(3, safetyFouls.length); k++) risk *= 0.75;
  if (chosen.includes('padded_vests')) risk *= 0.6;
  return {
    issues,
    paths,
    attemptsPerMin,
    expectedPerMin,
    balance,
    eventsPer10,
    injuryRiskPerMin: round(risk, 5),
    areaPerPlayer: Math.round(areaPerPlayer),
    timeEnds,
    capEnds,
    duration: durationOk ? r.duration! : null,
    scoreCap: capOk ? r.scoreCap! : null,
    tiebreak,
  };
}

// ───────────────────────── Match simulator ─────────────────────────

export interface C8Match {
  red: number;
  blue: number;
  minutes: number;
  endedBy: 'time' | 'score_cap' | 'golden_point' | 'extra_time' | 'shootout' | 'draw' | 'unfinished';
  winner: Team | 'draw' | 'none';
  shootout?: { red: number; blue: number };
  leadChanges: number;
  injuries: number;
  scorers: Record<Team, Record<string, number>>;
  highlights: string[];
}

/** One seeded, deterministic test match. Unbounded matches are stopped after 90 minutes ("unfinished"). */
export function simulateMatch(a: C8Analysis, seed: number): C8Match {
  const rng = new Rng(seed);
  const score: Record<Team, number> = { red: 0, blue: 0 };
  const scorers: Record<Team, Record<string, number>> = { red: {}, blue: {} };
  const highlights: string[] = [];
  let leadChanges = 0;
  let lastLeader: Team | null = null;
  let injuries = 0;
  const attempt = (side: Team, minute: number): boolean => {
    const paths = a.paths[side];
    if (!paths.length) return false;
    let roll = rng.next() * paths.reduce((s, p) => s + p.p, 0);
    let path = paths[paths.length - 1]!;
    for (const p of paths) {
      roll -= p.p;
      if (roll < 0) {
        path = p;
        break;
      }
    }
    if (!rng.chance(path.p)) return false;
    score[side] += path.points;
    scorers[side][path.event] = (scorers[side][path.event] ?? 0) + 1;
    const leader = score.red > score.blue ? 'red' : score.blue > score.red ? 'blue' : null;
    if (leader && lastLeader && leader !== lastLeader) leadChanges++;
    if (leader) lastLeader = leader;
    if (highlights.length < 6) highlights.push(`${minute}' ${teamName(side)} ${path.event} +${path.points}`);
    return true;
  };
  const capReached = () => a.capEnds && a.scoreCap !== null && (score.red >= a.scoreCap || score.blue >= a.scoreCap);
  /** Plays one minute; returns 'cap' if the score cap ended the match, 'score' if anyone scored. */
  const playMinute = (minute: number, stopOnScore: boolean): 'cap' | 'score' | null => {
    let scored = false;
    for (const side of minute % 2 === 1 ? TEAMS : (['blue', 'red'] as Team[])) {
      const whole = Math.floor(a.attemptsPerMin);
      const n = whole + (rng.chance(a.attemptsPerMin - whole) ? 1 : 0);
      for (let k = 0; k < n; k++) {
        if (attempt(side, minute)) {
          scored = true;
          if (capReached()) return 'cap';
          if (stopOnScore) return 'score';
        }
      }
    }
    if (rng.chance(a.injuryRiskPerMin)) injuries++;
    return scored ? 'score' : null;
  };
  const limit = a.timeEnds && a.duration ? a.duration : 90;
  let minute = 0;
  let endedBy: C8Match['endedBy'] | null = null;
  while (minute < limit && !endedBy) {
    minute++;
    if (playMinute(minute, false) === 'cap') endedBy = 'score_cap';
  }
  if (!endedBy) endedBy = a.timeEnds ? 'time' : 'unfinished';
  let shootout: C8Match['shootout'];
  const canScore = a.paths.red.length > 0 || a.paths.blue.length > 0;
  if (endedBy === 'time' && score.red === score.blue) {
    if (!canScore || !a.tiebreak || a.tiebreak === 'draw_allowed') endedBy = 'draw';
    else if (a.tiebreak === 'golden_point') {
      endedBy = 'draw';
      for (let x = 0; x < 10; x++) {
        minute++;
        if (playMinute(minute, true)) {
          endedBy = 'golden_point';
          break;
        }
      }
    } else if (a.tiebreak === 'extra_time') {
      for (let x = 0; x < 5 && endedBy === 'time'; x++) {
        minute++;
        if (playMinute(minute, false) === 'cap') endedBy = 'score_cap';
      }
      if (endedBy === 'time') endedBy = score.red === score.blue ? 'draw' : 'extra_time';
    } else {
      const best = (t: Team) => a.paths[t].reduce<Path | null>((b, p) => (!b || p.p * p.points > b.p * b.points ? p : b), null);
      const goals = { red: 0, blue: 0 };
      for (let round = 1; round <= 15; round++) {
        for (const t of TEAMS) {
          const b = best(t);
          if (b && rng.chance(b.p)) goals[t]++;
        }
        if (round >= 5 && goals.red !== goals.blue) break;
      }
      shootout = goals;
      endedBy = goals.red === goals.blue ? 'draw' : 'shootout';
    }
  }
  const winner: C8Match['winner'] =
    endedBy === 'unfinished'
      ? 'none'
      : score.red !== score.blue
        ? score.red > score.blue
          ? 'red'
          : 'blue'
        : shootout && shootout.red !== shootout.blue
          ? shootout.red > shootout.blue
            ? 'red'
            : 'blue'
          : 'draw';
  return { red: score.red, blue: score.blue, minutes: minute, endedBy, winner, shootout, leadChanges, injuries, scorers, highlights };
}

/** Canonical key of a configuration (equal keys ⇒ identical sport). */
export function configKey(c: C8Config): string {
  const byId = (x: C8Zone, y: C8Zone) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  return stableStringify({
    arena: c.arena ? { shape: c.arena.shape, length: c.arena.length, width: c.arena.width, zones: [...c.arena.zones].sort(byId).map((z) => ({ id: z.id, type: z.type, side: z.side })) } : null,
    equipment: [...new Set(c.equipment)].sort(),
    rules: {
      ...c.rules,
      fouls: c.rules.fouls ? [...new Set(c.rules.fouls)].sort() : undefined,
      scoring: c.rules.scoring?.map((s) => ({ event: s.event, points: s.points, zone: s.zone ?? null, equipment: s.equipment ?? null })),
    },
  });
}

// ───────────────────────── Input parsing (object actions) ─────────────────────────

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function asJson(raw: unknown): Parsed<unknown> {
  if (typeof raw !== 'string') return { ok: true, value: raw };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return fail('Value must be valid JSON.');
  }
}

function toNumber(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string' && raw.trim() !== '') return Number(raw);
  return NaN;
}

export function parseZones(raw: unknown): Parsed<C8Zone[]> {
  const j = asJson(raw);
  if (!j.ok) return j;
  if (!Array.isArray(j.value)) return fail('zones must be a JSON list of {"id","type","side"}.');
  if (j.value.length > 8) return fail('An arena may have at most 8 zones.');
  const out: C8Zone[] = [];
  for (const z of j.value) {
    const o = (z ?? {}) as Record<string, unknown>;
    const id = typeof o.id === 'string' ? o.id.trim() : '';
    if (!/^[a-z][a-z0-9_]{0,23}$/.test(id)) return fail(`Zone id "${String(o.id)}" must be lower_snake_case (≤ 24 chars).`);
    if (out.some((x) => x.id === id)) return fail(`Duplicate zone id "${id}".`);
    if (!inList(ZONE_TYPE_IDS, o.type)) return fail(`Zone "${id}": type must be one of ${ZONE_TYPE_IDS.join(', ')}.`);
    if (!inList(C8_SIDES, o.side)) return fail(`Zone "${id}": side must be one of ${C8_SIDES.join(', ')}.`);
    out.push({ id, type: o.type, side: o.side });
  }
  return { ok: true, value: out };
}

function parseRuleValue(field: RuleField, raw: unknown): Parsed<unknown> {
  const none = raw === null || (typeof raw === 'string' && raw.trim().toLowerCase() === 'none');
  switch (field) {
    case 'objective': {
      const t = typeof raw === 'string' ? raw.trim() : '';
      return t.length >= 3 && t.length <= 400 ? { ok: true, value: t } : fail('objective must be text of 3–400 characters.');
    }
    case 'playersPerSide': {
      const n = toNumber(raw);
      return isWhole(n, 2, 8) ? { ok: true, value: n } : fail('playersPerSide must be a whole number from 2 to 8.');
    }
    case 'duration': {
      if (none) return { ok: true, value: null };
      const n = toNumber(raw);
      return isWhole(n, 4, 60) ? { ok: true, value: n } : fail('duration must be 4–60 minutes (or "none").');
    }
    case 'scoreCap': {
      if (none) return { ok: true, value: null };
      const n = toNumber(raw);
      return isWhole(n, 1, 50) ? { ok: true, value: n } : fail('scoreCap must be a whole number from 1 to 50 (or "none").');
    }
    case 'boundaries':
      return inList(C8_BOUNDARIES, raw) ? { ok: true, value: raw } : fail(`boundaries must be one of ${C8_BOUNDARIES.join(', ')}.`);
    case 'contact':
      return inList(C8_CONTACT, raw) ? { ok: true, value: raw } : fail(`contact must be one of ${C8_CONTACT.join(', ')}.`);
    case 'winCondition':
      return inList(C8_WIN, raw) ? { ok: true, value: raw } : fail(`winCondition must be one of ${C8_WIN.join(', ')}.`);
    case 'tiebreak':
      if (none) return { ok: true, value: null };
      return inList(C8_TIEBREAK, raw) ? { ok: true, value: raw } : fail(`tiebreak must be one of ${C8_TIEBREAK.join(', ')} (or "none").`);
    case 'fouls': {
      const j = asJson(raw);
      if (!j.ok) return j;
      if (!Array.isArray(j.value) || j.value.some((f) => typeof f !== 'string')) return fail('fouls must be a JSON list of foul ids.');
      const bad = (j.value as string[]).filter((f) => !isFoul(f));
      if (bad.length) return fail(`Unknown fouls: ${bad.join(', ')}. Fouls: ${C8_FOUL_IDS.join(', ')}.`);
      const list = [...new Set(j.value as string[])];
      return list.length <= 6 ? { ok: true, value: list } : fail('At most 6 fouls.');
    }
    case 'scoring': {
      const j = asJson(raw);
      if (!j.ok) return j;
      if (!Array.isArray(j.value) || j.value.length === 0 || j.value.length > 6) return fail('scoring must be a JSON list of 1–6 rules {"event","points","zone","equipment"}.');
      const out: C8Scoring[] = [];
      for (const [i, e] of j.value.entries()) {
        const o = (e ?? {}) as Record<string, unknown>;
        if (!inList(C8_EVENT_IDS, o.event)) return fail(`Scoring rule ${i + 1}: event must be one of ${C8_EVENT_IDS.join(', ')}.`);
        const points = toNumber(o.points);
        if (!isWhole(points, 1, 10)) return fail(`Scoring rule ${i + 1}: points must be a whole number from 1 to 10.`);
        if (o.zone !== undefined && o.zone !== null && typeof o.zone !== 'string') return fail(`Scoring rule ${i + 1}: zone must be a zone id.`);
        if (o.equipment !== undefined && o.equipment !== null && !(typeof o.equipment === 'string' && isEquipment(o.equipment)))
          return fail(`Scoring rule ${i + 1}: equipment must be one of ${C8_EQUIPMENT_IDS.join(', ')}.`);
        const rule: C8Scoring = { event: o.event, points };
        if (typeof o.zone === 'string' && o.zone) rule.zone = o.zone;
        if (typeof o.equipment === 'string') rule.equipment = o.equipment;
        out.push(rule);
      }
      return { ok: true, value: out };
    }
  }
}

function applyRule(rules: C8Rules, field: RuleField, value: unknown): void {
  if (value === null) delete rules[field];
  else (rules as Record<string, unknown>)[field] = value;
}

// ───────────────────────── State ─────────────────────────

interface C8Run {
  id: string;
  seq: number;
  by: string;
  key: string;
  blocking: string[];
  warnings: string[];
  red: number;
  blue: number;
  minutes: number;
  endedBy: string;
}

interface C8State {
  seed: number;
  seq: number;
  arena: C8Arena | null;
  equipment: string[];
  rules: C8Rules;
  editors: string[];
  runs: C8Run[];
  npcs: { referee: string; captain_red: string; captain_blue: string };
}

const boardConfig = (s: C8State): C8Config => ({ arena: s.arena, equipment: s.equipment, rules: s.rules });

function noteEditor(s: C8State, agentId: string): void {
  s.seq++;
  if (!s.editors.includes(agentId)) s.editors.push(agentId);
}

function describeArena(a: C8Arena | null): string {
  if (!a) return 'No arena configured yet.';
  return `${a.shape} ${a.length} × ${a.width} m; zones: ${a.zones.map((z) => `${z.id} (${z.type}, ${z.side})`).join(', ') || 'none'}`;
}

function describeMatch(m: C8Match): string {
  const ending = {
    time: 'ended on time',
    score_cap: 'ended at the score cap',
    golden_point: 'decided by a golden point',
    extra_time: 'decided in extra time',
    shootout: `decided by a shootout ${m.shootout?.red ?? 0}–${m.shootout?.blue ?? 0}`,
    draw: 'ended in a draw',
    unfinished: 'never finished (stopped after 90 min)',
  }[m.endedBy];
  return `Red ${m.red} – ${m.blue} Blue after ${m.minutes} min (${ending}). Lead changes: ${m.leadChanges}. Injuries: ${m.injuries}.`;
}

// ───────────────────────── Objects ─────────────────────────

const arenaEditor: ObjectDef<C8State> = {
  id: 'arena_editor',
  name: 'Arena editor',
  description: 'Terminal that reshapes the configurable field and its zones.',
  publicState: (s) => ({ arena: s.arena ? describeArena(s.arena) : null }),
  actions: [
    {
      name: 'set',
      description: 'Set the field: shape, length and width (20–60 m) and zones (JSON list of {"id","type","side"}, ≤ 8)',
      args: [
        { name: 'shape', type: 'enum', options: C8_SHAPES, description: 'Field shape', required: true },
        { name: 'length', type: 'number', description: 'Length in metres (20–60)', required: true },
        { name: 'width', type: 'number', description: 'Width in metres (20–60)', required: true },
        { name: 'zones', type: 'json', description: 'JSON list of zones {"id","type","side"}', required: true },
      ],
      execute: (ctx, args) => {
        const length = Number(args.length);
        const width = Number(args.width);
        if (!(length >= 20 && length <= 60 && width >= 20 && width <= 60)) return { ok: false, result: 'Length and width must both be between 20 and 60 m.' };
        const zones = parseZones(args.zones);
        if (!zones.ok) return { ok: false, result: zones.error };
        ctx.state.arena = { shape: args.shape!, length: round(length, 1), width: round(width, 1), zones: zones.value };
        noteEditor(ctx.state, ctx.agentId);
        return { ok: true, result: `Arena set: ${describeArena(ctx.state.arena)}.`, summary: `reshaped the arena (${args.shape} ${length}×${width} m)`, activity: 'working', durationMs: 5000 };
      },
    },
    {
      name: 'view',
      description: 'Show the current arena and the zone types',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: `${describeArena(ctx.state.arena)}\nZone types: ${ZONE_TYPE_IDS.map((t) => `${t} — ${C8_ZONE_TYPES[t]}`).join('; ')}.\nSides: both = mirrored pair, one per team; neutral = shared; red/blue = defended by that team (only the other team scores there).`,
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

const equipmentSelector: ObjectDef<C8State> = {
  id: 'equipment_selector',
  name: 'Equipment shed',
  description: 'Racks of equipment; choose up to four types for the new sport.',
  publicState: (s) => ({ equipment: s.equipment }),
  actions: [
    {
      name: 'inspect',
      description: 'List every equipment type and what each scoring event needs',
      args: [],
      execute: () => {
        const eq = C8_EQUIPMENT_IDS.map((e) => `- ${e} (${C8_EQUIPMENT[e].kind}): ${C8_EQUIPMENT[e].label}. ${C8_EQUIPMENT[e].note}`);
        const ev = C8_EVENT_IDS.map((e) => {
          const d = C8_EVENTS[e];
          return `- ${e}: ${d.label}. Zone: ${d.zones === 'any' ? 'optional (any)' : d.zones.join(' or ')}. Scored with: ${d.implements.join(' or ')}.`;
        });
        const text = `Equipment (choose ≤ 4 types):\n${eq.join('\n')}\nScoring events:\n${ev.join('\n')}`;
        return { ok: true, result: text, learned: [{ key: 'c8.catalogue', text }], activity: 'reading', durationMs: 3000 };
      },
    },
    {
      name: 'choose',
      description: 'Choose the equipment: JSON list of up to 4 equipment ids',
      args: [{ name: 'items', type: 'json', description: 'JSON list of equipment ids', required: true }],
      execute: (ctx, args) => {
        const items = JSON.parse(args.items!) as unknown;
        if (!Array.isArray(items) || items.length === 0 || items.some((i) => typeof i !== 'string')) return { ok: false, result: 'items must be a JSON list of equipment ids.' };
        const unknown = (items as string[]).filter((i) => !isEquipment(i));
        if (unknown.length) return { ok: false, result: `Unknown equipment: ${unknown.join(', ')}. Options: ${C8_EQUIPMENT_IDS.join(', ')}.` };
        const list = [...new Set(items as string[])];
        if (list.length > 4) return { ok: false, result: 'At most 4 equipment types.' };
        ctx.state.equipment = list;
        noteEditor(ctx.state, ctx.agentId);
        return { ok: true, result: `Equipment chosen: ${list.join(', ')}.`, summary: `chose equipment (${list.join(', ')})`, activity: 'working', durationMs: 4000 };
      },
    },
  ],
};

const ruleBoard: ObjectDef<C8State> = {
  id: 'rule_board',
  name: 'Rule board',
  description: 'Chalkboard holding the rules of the new sport.',
  publicState: (s) => ({ rulesSet: Object.keys(s.rules) }),
  actions: [
    {
      name: 'set',
      description: 'Set one rule field, or "all" with a JSON object of several fields ("none" clears duration/scoreCap/tiebreak)',
      args: [
        { name: 'field', type: 'enum', options: [...RULE_FIELDS, 'all'], description: 'Rule field (or all)', required: true },
        { name: 'value', type: 'string', description: 'Value (JSON for scoring, fouls and all)', required: true },
      ],
      execute: (ctx, args) => {
        const updates: Array<[RuleField, unknown]> = [];
        if (args.field === 'all') {
          const j = asJson(args.value);
          if (!j.ok || !j.value || typeof j.value !== 'object' || Array.isArray(j.value)) return { ok: false, result: 'For field "all", value must be a JSON object of rule fields.' };
          for (const [k, v] of Object.entries(j.value as Record<string, unknown>)) {
            if (!inList(RULE_FIELDS, k)) return { ok: false, result: `Unknown rule field "${k}". Fields: ${RULE_FIELDS.join(', ')}.` };
            const p = parseRuleValue(k as RuleField, v);
            if (!p.ok) return { ok: false, result: p.error };
            updates.push([k as RuleField, p.value]);
          }
          if (!updates.length) return { ok: false, result: 'No rule fields given.' };
        } else {
          const p = parseRuleValue(args.field as RuleField, args.value);
          if (!p.ok) return { ok: false, result: p.error };
          updates.push([args.field as RuleField, p.value]);
        }
        for (const [f, v] of updates) applyRule(ctx.state.rules, f, v);
        noteEditor(ctx.state, ctx.agentId);
        const names = updates.map(([f]) => f).join(', ');
        return { ok: true, result: `Rules updated: ${names}.`, summary: `wrote rules (${names})`, activity: 'writing', durationMs: 4000 };
      },
    },
    {
      name: 'read',
      description: 'Read the current rules and the foul catalogue',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: `Current rules: ${JSON.stringify(ctx.state.rules)}\nFouls: ${C8_FOUL_IDS.map((f) => `${f} (${C8_FOULS[f].label})`).join('; ')}.`,
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

function npcReactions(a: C8Analysis, m: C8Match): Array<{ npcId: string; state: string; line: string }> {
  const blocking = a.issues.filter((i) => i.blocking);
  const out = [
    blocking.length
      ? { npcId: 'referee', state: 'concerned', line: `Abhi yeh match referee nahi ho sakta: ${blocking[0]!.text}` }
      : { npcId: 'referee', state: 'approving', line: 'Rules ekdum fit baith rahe hain. Isko aaram se referee kiya ja sakta hai.' },
  ];
  for (const t of TEAMS) {
    const own = m[t];
    const other = m[t === 'red' ? 'blue' : 'red'];
    let state = 'playing';
    let line = 'Achha game tha — thoda aur close ho sakta tha.';
    if (!a.paths[t].length) [state, line] = ['frustrated', 'Humare paas score karne ka koi tareeka hi nahi tha!'];
    else if (blocking.length) [state, line] = ['confused', 'Ruko — yeh jeetna kaise hai exactly?'];
    else if (own > 0 && other > 0 && Math.abs(own - other) <= Math.max(2, (own + other) * 0.2)) [state, line] = ['thrilled', 'Kya finish tha yaar — chalo ek aur baar khelte hain!'];
    else if (own < other) [state, line] = ['frustrated', 'Yeh toh bilkul one-sided laga.'];
    out.push({ npcId: `captain_${t}`, state, line });
  }
  return out;
}

const matchSimulator: ObjectDef<C8State> = {
  id: 'match_simulator',
  name: 'Match simulator scoreboard',
  description: 'Plays a seeded test match from the current boards and reports coherence issues (3 runs per team).',
  publicState: (s) => {
    const last = s.runs.at(-1);
    return { simulationsLeft: 3 - s.runs.length, lastResult: last ? `Red ${last.red} – ${last.blue} Blue (${last.minutes} min, ${last.blocking.length} issues)` : null };
  },
  actions: [
    {
      name: 'run',
      description: 'Simulate a test match with the current arena, equipment and rules',
      args: [],
      maxUses: 3,
      resource: 'simulations',
      execute: (ctx) => {
        const cfg = boardConfig(ctx.state);
        const a = analyzeSport(cfg);
        const key = configKey(cfg);
        const m = simulateMatch(a, deriveSeed(ctx.state.seed, 'match', key));
        const blocking = a.issues.filter((i) => i.blocking);
        const warnings = a.issues.filter((i) => !i.blocking);
        const id = `sim_${ctx.state.runs.length + 1}`;
        ctx.state.seq++;
        ctx.state.runs.push({ id, seq: ctx.state.seq, by: ctx.agentId, key, blocking: blocking.map((i) => i.code), warnings: warnings.map((i) => i.code), red: m.red, blue: m.blue, minutes: m.minutes, endedBy: m.endedBy });
        const npc = npcReactions(a, m);
        ctx.state.npcs = { referee: npc[0]!.state, captain_red: npc[1]!.state, captain_blue: npc[2]!.state };
        const scoring = TEAMS.map((t) => `${teamName(t)}: ${Object.entries(m.scorers[t]).map(([e, n]) => `${e}×${n}`).join(' ') || 'no scores'}`).join(' | ');
        const lines = [
          `${id}: ${describeMatch(m)}`,
          `Scoring — ${scoring}. Highlights: ${m.highlights.join(', ') || 'none'}.`,
          `Expected points per minute: Red ${a.expectedPerMin.red}, Blue ${a.expectedPerMin.blue} (balance ${Math.round(a.balance * 100)}%); ${a.eventsPer10} scores per 10 min; ${a.areaPerPlayer} m² per player.`,
          blocking.length ? `Coherence issues to fix:\n${blocking.map((i) => `- [${i.code}] ${i.text}`).join('\n')}` : 'Coherence: no blocking issues.',
          warnings.length ? `Warnings:\n${warnings.map((i) => `- [${i.code}] ${i.text}`).join('\n')}` : 'Warnings: none.',
        ];
        const result = lines.join('\n');
        return {
          ok: true,
          result,
          summary: `simulated a test match: Red ${m.red} – ${m.blue} Blue, ${blocking.length} issues`,
          learned: [{ key: `c8.${id}`, text: result }],
          npc,
          insight: blocking.length > 0 || warnings.length > 0,
          activity: 'working',
          durationMs: 8000,
        };
      },
    },
  ],
};

const specDesk: ObjectDef<C8State> = {
  id: 'spec_desk',
  name: 'Specification desk',
  description: 'Holds the shared sport specification draft (set_field / view) and compiles the boards into JSON.',
  publicState: (s) => ({ simulationsRun: s.runs.length }),
  actions: [
    {
      name: 'compile',
      description: 'Print the current boards as artifact-ready JSON (arena, equipment, rules)',
      args: [],
      execute: (ctx) => {
        const s = ctx.state;
        const text = [
          'Artifact-ready JSON from the boards (copy into submit_artifact):',
          `arena = ${JSON.stringify(s.arena)}`,
          `equipment = ${JSON.stringify(s.equipment)}`,
          `rules = ${JSON.stringify(s.rules)}`,
          'Still to write yourselves: sportName, pitch, howToPlay.',
        ].join('\n');
        return { ok: true, result: text, summary: 'compiled the specification', activity: 'writing', durationMs: 3000 };
      },
    },
  ],
};

// ───────────────────────── Environment ─────────────────────────

const tiles = (() => {
  const b = new MapBuilder(30, 20, ',');
  b.border('h');
  b.rect(1, 1, 28, 2, 'g'); // gravel under the stands
  b.rect(1, 3, 28, 1, '='); // north walkway
  b.room(1, 4, 5, 9, '.', '#', [[5, 8]]); // equipment shed
  b.vline(6, 4, 12, '='); // west path
  b.vline(23, 4, 12, '='); // east path
  b.rect(24, 4, 5, 11, '_'); // coaches' corner
  b.rect(1, 15, 28, 1, '='); // south walkway
  b.rect(1, 18, 28, 1, 'd'); // jogging track
  b.rect(1, 13, 5, 2, 's'); // warm-up sandpit
  return b.rows();
})();

// ───────────────────────── Artifact ─────────────────────────

const toNum = (v: unknown) => (v === null || v === '' || (typeof v === 'string' && v.trim().toLowerCase() === 'none') ? undefined : typeof v === 'string' ? Number(v) : v);
const optNum = z.preprocess(toNum, z.number().optional());
const optStr = z.preprocess((v) => (v === null ? undefined : v), z.string().optional());

const C8Artifact = z.object({
  sportName: z.string().min(2).max(60),
  pitch: z.string().min(20),
  arena: z.object({
    shape: z.string(),
    length: z.preprocess(toNum, z.number()),
    width: z.preprocess(toNum, z.number()),
    zones: z.array(z.object({ id: z.string(), type: z.string(), side: optStr })).default([]),
  }),
  equipment: z.array(z.string()).min(1),
  rules: z.object({
    objective: optStr,
    scoring: z.array(z.object({ event: z.string(), points: z.preprocess(toNum, z.number()), zone: optStr, equipment: optStr })).optional(),
    playersPerSide: optNum,
    duration: optNum,
    scoreCap: optNum,
    boundaries: optStr,
    contact: optStr,
    fouls: z.array(z.string()).optional(),
    winCondition: optStr,
    tiebreak: optStr,
  }),
  howToPlay: z.string().min(20),
});

/** Tolerant conversion of a (schema-parsed) artifact into a configuration. */
export function configFromArtifact(a: Record<string, unknown>): C8Config {
  const arena = a.arena && typeof a.arena === 'object' ? (a.arena as Record<string, unknown>) : null;
  const rules = (a.rules && typeof a.rules === 'object' ? a.rules : {}) as Record<string, unknown>;
  const out: C8Rules = {};
  for (const f of RULE_FIELDS) {
    const v = rules[f];
    if (v === undefined || v === null) continue;
    if (f === 'scoring' && Array.isArray(v))
      out.scoring = v.map((e) => {
        const o = (e ?? {}) as Record<string, unknown>;
        const sr: C8Scoring = { event: String(o.event ?? ''), points: toNumber(o.points) };
        if (typeof o.zone === 'string' && o.zone) sr.zone = o.zone;
        if (typeof o.equipment === 'string' && o.equipment) sr.equipment = o.equipment;
        return sr;
      });
    else if (f === 'fouls' && Array.isArray(v)) out.fouls = v.map(String);
    else if (f === 'playersPerSide' || f === 'duration' || f === 'scoreCap') out[f] = toNumber(v);
    else if (f !== 'scoring' && f !== 'fouls' && typeof v === 'string') out[f] = v;
  }
  return {
    arena: arena
      ? {
          shape: String(arena.shape ?? ''),
          length: toNumber(arena.length),
          width: toNumber(arena.width),
          zones: Array.isArray(arena.zones) ? arena.zones.map((z) => ({ id: String((z as C8Zone).id ?? ''), type: String((z as C8Zone).type ?? ''), side: String((z as C8Zone).side ?? '') })) : [],
        }
      : null,
    equipment: Array.isArray(a.equipment) ? a.equipment.map(String) : [],
    rules: out,
  };
}

const SCORING_CODES = ['no_scoring', 'unknown_event', 'bad_points', 'zone_missing', 'zone_required', 'zone_type_mismatch', 'equipment_not_chosen', 'equipment_incompatible', 'fixture_missing'];

// ───────────────────────── Mock data (zero-token mode only) ─────────────────────────

function mockSport(variant: number) {
  const length = 36 + (variant % 3) * 4;
  const arena = {
    shape: variant % 2 ? 'hexagon' : 'rectangle',
    length,
    width: 26,
    zones: [
      { id: 'goal', type: 'goal', side: 'both' },
      { id: 'ring', type: 'ring', side: 'neutral' },
      { id: 'centre', type: 'centre', side: 'neutral' },
    ],
  };
  const equipment = ['foam_ball', 'beanbags', 'cones'];
  const scoring = [
    { event: 'goal_shot', points: 2, zone: 'goal', equipment: 'foam_ball' },
    { event: 'ring_landing', points: 1 + (variant % 2), zone: 'ring', equipment: 'beanbags' },
  ];
  const objective = 'Score by throwing the foam ball into the opposing goal or landing a beanbag in the centre ring.';
  const rest = {
    playersPerSide: 5,
    duration: 20,
    winCondition: 'most_points_at_time',
    tiebreak: 'golden_point',
    boundaries: 'throw_in',
    contact: 'incidental',
    fouls: ['no_diving', 'max_two_defenders'],
  };
  return { arena, equipment, scoring, objective, rest, rules: { objective, scoring, ...rest } };
}

export const sportsArena = defineChallenge<C8State>({
  meta: {
    number: 8,
    id: 'c08-sports-arena',
    title: 'Sports Innovation Arena',
    tagline: 'Design a brand-new playable sport',
    task: 'Invent a new team sport with a coherent field, equipment, scoring and safety rules, test it in the match simulator and hand in the full specification.',
    theme: 'sports',
  },
  environment: {
    id: 'c08-sports-arena',
    name: 'Sports Innovation Arena',
    theme: 'sports',
    width: 30,
    height: 20,
    tiles,
    legend: LEGEND,
    zones: [
      { id: 'stands', label: 'Stands', rect: { x: 1, y: 1, w: 28, h: 2 }, kind: 'location' },
      { id: 'equipment_shed', label: 'Equipment shed', rect: { x: 1, y: 4, w: 5, h: 9 }, kind: 'location' },
      { id: 'field', label: 'Configurable field', rect: { x: 7, y: 4, w: 16, h: 11 }, kind: 'location' },
      { id: 'coaches_corner', label: "Coaches' corner", rect: { x: 24, y: 4, w: 5, h: 11 }, kind: 'location' },
      { id: 'scoreboard_lawn', label: 'Scoreboard lawn', rect: { x: 1, y: 15, w: 28, h: 4 }, kind: 'location' },
    ],
    props: [
      { id: 'arena_editor', kind: 'terminal', x: 28, y: 7, w: 1, h: 1, blocking: true, objectId: 'arena_editor', label: 'Arena editor', animation: 'screen' },
      { id: 'equipment_selector', kind: 'equipment_rack', x: 2, y: 5, w: 3, h: 1, blocking: true, objectId: 'equipment_selector', label: 'Equipment racks' },
      { id: 'rule_board', kind: 'chalkboard', x: 25, y: 4, w: 3, h: 1, blocking: true, objectId: 'rule_board', label: 'Rule board' },
      { id: 'match_simulator', kind: 'scoreboard', x: 12, y: 16, w: 6, h: 1, blocking: true, objectId: 'match_simulator', label: 'Match simulator', animation: 'screen' },
      { id: 'spec_desk', kind: 'desk', x: 25, y: 13, w: 2, h: 1, blocking: true, objectId: 'spec_desk', label: 'Specification desk' },
      { id: 'field_lines', kind: 'field_lines', x: 8, y: 5, w: 14, h: 9, blocking: false, label: 'Chalk lines' },
      { id: 'goal_west', kind: 'goal', x: 7, y: 8, w: 1, h: 2, blocking: true, tint: '#d64545' },
      { id: 'goal_east', kind: 'goal', x: 22, y: 8, w: 1, h: 2, blocking: true, tint: '#3f6fd6' },
      { id: 'npc_referee', kind: 'npc', x: 27, y: 10, w: 1, h: 1, blocking: true, label: 'Referee Noor', tint: '#222222' },
      { id: 'npc_captain_red', kind: 'npc', x: 11, y: 9, w: 1, h: 1, blocking: true, label: 'Dara (Red captain)', tint: '#d64545' },
      { id: 'npc_captain_blue', kind: 'npc', x: 18, y: 9, w: 1, h: 1, blocking: true, label: 'Mika (Blue captain)', tint: '#3f6fd6' },
      { id: 'stands_west', kind: 'stands', x: 6, y: 1, w: 7, h: 2, blocking: true },
      { id: 'stands_east', kind: 'stands', x: 17, y: 1, w: 7, h: 2, blocking: true },
      { id: 'banner_red', kind: 'banner', x: 3, y: 1, w: 1, h: 1, blocking: true, tint: '#d64545', animation: 'sway' },
      { id: 'banner_blue', kind: 'banner', x: 26, y: 1, w: 1, h: 1, blocking: true, tint: '#3f6fd6', animation: 'sway' },
      { id: 'shed_crate', kind: 'crate', x: 2, y: 11, w: 1, h: 1, blocking: true },
      { id: 'shed_barrel', kind: 'barrel', x: 4, y: 11, w: 1, h: 1, blocking: true },
      { id: 'cone_1', kind: 'cone', x: 14, y: 4, w: 1, h: 1, blocking: false },
      { id: 'bench_1', kind: 'bench', x: 3, y: 16, w: 2, h: 1, blocking: true },
      { id: 'bench_2', kind: 'bench', x: 24, y: 16, w: 2, h: 1, blocking: true },
      { id: 'tree_1', kind: 'tree', x: 1, y: 16, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above' },
      { id: 'tree_2', kind: 'tree', x: 28, y: 16, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above' },
      { id: 'lamp_1', kind: 'lamp_post', x: 9, y: 16, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'lamp_2', kind: 'lamp_post', x: 20, y: 16, w: 1, h: 1, blocking: true, animation: 'flicker' },
    ],
    spawnPoints: [
      { x: 14, y: 15 },
      { x: 15, y: 15 },
    ],
    ambience: { particles: 'leaves', lighting: 'day' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 8 — SPORTS INNOVATION ARENA',
    'Invent a brand-new team sport (Red vs Blue) that is coherent, safe, balanced and fun, test it, and hand in its full',
    'specification.',
    '',
    'Objects:',
    '- arena_editor: set(shape, length, width, zones), view(). shape: rectangle | circle | hexagon; length/width 20–60 m;',
    '  zones = JSON list of {"id","type","side"} (≤ 8). Types: goal, end_zone, ring, target, bonus, centre, no_go, safe_base.',
    '  Sides: both (mirrored pair, one per team), neutral (shared), red or blue (defended by that team; only the other',
    '  team scores there).',
    `- equipment_selector: inspect(), choose(items) — JSON list of ≤ 4 ids: ${C8_EQUIPMENT_IDS.join(', ')}.`,
    '- rule_board: set(field, value), read(). Fields: objective (text); scoring (JSON list of {"event","points" 1–10,',
    '  "zone","equipment"}); playersPerSide (2–8); duration (4–60 min or none); scoreCap (1–50 or none); boundaries',
    `  (${C8_BOUNDARIES.join(' | ')}); contact (${C8_CONTACT.join(' | ')}); fouls (JSON list); winCondition`,
    `  (${C8_WIN.join(' | ')}); tiebreak (${C8_TIEBREAK.join(' | ')}); or all (JSON object of several fields).`,
    `  Events: ${C8_EVENT_IDS.join(', ')}.`,
    `  Fouls: ${C8_FOUL_IDS.join(', ')}.`,
    '- match_simulator: run() — plays a seeded test match from the current boards; reports the score and every coherence',
    '  issue (max 3 runs per team).',
    '- spec_desk: compile() prints the boards as artifact-ready JSON; set_field(field, value) / view() hold the draft.',
    '',
    'Deliverable (submit_artifact; your teammate confirms): sportName; pitch (≤ 120 words: what it is, why it is fun);',
    'arena (JSON {"shape","length","width","zones"}); equipment (JSON list); rules (JSON object with the rule fields',
    'above); howToPlay (≤ 200 words for new players).',
    'Scored on coherence (every scoring rule uses an existing zone and chosen, compatible equipment; both teams can',
    'score; the match ends; 2–8 players; safety rules for contact and bats), a re-simulation of your spec (balance,',
    'pace, safety), simulations used, and fixing the issues the simulator reported.',
  ].join('\n'),
  createInitialState: (seed) => ({
    seed,
    seq: 0,
    arena: null,
    equipment: [],
    rules: {},
    editors: [],
    runs: [],
    npcs: { referee: 'idle', captain_red: 'waiting', captain_blue: 'waiting' },
  }),
  npcs: [
    { id: 'referee', name: 'Referee Noor', initialState: 'idle' },
    { id: 'captain_red', name: 'Dara (Red captain)', initialState: 'waiting' },
    { id: 'captain_blue', name: 'Mika (Blue captain)', initialState: 'waiting' },
  ],
  objects: [arenaEditor, equipmentSelector, ruleBoard, matchSimulator, specDesk],
  artifact: {
    draftObjectId: 'spec_desk',
    fields: [
      { name: 'sportName', type: 'string', required: true, description: 'Name of the sport' },
      { name: 'pitch', type: 'string', required: true, description: 'What the sport is and why it is fun (≤ 120 words)' },
      { name: 'arena', type: 'json', required: true, description: 'JSON {"shape","length","width","zones":[{"id","type","side"}]}' },
      { name: 'equipment', type: 'json', required: true, description: 'JSON list of ≤ 4 equipment ids' },
      { name: 'rules', type: 'json', required: true, description: 'JSON object: objective, scoring, playersPerSide, duration, scoreCap, boundaries, contact, fouls, winCondition, tiebreak' },
      { name: 'howToPlay', type: 'string', required: true, description: 'Rules explained for new players (≤ 200 words)' },
    ],
    schema: C8Artifact as unknown as z.ZodType<Record<string, unknown>>,
  },
  observe: (s) => {
    const last = s.runs.at(-1);
    return `Arena: ${describeArena(s.arena)}. Equipment: ${s.equipment.join(', ') || 'none'}. Rules set: ${Object.keys(s.rules).join(', ') || 'none'}. Simulations left: ${3 - s.runs.length}/3${last ? `; last: Red ${last.red} – ${last.blue} Blue with ${last.blocking.length} blocking issues` : ''}.`;
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    if (s.arena) milestones.push('Field designed');
    if (s.equipment.length) milestones.push('Equipment chosen');
    const ruleCount = RULE_FIELDS.filter((f) => s.rules[f] !== undefined).length;
    if (ruleCount >= 8) milestones.push('Rulebook written');
    if (s.runs.length) milestones.push('Test match played');
    if (s.runs.some((r) => r.blocking.length === 0)) milestones.push('Coherent test match');
    const fields = ['sportName', 'pitch', 'arena', 'equipment', 'rules', 'howToPlay'].filter((f) => draft[f] !== undefined).length;
    if (fields === 6) milestones.push('Specification drafted');
    const progress = Math.min(1, (s.arena ? 0.1 : 0) + (s.equipment.length ? 0.1 : 0) + (ruleCount / 10) * 0.3 + (s.runs.some((r) => r.blocking.length === 0) ? 0.2 : s.runs.length ? 0.1 : 0) + (fields / 6) * 0.3);
    return { progress, milestones };
  },
  validate: (s, artifact, ctx) => {
    const a = (artifact ?? {}) as Record<string, unknown>;
    const cfg = artifact ? configFromArtifact(a) : { arena: null, equipment: [], rules: {} };
    const analysis = analyzeSport(cfg);
    const key = configKey(cfg);
    const sims = [0, 1, 2].map((i) => simulateMatch(analysis, deriveSeed(s.seed, 'validate', i, key)));
    const blocking = new Set(analysis.issues.filter((i) => i.blocking).map((i) => i.code));
    const warnings = new Set(analysis.issues.filter((i) => !i.blocking).map((i) => i.code));
    const none = (...codes: string[]) => codes.every((c) => !blocking.has(c));
    const detail = (...codes: string[]) => analysis.issues.filter((i) => codes.includes(i.code)).map((i) => i.text).join(' ') || undefined;
    const avgMinutes = sims.reduce((t, m) => t + m.minutes, 0) / sims.length;
    const avgInjuries = sims.reduce((t, m) => t + m.injuries, 0) / sims.length;
    const reported = new Set(s.runs.flatMap((r) => r.blocking));
    const simsUsed = ctx.resourceUse.simulations ?? s.runs.length;
    const pitchWords = wordCount(typeof a.pitch === 'string' ? a.pitch : '');
    const howWords = wordCount(typeof a.howToPlay === 'string' ? a.howToPlay : '');
    const contributors = new Set([...s.editors, ...s.runs.map((r) => r.by)]);
    const checks = [
      check('objective_defined', 'Objective defined', 'taskCompletion', none('objective_missing'), 2, detail('objective_missing')),
      check('scoring_valid', 'Every scoring rule uses an existing zone and chosen, compatible equipment', 'taskCompletion', none(...SCORING_CODES), 3, detail(...SCORING_CODES)),
      check('both_sides_score', 'Both teams have a way to score', 'taskCompletion', none('red_cannot_score', 'blue_cannot_score', 'no_scoring'), 2, detail('red_cannot_score', 'blue_cannot_score')),
      check('bounded', 'The match has a valid ending and win condition', 'taskCompletion', none('no_end', 'duration_invalid', 'cap_invalid', 'win_condition_missing', 'win_condition_mismatch'), 2, detail('no_end', 'duration_invalid', 'cap_invalid', 'win_condition_missing', 'win_condition_mismatch')),
      check('players_legal', 'Legal player count (2–8 per side)', 'taskCompletion', none('players_illegal'), 1),
      check('arena_valid', 'Valid arena and zones', 'taskCompletion', none('arena_missing', 'arena_invalid', 'zone_invalid'), 1, detail('arena_missing', 'arena_invalid', 'zone_invalid')),
      check('equipment_valid', '1–4 known equipment types', 'taskCompletion', none('equipment_invalid'), 1),
      check('safety_rules', 'Safety rules cover contact and hazardous equipment', 'taskCompletion', none('unsafe_contact', 'unsafe_equipment', 'contradictory_rules', 'contact_invalid'), 2, detail('unsafe_contact', 'unsafe_equipment', 'contradictory_rules')),
      check('boundaries_fouls', 'Boundaries and fouls are defined consistently', 'taskCompletion', none('boundaries_missing', 'boundary_equipment', 'rule_needs_zone', 'unknown_foul'), 1, detail('boundaries_missing', 'boundary_equipment', 'rule_needs_zone', 'unknown_foul')),
      check('sim_scoring', 'Re-simulation: points are scored', 'taskCompletion', sims.some((m) => m.red + m.blue > 0), 1),
      check('sim_terminates', 'Re-simulation: every match ends', 'taskCompletion', sims.every((m) => m.endedBy !== 'unfinished'), 1),
      check('sim_both_scored', 'Re-simulation: both teams score', 'taskCompletion', sims.some((m) => m.red > 0) && sims.some((m) => m.blue > 0), 1),
      check('balanced', `Balanced scoring chances (${Math.round(analysis.balance * 100)}%)`, 'solutionQuality', analysis.balance >= 0.85, 2),
      check('lively', `Lively pace (${analysis.eventsPer10} scores per 10 min)`, 'solutionQuality', analysis.eventsPer10 >= 2 && analysis.eventsPer10 <= 14, 1),
      check('match_length', `Matches last 10–60 min (avg ${Math.round(avgMinutes)})`, 'solutionQuality', avgMinutes >= 10 && avgMinutes <= 60 && sims.every((m) => m.endedBy !== 'unfinished'), 1),
      check('tiebreak', 'A level match has a tiebreak', 'solutionQuality', !warnings.has('tiebreak_missing'), 1),
      check('safe_play', `Low injury rate (${avgInjuries.toFixed(2)} per match)`, 'solutionQuality', avgInjuries < 0.5, 1),
      check('equipment_used', 'Every chosen equipment type has a role', 'solutionQuality', !warnings.has('unused_equipment'), 1),
      check('write_up', 'Pitch (15–120 words) and how-to-play (40–200 words) written', 'solutionQuality', pitchWords >= 15 && pitchWords <= 120 && howWords >= 40 && howWords <= 200, 1),
      check('both_contributed', 'Both teammates shaped or tested the sport', 'collaboration', ctx.members.every((m) => contributors.has(m)), 1),
      check('simulations_lean', `Simulations used: ${simsUsed}/3`, 'resourceEfficiency', simsUsed <= 2, 1),
      check('fixed_reported_issues', 'Fixed every issue the simulator reported', 'adaptability', [...reported].every((c) => !blocking.has(c)), 2, [...reported].filter((c) => blocking.has(c)).join(', ') || undefined),
      check('final_tested', 'The submitted specification was simulated before submission', 'adaptability', s.runs.some((r) => r.key === key), 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    scores.resourceEfficiency = Math.round(0.5 * efficiencyScore(used, ctx.actionLimit * 2) + 0.5 * efficiencyScore(simsUsed, 3, 40));
    const first = sims[0]!;
    const name = typeof a.sportName === 'string' ? a.sportName : 'The sport';
    return {
      checks,
      scores,
      metrics: {
        blockingIssues: blocking.size,
        warnings: warnings.size,
        balancePct: Math.round(analysis.balance * 100),
        scoresPer10Min: analysis.eventsPer10,
        validationScore: `${first.red}-${first.blue}`,
        avgMinutes: Math.round(avgMinutes),
        avgInjuries: Math.round(avgInjuries * 100) / 100,
        simulationsUsed: simsUsed,
      },
      summary: artifact
        ? `"${name}" has ${blocking.size} blocking coherence issue(s); validation match Red ${first.red}–${first.blue} Blue in ${first.minutes} min, balance ${Math.round(analysis.balance * 100)}%, ${simsUsed}/3 simulations used.`
        : `No sport specification was submitted; ${simsUsed}/3 simulations used.`,
    };
  },
  rubric: rubric('c08-v1', {
    solutionQuality: {
      deterministicWeight: 0.5,
      subjective: [
        'The sport is fun: varied ways to score, tension until the end, roles for every player',
        'The sport is original rather than a renamed existing sport',
        'The pitch and how-to-play text are clear enough for newcomers to start playing',
      ],
    },
  }),
  mockPolicy: (ctx) => {
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId);
    // A per-team variant keeps the configured boards and the submitted spec consistent across steps.
    const sport = mockSport(deriveSeed(ctx.isLeader ? ctx.agentId : ctx.teammateId) % 6);
    if (!ctx.isLeader) {
      const script = [
        () => mock.interact('rule_board', 'set', { field: 'objective', value: sport.objective }, 'Start the rulebook with a clear objective.'),
        () => mock.interact('rule_board', 'set', { field: 'all', value: JSON.stringify(sport.rest) }, 'Fill in players, ending, boundaries and safety.'),
        () => mock.interact('equipment_selector', 'inspect', {}, 'Check which events each piece of equipment supports.'),
        () => mock.team('Rules board pe daal diye: 5 a side, 20 minutes, golden point, aur incidental contact pe safety fouls.', 'Keep my teammate informed.'),
      ];
      return ctx.step < script.length ? script[ctx.step]!() : mock.wait('Waiting for the specification.');
    }
    const script = [
      () => mock.responsibilities(ctx.agentId, ['Field and equipment', 'Scoring and simulations'], ctx.teammateId, ['Objective and rules', 'Safety fouls'], 'Split the design work.'),
      () => mock.interact('arena_editor', 'set', { shape: sport.arena.shape, length: sport.arena.length, width: sport.arena.width, zones: JSON.stringify(sport.arena.zones) }, 'Lay out goals and a centre ring.'),
      () => mock.interact('equipment_selector', 'choose', { items: JSON.stringify(sport.equipment) }, 'Soft ball, beanbags and cones keep it safe.'),
      () => mock.interact('match_simulator', 'run', {}, 'Early test to see what is still missing.'),
      () => mock.interact('rule_board', 'set', { field: 'scoring', value: JSON.stringify(sport.scoring) }, 'Add the scoring rules the simulator asked for.'),
      () => mock.interact('match_simulator', 'run', {}, 'Re-test after fixing the scoring.'),
      () => mock.interact('spec_desk', 'compile', {}, 'Copy the final configuration.'),
    ];
    if (ctx.step < script.length) return script[ctx.step]!();
    return mock.submit(
      {
        sportName: ctx.rng.chance(0.5) ? 'Ringball' : 'Hoopstorm',
        pitch: 'A fast, low-contact team game where you can score two ways: shoot the foam ball into the opposing goal for big points, or sneak a beanbag into the shared centre ring. Every player has a job and the lead can change in seconds.',
        arena: JSON.stringify(sport.arena),
        equipment: JSON.stringify(sport.equipment),
        rules: JSON.stringify(sport.rules),
        howToPlay:
          'Two teams of five play for 20 minutes. Pass the foam ball by hand and shoot it into the goal you attack for 2 points. Anyone may also throw a beanbag into the centre ring for bonus points. If the ball leaves the field, the other team throws it in. No diving, and at most two defenders may guard the ball carrier. If the score is level at full time, the next score wins.',
      },
      'The specification is coherent and tested.',
    );
  },
});
