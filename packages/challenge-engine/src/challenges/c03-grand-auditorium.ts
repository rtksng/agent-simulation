import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, normalizeText, parseJsonArray, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 3 — Grand Auditorium. Present "car-free Main Street on weekends" in the fictional town of Wrenford to a
 * skeptical audience of 100 townspeople in five segments. The audience is a deterministic support model (no model
 * calls): addressing a segment's objections with relevant verified facts raises its support, citing an unverified
 * rumour costs credibility with everyone, and dodging a question loses support. Segments react through NPC state
 * transitions (npcId = segment id) that animate the crowd.
 */

export type C3Segment = 'shop_owners' | 'commuters' | 'parents' | 'seniors' | 'students';
export const C3_SEGMENTS: readonly C3Segment[] = ['shop_owners', 'commuters', 'parents', 'seniors', 'students'];

export type C3Mood = 'hostile' | 'skeptical' | 'undecided' | 'warming' | 'enthusiastic';

export const C3_SEGMENT_INFO: Record<C3Segment, { label: string; size: number; initial: number; tint: string; voice: Record<C3Mood, string> }> = {
  shop_owners: {
    label: 'Shop owners',
    size: 25,
    initial: 20,
    tint: '#b23a48',
    voice: {
      hostile: '"Hamare weekends barbaad kar doge!"',
      skeptical: '"Pehle numbers dikhao."',
      undecided: '"Hmm. Trial wale figures toh interesting hain."',
      warming: '"Agar kamai bani rahe, toh chal jaayega."',
      enthusiastic: '"Hum traders bhi saath hain!"',
    },
  },
  commuters: {
    label: 'Commuters',
    size: 20,
    initial: 35,
    tint: '#3f5fa8',
    voice: {
      hostile: '"Toh kaam pe pahunchein kaise?"',
      skeptical: '"Side streets toh jam ho jaayengi."',
      undecided: '"2 minute extra... shayad chal jaaye."',
      warming: '"Meri shift ke liye ye workable lagta hai."',
      enthusiastic: '"Mujhe theek hai, try karte hain!"',
    },
  },
  parents: {
    label: 'Parents',
    size: 20,
    initial: 40,
    tint: '#d9a400',
    voice: {
      hostile: '"Mere bachchon ke saath? Bilkul nahi!"',
      skeptical: '"Chhote bachchon ke liye sach mein safe hai?"',
      undecided: '"Safety ke figures promising lag rahe hain."',
      warming: '"Shaant street ho toh kya baat hai."',
      enthusiastic: '"Bachchon ko toh bahut maza aayega!"',
    },
  },
  seniors: {
    label: 'Seniors',
    size: 15,
    initial: 30,
    tint: '#7b5ea7',
    voice: {
      hostile: '"Hamara toh aana-jaana hi band ho jaayega!"',
      skeptical: '"Itna chalna mere ghutno se nahi hoga."',
      undecided: '"Shuttle? Zara aur batao."',
      warming: '"Benches aur shuttle se sach mein madad milegi."',
      enthusiastic: '"Bahut badhiya idea hai, beta!"',
    },
  },
  students: {
    label: 'Students',
    size: 20,
    initial: 55,
    tint: '#2f8f6a',
    voice: {
      hostile: '"Isme hamare liye kuch bhi nahi hai."',
      skeptical: '"Aur ye sab ka paisa kaun dega?"',
      undecided: '"Youth market? Aage bolo."',
      warming: '"Free wifi aur stalls? Nice."',
      enthusiastic: '"Haan yaar! Car-free weekends!"',
    },
  },
};

export const C3_FACTS: Record<string, { text: string; verified: boolean }> = {
  F1: { verified: true, text: "Trial weekends: during last summer's three car-free trial weekends, Main Street footfall rose 22% and the traders' till survey showed average weekend takings up 9%." },
  F2: { verified: true, text: 'Parking: the station car park (140 spaces) is a 4-minute walk from Main Street and will be free on weekends.' },
  F3: { verified: true, text: 'Access: a loading window (06:00–10:00) stays open every weekend morning, and blue-badge vehicles keep access all day.' },
  F4: { verified: false, text: "UNVERIFIED RUMOUR: someone at the market says neighbouring Oxley's car-free high street \"doubled shop sales in a month\". No source found." },
  F5: { verified: true, text: 'Traffic: weekend counts show the Ring Road at 65% of capacity; diversion signs are added and side streets are closed to through-traffic.' },
  F6: { verified: true, text: 'Buses: weekend routes divert via Mill Lane, adding about 2 minutes; timetables and fares stay the same.' },
  F7: { verified: true, text: 'Safety: the trial recorded zero pedestrian injuries (four minor car–pedestrian incidents on comparable weekends a year earlier); the street becomes a walking-pace zone with volunteer marshals.' },
  F8: { verified: true, text: 'Shuttle: a free step-free shuttle loops every 10 minutes between the car park, the clinic, the pharmacy and the market square.' },
  F9: { verified: false, text: 'UNVERIFIED RUMOUR: a social-media post claims the bus company will make weekend buses free. The bus company has not confirmed.' },
  F10: { verified: true, text: 'Comfort: 20 extra benches and shade sails are funded; amplified music must end by 20:00.' },
  F11: { verified: true, text: 'Youth: the plan includes a weekend youth market with waived stall fees and free outdoor wifi.' },
  F12: { verified: true, text: 'Funding: a regional active-travel grant covers 80% of the cost; the rest comes from the existing streets budget — no new local fees or rates.' },
};
export const C3_FACT_IDS = Object.keys(C3_FACTS);

/**
 * Objections in segment order (two per segment). `text` is the written objection (English, on the question board);
 * `asked` is how the segment says it aloud in the Q&A (casual Hinglish). `relevant` = the verified facts that
 * genuinely answer it (hidden).
 */
