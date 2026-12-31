import { z } from 'zod';

/** The twelve persona dimensions required by the specification (docs/02-data-model.md). */
export const PERSONA_DIMENSIONS = [
  'strengths',
  'personality_preferences',
  'problem_solving',
  'creativity',
  'leadership',
  'communication',
  'teamwork',
  'decision_making',
  'adaptability',
  'conflict_resolution',
  'motivation',
  'collaboration_preferences',
] as const;
export type PersonaDimension = (typeof PERSONA_DIMENSIONS)[number];

export const PersonaEvidenceSchema = z.object({
  questionNumber: z.number().int().min(1).max(15).describe('The questionnaire question the quote comes from'),
  quote: z.string().describe('A verbatim excerpt (max 200 characters) copied exactly from that answer'),
});
export type PersonaEvidence = z.infer<typeof PersonaEvidenceSchema>;

export const PersonaTraitSchema = z.object({
  dimension: z.enum(PERSONA_DIMENSIONS),
  statement: z.string().describe('One sentence (max 240 characters) describing the characteristic'),
  source: z
    .enum(['self_reported', 'ai_interpretation'])
    .describe('self_reported = the participant said it directly; ai_interpretation = inferred from their answers'),
  evidence: z.array(PersonaEvidenceSchema).describe('1–3 supporting quotes'),
  confidence: z.enum(['low', 'medium', 'high']),
});
export type PersonaTrait = z.infer<typeof PersonaTraitSchema>;

/** What the persona-generation request asks Claude to return (structured output). */
export const GeneratedPersonaSchema = z.object({
  compactSummary: z
    .string()
    .describe(
      'Second-person summary used as the agent identity in every prompt, 180–380 words: how this person tends to think, decide, communicate and collaborate, grounded only in the answers.',
    ),
  publicCapabilitySummary: z
    .string()
    .describe('Third-person, max 60 words: strengths and working style other agents may see. No private details.'),
  workingStyle: z.string().describe('Max 60 words: preferred ways of working with a partner.'),
  traits: z.array(PersonaTraitSchema).describe('8–24 traits covering as many of the 12 dimensions as the answers support'),
  unsupportedDimensions: z
    .array(z.enum(PERSONA_DIMENSIONS))
    .describe('Dimensions the answers give no evidence for (leave them out of traits)'),
});
export type GeneratedPersona = z.infer<typeof GeneratedPersonaSchema>;

export const PersonaSchema = GeneratedPersonaSchema.extend({
  alias: z.string(),
  disclaimer: z.string(),
});
export type Persona = z.infer<typeof PersonaSchema>;

export const PERSONA_DISCLAIMER =
  'This profile is an AI interpretation of self-reported questionnaire answers. It is not a scientifically validated measurement of personality or intelligence.';

export interface QuestionnaireAnswer {
  questionNumber: number;
  questionText: string;
  answer: string;
}

export type PersonaStatus = 'draft' | 'reviewed' | 'approved';

export interface PersonaRecord {
  id: string;
  participantId: string;
  version: number;
  status: PersonaStatus;
  data: Persona;
  generatedBy: { model: string; promptVersion: string; mock: boolean };
  evidenceReport?: EvidenceReport;
  createdAt: string;
}

export interface EvidenceReport {
  verified: number;
  rejected: Array<{ dimension: string; questionNumber: number; quote: string; reason: string }>;
}
