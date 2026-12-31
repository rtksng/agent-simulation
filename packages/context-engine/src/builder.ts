import { decisionSchemaForProfile, neutralizeMarkup, truncate, type ActionProfile } from '@pixel/shared';
import { estimateTokens, trimToTokens } from '@pixel/token-management';
import type { SystemBlock } from '@pixel/claude-gateway';
import { CORE_RULES, phaseGuide } from './prompts';

/**
 * Per-agent decision context (docs/06 §5–6). Layout: [core rules | phase brief] shared by many agents and cached,
 * then the private agent identity block (cached only when reuse is expected), then one dynamic user message.
 * Everything passed in must already be filtered to what THIS agent may know; the builder adds nothing else.
 */

export interface ContextBudgets {
  scenario: number;
  conversation: number;
  memories: number;
  observation: number;
  social: number;
}

export const DEFAULT_CONTEXT_BUDGETS: ContextBudgets = { scenario: 500, conversation: 600, memories: 350, observation: 450, social: 300 };

export interface ObservationItem {
  simTime: number;
  text: string;
  /** Text authored by someone else (wrapped as untrusted). */
  untrusted?: boolean;
  eventId?: string;
}

export interface VisibleObjectView {
  id: string;
  name: string;
  state: Record<string, unknown>;
  actions: Array<{ name: string; args: ReadonlyArray<{ name: string; type: string; options?: readonly string[]; required?: boolean; description: string }>; usesLeft?: number }>;
}

export interface DecisionContextInput {
  agent: { agentId: string; displayName: string; compactSummary: string; workingStyle: string; goals?: string[] };
  profile: ActionProfile;
  phase: {
    title: string;
    /** Stable, agent-independent description of the phase (e.g. the challenge brief). */
    brief: string;
  };
  situation: {
    clock: string;
    location: string;
    status: string;
    teammate?: { id: string; name: string } | null;
    role?: string | null;
    limits: Record<string, number | string>;
  };
  observation: ObservationItem[];
  environment?: {
    objects?: VisibleObjectView[];
    nearbyAgents?: Array<{ id: string; name: string; activity: string }>;
    locations?: Array<{ id: string; label: string }>;
    privateView?: string;
    draft?: string;
    notes?: string[];
    pendingArtifact?: { artifactId: string; by: string; summary: string } | null;
  };
  conversation: Array<{ from: string; fromName: string; channel: string; kind: string; text: string; self: boolean }>;
  proposals?: {
    incoming: Array<{ proposalId: string; from: string; fromName: string; contribution: string; strengths: string; rationale: string }>;
    outgoing: Array<{ proposalId: string; to: string; toName: string }>;
  };
  candidates?: Array<{ agentId: string; name: string; publicSummary: string; available: boolean; history?: string }>;
  memories: string[];
  relationships: string[];
  recentActions?: Array<{ action: string; result: string; ok: boolean }>;
  commitments?: string[];
  budgets?: Partial<ContextBudgets>;
}

export interface BuiltContext {
  system: SystemBlock[];
  user: string;
  schema: ReturnType<typeof decisionSchemaForProfile>;
  sectionTokens: Record<string, number>;
}

function untrusted(text: string, source: string): string {
  return `<untrusted source="${source}">${neutralizeMarkup(text)}</untrusted>`;
}

function fmtArgs(args: VisibleObjectView['actions'][number]['args']): string {
  return args
    .map((a) => `${a.name}${a.required === false ? '?' : ''}${a.options?.length ? `=${a.options.join('|')}` : `:${a.type}`}`)
    .join(', ');
}

function compactState(state: Record<string, unknown>): string {
  const s = JSON.stringify(state);
  return s === '{}' ? '' : ` state=${truncate(s, 220)}`;
}

