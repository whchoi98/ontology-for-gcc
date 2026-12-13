'use client';

/** Cally launcher — the button in the bottom-right corner of every page with
 *  chrome. It opens the chat-only page `/cally` beside the app.
 *
 *  - Firefox and Safari honour `window.open` popup features, so `/cally`
 *    opens as a small window. The window has a name: a second click focuses
 *    it instead of opening another.
 *  - Chromium may downgrade a popup to a new tab (Site Engagement Score) or
 *    block it, so there `/cally` loads in an in-page iframe modal. The same
 *    modal is the fallback when a popup is blocked anywhere else.
 *  - The modal is hidden, not unmounted, on close: the iframe and the
 *    conversation in it survive a close and reopen.
 *  - Escape closes the modal from the host page, and from inside the iframe
 *    through a same-origin message (lib/cally-bridge.ts).
 *
 *  The iframe is same-origin, so the Cognito cookie and SSE work in it as
 *  they do in the page. @see prompts/cross-browser-popup-pattern.md
 */
import { useEffect, useRef, useState } from 'react';
import { Bot, X } from 'lucide-react';
import { isCallyCloseMessage } from '@/lib/cally-bridge';

/** Named window target — reused across clicks instead of `_blank`. */
const CALLY_WINDOW_NAME = 'cally';

export default function FloatingChat() {
  const [modalOpen, setModalOpen] = useState(false);
  // Mounted on first open, then only hidden — keeps the iframe's chat alive.
  const [modalMounted, setModalMounted] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const popupRef = useRef<Window | null>(null);

  function showModal() {
    setModalMounted(true);
    setModalOpen(true);
  }

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setModalOpen(false); };
    const onMessage = (e: MessageEvent) => {
      if (isCallyCloseMessage(e, window.location.origin, iframeRef.current?.contentWindow)) {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('message', onMessage);
    };
  }, [modalOpen]);

  function openCally() {
    // Chromium (Chrome, Edge, Opera, Brave all carry "Chrome" in the UA).
    if (/Chrome/.test(navigator.userAgent)) {
      showModal();
      return;
    }
    const existing = popupRef.current;
    if (existing && !existing.closed) {
      try { existing.focus(); } catch { /* focus is best-effort */ }
      return;
    }
    const features = 'popup=true,width=480,height=760,resizable=yes,scrollbars=yes,toolbar=no,menubar=no,location=no,status=no';
    // Open the named target with an empty URL first: a window that is already
    // open (this page was reloaded and lost popupRef) comes back as it is
    // instead of being navigated, which would end its conversation.
    const popup = window.open('', CALLY_WINDOW_NAME, features);
    if (!popup || popup.closed) {
      showModal();
      return;
    }
    const url = `${window.location.origin}/cally`;
    try {
      if (popup.location.href === 'about:blank') popup.location.href = url;
    } catch {
      popup.location.href = url;
    }
    popupRef.current = popup;
    try { popup.focus(); } catch { /* focus is best-effort */ }
  }

  return (
    <>
      <button
        type="button"
        onClick={openCally}
        className="fixed bottom-6 right-6 z-40 flex h-11 w-11 items-center justify-center rounded-full bg-ink-100 text-ink-950 shadow-[0_8px_24px_rgb(0_0_0/0.4)] transition-colors hover:bg-white"
        title="Cally"
        aria-label="Cally 챗봇 열기"
      >
        <Bot className="h-5 w-5" strokeWidth={1.5} aria-hidden />
      </button>

      {modalMounted && (
        <div
          hidden={!modalOpen}
          className={[
            'fixed inset-0 z-50 items-center justify-center bg-black/50',
            modalOpen ? 'flex' : 'hidden',
          ].join(' ')}
          onClick={() => setModalOpen(false)}
        >
          {/* 480 × 760 — the size of the popup window above. */}
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Cally 챗봇"
            className="relative flex h-[760px] max-h-[90vh] w-[480px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-ink-700 bg-ink-900 shadow-[0_8px_24px_rgb(0_0_0/0.4)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Window bar only — /cally inside the frame has the real header. */}
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-ink-700 pl-4 pr-1">
              <span className="text-xs text-ink-400">Cally 챗봇</span>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-100"
                title="닫기 (ESC)"
                aria-label="닫기"
              >
                <X className="h-4 w-4" strokeWidth={1.5} aria-hidden />
              </button>
            </div>
            <iframe
              ref={iframeRef}
              src="/cally"
              title="Cally 챗봇"
              className="w-full flex-1 border-0 bg-ink-950"
            />
          </div>
        </div>
      )}
    </>
  );
}
