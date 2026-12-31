import { ClaudeGateway } from '@pixel/claude-gateway';
import { defaultPricingTable } from '@pixel/token-management';
import type { RunConfigInput } from '@pixel/shared';
import { SimulationRuntime, type RuntimeDeps, type RuntimeParticipant } from './runtime';

/**
 * Small fictional fixture used by tests and the headless CLI when no imported participants are available.
 * (The full fictional questionnaire dataset lives in @pixel/persona-engine's demo data.)
 */
const STYLES = [
  ['Ana', 'You plan ahead and like clear checklists; you calmly organise shared work.'],
  ['Kofi', 'You improvise, stay upbeat under pressure and enjoy rapid experiments.'],
  ['Meera', 'You analyse quietly, ask precise questions and double-check facts.'],
  ['Jun', 'You connect people, keep conversations going and notice who is left out.'],
  ['Lena', 'You mediate disagreements and look for options both sides can accept.'],
  ['Tomas', 'You take bold bets and argue for ambitious ideas.'],
  ['Priya', 'You care about craftsmanship and details, and you finish what you start.'],
  ['Sol', 'You think in big pictures and tell persuasive stories.'],
  ['Yara', 'You coach others, give encouraging feedback and share credit.'],
  ['Ben', 'You test assumptions sceptically and spot risks early.'],
  ['Ines', 'You play with creative ideas and sketch to think.'],
  ['Ravi', 'You fix practical problems fast with whatever is at hand.'],
  ['Mika', 'You learn new subjects quickly and explain them simply.'],
  ['Odile', 'You keep teams calm, steady and on schedule.'],
] as const;

export function fixtureParticipants(count = 14): RuntimeParticipant[] {
  return STYLES.slice(0, count).map(([name, style], i) => ({
    agentId: `agt_${name.toLowerCase()}`,
    participantId: `p_${String(i + 1).padStart(2, '0')}`,
    displayName: name,
    spriteKey: `fixture-${i + 1}`,
    persona: {
      compactSummary: `FIXTURE PERSONA (fictional test data). ${style} You keep your commitments and share what you learn with your partner.`,
      publicCapabilitySummary: `${name}: ${style.replace(/^You /, '').replace(/; you /g, '; ').replace(/ you /g, ' ')}`.slice(0, 300),
      workingStyle: 'Agrees on who does what early and checks in regularly.',
    },
  }));
}

export interface CreateRuntimeOptions {
  runId?: string;
  config?: Partial<RunConfigInput>;
  participants?: RuntimeParticipant[];
  gateway?: ClaudeGateway;
  deps?: Partial<RuntimeDeps>;
  fastForward?: boolean;
}

/** Convenience factory for mock runs (tests, CLI, demos). Mock mode consumes zero Claude tokens. */
export async function createMockRuntime(opts: CreateRuntimeOptions = {}): Promise<SimulationRuntime> {
  const gateway = opts.gateway ?? new ClaudeGateway({ config: { mode: 'mock', mockLatencyMs: [0, 0], maxConcurrentRequests: 8 }, pricing: defaultPricingTable() });
  const runtime = new SimulationRuntime(
    opts.runId ?? 'run_demo',
    { name: 'Mock tournament', simulationMode: 'mock', ...(opts.config ?? {}) },
    opts.participants ?? fixtureParticipants(),
    { gateway, fastForward: opts.fastForward ?? true, ...(opts.deps ?? {}) },
  );
  await runtime.initialize();
  return runtime;
}
