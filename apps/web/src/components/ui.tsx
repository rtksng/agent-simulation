'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Panel({ title, children, className = '', actions }: { title?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={`pixel-panel p-3 ${className}`}>
      {(title || actions) && (
        <header className="mb-2 flex items-center justify-between gap-2">
          {title && <h2 className="text-sm font-semibold uppercase tracking-wider text-sand">{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

const tones = {
  primary: 'bg-teal text-ink hover:brightness-110',
  amber: 'bg-amber text-ink hover:brightness-110',
  danger: 'bg-coral text-ink hover:brightness-110',
  ghost: 'bg-ink-3 text-cream hover:bg-ink-2',
  moss: 'bg-moss text-ink hover:brightness-110',
} as const;

export function Button({ tone = 'ghost', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof tones }) {
  return <button {...props} className={`pixel-button px-3 py-1.5 text-sm font-semibold ${tones[tone]} ${className}`} />;
}

export function Badge({ children, tone = 'ink' }: { children: ReactNode; tone?: 'ink' | 'moss' | 'amber' | 'coral' | 'sky' | 'plum' | 'rose' }) {
  const map = { ink: 'bg-ink-3 text-cream', moss: 'bg-moss text-ink', amber: 'bg-amber text-ink', coral: 'bg-coral text-ink', sky: 'bg-sky text-ink', plum: 'bg-plum text-ink', rose: 'bg-rose text-ink' };
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs leading-none ${map[tone]}`}>{children}</span>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0" title={hint}>
      <div className="text-[10px] uppercase tracking-wider text-sand/70">{label}</div>
      <div className="truncate text-base font-semibold leading-tight">{value}</div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-sand">
      <span className="uppercase tracking-wider">{label}</span>
      {children}
    </label>
  );
}

export const inputClass = 'rounded border-2 border-[#0e0c16] bg-ink px-2 py-1 text-sm text-cream outline-none focus:border-amber';

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-sand/60">{children}</p>;
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <p className="rounded border-2 border-coral/60 bg-coral/15 px-2 py-1 text-sm text-coral">{msg}</p>;
}

export function usd(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined) return '—';
  return `$${n.toFixed(n < 1 && digits < 4 ? 4 : digits)}`;
}

export function compact(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}
