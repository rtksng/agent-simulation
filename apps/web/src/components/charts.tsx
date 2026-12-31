'use client';

import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/**
 * Chart tokens for the dark cozy surface (#29243e panels). One validated hue for magnitude (dataviz validator:
 * lightness band, chroma floor and ≥3:1 contrast pass on this surface). Text uses text inks, never the series color.
 */
export const VIZ = {
  bar: '#338ced',
  track: '#1757ac',
  reserved: '#84b9f3',
  grid: 'rgba(246,236,210,0.08)',
  axis: 'rgba(246,236,210,0.22)',
  inkPrimary: '#f6ecd2',
  inkSecondary: '#b9ad91',
  limit: '#b9ad91',
};

export interface BarRow {
  key: string;
  label: string;
  value: number;
}

function TipBox({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded border-2 border-[#0e0c16] bg-ink-2 px-2 py-1 text-xs shadow">
      <div className="text-sand/80">{title}</div>
      <div className="text-sm tabular-nums text-cream">{value}</div>
    </div>
  );
}

function TableView({ rows, format, valueLabel }: { rows: BarRow[]; format: (n: number) => string; valueLabel: string }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-sand/70">
          <th>Item</th>
          <th className="text-right">{valueLabel}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-t border-ink-3">
            <td className="py-0.5">{r.label}</td>
            <td className="text-right tabular-nums">{format(r.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Ranked horizontal bars (largest first), one hue, value at each bar tip, hover tooltip, table toggle. */
export function RankedBars({ title, rows, format, valueLabel, max = 12 }: { title: string; rows: BarRow[]; format: (n: number) => string; valueLabel: string; max?: number }) {
  const [table, setTable] = useState(false);
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  const shown = sorted.slice(0, max);
  const rest = sorted.slice(max);
  if (rest.length) shown.push({ key: '__other', label: `Other (${rest.length})`, value: rest.reduce((s, r) => s + r.value, 0) });
  const data = shown.map((r) => ({ ...r, display: format(r.value) }));
  return (
    <section className="pixel-panel p-3" aria-label={title}>
      <header className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-sand">{title}</h2>
        <button onClick={() => setTable((t) => !t)} className="rounded bg-ink-3 px-2 py-0.5 text-xs" aria-pressed={table}>
          {table ? 'Chart' : 'Table'}
        </button>
      </header>
      {data.length === 0 ? (
        <p className="py-4 text-center text-sm text-sand/60">No requests yet.</p>
      ) : table ? (
        <TableView rows={shown} format={format} valueLabel={valueLabel} />
      ) : (
        <ResponsiveContainer width="100%" height={data.length * 28 + 12}>
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 64, bottom: 4, left: 4 }} barCategoryGap={8}>
            <XAxis type="number" hide domain={[0, 'dataMax']} />
            <YAxis type="category" dataKey="label" width={150} tick={{ fill: VIZ.inkPrimary, fontSize: 12 }} axisLine={{ stroke: VIZ.axis }} tickLine={false} interval={0} />
            <Tooltip
              cursor={{ fill: 'rgba(246,236,210,0.06)' }}
              isAnimationActive={false}
              content={(p: { active?: boolean; payload?: ReadonlyArray<{ payload?: { label: string; display: string } }> }) =>
                p.active && p.payload?.[0]?.payload ? <TipBox title={p.payload[0].payload.label} value={p.payload[0].payload.display} /> : null
              }
            />
            <Bar dataKey="value" fill={VIZ.bar} radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false}>
              <LabelList dataKey="display" position="right" fill={VIZ.inkPrimary} fontSize={11} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </section>
  );
}

/** Columns over an ordered category (e.g. challenge number). Only the largest column is labelled. */
export function OrderedColumns({ title, rows, format, valueLabel }: { title: string; rows: BarRow[]; format: (n: number) => string; valueLabel: string }) {
  const [table, setTable] = useState(false);
  const top = rows.reduce<BarRow | null>((m, r) => (!m || r.value > m.value ? r : m), null);
  const data = rows.map((r) => ({ ...r, display: format(r.value), tip: r.key === top?.key && r.value > 0 ? format(r.value) : '' }));
  return (
    <section className="pixel-panel p-3" aria-label={title}>
      <header className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-sand">{title}</h2>
        <button onClick={() => setTable((t) => !t)} className="rounded bg-ink-3 px-2 py-0.5 text-xs" aria-pressed={table}>
          {table ? 'Chart' : 'Table'}
        </button>
      </header>
      {rows.length === 0 ? (
        <p className="py-4 text-center text-sm text-sand/60">No challenge requests yet.</p>
      ) : table ? (
        <TableView rows={rows} format={format} valueLabel={valueLabel} />
      ) : (
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={data} margin={{ top: 18, right: 8, bottom: 0, left: 0 }} barCategoryGap={6}>
            <CartesianGrid vertical={false} stroke={VIZ.grid} />
            <XAxis dataKey="label" tick={{ fill: VIZ.inkSecondary, fontSize: 11 }} axisLine={{ stroke: VIZ.axis }} tickLine={false} interval={0} />
            <YAxis tick={{ fill: VIZ.inkSecondary, fontSize: 11 }} axisLine={false} tickLine={false} width={56} tickFormatter={(v: number) => format(v)} />
            <Tooltip
              cursor={{ fill: 'rgba(246,236,210,0.06)' }}
              isAnimationActive={false}
              content={(p: { active?: boolean; payload?: ReadonlyArray<{ payload?: { label: string; display: string } }> }) =>
                p.active && p.payload?.[0]?.payload ? <TipBox title={p.payload[0].payload.label} value={p.payload[0].payload.display} /> : null
              }
            />
            <Bar dataKey="value" fill={VIZ.bar} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
              <LabelList dataKey="tip" position="top" fill={VIZ.inkPrimary} fontSize={11} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </section>
  );
}

/** One ratio per row against its own limit (budgets). Spent fills the track; reserved shows as a lighter step. */
export function MeterList({ rows }: { rows: Array<{ key: string; label: string; spent: number; reserved: number; limit: number | null; format: (n: number) => string }> }) {
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const limit = r.limit ?? 0;
        const spentPct = limit > 0 ? Math.min(100, (r.spent / limit) * 100) : 0;
        const resPct = limit > 0 ? Math.min(100 - spentPct, (r.reserved / limit) * 100) : 0;
        return (
          <li key={r.key} className="grid grid-cols-[120px_1fr_auto] items-center gap-2 text-xs">
            <span className="truncate">{r.label}</span>
            <span className="flex h-2.5 overflow-hidden rounded" style={{ background: 'rgba(23,87,172,0.35)' }} role="meter" aria-valuemin={0} aria-valuemax={limit || undefined} aria-valuenow={r.spent} aria-label={r.label}>
              <span className="h-full rounded-l" style={{ width: `${spentPct}%`, background: VIZ.bar }} />
              {resPct > 0 && <span className="ml-[2px] h-full" style={{ width: `${resPct}%`, background: VIZ.reserved }} title="Reserved for in-flight requests" />}
            </span>
            <span className="whitespace-nowrap tabular-nums text-cream">
              {r.format(r.spent)}
              {r.limit !== null ? <span className="text-sand/60"> / {r.format(r.limit)}</span> : <span className="text-sand/60"> (no limit)</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
