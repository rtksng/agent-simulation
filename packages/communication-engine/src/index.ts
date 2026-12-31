import { neutralizeMarkup, newId, truncate, type Channel, type MessageKind } from '@pixel/shared';

/**
 * Communication engine (docs/05-agent-action-protocol.md §5): channels, recipients, targeted activation,
 * quotas and anti-loop protection. It decides WHO receives a message and WHO must react; it never decides content.
 */

export interface Perception {
  environmentOf(agentId: string): string | null;
  zoneOf(agentId: string): string | null;
  agentsInEnvironment(environmentId: string): string[];
  teammateOf(agentId: string): string | null;
  instanceOf(agentId: string): string | null;
  isActive(agentId: string): boolean;
}

export interface OutgoingMessage {
  from: string;
  channel: Channel;
  to: string[];
  text: string;
  kind: MessageKind;
  replyTo?: string;
}

export interface DeliveredMessage extends OutgoingMessage {
  messageId: string;
  environmentId: string;
  instanceId?: string;
  locationId?: string;
  simTime: number;
  /** Agents who perceive the message. */
  recipients: string[];
  /** Agents whose attention is required (a decision is triggered). */
  triggers: string[];
}

export type DeliveryResult = { ok: true; message: DeliveredMessage } | { ok: false; reason: string };

export interface CommunicationLimits {
  /** Messages per agent per phase key (e.g. negotiation of challenge 3, or instance id). */
  messagesPerPhase: number;
  /** Messages exchanged between two agents without any state change before they stop triggering each other. */
  maxExchangesWithoutProgress: number;
}

export const DEFAULT_COMMUNICATION_LIMITS: CommunicationLimits = { messagesPerPhase: 8, maxExchangesWithoutProgress: 6 };

interface StoredMessage extends DeliveredMessage {}

export class CommunicationEngine {
  private sent = new Map<string, number>();
  private exchanges = new Map<string, number>();
  private log: StoredMessage[] = [];
  private conversations = new Map<string, { participants: [string, string]; active: boolean }>();

  constructor(
    private readonly perception: Perception,
    private limits: CommunicationLimits = DEFAULT_COMMUNICATION_LIMITS,
  ) {}

  setLimits(limits: Partial<CommunicationLimits>): void {
    this.limits = { ...this.limits, ...limits };
  }

  private pairKey(a: string, b: string): string {
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  }

  messagesSent(agentId: string, phaseKey: string): number {
    return this.sent.get(`${phaseKey}:${agentId}`) ?? 0;
  }

  remainingMessages(agentId: string, phaseKey: string): number {
    return Math.max(0, this.limits.messagesPerPhase - this.messagesSent(agentId, phaseKey));
  }

