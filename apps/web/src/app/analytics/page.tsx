'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import type { UsageBucket, UsageSummary } from '@pixel/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/components/auth';
import { MeterList, OrderedColumns, RankedBars, type BarRow } from '@/components/charts';
import { PageHeader, RunSelect, useSelectedRun } from '@/components/RunSelect';
import { Badge, Empty, ErrorNote, Panel, compact, usd } from '@/components/ui';

type Metric = 'cost' | 'requests' | 'tokens';
const METRIC_LABEL: Record<Metric, string> = { cost: 'Cost (USD)', requests: 'Requests', tokens: 'Tokens' };

function value(b: UsageBucket, m: Metric): number {
  return m === 'cost' ? b.costUsd : m === 'requests' ? b.requests : b.inputTokens + b.cacheReadTokens + b.cacheWriteTokens + b.outputTokens;
}

function fmtFor(m: Metric): (n: number) => string {
  return m === 'cost' ? (n) => usd(n, n >= 1 ? 2 : 4) : (n) => compact(Math.round(n));
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="pixel-panel p-3" title={hint}>
      <div className="text-[11px] uppercase tracking-wider text-sand/70">{label}</div>
      <div className="text-2xl font-semibold leading-tight">{value}</div>
      {hint && <div className="text-[11px] text-sand/60">{hint}</div>}
    </div>
  );
}

const PURPOSE: Record<string, string> = {
  persona_generation: 'Personas',
  challenge_assessment: 'Reading challenges',
  negotiation: 'Choosing partners',
  social_routine: 'Free-time talk',
  challenge_planning: 'Team planning',
  challenge_step: 'Challenge actions',
  challenge_routine: 'Routine actions',
  reflection: 'Reflection',
  summary: 'Summaries',
  evaluation: 'Evaluation',
  adjudication: 'Adjudication',
};

