'use client';

// The tool calls of one assistant turn, in call order: what was called, with
// which input, and the start of what came back. The right pane of /chat.

import { Check } from 'lucide-react';
import { toolLabel, type ToolCall } from '@/lib/use-chat';

export default function ToolCallPanel({
  tools,
  asked,
}: {
  tools: readonly ToolCall[];
  /** A question has been sent in this conversation. */
  asked: boolean;
}) {
  return (
    <section aria-label="도구 호출">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-sm font-medium text-ink-100">도구 호출</h2>
        {tools.length > 0 && <span className="tag">{tools.length}건</span>}
      </div>

      {tools.length === 0 ? (
        <p className="text-xs leading-5 text-ink-500">
          {asked
            ? '이 답변은 도구를 호출하지 않았습니다'
            : '질문을 보내면 Cally가 호출한 도구와 입력, 결과가 순서대로 표시됩니다'}
        </p>
      ) : (
        <ol className="space-y-2">
          {tools.map((t, i) => (
            <li key={i} className="card p-3">
              <div className="flex items-center gap-2">
                {t.done
                  ? <Check className="h-4 w-4 shrink-0 text-ink-500" strokeWidth={1.5} aria-hidden />
                  : <span className="live-dot mx-[5px]" aria-hidden />}
                <span className="min-w-0 flex-1 truncate text-xs text-ink-100">{toolLabel(t.tool)}</span>
                <span className="tag">{t.tool}</span>
              </div>
              {t.input !== undefined && (
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-2xs leading-4 text-ink-400">
                  {JSON.stringify(t.input, null, 2)}
                </pre>
              )}
              {t.summary && (
                <p className="mt-2 break-all border-t border-ink-800 pt-2 font-mono text-2xs leading-4 text-ink-500">
                  {t.summary}
                </p>
              )}
              {!t.done && <p className="mt-2 text-2xs text-ink-500">실행 중</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
