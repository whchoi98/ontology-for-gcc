'use client';

// Ops overview panel: the chat agent's tool calls, newest first.
// Polls GET /api/ops/live/trace (opsTrace). The API keeps the log in the
// memory of each task. Detail: /ops/trace.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { opsTrace, type TraceEvent } from '@/lib/api-client';

const POLL_MS = 3000;
/** The panel shows the newest calls only; /ops/trace reads the whole buffer. */
const PANEL_LIMIT = 20;
/** Longest input text kept per row; the detail page has the full value. */
const INPUT_MAX = 200;

// Every field is read as optional: an older API task sends no ts.
type Entry = Partial<TraceEvent>;

type Row = { seq: number; tool: string; input: string; ts: number | null; ms: number | null; failed: boolean };
type View = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; rows: Row[]; total: number };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** HH:MM:SS, local time. */
function clock(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

function oneLine(v: unknown): string {
  if (v === undefined || v === null) return '';
  try {
    return (JSON.stringify(v) ?? '').slice(0, INPUT_MAX);
  } catch {
    return '';
  }
}

/** A tool that raised comes back as {error: "..."}. */
function isFailure(output: unknown): boolean {
  return typeof output === 'object' && output !== null
    && typeof (output as { error?: unknown }).error === 'string';
}

export default function TracePanel() {
  const [view, setView] = useState<View>({ state: 'loading' });

  useEffect(() => {
    let alive = true;
    let inFlight = false;
    const poll = () => {
      // One request at a time, and none while the tab is in the background.
      if (inFlight || document.hidden) return;
      inFlight = true;
      opsTrace(PANEL_LIMIT)
        .then((res) => {
          if (!alive) return;
          const entries: Entry[] = Array.isArray(res?.trace) ? res.trace : [];
          const total = isNum(res?.total) ? res.total : entries.length;
          const first = total - entries.length;
          const rows = entries
            .map((e, i): Row => ({
              seq: first + i + 1,
              tool: typeof e.tool === 'string' && e.tool ? e.tool : '—',
              input: oneLine(e.input),
              ts: isNum(e.ts) ? e.ts : null,
              ms: isNum(e.ms) ? e.ms : null,
              failed: isFailure(e.output),
            }))
            .reverse();
          setView({ state: 'ready', rows, total });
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

  const hasTs = view.state === 'ready' && view.rows.some((r) => r.ts !== null);

  return (
    <section className="card flex flex-col overflow-hidden" aria-labelledby="ops-panel-trace">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-ink-700 px-4">
        <h2 id="ops-panel-trace" className="text-sm font-medium text-ink-100">도구 호출 기록</h2>
        {view.state === 'ready' && <span className="tag">{view.total.toLocaleString('ko-KR')}건</span>}
        <span className="font-mono text-2xs text-ink-500">{POLL_MS / 1000}초마다 다시 읽음</span>
        <Link
          href="/ops/trace"
          aria-label="도구 호출 트레이스 자세히 보기"
          className="ml-auto text-xs text-ink-400 transition-colors hover:text-ink-100"
        >
          자세히
        </Link>
      </div>

      {view.state === 'loading' && (
        <p className="flex items-center gap-2 px-4 py-3 text-xs text-ink-400" role="status">
          <span className="live-dot" />
          도구 호출 기록을 불러오는 중
        </p>
      )}
      {view.state === 'failed' && (
        <p className="notice notice-bad m-4" role="alert">도구 호출 기록을 불러오지 못했습니다</p>
      )}
      {view.state === 'ready' && view.rows.length === 0 && (
        <p className="px-4 py-3 text-xs text-ink-400">
          이 태스크에 기록된 도구 호출이 없습니다. 챗에서 질문하면 여기에 남습니다
        </p>
      )}
      {view.state === 'ready' && view.rows.length > 0 && (
        <ul className="max-h-72 divide-y divide-ink-800 overflow-y-auto">
          {view.rows.map((r) => (
            <li key={r.seq} className="flex h-9 items-center gap-3 px-4 font-mono text-xs">
              {hasTs && (
                <span className="w-16 shrink-0 text-ink-500">
                  {r.ts !== null ? clock(new Date(r.ts * 1000)) : '—'}
                </span>
              )}
              <span className="w-8 shrink-0 text-right text-ink-500">{r.seq}</span>
              <span className="tag shrink-0">{r.tool}</span>
              {r.failed && <span className="badge badge-bad shrink-0">오류</span>}
              <span className="min-w-0 flex-1 truncate text-ink-400" title={r.input}>{r.input || '—'}</span>
              <span className="w-20 shrink-0 text-right text-ink-100">
                {r.ms === null ? '—' : `${r.ms.toLocaleString('ko-KR')}ms`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
