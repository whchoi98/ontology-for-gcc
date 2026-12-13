'use client';

/** Client-side chrome dispatcher.
 *
 *  Every route gets the sidebar, the page and the Cally launcher — except
 *  `/cally` and its sub-paths. `/cally` is the chat-only surface FloatingChat
 *  loads into a popup window (Firefox / Safari) or an in-page iframe modal
 *  (Chromium), so it renders with no chrome at all.
 */
import { usePathname } from 'next/navigation';
import { Sidebar } from './Sidebar';
import { PersonaSwitch } from './PersonaSwitch';
import { GuidedTour } from './GuidedTour';
import FloatingChat from './FloatingChat';

export default function LayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/';
  const isPopup = pathname === '/cally' || pathname.startsWith('/cally/');

  if (isPopup) {
    return <>{children}</>;
  }

  return (
    <>
      <div className="flex h-screen overflow-hidden">
        <Sidebar />
        <main className="relative flex-1 min-w-0 flex flex-col overflow-hidden">
          {/* Global controls float over the right end of the page's own
              header row (PageHeader reserves the space), so there is one
              56px header line instead of two stacked bars. */}
          <div className="absolute top-0 right-6 z-30 h-14 flex items-center gap-2">
            <GuidedTour />
            <PersonaSwitch />
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
            {children}
          </div>
        </main>
      </div>
      <FloatingChat />
    </>
  );
}
