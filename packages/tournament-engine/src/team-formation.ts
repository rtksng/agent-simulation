import { deterministicId, newId, truncate, type EventDraft, type NegotiationLimits, type ProposalPayload } from '@pixel/shared';

/**
 * Autonomous dynamic team formation (spec §12, docs/07 §3). The engine only enforces constraints: exactly two
 * members, mutual consent, one team per agent per challenge. It never ranks agents or assigns partners.
 */

export type ProposalStatus = 'open' | 'accepted' | 'rejected' | 'countered' | 'withdrawn' | 'invalidated' | 'expired';

export interface ProposalRecord extends ProposalPayload {
  status: ProposalStatus;
}

export interface Terms {
  contribution: string;
  strengths: string;
  rationale: string;
}

export type FormationResult =
  | { ok: true; events: EventDraft[]; trigger: string[]; proposal?: ProposalRecord; team?: { teamId: string; members: [string, string] } }
  | { ok: false; reason: string };

export class TeamFormation {
  readonly proposals = new Map<string, ProposalRecord>();
  /** Reservation table: agent → team (the transactional core). */
  private readonly reservedBy = new Map<string, string>();
  private readonly teamList: Array<{ teamId: string; members: [string, string]; proposalId: string }> = [];
  private readonly counters = new Map<string, { proposals: number; counters: number }>();
  private closed = false;

  constructor(
    readonly challengeNumber: number,
    readonly survivors: string[],
    private limits: NegotiationLimits,
    private readonly runId = 'run',
  ) {}

