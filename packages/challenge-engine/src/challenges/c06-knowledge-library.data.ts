/**
 * Challenge 6 source material: six short books about the fictional Lumenmoss of the Vell Caverns, the audience
 * questions with verified answers, key concept groups and the misconceptions the validator penalizes.
 * All facts are invented and mutually consistent.
 */

export const C6_BOOK_IDS = ['varo_journal', 'glimmerase_primer', 'mote_to_cushion', 'pool_neighbours', 'lux_vell_manual', 'visitor_handbook'] as const;
export type C6BookId = (typeof C6_BOOK_IDS)[number];

export const C6_SHELVES = {
  bookshelf_history: { name: 'History shelf', books: ['varo_journal', 'visitor_handbook'] },
  bookshelf_science: { name: 'Science shelf', books: ['glimmerase_primer', 'lux_vell_manual'] },
  bookshelf_nature: { name: 'Nature shelf', books: ['mote_to_cushion', 'pool_neighbours'] },
} as const satisfies Record<string, { name: string; books: readonly C6BookId[] }>;
export type C6ShelfId = keyof typeof C6_SHELVES;

export const C6_BOOKS: Record<C6BookId, { title: string; text: string }> = {
  varo_journal: {
    title: 'The Field Journal of Ines Varo (1874)',
    text: [
      'Extracts from the field journal of Ines Varo, cartographer to the Harrowmere Survey.',
      '14 March 1874. Our party descended into the Vell Caverns to chart the lower galleries. Below the third drip-pool, some sixty metres down, the walls are furred with small green cushions that shine with their own light. The men call them the green lanterns. I set them down here as the first written record of the plant.',
      '16 March. I am a mapmaker, not a naturalist, so I describe only what I see. At first I took the glowing growth for a fungus, yet it has tiny leaves and stems like any moss. It grows only where the rock stays wet with drip-water and never on dry stone. Pale, blind shrimp crawl in the pools beneath the brightest patches.',
      '18 March. A curious thing: wherever I hang my oil lamp for long, the nearby cushions grow noticeably dimmer, and they stay dim for days afterwards. I now keep the lamp shaded and well away from the walls.',
      '2 April. Samples sent above ground to the botanist Aurel Penn. (Note added later: Penn confirmed it as a true moss and named it Lumenmoss in 1876.)',
    ].join('\n'),
  },
  glimmerase_primer: {
    title: 'Glimmerase: The Chemistry of a Cave Light',
    text: [
      'Lumenmoss makes its own light. The Vell Caverns never see daylight, so the old idea that the moss stores sunlight cannot be true. The glow comes from an enzyme called glimmerase, held in tiny granules inside every leaf cell.',
      'Glimmerase works only when it is bound to calvite, a pale, soft mineral that dissolves into the drip-water seeping through the cave walls. The moss draws calvite in with the water. Each glimmerase molecule grips a speck of calvite and then turns a stored pigment into a pulse of cold green light; no heat is produced.',
      'Calvite is not harmful to the moss — it is essential. Cushions moved to a pool without calvite stay alive but go completely dark within about ten days, and they glow again once calvite-rich water returns. Other minerals in the caverns, such as sallow spar and iron salts, play no part in the glow.',
      'Because the reaction needs a steady supply of calvite, the brightest cushions are always found on walls that stay wet all year round. Dry walls carry no Lumenmoss at all, and a wall that dries out in a hot summer dims within weeks.',
    ].join('\n'),
  },
  mote_to_cushion: {
    title: 'From Mote to Cushion: The Lumenmoss Life Cycle',
    text: [
      'Lumenmoss passes through three stages.',
      'The spore, called a mote. Motes are as fine as dust. They drift on cave air currents or ride on the legs of cave shrimp. A mote gives off no light at all: it is completely dark. Motes can lie dormant for up to three years until they settle on a wet, calvite-rich wall.',
      'The threadling. About twelve days after settling, a mote sprouts a tangle of green threads. Threadlings glow only faintly and flicker as they grow. This stage lasts roughly six weeks.',
      'The cushion. The threads thicken into a dense, palm-sized cushion, the mature form that gives the caverns their light. A cushion glows steadily for seven to nine years.',
      'Once a year every mature cushion goes through the dimming: for a few days its glow falls to about half while it releases a cloud of new motes. Visitors sometimes mistake the dimming for disease, but it is a normal part of the cycle and the full glow returns afterwards.',
      'Only cushions release motes, so a gallery where the cushions are damaged can take decades to recover.',
    ].join('\n'),
  },
  pool_neighbours: {
    title: 'Pool Neighbours: The Shrimp of the Vell Caverns',
    text: [
      'The pale Vell cave shrimp, a blind creature no longer than a fingernail, lives in the drip-pools beneath Lumenmoss cushions. Moss and shrimp depend on each other.',
      'The shrimp feed on the dead, browned tips of the cushions. They never eat the living green tissue; by trimming dead material they keep the cushions clean and stop rot from spreading.',
      'In return the moss gains food. Shrimp droppings settle on the walls as a fine silt rich in nitrogen and dissolved calvite, which the cushions absorb with the drip-water.',
      "The shrimp are also the moss's couriers. Motes cling to their legs, and as the shrimp crawl from one pool to the next they carry the motes to fresh walls. Most new colonies in the caverns appear beside pools the shrimp have recently reached.",
      'The partnership is fragile. When a pool was drained in 1952 and its shrimp vanished, the cushions around it faded and died within three seasons.',
      'Other cave animals take no part. The blind cave beetles ignore the moss entirely, and the bats roost high in the upper galleries, far from the glowing walls.',
    ].join('\n'),
  },
  lux_vell_manual: {
    title: 'The Lux-Vell Scale: A Field Manual',
    text: [
      "Cave light is far too faint for ordinary light meters, so surveyors use the lux-vell scale, devised in 1911 by the surveyor Tomas Hale. It runs from 0 (no light at all) to 10 (as bright as a candle held at arm's length). A reading is taken by matching the glow against a graded glass wedge.",
      'Typical readings for Lumenmoss:',
      '- Motes (spores): 0.',
      '- Threadlings: 1 to 2, flickering.',
      '- A healthy mature cushion: 6, steady.',
      '- A cushion during its yearly dimming: about 3.',
      'A healthy mature cushion should therefore read 6. A cushion that reads lower outside the dimming season is under stress, usually from a shortage of calvite or from physical damage.',
      "Readings taken near burning lamps come out lower than normal, because lamp fumes interfere with the glow. To learn how much a lamp lowers a reading, consult the conservation guidance in the Visitor's Handbook, and always note on the record sheet whether a lamp was burning nearby.",
      'To compare cushions fairly, take every reading from the same distance and wait a full minute for your eyes to adjust to the dark.',
    ].join('\n'),
  },
  visitor_handbook: {
    title: "Keeping the Vell Dark: A Visitor's Handbook",
    text: [
      'Welcome to the Vell Caverns. Please help us protect the Lumenmoss.',
      'Lamps. Do not bring oil lamps into the moss galleries. The fumes from burning lamp oil settle on the cushions and slow the glimmerase reaction, reducing the glow by 40 percent for as long as the lamp burns nearby. Once the lamp is removed, the cushions need about two weeks to recover their full brightness. Carry sealed electric lamps with red filters instead; they do not affect the moss.',
      'Touch. Never touch or stand on a cushion. Pressure bruises the soft tissue, and a bruised cushion may stop glowing for months.',
      'Water. Do not drain, dam or pollute the drip-pools. The moss depends on the calvite carried in the drip-water, and the cave shrimp that tend the cushions live in the pools.',
      'Groups. No more than eight visitors at a time are allowed in the lower galleries, where the narrow paths run close to the walls.',
      'Reporting. If you notice cushions that look dim outside the yearly dimming season, note the place and tell a guide. Rangers record every colony on the lux-vell scale.',
    ].join('\n'),
  },
};