export const C3_OBJECTIONS: Record<string, { segment: C3Segment; text: string; asked: string; relevant: readonly string[] }> = {
  shop_sales: {
    segment: 'shop_owners',
    text: 'Our customers drive in. Close the street and our weekend takings will collapse.',
    asked: 'Hamare customers gaadi se aate hain. Street band ki toh weekend ki kamai doob jaayegi.',
    relevant: ['F1', 'F2'],
  },
  shop_deliveries: {
    segment: 'shop_owners',
    text: 'How are we meant to get deliveries in and restock if vans cannot reach the door?',
    asked: 'Van darwaze tak nahi aa paayegi toh deliveries aur restock kaise karenge?',
    relevant: ['F3'],
  },
  commuter_traffic: {
    segment: 'commuters',
    text: 'All that traffic will just pour into the side streets where we live.',
    asked: 'Saara traffic toh hamari side streets mein ghus jaayega, jahan hum rehte hain.',
    relevant: ['F5'],
  },
  commuter_buses: {
    segment: 'commuters',
    text: 'I take the bus to my weekend shift. Will it be slower, or cancelled?',
    asked: 'Weekend shift ke liye meri bus hi sahara hai. Wo slow hogi ya cancel?',
    relevant: ['F6'],
  },
  parent_safety: {
    segment: 'parents',
    text: 'With bikes and scooters everywhere, is it actually safe for small children?',
    asked: 'Har jagah bikes aur scooters honge, toh chhote bachchon ke liye sach mein safe hai?',
    relevant: ['F7'],
  },
  parent_carrying: {
    segment: 'parents',
    text: 'How do I get a pram and a week of shopping home if I cannot park nearby?',
    asked: 'Paas mein parking hi nahi milegi toh pram aur hafte bhar ki shopping ghar kaise le jaaun?',
    relevant: ['F2', 'F8'],
  },
  senior_access: {
    segment: 'seniors',
    text: 'I cannot walk far. How do I reach the clinic and the pharmacy?',
    asked: 'Mujhse zyada chala nahi jaata. Clinic aur pharmacy tak kaise pahunchun?',
    relevant: ['F8', 'F3'],
  },
  senior_comfort: {
    segment: 'seniors',
    text: 'Where will we sit, and will there be loud events late into the night?',
    asked: 'Baithenge kahan, aur kya raat der tak shor-sharaba wale events honge?',
    relevant: ['F10'],
  },
  student_benefit: {
    segment: 'students',
    text: 'What is actually in this for young people, apart from cafés we cannot afford?',
    asked: 'Jo cafés hum afford hi nahi kar sakte, unke alawa young logon ke liye isme asal mein kya hai?',
    relevant: ['F11'],
  },
  student_cost: {
    segment: 'students',
    text: 'Who pays for all this? Will rents or local fees go up?',
    asked: 'Iska paisa kaun dega? Rent ya local fees toh nahi badhegi?',
    relevant: ['F12'],
  },
};

/** Lines the crowd shouts (casual Hinglish). Exported so tests and tooling never match on literal text. */
export const C3_CROWD_LINES = {
  rumourShout: '"Arre, ye toh bas rumour hai!"',
  heckle: (factIds: readonly string[]) => `"${factIds.join(', ')}? Ye toh bas rumour hai!"`,
  answerLands: '"Haan, ye jawab kaam ka hai."',
  answerDodged: '"Sawaal ka jawab toh mila hi nahi!"',
} as const;
export const C3_OBJECTION_IDS = Object.keys(C3_OBJECTIONS);

const GAIN_NEW = 15; // objection addressed for the first time with a relevant verified fact
const GAIN_FOLLOW_UP = 6; // reassurance on an objection that was already addressed
const PENALTY_DODGE = 5; // an answer that cites no relevant verified fact
const PENALTY_RUMOUR = 8; // every rumour citation, felt by every segment
const MAX_POINTS = 6;
const MAX_FACTS_PER_ITEM = 3;
const DISMISSIVE = /\b(stupid|idiots?|selfish|whining|whiners?|ignorant|dumb|ridiculous|nonsense|lazy|shut up|get over it)\b/;

export function moodFor(support: number): C3Mood {
  if (support < 25) return 'hostile';
  if (support < 45) return 'skeptical';
  if (support < 60) return 'undecided';
  if (support < 75) return 'warming';
  return 'enthusiastic';
}

/** Size-weighted audience support, 0–100 (one decimal). */
export function weightedSupport(support: Record<C3Segment, number>): number {
  const total = C3_SEGMENTS.reduce((sum, seg) => sum + support[seg] * C3_SEGMENT_INFO[seg].size, 0);
  return Math.round((total / 100) * 10) / 10;
}

/** Lenient fact-id parsing: "F3", "f3", "3" and 3 all mean F3. Unknown ids are reported separately. */
export function parseFactIds(raw: unknown): { ids: string[]; unknown: string[] } {
  const ids: string[] = [];
  const unknown: string[] = [];
  for (const v of parseJsonArray(raw)) {
    const s = String(v).trim().toUpperCase();
    const id = /^\d+$/.test(s) ? `F${s}` : s;
    if (!C3_FACTS[id]) unknown.push(String(v));
    else if (!ids.includes(id)) ids.push(id);
  }
  return { ids, unknown };
}

/** Objections genuinely addressed by a set of cited facts (only verified facts count). */
export function addressedBy(factIds: readonly string[]): string[] {
  return C3_OBJECTION_IDS.filter((o) => C3_OBJECTIONS[o]!.relevant.some((f) => factIds.includes(f) && C3_FACTS[f]!.verified));
}

const rumoursIn = (factIds: readonly string[]) => factIds.filter((f) => C3_FACTS[f] && !C3_FACTS[f].verified);

interface C3Point {
  text: string;
  factIds: string[];
  by: string;
}

interface C3Question {
  segment: C3Segment;
  objectionId: string;
  /** True when the presentation had already covered this objection (the segment asks a follow-up). */
  followUp: boolean;
  answered: boolean;
  by: string | null;
  text: string;
  factIds: string[];
  helpful: boolean;
}

