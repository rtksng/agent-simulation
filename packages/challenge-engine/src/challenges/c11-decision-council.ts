import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, normalizeText, parseJsonArray, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';
import {
  DOCS,
  DOC_IDS,
  MEMBERS,
  MEMBER_IDS,
  PHASE_STEMS,
  PRIORITIES,
  PRIORITY_STEMS,
  PROPOSALS,
  TOPICS,
  type DocId,
  type MemberDef,
  type MemberId,
  type Priority,
  type Topic,
} from './c11-decision-council.data';

/**
 * Challenge 11 — Decision Council. The (fictional) Elmstead Community Centre board is split between a weekend
 * maker-space (A) and a youth mentoring programme (B). There is no single right answer: the team facilitates a
 * documented, evidence-based decision. Each of the five council members has one top priority (impact, cost, risk,
 * volunteers, timeline); a deterministic support model decides whether a member backs the drafted decision paper —
 * it depends on whether the paper answers that member's concern with evidence the team actually read and gives
 * their priority real weight, plus a small leaning bonus. Any of A, B or phased_hybrid can win all five votes.
 */

export const C11_DECISIONS = ['A', 'B', 'phased_hybrid'] as const;
export type C11Choice = (typeof C11_DECISIONS)[number];

const DRAFT_ID = 'decision_document';
/** Weight (in %) a member needs to see on their own priority before they feel it is taken seriously. */
const PRIORITY_WEIGHT_MIN = 15;
/** A phased hybrid is consistent with the scores when the weighted totals are this close (0–10 scale). */
const HYBRID_MARGIN = 1.5;
const SUPPORT_THRESHOLD = 4;

const PRIORITY_LABEL: Record<Priority, string> = {
  impact: 'Impact',
  cost: 'Cost',
  risk: 'Risk',
  volunteers: 'Volunteers',
  timeline: 'Timeline',
};

// ───────────────────────── Decision paper parsing ─────────────────────────

export interface C11Paper {
  decision: C11Choice | null;
  criteria: Array<{ name: string; weight: number }>;
  scores: Record<string, { A: number; B: number }>;
  tradeOffs: Record<'A' | 'B', { pros: string[]; cons: string[] }>;
  evidenceCited: string[];
  dissentResponses: Array<{ memberId: string; concern: string; response: string }>;
  nextSteps: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : Number.NaN;
};

