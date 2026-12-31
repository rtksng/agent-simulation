import { Inject, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { redactEventForSpectator, type SimulationEvent } from '@pixel/shared';
import { APP_CONFIG, webOrigins, type AppConfig } from '../config';
import { parseCookies, SESSION_COOKIE, verifySession, type Role } from '../common/auth';
import { RunsService } from '../services/runs.service';

/**
 * Live feed (namespace /sim): replays missed events, then streams new ones in ≤100 ms batches. Spectators receive
 * redacted events (no private message text, proposal contents or reflections); administrators receive everything.
 */
@WebSocketGateway({ namespace: '/sim', cors: { origin: webOrigins(process.env.WEB_ORIGIN), credentials: true } })
export class SimGateway implements OnGatewayConnection, OnModuleInit, OnModuleDestroy {
  @WebSocketServer() server!: Namespace;
  private readonly logger = new Logger('SimGateway');
  private readonly pending = new Map<string, SimulationEvent[]>();
  private timers: Array<ReturnType<typeof setInterval>> = [];

  constructor(
    private readonly runs: RunsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.runs.onEvents((runId, events) => {
      const list = this.pending.get(runId) ?? [];
      list.push(...events);
      this.pending.set(runId, list);
    });
    this.timers.push(setInterval(() => this.flush(), 100));
    this.timers.push(setInterval(() => this.tickUsage(), 1000));
  }

  onModuleDestroy(): void {
    for (const t of this.timers) clearInterval(t);
  }

  handleConnection(socket: Socket): void {
    const cookies = parseCookies(socket.handshake.headers.cookie);
    socket.data.role = verifySession(cookies[SESSION_COOKIE], this.config.SESSION_SECRET) satisfies Role;
  }

  private room(runId: string, role: Role): string {
    return `run:${runId}:${role}`;
  }

  @SubscribeMessage('run:subscribe')
  async subscribe(@ConnectedSocket() socket: Socket, @MessageBody() body: { runId?: string; sinceSeq?: number }) {
    const runId = String(body?.runId ?? '');
    if (!/^run_[a-z0-9]+$/i.test(runId)) return { ok: false, error: 'invalid run id' };
    const role: Role = socket.data.role === 'admin' ? 'admin' : 'spectator';
    await socket.join(this.room(runId, role));
    // Catch up from the persisted log (zero model calls), in pages.
    let from = Math.max(1, Number(body?.sinceSeq ?? 0) + 1);
    for (let i = 0; i < 50; i++) {
      const page = await this.runs.events(runId, from, 2000, role);
      if (page.events.length) socket.emit('sim:events', { runId, events: page.events });
      if (page.nextSeq === from || page.nextSeq > page.lastSeq) break;
      from = page.nextSeq;
    }
    if (this.runs.isLive(runId)) socket.emit('sim:status', this.runs.runtime(runId).status());
    return { ok: true, live: this.runs.isLive(runId) };
  }

  @SubscribeMessage('run:unsubscribe')
  async unsubscribe(@ConnectedSocket() socket: Socket, @MessageBody() body: { runId?: string }) {
    const runId = String(body?.runId ?? '');
    await socket.leave(this.room(runId, 'admin'));
    await socket.leave(this.room(runId, 'spectator'));
    return { ok: true };
  }

  private flush(): void {
    for (const [runId, events] of this.pending) {
      if (!events.length) continue;
      this.pending.set(runId, []);
      this.server.to(this.room(runId, 'admin')).emit('sim:events', { runId, events });
      const redacted = events.map(redactEventForSpectator).filter(Boolean);
      if (redacted.length) this.server.to(this.room(runId, 'spectator')).emit('sim:events', { runId, events: redacted });
      if (events.some((e) => e.type === 'run.status_changed' || e.type === 'challenge.phase_changed' || e.type === 'run.speed_changed') && this.runs.isLive(runId)) {
        const status = this.runs.runtime(runId).status();
        this.server.to(this.room(runId, 'admin')).to(this.room(runId, 'spectator')).emit('sim:status', status);
      }
      for (const e of events) {
        if (e.type === 'budget.exhausted' || e.type === 'negotiation.stalled') {
          const message = e.type === 'budget.exhausted' ? 'Budget limit reached: paid requests are paused until a new limit is approved.' : 'Negotiation stalled: extend it or proceed with unresolved pairings.';
          this.server.to(this.room(runId, 'admin')).emit('sim:alert', { runId, level: 'warning', code: e.type, message });
        }
      }
    }
  }

  private tickUsage(): void {
    for (const runId of this.runs.liveRunIds()) {
      const t = this.runs.ticker(runId);
      const rt = this.runs.runtime(runId);
      const payload = { runId, ...t, remainingBudgetUsd: null as number | null, inFlight: rt.gateway.activeRequests, mock: rt.gateway.mode === 'mock' };
      void rt.gateway.ledger.scope(`tournament:${runId}`).then((s) => {
        if (s && s.limitUsd !== null) payload.remainingBudgetUsd = Math.max(0, s.limitUsd - s.spentUsd - s.reservedUsd);
        this.server.to(this.room(runId, 'admin')).to(this.room(runId, 'spectator')).emit('sim:usage', payload);
      });
    }
  }
}