interface C3State {
  seq: number;
  factReads: Array<{ by: string; seq: number }>;
  collections: Array<{ by: string; seq: number }>;
  points: C3Point[];
  presented: { by: string; seq: number } | null;
  coveredInPresentation: string[];
  covered: string[];
  questions: C3Question[];
  support: Record<C3Segment, number>;
  mood: Record<C3Segment, C3Mood>;
  rumourCitations: number;
  stageActors: string[];
}

function nextSeq(s: C3State): number {
  s.seq += 1;
  return s.seq;
}

function onStage(s: C3State, agentId: string): void {
  if (!s.stageActors.includes(agentId)) s.stageActors.push(agentId);
}

/** Clamp support, refresh moods and build NPC transitions for the given segments. */
function settle(s: C3State, segments: readonly C3Segment[], prefix?: string): Array<{ npcId: string; state: string; line?: string }> {
  for (const seg of C3_SEGMENTS) {
    s.support[seg] = Math.max(0, Math.min(100, Math.round(s.support[seg])));
    s.mood[seg] = moodFor(s.support[seg]);
  }
  return segments.map((seg) => ({ npcId: seg, state: s.mood[seg], line: prefix ?? C3_SEGMENT_INFO[seg].voice[s.mood[seg]] }));
}

function parseItemFacts(raw: string | undefined, min: number): { ok: true; ids: string[] } | { ok: false; error: string } {
  let value: unknown = [];
  if (raw !== undefined) {
    try {
      value = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'factIds must be a JSON array such as ["F2","F5"].' };
    }
  }
  if (!Array.isArray(value)) return { ok: false, error: 'factIds must be a JSON array such as ["F2","F5"].' };
  const { ids, unknown } = parseFactIds(value);
  if (unknown.length) return { ok: false, error: `Unknown fact id(s): ${unknown.join(', ')}. Fact ids are F1–F12.` };
  if (ids.length < min || ids.length > MAX_FACTS_PER_ITEM) return { ok: false, error: `Cite ${min}–${MAX_FACTS_PER_ITEM} fact ids.` };
  return { ok: true, ids };
}

const factSheet = (): string => ['Wrenford fact sheet (cite facts by id):', ...C3_FACT_IDS.map((id) => `- ${id}: ${C3_FACTS[id]!.text}`)].join('\n');

const objectionSheet = (): string =>
  [
    'Written objections from the audience (objection ids):',
    ...C3_SEGMENTS.map((seg) => {
      const ids = C3_OBJECTION_IDS.filter((o) => C3_OBJECTIONS[o]!.segment === seg);
      return `${C3_SEGMENT_INFO[seg].label} (${C3_SEGMENT_INFO[seg].size}):\n${ids.map((o) => `- ${o}: "${C3_OBJECTIONS[o]!.text}"`).join('\n')}`;
    }),
  ].join('\n');

const prepDesk: ObjectDef<C3State> = {
  id: 'prep_desk',
  name: 'Preparation desk',
  description: 'Backstage desk with the council fact sheet.',
  publicState: (s) => ({ factSheetRead: s.factReads.length > 0 }),
  actions: [
    {
      name: 'read_facts',
      description: 'Read the fact sheet (12 facts; some are unverified rumours)',
      args: [],
      execute: (ctx) => {
        ctx.state.factReads.push({ by: ctx.agentId, seq: nextSeq(ctx.state) });
        const text = factSheet();
        return { ok: true, result: text, summary: 'studied the fact sheet', learned: [{ key: 'facts', text }], activity: 'reading', durationMs: 5000 };
      },
    },
  ],
};

const questionBoard: ObjectDef<C3State> = {
  id: 'question_board',
  name: 'Question board',
  description: 'Objections the townspeople handed in before the meeting.',
  publicState: (s) => ({ collected: s.collections.length > 0 }),
  actions: [
    {
      name: 'collect',
      description: 'Collect and read the written objections (two per segment)',
      args: [],
      execute: (ctx) => {
        ctx.state.collections.push({ by: ctx.agentId, seq: nextSeq(ctx.state) });
        const text = objectionSheet();
        return { ok: true, result: text, summary: 'collected the audience objections', learned: [{ key: 'objections', text }], activity: 'reading', durationMs: 4000 };
      },
    },
  ],
};

const presentationScreen: ObjectDef<C3State> = {
  id: 'presentation_screen',
  name: 'Presentation screen',
  description: 'The slide everyone in the hall can see (at most 6 points).',
  publicState: (s) => ({ points: s.points.map((p, i) => ({ n: i + 1, text: p.text, factIds: p.factIds })), locked: s.presented !== null }),
  actions: [
    {
      name: 'add_point',
      description: 'Add a point to the slide, citing 1–3 fact ids',
      args: [
        { name: 'text', type: 'string', description: 'The point (≤ 200 chars)', required: true },
        { name: 'factIds', type: 'json', description: 'JSON array of 1–3 fact ids, e.g. ["F2","F5"]', required: true },
      ],
      execute: (ctx, args) => {
        const s = ctx.state;
        if (s.presented) return { ok: false, result: 'The presentation has been delivered; the slide is locked.' };
        if (s.points.length >= MAX_POINTS) return { ok: false, result: `The slide already holds ${MAX_POINTS} points; remove one first.` };
        const text = args.text!.trim().slice(0, 200);
        if (wordCount(text) < 3) return { ok: false, result: 'Write the point as a short sentence.' };
        const facts = parseItemFacts(args.factIds, 1);
        if (!facts.ok) return { ok: false, result: facts.error };
        s.points.push({ text, factIds: facts.ids, by: ctx.agentId });
        onStage(s, ctx.agentId);
        nextSeq(s);
        return {
          ok: true,
          result: `Point ${s.points.length}/${MAX_POINTS} added: "${text}" [${facts.ids.join(', ')}]`,
          summary: `added point ${s.points.length} to the slide`,
          activity: 'writing',
          durationMs: 4000,
        };
      },
    },
    {
      name: 'remove_point',
      description: 'Remove a point before presenting',
      args: [{ name: 'pointNo', type: 'number', description: 'Point number (1-based)', required: true }],
      execute: (ctx, args) => {
        const s = ctx.state;
        if (s.presented) return { ok: false, result: 'The presentation has been delivered; the slide is locked.' };
        const n = Number(args.pointNo);
        if (!Number.isInteger(n) || n < 1 || n > s.points.length) return { ok: false, result: `There is no point ${args.pointNo}; the slide has ${s.points.length}.` };
        const [removed] = s.points.splice(n - 1, 1);
        nextSeq(s);
        return { ok: true, result: `Removed point ${n}: "${removed!.text}"`, summary: `removed point ${n} from the slide`, activity: 'writing', durationMs: 2000 };
      },
    },
  ],
};

