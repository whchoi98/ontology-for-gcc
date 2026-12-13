import type { Metadata } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans_KR } from 'next/font/google';
import './globals.css';

import { PersonaProvider } from '@/lib/persona-context';
import LayoutShell from '@/components/LayoutShell';

// IBM Plex Sans KR for the interface, IBM Plex Mono for ids, codes and
// figures. Weights are limited to the three the design uses (400 / 500 / 600).
//
// The Korean font comes as ~60 unicode-range files per weight. With preload
// on, every page lists all of them as <link rel="preload"> (189 files); off,
// the browser fetches only the ranges the text on screen uses.
const ui = IBM_Plex_Sans_KR({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
  preload: false,
  variable: '--font-ui',
});

const code = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  display: 'swap',
  variable: '--font-code',
});

export const metadata: Metadata = {
  title: 'Ontology GCC — GS칼텍스 M&M본부 고객 온톨로지',
  description: 'AWS Bedrock + AgentCore + Neptune 기반 고객 온톨로지 데모 — 14 시나리오, 5 부서 페르소나, 25 클래스',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={`${ui.variable} ${code.variable} dark`}>
      <body className="font-sans antialiased h-screen overflow-hidden bg-ink-950 text-ink-100">
        <PersonaProvider>
          {/* LayoutShell branches on pathname: /cally renders a chrome-free
              shell (chat-only popup); other paths render the sidebar and the
              page, whose PageHeader row carries the global controls. */}
          <LayoutShell>{children}</LayoutShell>
        </PersonaProvider>
      </body>
    </html>
  );
}
