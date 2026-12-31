import { z } from 'zod';
import { truncate } from './util';

/**
 * Agent action protocol (docs/05-agent-action-protocol.md).
 *
 * The schemas below are model-facing: they are converted to a JSON schema for structured outputs, so they avoid
 * constraints that structured outputs may not enforce. Text length limits are stated in descriptions and enforced by
 * `normalizeDecision()` after parsing; every semantic rule is enforced by the harness validator.
 */

const id = (what: string) => z.string().describe(what);
const text = (max: number, what: string) => z.string().describe(`${what} (max ${max} characters)`);

export const ObserveActionSchema = z.object({
  type: z.literal('observe'),
  focus: text(120, 'What to look at more closely').optional(),
});
export const MoveToActionSchema = z.object({
  type: z.literal('move_to'),
  target: id('A location id, object id or agent id visible in your environment'),
});
export const StartConversationActionSchema = z.object({
  type: z.literal('start_conversation'),
  with: id('Agent id to approach and talk to'),
  opening: text(280, 'Your opening words'),
});
export const SendMessageActionSchema = z.object({
  type: z.literal('send_message'),
  channel: z
    .enum(['public', 'private', 'team'])
    .describe('public = everyone nearby hears it; private = only the listed agents; team = your teammate inside a challenge'),
  to: z.array(id('Agent id')).describe('Recipients for private messages, or agents you address in public (may be empty)'),
  text: text(500, 'The message'),
  kind: z.enum(['chat', 'answer', 'clarification']).optional(),
});
export const AskQuestionActionSchema = z.object({
  type: z.literal('ask_question'),
  to: id('Agent id'),
  question: text(300, 'The question'),
});
export const VolunteerActionSchema = z.object({
  type: z.literal('volunteer'),
  statement: text(300, 'A public statement about what you offer or are looking for'),
});
export const RecommendAgentActionSchema = z.object({
  type: z.literal('recommend_agent'),
  to: id('Agent who receives the recommendation'),
  recommend: id('Agent being recommended'),
  reason: text(200, 'Why'),
});
export const ProposePartnershipActionSchema = z.object({
  type: z.literal('propose_partnership'),
  to: id('Agent id you want as your partner'),
  contribution: text(240, 'What you intend to contribute'),
  strengths: text(200, 'Relevant strengths you bring'),
  rationale: text(200, 'Why this pairing fits the challenge'),
});
export const AcceptProposalActionSchema = z.object({
  type: z.literal('accept_proposal'),
  proposalId: id('Id of an open proposal addressed to you'),
  message: text(200, 'Optional reply').optional(),
});
export const RejectProposalActionSchema = z.object({
  type: z.literal('reject_proposal'),
  proposalId: id('Id of an open proposal addressed to you'),
  reason: text(200, 'A short, respectful reason'),
});
export const CounterProposalActionSchema = z.object({
  type: z.literal('counter_proposal'),
  proposalId: id('Id of an open proposal addressed to you'),
  contribution: text(240, 'How you would divide responsibilities instead'),
  rationale: text(200, 'Why'),
});
export const WithdrawProposalActionSchema = z.object({
  type: z.literal('withdraw_proposal'),
  proposalId: id('Id of an open proposal you made'),
  reason: text(200, 'Optional reason').optional(),
});
export const RequestClarificationActionSchema = z.object({
  type: z.literal('request_clarification'),
  proposalId: id('Id of an open proposal involving you'),
  question: text(300, 'What you need to know'),
});
export const NegotiateResponsibilitiesActionSchema = z.object({
  type: z.literal('negotiate_responsibilities'),
  responsibilities: z
    .array(
      z.object({
        agentId: id('Team member'),
        items: z.array(text(80, 'One responsibility')).describe('Up to 5 responsibilities'),
      }),
    )
    .describe('Who does what, for both team members'),
  note: text(200, 'Optional note').optional(),
});
export const InteractActionSchema = z.object({
  type: z.literal('interact'),
  objectId: id('Object id from your environment'),
  action: id('One of the actions the object lists'),
  args: z
    .array(z.object({ name: z.string(), value: z.string().describe('String value; lists as JSON arrays') }))
    .describe('Arguments required by the object action (empty if none)'),
});
export const ClaimRoleActionSchema = z.object({
  type: z.literal('claim_role'),
  role: id('A role defined by the challenge'),
});
export const VoteActionSchema = z.object({
  type: z.literal('vote'),
  ballotId: id('Open ballot id'),
  option: id('Option id'),
  reason: text(200, 'Optional reason').optional(),
});
export const SubmitArtifactActionSchema = z.object({
  type: z.literal('submit_artifact'),
  fields: z
    .array(z.object({ name: z.string(), value: z.string().describe('String value; lists/objects as JSON') }))
    .describe('Artifact fields to set before submitting (fields already set on the draft may be omitted)'),
});
export const ConfirmSubmissionActionSchema = z.object({
  type: z.literal('confirm_submission'),
  artifactId: id('Pending artifact submitted by your teammate'),
});
export const RequestRevisionActionSchema = z.object({
  type: z.literal('request_revision'),
  artifactId: id('Pending artifact submitted by your teammate'),
  note: text(300, 'What should change'),
});
export const RequestHelpActionSchema = z.object({
  type: z.literal('request_help'),
  question: text(300, 'What you need help with'),
});
export const ReflectActionSchema = z.object({
  type: z.literal('reflect'),
  focus: text(200, 'What to reflect on').optional(),
});
export const WaitActionSchema = z.object({
  type: z.literal('wait'),
  until: z.enum(['message', 'proposal_response', 'teammate', 'any']).describe('What should wake you up'),
  maxSimSeconds: z.number().int().optional().describe('Optional timeout in simulated seconds'),
});

