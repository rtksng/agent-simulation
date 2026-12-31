import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AppShell } from '@/components/AppShell';

export const metadata: Metadata = {
  title: 'Pixel Society',
  description: 'An autonomous multi-agent Claude simulation and elimination tournament in a cozy pixel-art world.',
};

export const viewport: Viewport = { themeColor: '#1d1a2b' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