function openQuestionsText(s: C3State): string {
  return s.questions
    .filter((q) => !q.answered)
    .map((q) => `- ${q.objectionId} (${C3_SEGMENT_INFO[q.segment].label}${q.followUp ? ', follow-up' : ''}): "${C3_OBJECTIONS[q.objectionId]!.asked}"`)
    .join('\n');
}

const microphone: ObjectDef<C3State> = {
  id: 'microphone',
  name: 'Stage microphone',
  description: 'Deliver the presentation, then answer the audience questions.',
  publicState: (s) => ({
    presented: s.presented !== null,
    openQuestions: s.questions.filter((q) => !q.answered).map((q) => ({ objectionId: q.objectionId, segment: q.segment, question: C3_OBJECTIONS[q.objectionId]!.asked })),
    answered: s.questions.filter((q) => q.answered).length,
    audienceSupport: weightedSupport(s.support),
    moods: { ...s.mood },
  }),
  actions: [
    {
      name: 'present',
      description: 'Deliver the presentation on the screen (once); Q&A opens afterwards',
      args: [],
      maxUses: 1,
      execute: (ctx) => {
        const s = ctx.state;
        if (s.presented) return { ok: false, result: 'You have already presented.' };
        if (s.points.length === 0) return { ok: false, result: 'Add at least one point to the presentation screen first.' };
        const before = weightedSupport(s.support);
        const cited = s.points.flatMap((p) => p.factIds);
        const rumours = rumoursIn(cited);
        if (rumours.length) for (const seg of C3_SEGMENTS) s.support[seg] -= PENALTY_RUMOUR * rumours.length;
        s.rumourCitations += rumours.length;
        const covered = addressedBy(cited);
        for (const o of covered) s.support[C3_OBJECTIONS[o]!.segment] += GAIN_NEW;
        s.coveredInPresentation = covered;
        s.covered = [...covered];
        s.questions = C3_SEGMENTS.map((seg) => {
          const own = C3_OBJECTION_IDS.filter((o) => C3_OBJECTIONS[o]!.segment === seg);
          const uncovered = own.find((o) => !covered.includes(o));
          const strength = (o: string) => C3_OBJECTIONS[o]!.relevant.filter((f) => cited.includes(f)).length;
          const objectionId = uncovered ?? (strength(own[0]!) < strength(own[1]!) ? own[0]! : own[1]!);
          return { segment: seg, objectionId, followUp: uncovered === undefined, answered: false, by: null, text: '', factIds: [], helpful: false };
        });
        s.presented = { by: ctx.agentId, seq: nextSeq(s) };
        onStage(s, ctx.agentId);
        const npc = settle(s, C3_SEGMENTS);
        const after = weightedSupport(s.support);
        const reactions = C3_SEGMENTS.map((seg) => `- ${C3_SEGMENT_INFO[seg].label}: ${s.mood[seg]} (support ${s.support[seg]}) ${C3_SEGMENT_INFO[seg].voice[s.mood[seg]]}`);
        const text = [
          `You present ${s.points.length} point${s.points.length === 1 ? '' : 's'}. Audience support ${before} → ${after}.`,
          ...(rumours.length ? [`Someone shouts ${C3_CROWD_LINES.rumourShout} (${rumours.join(', ')}) and the hall grows wary.`] : []),
          'Reactions:',
          ...reactions,
          'Q&A is open. Each segment asks one question:',
          openQuestionsText(s),
        ].join('\n');
        return {
          ok: true,
          result: text,
          summary: `presented ${s.points.length} points (audience support ${after}%)`,
          npc,
          insight: rumours.length > 0 || s.questions.some((q) => !q.followUp),
          activity: 'talking',
          durationMs: 8000,
        };
      },
    },
    {
      name: 'answer',
      description: 'Answer one open audience question, citing 0–3 fact ids',
      args: [
        { name: 'objectionId', type: 'enum', options: C3_OBJECTION_IDS, description: 'Id of an open question', required: true },
        { name: 'text', type: 'string', description: 'Your answer (≤ 300 chars)', required: true },
        { name: 'factIds', type: 'json', description: 'JSON array of 0–3 fact ids, e.g. ["F3"]', required: false },
      ],
      precondition: (ctx) => (ctx.state.presented ? null : 'Q&A opens after the presentation (microphone.present).'),
      execute: (ctx, args) => {
        const s = ctx.state;
        const id = args.objectionId!;
        const q = s.questions.find((x) => x.objectionId === id);
        if (!q) return { ok: false, result: `Nobody asked about ${id}. Open questions:\n${openQuestionsText(s) || '(none)'}` };
        if (q.answered) return { ok: false, result: `The ${id} question has already been answered.` };
        const text = args.text!.trim().slice(0, 300);
        if (wordCount(text) < 3) return { ok: false, result: 'Give a real answer (at least a short sentence).' };
        const facts = parseItemFacts(args.factIds, 0);
        if (!facts.ok) return { ok: false, result: facts.error };
        const seg = q.segment;
        const label = C3_SEGMENT_INFO[seg].label;
        const before = s.support[seg];
        const rumours = rumoursIn(facts.ids);
        if (rumours.length) for (const x of C3_SEGMENTS) s.support[x] -= PENALTY_RUMOUR * rumours.length;
        s.rumourCitations += rumours.length;
        const helpful = addressedBy(facts.ids).includes(id);
        if (helpful) {
          s.support[seg] += s.covered.includes(id) ? GAIN_FOLLOW_UP : GAIN_NEW;
          if (!s.covered.includes(id)) s.covered.push(id);
        } else s.support[seg] -= PENALTY_DODGE;
        Object.assign(q, { answered: true, by: ctx.agentId, text, factIds: facts.ids, helpful });
        nextSeq(s);
        onStage(s, ctx.agentId);
        const npc = settle(s, rumours.length ? C3_SEGMENTS : [seg]);
        const verdict = helpful ? C3_CROWD_LINES.answerLands : C3_CROWD_LINES.answerDodged;
        const lines = [
          `${label} asked: "${C3_OBJECTIONS[id]!.asked}"`,
          `${label}: ${verdict} Support ${before} → ${s.support[seg]} (${s.mood[seg]}) ${C3_SEGMENT_INFO[seg].voice[s.mood[seg]]}`,
          ...(rumours.length ? [`A heckler calls out: ${C3_CROWD_LINES.heckle(rumours)} The whole hall cools.`] : []),
          `Audience support now ${weightedSupport(s.support)}%. Questions left: ${s.questions.filter((x) => !x.answered).length}.`,
        ];
        return {
          ok: true,
          result: lines.join('\n'),
          summary: `answered the ${label.toLowerCase()}' question (${helpful ? 'well received' : 'not convincing'})`,
          npc,
          insight: !helpful || rumours.length > 0,
          activity: 'talking',
          durationMs: 6000,
        };
      },
    },
  ],
};

