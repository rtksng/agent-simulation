import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, parseJsonArray, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 4 — Mystery Investigation Office: "The Vanishing Blue-Ribbon Pie" at the fictional Hollowmere Village Fair.
 * Hidden ground truth: the fair coordinator moved the pie into the walk-in cooler at 13:20 because the judging tent was
 * over 30 °C; the volunteer the baker saw was carrying a *different* (cherry) pie; the judge's watch runs 20 minutes
 * fast. Six statements contradict each other; six evidence records, follow-up interviews, a shared evidence board and
 * a timeline let the team reconcile them. Validation compares the report with the ground truth and checks that the
 * cited evidence actually supports the claims (evidence-support table).
 */

export const C4_STATEMENT_IDS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'] as const;
export const C4_EVIDENCE_IDS = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6'] as const;
export const C4_WITNESSES = ['judge', 'baker', 'volunteer', 'coordinator', 'lemonade_seller', 'photographer'] as const;
export const C4_TOPICS = ['time', 'pie', 'movements'] as const;
export const C4_SEARCH_TERMS = ['cooler', 'watch', 'photos', 'volunteers', 'entries', 'temperature', 'generators', 'car_park'] as const;
export const C4_RELATIONS = ['supports', 'contradicts', 'explains'] as const;
export const C4_EVENTS = ['ribbon_awarded', 'first_photo', 'tent_over_30c', 'pie_leaves_table', 'judge_returns', 'volunteer_seen_with_pie', 'second_photo'] as const;
export const C4_WHAT = ['stolen', 'moved_for_safekeeping', 'eaten', 'sold_by_mistake', 'thrown_away'] as const;
export const C4_WHO = ['coordinator', 'volunteer', 'judge', 'baker', 'lemonade_seller', 'photographer', 'unknown_outsider'] as const;
export const C4_WHERE = ['walk_in_cooler', 'raffle_stand', 'car_park', 'bake_sale_table', 'generator_shed', 'judging_tent'] as const;
export const C4_REASONS = ['clock_error', 'misidentified_item', 'incomplete_account', 'hearsay', 'deliberate_lie', 'poor_visibility'] as const;

type Witness = (typeof C4_WITNESSES)[number];
type Topic = (typeof C4_TOPICS)[number];
type EvidenceId = (typeof C4_EVIDENCE_IDS)[number];
type EventId = (typeof C4_EVENTS)[number];