export const ALL_ACTION_SCHEMAS = {
  observe: ObserveActionSchema,
  move_to: MoveToActionSchema,
  start_conversation: StartConversationActionSchema,
  send_message: SendMessageActionSchema,
  ask_question: AskQuestionActionSchema,
  volunteer: VolunteerActionSchema,
  recommend_agent: RecommendAgentActionSchema,
  propose_partnership: ProposePartnershipActionSchema,
  accept_proposal: AcceptProposalActionSchema,
  reject_proposal: RejectProposalActionSchema,
  counter_proposal: CounterProposalActionSchema,
  withdraw_proposal: WithdrawProposalActionSchema,
  request_clarification: RequestClarificationActionSchema,
  negotiate_responsibilities: NegotiateResponsibilitiesActionSchema,
  interact: InteractActionSchema,
  claim_role: ClaimRoleActionSchema,
  vote: VoteActionSchema,
  submit_artifact: SubmitArtifactActionSchema,
  confirm_submission: ConfirmSubmissionActionSchema,
  request_revision: RequestRevisionActionSchema,
  request_help: RequestHelpActionSchema,
  reflect: ReflectActionSchema,
  wait: WaitActionSchema,
} as const;

export type ActionType = keyof typeof ALL_ACTION_SCHEMAS;
export const ACTION_TYPES = Object.keys(ALL_ACTION_SCHEMAS) as ActionType[];

export const AgentActionSchema = z.discriminatedUnion('type', [
  ObserveActionSchema,
  MoveToActionSchema,
  StartConversationActionSchema,
  SendMessageActionSchema,
  AskQuestionActionSchema,
  VolunteerActionSchema,
  RecommendAgentActionSchema,
  ProposePartnershipActionSchema,
  AcceptProposalActionSchema,
  RejectProposalActionSchema,
  CounterProposalActionSchema,
  WithdrawProposalActionSchema,
  RequestClarificationActionSchema,
  NegotiateResponsibilitiesActionSchema,
  InteractActionSchema,
  ClaimRoleActionSchema,
  VoteActionSchema,
  SubmitArtifactActionSchema,
  ConfirmSubmissionActionSchema,
  RequestRevisionActionSchema,
  RequestHelpActionSchema,
  ReflectActionSchema,
  WaitActionSchema,
]);
export type AgentAction = z.infer<typeof AgentActionSchema>;
export type ActionOf<T extends ActionType> = Extract<AgentAction, { type: T }>;

