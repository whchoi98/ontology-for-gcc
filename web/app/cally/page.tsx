'use client';

// /cally — the chat-only surface FloatingChat opens in a popup window or an
// in-page iframe. LayoutShell renders no chrome on this route, so the page
// brings its own header and department picker.

import { useEffect, useRef } from 'react';
import { Bot, RotateCcw } from 'lucide-react';
import ChatThread from '@/components/ChatThread';
import { ChatComposer } from '@/components/ChatComposer';
import PersonaSwitchGcc from '@/components/PersonaSwitchGcc';
import { postCallyClose } from '@/lib/cally-bridge';
import { CHAT_SAMPLES } from '@/lib/chat-samples';
import { personaLabel } from '@/lib/personas';
import { useActivePersona } from '@/lib/persona-context';
import type { Persona } from '@/lib/types';
import { useChat } from '@/lib/use-chat';

export default function CallyPage() {
  const { setActive } = useActivePersona();
  const chat = useChat('cally');
  const { messages, streaming, persona } = chat;
  const department = personaLabel(persona);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    document.title = `Cally · ${department}`;
  }, [department]);

  // Inside the iframe modal the parent page cannot see this document's key
  // presses: forward Escape so it closes the modal.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') postCallyClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex h-screen flex-col bg-ink-950 text-ink-100">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-ink-700 px-4">
        <Bot className="h-5 w-5 shrink-0 text-ink-400" strokeWidth={1.5} aria-hidden />
        <div className="min-w-0 flex-1">
          <h1 className="text-sm font-medium text-ink-100">Cally</h1>
          <p className="truncate text-2xs text-ink-500">{department} 부서 관점으로 답합니다</p>
        </div>
        {messages.length > 0 && (
          <button type="button" onClick={chat.reset} className="btn btn-ghost btn-sm">
            <RotateCcw strokeWidth={1.5} />
            새 대화
          </button>
        )}
      </header>

      <div className="shrink-0 border-b border-ink-700 px-3 py-2">
        <PersonaSwitchGcc value={persona} onChange={(v) => setActive(v as Persona)} />
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <>
            <p className="text-sm leading-6 text-ink-400">
              고객, 거래, 주유소, 캠페인을 자연어로 물어보세요. 부서를 바꾸면 새 대화가 시작됩니다.
            </p>
            <div className="mt-4 space-y-1">
              <p className="label">{department} 부서가 물어볼 만한 질문</p>
              {CHAT_SAMPLES[persona].map((q) => (
                <button key={q} type="button" className="chip" onClick={() => chat.send(q)}>
                  {q}
                </button>
              ))}
            </div>
          </>
        ) : (
          <ChatThread messages={messages} streaming={streaming} />
        )}
      </div>

      <div className="shrink-0 border-t border-ink-700 px-4 py-3">
        <ChatComposer chat={chat} placeholder="Cally에게 질문하기" autoFocus />
      </div>
    </div>
  );
}
