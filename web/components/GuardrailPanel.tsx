'use client';

// Ops overview panel: what the guardrail acted on in chat, newest first.
// Polls GET /api/ops/live/guardrail (opsGuardrail). The API keeps the log in
// the memory of each task. Detail: /ops/guardrail.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { opsGuardrail } from '@/lib/api-client';

const POLL_MS = 5000;

type Row = { seq: number; source: string; violations: string[]; snippet: string };
type View = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; rows: Row[] };

export default function GuardrailPanel() {
  const [view, setView] = useState<View>({ state: 'loading' });

  useEffect(() => {
    let alive = true;
    let inFlight = false;
    const poll = () => {
      // One request at a time, and none while the tab is in the background.
      if (inFlight || document.hidden) return;
      inFlight = true;
      opsGuardrail()
        .then((res) => {
          if (!alive) return;
          const rows = (Array.isArray(res?.guardrail) ? res.guardrail : [])
            .map((e, i): Row => ({
              seq: i + 1,
              source: typeof e.source === 'string' && e.source ? e.source : '—',
              violations: Array.isArray(e.violations) ? e.violations.map(String) : [],
              snippet: typeof e.snippet === 'string' ? e.snippet : '',
            }))
            .reverse();
          setView({ state: 'ready', rows });
        })
        .catch(() => { if (alive) setView({ state: 'failed' }); })
        .finally(() => { inFlight = false; });
    };
    poll();
    const timer = window.setInterval(poll, POLL_MS);
    // Catch up as soon as the tab is shown again.
    document.addEventListener('visibilitychange', poll);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, []);

  return (
    <section className="card flex flex-col overflow-hidden" aria-labelledby="ops-panel-guardrail">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-ink-700 px-4">
        <h2 id="ops-panel-guardrail" className="text-sm font-medium text-ink-100">가드레일 개입 기록</h2>
        {view.state === 'ready' && <span className="tag">{view.rows.length.toLocaleString('ko-KR')}건</span>}
        <span className="font-mono text-2xs text-ink-500">{POLL_MS / 1000}초마다 다시 읽음</span>
        <Link
          href="/ops/guardrail"
          aria-label="가드레일 자세히 보기"
          className="ml-auto text-xs text-ink-400 transition-colors hover:text-ink-100"
        >
          자세히
        </Link>
      </div>

      {view.state === 'loading' && (
        <p className="flex items-center gap-2 px-4 py-3 text-xs text-ink-400" role="status">
          <span className="live-dot" />
          가드레일 기록을 불러오는 중
        </p>
      )}
      {view.state === 'failed' && (
        <p className="notice notice-bad m-4" role="alert">가드레일 기록을 불러오지 못했습니다</p>
      )}
      {view.state === 'ready' && view.rows.length === 0 && (
        <p className="px-4 py-3 text-xs text-ink-400">이 태스크에 기록된 개입이 없습니다</p>
      )}
      {view.state === 'ready' && view.rows.length > 0 && (
        <ul className="max-h-72 divide-y divide-ink-800 overflow-y-auto">
          {view.rows.map((r) => (
            <li key={r.seq} className="flex h-9 items-center gap-2 px-4 font-mono text-xs">
              <span className="w-8 shrink-0 text-right text-ink-500">{r.seq}</span>
              <span className="tag shrink-0">{r.source}</span>
              {r.violations.slice(0, 2).map((v) => (
                <span key={v} className="tag shrink-0">{v}</span>
              ))}
              {r.violations.length > 2 && (
                <span className="shrink-0 text-ink-500">외 {r.violations.length - 2}개</span>
              )}
              <span className="min-w-0 flex-1 truncate text-ink-400" title={r.snippet}>{r.snippet}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
