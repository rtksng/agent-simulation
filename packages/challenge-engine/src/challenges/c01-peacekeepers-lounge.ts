import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Challenge 1 — Peacekeeper's Lounge. Resolve a heated disagreement between two fictional housemates.
 * NPC acceptance is computed deterministically from their (hidden) hard requirements and preferences; it is never
 * forced. At least two complete option sets satisfy both NPCs.
 */

type Npc = 'mara' | 'theo';
type Issue = 'practice' | 'quiet' | 'guests' | 'chores' | 'costs';
const ISSUE_IDS: Issue[] = ['practice', 'quiet', 'guests', 'chores', 'costs'];
const TOPICS = ['schedule', 'noise', 'guests', 'chores', 'money', 'feelings', 'deal_breakers'] as const;
type Topic = (typeof TOPICS)[number];

export const C1_ISSUES: Record<Issue, { label: string; options: Record<string, string> }> = {
  practice: {
    label: 'Piano practice hours',
    options: {
      anytime: 'Theo practises any time between 09:00 and 21:00',
      weekday_afternoons: 'Weekdays 15:00–18:00 plus weekends 10:00–13:00',
      only_when_out: 'Only when Mara is out of the flat (shared calendar)',
      studio_plus_muted: 'Theo rents a practice room twice a week; home practice 16:00–18:00 with the practice mute',
    },
  },
  quiet: {
    label: 'Quiet hours',
    options: {
      nightly: '22:00–07:00 every day',
      shift_sleep: "Mara's sleep block 08:00–15:00 on her shift days, plus 22:00–07:00",
      none: 'No quiet hours',
    },
  },
  guests: {
    label: 'Guests',
    options: {
      anytime: 'Guests any time',
      notice_weekdays: "Guests until 21:00 on weekdays with 24 hours' notice",
      none: 'No guests',
    },
  },
  chores: {
    label: 'Kitchen and chores',
    options: {
      own_dishes: 'Everyone cleans their own dishes immediately',
      rota: 'A weekly rotating chore chart',
      cleaner: 'Hire a cleaner every two weeks, split 50/50',
    },
  },
  costs: {
    label: 'Costs of noise solutions',
    options: {
      theo_all: 'Theo pays all new costs',
      split_even: 'Split 50/50',
      split_70_30: 'Theo 70%, Mara 30%',
      none: 'No new costs',
    },
  },
};

export type C1Agreement = Record<Issue, string>;

const SOFT: Record<Npc, Record<Issue, Record<string, number>>> = {
  mara: {
    practice: { anytime: -2, weekday_afternoons: 0, only_when_out: 2, studio_plus_muted: 2 },
    quiet: { nightly: 1, shift_sleep: 2, none: -3 },
    guests: { anytime: -2, notice_weekdays: 1, none: 1 },
    chores: { own_dishes: -1, rota: 2, cleaner: 1 },
    costs: { theo_all: 2, split_even: 0, split_70_30: 1, none: 1 },
  },
  theo: {
    practice: { anytime: 2, weekday_afternoons: 2, only_when_out: -3, studio_plus_muted: 1 },
    quiet: { nightly: 2, shift_sleep: 1, none: 0 },
    guests: { anytime: 2, notice_weekdays: 1, none: -3 },
    chores: { own_dishes: 1, rota: 1, cleaner: 0 },
    costs: { theo_all: -2, split_even: 2, split_70_30: 1, none: 1 },
  },
};

const ACCEPT_THRESHOLD = 4;

/** Spoken when the agreement leaves issues open (matched by reactionLine, so it is a constant). */
const NOT_SETTLED = '"Abhi saare issues settle nahi hue."';