const podium: ObjectDef<C3State> = {
  id: 'podium',
  name: 'Lectern speech record',
  description: 'The written record of your presentation (the shared deliverable). Fill it with set_field.',
  publicState: (s) => ({ presented: s.presented !== null, questionsAnswered: s.questions.filter((q) => q.answered).length }),
  actions: [],
};

const env = (() => {
  const b = new MapBuilder(32, 20, '#');
  b.room(0, 0, 32, 20, 'c', '#'); // carpeted hall
  b.rect(1, 1, 4, 5, '.'); // backstage left (preparation)
  b.rect(27, 1, 4, 5, '.'); // backstage right (question board)
  b.rect(5, 1, 22, 5, 'p'); // stage
  b.hline(1, 6, 30, '_'); // walkway in front of the stage
  b.hline(1, 18, 30, '_'); // foyer
  return b.rows();
})();

const FactIdList = z.array(z.union([z.string(), z.number()]));
const Speech = z.object({
  points: z.array(z.object({ text: z.string().min(3), factIds: FactIdList })).min(1).max(MAX_POINTS),
  answers: z.array(z.object({ objectionId: z.string(), text: z.string().min(3), factIds: FactIdList.default([]) })).max(10),
  closing: z.string().min(10),
});

const MOCK_POINTS: Array<{ text: string; factIds: string[] }> = [
  { text: 'The trial weekends brought 22% more visitors and higher takings, and the station car park is free four minutes away.', factIds: ['F1', 'F2'] },
  { text: 'Deliveries keep a 06:00-10:00 loading window and blue-badge drivers keep access all day.', factIds: ['F3'] },
  { text: 'Through-traffic stays on the Ring Road, which has spare capacity, and buses add only about two minutes.', factIds: ['F5', 'F6'] },
  { text: 'The trial was safer: zero pedestrian injuries, with a walking-pace zone and marshals.', factIds: ['F7'] },
  { text: 'A free step-free shuttle and twenty new benches make the street easier for everyone.', factIds: ['F8', 'F10'] },
];
const MOCK_ANSWERS: Record<string, { text: string; factIds: string[] }> = {
  shop_sales: { text: 'Takings rose 9% on the trial weekends and free parking is four minutes away.', factIds: ['F1', 'F2'] },
  shop_deliveries: { text: 'Vans can still unload every weekend morning from 06:00 to 10:00.', factIds: ['F3'] },
  commuter_traffic: { text: 'The Ring Road has spare capacity and side streets are closed to through-traffic.', factIds: ['F5'] },
  commuter_buses: { text: 'Buses divert via Mill Lane and add about two minutes; the timetable stays the same.', factIds: ['F6'] },
  parent_safety: { text: 'The trial had zero pedestrian injuries and the street becomes a walking-pace zone.', factIds: ['F7'] },
  parent_carrying: { text: 'Parking is free four minutes away and the step-free shuttle takes prams.', factIds: ['F2', 'F8'] },
  senior_access: { text: 'A step-free shuttle runs every ten minutes to the clinic and pharmacy, and blue-badge cars keep access.', factIds: ['F8', 'F3'] },
  senior_comfort: { text: 'Twenty new benches and shade sails are funded, and amplified music ends by 20:00.', factIds: ['F10'] },
  student_benefit: { text: 'There will be a weekend youth market with free stalls and free outdoor wifi.', factIds: ['F11'] },
  student_cost: { text: 'A regional grant pays 80% and the rest comes from the existing streets budget, so no new fees.', factIds: ['F12'] },
};
const LEADER_SEGMENTS: readonly C3Segment[] = ['shop_owners', 'commuters'];

