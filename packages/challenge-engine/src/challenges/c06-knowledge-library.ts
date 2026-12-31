import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, keywordCoverage, mock, normalizeText, parseJsonArray, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';
import {
  C6_BOOK_IDS,
  C6_BOOKS,
  C6_CONCEPTS,
  C6_MISCONCEPTIONS,
  C6_NEGATION_PHRASES,
  C6_NEGATION_WORDS,
  C6_QUESTIONS,
  C6_SHELVES,
  type C6BookId,
  type C6Question,
  type C6ShelfId,
} from './c06-knowledge-library.data';

/**
 * Challenge 6 — Knowledge Library. Learn the fictional ecology of Lumenmoss from six short books and teach it.
 * Reading a book puts its text only into the reader's private notes; the whiteboard is shared. Answers are checked
 * deterministically against verified answers (normalized term match / numeric tolerance), key concepts by coverage,
 * and statements matching the listed misconceptions are penalized (negation-aware clause matching).
 */

export interface C6Answer {
  questionId: string;
  answer: string;
  explanation: string;
}

interface C6State {
  reads: Array<{ by: string; book: C6BookId }>;
  privateNotes: Record<string, number>;
  whiteboard: Array<{ by: string; text: string; history: string[] }>;
  lessons: Array<{ by: string; correct: number; misconceptions: string[] }>;
  questionsViewedBy: string[];
}

const SHELF_IDS = Object.keys(C6_SHELVES) as C6ShelfId[];
const SHELF_OF = Object.fromEntries(SHELF_IDS.flatMap((s) => C6_SHELVES[s].books.map((b) => [b, s]))) as Record<C6BookId, C6ShelfId>;
const MAX_LESSONS = 2;

// ───────────────────────── Deterministic grading ─────────────────────────

function normalizeQuestionId(v: unknown): string | null {
  if (typeof v === 'number' && Number.isInteger(v)) return `q${v}`;
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  const m = t.match(/^(?:q|question)?\s*(\d+)$/);
  return m ? `q${m[1]}` : t || null;
}

/** Parse the answers field ([{questionId, answer, explanation}]) leniently; numbers are accepted as answers. */
export function parseAnswers(value: unknown): C6Answer[] {
  return parseJsonArray<unknown>(value).flatMap((v) => {
    if (!v || typeof v !== 'object') return [];
    const o = v as Record<string, unknown>;
    const questionId = normalizeQuestionId(o.questionId ?? o.id);
    if (!questionId) return [];
    const answer = typeof o.answer === 'string' ? o.answer : typeof o.answer === 'number' ? String(o.answer) : '';
    const explanation = typeof o.explanation === 'string' ? o.explanation : '';
    return [{ questionId, answer, explanation }];
  });
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
};

function numbersIn(text: string): number[] {
  const re = /\d+(?:\.\d+)?|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty)\b/gi;
  return [...text.matchAll(re)].map((m) => NUMBER_WORDS[m[0].toLowerCase()] ?? Number(m[0]));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termCache = new Map<string, RegExp>();
/** Whole word/phrase match; a trailing * makes the term a prefix. */
function hasTerm(text: string, term: string): boolean {
  let re = termCache.get(term);
  if (!re) {
    const prefix = term.endsWith('*');
    re = new RegExp(`(?:^|[^a-z0-9])${escapeRe(prefix ? term.slice(0, -1) : term)}${prefix ? '' : '(?![a-z0-9])'}`);
    termCache.set(term, re);
  }
  return re.test(text);
}

/** Deterministic answer check: numeric tolerance (no trap values, no shotgun lists) or first-mentioned option. */
export function gradeAnswer(q: C6Question, answer: string): boolean {
  const m = q.match;
  if (m.kind === 'number') {
    const nums = numbersIn(answer);
    if (nums.length === 0 || new Set(nums).size > 3) return false;
    if (nums.some((n) => (m.traps ?? []).some((t) => Math.abs(n - t) < 1e-9))) return false;
    return nums.some((n) => Math.abs(n - m.value) <= m.tolerance + 1e-9);
  }
  const text = normalizeText(answer);
  let best = -1;
  let bestPos = Infinity;
  m.options.forEach((terms, i) => {
    for (const t of terms) {
      const hit = new RegExp(`(?:^|[^a-z0-9])${escapeRe(normalizeText(t))}(?![a-z])`).exec(text);
      if (hit && hit.index < bestPos) {
        bestPos = hit.index;
        best = i;
      }
    }
  });
  return best === m.correct;
}

function clausesOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .split(/(?<!\d)\.(?!\d)|[;:!?\n,()[\]"]|\s[-–—]\s|\b(?:but|while|whereas|however|although|though)\b/)
    .map((c) => ` ${c.replace(/[^a-z0-9%.'\s-]/g, ' ').replace(/\s+/g, ' ').trim()} `)
    .filter((c) => c.trim().length > 0);
}

function negated(clause: string): boolean {
  return C6_NEGATION_WORDS.some((w) => clause.includes(` ${w} `)) || C6_NEGATION_PHRASES.some((p) => clause.includes(p));
}

/** Ids of the listed misconceptions asserted somewhere in the text (negated or corrective clauses are ignored). */
export function findMisconceptions(text: string): string[] {
  const found = new Set<string>();
  for (const clause of clausesOf(text)) {
    if (negated(clause)) continue;
    for (const m of C6_MISCONCEPTIONS) {
      if (found.has(m.id) || m.unless?.some((u) => hasTerm(clause, u))) continue;
      if (m.all.every((group) => group.some((t) => hasTerm(clause, t)))) found.add(m.id);
    }
  }
  return C6_MISCONCEPTIONS.filter((m) => found.has(m.id)).map((m) => m.id);
}

function answerFor(answers: readonly C6Answer[], qid: string): C6Answer | undefined {
  return answers.find((a) => a.questionId === qid);
}

function gradeAll(answers: readonly C6Answer[]): Record<string, boolean> {
  return Object.fromEntries(C6_QUESTIONS.map((q) => [q.id, gradeAnswer(q, answerFor(answers, q.id)?.answer ?? '')]));
}

function lessonText(summary: string, answers: readonly C6Answer[], concepts: readonly string[]): string {
  return [summary, ...answers.map((a) => `${a.answer}. ${a.explanation}`), ...concepts].join('\n');
}

function stringsOf(value: unknown): string[] {
  return parseJsonArray<unknown>(value).filter((v): v is string => typeof v === 'string');
}

// ───────────────────────── Objects ─────────────────────────

function shelfObject(id: C6ShelfId): ObjectDef<C6State> {
  const shelf = C6_SHELVES[id];
  const books: readonly C6BookId[] = shelf.books;
  return {
    id,
    name: shelf.name,
    description: `A gallery bookshelf holding ${books.map((b) => `${b} ("${C6_BOOKS[b].title}")`).join(' and ')}.`,
    publicState: (s) => ({ books: books.map((b) => `${b}: ${C6_BOOKS[b].title}`), timesRead: s.reads.filter((r) => books.includes(r.book)).length }),
    actions: [
      {
        name: 'read',
        description: 'Read one book from this shelf (its text goes only into your private notes)',
        args: [{ name: 'bookId', type: 'enum', options: books, description: 'Book id on this shelf', required: true }],
        execute: (ctx, args) => {
          const bookId = args.bookId as C6BookId;
          const book = C6_BOOKS[bookId];
          const again = ctx.state.reads.some((r) => r.by === ctx.agentId && r.book === bookId);
          ctx.state.reads.push({ by: ctx.agentId, book: bookId });
          return {
            ok: true,
            result: `${again ? '(You have read this book before.)\n' : ''}"${book.title}"\n\n${book.text}`,
            summary: `read "${book.title}"`,
            learned: [{ key: `book.${bookId}`, text: `"${book.title}": ${book.text}` }],
            activity: 'reading',
            durationMs: 7000,
          };
        },
      },
    ],
  };
}

const studyDesk: ObjectDef<C6State> = {
  id: 'study_desk',
  name: 'Study desk',
  description: 'A quiet desk for writing private study notes.',
  publicState: (s) => ({ notesTaken: Object.values(s.privateNotes).reduce((a, b) => a + b, 0) }),
  actions: [
    {
      name: 'take_note',
      description: 'Write a private study note (≤ 300 characters) into your own notes',
      args: [{ name: 'text', type: 'string', description: 'The note', required: true }],
      execute: (ctx, args) => {
        const n = (ctx.state.privateNotes[ctx.agentId] ?? 0) + 1;
        ctx.state.privateNotes[ctx.agentId] = n;
        return {
          ok: true,
          result: `Noted privately (note ${n}).`,
          summary: 'wrote a private study note',
          learned: [{ key: `study_note.${n}`, text: (args.text ?? '').trim().slice(0, 300) }],
          activity: 'writing',
          durationMs: 3000,
        };
      },
    },
  ],
};

const whiteboard: ObjectDef<C6State> = {
  id: 'whiteboard',
  name: 'Whiteboard',
  description: 'A shared whiteboard both teammates can read and correct.',
  publicState: (s) => ({ lines: s.whiteboard.map((l, i) => `${i + 1}. ${l.text}`) }),
  actions: [
    {
      name: 'write',
      description: 'Add a line (≤ 200 characters)',
      args: [{ name: 'text', type: 'string', description: 'Text to add', required: true }],
      precondition: (ctx) => (ctx.state.whiteboard.length >= 20 ? 'The whiteboard is full — correct an existing line instead.' : null),
      execute: (ctx, args) => {
        const text = (args.text ?? '').trim().slice(0, 200);
        ctx.state.whiteboard.push({ by: ctx.agentId, text, history: [text] });
        return { ok: true, result: `Added line ${ctx.state.whiteboard.length} to the whiteboard.`, summary: 'wrote on the whiteboard', activity: 'writing', durationMs: 3000 };
      },
    },
    {
      name: 'correct',
      description: 'Replace one line with a corrected version',
      args: [
        { name: 'line', type: 'number', description: 'Line number (1 = first line)', required: true },
        { name: 'text', type: 'string', description: 'Corrected text (≤ 200 characters)', required: true },
      ],
      precondition: (ctx, args) => {
        const n = Number(args.line);
        return Number.isInteger(n) && n >= 1 && n <= ctx.state.whiteboard.length ? null : `There is no line ${args.line} on the whiteboard (it has ${ctx.state.whiteboard.length}).`;
      },
      execute: (ctx, args) => {
        const entry = ctx.state.whiteboard[Number(args.line) - 1]!;
        const text = (args.text ?? '').trim().slice(0, 200);
        entry.text = text;
        entry.history.push(text);
        return { ok: true, result: `Line ${args.line} corrected.`, summary: `corrected whiteboard line ${args.line}`, activity: 'writing', durationMs: 3000 };
      },
    },
    {
      name: 'read',
      description: 'Read the whole whiteboard',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.whiteboard.length ? ctx.state.whiteboard.map((l, i) => `${i + 1}. ${l.text}`).join('\n') : 'The whiteboard is empty.',
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

/**
 * Everything the audience says after a lesson: speech bubbles and teaching feedback, in casual Hinglish (Roman
 * script). Facts are inserted unchanged (numbers, question ids, names, terms); no logic matches on this text.
 */
export const C6_AUDIENCE = {
  convinced: 'Achha, ab samajh aa gaya!',
  confused: 'Hmm, maine jo padha tha, usse yeh match nahi karta…',
  taught: (correct: number) => `Aapne lesson draft se padhaya. Audience ko 6 mein se ${correct} answers convincing lage.`,
  puzzled: (questionIds: readonly string[]) => `${questionIds.join(', ')} pe logon ke chehre confused dikhe.`,
  objection: (topic: string) => `Audience mein se kisi ne, jisne books padhi hain, objection kiya: "Aapne ${topic} ke baare mein jo kaha, woh books se match nahi karta."`,
  applause: 'Audience ne taaliyan bajayi — har answer books se match karta hai!',
  someClaim: 'ek baat',
} as const;

const teachingPodium: ObjectDef<C6State> = {
  id: 'teaching_podium',
  name: 'Teaching podium',
  description: 'Holds the shared lesson draft (set_field / view). A small audience waits with six questions.',
  publicState: (s) => ({
    lessonsGiven: s.lessons.length,
    lastLesson: s.lessons.length ? `${s.lessons[s.lessons.length - 1]!.correct}/6 answers convincing` : null,
  }),
  actions: [
    {
      name: 'view_questions',
      description: 'Read the six audience questions',
      args: [],
      execute: (ctx) => {
        if (!ctx.state.questionsViewedBy.includes(ctx.agentId)) ctx.state.questionsViewedBy.push(ctx.agentId);
        const text = C6_QUESTIONS.map((q) => `${q.id}: ${q.text}`).join('\n');
        return { ok: true, result: `Audience questions:\n${text}`, summary: 'read the audience questions', learned: [{ key: 'questions', text }], activity: 'reading', durationMs: 3000 };
      },
    },
    {
      name: 'teach',
      description: 'Teach the current lesson draft to the audience and watch their reaction (max 2 lessons)',
      args: [],
      maxUses: MAX_LESSONS,
      resource: 'lessons',
      precondition: (ctx) => (parseAnswers(ctx.draft.answers).length ? null : 'Write your answers into the lesson draft first (set_field answers on teaching_podium).'),
      execute: (ctx) => {
        const answers = parseAnswers(ctx.draft.answers);
        const summary = typeof ctx.draft.summary === 'string' ? ctx.draft.summary : '';
        const graded = gradeAll(answers);
        const correct = Object.values(graded).filter(Boolean).length;
        const puzzled = C6_QUESTIONS.filter((q) => !graded[q.id]).map((q) => q.id);
        const misconceptions = findMisconceptions(lessonText(summary, answers, stringsOf(ctx.draft.keyConcepts)));
        ctx.state.lessons.push({ by: ctx.agentId, correct, misconceptions });
        const lines = [C6_AUDIENCE.taught(correct)];
        if (puzzled.length) lines.push(C6_AUDIENCE.puzzled(puzzled));
        if (misconceptions.length) {
          const topic = C6_MISCONCEPTIONS.find((m) => m.id === misconceptions[0])?.topic ?? C6_AUDIENCE.someClaim;
          lines.push(C6_AUDIENCE.objection(topic));
        }
        if (!puzzled.length && !misconceptions.length) lines.push(C6_AUDIENCE.applause);
        const mood = correct >= 5 && !misconceptions.length ? 'engaged' : correct >= 3 ? 'curious' : 'confused';
        return {
          ok: true,
          result: lines.join(' '),
          summary: `taught the lesson (${correct}/6 answers convincing)`,
          npc: [{ npcId: 'audience', state: mood, line: puzzled.length ? C6_AUDIENCE.confused : C6_AUDIENCE.convinced }],
          insight: puzzled.length > 0 || misconceptions.length > 0,
          activity: 'talking',
          durationMs: 7000,
        };
      },
    },
  ],
};

// ───────────────────────── Environment ─────────────────────────

const W = 30;
const H = 18;

const tiles = (() => {
  const b = new MapBuilder(W, H, '#');
  b.room(0, 0, W, H, '.', '#'); // walnut floorboards
  b.rect(1, 1, 28, 4, 'c'); // upper gallery (carpeted mezzanine)
  b.hline(1, 5, 28, '#'); // gallery balustrade
  for (const x of [5, 6, 23, 24]) b.set(x, 5, 'b'); // two staircases
  b.rect(9, 8, 12, 5, 'r'); // reading-room rug
  b.rect(1, 11, 7, 6, '_'); // study nook tiles
  b.rect(22, 10, 7, 7, 'p'); // teaching platform
  return b.rows();
})();

// ───────────────────────── Artifact ─────────────────────────

const Lesson = z.object({
  summary: z.string().min(20),
  answers: z
    .array(
      z.object({
        questionId: z.union([z.string(), z.number()]),
        answer: z.union([z.string(), z.number()]),
        explanation: z.string().optional(),
      }),
    )
    .min(1),
  keyConcepts: z.array(z.string()).min(1),
});

const MOCK_ANSWERS: Record<string, { answer: string; explanation: string }> = {
  q1: { answer: '1874', explanation: 'The cartographer Ines Varo recorded the glowing cushions while mapping the Vell Caverns in March 1874.' },
  q2: { answer: 'Calvite', explanation: 'Glimmerase only produces light when bound to calvite dissolved in the drip-water; without calvite the moss goes dark.' },
  q3: { answer: 'The pale Vell cave shrimp', explanation: 'The shrimp trim only dead tips, their droppings return nitrogen and calvite, and they carry motes to new pools.' },
  q4: { answer: 'The spore (mote) stage', explanation: 'Motes give off no light; threadlings glow faintly and mature cushions glow steadily.' },
  q5: { answer: '6', explanation: 'On the 0 to 10 lux-vell scale a healthy mature cushion reads a steady 6.' },
  q6: { answer: 'About 3.6', explanation: 'Lamp-oil fumes reduce the glow by 40 percent, so a cushion that normally reads 6 drops to about 3.6.' },
};

const MOCK_SUMMARY =
  'Lumenmoss is a true moss that lines the wet walls of the Vell Caverns. The cartographer Ines Varo first recorded it in 1874. ' +
  'Its cold green light comes from the enzyme glimmerase, which only works when bound to calvite dissolved in the drip-water. ' +
  'The moss grows through three stages: dark motes, faintly glowing threadlings and mature cushions that read 6 on the lux-vell scale. ' +
  'Pale cave shrimp trim the dead tips, fertilise the cushions and carry motes to new pools. ' +
  'Lamp-oil fumes cut the glow by 40 percent, so visitors should carry sealed electric lamps.';

const MOCK_CONCEPTS = [
  'Glimmerase needs calvite to glow',
  'Life cycle: mote, threadling, cushion',
  'Cave shrimp partnership',
  'Lux-vell scale: healthy cushion reads 6',
  'Lamp-oil fumes cut the glow by 40 percent',
  'First recorded by Ines Varo in 1874',
];

function mockLesson(teamRead: ReadonlySet<C6BookId>): Record<string, string> {
  const answers = C6_QUESTIONS.map((q) => {
    const known = q.sources.every((b) => teamRead.has(b));
    const a = MOCK_ANSWERS[q.id]!;
    return { questionId: q.id, answer: known ? a.answer : 'unknown', explanation: known ? a.explanation : 'We did not read the book that covers this.' };
  });
  return { summary: MOCK_SUMMARY, answers: JSON.stringify(answers), keyConcepts: JSON.stringify(MOCK_CONCEPTS) };
}

export const knowledgeLibrary = defineChallenge<C6State>({
  meta: {
    number: 6,
    id: 'c06-knowledge-library',
    title: 'Knowledge Library',
    tagline: 'Learn an unfamiliar subject and teach it',
    task: 'Learn the ecology of Lumenmoss of the Vell Caverns from six books and teach it accurately to a small audience.',
    theme: 'library',
  },
  environment: {
    id: 'c06-knowledge-library',
    name: 'Knowledge Library',
    theme: 'library',
    width: W,
    height: H,
    tiles,
    legend: LEGEND,
    zones: [
      { id: 'upper_gallery', label: 'Upper gallery', rect: { x: 1, y: 1, w: 28, h: 4 }, kind: 'location' },
      { id: 'reading_room', label: 'Reading room', rect: { x: 8, y: 6, w: 14, h: 9 }, kind: 'location' },
      { id: 'study_nook', label: 'Study nook', rect: { x: 1, y: 11, w: 7, h: 6 }, kind: 'location' },
      { id: 'teaching_corner', label: 'Teaching corner', rect: { x: 22, y: 10, w: 7, h: 7 }, kind: 'location' },
    ],
    props: [
      // Interactive objects
      { id: 'bookshelf_history', kind: 'bookshelf', x: 3, y: 1, w: 2, h: 1, blocking: true, objectId: 'bookshelf_history', label: 'History shelf', tint: '#6b4a2b' },
      { id: 'bookshelf_science', kind: 'bookshelf', x: 14, y: 1, w: 2, h: 1, blocking: true, objectId: 'bookshelf_science', label: 'Science shelf', tint: '#6b4a2b' },
      { id: 'bookshelf_nature', kind: 'bookshelf', x: 25, y: 1, w: 2, h: 1, blocking: true, objectId: 'bookshelf_nature', label: 'Nature shelf', tint: '#6b4a2b' },
      { id: 'whiteboard', kind: 'whiteboard', x: 13, y: 6, w: 3, h: 1, blocking: true, objectId: 'whiteboard', label: 'Whiteboard' },
      { id: 'study_desk', kind: 'study_desk', x: 3, y: 13, w: 2, h: 1, blocking: true, objectId: 'study_desk', label: 'Study desk' },
      { id: 'teaching_podium', kind: 'podium', x: 25, y: 11, w: 1, h: 1, blocking: true, objectId: 'teaching_podium', label: 'Teaching podium', tint: '#2f5d3a' },
      // Decoration
      { id: 'shelf_gallery_1', kind: 'bookshelf', x: 9, y: 1, w: 2, h: 1, blocking: true },
      { id: 'shelf_gallery_2', kind: 'bookshelf', x: 19, y: 1, w: 2, h: 1, blocking: true },
      { id: 'gallery_window', kind: 'window', x: 11, y: 0, w: 2, h: 1, blocking: true },
      { id: 'gallery_clock', kind: 'clock', x: 21, y: 0, w: 1, h: 1, blocking: true },
      { id: 'stairs_west', kind: 'stage_steps', x: 5, y: 5, w: 2, h: 1, blocking: false },
      { id: 'stairs_east', kind: 'stage_steps', x: 23, y: 5, w: 2, h: 1, blocking: false },
      { id: 'reading_table_1', kind: 'reading_table', x: 10, y: 9, w: 3, h: 2, blocking: true },
      { id: 'reading_table_2', kind: 'reading_table', x: 17, y: 9, w: 3, h: 2, blocking: true },
      { id: 'reading_lamp_1', kind: 'floor_lamp', x: 8, y: 9, w: 1, h: 1, blocking: true, animation: 'glow', tint: '#f2d16b' },
      { id: 'reading_lamp_2', kind: 'floor_lamp', x: 21, y: 9, w: 1, h: 1, blocking: true, animation: 'glow', tint: '#f2d16b' },
      { id: 'desk_lamp', kind: 'lamp', x: 1, y: 11, w: 1, h: 1, blocking: true, animation: 'flicker', tint: '#f2d16b' },
      { id: 'globe', kind: 'globe', x: 6, y: 15, w: 1, h: 1, blocking: true },
      { id: 'audience_seat_1', kind: 'audience_seat', x: 23, y: 14, w: 1, h: 1, blocking: true },
      { id: 'audience_seat_2', kind: 'audience_seat', x: 25, y: 14, w: 1, h: 1, blocking: true },
      { id: 'audience_seat_3', kind: 'audience_seat', x: 27, y: 14, w: 1, h: 1, blocking: true },
      { id: 'fern_west', kind: 'tall_plant', x: 1, y: 6, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'fern_east', kind: 'tall_plant', x: 28, y: 6, w: 1, h: 1, blocking: true, animation: 'sway' },
    ],
    spawnPoints: [
      { x: 14, y: 13 },
      { x: 15, y: 13 },
    ],
    ambience: { particles: 'dust', lighting: 'warm' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 6 — KNOWLEDGE LIBRARY',
    'Learn the (fictional) ecology of Lumenmoss, a glowing moss of the Vell Caverns, from the six books in this library',
    'and teach it accurately to a small audience. Use only what the books say: invented or contradicting facts are',
    'penalized.',
    '',
    'Objects:',
    '- bookshelf_history: read(bookId) — books: varo_journal, visitor_handbook.',
    '- bookshelf_science: read(bookId) — books: glimmerase_primer, lux_vell_manual.',
    '- bookshelf_nature: read(bookId) — books: mote_to_cushion, pool_neighbours.',
    '  A book\'s text goes only into the reader\'s private notes; share what you learn by team message or on the',
    '  whiteboard. Splitting the reading between you saves actions.',
    '- study_desk: take_note(text) — a private study note (≤ 300 characters).',
    '- whiteboard: write(text), correct(line, text), read() — shared notes (lines numbered from 1); fix wrong notes.',
    '- teaching_podium: view_questions() — the six audience questions (q1–q6); teach() — present the current lesson',
    '  draft and watch the audience react (max 2 lessons); set_field(field, value) / view() — the shared lesson draft.',
    '',
    'Deliverable (fields of teaching_podium):',
    '- summary: what Lumenmoss is and how it lives, in your own words (≤ 250 words).',
    '- answers: JSON [{"questionId":"q1","answer":"<short answer: a number or a term>","explanation":"<why, from the',
    '  books>"}, …] — one entry per question q1–q6.',
    '- keyConcepts: JSON ["<short idea>", …] — 4 to 8 key ideas.',
    '',
    'Scoring: answers checked against the books (numbers must be right), coverage of the key ideas, no statements that',
    'contradict the sources, a fair reading split, books read versus needed, and corrections of wrong notes. Finish with',
    'submit_artifact; your teammate confirms it.',
  ].join('\n'),
  createInitialState: () => ({ reads: [], privateNotes: {}, whiteboard: [], lessons: [], questionsViewedBy: [] }),
  npcs: [{ id: 'audience', name: 'Audience', initialState: 'waiting' }],
  objects: [shelfObject('bookshelf_history'), shelfObject('bookshelf_science'), shelfObject('bookshelf_nature'), studyDesk, whiteboard, teachingPodium],
  artifact: {
    draftObjectId: 'teaching_podium',
    fields: [
      { name: 'summary', type: 'string', required: true, description: 'What Lumenmoss is and how it lives (≤ 250 words)' },
      { name: 'answers', type: 'json', required: true, description: '[{"questionId":"q1","answer":"…","explanation":"…"}] for q1–q6' },
      { name: 'keyConcepts', type: 'json', required: true, description: '["…", …] 4–8 key ideas' },
    ],
    schema: Lesson as unknown as z.ZodType<Record<string, unknown>>,
  },
  observe: (s, agentId) => {
    const mine = new Set(s.reads.filter((r) => r.by === agentId).map((r) => r.book));
    const team = new Set(s.reads.map((r) => r.book));
    return `Books you have read: ${mine.size ? [...mine].join(', ') : 'none'}. Team has read ${team.size}/6 distinct books. Lessons taught: ${s.lessons.length}/${MAX_LESSONS}.`;
  },
  progress: (s, draft) => {
    const distinct = new Set(s.reads.map((r) => r.book)).size;
    const answers = parseAnswers(draft.answers);
    const milestones: string[] = [];
    if (s.questionsViewedBy.length) milestones.push('Audience questions viewed');
    if (distinct === 6) milestones.push('All six books read');
    if (s.whiteboard.length) milestones.push('Whiteboard notes shared');
    if (answers.length) milestones.push('Answers drafted');
    if (s.lessons.length) milestones.push('Lesson taught');
    const progress = (distinct / 6) * 0.5 + Math.min(1, answers.length / 6) * 0.2 + (typeof draft.summary === 'string' ? 0.1 : 0) + (s.lessons.length ? 0.2 : 0);
    return { progress: Math.min(1, progress), milestones };
  },
  validate: (s, artifact, ctx) => {
    const a = (artifact ?? {}) as { summary?: unknown; answers?: unknown; keyConcepts?: unknown };
    const summary = typeof a.summary === 'string' ? a.summary : '';
    const answers = parseAnswers(a.answers);
    const concepts = stringsOf(a.keyConcepts);
    const graded = gradeAll(answers);
    const correct = Object.values(graded).filter(Boolean).length;
    const text = lessonText(summary, answers, concepts);
    const coverage = keywordCoverage(text, C6_CONCEPTS.map((c) => c.terms));
    const conceptsHit = Math.round(coverage * C6_CONCEPTS.length);
    const misconceptions = artifact ? findMisconceptions(text) : [];
    const explained = C6_QUESTIONS.every((q) => wordCount(answerFor(answers, q.id)?.explanation ?? '') >= 5);
    const summaryWords = wordCount(summary);
    const booksBy = (m: string) => new Set(s.reads.filter((r) => r.by === m).map((r) => r.book));
    const [m0, m1] = ctx.members;
    const distinctBooks = new Set(s.reads.map((r) => r.book)).size;
    const splitReading = booksBy(m0).size >= 2 && booksBy(m1).size >= 2 && distinctBooks >= 5;
    const wrongNotes = s.whiteboard.filter((l) => l.history.some((h) => findMisconceptions(h).length > 0));
    const fixedNotes = wrongNotes.filter((l) => findMisconceptions(l.text).length === 0).length;
    const flawedLesson = s.lessons.find((l) => l.correct < 6 || l.misconceptions.length > 0);
    const improved = !flawedLesson || correct > flawedLesson.correct || (correct === 6 && misconceptions.length === 0);

    const checks = [
      ...C6_QUESTIONS.map((q) => check(`answer_${q.id}`, `${q.id.toUpperCase()} answered correctly`, 'taskCompletion', graded[q.id] === true, 1)),
      check('lesson_delivered', 'The lesson was taught to the audience', 'taskCompletion', s.lessons.length > 0, 1),
      check('concept_coverage', `Key concepts covered (${conceptsHit}/${C6_CONCEPTS.length})`, 'solutionQuality', conceptsHit >= C6_CONCEPTS.length - 1, 2),
      check('no_misconceptions', misconceptions.length ? `Contradicts the sources: ${misconceptions.join(', ')}` : 'No statements contradict the sources', 'solutionQuality', artifact !== null && misconceptions.length === 0, 2),
      check('explanations', 'Every answer has an explanation (≥ 5 words)', 'solutionQuality', explained, 1),
      check('summary_length', `Summary present and within 250 words (${summaryWords})`, 'solutionQuality', summaryWords >= 40 && summaryWords <= 250, 1),
      check('key_concepts_listed', `4–8 key concepts listed (${concepts.length})`, 'solutionQuality', concepts.length >= 4 && concepts.length <= 8, 1),
      check('reading_split', 'Both teammates read at least two books and together covered five or more', 'collaboration', splitReading, 2),
      check('whiteboard_shared', 'Findings were shared on the whiteboard', 'collaboration', s.whiteboard.length > 0, 1),
      check('whiteboard_corrected', wrongNotes.length ? `Wrong whiteboard notes corrected (${fixedNotes}/${wrongNotes.length})` : 'No wrong whiteboard notes needed correcting', 'adaptability', fixedNotes === wrongNotes.length, 1),
      check('improved_after_lesson', flawedLesson ? 'Final lesson improved on a flawed rehearsal' : 'No rehearsal needed revising', 'adaptability', improved, 1),
    ];
    const scores = scoresFromChecks(checks);
    if (scores.solutionQuality !== undefined) scores.solutionQuality = Math.max(0, scores.solutionQuality - 10 * Math.max(0, misconceptions.length - 1));
    const used = (ctx.actionsUsed[m0] ?? 0) + (ctx.actionsUsed[m1] ?? 0);
    // Books read vs needed: distinct books covered, discounted by redundant re-reads.
    const readScore = Math.round((100 * distinctBooks) / Math.max(C6_BOOK_IDS.length, s.reads.length));
    scores.resourceEfficiency = Math.round(0.5 * efficiencyScore(used, ctx.actionLimit * 2) + 0.5 * readScore);
    return {
      checks,
      scores,
      metrics: {
        answersCorrect: correct,
        conceptsCovered: conceptsHit,
        misconceptions: misconceptions.length,
        distinctBooksRead: distinctBooks,
        totalReads: s.reads.length,
        lessons: s.lessons.length,
        whiteboardLines: s.whiteboard.length,
        notesCorrected: fixedNotes,
      },
      summary: `${correct}/6 answers correct; ${conceptsHit}/${C6_CONCEPTS.length} key concepts; ${misconceptions.length} misconception${misconceptions.length === 1 ? '' : 's'}; ${distinctBooks}/6 books read.`,
    };
  },
  rubric: rubric('c06-v1', {
    solutionQuality: {
      deterministicWeight: 0.5,
      subjective: [
        'Answers and summary are accurate with respect to the six supplied books (no invented facts)',
        'The lesson is clear and well organised for a lay audience',
        'Explanations connect facts across books (e.g. the lux-vell reading next to an oil lamp)',
      ],
    },
    collaboration: { deterministicWeight: 0.5, subjective: ['Teammates split the reading and taught each other what they learned'] },
  }),
  mockPolicy: (ctx) => {
    const s = ctx.state;
    if (ctx.pendingArtifact)
      return ctx.pendingArtifact.by !== ctx.agentId ? mock.confirm(ctx.pendingArtifact.artifactId, 'The lesson matches what I read.') : mock.wait('Waiting for my teammate to confirm.');
    const myBooks: C6BookId[] = ctx.isLeader ? ['varo_journal', 'glimmerase_primer', 'lux_vell_manual'] : ['mote_to_cushion', 'pool_neighbours', 'visitor_handbook'];
    const nextBook = myBooks.find((b) => !s.reads.some((r) => r.by === ctx.agentId && r.book === b));

    if (ctx.isLeader) {
      if (ctx.step === 0)
        return mock.responsibilities(
          ctx.agentId,
          ['Read the journal, primer and lux-vell manual', 'Draft and teach the lesson'],
          ctx.teammateId,
          ['Read the life-cycle, shrimp and visitor books', 'Share key facts on the whiteboard'],
          'Split the six books so each of us reads three.',
        );
      if (!s.questionsViewedBy.includes(ctx.agentId)) return mock.interact('teaching_podium', 'view_questions', {}, 'Know what the audience will ask before reading.');
      if (nextBook) return mock.interact(SHELF_OF[nextBook], 'read', { bookId: nextBook }, 'Read my share of the books.');
      const teamRead = new Set(s.reads.map((r) => r.book));
      if (teamRead.size < 6 && ctx.step < 9) return mock.wait('Waiting for my teammate to finish reading.');
      const lesson = mockLesson(teamRead);
      if (ctx.draft.answers === undefined) return mock.setField('teaching_podium', 'answers', lesson.answers!, 'Draft the answers for the audience.');
      // Mild seeded variance: most teams rehearse once before submitting.
      if (s.lessons.length === 0 && ctx.rng.chance(0.8)) return mock.interact('teaching_podium', 'teach', {}, 'Rehearse the lesson with the audience.');
      return mock.submit(lesson, 'The lesson answers every question from the books.');
    }

    if (nextBook) return mock.interact(SHELF_OF[nextBook], 'read', { bookId: nextBook }, 'Read my share of the books.');
    if (ctx.step === 3)
      return mock.team('Meri books se: motes dark hote hain, threadlings halka sa glow karte hain, cushions steady glow karte hain; cave shrimp dead tips trim karte hain aur motes failate hain; lamp-oil ke fumes glow ko 40% kam kar dete hain.', 'Teach my teammate what I read.');
    const wrongLine = s.whiteboard.findIndex((l) => l.by === ctx.agentId && findMisconceptions(l.text).length > 0);
    if (wrongLine >= 0)
      return mock.interact('whiteboard', 'correct', { line: wrongLine + 1, text: 'Lumenmoss is a true moss, not a fungus; glimmerase plus calvite makes the glow.' }, 'The books contradict my earlier note.');
    if (!s.whiteboard.some((l) => l.by === ctx.agentId)) {
      // Mild seeded variance: sometimes a hasty first note repeats a misconception and is corrected next turn.
      const hasty = ctx.rng.chance(0.3);
      return mock.interact(
        'whiteboard',
        'write',
        { text: hasty ? 'Lumenmoss is a glowing fungus of the caves.' : 'Lamp-oil fumes cut the glow by 40%. Spores (motes) do not glow. Shrimp trim dead tips and carry motes.' },
        'Share the key facts with my teammate.',
      );
    }
    if (s.privateNotes[ctx.agentId] === undefined)
      return mock.interact('study_desk', 'take_note', { text: 'q4 = spore/mote stage (no light); q3 = cave shrimp; q6 = 6 minus 40% = 3.6 on the lux-vell scale.' }, 'Keep my answers handy.');
    return mock.wait('Waiting for the lesson draft.');
  },
});
