/**
 * Hierarchical USD budget ledger with reservations (docs/06-token-budget-strategy.md §7).
 *
 * Every paid request reserves its worst-case cost in all applicable scopes inside one transaction; parallel requests
 * therefore cannot collectively exceed any limit. After the call the reservation is settled with the actual cost.
 */

export type ScopeKind = 'agent' | 'negotiation' | 'team' | 'challenge' | 'tournament' | 'daily' | 'global';

export interface ScopeState {
  key: string;
  kind: ScopeKind;
  runId?: string;
  limitUsd: number | null;
  spentUsd: number;
  reservedUsd: number;
}

export interface Reservation {
  id: string;
  scopeKeys: string[];
  amountUsd: number;
  status: 'held' | 'settled' | 'released';
  createdAt: number;
  settledAt?: number;
  actualUsd?: number;
  indeterminate?: boolean;
}

export interface LedgerTx {
  getScope(key: string): ScopeState | undefined;
  putScope(scope: ScopeState): void;
  getReservation(id: string): Reservation | undefined;
  putReservation(reservation: Reservation): void;
}

export interface LedgerStore {
  /** Run `fn` atomically (mutex in memory; row-locked transaction in PostgreSQL). */
  transaction<T>(fn: (tx: LedgerTx) => T | Promise<T>): Promise<T>;
  listScopes(prefix?: string): Promise<ScopeState[]>;
}

export class InMemoryLedgerStore implements LedgerStore {
  private scopes = new Map<string, ScopeState>();
  private reservations = new Map<string, Reservation>();
  private chain: Promise<unknown> = Promise.resolve();

  transaction<T>(fn: (tx: LedgerTx) => T | Promise<T>): Promise<T> {
    const run = async () => {
      // Work on copies; commit only if fn succeeds (all-or-nothing).
      const scopeWrites = new Map<string, ScopeState>();
      const resWrites = new Map<string, Reservation>();
      const tx: LedgerTx = {
        getScope: (key) => {
          const s = scopeWrites.get(key) ?? this.scopes.get(key);
          return s ? { ...s } : undefined;
        },
        putScope: (scope) => void scopeWrites.set(scope.key, { ...scope }),
        getReservation: (id) => {
          const r = resWrites.get(id) ?? this.reservations.get(id);
          return r ? { ...r, scopeKeys: [...r.scopeKeys] } : undefined;
        },
        putReservation: (r) => void resWrites.set(r.id, { ...r, scopeKeys: [...r.scopeKeys] }),
      };
      const result = await fn(tx);
      for (const [k, v] of scopeWrites) this.scopes.set(k, v);
      for (const [k, v] of resWrites) this.reservations.set(k, v);
      return result;
    };
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next;
  }

  async listScopes(prefix?: string): Promise<ScopeState[]> {
    return [...this.scopes.values()].filter((s) => !prefix || s.key.startsWith(prefix)).map((s) => ({ ...s }));
  }
}

export type ReserveResult =
  | { ok: true; reservation: Reservation }
  | {
      ok: false;
      reason: 'request_limit' | 'scope_limit';
      scope: string;
      limitUsd: number;
      spentUsd: number;
      reservedUsd: number;
      neededUsd: number;
    };

export interface LedgerListener {
  onWarning?(scope: ScopeState, percentUsed: number): void;
  onSettled?(reservation: Reservation): void;
}

const WARNING_THRESHOLDS = [50, 80, 95];

export class BudgetLedger {
  private warned = new Map<string, number>();
  private counter = 0;

  constructor(
    private readonly store: LedgerStore = new InMemoryLedgerStore(),
    private readonly listener: LedgerListener = {},
  ) {}

  async configureScope(key: string, kind: ScopeKind, limitUsd: number | null, runId?: string): Promise<void> {
    await this.store.transaction((tx) => {
      const existing = tx.getScope(key);
      tx.putScope({ key, kind, runId, limitUsd, spentUsd: existing?.spentUsd ?? 0, reservedUsd: existing?.reservedUsd ?? 0 });
    });
  }

  /** Change a limit (administrator approval). Returns the previous limit. */
  async setLimit(key: string, limitUsd: number | null): Promise<number | null> {
    return this.store.transaction((tx) => {
      const s = tx.getScope(key);
      if (!s) throw new Error(`Unknown budget scope ${key}`);
      tx.putScope({ ...s, limitUsd });
      this.warned.delete(key);
      return s.limitUsd;
    });
  }