// ───────────────────────── Profiles ─────────────────────────

export const ACTION_PROFILES = {
  society: ['observe', 'move_to', 'start_conversation', 'send_message', 'ask_question', 'reflect', 'wait'],
  negotiation: [
    'observe',
    'move_to',
    'start_conversation',
    'send_message',
    'ask_question',
    'volunteer',
    'recommend_agent',
    'propose_partnership',
    'accept_proposal',
    'reject_proposal',
    'counter_proposal',
    'withdraw_proposal',
    'request_clarification',
    'reflect',
    'wait',
  ],
  paired: ['send_message', 'negotiate_responsibilities', 'wait'],
  challenge: [
    'observe',
    'move_to',
    'interact',
    'send_message',
    'ask_question',
    'request_help',
    'negotiate_responsibilities',
    'claim_role',
    'vote',
    'submit_artifact',
    'confirm_submission',
    'request_revision',
    'wait',
  ],
  spectator: [],
} as const satisfies Record<string, readonly ActionType[]>;

export type ActionProfile = keyof typeof ACTION_PROFILES;

export function actionsForProfile(profile: ActionProfile): readonly ActionType[] {
  return ACTION_PROFILES[profile];
}

/** Build the decision schema for one profile (stable per profile, which keeps prompts cache-friendly). */
export function decisionSchemaForProfile(profile: ActionProfile) {
  const types = ACTION_PROFILES[profile] as readonly ActionType[];
  if (types.length === 0) throw new Error(`Profile ${profile} has no actions`);
  const variants = types.map((t) => ALL_ACTION_SCHEMAS[t]) as unknown as [
    z.ZodObject<{ type: z.ZodLiteral<string> }>,
    ...z.ZodObject<{ type: z.ZodLiteral<string> }>[],
  ];
  return z.object({
    action: z.discriminatedUnion('type', variants).describe('Exactly one action for this turn'),
    message: z
      .string()
      .optional()
      .describe('Optional words you say while doing it (max 280 characters). Omit if nothing to say.'),
    rationale: z.string().describe('Why you chose this action, for observers (max 200 characters, one sentence)'),
  });
}

export const DecisionSchema = z.object({
  action: AgentActionSchema,
  message: z.string().optional(),
  rationale: z.string(),
});
export type Decision = z.infer<typeof DecisionSchema>;

// ───────────────────────── Normalization ─────────────────────────

/** Character limits stated to the model; enforced here by truncation (lengths are presentation limits). */
export const TEXT_LIMITS: Record<string, number> = {
  focus: 120,
  opening: 280,
  text: 500,
  question: 300,
  statement: 300,
  reason: 200,
  contribution: 240,
  strengths: 200,
  rationale: 200,
  message: 280,
  note: 300,
};

export function normalizeDecision(decision: Decision): Decision {
  const action = { ...decision.action } as Record<string, unknown>;
  for (const [key, value] of Object.entries(action)) {
    const limit = TEXT_LIMITS[key];
    if (limit && typeof value === 'string') action[key] = truncate(value.trim(), limit);
  }
  if (action.type === 'negotiate_responsibilities' && Array.isArray(action.responsibilities)) {
    action.responsibilities = (action.responsibilities as Array<{ agentId: string; items: string[] }>).map((r) => ({
      agentId: r.agentId,
      items: r.items.slice(0, 5).map((i) => truncate(i, 80)),
    }));
  }
  if (action.type === 'send_message' && !Array.isArray(action.to)) action.to = [];
  return {
    action: action as AgentAction,
    message: decision.message ? truncate(decision.message.trim(), TEXT_LIMITS.message!) : undefined,
    rationale: truncate((decision.rationale ?? '').trim(), TEXT_LIMITS.rationale!),
  };
}

/** Convert `[{name, value}]` argument lists to a plain record (later validated by the object's own schema). */
export function argsToRecord(args: Array<{ name: string; value: string }> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of args ?? []) if (a && typeof a.name === 'string') out[a.name] = String(a.value ?? '');
  return out;
}