export function buildDecisionContext(input: DecisionContextInput): BuiltContext {
  const b = { ...DEFAULT_CONTEXT_BUDGETS, ...(input.budgets ?? {}) };
  const sectionTokens: Record<string, number> = {};

  const phaseBlock = `${input.phase.title}\n\n${phaseGuide(input.profile)}\n\n${input.phase.brief}`.trim();
  const identity = [
    `YOUR IDENTITY: you are ${input.agent.displayName} (agent id ${input.agent.agentId}).`,
    'The profile below is an interpretation of your own questionnaire answers. Let it shape how you think, decide, communicate and collaborate.',
    '',
    input.agent.compactSummary.trim(),
    '',
    `Working with a partner: ${input.agent.workingStyle.trim()}`,
    'Your general objectives: do well in each challenge together with your partner, treat others fairly, learn from experience, and keep your commitments.',
  ].join('\n');
  const system: SystemBlock[] = [
    { text: CORE_RULES, cache: 'shared' },
    { text: phaseBlock, cache: 'shared' },
    { text: identity, cache: 'agent' },
  ];

  const parts: string[] = [];
  const s = input.situation;
  const limits = Object.entries(s.limits)
    .map(([k, v]) => `${k}: ${v}`)
    .join('; ');
  parts.push(
    `<situation>\nTime: ${s.clock}. Location: ${s.location}. Status: ${s.status}.${s.teammate ? ` Teammate: ${s.teammate.name} (${s.teammate.id}).` : ''}${s.role ? ` Your role: ${s.role}.` : ''}\nLimits left — ${limits || 'none'}.${input.agent.goals?.length ? `\nYour current goals: ${input.agent.goals.join(' | ')}` : ''}${input.commitments?.length ? `\nYour commitments: ${input.commitments.join(' | ')}` : ''}\n</situation>`,
  );

  if (input.observation.length) {
    const lines = input.observation.map((o) => `- ${o.untrusted ? untrusted(o.text, 'event') : o.text}`);
    const text = trimToTokens(lines.reverse().join('\n'), b.observation).split('\n').reverse().join('\n');
    sectionTokens.observation = estimateTokens(text);
    parts.push(`<new_since_your_last_turn>\n${text}\n</new_since_your_last_turn>`);
  } else {
    parts.push('<new_since_your_last_turn>\nNothing new.\n</new_since_your_last_turn>');
  }

  if (input.recentActions?.length) {
    parts.push(
      `<your_recent_actions>\n${input.recentActions
        .slice(-5)
        .map((a) => `- ${a.action} → ${a.ok ? '' : 'FAILED: '}${truncate(a.result, 220)}`)
        .join('\n')}\n</your_recent_actions>`,
    );
  }

  const env = input.environment;
  if (env) {
    const lines: string[] = [];
    if (env.privateView) lines.push(env.privateView.trim());
    if (env.objects?.length) {
      lines.push('Objects you can use (interact objectId action args):');
      for (const o of env.objects) {
        const acts = o.actions.map((a) => `${a.name}(${fmtArgs(a.args)})${a.usesLeft !== undefined ? ` [${a.usesLeft} left]` : ''}`).join('; ');
        lines.push(`- ${o.id} "${o.name}"${compactState(o.state)} :: ${acts}`);
      }
    }
    if (env.draft) lines.push(env.draft.trim());
    if (env.pendingArtifact) lines.push(`Pending deliverable ${env.pendingArtifact.artifactId} submitted by ${env.pendingArtifact.by}: ${env.pendingArtifact.summary}`);
    if (env.notes?.length) lines.push(`Your private notes:\n${env.notes.map((n) => `- ${untrusted(n, 'document')}`).join('\n')}`);
    if (env.nearbyAgents?.length) lines.push(`Residents nearby: ${env.nearbyAgents.map((a) => `${a.name} (${a.id}, ${a.activity})`).join(', ')}`);
    if (env.locations?.length) lines.push(`Places: ${env.locations.map((l) => `${l.id} (${l.label})`).join(', ')}`);
    const text = trimToTokens(lines.join('\n'), b.scenario + (env.objects?.length ? 600 : 0));
    sectionTokens.environment = estimateTokens(text);
    parts.push(`<environment>\n${text}\n</environment>`);
  }

  if (input.conversation.length) {
    const lines = input.conversation.map((m) =>
      m.self ? `- you (${m.channel}): ${neutralizeMarkup(m.text)}` : `- ${m.fromName} (${m.from}, ${m.channel}${m.kind !== 'chat' ? `, ${m.kind}` : ''}): ${untrusted(m.text, 'agent_message')}`,
    );
    const text = trimToTokens(lines.reverse().join('\n'), b.conversation).split('\n').reverse().join('\n');
    sectionTokens.conversation = estimateTokens(text);
    parts.push(`<recent_conversation>\n${text}\n</recent_conversation>`);
  }

  if (input.proposals && (input.proposals.incoming.length || input.proposals.outgoing.length)) {
    const lines: string[] = [];
    for (const p of input.proposals.incoming)
      lines.push(
        `- INCOMING ${p.proposalId} from ${p.fromName} (${p.from}): contribution ${untrusted(p.contribution, 'proposal')}; strengths ${untrusted(p.strengths, 'proposal')}; why ${untrusted(p.rationale, 'proposal')}`,
      );
    for (const p of input.proposals.outgoing) lines.push(`- OUTGOING ${p.proposalId} to ${p.toName} (${p.to}) — awaiting answer`);
    parts.push(`<open_proposals>\n${lines.join('\n')}\n</open_proposals>`);
  }

  if (input.candidates?.length) {
    const lines = input.candidates.map(
      (c) => `- ${c.name} (${c.agentId})${c.available ? '' : ' [already paired]'}: ${untrusted(c.publicSummary, 'public_profile')}${c.history ? ` | your history: ${c.history}` : ''}`,
    );
    const text = trimToTokens(lines.join('\n'), b.social + 400);
    sectionTokens.candidates = estimateTokens(text);
    parts.push(`<potential_partners>\n${text}\n</potential_partners>`);
  }

  if (input.memories.length) {
    const text = trimToTokens(input.memories.map((m) => `- ${m}`).join('\n'), b.memories);
    sectionTokens.memories = estimateTokens(text);
    parts.push(`<your_memories>\n${text}\n</your_memories>`);
  }

  if (input.relationships.length && !input.candidates?.length) {
    const text = trimToTokens(input.relationships.map((r) => `- ${r}`).join('\n'), b.social);
    sectionTokens.relationships = estimateTokens(text);
    parts.push(`<relationships>\n${text}\n</relationships>`);
  }

  parts.push('Decide your single next action now. Use only ids that appear above.');
  const user = parts.join('\n\n');
  sectionTokens.user = estimateTokens(user);
  sectionTokens.system = system.reduce((a, x) => a + estimateTokens(x.text), 0);
  return { system, user, schema: decisionSchemaForProfile(input.profile), sectionTokens };
}