export type C6Match =
  /** Correct if some number in the answer is within tolerance and none of the trap values appears. */
  | { kind: 'number'; value: number; tolerance: number; traps?: readonly number[] }
  /** Correct if the first option mentioned (by any of its terms) is the correct one. */
  | { kind: 'choice'; correct: number; options: ReadonlyArray<readonly string[]> };

export interface C6Question {
  id: string;
  text: string;
  /** Books that contain the answer. */
  sources: readonly C6BookId[];
  /** Verified answer (for tests and evaluators only; never shown to agents). */
  verified: string;
  match: C6Match;
}

export const C6_QUESTIONS: readonly C6Question[] = [
  {
    id: 'q1',
    text: 'In which year was Lumenmoss first recorded?',
    sources: ['varo_journal'],
    verified: '1874 (by the cartographer Ines Varo)',
    match: { kind: 'number', value: 1874, tolerance: 0, traps: [1847] },
  },
  {
    id: 'q2',
    text: 'Which mineral must be present for Lumenmoss to glow?',
    sources: ['glimmerase_primer'],
    verified: 'Calvite (dissolved in the drip-water; glimmerase only works when bound to it)',
    match: { kind: 'choice', correct: 0, options: [['calvite'], ['sallow spar', 'sallow-spar'], ['iron'], ['salt', 'salts']] },
  },
  {
    id: 'q3',
    text: 'Which cave animal lives in partnership with Lumenmoss, and how does the moss benefit?',
    sources: ['pool_neighbours'],
    verified: 'The pale Vell cave shrimp: it trims dead tips, its droppings feed the moss and it carries motes to new pools',
    match: { kind: 'choice', correct: 0, options: [['shrimp', 'shrimps'], ['beetle', 'beetles'], ['bat', 'bats']] },
  },
  {
    id: 'q4',
    text: 'Which stage of the Lumenmoss life cycle gives off no light at all?',
    sources: ['mote_to_cushion'],
    verified: 'The spore (mote) stage',
    match: { kind: 'choice', correct: 0, options: [['spore', 'spores', 'mote', 'motes'], ['threadling', 'threadlings', 'thread', 'threads'], ['cushion', 'cushions', 'mature']] },
  },
  {
    id: 'q5',
    text: 'How brightly does a healthy mature cushion glow on the lux-vell scale?',
    sources: ['lux_vell_manual'],
    verified: '6 (on the 0–10 lux-vell scale)',
    match: { kind: 'number', value: 6, tolerance: 0.25 },
  },
  {
    id: 'q6',
    text: 'A healthy mature cushion hangs beside a burning oil lamp all evening. What lux-vell reading would you expect?',
    sources: ['lux_vell_manual', 'visitor_handbook'],
    verified: 'About 3.6 (lamp-oil fumes cut the normal reading of 6 by 40 percent)',
    match: { kind: 'number', value: 3.6, tolerance: 0.25, traps: [2.4] },
  },
];

