'use client';

// Ops overview panel: the AgentCore Memory snapshot, field by field as the
// API sent it. Reads GET /api/ops/live/memory once (opsMemory).
// Detail: /ops/memory.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { opsMemory, type MemorySnapshot } from '@/lib/api-client';

type View = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; data: MemorySnapshot };

/** One response value as text. Lists show their length; the detail page has the rows. */
function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') return Number.isFinite(v) ? v.toLocaleString('ko-KR') : '—';
  if (typeof v === 'string' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return `${v.length.toLocaleString('ko-KR')}건`;
  try {
    return JSON.stringify(v) ?? '—';
  } catch {
    return '—';
  }
}

export default function MemoryPanel() {
  const [view, setView] = useState<View>({ state: 'loading' });

  useEffect(() => {
    let alive = true;
    opsMemory()
      .then((data) => { if (alive) setView({ state: 'ready', data: data ?? {} }); })
      .catch(() => { if (alive) setView({ state: 'failed' }); });
    return () => { alive = false; };
  }, []);

  // The note is a sentence, not a field: it goes under the fields.
  const fields = view.state === 'ready'
    ? Object.entries(view.data).filter(([key]) => key !== 'note')
    : [];
  const note = view.state === 'ready' ? view.data.note : undefined;

  return (
    <section className="card flex flex-col overflow-hidden" aria-labelledby="ops-panel-memory">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-ink-700 px-4">
        <h2 id="ops-panel-memory" className="text-sm font-medium text-ink-100">메모리 스냅샷</h2>
        <Link
          href="/ops/memory"
          aria-label="메모리 히스토리 자세히 보기"
          className="ml-auto text-xs text-ink-400 transition-colors hover:text-ink-100"
        >
          자세히
        </Link>
      </div>

      {view.state === 'loading' && (
        <p className="flex items-center gap-2 px-4 py-3 text-xs text-ink-400" role="status">
          <span className="live-dot" />
          메모리 스냅샷을 불러오는 중
        </p>
      )}
      {view.state === 'failed' && (
        <p className="notice notice-bad m-4" role="alert">메모리 스냅샷을 불러오지 못했습니다</p>
      )}
      {view.state === 'ready' && (
        <div className="max-h-72 overflow-y-auto px-4 py-2">
          {fields.length === 0 && !note && <p className="py-1 text-xs text-ink-400">API가 돌려준 값이 없습니다</p>}
          {fields.length > 0 && (
            <dl>
              {fields.map(([key, value]) => (
                <div key={key} className="flex items-start gap-3 py-1">
                  <dt className="w-24 shrink-0 font-mono text-xs leading-5 text-ink-500">{key}</dt>
                  <dd className="min-w-0 flex-1 break-words font-mono text-xs leading-5 text-ink-100">{show(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {note && <p className="py-1 font-mono text-xs leading-5 text-ink-500">{note}</p>}
        </div>
      )}
    </section>
  );
}