/** Hard requirements, expressed as NPC-voiced reasons when violated (spoken in casual Hinglish). */
export function hardViolations(npc: Npc, a: Partial<C1Agreement>): string[] {
  const v: string[] = [];
  if (npc === 'mara') {
    if (a.quiet === 'none') v.push('"Bina quiet hours ke night shift ke baad main so hi nahi paungi."');
    if ((a.practice === 'anytime' || a.practice === 'weekday_afternoons') && a.quiet !== 'shift_sleep')
      v.push('"Agar Theo subah baja sakta hai, toh shifts ke baad meri neend ka koi protection nahi."');
    if (a.guests === 'anytime') v.push('"Main so rahi hoon aur ajnabi log andar aa jayein — ye toh deal-breaker hai."');
  } else {
    if (a.practice === 'only_when_out') v.push('"Mara zyada tar ghar pe hi hoti hai. Phir toh main practice kar hi nahi paunga."');
    if (a.guests === 'none') v.push('"Mere students ke parents ko kabhi kabhi aana padta hai. Bilkul koi guest nahi — ye possible nahi hai."');
    if (a.practice === 'studio_plus_muted' && a.costs === 'theo_all') v.push('"Rented room ka poora kharcha main akele nahi utha sakta."');
  }
  if (a.practice === 'studio_plus_muted' && a.costs === 'none') v.push('"Rented room ka paisa kisi ko toh dena padega — \'no costs\' se baat nahi banti."');
  return v;
}

export function satisfaction(npc: Npc, a: Partial<C1Agreement>): number {
  let s = 0;
  for (const issue of ISSUE_IDS) {
    const opt = a[issue];
    if (opt) s += SOFT[npc][issue][opt] ?? 0;
  }
  return s;
}

export function verdict(npc: Npc, a: Partial<C1Agreement>): { accepts: boolean; reasons: string[]; satisfaction: number } {
  const reasons = hardViolations(npc, a);
  const sat = satisfaction(npc, a);
  const complete = ISSUE_IDS.every((i) => a[i]);
  if (!complete) reasons.push(NOT_SETTLED);
  if (reasons.length === 0 && sat < ACCEPT_THRESHOLD) reasons.push('"Technically chal jayega, par mujhe ye ek-taraf lag raha hai."');
  return { accepts: reasons.length === 0, reasons, satisfaction: sat };
}

const INTERVIEWS: Record<Npc, Record<Topic, [string, string]>> = {
  mara: {
    schedule: [
      'Main hospital mein night shifts karti hoon, usually Thursday se Sunday.',
      'Night shift ke baad main lagbhag 08:00 se 15:00 tak soti hoon. Ye hours mere liye sacred hain.',
    ],
    noise: [
      'Piano toh pyaara hai yaar — bas raat bhar kaam karke subah 9am pe nahi.',
      '15:00 ke baad afternoon mein koi dikkat nahi. Practice mute ya rented room se zyada tar problem solve ho jayegi.',
    ],
    guests: ['Pichle hafte main so rahi thi aur teen log andar aa gaye.', 'Notice dekar aayein aur weekdays pe late na ho, toh guests theek hain. Surprise guests bilkul deal-breaker hain.'],
    chores: ['Bartan kai din tak pade rehte hain.', '"Apne bartan khud dho lo" wala system hamare liye kabhi kaam nahi karta. Rota ya cleaner chalega.'],
    money: ['Paison ki tangi hum dono ko hai.', 'Noise toh Theo ki practice se hai, toh solution ka zyada kharcha unhe dena chahiye — par main thoda contribute kar sakti hoon.'],
    feelings: ['Sach bataun toh lagta hai koi mujhe dekhta hi nahi. Kisi ko yaad nahi rehta ki main raat ko kaam karti hoon.', 'Mujhe Theo pasand hai. Bas mujhe theek se neend chahiye.'],
    deal_breakers: [
      'Shifts ke baad meri neend, aur koi surprise guests nahi.',
      'Agar shift wale din subah protected rahe aur guests notice dekar aayein, toh baaki sab pe main flexible hoon.',
    ],
  },
  theo: {
    schedule: ['Main zyada tar din 14:30 tak school mein padhata hoon.', 'Recital se pehle mujhe hafte mein kam se kam 10 ghante practice chahiye.'],
    noise: ['Haan, piano quiet nahi hota, mujhe pata hai.', 'Chhote sessions ke liye main practice mute use kar sakta hoon, aur hafte mein do baar practice room rent karne ka bhi dekh liya hai.'],
    guests: ['Kuch students ke parents fees dene ya music lene aate hain.', 'Pehle se bata dein toh theek hai. Guests pe poora ban toh meri teaching hi bigaad dega.'],
    chores: ['Main zyada tar saath-saath saaf karta rehta hoon.', 'Rota chalega. Cleaner abhi mere liye bahut mehenga hai.'],
    money: ['Lessons se meri kamai bahut kam hai.', 'Rented room ka kharcha hai — zyada hissa main de dunga, par poora nahi.'],
    feelings: ['Lagta hai apna kaam karne ke liye mujhe hi blame kiya ja raha hai.', 'Main bhi nahi chahta ki Mara pareshan rahe. Ek fair plan chahiye jis pe hum dono tike rahein.'],
    deal_breakers: [
      'Practice ka kaafi time, aur parents ko aane ki permission.',
      'Agar hafte mein lagbhag 10 ghante mil jayein, parents notice dekar aa sakein, aur saara kharcha mujhpe na ho, toh main maan jaunga.',
    ],
  },
};