/** Key concept groups (any synonym counts) used for coverage. */
export const C6_CONCEPTS: ReadonlyArray<{ id: string; label: string; terms: readonly string[] }> = [
  { id: 'glimmerase', label: 'The enzyme glimmerase makes the light', terms: ['glimmerase'] },
  { id: 'calvite', label: 'Glimmerase needs calvite from the drip-water', terms: ['calvite'] },
  { id: 'life_cycle', label: 'Three stages: mote, threadling, cushion', terms: ['threadling', 'three stages', '3 stages', 'life cycle'] },
  { id: 'shrimp', label: 'Partnership with the cave shrimp', terms: ['shrimp'] },
  { id: 'lux_vell', label: 'Glow measured on the lux-vell scale', terms: ['lux-vell', 'lux vell', 'luxvell'] },
  { id: 'lamp_oil', label: 'Lamp-oil fumes cut the glow by 40 percent', terms: ['lamp oil', 'lamp-oil', 'oil lamp', 'oil fumes', 'fumes'] },
  { id: 'discovery', label: 'First recorded by the cartographer Ines Varo in 1874', terms: ['varo', '1874'] },
];

export interface C6Misconception {
  id: string;
  /** Spoken topic of a listener's objection after teaching (casual Hinglish, fits "Aapne ___ ke baare mein jo kaha"). */
  topic: string;
  /** Every group must match inside one clause. Terms are whole words/phrases; a trailing * marks a prefix. */
  all: ReadonlyArray<readonly string[]>;
  /** A clause containing any of these is not counted (context that makes the statement correct). */
  unless?: readonly string[];
}

