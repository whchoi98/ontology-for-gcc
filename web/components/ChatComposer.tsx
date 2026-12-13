'use client';

// The input of a chat surface: follow-up questions for the last answer, the
// question field and the send button, which is 「중단」 while an answer runs.

import { useState } from 'react';
import { Send } from 'lucide-react';
import { RunButton } from './RunButton';
import { CHAT_MSG_MAX } from '@/lib/input-limits';
import type { Chat } from '@/lib/use-chat';

interface Props {
  chat: Chat;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
}

export function ChatComposer({ chat, placeholder = '질문을 입력하세요', autoFocus, className = '' }: Props) {
  const [draft, setDraft] = useState('');

  function submit() {
    if (!draft.trim() || chat.streaming) return;
    chat.send(draft);
    setDraft('');
  }

  return (
    <div className={className}>
      {chat.followups.length > 0 && !chat.streaming && (
        <div className="mb-3 space-y-1">
          <p className="label">이어서 물어볼 질문</p>
          {chat.followups.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => chat.send(q)}>
              {q}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        className="flex items-end gap-2"
      >
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter breaks the line. While an IME is
            // composing (Korean), Enter only commits the syllable.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          rows={2}
          maxLength={CHAT_MSG_MAX}
          placeholder={placeholder}
          aria-label="질문"
          autoFocus={autoFocus}
          className="field min-h-[3.75rem] flex-1 resize-none leading-5"
        />
        <RunButton
          running={chat.streaming}
          onStop={chat.stop}
          label="보내기"
          icon={<Send strokeWidth={1.5} />}
          disabled={!draft.trim()}
        />
      </form>
      {draft.length >= CHAT_MSG_MAX && (
        <p className="mt-1 text-2xs text-ink-500">
          질문은 {CHAT_MSG_MAX.toLocaleString('ko-KR')}자까지 입력할 수 있습니다
        </p>
      )}
    </div>
  );
}
