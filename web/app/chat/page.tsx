'use client';

// Scenario B — 페르소나 챗봇. One conversation with Cally as the active
// department: the thread in the middle, the tool calls of the latest answer
// on the right, the composer pinned to the bottom.

import { useEffect, useRef, useState } from 'react';
import { Download, FileText, RotateCcw } from 'lucide-react';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import ChatThread from '@/components/ChatThread';
import { ChatComposer } from '@/components/ChatComposer';
import ToolCallPanel from '@/components/ToolCallPanel';
import { CHAT_SAMPLES } from '@/lib/chat-samples';
import { personaLabel } from '@/lib/personas';
import { toolLabel, useChat, type AssistantMessage, type ChatMessage } from '@/lib/use-chat';

const BRAND = '#0067b1';

function lastAssistant(messages: readonly ChatMessage[]): AssistantMessage | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'assistant') return m;
  }
  return null;
}

export default function ChatPage() {
  const chat = useChat('chat');
  const { messages, streaming, persona } = chat;
  const department = personaLabel(persona);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);

  // Follow the answer as it grows.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const latest = lastAssistant(messages);
  const exportable = !streaming && messages.some((m) => m.role === 'assistant' && m.text.trim());

  function stamp(): string {
    return new Date().toISOString().slice(0, 19).replace('T', ' ');
  }

  function downloadMarkdown() {
    const lines = [`# Cally 대화`, '', `- 부서: ${department}`, `- 생성: ${stamp()}`, '', '---', ''];
    for (const m of messages) {
      if (!m.text.trim()) continue;
      lines.push(m.role === 'user' ? '## 질문' : '## 답변', '', m.text, '');
      if (m.role === 'assistant') {
        if (m.tools.length > 0) lines.push(`호출한 도구: ${m.tools.map((t) => `\`${t.tool}\``).join(', ')}`, '');
        if (m.note) lines.push(`> ${m.note}`, '');
      }
    }
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `cally-${persona}-${Date.now()}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function downloadPdf() {
    if (exporting) return;
    setExporting(true);
    setExportError(false);
    try {
      const { exportToPdf } = await import('@/lib/pdf-export');
      const at = stamp();
      await exportToPdf({
        title: 'Cally 대화',
        meta: `${department} · 생성 ${at}`,
        sections: messages
          .filter((m) => m.text.trim())
          .map((m) => ({
            badge: m.role === 'user' ? '질문' : '답변',
            title: m.role === 'user' ? department : 'Cally',
            body: m.text,
            footer: m.role === 'assistant'
              ? [
                m.tools.length > 0 ? `호출한 도구: ${m.tools.map((t) => toolLabel(t.tool)).join(', ')}` : '',
                m.note ?? '',
              ].filter(Boolean).join(' · ') || undefined
              : undefined,
            accentColor: m.role === 'user' ? '#85858b' : BRAND,
          })),
        footer: `Ontology GCC · Cally 대화 · ${at}`,
        filename: `cally-${persona}-${Date.now()}`,
      });
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <ScenarioHeader
        scenario="B"
        title="페르소나 챗봇"
        tech="Bedrock Converse 도구 호출 → AgentCore Memory → Bedrock Guardrails → SSE"
        rightSlot={messages.length > 0 ? (
          <>
            <button type="button" onClick={downloadMarkdown} disabled={!exportable} className="btn btn-ghost btn-sm">
              <FileText strokeWidth={1.5} />
              MD
            </button>
            <button type="button" onClick={downloadPdf} disabled={!exportable || exporting} className="btn btn-ghost btn-sm">
              <Download strokeWidth={1.5} />
              {exporting ? 'PDF 만드는 중' : 'PDF'}
            </button>
            <button type="button" onClick={chat.reset} className="btn btn-ghost btn-sm">
              <RotateCcw strokeWidth={1.5} />
              새 대화
            </button>
          </>
        ) : undefined}
      />

      <div className="flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col">
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-3xl px-6 py-6">
              {messages.length === 0 ? (
                <>
                  <p className="text-sm leading-6 text-ink-400">
                    {department} 부서의 관점으로 Cally에게 묻습니다. Cally는 그래프 조회, 검색, 캠페인 시뮬레이션
                    같은 도구를 직접 호출해 답하고, 호출한 도구와 입력은 오른쪽에 표시됩니다. 부서를 바꾸면
                    새 대화가 시작됩니다.
                  </p>
                  <div className="mt-6 space-y-1">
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
              {exportError && (
                <p className="notice notice-bad mt-4">PDF를 만들지 못했습니다. MD로 내려받을 수 있습니다</p>
              )}
            </div>
          </div>

          <div className="shrink-0 border-t border-ink-700">
            <div className="mx-auto w-full max-w-3xl px-6 py-3">
              <ChatComposer chat={chat} placeholder={`${department} 부서로 질문하기`} autoFocus />
            </div>
          </div>
        </section>

        {/* pb-20 keeps the last card clear of the Cally launcher in the corner. */}
        <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-ink-700 bg-ink-975 px-4 pb-20 pt-4 lg:block">
          <ToolCallPanel tools={latest?.tools ?? []} asked={messages.length > 0} />
        </aside>
      </div>
    </div>
  );
}
