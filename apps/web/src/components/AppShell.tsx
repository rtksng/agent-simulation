'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { AuthProvider, LoginControl } from './auth';

const NAV = [
  { href: '/', label: 'World' },
  { href: '/participants', label: 'Participants' },
  { href: '/characters', label: 'Characters' },
  { href: '/challenges', label: 'Challenges' },
  { href: '/results', label: 'Results' },
  { href: '/relationships', label: 'Relationships' },
  { href: '/replay', label: 'Replay' },
  { href: '/analytics', label: 'Tokens' },
  { href: '/settings', label: 'Models' },
  { href: '/privacy', label: 'Privacy' },
];

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  return (
    <AuthProvider>
      <div className="flex h-screen flex-col">
        <header className="flex shrink-0 items-center gap-4 border-b-2 border-[#0e0c16] bg-ink-2 px-4 py-2">
          <Link href="/" className="flex items-center gap-2" aria-label="Pixel Society home">
            <span className="grid h-7 w-7 grid-cols-2 grid-rows-2 gap-px overflow-hidden rounded-sm border-2 border-[#0e0c16]" aria-hidden>
              <span className="bg-coral" />
              <span className="bg-amber" />
              <span className="bg-teal" />
              <span className="bg-plum" />
            </span>
            <span className="text-lg font-semibold tracking-wide">Pixel Society</span>
          </Link>
          <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto scroll-thin" aria-label="Main">
            {NAV.map((n) => {
              const active = n.href === '/' ? path === '/' : path.startsWith(n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`whitespace-nowrap rounded px-2 py-1 text-sm ${active ? 'bg-amber text-ink' : 'text-sand hover:bg-ink-3 hover:text-cream'}`}
                  aria-current={active ? 'page' : undefined}
                >
                  {n.label}
                </Link>
              );
            })}
          </nav>
          <LoginControl />
        </header>
        <main className="min-h-0 flex-1 overflow-auto scroll-thin">{children}</main>
      </div>
    </AuthProvider>
  );
}