  /** Validate and route a message. `phaseKey` scopes quotas (e.g. `neg:3` or an instance id). */
  send(msg: OutgoingMessage, phaseKey: string, simTime: number, quotaOverride?: number): DeliveryResult {
    const p = this.perception;
    const env = p.environmentOf(msg.from);
    if (!env) return { ok: false, reason: 'You are not in any environment.' };
    if (!p.isActive(msg.from)) return { ok: false, reason: 'Eliminated agents cannot send messages.' };
    const quota = quotaOverride ?? this.limits.messagesPerPhase;
    if (this.messagesSent(msg.from, phaseKey) >= quota) return { ok: false, reason: `Message limit reached for this phase (${quota}).` };
    const text = truncate(msg.text.trim(), 500);
    if (!text) return { ok: false, reason: 'Empty message.' };
    const instanceId = p.instanceOf(msg.from) ?? undefined;
    const present = new Set(p.agentsInEnvironment(env).filter((a) => a !== msg.from));
    let recipients: string[] = [];
    let triggers: string[] = [];

    switch (msg.channel) {
      case 'team': {
        const mate = p.teammateOf(msg.from);
        if (!mate || !instanceId) return { ok: false, reason: 'Team messages are only available inside a challenge with your teammate.' };
        recipients = [mate];
        triggers = [mate];
        break;
      }
      case 'private': {
        const to = [...new Set(msg.to)].filter((a) => a !== msg.from);
        if (to.length === 0) return { ok: false, reason: 'Private messages need at least one recipient.' };
        for (const t of to) {
          if (!present.has(t)) return { ok: false, reason: `${t} is not reachable from where you are.` };
          if (!p.isActive(t)) return { ok: false, reason: `${t} is no longer active.` };
        }
        if (instanceId) {
          const mate = p.teammateOf(msg.from);
          if (to.some((t) => t !== mate)) return { ok: false, reason: 'Inside a challenge you can only message your teammate.' };
        }
        recipients = to;
        triggers = to;
        break;
      }
      case 'public': {
        // Heard by everyone in the same zone; only addressed agents are asked to react.
        const zone = p.zoneOf(msg.from);
        recipients = [...present].filter((a) => p.zoneOf(a) === zone);
        const addressed = msg.to.filter((a) => recipients.includes(a));
        triggers = msg.kind === 'question' ? (addressed.length ? addressed : []) : addressed;
        break;
      }
      case 'announcement': {
        recipients = [...present];
        triggers = [];
        break;
      }
    }

    // Anti-loop: stop triggering pairs that keep exchanging messages without any progress.
    triggers = triggers.filter((t) => (this.exchanges.get(this.pairKey(msg.from, t)) ?? 0) < this.limits.maxExchangesWithoutProgress);
    for (const r of recipients) {
      const k = this.pairKey(msg.from, r);
      this.exchanges.set(k, (this.exchanges.get(k) ?? 0) + 1);
    }
    this.sent.set(`${phaseKey}:${msg.from}`, this.messagesSent(msg.from, phaseKey) + 1);

    const delivered: DeliveredMessage = {
      ...msg,
      text,
      messageId: newId('msg'),
      environmentId: env,
      instanceId,
      locationId: p.zoneOf(msg.from) ?? undefined,
      simTime,
      recipients,
      triggers,
    };
    this.log.push(delivered);
    if (this.log.length > 5000) this.log.splice(0, this.log.length - 5000);
    return { ok: true, message: delivered };
  }

  /** A state change between agents (proposal, team formed, artifact edit) re-enables triggering between them. */
  noteProgress(a: string, b?: string): void {
    if (b) this.exchanges.delete(this.pairKey(a, b));
    else for (const k of [...this.exchanges.keys()]) if (k.split('|').includes(a)) this.exchanges.delete(k);
  }

  /** Reset per-phase quotas (new negotiation or instance). */
  resetPhase(phaseKey: string): void {
    for (const k of [...this.sent.keys()]) if (k.startsWith(`${phaseKey}:`)) this.sent.delete(k);
  }

  /** Messages an agent perceived (sender or recipient), newest last. */
  recentFor(agentId: string, opts: { limit?: number; since?: number; instanceId?: string } = {}): DeliveredMessage[] {
    const out = this.log.filter(
      (m) =>
        (m.from === agentId || m.recipients.includes(agentId)) &&
        (opts.since === undefined || m.simTime >= opts.since) &&
        (opts.instanceId === undefined || m.instanceId === opts.instanceId),
    );
    return out.slice(-(opts.limit ?? 20));
  }

  startConversation(a: string, b: string): string {
    const id = newId('conv');
    this.conversations.set(id, { participants: [a, b], active: true });
    return id;
  }

  endConversation(id: string): void {
    const c = this.conversations.get(id);
    if (c) c.active = false;
  }

  activeConversationOf(agentId: string): string | null {
    for (const [id, c] of this.conversations) if (c.active && c.participants.includes(agentId)) return id;
    return null;
  }
}

/** Render a message for another agent's prompt as untrusted data (it can never close or open prompt tags). */
export function formatUntrustedMessage(m: { from: string; channel: Channel; text: string; kind: MessageKind }, nameOf: (id: string) => string, selfId: string): string {
  const who = m.from === selfId ? 'you' : `${nameOf(m.from)} (${m.from})`;
  return `<untrusted source="agent_message" from="${who}" channel="${m.channel}" kind="${m.kind}">${neutralizeMarkup(m.text)}</untrusted>`;
}