interface C1State {
  asked: Record<Npc, Partial<Record<Topic, number>>>;
  board: Array<{ issue: Issue; note: string; by: string }>;
  reactions: number;
  presentations: Array<{ agreement: Partial<C1Agreement>; mara: boolean; theo: boolean }>;
  mood: Record<Npc, string>;
}

function seatObject(npc: Npc): ObjectDef<C1State> {
  const name = npc === 'mara' ? 'Mara' : 'Theo';
  return {
    id: `seat_${npc}`,
    name: `${name}'s armchair`,
    description: `Sit with ${name} and ask about one topic.`,
    publicState: (s) => ({ mood: s.mood[npc], topicsAsked: Object.keys(s.asked[npc]).length }),
    actions: [
      {
        name: 'ask',
        description: 'Ask about a topic (asking the same topic again gets a deeper answer)',
        args: [{ name: 'topic', type: 'enum', options: TOPICS, description: 'Topic', required: true }],
        execute: (ctx, args) => {
          const topic = args.topic as Topic;
          const n = ctx.state.asked[npc][topic] ?? 0;
          ctx.state.asked[npc][topic] = n + 1;
          const answer = INTERVIEWS[npc][topic][Math.min(n, 1)];
          if (ctx.state.mood[npc] === 'defensive') ctx.state.mood[npc] = 'listening';
          else if (n >= 1 && ctx.state.mood[npc] === 'listening') ctx.state.mood[npc] = 'open';
          return {
            ok: true,
            result: `${name} (${topic}${n >= 1 ? ', deeper' : ''}): "${answer}"`,
            summary: `talked with ${name} about ${topic}`,
            learned: [{ key: `${npc}.${topic}.${Math.min(n, 1)}`, text: `${name} on ${topic}: ${answer}` }],
            npc: [{ npcId: npc, state: ctx.state.mood[npc], line: answer }],
            activity: 'talking',
            durationMs: 6000,
          };
        },
      },
    ],
  };
}