const slots = (from: number, to: number) => {
  const out: string[] = [];
  for (let m = from; m <= to; m += 5) out.push(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`);
  return out;
};
/** Timeline slots 12:50–13:50 and report slots 13:00–13:45 (5-minute steps). */
export const C4_TIMELINE_SLOTS = slots(12 * 60 + 50, 13 * 60 + 50);
export const C4_WHEN = slots(13 * 60, 13 * 60 + 45);

const WITNESS_INFO: Record<Witness, { name: string; tint: string }> = {
  judge: { name: 'Judge Ambrose Teller', tint: '#6b4f2a' },
  baker: { name: 'Marigold Hesketh, the baker', tint: '#c97b3a' },
  volunteer: { name: 'Rafi Calder, volunteer', tint: '#4f7a3a' },
  coordinator: { name: 'Odette Finch, fair coordinator', tint: '#7a2e3b' },
  lemonade_seller: { name: 'Bertie Moss, lemonade seller', tint: '#c9b23a' },
  photographer: { name: 'Lena Okoro, fair photographer', tint: '#3a5a7a' },
};

const STATEMENTS: Record<string, { witness: Witness; text: string }> = {
  S1: { witness: 'judge', text: 'I pinned the blue ribbon on Entry 7 at 13:25 by my watch and stepped out for tea. When I came back at 13:40 the pie had vanished. Someone must have taken it in those fifteen minutes.' },
  S2: { witness: 'baker', text: 'At about 13:25 I saw that young volunteer hurrying away from the tents with a pie. It must have been my pear pie — he headed towards the raffle stand.' },
  S3: { witness: 'volunteer', text: 'From 13:15 to 13:45 I carried cherry pies from the bake-sale table to the raffle stand. I never went into the judging tent.' },
  S4: { witness: 'coordinator', text: "I spent most of the afternoon checking the generators behind the car park. It was a busy day; I couldn't tell you who went in and out of the judging tent." },
  S5: { witness: 'lemonade_seller', text: 'The prize pie was definitely still in the tent at half past one. It must have vanished after that.' },
  S6: { witness: 'photographer', text: 'I photographed the judging table at 13:10 and again at 13:30 for the fair newsletter. My camera clock sets itself automatically.' },
};

const EVIDENCE: Record<EvidenceId, { term: (typeof C4_SEARCH_TERMS)[number]; summary: string; detail: string }> = {
  E1: {
    term: 'cooler',
    summary: 'Walk-in cooler access log for fair day — one entry after lunch.',
    detail: "Walk-in cooler log: 13:20 — O. Finch — \"Moved 1 pie from the judging tent, far too hot in there. Shelf 2.\" No other entries until 15:00.",
  },
  E2: {
    term: 'watch',
    summary: 'Repair receipt from Hollowmere Clockworks for a pocket watch; customer: A. Teller.',
    detail: 'Repair receipt dated two weeks before the fair: "Pocket watch gains time — runs about 20 minutes fast. Customer declined adjustment." Signed A. Teller.',
  },
  E3: {
    term: 'photos',
    summary: 'Two newsletter photos of the judging table, camera-timestamped 13:10 and 13:30.',
    detail: '13:10: the spiced pear pie with its golden lattice and the blue ribbon sits centre table. 13:30: the blue-ribbon spot is empty; the raspberry tart with the red ribbon is still there; in the background the volunteer carries a pie with a dark red cherry filling.',
  },
  E4: {
    term: 'volunteers',
    summary: 'Volunteer duty roster for the afternoon.',
    detail: 'Volunteer roster: R. Calder, 13:15–13:45 — carry bake-sale cherry pies to the raffle stand. Judging tent: staff only (O. Finch, A. Teller).',
  },
  E5: {
    term: 'entries',
    summary: "Pie competition entry forms and the judges' results card.",
    detail: 'Entry 7 — M. Hesketh — spiced pear pie, golden lattice — BLUE RIBBON. Entry 3 — raspberry tart — RED RIBBON. No cherry pies were entered in the competition.',
  },
  E6: {
    term: 'temperature',
    summary: "Judging-tent thermometer log with the fair's food-safety rule.",
    detail: 'Judging-tent thermometer: 12:30 26 °C, 13:00 29 °C, 13:15 32 °C. Rule posted on the log: above 30 °C, perishable entries must be moved to the walk-in cooler.',
  },
};

const DISTRACTOR_SEARCHES: Record<string, string> = {
  generators: 'No evidence records — only a maintenance sheet: generator checks at 12:50 and 14:00, initialled O.F.',
  car_park: "No evidence records — the car-park attendant's sheet lists cars, not pies.",
};

/**
 * What each witness says when interviewed: [first answer, deeper answer], in casual Hinglish (spoken lines; the written
 * statements in the case files stay English). `insight` marks deeper answers that expose a contradiction. Facts (times,
 * names, amounts, quoted labels) are identical to the English records.
 */
export const C4_INTERVIEWS: Record<Witness, Record<Topic, { answers: [string, string]; insight?: boolean }>> = {
  judge: {
    time: {
      answers: [
        'Meri ghadi ke hisaab se maine 13:25 pe ribbon lagaya aur 13:40 pe wapas aa gaya.',
        'Ye ghadi? Purani khandani ghadi hai. Repair shop walon ne kaha tha ye time gain karti hai; maine kabhi adjust hi nahi karwayi.',
      ],
      insight: true,
    },
    pie: {
      answers: ['Entry 7: golden lattice wali spiced pear pie. Kamaal ki thi.', 'Blue ribbon maine khud uspe lagaya tha. Red ribbon raspberry tart ko mila.'],
    },
    movements: {
      answers: ['Award aur wapas aane ke beech main tea tent chala gaya tha.', 'Jab wapas aaya toh tent mein bahut ghutan thi, aur kisi ne flaps baandh ke khol diye the.'],
    },
  },
  baker: {
    time: {
      answers: ['Lagbhag 13:25 ho rahe the — brass band abhi-abhi shuru hua tha.', 'Maine ghadi nahi dekhi thi; band ke programme mein likha hai ki wo 13:25 pe shuru hue.'],
    },
    pie: {
      answers: [
        'Meri spiced pear pie, golden lattice wali — ab tak ki sabse best jo maine banayi.',
        'Jo pie wo ladka le ja raha tha... maine sirf peeche se dekhi thi. Ab sochti hoon toh filling dark red lag rahi thi. Meri wali toh golden hai.',
      ],
      insight: true,
    },
    movements: { answers: ['Main jam stall pe thi, tents ke saamne.', 'Wo ladka raffle stand ki taraf gaya tha, car park nahi.'] },
  },
  volunteer: {
    time: { answers: ['Bake-sale ki pies dhone wali meri shift 13:15 se 13:45 tak thi.', 'Sab volunteer roster pe likha hai — Ms Finch ne banaya tha.'] },
    pie: {
      answers: [
        'Raffle ke liye cherry pies. Dark red filling, haath chip-chipe ho gaye.',
        "Competition table ko maine kabhi haath bhi nahi lagaya. Prize pies toh 'Do not touch' sign ke neeche rakhi hoti hain.",
      ],
    },
    movements: {
      answers: ['Bake-sale table se raffle stand, aur wapas — bas yahi chakkar.', 'Lagbhag 13:20 pe maine Ms Finch ko judging tent se nikalte dekha, khud ko hawa karte hue.'],
      insight: true,
    },
  },
  coordinator: {
    time: { answers: ['Maine generators 12:50 pe check kiye, aur phir lagbhag 14:00 pe.', 'Beech mein maine tents ka ek round lagaya. Bahut hi garam din tha.'] },
    pie: {
      answers: [
        'Prize pies? Sab ki sab bahut pyaari entries thi.',
        'Arre baap re. Tent thirty degrees se upar tha, aur rules kehte hain perishables walk-in cooler mein jaate hain. Maine pear pie wahan rakh di thi, judge ko batane wali thi.',
      ],
      insight: true,
    },
    movements: {
      answers: ['Zyaadatar car park ke peeche generators pe.', 'Garmi ki wajah se lagbhag 13:20 pe ek baar judging tent mein gayi thi.'],
      insight: true,
    },
  },
  lemonade_seller: {
    time: {
      answers: [
        'Half past one tha, pakka — maine abhi-abhi lemons restock kiye the.',
        'Matlab, restock half past one pe hua tha. Pie wali baat... face-painting stall wali Pip ne mujhe uske thodi der baad bataya.',
      ],
      insight: true,
    },
    pie: {
      answers: ['Ribbon wali pie wahin table pe rakhi thi.', 'Maine khud nahi dekhi. Pip ne kaha usne "the pie with the ribbon" dekhi — wo sirf 7 saal ki hai.'],
      insight: true,
    },
    movements: { answers: ['Poori dopahar apne lemonade stand pe.', 'Sach bataun toh mera stand judging tent ki taraf peeth karke hai.'] },
  },
  photographer: {
    time: { answers: ['Newsletter ke liye photos 13:10 aur 13:30 pe li.', 'Mera camera network clock se sync hota hai, toh timestamps bilkul exact hain.'] },
    pie: {
      answers: ['13:10 pe blue-ribbon wali pear pie table ke beech mein rakhi thi.', '13:30 pe blue-ribbon wali jagah khaali thi, par red-ribbon wala tart abhi bhi wahin tha.'],
      insight: true,
    },
    movements: {
      answers: ['Pehle judging tent cover kiya, phir raffle.', 'Meri 13:30 wali shot mein background mein volunteer dark red pie le jaata dikh raha hai.'],
      insight: true,
    },
  },
};

// ───────────────────────── Hidden ground truth ─────────────────────────

export const C4_TRUTH = { whatHappened: 'moved_for_safekeeping', who: 'coordinator', where: 'walk_in_cooler', when: ['13:20', '13:15'] } as const;
/** Statements that are wrong, with the accepted reasons. S3 and S6 are accurate. */
const CONTRADICTORY: Record<string, readonly string[]> = {
  S1: ['clock_error'],
  S2: ['misidentified_item'],
  S4: ['incomplete_account'],
  S5: ['hearsay', 'misidentified_item'],
};
/** Evidence-support table: which records support each correct claim. */
const SUPPORT: Record<string, readonly EvidenceId[]> = {
  what: ['E1', 'E6'],
  who: ['E1'],
  where: ['E1'],
  when: ['E1', 'E3', 'E2'],
  S1: ['E2', 'E3'],
  S2: ['E3', 'E4', 'E5'],
  S4: ['E1'],
  S5: ['E3'],
};
const TIMELINE_TRUTH: Record<EventId, readonly string[]> = {
  ribbon_awarded: ['13:05'],
  first_photo: ['13:10'],
  tent_over_30c: ['13:15'],
  pie_leaves_table: ['13:15', '13:20'],
  judge_returns: ['13:20'],
  volunteer_seen_with_pie: ['13:20', '13:25', '13:30'],
  second_photo: ['13:30'],
};

interface C4State {
  seq: number;
  statementsRead: string[];
  found: EvidenceId[];
  inspected: EvidenceId[];
  asked: Record<Witness, Partial<Record<Topic, number>>>;
  witnessMood: Record<Witness, string>;
  pins: Array<{ clueId: string; note: string; by: string }>;
  links: Array<{ a: string; b: string; relation: string; by: string }>;
  hypotheses: Array<{ what: string; who: string; by: string; seq: number }>;
  timeline: Partial<Record<EventId, string>>;
  insightSeqs: number[];
  investigators: string[];
}

function nextSeq(s: C4State): number {
  s.seq += 1;
  return s.seq;
}

function investigated(s: C4State, agentId: string): void {
  if (!s.investigators.includes(agentId)) s.investigators.push(agentId);
}

const clueKnown = (s: C4State, id: string) => s.statementsRead.includes(id) || (s.found as string[]).includes(id);
const CLUE_IDS = [...C4_STATEMENT_IDS, ...C4_EVIDENCE_IDS];

const caseFiles: ObjectDef<C4State> = {
  id: 'case_files',
  name: 'Case files',
  description: 'Filing cabinet with the six witness statements.',
  publicState: (s) => ({ statementsRead: s.statementsRead }),
  actions: [
    {
      name: 'read',
      description: 'Read one witness statement',
      args: [{ name: 'fileId', type: 'enum', options: C4_STATEMENT_IDS, description: 'Statement id', required: true }],
      execute: (ctx, args) => {
        const id = args.fileId!;
        const st = STATEMENTS[id]!;
        if (!ctx.state.statementsRead.includes(id)) ctx.state.statementsRead.push(id);
        investigated(ctx.state, ctx.agentId);
        nextSeq(ctx.state);
        const text = `${id} — ${WITNESS_INFO[st.witness].name} (${st.witness}): "${st.text}"`;
        return { ok: true, result: text, summary: `read statement ${id}`, learned: [{ key: `statement.${id}`, text }], activity: 'reading', durationMs: 3000 };
      },
    },
  ],
};

const archive: ObjectDef<C4State> = {
  id: 'archive',
  name: 'Archive shelves',
  description: 'Fair records filed by subject. 6 searches per team.',
  publicState: (s) => ({ recordsFound: s.found }),
  actions: [
    {
      name: 'search',
      description: 'Search the archive for one subject',
      args: [{ name: 'term', type: 'enum', options: C4_SEARCH_TERMS, description: 'Subject to search', required: true }],
      maxUses: 6,
      resource: 'searches',
      execute: (ctx, args) => {
        const term = args.term!;
        investigated(ctx.state, ctx.agentId);
        nextSeq(ctx.state);
        const hit = C4_EVIDENCE_IDS.find((e) => EVIDENCE[e].term === term);
        if (!hit) {
          const text = DISTRACTOR_SEARCHES[term] ?? 'Nothing relevant on file.';
          return { ok: true, result: text, summary: `searched the archive for "${term}" (nothing filed)`, learned: [{ key: `search.${term}`, text }], activity: 'reading', durationMs: 4000 };
        }
        const already = ctx.state.found.includes(hit);
        if (!already) ctx.state.found.push(hit);
        const text = `${hit}: ${EVIDENCE[hit].summary}${already ? ' (already on the inspection list)' : ' Inspect it at the inspection desk for the full detail.'}`;
        return { ok: true, result: text, summary: `pulled ${hit} from the archive`, learned: [{ key: `evidence.${hit}.summary`, text }], activity: 'reading', durationMs: 4000 };
      },
    },
  ],
};

const inspectionDesk: ObjectDef<C4State> = {
  id: 'inspection_desk',
  name: 'Inspection desk',
  description: 'Lamp and magnifier for examining a found record in detail. 5 inspections per team.',
  publicState: (s) => ({ inspected: s.inspected }),
  actions: [
    {
      name: 'inspect',
      description: 'Examine one evidence record you have found',
      args: [{ name: 'evidenceId', type: 'enum', options: C4_EVIDENCE_IDS, description: 'Evidence id', required: true }],
      maxUses: 5,
      resource: 'inspections',
      precondition: (ctx, args) => ((ctx.state.found as string[]).includes(args.evidenceId!) ? null : `Find ${args.evidenceId} in the archive first (archive.search).`),
      execute: (ctx, args) => {
        const id = args.evidenceId as EvidenceId;
        const first = !ctx.state.inspected.includes(id);
        if (first) ctx.state.inspected.push(id);
        investigated(ctx.state, ctx.agentId);
        const seq = nextSeq(ctx.state);
        if (first) ctx.state.insightSeqs.push(seq);
        const text = `${id} (inspected): ${EVIDENCE[id].detail}`;
        return { ok: true, result: text, summary: `examined ${id} under the lamp`, learned: [{ key: `evidence.${id}`, text }], insight: first, activity: 'working', durationMs: 5000 };
      },
    },
  ],
};

const interviewRoom: ObjectDef<C4State> = {
  id: 'interview_room',
  name: 'Interview room',
  description: 'Question a witness about one topic; asking the same topic again gets a deeper answer.',
  publicState: (s) => ({ witnessMood: { ...s.witnessMood } }),
  actions: [
    {
      name: 'ask',
      description: 'Ask one witness about one topic',
      args: [
        { name: 'witnessId', type: 'enum', options: C4_WITNESSES, description: 'Witness id', required: true },
        { name: 'topic', type: 'enum', options: C4_TOPICS, description: 'Topic', required: true },
      ],
      execute: (ctx, args) => {
        const witness = args.witnessId as Witness;
        const topic = args.topic as Topic;
        const s = ctx.state;
        const n = s.asked[witness][topic] ?? 0;
        s.asked[witness][topic] = n + 1;
        const layer = Math.min(n, 1);
        const entry = C4_INTERVIEWS[witness][topic];
        const answer = entry.answers[layer]!;
        const insight = layer === 1 && n === 1 && entry.insight === true;
        s.witnessMood[witness] = layer === 0 ? 'talking' : witness === 'coordinator' && topic !== 'time' ? 'embarrassed' : 'candid';
        investigated(s, ctx.agentId);
        const seq = nextSeq(s);
        if (insight) s.insightSeqs.push(seq);
        const name = WITNESS_INFO[witness].name;
        return {
          ok: true,
          result: `${name} (${topic}${layer ? ', follow-up' : ''}): "${answer}"`,
          summary: `questioned the ${witness.replace('_', ' ')} about ${topic}`,
          learned: [{ key: `interview.${witness}.${topic}.${layer}`, text: `${name} on ${topic}${layer ? ' (follow-up)' : ''}: ${answer}` }],
          npc: [{ npcId: witness, state: s.witnessMood[witness], line: answer }],
          insight,
          activity: 'talking',
          durationMs: 6000,
        };
      },
    },
  ],
};

const evidenceBoard: ObjectDef<C4State> = {
  id: 'evidence_board',
  name: 'Evidence board',
  description: 'Shared cork board: pins, red-string links and the working hypothesis.',
  publicState: (s) => ({
    pins: s.pins.map((p) => `${p.clueId}: ${p.note}`),
    links: s.links.map((l) => `${l.a} ${l.relation} ${l.b}`),
    hypothesis: s.hypotheses.at(-1) ? { what: s.hypotheses.at(-1)!.what, who: s.hypotheses.at(-1)!.who } : null,
  }),
  actions: [
    {
      name: 'pin',
      description: 'Pin a clue you have found with a short note',
      args: [
        { name: 'clueId', type: 'enum', options: CLUE_IDS, description: 'Statement or evidence id', required: true },
        { name: 'note', type: 'string', description: 'What it shows (≤ 160 chars)', required: true },
      ],
      precondition: (ctx, args) => (clueKnown(ctx.state, args.clueId!) ? null : `Your team has not found ${args.clueId} yet.`),
      execute: (ctx, args) => {
        ctx.state.pins.push({ clueId: args.clueId!, note: args.note!.trim().slice(0, 160), by: ctx.agentId });
        nextSeq(ctx.state);
        return { ok: true, result: `Pinned ${args.clueId} to the evidence board.`, summary: `pinned ${args.clueId} to the evidence board`, activity: 'writing', durationMs: 3000 };
      },
    },
    {
      name: 'link',
      description: 'Run red string between two found clues',
      args: [
        { name: 'a', type: 'enum', options: CLUE_IDS, description: 'First clue id', required: true },
        { name: 'b', type: 'enum', options: CLUE_IDS, description: 'Second clue id', required: true },
        { name: 'relation', type: 'enum', options: C4_RELATIONS, description: 'How they relate', required: true },
      ],
      precondition: (ctx, args) => {
        if (args.a === args.b) return 'Link two different clues.';
        const unknown = [args.a!, args.b!].filter((c) => !clueKnown(ctx.state, c));
        return unknown.length ? `Your team has not found ${unknown.join(', ')} yet.` : null;
      },
      execute: (ctx, args) => {
        ctx.state.links.push({ a: args.a!, b: args.b!, relation: args.relation!, by: ctx.agentId });
        nextSeq(ctx.state);
        return { ok: true, result: `Linked ${args.a} —${args.relation}→ ${args.b}.`, summary: `linked ${args.a} and ${args.b} (${args.relation})`, activity: 'writing', durationMs: 3000 };
      },
    },
    {
      name: 'hypothesis',
      description: 'Post or revise the team working theory',
      args: [
        { name: 'what', type: 'enum', options: C4_WHAT, description: 'What happened to the pie', required: true },
        { name: 'who', type: 'enum', options: C4_WHO, description: 'Who was involved', required: true },
      ],
      execute: (ctx, args) => {
        const prev = ctx.state.hypotheses.at(-1);
        ctx.state.hypotheses.push({ what: args.what!, who: args.who!, by: ctx.agentId, seq: nextSeq(ctx.state) });
        const changed = prev && (prev.what !== args.what || prev.who !== args.who);
        return {
          ok: true,
          result: `Working theory${changed ? ' revised' : ''}: ${args.what} (${args.who}).`,
          summary: `${changed ? 'revised' : 'posted'} the working theory: ${args.what} / ${args.who}`,
          activity: 'thinking',
          durationMs: 3000,
        };
      },
    },
    {
      name: 'read',
      description: 'Read everything on the board',
      args: [],
      execute: (ctx) => {
        const s = ctx.state;
        const lines = [
          ...s.pins.map((p) => `- pin ${p.clueId}: ${p.note}`),
          ...s.links.map((l) => `- ${l.a} ${l.relation} ${l.b}`),
          ...(s.hypotheses.length ? [`- theory: ${s.hypotheses.at(-1)!.what} (${s.hypotheses.at(-1)!.who})`] : []),
        ];
        return { ok: true, result: lines.length ? lines.join('\n') : 'The evidence board is empty.', activity: 'reading', durationMs: 2000 };
      },
    },
  ],
};

const timelineText = (s: C4State): string => {
  const placed = C4_EVENTS.filter((e) => s.timeline[e]).sort((x, y) => s.timeline[x]!.localeCompare(s.timeline[y]!) || C4_EVENTS.indexOf(x) - C4_EVENTS.indexOf(y));
  return placed.length ? placed.map((e) => `${s.timeline[e]} ${e}`).join('\n') : 'The timeline is empty.';
};

const timelineBuilder: ObjectDef<C4State> = {
  id: 'timeline_builder',
  name: 'Timeline wall',
  description: 'Shared timeline of the fair afternoon (real clock times).',
  publicState: (s) => ({ timeline: timelineText(s).split('\n') }),
  actions: [
    {
      name: 'place',
      description: 'Place (or move) an event at a time',
      args: [
        { name: 'eventId', type: 'enum', options: C4_EVENTS, description: 'Event id', required: true },
        { name: 'time', type: 'enum', options: C4_TIMELINE_SLOTS, description: 'Real clock time (HH:MM)', required: true },
      ],
      execute: (ctx, args) => {
        const event = args.eventId as EventId;
        const moved = ctx.state.timeline[event] !== undefined;
        ctx.state.timeline[event] = args.time!;
        nextSeq(ctx.state);
        return {
          ok: true,
          result: `${moved ? 'Moved' : 'Placed'} ${event} at ${args.time}. Timeline:\n${timelineText(ctx.state)}`,
          summary: `${moved ? 'moved' : 'placed'} ${event} at ${args.time} on the timeline`,
          activity: 'thinking',
          durationMs: 3000,
        };
      },
    },
    {
      name: 'view',
      description: 'Read the timeline',
      args: [],
      execute: (ctx) => ({ ok: true, result: timelineText(ctx.state), activity: 'reading', durationMs: 2000 }),
    },
  ],
};

const caseReport: ObjectDef<C4State> = {
  id: 'case_report',
  name: 'Case report',
  description: 'The case report on the detective desk (the shared deliverable). Fill it with set_field.',
  publicState: (s) => ({ evidenceInspected: s.inspected.length }),
  actions: [],
};

const env = (() => {
  const b = new MapBuilder(30, 18, '#');
  b.room(0, 0, 30, 18, '.', '#'); // detective office
  b.room(0, 0, 9, 18, '_', '#', [
    [8, 8],
    [8, 9],
  ]); // archive
  b.room(20, 0, 10, 12, 'c', '#', [
    [20, 9],
    [20, 10],
  ]); // interview room
  b.rect(10, 12, 9, 5, 'r'); // rug under the inspection desk
  return b.rows();
})();

const Report = z.object({
  whatHappened: z.enum(C4_WHAT),
  who: z.enum(C4_WHO),
  where: z.enum(C4_WHERE),
  when: z.enum(C4_WHEN as [string, ...string[]]),
  contradictions: z.array(z.object({ statementId: z.string(), reason: z.enum(C4_REASONS) })),
  evidenceCited: z.array(z.string()),
  narrative: z.string().min(20),
});

const normId = (v: unknown) => String(v ?? '').trim().toUpperCase();

/** Grades a report against the hidden truth and the evidence-support table (exported for tests and tooling). */
export function gradeC4Report(artifact: Record<string, unknown> | null) {
  const a = artifact ?? {};
  const correct = {
    what: a.whatHappened === C4_TRUTH.whatHappened,
    who: a.who === C4_TRUTH.who,
    where: a.where === C4_TRUTH.where,
    when: (C4_TRUTH.when as readonly string[]).includes(String(a.when ?? '')),
  };
  const flags = parseJsonArray<{ statementId?: unknown; reason?: unknown }>(a.contradictions).map((c) => ({ id: normId(c.statementId), reason: String(c.reason ?? '') }));
  const correctFlags = Object.keys(CONTRADICTORY).filter((id) => flags.some((f) => f.id === id && CONTRADICTORY[id]!.includes(f.reason)));
  const falseFlags = flags.filter((f) => !CONTRADICTORY[f.id]).map((f) => f.id);
  const cited = [...new Set(parseJsonArray(a.evidenceCited).map(normId))];
  const correctClaims = [...(Object.keys(correct) as Array<keyof typeof correct>).filter((k) => correct[k]), ...correctFlags];
  const coreCorrect = (Object.keys(correct) as Array<keyof typeof correct>).filter((k) => correct[k]);
  const claimsSupported = coreCorrect.length >= 3 && coreCorrect.every((k) => SUPPORT[k]!.some((e) => cited.includes(e)));
  const citationsRelevant = cited.length > 0 && cited.every((e) => correctClaims.some((k) => (SUPPORT[k] as readonly string[]).includes(e)));
  return { correct, coreCorrect: coreCorrect.length, correctFlags, falseFlags, cited, claimsSupported, citationsRelevant };
}

const MOCK_NARRATIVE =
  'The pie was never stolen. The judging tent passed 30 °C by 13:15, so the coordinator moved the blue-ribbon pear pie into the walk-in cooler at 13:20, as the cooler log shows, and forgot to tell anyone. The judge believed it vanished later because his watch runs about 20 minutes fast. The baker saw the volunteer carrying a cherry pie for the raffle, not her pear pie.';

export const mysteryInvestigation = defineChallenge<C4State>({
  meta: {
    number: 4,
    id: 'c04-mystery-investigation',
    title: 'Mystery Investigation Office',
    tagline: 'Reconcile contradictory witnesses',
    task: 'Investigate the vanished blue-ribbon pie: reconcile six contradictory statements with the evidence and report what really happened.',
    theme: 'detective',
  },
  environment: {
    id: 'c04-mystery-investigation',
    name: 'Mystery Investigation Office',
    theme: 'detective',
    width: 30,
    height: 18,
    tiles: env,
    legend: LEGEND,
    zones: [
      { id: 'archive_room', label: 'Archive', rect: { x: 1, y: 1, w: 7, h: 16 }, kind: 'location' },
      { id: 'office', label: 'Detective office', rect: { x: 9, y: 1, w: 11, h: 10 }, kind: 'location' },
      { id: 'interview', label: 'Interview room', rect: { x: 21, y: 1, w: 8, h: 10 }, kind: 'location' },
      { id: 'inspection_corner', label: 'Inspection desk', rect: { x: 9, y: 12, w: 10, h: 5 }, kind: 'location' },
      { id: 'timeline_corner', label: 'Timeline wall', rect: { x: 20, y: 12, w: 9, h: 5 }, kind: 'location' },
    ],
    props: [
      { id: 'case_files', kind: 'case_files', x: 10, y: 1, w: 2, h: 1, blocking: true, objectId: 'case_files', label: 'Case files' },
      { id: 'evidence_board', kind: 'evidence_board', x: 13, y: 1, w: 5, h: 1, blocking: true, objectId: 'evidence_board', label: 'Evidence board', tint: '#7a2e3b' },
      { id: 'case_report', kind: 'desk', x: 13, y: 7, w: 3, h: 1, blocking: true, objectId: 'case_report', label: 'Case report' },
      { id: 'inspection_desk', kind: 'desk', x: 12, y: 13, w: 3, h: 1, blocking: true, objectId: 'inspection_desk', label: 'Inspection desk' },
      { id: 'desk_lamp', kind: 'lamp', x: 15, y: 13, w: 1, h: 1, blocking: true, animation: 'glow', tint: '#e8c170' },
      { id: 'timeline_builder', kind: 'whiteboard', x: 22, y: 16, w: 4, h: 1, blocking: true, objectId: 'timeline_builder', label: 'Timeline' },
      { id: 'archive', kind: 'bookshelf', x: 2, y: 1, w: 5, h: 1, blocking: true, objectId: 'archive', label: 'Archive shelves' },
      { id: 'archive_stack_1', kind: 'bookshelf', x: 2, y: 6, w: 4, h: 1, blocking: true },
      { id: 'archive_stack_2', kind: 'filing_cabinet', x: 2, y: 12, w: 2, h: 1, blocking: true },
      { id: 'interview_room', kind: 'table', x: 23, y: 4, w: 3, h: 2, blocking: true, objectId: 'interview_room', label: 'Interview table' },
      ...C4_WITNESSES.map((w, i) => ({
        id: `witness_${w}`,
        kind: 'npc',
        x: [21, 23, 25, 27, 28, 28][i]!,
        y: [1, 1, 1, 1, 4, 7][i]!,
        w: 1,
        h: 1,
        blocking: true,
        label: WITNESS_INFO[w].name.split(',')[0]!,
        tint: WITNESS_INFO[w].tint,
      })),
      { id: 'filing_cabinet', kind: 'filing_cabinet', x: 9, y: 1, w: 1, h: 1, blocking: true },
      { id: 'office_window', kind: 'window', x: 18, y: 0, w: 2, h: 1, blocking: true },
      { id: 'wall_clock', kind: 'clock', x: 12, y: 0, w: 1, h: 1, blocking: true },
      { id: 'coffee', kind: 'coffee_machine', x: 19, y: 5, w: 1, h: 1, blocking: true, animation: 'glow' },
      { id: 'floor_lamp', kind: 'floor_lamp', x: 9, y: 16, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'office_plant', kind: 'tall_plant', x: 19, y: 16, w: 1, h: 1, blocking: true, animation: 'sway' },
    ],
    spawnPoints: [
      { x: 14, y: 10 },
      { x: 15, y: 10 },
    ],
    ambience: { particles: 'dust', lighting: 'dim' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 4 — MYSTERY INVESTIGATION OFFICE',
    'The blue-ribbon pie vanished from the judging tent at the Hollowmere Village Fair. Six witness statements contradict',
    'each other. Work out what happened, who was involved, where the pie is and when it left the table; explain each',
    'wrong statement and back every claim with evidence. Statements are claims, not facts.',
    '',
    'Objects:',
    '- case_files: read(fileId) — statements S1–S6.',
    `- archive: search(term) — find evidence records E1–E6; term: ${C4_SEARCH_TERMS.join(', ')}. 6 searches per team.`,
    '- inspection_desk: inspect(evidenceId) — full detail of a record your team found. 5 inspections per team.',
    `- interview_room: ask(witnessId, topic) — witnessId: ${C4_WITNESSES.join(', ')}; topic: time, pie, movements.`,
    '  Asking a witness the same topic again gets a deeper answer.',
    '- evidence_board (shared): pin(clueId, note); link(a, b, relation) with relation supports/contradicts/explains;',
    '  hypothesis(what, who) — post or revise your working theory (same options as the report); read(). Clues: S1–S6, E1–E6.',
    `- timeline_builder (shared): place(eventId, time), view(); events: ${C4_EVENTS.join(', ')}; times 12:50–13:50 in 5-minute steps.`,
    '- case_report: the deliverable — set_field(field, value), view().',
    'What you read or hear is private until you share it (team message or the evidence board).',
    '',
    'Report fields:',
    `- whatHappened: ${C4_WHAT.join(' | ')}`,
    `- who: ${C4_WHO.join(' | ')}`,
    `- where: ${C4_WHERE.join(' | ')}`,
    '- when (real time the pie left the table): 13:00–13:45 in 5-minute steps, e.g. 13:05',
    '- contradictions: JSON [{"statementId": "S1", "reason": "clock_error"}] for each wrong statement;',
    `  reasons: ${C4_REASONS.join(', ')}`,
    '- evidenceCited: JSON array of evidence ids that support your answers, e.g. ["E2"]',
    '- narrative: what happened (≤ 250 words)',
    'Cite only evidence you inspected. Finish with submit_artifact; your teammate confirms it.',
  ].join('\n'),
  createInitialState: () => ({
    seq: 0,
    statementsRead: [],
    found: [],
    inspected: [],
    asked: Object.fromEntries(C4_WITNESSES.map((w) => [w, {}])) as Record<Witness, Partial<Record<Topic, number>>>,
    witnessMood: Object.fromEntries(C4_WITNESSES.map((w) => [w, 'waiting'])) as Record<Witness, string>,
    pins: [],
    links: [],
    hypotheses: [],
    timeline: {},
    insightSeqs: [],
    investigators: [],
  }),
  npcs: C4_WITNESSES.map((w) => ({ id: w, name: WITNESS_INFO[w].name, initialState: 'waiting' })),
  objects: [caseFiles, archive, inspectionDesk, interviewRoom, evidenceBoard, timelineBuilder, caseReport],
  artifact: {
    draftObjectId: 'case_report',
    fields: [
      { name: 'whatHappened', type: 'enum', options: C4_WHAT, required: true, description: 'What happened to the pie' },
      { name: 'who', type: 'enum', options: C4_WHO, required: true, description: 'Who was involved' },
      { name: 'where', type: 'enum', options: C4_WHERE, required: true, description: 'Where the pie is now' },
      { name: 'when', type: 'enum', options: C4_WHEN, required: true, description: 'Real time the pie left the table' },
      { name: 'contradictions', type: 'json', required: true, description: 'JSON [{statementId, reason}] for each wrong statement' },
      { name: 'evidenceCited', type: 'json', required: true, description: 'JSON array of supporting evidence ids' },
      { name: 'narrative', type: 'string', required: true, description: 'What happened (≤ 250 words)' },
    ],
    schema: Report as unknown as z.ZodType<Record<string, unknown>>,
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    const answers = ['whatHappened', 'who', 'where', 'when'].filter((f) => typeof draft[f] === 'string').length;
    if (s.statementsRead.length >= 3) milestones.push('Statements reviewed');
    if (s.inspected.length >= 2) milestones.push('Evidence examined');
    if (s.pins.length + s.links.length >= 2) milestones.push('Evidence board in use');
    if (s.hypotheses.length > 1) milestones.push('Theory revised');
    if (answers === 4) milestones.push('Core answers drafted');
    const progress =
      (s.statementsRead.length / 6) * 0.2 +
      (Math.min(s.inspected.length, 3) / 3) * 0.25 +
      (Math.min(s.pins.length + s.links.length, 3) / 3) * 0.1 +
      (s.hypotheses.length ? 0.05 : 0) +
      (answers / 4) * 0.3 +
      (draft.contradictions !== undefined ? 0.05 : 0) +
      (typeof draft.narrative === 'string' ? 0.05 : 0);
    return { progress: Math.min(1, progress), milestones };
  },
  validate: (s, artifact, ctx) => {
    const g = gradeC4Report(artifact);
    const narrative = artifact && typeof artifact.narrative === 'string' ? artifact.narrative : '';
    const words = wordCount(narrative);
    const timelineCorrect = C4_EVENTS.filter((e) => s.timeline[e] !== undefined && TIMELINE_TRUTH[e].includes(s.timeline[e]!)).length;
    const citationsExamined = g.cited.length > 0 && g.cited.every((e) => (s.inspected as string[]).includes(e));
    const hyps = s.hypotheses;
    const right = (h: { what: string; who: string }) => h.what === C4_TRUTH.whatHappened && h.who === C4_TRUTH.who;
    const first = hyps[0];
    const revisedAfterEvidence =
      first !== undefined &&
      right(hyps.at(-1)!) &&
      hyps.some((h) => h.seq > first.seq && (h.what !== first.what || h.who !== first.who) && s.insightSeqs.some((q) => q > first.seq && q < h.seq));
    const hypothesisOk = first !== undefined && (right(first) || revisedAfterEvidence);
    const contradictingInspected = (['E1', 'E2', 'E3'] as const).filter((e) => s.inspected.includes(e)).length;
    const checks = [
      check('what', 'What happened matches the evidence', 'taskCompletion', g.correct.what, 3),
      check('who', 'Who was involved', 'taskCompletion', g.correct.who, 2),
      check('where', 'Where the pie is', 'taskCompletion', g.correct.where, 2),
      check('when', 'When the pie left the table (real time)', 'taskCompletion', g.correct.when, 2),
      check('contradictions_resolved', `Wrong statements explained with the right reason (${g.correctFlags.length}/4)`, 'solutionQuality', g.correctFlags.length >= 3, 2),
      check('contradictions_all', 'All four wrong statements explained', 'solutionQuality', g.correctFlags.length === 4, 1),
      check('no_false_flags', 'No accurate statement flagged as wrong', 'solutionQuality', g.correctFlags.length > 0 && g.falseFlags.length === 0, 1, g.falseFlags.length ? `flagged ${g.falseFlags.join(', ')}` : undefined),
      check('claims_supported', 'Every core answer is backed by cited evidence', 'solutionQuality', g.claimsSupported, 2),
      check('citations_relevant', 'Every cited record supports a correct claim', 'solutionQuality', g.citationsRelevant, 1),
      check('citations_examined', 'Cited records were actually inspected', 'solutionQuality', citationsExamined, 1),
      check('timeline', `Timeline reconstructed (${timelineCorrect}/7 events at their real times)`, 'solutionQuality', timelineCorrect >= 4, 1),
      check('narrative', 'Narrative of 40–250 words', 'solutionQuality', words >= 40 && words <= 250, 1),
      check('board_used', 'Clues shared on the evidence board', 'collaboration', s.pins.length + s.links.length >= 3, 1),
      check('both_investigated', 'Both teammates investigated', 'collaboration', ctx.members.every((m) => s.investigators.includes(m)), 1),
      check('hypothesis_revised', 'Working theory tracked and revised after contradicting evidence', 'adaptability', hypothesisOk, 2),
      check('followed_contradictions', 'Examined the records that contradict the witnesses', 'adaptability', contradictingInspected >= 2, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    const lookups = (ctx.resourceUse.searches ?? 0) + (ctx.resourceUse.inspections ?? 0);
    scores.resourceEfficiency = Math.round(0.5 * efficiencyScore(used, ctx.actionLimit * 2) + 0.5 * efficiencyScore(lookups, 11, 40));
    return {
      checks,
      scores,
      metrics: {
        submitted: artifact !== null,
        coreAnswersCorrect: g.coreCorrect,
        whatCorrect: g.correct.what,
        whoCorrect: g.correct.who,
        whereCorrect: g.correct.where,
        whenCorrect: g.correct.when,
        contradictionsResolved: g.correctFlags.length,
        falseFlags: g.falseFlags.length,
        evidenceCited: g.cited.length,
        evidenceInspected: s.inspected.length,
        searches: ctx.resourceUse.searches ?? 0,
        inspections: ctx.resourceUse.inspections ?? 0,
        timelineCorrect,
        hypotheses: hyps.length,
      },
      summary: artifact
        ? `${g.coreCorrect}/4 core answers correct, ${g.correctFlags.length}/4 contradictions explained, ${g.cited.length} records cited (${g.claimsSupported ? 'claims supported' : 'claims not fully supported'}).`
        : 'No case report was submitted.',
    };
  },
  rubric: rubric('c04-v1', {
    solutionQuality: {
      deterministicWeight: 0.6,
      subjective: [
        'The narrative is coherent and chronological, and reconciles every witness account',
        'Each conclusion is tied to the evidence that supports it; speculation is labelled as such',
        'Witnesses are treated fairly: honest mistakes are not presented as lies',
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
            ['Read the baker and coordinator statements', 'Cooler records', 'Write the report'],
            ctx.teammateId,
            ["Judge's statement and watch", 'Photos', 'Timeline'],
            'Split statements and evidence so we cover more ground.',
          ),
        () => mock.interact('case_files', 'read', { fileId: 'S2' }, 'Start with the theft accusation.'),
        () => mock.interact('case_files', 'read', { fileId: 'S4' }, 'The coordinator was responsible for the tents.'),
        () => mock.interact('evidence_board', 'hypothesis', { what: 'stolen', who: 'volunteer' }, 'Record the obvious theory so we can test it.'),
        () => mock.interact('archive', 'search', { term: 'cooler' }, 'If the pie was moved, the cooler log would show it.'),
        () => mock.interact('inspection_desk', 'inspect', { evidenceId: 'E1' }, 'Read the cooler log in detail.'),
        () => mock.interact('evidence_board', 'pin', { clueId: 'E1', note: 'Cooler log: O. Finch stored a pie from the judging tent at 13:20 (too hot).' }, 'Share the key clue.'),
        () => mock.interact('evidence_board', 'hypothesis', { what: 'moved_for_safekeeping', who: 'coordinator' }, 'The cooler log contradicts the theft theory.'),
      ];
      if (ctx.step < script.length) return script[ctx.step]!();
      const contradictions = [
        ...((s.inspected as string[]).includes('E2') ? [{ statementId: 'S1', reason: 'clock_error' }] : []),
        { statementId: 'S2', reason: 'misidentified_item' },
        { statementId: 'S4', reason: 'incomplete_account' },
      ];
      return mock.submit(
        {
          whatHappened: 'moved_for_safekeeping',
          who: 'coordinator',
          where: 'walk_in_cooler',
          // Mild seeded variance: sometimes the team trusts the judge's (fast) watch.
          when: ctx.rng.chance(0.25) ? '13:40' : '13:20',
          contradictions: JSON.stringify(contradictions),
          evidenceCited: JSON.stringify(s.inspected),
          narrative: MOCK_NARRATIVE,
        },
        'The evidence explains every statement; submit the report.',
      );
    }
    const script: Array<() => ReturnType<typeof mock.wait>> = [
      () => mock.interact('case_files', 'read', { fileId: 'S1' }, "Read the judge's account."),
      () => mock.interact('archive', 'search', { term: 'watch' }, "Check the judge's timekeeping."),
      () => mock.interact('inspection_desk', 'inspect', { evidenceId: 'E2' }, 'Read the watch repair receipt.'),
      () => mock.interact('archive', 'search', { term: 'photos' }, 'Timestamped photos fix the real times.'),
      () => mock.interact('inspection_desk', 'inspect', { evidenceId: 'E3' }, 'Look closely at both photos.'),
      () => mock.interact('evidence_board', 'pin', { clueId: 'E2', note: "Judge's watch runs about 20 minutes fast: his 13:40 is really 13:20." }, 'Share the clock error.'),
      () => mock.interact('evidence_board', 'link', { a: 'E2', b: 'S1', relation: 'contradicts' }, "The receipt undermines the judge's times."),
      () => mock.interact('timeline_builder', 'place', { eventId: 'judge_returns', time: '13:20' }, "Correct the judge's time by 20 minutes."),
      () => mock.interact('timeline_builder', 'place', { eventId: 'second_photo', time: '13:30' }, 'The pie was already gone at 13:30.'),
    ];
    if (ctx.step < script.length) return script[ctx.step]!();
    return mock.wait('Waiting for the report.');
  },
});
