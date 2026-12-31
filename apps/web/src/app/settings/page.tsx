'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/components/auth';
import { PageHeader } from '@/components/RunSelect';
import { Badge, Button, Empty, ErrorNote, Panel, usd } from '@/components/ui';

type Models = Awaited<ReturnType<typeof api.models>>;
type Pricing = Awaited<ReturnType<typeof api.pricing>>;
type Verification = Awaited<ReturnType<typeof api.verifyModels>>;

const ROUTE_TEXT: Record<string, string> = {
  persona_generation: 'Persona generation (once per participant)',
  challenge_assessment: 'Reading a new challenge',
  negotiation: 'Choosing partners',
  social_routine: 'Free-time conversation',
  challenge_planning: 'Team planning',
  challenge_step: 'Challenge actions',
  challenge_routine: 'Routine challenge actions',
  reflection: 'Reflection and memory',
  summary: 'Summaries',
  evaluation: 'Subjective evaluation',
  adjudication: 'Close-call adjudication',
};

export default function SettingsPage() {
  const { role } = useAuth();
  const [models, setModels] = useState<Models | null>(null);
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [verify, setVerify] = useState<Verification | null>(null);
  const [preset, setPreset] = useState('balanced');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.pricing().then(setPricing).catch(() => undefined);
    if (role === 'admin') api.models().then(setModels).catch(setError);
  }, [role]);

  const routes = models?.presets[preset] ?? {};
  return (
    <div className="space-y-3 p-4">
      <PageHeader title="Models and budgets" />
      <ErrorNote error={error} />
      {role !== 'admin' && <Empty>Model configuration is visible to the administrator only.</Empty>}
      {models && (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            {Object.entries(models.models).map(([tier, model]) => (
              <Panel key={tier} title={`${tier} tier`}>
                <p className="text-xl font-semibold">{model}</p>
                <p className="text-xs text-sand/70">
                  {tier === 'fast' ? 'Routine and high-volume decisions' : tier === 'primary' ? 'Planning, negotiation and important choices' : 'Evaluation and adjudication'}
                </p>
              </Panel>
            ))}
          </div>
          <Panel
            title="Request routing by preset"
            actions={
              <select value={preset} onChange={(e) => setPreset(e.target.value)} className="rounded border-2 border-[#0e0c16] bg-ink px-2 py-0.5 text-sm">
                {Object.keys(models.presets).map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            }
          >
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-sand/70">
                  <th>Purpose</th>
                  <th>Tier</th>
                  <th>Effort</th>
                  <th className="text-right">Max output tokens</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(routes).map(([route, spec]) => (
                  <tr key={route} className={`border-t border-ink-3 ${spec.enabled ? '' : 'opacity-50'}`}>
                    <td className="py-1">{ROUTE_TEXT[route] ?? route}</td>
                    <td>
                      <Badge tone={spec.tier === 'fast' ? 'moss' : spec.tier === 'primary' ? 'sky' : 'plum'}>{spec.tier}</Badge>
                    </td>
                    <td>{spec.effort}</td>
                    <td className="text-right text-sm">{spec.enabled ? spec.maxTokens.toLocaleString() : 'off'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <div className="grid gap-3 md:grid-cols-2">
            <Panel title="Budget limits">
              <ul className="space-y-1 text-sm">
                {Object.entries(models.budgets).map(([k, v]) => (
                  <li key={k}>
                    {k.replace(/Usd$/, '').replace(/([A-Z])/g, ' $1')}: {v ? usd(v) : 'not set'}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-sand/60">Default decisions: {models.defaultMode}. Every paid request reserves its worst-case cost before it is sent; nothing is sent past a limit until you approve more.</p>
            </Panel>
            <Panel
              title="Model check"
              actions={
                <Button
                  tone="amber"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      setVerify(await api.verifyModels());
                    } catch (e) {
                      setError(e);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Verify with Models API
                </Button>
              }
            >
              {verify ? (
                <ul className="space-y-1 text-sm">
                  {verify.map((v) => (
                    <li key={v.tier}>
                      <Badge tone={v.ok ? 'moss' : 'coral'}>{v.ok ? 'ok' : 'problem'}</Badge> {v.tier}: {v.model}
                      {v.issues.map((i, j) => (
                        <p key={j} className="text-xs text-sand/70">
                          {i}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-sand/70">Checks each configured model exists and supports the effort levels it is routed with (free metadata request, no tokens).</p>
              )}
            </Panel>
          </div>
        </>
      )}
      {pricing && (
        <Panel title="Pricing table">
          <p className="text-sm">
            Version <span className="text-sm">{pricing.version}</span>, effective {pricing.effectiveDate}. Source: {pricing.source}.
          </p>
          <p className="text-xs text-sand/60">Costs are computed from the token counts the API reports for each request.</p>
        </Panel>
      )}
    </div>
  );
}
