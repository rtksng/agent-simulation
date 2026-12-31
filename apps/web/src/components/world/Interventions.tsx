'use client';

import { useState } from 'react';
import type { WorldState } from '@pixel/sim-core';
import { api } from '@/lib/api';
import { AdminOnly } from '../auth';
import { Button, ErrorNote, Field, Panel, inputClass, usd } from '../ui';

/** Banners that need an administrator decision: stalled negotiation and budget exhaustion. Never automatic. */
export function Interventions({ state, runId }: { state: WorldState; runId: string }) {
  const [error, setError] = useState<unknown>(null);
  const [rounds, setRounds] = useState(2);
  const [extraUsd, setExtraUsd] = useState(0.5);
  const [limit, setLimit] = useState(() => (state.budget.limitUsd ? Math.ceil(state.budget.limitUsd * 1.5) : 75));
  const stalled = state.phase === 'stalled';
  const exhausted = state.budget.exhausted;
  if (!stalled && !exhausted) return null;
  const unpaired = Object.values(state.agents).filter((a) => a.status === 'active' && !a.teamId);
  return (
    <Panel title={stalled ? 'Negotiation stalled' : 'Budget limit reached'} className="border-coral">
      {stalled && (
        <div className="space-y-2 text-sm">
          <p className="text-sm leading-tight">
            Unpaired: {unpaired.map((a) => a.displayName).join(', ') || '—'}. Teams are never formed automatically. Give agents more turns, or record the unresolved pairing (they sit this challenge out with a score of 0).
          </p>
          <AdminOnly fallback={<p className="text-sand/70">Waiting for an administrator.</p>}>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Extra turns">
                <input type="number" min={1} max={10} value={rounds} onChange={(e) => setRounds(Number(e.target.value))} className={`${inputClass} w-20`} />
              </Field>
              <Field label="Extra USD">
                <input type="number" min={0} step={0.25} value={extraUsd} onChange={(e) => setExtraUsd(Number(e.target.value))} className={`${inputClass} w-24`} />
              </Field>
              <Button tone="moss" onClick={() => api.extendNegotiation(runId, rounds, extraUsd).catch(setError)}>
                Extend negotiation
              </Button>
              <Button tone="danger" onClick={() => confirm('Proceed with unresolved pairings? Unpaired agents score 0 for this challenge.') && api.proceedUnresolved(runId).catch(setError)}>
                Proceed unresolved
              </Button>
            </div>
          </AdminOnly>
        </div>
      )}
      {exhausted && (
        <div className="space-y-2 text-sm">
          <p className="text-sm leading-tight">
            {state.budget.scope}: spent {usd(state.budget.spentUsd)} of {usd(state.budget.limitUsd)}. New paid requests are paused; the world keeps running. {state.budget.pendingWork}
          </p>
          <AdminOnly fallback={<p className="text-sand/70">Waiting for an administrator to approve a new limit.</p>}>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="New limit (USD)">
                <input type="number" min={1} step={1} value={limit} onChange={(e) => setLimit(Number(e.target.value))} className={`${inputClass} w-28`} />
              </Field>
              <Button tone="amber" onClick={() => state.budget.scope && confirm(`Raise ${state.budget.scope} to $${limit}? Spending continues up to the new limit.`) && api.approveBudget(runId, state.budget.scope, limit).catch(setError)}>
                Approve new limit
              </Button>
            </div>
          </AdminOnly>
        </div>
      )}
      <ErrorNote error={error} />
    </Panel>
  );
}
