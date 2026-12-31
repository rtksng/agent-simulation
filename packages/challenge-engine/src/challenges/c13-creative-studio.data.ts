/**
 * Authored content for Challenge 13 — Dual-Style Creative Studio (fictional Lanternfall Festival, Brindlewick).
 */

export const FESTIVAL = {
  name: 'Lanternfall Festival',
  date: 'Saturday 14 June, 11:00–19:00',
  place: 'Riverside Commons, Brindlewick',
  accessibility:
    'step-free paths and ramps throughout, a quiet tent by the north gate, BSL interpretation for main-stage shows, accessible toilets at the main entrance',
} as const;

/** Detectors for the three facts the schedule blurb must contain (applied to normalized text). */
export const FACT_PATTERNS = {
  date: /\b14(th)?\s+june\b|\bjune\s+14(th)?\b/,
  place: /\briverside commons\b/,
  accessibility: /step-free|step free|\bramps?\b|wheelchair|quiet tent|\bbsl\b|sign language|\baccessib/,
} as const;
export type FactId = keyof typeof FACT_PATTERNS;

export const SECTIONS = ['headline', 'tagline', 'comic', 'schedule', 'process'] as const;
export type Section = (typeof SECTIONS)[number];

/** Word limits per board section (comic: per panel dialogue). */
export const LIMITS = { headline: 8, tagline: 15, dialogue: 25, schedule: 60, process: 150 } as const;

export type Tone = 'light' | 'mid' | 'dark';
export interface Swatch {
  hex: string;
  tone: Tone;
  mood: string;
}

export const SWATCHES: Record<string, Swatch> = {
  blossom_pink: { hex: '#f4b6c2', tone: 'light', mood: 'soft, friendly pastel pink' },
  mint_leaf: { hex: '#bfe8d3', tone: 'light', mood: 'fresh, calm mint' },
  cloud_white: { hex: '#f7f5f0', tone: 'light', mood: 'clean paper white' },
  butter_yellow: { hex: '#f9e79f', tone: 'light', mood: 'sunny and cheerful' },
  sky_blue: { hex: '#aed6f1', tone: 'light', mood: 'open summer sky' },
  lantern_gold: { hex: '#e6a23c', tone: 'mid', mood: 'warm lantern glow' },
  sunset_coral: { hex: '#f08a5d', tone: 'mid', mood: 'evening warmth' },
  river_teal: { hex: '#2a9d8f', tone: 'mid', mood: 'the river at dusk' },
  meadow_green: { hex: '#7cb342', tone: 'mid', mood: 'grassy commons' },
  plum_dusk: { hex: '#5b3a6b', tone: 'dark', mood: 'twilight plum' },
  ink_navy: { hex: '#1d2b53', tone: 'dark', mood: 'crisp ink for text' },
  charcoal: { hex: '#333840', tone: 'dark', mood: 'strong neutral for text' },
};
export const SWATCH_IDS = Object.keys(SWATCHES);

export const COORDINATOR_TOPICS = ['audience', 'highlights', 'accessibility', 'tone', 'mascot'] as const;
export type CoordinatorTopic = (typeof COORDINATOR_TOPICS)[number];

export const COORDINATOR = { npcId: 'juno', name: 'Juno Hale' } as const;

/** What the coordinator says when asked (casual Hinglish; every festival fact is unchanged). */
export const COORDINATOR_ANSWERS: Record<CoordinatorTopic, string> = {
  audience: 'Families, first-time visitors aur kaafi saare older neighbours. Clever words se zyada simple, friendly words kaam karte hain.',
  highlights: 'Big tent mein poore din lantern-making, 15:00 baje river-boat parade, aur din ke end mein dusk lantern walk.',
  accessibility:
    'Har jagah step-free paths aur ramps, north gate ke paas quiet tent, main-stage shows pe BSL, main entrance pe accessible toilets — aur info point pe loan wheelchairs bhi.',
  tone: 'Warm aur welcoming — jaise padosi haath hila ke andar bulaye, advert jaisa nahi.',
  mascot: 'Pip, ek paper-lantern otter. Bachche Pip ke deewane hain — comic mein Pip ko bindaas daal do!',
};

/** Sparks offered by the creative easel (picked with the instance's seeded RNG). */
export const CREATIVE_PROMPTS = [
  'Try a sound effect in one panel.',
  'Let a small detail (a lantern, a boat) repeat across all three panels.',
  'End on a line a child could repeat.',
  'Show one face up close.',
  'Give the last panel the warmest colour.',
] as const;
