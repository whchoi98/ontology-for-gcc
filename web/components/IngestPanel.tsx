'use client';

// Ops overview panel: Neptune node count per class, largest first.
// Reads GET /api/ops/live/ingest once (opsIngest). Detail: /ops/ingest.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { opsIngest } from '@/lib/api-client';
import { classMeta } from '@/lib/ontology-meta';

type Row = { name: string; ko: string | null; count: number | null };
type View = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; rows: Row[] };

export default function IngestPanel() {
  const [view, setView] = useState<View>({ state: 'loading' });

  useEffect(() => {
    let alive = true;
    opsIngest()
      .then((res) => {
        if (!alive) return;
        const rows = (Array.isArray(res?.counts) ? res.counts : [])
          .map((c): Row => {
            const name = String(c.class);
            // The API sends -1 for a class Neptune did not answer for.
            const known = typeof c.count === 'number' && Number.isFinite(c.count) && c.count >= 0;
            return { name, ko: classMeta(name)?.ko ?? null, count: known ? c.count : null };
          })
          .sort((a, b) => (b.count ?? -1) - (a.count ?? -1));
        setView({ state: 'ready', rows });
      })
      .catch(() => { if (alive) setView({ state: 'failed' }); });
    return () => { alive = false; };
  }, []);

  return (
    <section className="card flex flex-col overflow-hidden" aria-labelledby="ops-panel-ingest">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-ink-700 px-4">
        <h2 id="ops-panel-ingest" className="text-sm font-medium text-ink-100">Neptune 노드 수</h2>
        {view.state === 'ready' && (
          <span className="tag">클래스 {view.rows.length.toLocaleString('ko-KR')}개</span>
        )}
        <Link
          href="/ops/ingest"
          aria-label="데이터 적재 자세히 보기"
          className="ml-auto text-xs text-ink-400 transition-colors hover:text-ink-100"
        >
          자세히
        </Link>
      </div>

      {view.state === 'loading' && (
        <p className="flex items-center gap-2 px-4 py-3 text-xs text-ink-400" role="status">
          <span className="live-dot" />
          Neptune에 노드 수를 묻는 중
        </p>
      )}
      {view.state === 'failed' && (
        <p className="notice notice-bad m-4" role="alert">노드 수를 불러오지 못했습니다</p>
      )}
      {view.state === 'ready' && view.rows.length === 0 && (
        <p className="px-4 py-3 text-xs text-ink-400">API가 돌려준 클래스가 없습니다</p>
      )}
      {view.state === 'ready' && view.rows.length > 0 && (
        <div className="max-h-72 overflow-y-auto">
          <table className="table-plain">
            <thead>
              <tr>
                <th className="sticky top-0 bg-ink-900">클래스</th>
                <th className="sticky top-0 bg-ink-900">API가 센 레이블</th>
                <th className="sticky top-0 bg-ink-900 text-right">노드 수</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r) => (
                <tr key={r.name}>
                  <td>{r.ko ?? '—'}</td>
                  <td className="font-mono text-xs text-ink-400">{r.name}</td>
                  <td className="text-right font-mono text-xs">
                    {r.count === null ? '—' : r.count.toLocaleString('ko-KR')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