  setLimits(limits: NegotiationLimits): void {
    this.limits = limits;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  teamOf(agentId: string): string | null {
    return this.reservedBy.get(agentId) ?? null;
  }

  teams(): Array<{ teamId: string; members: [string, string] }> {
    return this.teamList.map((t) => ({ teamId: t.teamId, members: t.members }));
  }

  unpaired(): string[] {
    return this.survivors.filter((a) => !this.reservedBy.has(a));
  }

  isComplete(): boolean {
    return this.unpaired().length === 0;
  }

  openFor(agentId: string): { incoming: ProposalRecord[]; outgoing: ProposalRecord[] } {
    const open = [...this.proposals.values()].filter((p) => p.status === 'open');
    return { incoming: open.filter((p) => p.to === agentId), outgoing: open.filter((p) => p.from === agentId) };
  }

  stats(agentId: string): { proposals: number; counters: number } {
    return this.counters.get(agentId) ?? { proposals: 0, counters: 0 };
  }

  private bump(agentId: string, key: 'proposals' | 'counters'): void {
    const s = this.stats(agentId);
    this.counters.set(agentId, { ...s, [key]: s[key] + 1 });
  }

  private checkParticipant(agentId: string): string | null {
    if (this.closed) return 'Negotiation for this challenge is closed.';
    if (!this.survivors.includes(agentId)) return 'You are not competing in this challenge.';
    if (this.reservedBy.has(agentId)) return 'You already have a partner for this challenge.';
    return null;
  }

  propose(from: string, to: string, terms: Terms, counterOf?: string): FormationResult {
    const e1 = this.checkParticipant(from);
    if (e1) return { ok: false, reason: e1 };
    if (from === to) return { ok: false, reason: 'You cannot partner with yourself.' };
    if (!this.survivors.includes(to)) return { ok: false, reason: `${to} is not competing in this challenge.` };
    if (this.reservedBy.has(to)) return { ok: false, reason: `${to} already has a partner.` };
    const { outgoing } = this.openFor(from);
    if (!counterOf && outgoing.length >= this.limits.openProposalsPerAgent)
      return { ok: false, reason: `You already have ${outgoing.length} open proposals; withdraw one first.` };
    if (outgoing.some((p) => p.to === to)) return { ok: false, reason: `You already have an open proposal to ${to}.` };
    const reverse = [...this.proposals.values()].find((p) => p.status === 'open' && p.from === to && p.to === from);
    if (reverse && !counterOf) return { ok: false, reason: `${to} has already proposed to you (${reverse.proposalId}); accept, reject or counter it.` };
    const proposal: ProposalRecord = {
      proposalId: newId('prop'),
      challengeNumber: this.challengeNumber,
      from,
      to,
      contribution: truncate(terms.contribution, 240),
      strengths: truncate(terms.strengths, 200),
      rationale: truncate(terms.rationale, 200),
      counterOf,
      status: 'open',
    };
    this.proposals.set(proposal.proposalId, proposal);
    if (!counterOf) this.bump(from, 'proposals');
    const { status: _s, ...payload } = proposal;
    return {
      ok: true,
      proposal,
      trigger: [to],
      events: [{ type: 'proposal.created', payload, actor: { kind: 'agent', id: from }, visibility: { scope: 'private', agentIds: [from, to] } }],
    };
  }

  private openAddressedTo(by: string, proposalId: string): ProposalRecord | string {
    const p = this.proposals.get(proposalId);
    if (!p) return `There is no proposal ${proposalId}.`;
    if (p.status !== 'open') return `Proposal ${proposalId} is no longer open (${p.status}).`;
    if (p.to !== by) return 'That proposal is not addressed to you.';
    return p;
  }

  /** Atomic acceptance: succeeds only if both parties are still unreserved. */
  accept(by: string, proposalId: string, message?: string): FormationResult {
    const p = this.openAddressedTo(by, proposalId);
    if (typeof p === 'string') return { ok: false, reason: p };
    if (this.closed) return { ok: false, reason: 'Negotiation for this challenge is closed.' };
    // ── critical section (single writer; mirrored by a UNIQUE constraint in PostgreSQL) ──
    if (this.reservedBy.has(p.from) || this.reservedBy.has(p.to)) {
      p.status = 'invalidated';
      return { ok: false, reason: `${this.reservedBy.has(p.from) ? p.from : p.to} has already committed to another partner.` };
    }
    const members = [p.from, p.to].sort() as [string, string];
    const teamId = deterministicId('team', this.runId, this.challengeNumber, ...members);
    this.reservedBy.set(p.from, teamId);
    this.reservedBy.set(p.to, teamId);
    this.teamList.push({ teamId, members, proposalId });
    p.status = 'accepted';
    // ── end critical section ──
    const events: EventDraft[] = [
      { type: 'proposal.accepted', payload: { proposalId, by, message }, actor: { kind: 'agent', id: by }, visibility: { scope: 'private', agentIds: [p.from, p.to] } },
      { type: 'team.formed', payload: { teamId, challengeNumber: this.challengeNumber, members, proposalId }, actor: { kind: 'system' } },
    ];
    const trigger = new Set<string>([p.from]);
    // Any other open proposal involving either member is now void; affected agents are informed.
    for (const other of this.proposals.values()) {
      if (other.status !== 'open') continue;
      if ([other.from, other.to].some((a) => a === p.from || a === p.to)) {
        other.status = 'invalidated';
        events.push({
          type: 'proposal.invalidated',
          payload: { proposalId: other.proposalId, reason: 'party_committed' },
          visibility: { scope: 'private', agentIds: [other.from, other.to] },
        });
        for (const a of [other.from, other.to]) if (a !== p.from && a !== p.to) trigger.add(a);
      }
    }
    return { ok: true, events, trigger: [...trigger], team: { teamId, members } };
  }

  reject(by: string, proposalId: string, reason: string): FormationResult {
    const p = this.openAddressedTo(by, proposalId);
    if (typeof p === 'string') return { ok: false, reason: p };
    p.status = 'rejected';
    return {
      ok: true,
      trigger: [p.from],
      events: [{ type: 'proposal.rejected', payload: { proposalId, by, reason: truncate(reason, 200) }, actor: { kind: 'agent', id: by }, visibility: { scope: 'private', agentIds: [p.from, p.to] } }],
    };
  }

  counter(by: string, proposalId: string, terms: Pick<Terms, 'contribution' | 'rationale'>): FormationResult {
    const p = this.openAddressedTo(by, proposalId);
    if (typeof p === 'string') return { ok: false, reason: p };
    if (this.stats(by).counters >= this.limits.counterProposalsPerAgent) return { ok: false, reason: 'You have no counter-proposals left in this negotiation.' };
    p.status = 'countered';
    const created = this.propose(by, p.from, { contribution: terms.contribution, strengths: p.strengths, rationale: terms.rationale }, proposalId);
    if (!created.ok) {
      p.status = 'open';
      return created;
    }
    this.bump(by, 'counters');
    return {
      ok: true,
      proposal: created.proposal,
      trigger: [p.from],
      events: [
        { type: 'proposal.countered', payload: { proposalId, by, counterProposalId: created.proposal!.proposalId }, actor: { kind: 'agent', id: by }, visibility: { scope: 'private', agentIds: [p.from, p.to] } },
        ...created.events,
      ],
    };
  }

  withdraw(by: string, proposalId: string, reason?: string): FormationResult {
    const p = this.proposals.get(proposalId);
    if (!p || p.status !== 'open') return { ok: false, reason: `Proposal ${proposalId} is not open.` };
    if (p.from !== by) return { ok: false, reason: 'You can only withdraw your own proposals.' };
    p.status = 'withdrawn';
    return {
      ok: true,
      trigger: [],
      events: [{ type: 'proposal.withdrawn', payload: { proposalId, by, reason }, actor: { kind: 'agent', id: by }, visibility: { scope: 'private', agentIds: [p.from, p.to] } }],
    };
  }

  clarify(by: string, proposalId: string, question: string): FormationResult {
    const p = this.proposals.get(proposalId);
    if (!p || p.status !== 'open') return { ok: false, reason: `Proposal ${proposalId} is not open.` };
    if (p.from !== by && p.to !== by) return { ok: false, reason: 'That proposal does not involve you.' };
    const other = p.from === by ? p.to : p.from;
    return {
      ok: true,
      trigger: [other],
      events: [
        {
          type: 'proposal.clarification_requested',
          payload: { proposalId, by, question: truncate(question, 300) },
          actor: { kind: 'agent', id: by },
          visibility: { scope: 'private', agentIds: [p.from, p.to] },
        },
      ],
    };
  }

  /** Close negotiation: expire all open proposals. Returns the expiry events. */
  close(): EventDraft[] {
    this.closed = true;
    const events: EventDraft[] = [];
    for (const p of this.proposals.values()) {
      if (p.status !== 'open') continue;
      p.status = 'expired';
      events.push({ type: 'proposal.expired', payload: { proposalId: p.proposalId, reason: 'negotiation_closed' }, visibility: { scope: 'private', agentIds: [p.from, p.to] } });
    }
    return events;
  }

  /** Re-open after an administrator extends the negotiation budget. */
  reopen(): void {
    this.closed = false;
  }
}
