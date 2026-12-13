'use client';

// One conversation as a list: questions on the right, Cally's turns on the
// left. An assistant turn shows, in the order they happened, what the
// guardrail did, the notes the model wrote before a tool call, the tools it
// called, the answer, and — when the turn did not end normally — why.
// /chat, /cally and the station helper render through this.

import { Check, ShieldAlert } from 'lucide-react';
import { MarkdownView } from './MarkdownView';
import {
  guardrailLabel, toolLabel,
  type AssistantMessage, type ChatMessage, type GuardrailFinding,
} from '@/lib/use-chat';

const SOURCE: Record<GuardrailFinding['source'], string> = { INPUT: '질문', OUTPUT: '답변' };

/** Turns that failed take the error colour; a stop or a cut answer is a caution. */
function noteClass(stopReason: string | undefined): string {
  if (stopReason === 'stopped') return 'notice';
  if (stopReason === 'error' || stopReason === 'bedrock_error') return 'notice notice-bad';
  return 'notice notice-warn';
}

function AssistantTurn({ message: m, running }: { message: AssistantMessage; running: boolean }) {
  const toolRunning = m.tools.some((t) => !t.done);
  return (
    <div className="space-y-2">
      {m.guardrail.map((g, i) => (
        <p key={`g${i}`} className={g.blocked ? 'badge badge-bad' : 'badge badge-warn'}>
          <ShieldAlert className="h-3 w-3" strokeWidth={1.5} aria-hidden />
          {SOURCE[g.source]} {g.blocked ? '차단' : '일부 가림'}
          {g.violations.length > 0 && `: ${g.violations.map(guardrailLabel).join(', ')}`}
        </p>
      ))}
      {m.unchecked.length > 0 && (
        <p className="notice notice-warn">
          {m.unchecked.map((s) => SOURCE[s]).join('과 ')} 가드레일 검사를 실행하지 못했습니다
        </p>
      )}

      {m.notes.map((note, i) => (
        <p key={`n${i}`} className="whitespace-pre-wrap text-xs leading-5 text-ink-500">{note}</p>
      ))}

      {m.tools.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label="호출한 도구">
          {m.tools.map((t, i) => (
            <li key={`t${i}`} className="tag" title={t.tool}>
              {t.done
                ? <Check className="h-3 w-3 text-ink-500" strokeWidth={1.5} aria-hidden />
                : <span className="live-dot" aria-hidden />}
              {toolLabel(t.tool)}
            </li>
          ))}
        </ul>
      )}

      {m.text && (
        <div className="text-ink-100">
          <MarkdownView text={m.text} />
        </div>
      )}

      {running && !m.text && (
        <p className="flex items-center gap-2 text-xs text-ink-500" role="status">
          <span className="live-dot" aria-hidden />
          {toolRunning
            ? '도구를 실행하고 있습니다'
            : m.tools.length > 0 ? '결과를 정리하고 있습니다' : '질문을 분석하고 있습니다'}
        </p>
      )}

      {m.note && <p className={noteClass(m.stopReason)}>{m.note}</p>}
      {!running && m.stopReason && !m.text && !m.note && (
        <p className="notice">답변이 없습니다</p>
      )}
    </div>
  );
}

export default function ChatThread({
  messages,
  streaming,
}: {
  messages: readonly ChatMessage[];
  streaming: boolean;
}) {
  return (
    <ol className="space-y-5">
      {messages.map((m, i) => (
        m.role === 'user' ? (
          <li key={m.id} className="flex justify-end">
            <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-ink-800 px-3 py-2 text-sm leading-6 text-ink-100">
              {m.text}
            </p>
          </li>
        ) : (
          <li key={m.id}>
            <AssistantTurn message={m} running={streaming && i === messages.length - 1} />
          </li>
        )
      ))}
    </ol>
  );
}