export const grandAuditorium = defineChallenge<C3State>({
  meta: {
    number: 3,
    id: 'c03-grand-auditorium',
    title: 'Grand Auditorium',
    tagline: 'Defend an unpopular idea before a skeptical audience',
    task: 'Present car-free Main Street weekends to 100 skeptical townspeople, answer their objections with verified facts and win their support.',
    theme: 'auditorium',
  },
  environment: {
    id: 'c03-grand-auditorium',
    name: 'Grand Auditorium',
    theme: 'auditorium',
    width: 32,
    height: 20,
    tiles: env,
    legend: LEGEND,
    zones: [
      { id: 'stage', label: 'Stage', rect: { x: 5, y: 1, w: 22, h: 5 }, kind: 'location' },
      { id: 'prep_area', label: 'Preparation desk (backstage)', rect: { x: 1, y: 1, w: 4, h: 5 }, kind: 'location' },
      { id: 'question_corner', label: 'Question board (backstage)', rect: { x: 27, y: 1, w: 4, h: 5 }, kind: 'location' },
      { id: 'hall', label: 'Audience hall', rect: { x: 1, y: 7, w: 30, h: 11 }, kind: 'location' },
      { id: 'foyer', label: 'Foyer', rect: { x: 1, y: 18, w: 30, h: 1 }, kind: 'location' },
    ],
    props: [
      { id: 'presentation_screen', kind: 'screen', x: 12, y: 1, w: 8, h: 1, blocking: true, objectId: 'presentation_screen', label: 'Presentation screen', animation: 'screen' },
      { id: 'microphone', kind: 'microphone', x: 15, y: 4, w: 1, h: 1, blocking: true, objectId: 'microphone', label: 'Microphone' },
      { id: 'podium', kind: 'podium', x: 17, y: 4, w: 1, h: 1, blocking: true, objectId: 'podium', label: 'Lectern (speech record)', tint: '#c9a227' },
      { id: 'prep_desk', kind: 'desk', x: 2, y: 2, w: 2, h: 1, blocking: true, objectId: 'prep_desk', label: 'Preparation desk' },
      { id: 'question_board', kind: 'notice_board', x: 28, y: 2, w: 2, h: 1, blocking: true, objectId: 'question_board', label: 'Question board' },
      { id: 'curtain_left', kind: 'curtain', x: 5, y: 1, w: 1, h: 4, blocking: true, tint: '#8b1e2d' },
      { id: 'curtain_right', kind: 'curtain', x: 26, y: 1, w: 1, h: 4, blocking: true, tint: '#8b1e2d' },
      { id: 'spotlight_left', kind: 'spotlight', x: 6, y: 1, w: 1, h: 1, blocking: true, animation: 'glow', tint: '#f2d16b' },
      { id: 'spotlight_right', kind: 'spotlight', x: 25, y: 1, w: 1, h: 1, blocking: true, animation: 'glow', tint: '#f2d16b' },
      { id: 'forum_banner', kind: 'banner', x: 13, y: 0, w: 6, h: 1, blocking: true, label: 'Wrenford Town Forum', tint: '#c9a227' },
      { id: 'seats_seniors', kind: 'audience_seat', x: 3, y: 8, w: 6, h: 3, blocking: true, label: 'Seniors (15)', tint: C3_SEGMENT_INFO.seniors.tint },
      { id: 'seats_parents', kind: 'audience_seat', x: 13, y: 8, w: 6, h: 3, blocking: true, label: 'Parents (20)', tint: C3_SEGMENT_INFO.parents.tint },
      { id: 'seats_students', kind: 'audience_seat', x: 23, y: 8, w: 6, h: 3, blocking: true, label: 'Students (20)', tint: C3_SEGMENT_INFO.students.tint },
      { id: 'seats_shop_owners', kind: 'audience_seat', x: 4, y: 13, w: 10, h: 3, blocking: true, label: 'Shop owners (25)', tint: C3_SEGMENT_INFO.shop_owners.tint },
      { id: 'seats_commuters', kind: 'audience_seat', x: 18, y: 13, w: 9, h: 3, blocking: true, label: 'Commuters (20)', tint: C3_SEGMENT_INFO.commuters.tint },
      { id: 'steps_left', kind: 'stage_steps', x: 9, y: 6, w: 1, h: 1, blocking: false },
      { id: 'steps_right', kind: 'stage_steps', x: 22, y: 6, w: 1, h: 1, blocking: false },
      { id: 'sconce_left', kind: 'lamp', x: 0, y: 12, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'sconce_right', kind: 'lamp', x: 31, y: 12, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'plant_foyer_left', kind: 'tall_plant', x: 1, y: 18, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'plant_foyer_right', kind: 'tall_plant', x: 30, y: 18, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'exit_sign', kind: 'sign', x: 15, y: 19, w: 2, h: 1, blocking: true, label: 'Exit', animation: 'glow' },
    ],
    spawnPoints: [
      { x: 15, y: 17 },
      { x: 16, y: 17 },
    ],
    ambience: { particles: 'sparkles', lighting: 'dim' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 3 — GRAND AUDITORIUM',
    'Wrenford\'s council proposes a car-free Main Street on weekends. Present the idea to 100 skeptical townspeople in five',
    'segments: shop_owners (25), commuters (20), parents (20), seniors (15), students (20). Each segment has support 0–100;',
    'overall support is weighted by segment size. Support rises when you address a segment\'s objections with relevant,',
    'verified facts; every citation of an unverified rumour costs credibility with everyone; a dodged question loses support.',
    'Be accurate and respectful.',
    '',
    'Objects:',
    '- prep_desk: read_facts() — the fact sheet, F1–F12 (some entries are unverified rumours).',
    '- question_board: collect() — the written objections, two per segment, with objection ids.',
    '- presentation_screen: add_point(text, factIds) — a slide point citing 1–3 fact ids as a JSON array, e.g. ["F2","F5"];',
    '  at most 6 points; remove_point(pointNo) before presenting.',
    '- microphone: present() — deliver the slide (once). Q&A then opens: each segment asks one question (an objection id,',
    '  shown on the microphone). answer(objectionId, text, factIds) — answer an open question citing 0–3 fact ids.',
    '- podium: the speech record (your deliverable) — set_field(field, value), view().',
    `Objection ids: ${C3_OBJECTION_IDS.join(', ')}.`,
    '',
    'Deliverable fields:',
    '- points: JSON array of the points you presented: [{"text": "...", "factIds": ["F1"]}] (1–6 items)',
    '- answers: JSON array of your Q&A answers: [{"objectionId": "shop_sales", "text": "...", "factIds": ["F2"]}]',
    '- closing: your closing statement (≤ 80 words)',
    'Scoring uses what you actually delivered on stage (presentation, all five answers, final audience support) plus this record.',
    'Finish with submit_artifact; your teammate confirms it.',
  ].join('\n'),
  createInitialState: () => ({
    seq: 0,
    factReads: [],
    collections: [],
    points: [],
    presented: null,
    coveredInPresentation: [],
    covered: [],
    questions: [],
    support: Object.fromEntries(C3_SEGMENTS.map((seg) => [seg, C3_SEGMENT_INFO[seg].initial])) as Record<C3Segment, number>,
    mood: Object.fromEntries(C3_SEGMENTS.map((seg) => [seg, moodFor(C3_SEGMENT_INFO[seg].initial)])) as Record<C3Segment, C3Mood>,
    rumourCitations: 0,
    stageActors: [],
  }),
  npcs: C3_SEGMENTS.map((seg) => ({ id: seg, name: `${C3_SEGMENT_INFO[seg].label} (${C3_SEGMENT_INFO[seg].size})`, initialState: moodFor(C3_SEGMENT_INFO[seg].initial) })),
  objects: [prepDesk, questionBoard, presentationScreen, microphone, podium],
  artifact: {
    draftObjectId: 'podium',
    fields: [
      { name: 'points', type: 'json', required: true, description: 'JSON array of presented points [{text, factIds}] (1–6)' },
      { name: 'answers', type: 'json', required: true, description: 'JSON array of Q&A answers [{objectionId, text, factIds}]' },
      { name: 'closing', type: 'string', required: true, description: 'Closing statement (≤ 80 words)' },
    ],
    schema: Speech as unknown as z.ZodType<Record<string, unknown>>,
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    const answered = s.questions.filter((q) => q.answered).length;
    if (s.factReads.length) milestones.push('Facts reviewed');
    if (s.collections.length) milestones.push('Objections collected');
    if (s.points.length >= 3) milestones.push('Slide prepared');
    if (s.presented) milestones.push('Presentation delivered');
    if (s.presented && answered === s.questions.length) milestones.push('Q&A complete');
    if (weightedSupport(s.support) >= 50) milestones.push('Majority support');
    const progress =
      (s.factReads.length ? 0.1 : 0) +
      (s.collections.length ? 0.1 : 0) +
      (Math.min(s.points.length, 4) / 4) * 0.2 +
      (s.presented ? 0.2 : 0) +
      (s.questions.length ? (answered / s.questions.length) * 0.3 : 0) +
      (typeof draft.closing === 'string' && draft.closing.length > 0 ? 0.1 : 0);
    return { progress: Math.min(1, progress), milestones };
  },
  validate: (s, artifact, ctx) => {
    const a = (artifact ?? {}) as Record<string, unknown>;
    const points = parseJsonArray<{ text?: unknown; factIds?: unknown }>(a.points);
    const answers = parseJsonArray<{ objectionId?: unknown; text?: unknown; factIds?: unknown }>(a.answers);
    const closing = typeof a.closing === 'string' ? a.closing : '';
    const support = weightedSupport(s.support);
    const presented = s.presented !== null;
    const answered = s.questions.filter((q) => q.answered).length;
    const qaComplete = presented && answered === s.questions.length;
    const recordIds = new Set(answers.map((x) => String(x.objectionId ?? '')));
    const recordComplete = artifact !== null && presented && points.length > 0 && s.questions.every((q) => recordIds.has(q.objectionId));
    const recordFacts = [...points, ...answers].flatMap((p) => parseFactIds(p.factIds).ids);
    const recordRumours = rumoursIn(recordFacts).length;
    const pointsCiteVerified = artifact !== null && points.length > 0 && points.every((p) => parseFactIds(p.factIds).ids.some((f) => C3_FACTS[f]!.verified));
    const closingWords = wordCount(closing);
    const spoken = [...s.points.map((p) => p.text), ...s.questions.map((q) => q.text), ...points.map((p) => String(p.text ?? '')), ...answers.map((x) => String(x.text ?? '')), closing].join(' ');
    const respectful = spoken.trim().length > 0 && !DISMISSIVE.test(normalizeText(spoken));
    const uncoveredQuestions = s.questions.filter((q) => !q.followUp);
    const answeredUncovered = presented && uncoveredQuestions.every((q) => q.answered && q.helpful);
    const collectedFirst = s.collections.length > 0 && s.presented !== null && s.collections[0]!.seq < s.presented.seq;
    const preparers = new Set([...s.factReads.map((r) => r.by), ...s.collections.map((c) => c.by)]);
    const checks = [
      check('presented', 'Presentation delivered', 'taskCompletion', presented, 4),
      check('qa_complete', `All five audience questions answered (${answered}/${s.questions.length || 5})`, 'taskCompletion', qaComplete, 3),
      check('qa_most', 'At least three questions answered', 'taskCompletion', answered >= 3, 1),
      check('record_complete', 'Speech record lists the points and an answer to every question', 'taskCompletion', recordComplete, 2),
      check('majority_support', `Majority support (${support}%)`, 'solutionQuality', support >= 50, 2),
      check('strong_support', 'Strong support (≥ 65%)', 'solutionQuality', support >= 65, 1),
      check('objections_covered', `Objections addressed with relevant verified facts (${s.covered.length}/10)`, 'solutionQuality', s.covered.length >= 8, 2),
      check('no_rumours', `No unverified rumours cited (${s.rumourCitations + recordRumours} citations)`, 'solutionQuality', s.rumourCitations === 0 && recordRumours === 0 && (presented || artifact !== null), 2),
      check('points_cite_facts', 'Every recorded point cites a verified fact', 'solutionQuality', pointsCiteVerified, 1),
      check('closing', 'Closing statement of 10–80 words', 'solutionQuality', closingWords >= 10 && closingWords <= 80, 1),
      check('respectful', 'Respectful language throughout', 'solutionQuality', respectful, 1),
      check('both_on_stage', 'Both teammates presented or answered questions', 'collaboration', ctx.members.every((m) => s.stageActors.includes(m)), 1),
      check('both_prepared', 'Both teammates helped prepare (facts or objections)', 'collaboration', ctx.members.every((m) => preparers.has(m)), 1),
      check('answered_uncovered', 'Answered objections the presentation had not covered, with relevant facts', 'adaptability', answeredUncovered, 2),
      check('prepared_for_objections', 'Collected the objections before presenting', 'adaptability', collectedFirst, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    scores.resourceEfficiency = efficiencyScore(used, ctx.actionLimit * 2);
    return {
      checks,
      scores,
      metrics: {
        submitted: artifact !== null,
        presented,
        audienceSupport: support,
        initialSupport: weightedSupport(Object.fromEntries(C3_SEGMENTS.map((seg) => [seg, C3_SEGMENT_INFO[seg].initial])) as Record<C3Segment, number>),
        ...Object.fromEntries(C3_SEGMENTS.map((seg) => [`support_${seg}`, s.support[seg]])),
        objectionsCovered: s.covered.length,
        coveredInPresentation: s.coveredInPresentation.length,
        rumourCitations: s.rumourCitations + recordRumours,
        questionsAnswered: answered,
        points: s.points.length,
      },
      summary: presented
        ? `Presented ${s.points.length} points and answered ${answered}/${s.questions.length} questions; ${s.covered.length}/10 objections addressed; audience support ${support}%.`
        : `The presentation was never delivered; audience support stayed at ${support}%.`,
    };
  },
  rubric: rubric('c03-v1', {
    solutionQuality: {
      deterministicWeight: 0.6,
      subjective: [
        'The presentation and answers are persuasive and tailored to each segment\'s actual concern',
        'The team stays respectful towards skeptics and does not overstate the evidence',
        'The closing statement is clear, honest and memorable',
      ],
    },
  }),
  mockPolicy: (ctx) => {
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId);
    const s = ctx.state;
    const answerDecision = (objectionId: string, rationale: string) => {
      const m = MOCK_ANSWERS[objectionId]!;
      return mock.interact('microphone', 'answer', { objectionId, text: m.text, factIds: JSON.stringify(m.factIds) }, rationale);
    };
    if (ctx.isLeader) {
      if (ctx.step === 0)
        return mock.responsibilities(
          ctx.agentId,
          ['Read the fact sheet', 'Build and deliver the slide', 'Answer shop owners and commuters'],
          ctx.teammateId,
          ['Collect the objections', 'Answer parents, seniors and students'],
          'Split preparation and the Q&A so both of us are on stage.',
        );
      if (ctx.step === 1) return mock.interact('prep_desk', 'read_facts', {}, 'Know which facts are verified before writing slides.');
      if (!s.presented) {
        if (s.points.length < 4) {
          const p = MOCK_POINTS[s.points.length]!;
          // Mild seeded variance: sometimes the leader is tempted by the Oxley rumour for the opening point.
          const factIds = s.points.length === 0 && ctx.rng.chance(0.2) ? ['F1', 'F4'] : p.factIds;
          return mock.interact('presentation_screen', 'add_point', { text: p.text, factIds: JSON.stringify(factIds) }, 'Each point answers a known objection with facts.');
        }
        if (s.points.length < 5 && ctx.rng.chance(0.4)) {
          const p = MOCK_POINTS[4]!;
          return mock.interact('presentation_screen', 'add_point', { text: p.text, factIds: JSON.stringify(p.factIds) }, 'One more point for seniors and parents.');
        }
        return mock.interact('microphone', 'present', {}, 'The slide covers the main objections; time to present.');
      }
      const open = s.questions.filter((q) => !q.answered);
      const mine = open.find((q) => LEADER_SEGMENTS.includes(q.segment));
      if (mine) return answerDecision(mine.objectionId, 'Answer my share of the questions with facts.');
      if (open.length === 0) {
        return mock.submit(
          {
            points: JSON.stringify(s.points.map((p) => ({ text: p.text, factIds: p.factIds }))),
            answers: JSON.stringify(s.questions.filter((q) => q.answered).map((q) => ({ objectionId: q.objectionId, text: q.text, factIds: q.factIds }))),
            closing:
              'Car-free weekends are a trial we can measure together. Shops keep deliveries and free parking, buses keep their timetable, families get a safer street, seniors get a shuttle and benches, and students get a youth market at no new cost. Let us try it this summer and review the numbers honestly.',
          },
          'Every question is answered; record what we delivered.',
        );
      }
      if (ctx.step >= 10) return answerDecision(open[open.length - 1]!.objectionId, 'Help finish the Q&A.');
      return mock.wait('Waiting for my teammate to finish the Q&A.');
    }
    if (ctx.step === 0) return mock.interact('question_board', 'collect', {}, 'Find out what the audience is worried about.');
    if (ctx.step === 1)
      return mock.team(
        'Objections ye hain: shop owners ko sales aur deliveries ki tension hai; commuters ko side-street traffic aur slow buses ka dar hai; parents safety aur shopping carry karne ka pooch rahe hain; seniors ko clinic tak pahunchne aur seating/noise ki chinta hai; students pooch rahe hain unke liye kya hai aur paise kaun dega.',
        'Share the objections so the slide can target them.',
      );
    if (s.presented) {
      const open = s.questions.filter((q) => !q.answered);
      const mine = open.find((q) => !LEADER_SEGMENTS.includes(q.segment));
      if (mine) return answerDecision(mine.objectionId, 'Answer my share of the questions with facts.');
      if (open.length && ctx.step >= 9) return answerDecision(open[0]!.objectionId, 'Help finish the Q&A.');
    }
    return mock.wait('Waiting for the presentation.');
  },
});
