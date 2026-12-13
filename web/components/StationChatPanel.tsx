'use client';

/** 주유소 도우미 — the chat pane on the competition map (scenario H). It is
 *  the same conversation as /chat (lib/use-chat.ts); only the samples differ:
 *  questions about stations, which the agent answers with `nearest_stations`,
 *  `neptune_subgraph` and `semantic_search`. */

import { useEffect, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import ChatThread from './ChatThread';
import { ChatComposer } from './ChatComposer';
import { STATION_SAMPLES } from '@/lib/chat-samples';
import { useChat } from '@/lib/use-chat';

export function StationChatPanel() {
  const chat = useChat('station');
  const { messages, streaming } = chat;
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <section className="card flex h-full min-h-0 flex-col" aria-label="주유소 도우미">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-ink-700 pl-3 pr-1">
        <h2 className="flex-1 text-sm font-medium text-ink-100">주유소 도우미</h2>
        {messages.length > 0 && (
          <button type="button" onClick={chat.reset} className="btn btn-ghost btn-sm">
            <RotateCcw strokeWidth={1.5} />
            새 대화
          </button>
        )}
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <div className="space-y-1">
            <p className="mb-2 text-xs leading-5 text-ink-400">
              위치와 반경, 시도, 주유소 코드로 물어보면 주변 주유소와 관계를 찾아 답합니다.
            </p>
            {STATION_SAMPLES.map((q) => (
              <button key={q} type="button" className="chip" onClick={() => chat.send(q)}>
                {q}
              </button>
            ))}
          </div>
        ) : (
          <ChatThread messages={messages} streaming={streaming} />
        )}
      </div>

      <div className="shrink-0 border-t border-ink-700 p-3">
        <ChatComposer chat={chat} placeholder="주유소에 대해 질문하기" />
      </div>
    </section>
  );
}