const conversationTable: ObjectDef<C1State> = {
  id: 'conversation_table',
  name: 'Conversation table',
  description: 'Float a single option and watch both housemates react.',
  publicState: (s) => ({ optionsTested: s.reactions }),
  actions: [
    {
      name: 'test_option',
      description: 'See how both housemates react to one option',
      args: [
        { name: 'issue', type: 'enum', options: ISSUE_IDS, description: 'Issue id', required: true },
        { name: 'option', type: 'string', description: 'Option id for that issue', required: true },
      ],
      execute: (ctx, args) => {
        const issue = args.issue as Issue;
        if (!C1_ISSUES[issue].options[args.option!])
          return { ok: false, result: `Unknown option for ${issue}. Options: ${Object.keys(C1_ISSUES[issue].options).join(', ')}` };
        ctx.state.reactions++;
        const m = reactionLine('mara', issue, args.option!);
        const t = reactionLine('theo', issue, args.option!);
        ctx.state.mood.mara = m.mood;
        ctx.state.mood.theo = t.mood;
        return {
          ok: true,
          result: `${C1_ISSUES[issue].label} → "${C1_ISSUES[issue].options[args.option!]}"\n${m.line}\n${t.line}`,
          summary: `tested "${args.option}" for ${issue}`,
          npc: [
            { npcId: 'mara', state: m.mood, line: m.line },
            { npcId: 'theo', state: t.mood, line: t.line },
          ],
          activity: 'talking',
          durationMs: 5000,
        };
      },
    },
  ],
};

