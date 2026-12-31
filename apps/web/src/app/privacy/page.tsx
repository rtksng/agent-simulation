'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/components/auth';
import { PageHeader } from '@/components/RunSelect';
import { Badge, Empty, ErrorNote, Panel } from '@/components/ui';

type Rules = Awaited<ReturnType<typeof api.rules>>;
type Audit = Awaited<ReturnType<typeof api.auditLogs>>;

const PRINCIPLES = [
  'Only participants who gave consent in the questionnaire are imported; everyone else is skipped at import.',
  'Personas are AI interpretations of self-reported answers, not validated measurements of personality or intelligence. Every trait cites the answer it came from, and the administrator can correct or remove traits.',
  'Agents only see their own persona plus short public summaries of others. Private messages and memories stay private to the agents involved; spectators see them redacted.',
  'Photos are used only with photo consent, stored privately, and only to choose the look of the pixel character. No AI image generation is used.',
  'The browser never talks to Claude. All model requests go through the server gateway with budget limits and an audit trail.',
  'A participant can be exported or permanently erased from the Participants page. Erasure removes answers, personas, photos and characters.',
];

export default function PrivacyPage() {
  const { role } = useAuth();
  const [rules, setRules] = useState<Rules | null>(null);
  const [audit, setAudit] = useState<Audit | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    api.rules().then(setRules).catch(setError);
  }, []);
  useEffect(() => {
    if (role === 'admin') api.auditLogs(200).then(setAudit).catch(setError);
    else setAudit(null);
  }, [role]);
  return (
    <div className="space-y-3 p-4">
      <PageHeader title="Privacy, rules and audit" />
      <ErrorNote error={error} />
      <Panel title="How participant data is handled">
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {PRINCIPLES.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </Panel>
      <Panel title={rules ? `Tournament rules (${rules.version})` : 'Tournament rules'} actions={rules ? <Badge>hash {rules.hash.slice(0, 10)}</Badge> : undefined}>
        {rules ? (
          <>
            <p className="mb-2 text-xs text-amber">{rules.notice}</p>
            <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap text-sm leading-tight scroll-thin">{rules.markdown}</pre>
          </>
        ) : (
          <Empty>Loading…</Empty>
        )}
      </Panel>
      {role === 'admin' && (
        <Panel title="Audit log">
          {!audit ? (
            <Empty>Loading…</Empty>
          ) : audit.length === 0 ? (
            <Empty>No administrator actions recorded yet.</Empty>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-sand/70">
                  <th>When</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((l) => (
                  <tr key={l.id} className="border-t border-ink-3 align-top">
                    <td className="whitespace-nowrap py-0.5 pr-2 text-sand/70">{new Date(l.createdAt).toLocaleString()}</td>
                    <td className="pr-2">{l.actor}</td>
                    <td className="pr-2">
                      <Badge>{l.action}</Badge>
                    </td>
                    <td className="break-all text-sand/80">{l.target ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}
    </div>
  );
}