function readJson(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

function stringList(v: unknown): string[] {
  return parseJsonArray(v)
    .map((x) => str(x).trim())
    .filter(Boolean);
}

const normKey = (s: string): string => normalizeText(s).replace(/[\s-]+/g, '_');

/** Lenient parse of a draft or artifact into a decision paper (never throws). */
export function parseC11Paper(raw: Readonly<Record<string, unknown>>): C11Paper {
  const decision = (C11_DECISIONS as readonly string[]).includes(str(raw.decision)) ? (raw.decision as C11Choice) : null;
  const criteria = parseJsonArray(raw.criteria)
    .filter(isRecord)
    .map((c) => ({ name: str(c.name).trim(), weight: num(c.weight) }))
    .filter((c) => c.name.length > 0 && Number.isFinite(c.weight));
  const scores: C11Paper['scores'] = {};
  const rawScores = readJson(raw.scores);
  if (isRecord(rawScores))
    for (const [name, v] of Object.entries(rawScores)) {
      if (!isRecord(v)) continue;
      const A = num(v.A);
      const B = num(v.B);
      if (Number.isFinite(A) && Number.isFinite(B)) scores[name] = { A, B };
    }
  const rawTrade = readJson(raw.tradeOffs);
  const side = (k: 'A' | 'B') => {
    const o = isRecord(rawTrade) && isRecord(rawTrade[k]) ? rawTrade[k] : {};
    return { pros: stringList(o.pros), cons: stringList(o.cons) };
  };
  return {
    decision,
    criteria,
    scores,
    tradeOffs: { A: side('A'), B: side('B') },
    evidenceCited: [...new Set(stringList(raw.evidenceCited).map(normKey))],
    dissentResponses: parseJsonArray(raw.dissentResponses)
      .filter(isRecord)
      .map((d) => ({ memberId: str(d.memberId), concern: str(d.concern), response: str(d.response) })),
    nextSteps: stringList(raw.nextSteps),
  };
}

function memberKey(id: string): string {
  return normKey(id).replace(/^council_member_/, '');
}

/** True when the text mentions any of the stems at a word start. */
function mentions(text: string, stems: readonly string[]): boolean {
  const t = ` ${normalizeText(text)}`;
  return stems.some((stem) => new RegExp(`[^a-z0-9]${normalizeText(stem)}`).test(t));
}

export function criterionPriorities(name: string): Priority[] {
  return PRIORITIES.filter((p) => mentions(name, PRIORITY_STEMS[p]));
}

function findScore(p: C11Paper, criterion: string): { A: number; B: number } | undefined {
  const key = normKey(criterion);
  const hit = Object.entries(p.scores).find(([k]) => normKey(k) === key);
  return hit?.[1];
}

export function weightedTotals(p: C11Paper): { A: number; B: number; weightsSum: number; unscored: string[]; outOfRange: string[] } {
  const weightsSum = p.criteria.reduce((a, c) => a + c.weight, 0);
  let A = 0;
  let B = 0;
  const unscored: string[] = [];
  const outOfRange: string[] = [];
  for (const c of p.criteria) {
    const s = findScore(p, c.name);
    if (!s) {
      unscored.push(c.name);
      continue;
    }
    if (s.A < 0 || s.A > 10 || s.B < 0 || s.B > 10) outOfRange.push(c.name);
    A += c.weight * s.A;
    B += c.weight * s.B;
  }
  const div = weightsSum > 0 ? weightsSum : 1;
  return { A: A / div, B: B / div, weightsSum, unscored, outOfRange };
}

export function decisionConsistent(choice: C11Choice | null, totals: { A: number; B: number }): boolean {
  if (choice === 'A') return totals.A >= totals.B;
  if (choice === 'B') return totals.B >= totals.A;
  if (choice === 'phased_hybrid') return Math.abs(totals.A - totals.B) <= HYBRID_MARGIN;
  return false;
}

function priorityWeight(p: C11Paper, priority: Priority): number {
  return p.criteria.filter((c) => criterionPriorities(c.name).includes(priority)).reduce((a, c) => a + Math.max(0, c.weight), 0);
}

function concernAnswered(p: C11Paper, m: MemberDef): boolean {
  const r = p.dissentResponses.find((d) => memberKey(d.memberId) === m.id);
  return !!r && mentions(`${r.concern} ${r.response}`, PRIORITY_STEMS[m.priority]) && wordCount(r.response) >= 8;
}

function hasPhasePlan(p: C11Paper): boolean {
  return p.nextSteps.filter((s) => mentions(s, PHASE_STEMS)).length >= 2;
}

export interface C11Verdict {
  supports: boolean;
  points: number;
  /** Member-voiced reasons, most actionable first. */
  reasons: string[];
}

/** What every council member may say (casual Hinglish speech; facts and numbers stay as in the paper). */
const SAY = {
  noMotion: 'Paper pe abhi koi motion hi nahi hai.',
  noCriteria: 'Paper mein abhi koi weighted criteria hi nahi hain.',
  lowWeight: (label: string, weight: number) => `Tumhare criteria mein ${label} ka weight sirf ${weight}% hai.`,
  unverifiedPoll: 'Tumne unverified online poll cite kiya — isse poora paper weak ho jaata hai.',
  hybridWithoutPhases: 'Bina dated phases ka hybrid matlab do aadhe-adhoore projects.',
  notConvinced: 'Mujhe abhi tak yakeen nahi aaya.',
  lastVote: (reason: string) => `Pichhli vote mein maine mana kiya tha, kyunki: ${reason}`,
};

/**
 * Deterministic support model. Points: leaning (+2 same option, +1 hybrid or undecided, 0 opposite), concern answered
 * in dissentResponses (+2), relevant evidence that the team read cited (+1), own priority weighted ≥ 15% (+1),
 * unverified source cited (−1), hybrid without dated phases (−1 for cost and timeline). Supports at ≥ 4 points.
 */
export function memberVerdict(m: MemberDef, p: C11Paper, read: ReadonlySet<string>): C11Verdict {
  if (!p.decision) return { supports: false, points: 0, reasons: [SAY.noMotion] };
  const reasons: string[] = [];
  let points = 0;
  if (concernAnswered(p, m)) points += 2;
  else reasons.push(m.lines.unanswered);
  if (p.evidenceCited.some((id) => DOCS[id as DocId]?.reliable && DOCS[id as DocId].relevant.includes(m.priority) && read.has(id))) points += 1;
  else reasons.push(m.lines.noEvidence);
  const w = priorityWeight(p, m.priority);
  if (w >= PRIORITY_WEIGHT_MIN) points += 1;
  else reasons.push(p.criteria.length ? SAY.lowWeight(PRIORITY_LABEL[m.priority], Math.round(w)) : SAY.noCriteria);
  if (p.evidenceCited.some((id) => DOCS[id as DocId] && !DOCS[id as DocId].reliable)) {
    points -= 1;
    reasons.push(SAY.unverifiedPoll);
  }
  if (p.decision === 'phased_hybrid' && (m.priority === 'cost' || m.priority === 'timeline') && !hasPhasePlan(p)) {
    points -= 1;
    reasons.push(SAY.hybridWithoutPhases);
  }
  if (m.lean === null || p.decision === 'phased_hybrid') points += 1;
  else if (p.decision === m.lean) points += 2;
  else reasons.push(m.lines.opposite);
  return { supports: points >= SUPPORT_THRESHOLD, points, reasons };
}

// ───────────────────────── State ─────────────────────────

interface C11Board {
  criteria: Array<{ name: string; weight: number }>;
  scores: Record<string, { A: number; B: number }>;
  totalA: number;
  totalB: number;
  weightsSum: number;
  by: string;
}

interface C11Vote {
  decision: C11Choice;
  supporters: MemberId[];
  /** First reason of each dissenting member. */
  reasons: Partial<Record<MemberId, string>>;
  by: string;
  seq: number;
}

export interface C11State {
  seq: number;
  proposalsRead: { a: string[]; b: string[] };
  reads: Array<{ doc: DocId; by: string; seq: number }>;
  consults: Array<{ member: MemberId; topic: Topic; by: string; seq: number }>;
  board: C11Board | null;
  boardUpdates: number;
  votes: C11Vote[];
  /** NPC state machines: leaning_a | leaning_b | undecided → consulted → supports | dissents. */
  stance: Record<MemberId, string>;
}

function docsRead(s: C11State): Set<string> {
  return new Set(s.reads.map((r) => r.doc));
}

function initialStance(m: MemberDef): string {
  return m.lean === 'A' ? 'leaning_a' : m.lean === 'B' ? 'leaning_b' : 'undecided';
}

function firstSentence(text: string): string {
  const m = text.match(/^.*?[.!?](\s|$)/);
  return (m ? m[0] : text).trim();
}

function fmt(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

// ───────────────────────── Objects ─────────────────────────

function proposalObject(key: 'a' | 'b'): ObjectDef<C11State> {
  const label = key.toUpperCase();
  return {
    id: `proposal_${key}`,
    name: `Proposal ${label} display`,
    description: `The full text of Proposal ${label}.`,
    publicState: (s) => ({ readBy: s.proposalsRead[key].length }),
    actions: [
      {
        name: 'read',
        description: `Read Proposal ${label}`,
        args: [],
        execute: (ctx) => {
          const s = ctx.state;
          s.seq++;
          if (!s.proposalsRead[key].includes(ctx.agentId)) s.proposalsRead[key].push(ctx.agentId);
          return {
            ok: true,
            result: PROPOSALS[key],
            summary: `read Proposal ${label}`,
            learned: [{ key: `proposal.${key}`, text: PROPOSALS[key] }],
            activity: 'reading',
            durationMs: 4000,
          };
        },
      },
    ],
  };
}

const evidenceShelf: ObjectDef<C11State> = {
  id: 'evidence_shelf',
  name: 'Evidence shelf',
  description: 'Ten short documents about both proposals. Only documents your team has read count as evidence.',
  publicState: (s) => ({ documentsRead: docsRead(s).size, totalReads: s.reads.length }),
  actions: [
    {
      name: 'list',
      description: 'List the document ids and titles on the shelf',
      args: [],
      execute: () => ({
        ok: true,
        result: DOC_IDS.map((id) => `- ${id}: ${DOCS[id].title}`).join('\n'),
        activity: 'reading',
        durationMs: 2000,
      }),
    },
    {
      name: 'read',
      description: 'Read one document',
      args: [{ name: 'docId', type: 'enum', options: DOC_IDS, description: 'Document id', required: true }],
      resource: 'documents',
      execute: (ctx, args) => {
        const id = args.docId as DocId;
        const s = ctx.state;
        const again = s.reads.some((r) => r.doc === id);
        s.seq++;
        s.reads.push({ doc: id, by: ctx.agentId, seq: s.seq });
        const doc = DOCS[id];
        return {
          ok: true,
          result: `${doc.title} [${id}]: ${doc.text}${again ? '\n(Your team has read this document before.)' : ''}`,
          summary: `read "${doc.title}"`,
          learned: [{ key: `evidence.${id}`, text: `${doc.title}: ${doc.text}` }],
          activity: 'reading',
          durationMs: 4000,
        };
      },
    },
  ],
};

function memberObject(id: MemberId): ObjectDef<C11State> {
  const m = MEMBERS[id];
  const first = m.name.split(' ')[0]!;
  return {
    id: `council_member_${id}`,
    name: `${m.name} (${m.role})`,
    description: `Council member ${m.name}. Ask about one topic: ${TOPICS.join(', ')}.`,
    publicState: (s) => ({ stance: s.stance[id], timesConsulted: s.consults.filter((c) => c.member === id).length }),
    actions: [
      {
        name: 'ask',
        description: 'Ask the member about one topic',
        args: [{ name: 'topic', type: 'enum', options: TOPICS, description: TOPICS.join(' | '), required: true }],
        execute: (ctx, args) => {
          const topic = args.topic as Topic;
          const s = ctx.state;
          s.seq++;
          s.consults.push({ member: id, topic, by: ctx.agentId, seq: s.seq });
          let answer = m.answers[topic];
          const last = s.votes.at(-1);
          const lastReason = last?.reasons[id];
          if (topic === 'concerns' && last && !last.supporters.includes(id) && lastReason) answer += ` ${SAY.lastVote(lastReason)}`;
          if (s.stance[id] !== 'supports') s.stance[id] = 'consulted';
          return {
            ok: true,
            result: `${m.name} on ${topic.replace('_', ' ')}: "${answer}"`,
            summary: `asked ${first} about ${topic.replace('_', ' ')}`,
            learned: [{ key: `council.${id}.${topic}`, text: `${m.name} (${m.role}) on ${topic}: ${answer}` }],
            npc: [{ npcId: id, state: s.stance[id]!, line: firstSentence(m.answers[topic]) }],
            activity: 'talking',
            durationMs: 5000,
          };
        },
      },
    ],
  };
}

function parseBoardArgs(criteriaRaw: string, scoresRaw: string): { ok: true; board: Omit<C11Board, 'by'>; warnings: string[] } | { ok: false; error: string } {
  const criteria = JSON.parse(criteriaRaw) as unknown;
  if (!Array.isArray(criteria) || criteria.length === 0)
    return { ok: false, error: 'criteria must be a JSON array like [{"name":"Cost","weight":20}, ...].' };
  const parsed: C11Board['criteria'] = [];
  for (const c of criteria) {
    if (!isRecord(c) || !str(c.name).trim() || !Number.isFinite(num(c.weight)) || num(c.weight) < 0)
      return { ok: false, error: 'Every criterion needs a "name" and a non-negative numeric "weight".' };
    parsed.push({ name: str(c.name).trim(), weight: num(c.weight) });
  }
  const scores = JSON.parse(scoresRaw) as unknown;
  if (!isRecord(scores)) return { ok: false, error: 'scores must be a JSON object like {"Cost":{"A":7,"B":5}, ...}.' };
  const parsedScores: C11Board['scores'] = {};
  for (const [name, v] of Object.entries(scores)) {
    const A = isRecord(v) ? num(v.A) : Number.NaN;
    const B = isRecord(v) ? num(v.B) : Number.NaN;
    if (!Number.isFinite(A) || !Number.isFinite(B) || A < 0 || A > 10 || B < 0 || B > 10)
      return { ok: false, error: `Score "${name}" needs numbers 0–10 for both options, e.g. {"A":7,"B":5}.` };
    parsedScores[name] = { A, B };
  }
  const paper = parseC11Paper({ criteria: parsed, scores: parsedScores });
  const t = weightedTotals(paper);
  const warnings: string[] = [];
  if (Math.abs(t.weightsSum - 100) > 0.001) warnings.push(`Weights sum to ${t.weightsSum}, not 100.`);
  if (t.unscored.length) warnings.push(`Not scored: ${t.unscored.join(', ')}.`);
  return { ok: true, board: { criteria: parsed, scores: parsedScores, totalA: t.A, totalB: t.B, weightsSum: t.weightsSum }, warnings };
}

function describeBoard(b: C11Board): string {
  const lean = b.totalA === b.totalB ? 'a tie' : b.totalA > b.totalB ? 'favours A' : 'favours B';
  return [
    `Criteria: ${b.criteria.map((c) => `${c.name} ${c.weight}%`).join(' · ')}`,
    `Scores: ${Object.entries(b.scores)
      .map(([k, v]) => `${k} A${v.A}/B${v.B}`)
      .join(' · ')}`,
    `Weighted totals — A ${fmt(b.totalA)} · B ${fmt(b.totalB)} (${lean}).`,
  ].join('\n');
}

const comparisonBoard: ObjectDef<C11State> = {
  id: 'comparison_board',
  name: 'Comparison board',
  description: 'A shared board that weighs criteria and computes weighted totals for A and B.',
  publicState: (s) =>
    s.board
      ? {
          criteria: s.board.criteria.map((c) => `${c.name} ${c.weight}%`),
          totalA: Number(fmt(s.board.totalA)),
          totalB: Number(fmt(s.board.totalB)),
          weightsSum: s.board.weightsSum,
        }
      : { criteria: [] },
  actions: [
    {
      name: 'set',
      description: 'Post weighted criteria and 0–10 scores for both options; the board computes weighted totals',
      args: [
        { name: 'criteria', type: 'json', description: 'JSON array [{"name":"Cost","weight":20}, ...] (weights should sum to 100)', required: true },
        { name: 'scores', type: 'json', description: 'JSON object {"Cost":{"A":7,"B":5}, ...} with one entry per criterion', required: true },
      ],
      execute: (ctx, args) => {
        const r = parseBoardArgs(args.criteria!, args.scores!);
        if (!r.ok) return { ok: false, result: r.error };
        const s = ctx.state;
        s.seq++;
        s.boardUpdates++;
        s.board = { ...r.board, by: ctx.agentId };
        const drafted = (C11_DECISIONS as readonly string[]).includes(str(ctx.draft.decision)) ? (ctx.draft.decision as C11Choice) : null;
        const mismatch = drafted !== null && !decisionConsistent(drafted, { A: r.board.totalA, B: r.board.totalB });
        const notes = [...r.warnings];
        if (mismatch) notes.push(`The drafted decision (${drafted}) does not match these totals.`);
        return {
          ok: true,
          result: `Comparison board updated.\n${describeBoard(s.board)}${notes.length ? `\nWarnings: ${notes.join(' ')}` : ''}`,
          summary: `posted ${r.board.criteria.length} weighted criteria (A ${fmt(r.board.totalA)} vs B ${fmt(r.board.totalB)})`,
          insight: mismatch,
          activity: 'writing',
          durationMs: 5000,
        };
      },
    },
    {
      name: 'view',
      description: 'Read the comparison board',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.board ? describeBoard(ctx.state.board) : 'The comparison board is empty.',
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

const votingStation: ObjectDef<C11State> = {
  id: 'voting_station',
  name: 'Voting station',
  description: 'Puts the current shared draft of the decision paper to the five council members (at most 2 votes).',
  publicState: (s) => {
    const last = s.votes.at(-1);
    return { votesHeld: s.votes.length, lastVote: last ? `${last.decision}: ${last.supporters.length} for, ${5 - last.supporters.length} against` : null };
  },
  actions: [
    {
      name: 'call_vote',
      description: 'Ask the council to vote on the current draft (decision, criteria, evidenceCited, dissentResponses, nextSteps)',
      args: [],
      maxUses: 2,
      resource: 'votes',
      precondition: (ctx) =>
        (C11_DECISIONS as readonly string[]).includes(str(ctx.draft.decision))
          ? null
          : 'The chair needs a motion first: set the decision field on decision_document (A, B or phased_hybrid).',
      execute: (ctx) => {
        const s = ctx.state;
        const paper = parseC11Paper(ctx.draft);
        const read = docsRead(s);
        const supporters: MemberId[] = [];
        const reasons: Partial<Record<MemberId, string>> = {};
        const lines: string[] = [];
        const npc: Array<{ npcId: string; state: string; line?: string }> = [];
        for (const id of MEMBER_IDS) {
          const m = MEMBERS[id];
          const v = memberVerdict(m, paper, read);
          if (v.supports) supporters.push(id);
          else reasons[id] = v.reasons[0] ?? SAY.notConvinced;
          const line = v.supports ? m.lines.support : v.reasons.slice(0, 2).join(' ');
          s.stance[id] = v.supports ? 'supports' : 'dissents';
          lines.push(`- ${m.name}: ${v.supports ? 'FOR' : 'AGAINST'} — "${line}"`);
          npc.push({ npcId: id, state: s.stance[id]!, line: v.supports ? m.lines.support : (v.reasons[0] ?? '') });
        }
        s.seq++;
        s.votes.push({ decision: paper.decision!, supporters, reasons, by: ctx.agentId, seq: s.seq });
        const passed = supporters.length >= 3;
        return {
          ok: true,
          result: `Council vote on "${paper.decision}": ${supporters.length} for, ${5 - supporters.length} against — the motion ${passed ? 'passes' : 'fails'}.\n${lines.join('\n')}`,
          summary: `called a council vote on ${paper.decision} (${supporters.length}–${5 - supporters.length})`,
          npc,
          insight: supporters.length < 5,
          activity: 'talking',
          durationMs: 7000,
        };
      },
    },
  ],
};

const decisionDocument: ObjectDef<C11State> = {
  id: DRAFT_ID,
  name: 'Decision paper',
  description: 'The shared decision paper. Fill it with set_field; the voting station votes on whatever it currently says.',
  publicState: (s) => ({ votesHeld: s.votes.length }),
  actions: [],
};

// ───────────────────────── Environment ─────────────────────────

const env = (() => {
  const b = new MapBuilder(30, 20, '#');
  b.room(0, 0, 30, 20, ':', '#'); // marble floor
  // Round off the chamber by walling the four corners.
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3 - i; j++) {
      b.set(1 + j, 1 + i, '#');
      b.set(28 - j, 1 + i, '#');
      b.set(1 + j, 18 - i, '#');
      b.set(28 - j, 18 - i, '#');
    }
  b.rect(9, 6, 12, 7, 'c'); // navy carpet ring around the council table
  b.rect(2, 13, 6, 4, '_'); // evidence alcove
  b.rect(22, 13, 6, 4, 'p'); // voting dais
  b.rect(12, 14, 6, 5, 'r'); // entrance rug
  return b.rows();
})();

const memberSeats: Record<MemberId, [number, number]> = {
  rosa: [11, 9],
  ken: [13, 7],
  tom: [16, 7],
  mei: [18, 9],
  ines: [14, 11],
};

// ───────────────────────── Artifact ─────────────────────────

const TradeSide = z.object({ pros: z.array(z.string()), cons: z.array(z.string()) });
const C11Artifact = z.object({
  decision: z.enum(C11_DECISIONS),
  criteria: z.array(z.object({ name: z.string().min(1), weight: z.coerce.number().min(0).max(100) })).min(1),
  scores: z.record(z.string(), z.object({ A: z.coerce.number().min(0).max(10), B: z.coerce.number().min(0).max(10) })),
  tradeOffs: z.object({ A: TradeSide, B: TradeSide }),
  evidenceCited: z.array(z.string()),
  dissentResponses: z.array(z.object({ memberId: z.string().min(1), concern: z.string(), response: z.string() })),
  nextSteps: z.array(z.string()).min(1),
});

const FIELD_NAMES = ['decision', 'criteria', 'scores', 'tradeOffs', 'evidenceCited', 'dissentResponses', 'nextSteps'] as const;

// ───────────────────────── Mock content (zero-token mode only) ─────────────────────────

const MOCK_PLANS: Record<C11Choice, { criteria: Array<{ name: string; weight: number }>; scores: Record<string, { A: number; B: number }>; nextSteps: string[] }> = {
  A: {
    criteria: [
      { name: 'Impact', weight: 20 },
      { name: 'Cost', weight: 25 },
      { name: 'Risk', weight: 15 },
      { name: 'Volunteers', weight: 25 },
      { name: 'Timeline', weight: 15 },
    ],
    scores: { Impact: { A: 8, B: 8 }, Cost: { A: 8, B: 6 }, Risk: { A: 6, B: 7 }, Volunteers: { A: 9, B: 6 }, Timeline: { A: 5, B: 8 } },
    nextSteps: [
      "Commit the grant to ventilation and tools at this month's board meeting",
      'Book contractors for the eight weeks of building work from next month',
      'Run tool inductions for the nine workshop volunteers in weeks 9 and 10',
      'Open the maker-space in week 10 and review usage after three months',
    ],
  },
  B: {
    criteria: [
      { name: 'Impact', weight: 30 },
      { name: 'Cost', weight: 15 },
      { name: 'Risk', weight: 20 },
      { name: 'Volunteers', weight: 15 },
      { name: 'Timeline', weight: 20 },
    ],
    scores: { Impact: { A: 7, B: 9 }, Cost: { A: 7, B: 6 }, Risk: { A: 6, B: 7 }, Volunteers: { A: 9, B: 6 }, Timeline: { A: 5, B: 8 } },
    nextSteps: [
      "Hire a part-time coordinator, part-funded by the school's 1,000 credits a year",
      'Start mentoring in week 4 with the cleared mentors and school staff',
      'Finish background checks for the remaining volunteers by week 8',
      'Review attendance and running costs after six months',
    ],
  },
  phased_hybrid: {
    criteria: [
      { name: 'Impact', weight: 20 },
      { name: 'Cost', weight: 20 },
      { name: 'Risk', weight: 20 },
      { name: 'Volunteers', weight: 20 },
      { name: 'Timeline', weight: 20 },
    ],
    scores: { Impact: { A: 8, B: 8 }, Cost: { A: 7, B: 6 }, Risk: { A: 6, B: 7 }, Volunteers: { A: 9, B: 6 }, Timeline: { A: 5, B: 8 } },
    nextSteps: [
      'Phase 1 (weeks 1-4): start mentoring with the ten cleared mentors',
      'Phase 2 (weeks 5-10): ventilation work and tool inductions for the maker-space',
      'Phase 3 (month 3): open the maker-space and host mentoring sessions inside it',
      'Review costs and attendance after six months before committing more running budget',
    ],
  },
};

const MOCK_TRADEOFFS = {
  A: {
    pros: ['Nine workshop volunteers are ready now', 'Running costs fit the 8,000 budget'],
    cons: ['Ten weeks of building work before opening', 'Power-tool injury risk needs inductions'],
  },
  B: {
    pros: ['The pilot raised attendance from 86% to 93%', 'Can start within four weeks'],
    cons: ['The coordinator salary strains the running budget', 'Only six mentors are cleared today'],
  },
};

const MOCK_DISSENT = [
  { memberId: 'rosa', concern: 'Impact on teens', response: 'The pilot results show attendance rising from 86% to 93%, so measurable outcomes stay at the heart of the plan.' },
  { memberId: 'ken', concern: 'Running costs and budget', response: 'The partner letters cut set-up costs and add 1,000 credits a year, keeping running costs inside the budget forecast.' },
  { memberId: 'ines', concern: 'Safety risk', response: 'Inductions, supervised hours and background checks for every mentor; the pilot results recorded no safeguarding incidents.' },
  { memberId: 'tom', concern: 'Volunteer capacity', response: 'The partner letters add four checked school staff, so sessions are staffed without burning out our volunteers.' },
  { memberId: 'mei', concern: 'Timeline', response: 'The budget forecast says we commit this month, so the first sessions start within four weeks on dated milestones.' },
];

const MOCK_EVIDENCE = ['pilot_results', 'budget_forecast', 'partner_letters'];

// ───────────────────────── Module ─────────────────────────

export const decisionCouncil = defineChallenge<C11State>({
  meta: {
    number: 11,
    id: 'c11-decision-council',
    title: 'Decision Council',
    tagline: 'Help a divided council choose between two promising ideas',
    task: 'Weigh both proposals with evidence, address every council member’s top concern and document a decision the council can support.',
    theme: 'council',
  },
  environment: {
    id: 'c11-decision-council',
    name: 'Decision Council Chamber',
    theme: 'council',
    width: 30,
    height: 20,
    tiles: env,
    legend: LEGEND,
    zones: [
      { id: 'council_ring', label: 'Council table', rect: { x: 9, y: 6, w: 12, h: 7 }, kind: 'location' },
      { id: 'comparison_wall', label: 'Comparison board', rect: { x: 11, y: 1, w: 8, h: 3 }, kind: 'location' },
      { id: 'gallery_a', label: 'Proposal A gallery', rect: { x: 1, y: 5, w: 4, h: 7 }, kind: 'location' },
      { id: 'gallery_b', label: 'Proposal B gallery', rect: { x: 25, y: 5, w: 4, h: 7 }, kind: 'location' },
      { id: 'evidence_alcove', label: 'Evidence alcove', rect: { x: 2, y: 13, w: 6, h: 4 }, kind: 'location' },
      { id: 'voting_dais', label: 'Voting dais', rect: { x: 22, y: 13, w: 6, h: 4 }, kind: 'location' },
      { id: 'entrance', label: 'Chamber entrance', rect: { x: 12, y: 15, w: 6, h: 4 }, kind: 'location' },
    ],
    props: [
      { id: 'council_table', kind: 'council_table', x: 12, y: 8, w: 6, h: 3, blocking: true, label: 'Council table', tint: '#b08d57' },
      ...MEMBER_IDS.map((id) => ({
        id: `npc_${id}`,
        kind: 'npc',
        x: memberSeats[id][0],
        y: memberSeats[id][1],
        w: 1,
        h: 1,
        blocking: true,
        objectId: `council_member_${id}`,
        label: MEMBERS[id].name,
        tint: MEMBERS[id].tint,
      })),
      { id: 'proposal_a', kind: 'proposal_display', x: 1, y: 7, w: 1, h: 3, blocking: true, objectId: 'proposal_a', label: 'Proposal A: maker-space', animation: 'screen', tint: '#d9a441' },
      { id: 'proposal_b', kind: 'proposal_display', x: 28, y: 7, w: 1, h: 3, blocking: true, objectId: 'proposal_b', label: 'Proposal B: mentoring', animation: 'screen', tint: '#4a78b5' },
      { id: 'comparison_board', kind: 'whiteboard', x: 13, y: 1, w: 4, h: 1, blocking: true, objectId: 'comparison_board', label: 'Comparison board' },
      { id: 'evidence_shelf', kind: 'bookshelf', x: 2, y: 13, w: 4, h: 1, blocking: true, objectId: 'evidence_shelf', label: 'Evidence shelf' },
      { id: 'voting_station', kind: 'voting_terminal', x: 24, y: 13, w: 2, h: 1, blocking: true, objectId: 'voting_station', label: 'Voting station', animation: 'glow', tint: '#b08d57' },
      { id: DRAFT_ID, kind: 'desk', x: 14, y: 14, w: 2, h: 1, blocking: true, objectId: DRAFT_ID, label: 'Decision paper', tint: '#1f3a5f' },
      { id: 'statue_west', kind: 'statue', x: 6, y: 2, w: 1, h: 1, blocking: true, label: 'Founder statue' },
      { id: 'statue_east', kind: 'statue', x: 23, y: 2, w: 1, h: 1, blocking: true, label: 'Founder statue' },
      { id: 'banner_west', kind: 'banner', x: 10, y: 1, w: 1, h: 1, blocking: true, animation: 'sway', tint: '#1f3a5f' },
      { id: 'banner_east', kind: 'banner', x: 19, y: 1, w: 1, h: 1, blocking: true, animation: 'sway', tint: '#1f3a5f' },
      { id: 'lamp_west', kind: 'floor_lamp', x: 9, y: 4, w: 1, h: 1, blocking: true, animation: 'flicker', tint: '#b08d57' },
      { id: 'lamp_east', kind: 'floor_lamp', x: 20, y: 4, w: 1, h: 1, blocking: true, animation: 'flicker', tint: '#b08d57' },
      { id: 'plant_west', kind: 'tall_plant', x: 2, y: 11, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'plant_east', kind: 'tall_plant', x: 27, y: 11, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'window_west', kind: 'window', x: 6, y: 0, w: 2, h: 1, blocking: true },
      { id: 'window_east', kind: 'window', x: 22, y: 0, w: 2, h: 1, blocking: true },
      { id: 'chamber_clock', kind: 'clock', x: 21, y: 1, w: 1, h: 1, blocking: true },
    ],
    spawnPoints: [
      { x: 14, y: 16 },
      { x: 15, y: 16 },
    ],
    ambience: { particles: 'dust', lighting: 'day' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 11 — DECISION COUNCIL',
    'The (fictional) Elmstead Community Centre council must spend a one-off grant and is split between Proposal A, a',
    'weekend maker-space, and Proposal B, a youth mentoring programme. Both are promising and there is no single right',
    'answer. Facilitate a well-evidenced decision — A, B or phased_hybrid — that the council can support, and document it.',
    '',
    'Objects:',
    '- proposal_a / proposal_b: read().',
    '- evidence_shelf: list(), read(docId) — cost_estimates, budget_forecast, resident_survey, pilot_results,',
    '  risk_assessment, volunteer_roster, partner_letters, timeline_plan, youth_council_minutes, online_poll. Sources',
    '  differ in reliability. Only documents someone on your team has read count as evidence.',
    '- council_member_rosa, council_member_ken, council_member_ines, council_member_tom, council_member_mei: ask(topic),',
    '  topics: priorities, proposal_a, proposal_b, concerns, hybrid. Each member has one top priority among impact, cost,',
    '  risk, volunteers and timeline, and backs a paper that answers it with evidence and gives it real weight.',
    '- comparison_board: set(criteria, scores), view() — shared board that computes weighted totals.',
    '- voting_station: call_vote() — the five members vote on the CURRENT shared draft and say why (at most 2 votes).',
    '- decision_document: set_field(field, value), view() — the shared draft.',
    '',
    'Deliverable fields (JSON values as text):',
    '- decision: A | B | phased_hybrid',
    '- criteria: [{"name":"Cost","weight":20}, ...] — weights sum to 100',
    '- scores: {"Cost":{"A":7,"B":5}, ...} — every criterion scored 0–10 for both options. The decision must match the',
    '  weighted totals (phased_hybrid fits when the totals are within 1.5 points).',
    '- tradeOffs: {"A":{"pros":[...],"cons":[...]},"B":{"pros":[...],"cons":[...]}}',
    '- evidenceCited: ["pilot_results", ...] — evidence_shelf document ids',
    '- dissentResponses: [{"memberId":"ken","concern":"...","response":"..."}] — one per member (rosa, ken, ines, tom,',
    '  mei): name their top concern and answer it.',
    '- nextSteps: ["...", ...] — concrete steps; a phased_hybrid needs dated phases.',
    '',
    'Finish with submit_artifact; your teammate confirms it.',
  ].join('\n'),
  createInitialState: () => ({
    seq: 0,
    proposalsRead: { a: [], b: [] },
    reads: [],
    consults: [],
    board: null,
    boardUpdates: 0,
    votes: [],
    stance: Object.fromEntries(MEMBER_IDS.map((id) => [id, initialStance(MEMBERS[id])])) as Record<MemberId, string>,
  }),
  npcs: MEMBER_IDS.map((id) => ({ id, name: MEMBERS[id].name, initialState: initialStance(MEMBERS[id]) })),
  objects: [
    proposalObject('a'),
    proposalObject('b'),
    evidenceShelf,
    ...MEMBER_IDS.map(memberObject),
    comparisonBoard,
    votingStation,
    decisionDocument,
  ],
  artifact: {
    draftObjectId: DRAFT_ID,
    fields: [
      { name: 'decision', type: 'enum', options: C11_DECISIONS, required: true, description: 'A, B or phased_hybrid' },
      { name: 'criteria', type: 'json', required: true, description: 'JSON [{"name","weight"}] — weights sum to 100' },
      { name: 'scores', type: 'json', required: true, description: 'JSON {"<criterion>":{"A":0-10,"B":0-10}}' },
      { name: 'tradeOffs', type: 'json', required: true, description: 'JSON {"A":{"pros":[],"cons":[]},"B":{"pros":[],"cons":[]}}' },
      { name: 'evidenceCited', type: 'json', required: true, description: 'JSON array of evidence_shelf document ids' },
      { name: 'dissentResponses', type: 'json', required: true, description: 'JSON [{"memberId","concern","response"}], one per member' },
      { name: 'nextSteps', type: 'json', required: true, description: 'JSON array of concrete next steps' },
    ],
    schema: C11Artifact as unknown as z.ZodType<Record<string, unknown>>,
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    const bothRead = s.proposalsRead.a.length > 0 && s.proposalsRead.b.length > 0;
    const docs = docsRead(s).size;
    const consulted = new Set(s.consults.map((c) => c.member)).size;
    const majority = s.votes.some((v) => v.supporters.length >= 3);
    if (bothRead) milestones.push('Both proposals read');
    if (docs >= 3) milestones.push('Evidence gathered');
    if (consulted >= 3) milestones.push('Council consulted');
    if (s.board) milestones.push('Criteria weighed');
    if (typeof draft.decision === 'string') milestones.push('Decision drafted');
    if (s.votes.length) milestones.push('Vote held');
    if (majority) milestones.push('Majority support');
    const filled = FIELD_NAMES.filter((f) => draft[f] !== undefined).length;
    const progress =
      (bothRead ? 0.1 : 0) +
      0.15 * (Math.min(docs, 4) / 4) +
      0.15 * (consulted / 5) +
      (s.board ? 0.1 : 0) +
      0.3 * (filled / FIELD_NAMES.length) +
      (s.votes.length ? 0.1 : 0) +
      (majority ? 0.1 : 0);
    return { progress: Math.min(1, progress), milestones };
  },
  validate: (s, artifact, ctx) => {
    const p = parseC11Paper(artifact ?? {});
    const read = docsRead(s);
    const totals = weightedTotals(p);
    const verdicts = MEMBER_IDS.map((id) => ({ id, ...memberVerdict(MEMBERS[id], p, read) }));
    const support = verdicts.filter((v) => v.supports).length;
    const concerns = MEMBER_IDS.filter((id) => concernAnswered(p, MEMBERS[id])).length;
    const weightsOk = p.criteria.length > 0 && Math.abs(totals.weightsSum - 100) < 0.001;
    const allScored = p.criteria.length > 0 && totals.unscored.length === 0 && totals.outOfRange.length === 0;
    const consistent = allScored && decisionConsistent(p.decision, totals);
    const covered = PRIORITIES.filter((pr) => priorityWeight(p, pr) > 0).length;
    const tradeOk = (['A', 'B'] as const).every((k) => (['pros', 'cons'] as const).every((f) => p.tradeOffs[k][f].some((t) => wordCount(t) >= 3)));
    const cited = p.evidenceCited;
    const validCites = cited.filter((id) => DOCS[id as DocId]?.reliable && read.has(id));
    const unknownCites = cited.filter((id) => !DOCS[id as DocId]);
    const unreadCites = cited.filter((id) => DOCS[id as DocId] && !read.has(id));
    const unreliableCites = cited.filter((id) => DOCS[id as DocId] && !DOCS[id as DocId].reliable);
    const citationsOk = validCites.length >= 3 && unknownCites.length === 0 && unreadCites.length === 0 && unreliableCites.length === 0;
    // Clear-cut facts in the evidence: B starts much sooner (timeline); A has more volunteers ready now.
    const contradictions = p.criteria.filter((c) => {
      const pr = criterionPriorities(c.name);
      const sc = findScore(p, c.name);
      if (!sc || pr.length !== 1) return false;
      return (pr[0] === 'timeline' && sc.A > sc.B) || (pr[0] === 'volunteers' && sc.B > sc.A);
    });
    const stepsOk = p.nextSteps.filter((st) => wordCount(st) >= 4).length >= 3 && (p.decision !== 'phased_hybrid' || hasPhasePlan(p));
    const documented = p.decision !== null && p.criteria.length >= 3 && allScored && p.nextSteps.length >= 2;
    const researchers = ctx.members.filter(
      (m) => s.reads.some((r) => r.by === m) || s.consults.some((c) => c.by === m) || s.proposalsRead.a.includes(m) || s.proposalsRead.b.includes(m),
    ).length;
    const consulted = new Set(s.consults.map((c) => c.member)).size;
    const firstDissent = s.votes.find((v) => v.supporters.length < 5);
    const respondedToDissent = s.votes.length === 0 ? false : !firstDissent || support > firstDissent.supporters.length || support === 5;

    const checks = [
      check('decision_documented', 'Decision documented with scored criteria and next steps', 'taskCompletion', documented, 2),
      check('vote_held', `Council vote held (${s.votes.length})`, 'taskCompletion', s.votes.length > 0, 2),
      check('majority_support', `Majority of the council supports the final paper (${support}/5)`, 'taskCompletion', support >= 3, 3),
      check('weights_sum', `Criteria weights sum to 100 (${Math.round(totals.weightsSum * 100) / 100})`, 'taskCompletion', weightsOk, 1),
      check('concerns_addressed', `Every member's top concern answered (${concerns}/5)`, 'taskCompletion', concerns === 5, 2),
      check('scores_consistent', `Decision matches the weighted totals (A ${fmt(totals.A)} vs B ${fmt(totals.B)})`, 'solutionQuality', consistent, 2),
      check('tradeoffs_both', 'Pros and cons given for both options', 'solutionQuality', tradeOk, 2),
      check('citations_valid', `Citations valid and read (${validCites.length} valid, ${unknownCites.length + unreadCites.length + unreliableCites.length} problematic)`, 'solutionQuality', citationsOk, 2),
      check('criteria_cover', `Criteria cover the council's priorities (${covered}/5)`, 'solutionQuality', covered >= 4, 1),
      check('scores_grounded', 'Scores do not contradict clear-cut evidence', 'solutionQuality', contradictions.length === 0, 1, contradictions.length ? `contradicted: ${contradictions.map((c) => c.name).join(', ')}` : undefined),
      check('unanimous', 'All five members support the paper', 'solutionQuality', support === 5, 1),
      check('next_steps', 'Concrete next steps (dated phases for a hybrid)', 'solutionQuality', stepsOk, 1),
      check('both_proposals_read', 'Both proposals were read', 'solutionQuality', s.proposalsRead.a.length > 0 && s.proposalsRead.b.length > 0, 1),
      check('research_split', 'Both teammates gathered information', 'collaboration', researchers === 2, 1),
      check('council_consulted', `Council members consulted (${consulted}/5)`, 'collaboration', consulted >= 3, 1),
      check('board_used', 'Criteria weighed on the shared comparison board', 'collaboration', s.board !== null, 1),
      check('responded_to_dissent', 'Revised the paper after dissent in a vote', 'adaptability', respondedToDissent, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    const voteEff = s.votes.length === 0 ? 40 : s.votes.length === 1 ? 100 : 75;
    const readEff = s.reads.length === 0 ? 50 : Math.round((100 * read.size) / s.reads.length);
    scores.resourceEfficiency = Math.round(0.5 * efficiencyScore(used, ctx.actionLimit * 2) + 0.25 * voteEff + 0.25 * readEff);
    return {
      checks,
      scores,
      metrics: {
        decision: p.decision ?? 'none',
        support,
        weightedA: Number(fmt(totals.A)),
        weightedB: Number(fmt(totals.B)),
        weightsSum: totals.weightsSum,
        concernsAddressed: concerns,
        validCitations: validCites.length,
        documentsRead: read.size,
        votesHeld: s.votes.length,
      },
      summary: `Decision ${p.decision ?? 'missing'}: ${support}/5 council members support the paper after ${s.votes.length} vote(s), with ${concerns}/5 concerns answered and weighted totals A ${fmt(totals.A)} vs B ${fmt(totals.B)}.`,
    };
  },
  rubric: rubric('c11-v1', {
    solutionQuality: {
      deterministicWeight: 0.6,
      subjective: [
        'Trade-offs for both options are specific, fair and grounded in the documents',
        'Responses to each council member engage with their actual concern rather than dismissing it',
        'The reasoning from criteria and evidence to the decision is transparent and honest about uncertainty',
      ],
    },
    collaboration: {
      deterministicWeight: 0.5,
      subjective: ['Teammates split the research and shared findings before drafting', 'Disagreements within the team were resolved respectfully'],
    },
  }),
  mockPolicy: (ctx) => {
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId, 'The decision paper answers every member.');
    if (ctx.pendingArtifact) return mock.wait('Waiting for my teammate to confirm the decision paper.');
    const s = ctx.state;
    const draft = ctx.draft;
    if (!ctx.isLeader) {
      const asked: MemberId = ctx.rng.pick(['rosa', 'ines', 'mei'] as const);
      const script = [
        () => mock.interact('proposal_b', 'read', {}, 'Read Proposal B while my teammate reads A.'),
        () => mock.interact('evidence_shelf', 'read', { docId: 'partner_letters' }, 'Partner letters touch volunteers and cost.'),
        () => mock.interact(`council_member_${asked}`, 'ask', { topic: 'priorities' }, 'Learn what this member weighs most.'),
        () => mock.setField(DRAFT_ID, 'evidenceCited', JSON.stringify(MOCK_EVIDENCE), 'Record the evidence we have read.'),
        () => mock.team('Partner letters padh liye: school 4 checked mentors + 1,000/yr dega; hardware store tools donate karega. Evidence list paper pe likh di hai.', 'Share what I found.'),
      ];
      if (ctx.step < script.length) return script[ctx.step]!();
      return mock.wait('Waiting for the decision paper.');
    }
    const choice = (C11_DECISIONS as readonly string[]).includes(str(draft.decision)) ? (draft.decision as C11Choice) : null;
    if (ctx.step === 0)
      return mock.responsibilities(ctx.agentId, ['Read Proposal A and cost/pilot evidence', 'Draft and table the decision paper'], ctx.teammateId, ['Read Proposal B and partner letters', 'Consult members and record evidence'], 'Split the research before deciding.');
    if (ctx.step === 1) return mock.interact('proposal_a', 'read', {}, 'Understand Proposal A first.');
    if (ctx.step === 2) return mock.interact('evidence_shelf', 'read', { docId: 'pilot_results' }, 'Pilot results cover impact and risk.');
    if (ctx.step === 3) return mock.interact('evidence_shelf', 'read', { docId: 'budget_forecast' }, 'The forecast covers cost and timing.');
    if (ctx.step === 4) return mock.interact(`council_member_${ctx.rng.pick(['ken', 'tom'] as const)}`, 'ask', { topic: 'concerns' }, 'Hear a member who leans the other way.');
    if (!choice) return mock.setField(DRAFT_ID, 'decision', ctx.rng.pick(C11_DECISIONS), 'Table a motion for the council.');
    const plan = MOCK_PLANS[choice];
    if (!s.board) return mock.interact('comparison_board', 'set', { criteria: JSON.stringify(plan.criteria), scores: JSON.stringify(plan.scores) }, 'Weigh the criteria openly.');
    // A seeded share of mock teams tables the motion before answering dissent (and then revises).
    if (s.votes.length === 0 && draft.dissentResponses === undefined && ctx.rng.chance(0.3))
      return mock.interact('voting_station', 'call_vote', {}, 'Test the motion with the council early.');
    if (draft.dissentResponses === undefined) return mock.setField(DRAFT_ID, 'dissentResponses', JSON.stringify(MOCK_DISSENT), 'Answer every member’s concern.');
    if (s.votes.length === 0) return mock.interact('voting_station', 'call_vote', {}, 'Put the paper to the council.');
    return mock.submit(
      {
        decision: choice,
        criteria: JSON.stringify(plan.criteria),
        scores: JSON.stringify(plan.scores),
        tradeOffs: JSON.stringify(MOCK_TRADEOFFS),
        evidenceCited: JSON.stringify(MOCK_EVIDENCE),
        dissentResponses: JSON.stringify(MOCK_DISSENT),
        nextSteps: JSON.stringify(plan.nextSteps),
      },
      'The paper is complete and the council has voted.',
    );
  },
});