function Analytics() {
  const { role } = useAuth();
  const { runId, runs, setRunId } = useSelectedRun();
  const [u, setU] = useState<UsageSummary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [metric, setMetric] = useState<Metric | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compare, setCompare] = useState<Awaited<ReturnType<typeof api.compare>> | null>(null);

  useEffect(() => {
    if (!runId) return;
    setU(null);
    setError(null);
    const load = () => api.usage(runId).then(setU).catch(setError);
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [runId]);
  useEffect(() => {
    if (compareIds.length < 2) return setCompare(null);
    api.compare(compareIds).then(setCompare).catch(setError);
  }, [compareIds]);

  const run = runs?.find((r) => r.id === runId);
  const agentNames = useMemo(() => new Map(run?.agents.map((a) => [a.agentId, a.displayName]) ?? []), [run]);
  const m: Metric = metric ?? (u && u.totals.costUsd === 0 ? 'requests' : 'cost');
  const fmt = fmtFor(m);
  const rows = (rec: Record<string, UsageBucket> | undefined, label: (k: string) => string): BarRow[] =>
    Object.entries(rec ?? {}).map(([k, b]) => ({ key: k, label: label(k), value: value(b, m) }));

  const t = u?.totals;
  const cacheBase = t ? t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens : 0;
  const cacheRate = t && cacheBase > 0 ? t.cacheReadTokens / cacheBase : 0;

  return (
    <div className="space-y-3 p-4">
      <PageHeader title="Token analytics">
        <RunSelect runId={runId} runs={runs} onChange={setRunId} />
        <div className="flex gap-1" role="group" aria-label="Metric">
          {(Object.keys(METRIC_LABEL) as Metric[]).map((k) => (
            <button key={k} onClick={() => setMetric(k)} aria-pressed={m === k} className={`rounded px-2 py-1 text-xs ${m === k ? 'bg-amber text-ink' : 'bg-ink-3'}`}>
              {METRIC_LABEL[k]}
            </button>
          ))}
        </div>
        {role === 'admin' && runId && (
          <a href={api.usageCsvUrl(runId)} className="pixel-button bg-ink-3 px-3 py-1.5 text-sm">
            Export CSV
          </a>
        )}
      </PageHeader>
      <ErrorNote error={error} />
      {!u || !t ? (
        <Empty>{runId ? 'Loading…' : 'No runs yet.'}</Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Tile label="Spend" value={usd(t.costUsd)} hint={`pricing ${u.pricingVersion}`} />
            <Tile label="Requests" value={compact(t.requests)} hint={t.mockRequests ? `${compact(t.mockRequests)} mock (free)` : `${t.refusals} refusals · ${t.failures} failures`} />
            <Tile label="Input tokens" value={compact(t.inputTokens + t.cacheReadTokens + t.cacheWriteTokens)} hint={`${compact(t.cacheReadTokens)} from cache`} />
            <Tile label="Output tokens" value={compact(t.outputTokens)} />
            <Tile label="Cache hit rate" value={`${Math.round(cacheRate * 100)}%`} hint={`saved ${usd(u.savings.cacheUsd)}${u.savings.batchUsd ? ` · batch ${usd(u.savings.batchUsd)}` : ''}`} />
            <Tile label="Budget left" value={u.remainingBudgetUsd === null ? '—' : usd(u.remainingBudgetUsd)} hint={u.estimatedRemainingUsd !== null ? `remaining run ≈ ${usd(u.estimatedRemainingUsd)}` : undefined} />
          </div>
          {t.mockRequests > 0 && t.costUsd === 0 && (
            <p className="text-xs text-plum">
              <Badge tone="plum">mock</Badge> This run used rule-based mock decisions: request counts are real, token counts and costs are zero.
            </p>
          )}
          <Panel title="Budgets">
            {u.budgets.length ? (
              <MeterList rows={u.budgets.map((b) => ({ key: b.scope, label: b.scope, spent: b.spentUsd, reserved: b.reservedUsd, limit: b.limitUsd, format: (n: number) => usd(n) }))} />
            ) : (
              <p className="text-sm text-sand/60">No budget scopes recorded yet.</p>
            )}
          </Panel>
          <OrderedColumns
            title={`${METRIC_LABEL[m]} by challenge`}
            valueLabel={METRIC_LABEL[m]}
            format={fmt}
            rows={rows(u.byChallenge, (k) => `C${k}`).sort((a, b) => Number(a.key) - Number(b.key))}
          />
          <div className="grid gap-3 lg:grid-cols-2">
            <RankedBars title={`${METRIC_LABEL[m]} by purpose`} valueLabel={METRIC_LABEL[m]} format={fmt} rows={rows(u.byPurpose, (k) => PURPOSE[k] ?? k)} />
            <RankedBars title={`${METRIC_LABEL[m]} by agent`} valueLabel={METRIC_LABEL[m]} format={fmt} rows={rows(u.byAgent, (k) => agentNames.get(k) ?? k)} max={14} />
          </div>
          <Panel title="By model">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-left text-sand/70">
                  <th>Model</th>
                  <th className="text-right">Requests</th>
                  <th className="text-right">Input</th>
                  <th className="text-right">Cache read</th>
                  <th className="text-right">Cache write</th>
                  <th className="text-right">Output</th>
                  <th className="text-right">Cost</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(u.byModel).map(([model, b]) => (
                  <tr key={model} className="border-t border-ink-3">
                    <td className="py-0.5">{model}</td>
                    <td className="text-right">{b.requests.toLocaleString()}</td>
                    <td className="text-right">{b.inputTokens.toLocaleString()}</td>
                    <td className="text-right">{b.cacheReadTokens.toLocaleString()}</td>
                    <td className="text-right">{b.cacheWriteTokens.toLocaleString()}</td>
                    <td className="text-right">{b.outputTokens.toLocaleString()}</td>
                    <td className="text-right">{usd(b.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </>
      )}
      {runs && runs.length > 1 && (
        <Panel title="Compare runs">
          <div className="flex flex-wrap gap-2">
            {runs.slice(0, 12).map((r) => (
              <label key={r.id} className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={compareIds.includes(r.id)}
                  onChange={(e) => setCompareIds((ids) => (e.target.checked ? [...ids, r.id].slice(-6) : ids.filter((x) => x !== r.id)))}
                />
                {r.name} <span className="text-sand/60">({r.simulationMode})</span>
              </label>
            ))}
          </div>
          {compare && (
            <>
              <table className="mt-2 w-full text-xs tabular-nums">
                <thead>
                  <tr className="text-left text-sand/70">
                    <th>Run</th>
                    <th>Preset</th>
                    <th>Decisions</th>
                    <th className="text-right">Requests</th>
                    <th className="text-right">Cost</th>
                    <th className="text-right">Repeat partners</th>
                    <th>Winners</th>
                  </tr>
                </thead>
                <tbody>
                  {compare.runs.map((r) => (
                    <tr key={String(r.runId)} className="border-t border-ink-3">
                      <td className="py-0.5">{String(r.name)}</td>
                      <td>{String(r.preset)}</td>
                      <td>{String(r.simulationMode)}</td>
                      <td className="text-right">{Number(r.requests).toLocaleString()}</td>
                      <td className="text-right">{usd(Number(r.costUsd))}</td>
                      <td className="text-right">{Math.round(Number(r.repeatPartnershipRate) * 100)}%</td>
                      <td>{(r.winners as string[]).length ? `${(r.winners as string[]).length} winners` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-xs text-sand/60">{compare.note}</p>
            </>
          )}
        </Panel>
      )}
    </div>
  );
}

export default function AnalyticsPage() {
  return (
    <Suspense fallback={<Empty>Loading…</Empty>}>
      <Analytics />
    </Suspense>
  );
}
