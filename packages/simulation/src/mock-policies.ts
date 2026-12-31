import type { Decision } from '@pixel/shared';
import { fnv1a } from '@pixel/shared';
import type { ProposalRecord } from '@pixel/tournament-engine';

/**
 * Zero-token, rule-based negotiation behaviour for MOCK MODE ONLY. These are placeholders that exercise the
 * mechanics; every decision they produce is labelled mock in events and in the UI. Live mode never uses them.
 */
export interface MockNegotiationView {
  agentId: string;
  challengeNumber: number;
  seed: number;
  decisionsMade: number;
  available: string[];
  incoming: ProposalRecord[];
  outgoing: ProposalRecord[];
  sentiment: (otherId: string) => number;
  publicSummaryOf: (id: string) => string;
}

function affinity(view: MockNegotiationView, other: string): number {
  const noise = (fnv1a(`${view.seed}|${view.challengeNumber}|${[view.agentId, other].sort().join('|')}`) % 1000) / 1000;
  return noise + view.sentiment(other) * 0.8;
}

export function mockNegotiationDecision(view: MockNegotiationView): Decision {
  if (view.incoming.length) {
    const best = [...view.incoming].sort((a, b) => affinity(view, b.from) - affinity(view, a.from))[0]!;
    // Mostly accept the most compatible proposer; occasionally decline to keep negotiations realistic.
    const declineRoll = (fnv1a(`${view.seed}|${best.proposalId}`) % 100) / 100;
    if (declineRoll < 0.15 && view.decisionsMade < 3 && view.available.length > 2) {
      return {
        action: { type: 'reject_proposal', proposalId: best.proposalId, reason: 'Mujhe lagta hai is challenge ke liye koi aur pairing better rahegi.' },
        rationale: 'Mock policy: declined to look for a closer fit.',
      };
    }
    return {
      action: { type: 'accept_proposal', proposalId: best.proposalId, message: 'Haan yaar, chalo saath mein karte hain!' },
      rationale: 'Mock policy: accepted the most compatible proposal.',
    };
  }
  if (view.outgoing.length === 0 && view.available.length) {
    const target = [...view.available].sort((a, b) => affinity(view, b) - affinity(view, a))[0]!;
    return {
      action: {
        type: 'propose_partnership',
        to: target,
        contribution: 'Aadha kaam meri zimmedari, aur planning bhi meri taraf se.',
        strengths: 'Steady aur communicative teammate (mock profile).',
        rationale: 'Hamare styles is challenge ke liye ek dusre ko complement karte hain.',
      },
      rationale: 'Mock policy: proposed to the most compatible available resident.',
    };
  }
  return { action: { type: 'wait', until: 'proposal_response' }, rationale: 'Mock policy: waiting for a reply.' };
}