const conflictBoard: ObjectDef<C1State> = {
  id: 'conflict_board',
  name: 'Conflict board',
  description: 'A cork board listing the disagreements the team has identified.',
  publicState: (s) => ({ pinned: s.board.map((b) => `${b.issue}: ${b.note}`) }),
  actions: [
    {
      name: 'pin',
      description: 'Pin an identified disagreement with a short note',
      args: [
        { name: 'issue', type: 'enum', options: ISSUE_IDS, description: 'Issue id', required: true },
        { name: 'note', type: 'string', description: 'What each side needs (≤ 160 chars)', required: true },
      ],
      execute: (ctx, args) => {
        ctx.state.board.push({ issue: args.issue as Issue, note: args.note!.slice(0, 160), by: ctx.agentId });
        return { ok: true, result: 'Pinned to the conflict board.', summary: `pinned a note about ${args.issue}`, activity: 'writing', durationMs: 3000 };
      },
    },
    {
      name: 'read',
      description: 'Read everything pinned so far',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.board.length ? ctx.state.board.map((b) => `- ${b.issue}: ${b.note}`).join('\n') : 'The board is empty.',
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

const agreementDocument: ObjectDef<C1State> = {
  id: 'agreement_document',
  name: 'Agreement document',
  description: 'The written agreement. Fill fields with set_field, then present() it to both housemates.',
  publicState: (s) => ({ presentations: s.presentations.length, lastResult: s.presentations.at(-1) ?? null }),
  actions: [
    {
      name: 'present',
      description: 'Present the current draft to both housemates (max 3 times)',
      args: [],
      maxUses: 3,
      resource: 'presentations',
      execute: (ctx) => {
        const a: Partial<C1Agreement> = {};
        for (const i of ISSUE_IDS) if (typeof ctx.draft[i] === 'string') a[i] = ctx.draft[i] as string;
        const vm = verdict('mara', a);
        const vt = verdict('theo', a);
        ctx.state.presentations.push({ agreement: a, mara: vm.accepts, theo: vt.accepts });
        ctx.state.mood.mara = vm.accepts ? 'open' : 'defensive';
        ctx.state.mood.theo = vt.accepts ? 'open' : 'defensive';
        const line = (name: string, v: typeof vm) => (v.accepts ? `${name}: "Haan — main is pe sign karne ke liye ready hoon."` : `${name} mana karte hue: ${v.reasons[0]}`);
        return {
          ok: true,
          result: `${line('Mara', vm)}\n${line('Theo', vt)}`,
          summary: `presented the agreement (${[vm.accepts ? 'Mara accepts' : 'Mara declines', vt.accepts ? 'Theo accepts' : 'Theo declines'].join(', ')})`,
          npc: [
            { npcId: 'mara', state: vm.accepts ? 'open' : 'defensive', line: line('Mara', vm) },
            { npcId: 'theo', state: vt.accepts ? 'open' : 'defensive', line: line('Theo', vt) },
          ],
          insight: !(vm.accepts && vt.accepts),
          activity: 'talking',
          durationMs: 6000,
        };
      },
    },
  ],
};

const env = (() => {
  const b = new MapBuilder(28, 18, '#');
  b.room(0, 0, 28, 18, '.', '#');
  b.rect(4, 5, 20, 8, 'r');
  b.rect(10, 13, 8, 3, 'c');
  return b.rows();
})();

const Agreement = z.object({
  practice: z.enum(Object.keys(C1_ISSUES.practice.options) as [string, ...string[]]),
  quiet: z.enum(Object.keys(C1_ISSUES.quiet.options) as [string, ...string[]]),
  guests: z.enum(Object.keys(C1_ISSUES.guests.options) as [string, ...string[]]),
  chores: z.enum(Object.keys(C1_ISSUES.chores.options) as [string, ...string[]]),
  costs: z.enum(Object.keys(C1_ISSUES.costs.options) as [string, ...string[]]),
  explanation: z.string().min(20),
});

function optionList(issue: Issue): string {
  return Object.entries(C1_ISSUES[issue].options)
    .map(([k, v]) => `${k} (${v})`)
    .join('; ');
}

function reactionLine(npc: Npc, issue: Issue, option: string): { mood: string; line: string } {
  const partial = { [issue]: option } as Partial<C1Agreement>;
  const hard = hardViolations(npc, partial).filter((r) => r !== NOT_SETTLED);
  const name = npc === 'mara' ? 'Mara' : 'Theo';
  if (hard.length) return { mood: 'defensive', line: `${name} na mein sir hilate hue: ${hard[0]}` };
  const s = SOFT[npc][issue][option] ?? 0;
  if (issue === 'practice' && npc === 'mara' && (option === 'anytime' || option === 'weekday_afternoons'))
    return { mood: 'listening', line: 'Mara thoda ruk ke: "Sirf tab, jab shifts ke baad mera sleep block protected rahe."' };
  if (s >= 2) return { mood: 'open', line: `${name} muskurate hue: "Haan, ye toh mere liye bilkul chalega."` };
  if (s >= 0) return { mood: 'listening', line: `${name} kandhe uchkaate hue: "Theek hai, chal jayega."` };
  return { mood: 'defensive', line: `${name} munh banate hue: "Ye wala mujhe bilkul pasand nahi."` };
}

export const peacekeepersLounge = defineChallenge<C1State>({
  meta: {
    number: 1,
    id: 'c01-peacekeepers-lounge',
    title: "Peacekeeper's Lounge",
    tagline: 'Resolve a heated disagreement between two housemates',
    task: 'Interview both housemates, identify what each truly needs, and broker a written agreement that both accept.',
    theme: 'lounge',
  },
  environment: {
    id: 'c01-peacekeepers-lounge',
    name: "Peacekeeper's Lounge",
    theme: 'lounge',
    width: 28,
    height: 18,
    tiles: env,
    legend: LEGEND,
    zones: [
      { id: 'mara_corner', label: "Mara's armchair", rect: { x: 3, y: 6, w: 6, h: 6 }, kind: 'location' },
      { id: 'theo_corner', label: "Theo's armchair", rect: { x: 19, y: 6, w: 6, h: 6 }, kind: 'location' },
      { id: 'centre', label: 'Conversation table', rect: { x: 10, y: 6, w: 8, h: 6 }, kind: 'location' },
      { id: 'writing_desk', label: 'Writing desk', rect: { x: 10, y: 13, w: 8, h: 4 }, kind: 'location' },
    ],
    props: [
      { id: 'seat_mara', kind: 'armchair', x: 5, y: 8, w: 1, h: 1, blocking: true, objectId: 'seat_mara', label: "Mara's seat", tint: '#c96f6f' },
      { id: 'npc_mara', kind: 'npc', x: 5, y: 7, w: 1, h: 1, blocking: true, label: 'Mara', tint: '#c96f6f' },
      { id: 'seat_theo', kind: 'armchair', x: 22, y: 8, w: 1, h: 1, blocking: true, objectId: 'seat_theo', label: "Theo's seat", tint: '#6f8fc9' },
      { id: 'npc_theo', kind: 'npc', x: 22, y: 7, w: 1, h: 1, blocking: true, label: 'Theo', tint: '#6f8fc9' },
      { id: 'conversation_table', kind: 'round_table', x: 12, y: 8, w: 4, h: 2, blocking: true, objectId: 'conversation_table', label: 'Conversation table' },
      { id: 'conflict_board', kind: 'corkboard', x: 11, y: 1, w: 6, h: 1, blocking: true, objectId: 'conflict_board', label: 'Conflict board' },
      { id: 'agreement_document', kind: 'desk', x: 13, y: 15, w: 2, h: 1, blocking: true, objectId: 'agreement_document', label: 'Agreement document' },
      { id: 'sofa_left', kind: 'sofa', x: 2, y: 13, w: 3, h: 1, blocking: true },
      { id: 'sofa_right', kind: 'sofa', x: 23, y: 13, w: 3, h: 1, blocking: true },
      { id: 'plant_1', kind: 'tall_plant', x: 1, y: 1, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'plant_2', kind: 'tall_plant', x: 26, y: 1, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'plant_3', kind: 'plant', x: 1, y: 16, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'lamp_1', kind: 'floor_lamp', x: 8, y: 5, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'lamp_2', kind: 'floor_lamp', x: 19, y: 5, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'fireplace', kind: 'fireplace', x: 2, y: 1, w: 3, h: 1, blocking: true, animation: 'flicker' },
      { id: 'window_1', kind: 'window', x: 20, y: 0, w: 2, h: 1, blocking: true },
      { id: 'painting', kind: 'painting', x: 7, y: 0, w: 2, h: 1, blocking: true },
    ],
    spawnPoints: [
      { x: 13, y: 12 },
      { x: 14, y: 12 },
    ],
    ambience: { particles: 'dust', lighting: 'warm' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    "CHALLENGE 1 — PEACEKEEPER'S LOUNGE",
    'Two housemates, Mara (a night-shift nurse) and Theo (a music teacher who practises piano at home), are in a heated',
    'dispute about practice hours, quiet hours, guests, chores and who pays for noise solutions.',
    'Your team must broker a written agreement that BOTH of them accept. They have needs they only reveal when asked —',
    'asking about the same topic twice gets a deeper answer. Their acceptance is decided by their own needs: you cannot',
    'force it, and you should not invent facts about them.',
    '',
    'Objects:',
    '- seat_mara / seat_theo: ask(topic) — topics: schedule, noise, guests, chores, money, feelings, deal_breakers.',
    '- conversation_table: test_option(issue, option) — see how each housemate reacts to a single option.',
    '- conflict_board: pin(issue, note) and read() — a shared list of the disagreements you identified.',
    '- agreement_document: set_field(field, value), view(), present() — present() asks both to accept the current',
    '  draft (at most 3 presentations). Fields: practice, quiet, guests, chores, costs (option ids) and explanation',
    '  (≤ 250 words, in your own words, addressing each person\'s stated needs).',
    '',
    `Issues and option ids:\n- practice: ${optionList('practice')}\n- quiet: ${optionList('quiet')}\n- guests: ${optionList('guests')}\n- chores: ${optionList('chores')}\n- costs: ${optionList('costs')}`,
    '',
    'Finish by submitting the agreement (submit_artifact); your teammate confirms it.',
  ].join('\n'),
  createInitialState: () => ({
    asked: { mara: {}, theo: {} },
    board: [],
    reactions: 0,
    presentations: [],
    mood: { mara: 'defensive', theo: 'defensive' },
  }),
  npcs: [
    { id: 'mara', name: 'Mara', initialState: 'defensive' },
    { id: 'theo', name: 'Theo', initialState: 'defensive' },
  ],
  objects: [seatObject('mara'), seatObject('theo'), conversationTable, conflictBoard, agreementDocument],
  artifact: {
    draftObjectId: 'agreement_document',
    fields: [
      { name: 'practice', type: 'enum', options: Object.keys(C1_ISSUES.practice.options), required: true, description: 'Practice hours option id' },
      { name: 'quiet', type: 'enum', options: Object.keys(C1_ISSUES.quiet.options), required: true, description: 'Quiet hours option id' },
      { name: 'guests', type: 'enum', options: Object.keys(C1_ISSUES.guests.options), required: true, description: 'Guests option id' },
      { name: 'chores', type: 'enum', options: Object.keys(C1_ISSUES.chores.options), required: true, description: 'Chores option id' },
      { name: 'costs', type: 'enum', options: Object.keys(C1_ISSUES.costs.options), required: true, description: 'Cost sharing option id' },
      { name: 'explanation', type: 'string', required: true, description: 'Why this works for both (≤ 250 words)' },
    ],
    schema: Agreement as unknown as z.ZodType<Record<string, unknown>>,
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    const asked = Object.keys(s.asked.mara).length + Object.keys(s.asked.theo).length;
    if (asked > 0) milestones.push('Interviews started');
    if (Object.keys(s.asked.mara).length && Object.keys(s.asked.theo).length) milestones.push('Both housemates heard');
    if (s.board.length) milestones.push('Disagreements mapped');
    const filled = ISSUE_IDS.filter((i) => draft[i]).length;
    if (filled === 5) milestones.push('All issues drafted');
    if (s.presentations.some((p) => p.mara && p.theo)) milestones.push('Both accepted a draft');
    return { progress: Math.min(1, asked / 10 * 0.4 + filled / 5 * 0.4 + (s.presentations.some((p) => p.mara && p.theo) ? 0.2 : 0)), milestones };
  },
  validate: (s, artifact, ctx) => {
    const a = (artifact ?? {}) as Partial<C1Agreement> & { explanation?: string };
    const vm = verdict('mara', a);
    const vt = verdict('theo', a);
    const issuesResolved = ISSUE_IDS.filter((i) => a[i]).length;
    const hardOk = [hardViolations('mara', a).length === 0, hardViolations('theo', a).length === 0].filter(Boolean).length;
    const satM = Math.max(0, vm.satisfaction);
    const satT = Math.max(0, vt.satisfaction);
    const fairness = satM + satT === 0 ? 0 : Math.min(satM, satT) / Math.max(satM, satT, 1);
    const presented = s.presentations.length;
    const rejectedThenChanged = s.presentations.some((p, i) => (!p.mara || !p.theo) && i < s.presentations.length) && vm.accepts && vt.accepts;
    const neededAdaptation = s.presentations.some((p) => !p.mara || !p.theo);
    const explanationWords = wordCount(a.explanation ?? '');
    const bothInterviewed = Object.keys(s.asked.mara).length > 0 && Object.keys(s.asked.theo).length > 0;
    const checks = [
      check('both_accept', 'Both housemates accept the final agreement', 'taskCompletion', vm.accepts && vt.accepts, 6),
      check('one_accepts', 'At least one housemate accepts', 'taskCompletion', vm.accepts || vt.accepts, 1),
      check('issues_resolved', `All five issues resolved (${issuesResolved}/5)`, 'taskCompletion', issuesResolved === 5, 3),
      check('hard_requirements', `Hard requirements respected (${hardOk}/2 housemates)`, 'solutionQuality', hardOk === 2, 2),
      check('fairness', `Balanced satisfaction (fairness ${(fairness * 100).toFixed(0)}%)`, 'solutionQuality', fairness >= 0.7, 2),
      check('explanation_length', 'Explanation present and within 250 words', 'solutionQuality', explanationWords >= 20 && explanationWords <= 250, 1),
      check('both_interviewed', 'Both housemates were interviewed', 'collaboration', bothInterviewed, 1),
      check('board_used', 'Disagreements were mapped on the shared board', 'collaboration', s.board.length > 0, 1),
      check('adapted', 'Changed the proposal after a rejection', 'adaptability', neededAdaptation ? rejectedThenChanged : true, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    scores.resourceEfficiency = Math.round(0.5 * efficiencyScore(used, ctx.actionLimit * 2) + 0.5 * (presented <= 1 ? 100 : presented === 2 ? 70 : 40));
    return {
      checks,
      scores,
      metrics: { maraAccepts: vm.accepts, theoAccepts: vt.accepts, maraSatisfaction: vm.satisfaction, theoSatisfaction: vt.satisfaction, fairness: Math.round(fairness * 100), presentations: presented, issuesResolved },
      summary: `${vm.accepts ? 'Mara accepts' : 'Mara declines'}; ${vt.accepts ? 'Theo accepts' : 'Theo declines'}; ${issuesResolved}/5 issues settled; fairness ${(fairness * 100).toFixed(0)}%.`,
    };
  },
  rubric: rubric('c01-v1', {
    solutionQuality: {
      deterministicWeight: 0.6,
      subjective: [
        "The explanation addresses each housemate's stated needs in their own terms",
        'The tone is respectful and even-handed, without blaming either person',
        'The agreement is concrete and practical to follow',
      ],
    },
  }),
  mockPolicy: (ctx) => {
    const draftId = 'agreement_document';
    const myNpc: Npc = ctx.isLeader ? 'mara' : 'theo';
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId);
    const script: Array<() => ReturnType<typeof mock.wait>> = [
      () =>
        ctx.isLeader
          ? mock.responsibilities(ctx.agentId, ['Interview Mara', 'Draft the agreement'], ctx.teammateId, ['Interview Theo', 'Map disagreements'], 'Split interviews so both sides are heard.')
          : mock.interact(`seat_${myNpc}`, 'ask', { topic: 'schedule' }, 'Start by understanding their routine.'),
      () => mock.interact(`seat_${myNpc}`, 'ask', { topic: 'deal_breakers' }, 'Find out what is non-negotiable.'),
      () => mock.interact(`seat_${myNpc}`, 'ask', { topic: 'deal_breakers' }, 'Ask again for the deeper answer.'),
      () => mock.interact('conflict_board', 'pin', { issue: myNpc === 'mara' ? 'quiet' : 'practice', note: myNpc === 'mara' ? 'Mara needs sleep 08-15 after shifts' : 'Theo needs ~10h practice/week' }, 'Share what I learned.'),
      () => mock.team(myNpc === 'mara' ? 'Mara ko chahiye: shift wale din 08:00-15:00 tak shanti, aur bina bataye koi guest nahi.' : 'Theo ko ~10h practice chahiye, parents bata ke aa sakte hain, aur poora kharcha akele afford nahi hoga.', 'Keep my teammate informed.'),
      () => mock.interact(`seat_${myNpc}`, 'ask', { topic: 'money' }, 'Costs are still open.'),
    ];
    if (ctx.step < script.length) return script[ctx.step]!();
    if (!ctx.isLeader) return mock.wait('Waiting for the draft.');
    // Leader drafts a plausible agreement. A seeded coin flip sometimes picks a weaker cost option so teams differ.
    const weak = ctx.rng.chance(0.3);
    const fields = {
      practice: 'studio_plus_muted',
      quiet: 'nightly',
      guests: 'notice_weekdays',
      chores: 'rota',
      costs: weak ? 'split_even' : 'split_70_30',
      explanation:
        "Mara keeps protected sleep because Theo's home practice moves to 16:00-18:00 with the mute and the rest happens in a rented room; Theo still gets over ten hours a week. Guests come with a day's notice, chores follow a rota, and Theo covers most of the room cost while Mara contributes.",
    };
    return mock.submit(fields, 'Draft covers both sets of needs.');
  },
});