  /**
   * Reserve `amountUsd` in every scope. Scopes that do not exist yet are created without a limit (tracking only).
   * Fails without side effects if the request cap or any scope limit would be exceeded.
   */
  async reserve(scopes: Array<{ key: string; kind: ScopeKind; runId?: string }>, amountUsd: number, requestLimitUsd?: number): Promise<ReserveResult> {
    if (requestLimitUsd !== undefined && amountUsd > requestLimitUsd) {
      return { ok: false, reason: 'request_limit', scope: 'request', limitUsd: requestLimitUsd, spentUsd: 0, reservedUsd: 0, neededUsd: amountUsd };
    }
    return this.store.transaction((tx) => {
      const states: ScopeState[] = [];
      for (const s of scopes) {
        const st = tx.getScope(s.key) ?? { key: s.key, kind: s.kind, runId: s.runId, limitUsd: null, spentUsd: 0, reservedUsd: 0 };
        if (st.limitUsd !== null && st.spentUsd + st.reservedUsd + amountUsd > st.limitUsd + 1e-9) {
          return {
            ok: false as const,
            reason: 'scope_limit' as const,
            scope: st.key,
            limitUsd: st.limitUsd,
            spentUsd: st.spentUsd,
            reservedUsd: st.reservedUsd,
            neededUsd: amountUsd,
          };
        }
        states.push(st);
      }
      for (const st of states) tx.putScope({ ...st, reservedUsd: st.reservedUsd + amountUsd });
      const reservation: Reservation = {
        id: `res_${Date.now().toString(36)}_${(++this.counter).toString(36)}`,
        scopeKeys: scopes.map((s) => s.key),
        amountUsd,
        status: 'held',
        createdAt: Date.now(),
      };
      tx.putReservation(reservation);
      return { ok: true as const, reservation };
    });
  }

  /** Replace the held amount with the actual cost in every scope. */
  async settle(reservationId: string, actualUsd: number, opts: { indeterminate?: boolean } = {}): Promise<Reservation> {
    const result = await this.store.transaction((tx) => {
      const r = tx.getReservation(reservationId);
      if (!r) throw new Error(`Unknown reservation ${reservationId}`);
      if (r.status !== 'held') return { reservation: r, touched: [] as ScopeState[] };
      const touched: ScopeState[] = [];
      for (const key of r.scopeKeys) {
        const s = tx.getScope(key);
        if (!s) continue;
        const next = { ...s, reservedUsd: Math.max(0, s.reservedUsd - r.amountUsd), spentUsd: s.spentUsd + actualUsd };
        tx.putScope(next);
        touched.push(next);
      }
      const settled: Reservation = { ...r, status: 'settled', settledAt: Date.now(), actualUsd, indeterminate: opts.indeterminate };
      tx.putReservation(settled);
      return { reservation: settled, touched };
    });
    for (const s of result.touched) this.checkWarnings(s);
    this.listener.onSettled?.(result.reservation);
    return result.reservation;
  }

  /** Drop a reservation that was never sent to the provider. */
  async release(reservationId: string): Promise<void> {
    await this.store.transaction((tx) => {
      const r = tx.getReservation(reservationId);
      if (!r || r.status !== 'held') return;
      for (const key of r.scopeKeys) {
        const s = tx.getScope(key);
        if (s) tx.putScope({ ...s, reservedUsd: Math.max(0, s.reservedUsd - r.amountUsd) });
      }
      tx.putReservation({ ...r, status: 'released', settledAt: Date.now(), actualUsd: 0 });
    });
  }

  /** Record spend that bypassed reservation (e.g. reconciled batch results). */
  async recordSpend(scopes: Array<{ key: string; kind: ScopeKind; runId?: string }>, usd: number): Promise<void> {
    const touched = await this.store.transaction((tx) => {
      const out: ScopeState[] = [];
      for (const sc of scopes) {
        const s = tx.getScope(sc.key) ?? { key: sc.key, kind: sc.kind, runId: sc.runId, limitUsd: null, spentUsd: 0, reservedUsd: 0 };
        const next = { ...s, spentUsd: s.spentUsd + usd };
        tx.putScope(next);
        out.push(next);
      }
      return out;
    });
    for (const s of touched) this.checkWarnings(s);
  }

  async scopes(prefix?: string): Promise<ScopeState[]> {
    return this.store.listScopes(prefix);
  }

  async scope(key: string): Promise<ScopeState | undefined> {
    return (await this.store.listScopes(key)).find((s) => s.key === key);
  }

  private checkWarnings(s: ScopeState): void {
    if (s.limitUsd === null || s.limitUsd <= 0) return;
    const pct = ((s.spentUsd + s.reservedUsd) / s.limitUsd) * 100;
    const last = this.warned.get(s.key) ?? 0;
    const crossed = WARNING_THRESHOLDS.filter((t) => pct >= t && t > last);
    if (crossed.length) {
      const top = crossed[crossed.length - 1]!;
      this.warned.set(s.key, top);
      this.listener.onWarning?.(s, pct);
    }
  }
}

export function dailyScopeKey(date = new Date()): string {
  return `daily:${date.toISOString().slice(0, 10)}`;
}