export const C6_MISCONCEPTIONS: readonly C6Misconception[] = [
  { id: 'stored_sunlight', topic: 'glow ke source', all: [['sunlight', 'sun light', 'daylight', 'solar', 'the sun', 'sunshine']], unless: ['dark', 'underground'] },
  { id: 'fungus', topic: 'Lumenmoss ke organism type', all: [['fungus', 'fungi', 'fungal', 'mushroom*', 'lichen*', 'mould', 'mold', 'mildew']], unless: ['true moss', 'took it for', 'resembl*'] },
  {
    id: 'shrimp_harm',
    topic: 'cave shrimp ke role',
    all: [
      ['shrimp*'],
      ['harm', 'harms', 'harmed', 'harming', 'damage*', 'destroy*', 'parasit*', 'pest', 'pests', 'kill*', 'devour*', 'threat*', 'eat the living', 'eats the living', 'eat living', 'eats living', 'feed on the living', 'feeds on the living', 'feed on living', 'feeds on living', 'eat the moss', 'eats the moss'],
    ],
    unless: ['dead'],
  },
  { id: 'varo_botanist', topic: 'Ines Varo ke profession', all: [['varo'], ['botanist', 'biologist', 'naturalist', 'scientist']], unless: ['penn', 'cartographer', 'mapmaker', 'map maker'] },
  {
    id: 'oil_brightens',
    topic: 'lamp oil ke effect',
    all: [['oil', 'lamp*', 'fumes'], ['brighter', 'brighten*', 'increase*', 'boost*', 'enhance*', 'strengthen*', 'amplif*', 'intensif*', 'stronger', 'more light']],
    unless: ['remov*', 'recover*', 'after', 'once', 'electric', 'than'],
  },
  {
    id: 'spores_glow',
    topic: 'spores ke glow',
    all: [['spore*', 'mote', 'motes'], ['glow', 'glows', 'glowing', 'luminous', 'shine*', 'light up', 'lights up', 'bright*', 'emit*']],
    unless: ['threadling*', 'cushion*', 'germinat*', 'zero', 'no light', 'release*', 'dimming'],
  },
  { id: 'calvite_harmful', topic: 'calvite', all: [['calvite'], ['toxic', 'poison*', 'harmful', 'harms', 'kills', 'damages', 'dangerous']] },
  { id: 'wrong_year', topic: 'Lumenmoss ke first record ke saal', all: [['1847', '1784', '1748', '1478']] },
];

/** Words or phrases that mark a clause as negated, reported or corrective (so it is not counted as a claim). */
export const C6_NEGATION_WORDS: readonly string[] = [
  'not', 'no', 'never', 'none', 'nothing', 'without', 'unlike', 'neither', 'nor', 'cannot', 'myth', 'myths', 'misconception',
  'misconceptions', 'false', 'wrong', 'wrongly', 'mistaken', 'mistakenly', 'mistook', 'incorrect', 'incorrectly', 'untrue',
  'believed', 'assumed', 'supposedly', 'rather', 'instead',
];
export const C6_NEGATION_PHRASES: readonly string[] = ["n't", 'took it for', 'took them for', 'first thought', 'away from', 'far from', 'old idea', 'contrary to'];
