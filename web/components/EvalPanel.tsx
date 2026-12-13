'use client';

// Ops overview panel: the saved evaluation scoreboard.
// Reads GET /api/ops/live/eval once (opsEval). Detail: /ops/eval.

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { opsEval, type EvalResponse, type EvalScenarioRow } from '@/lib/api-client';

// scripts/eval_wow_queries.py fails a run below this pass rate.
const PASS_THRESHOLD_PCT = 85;

// The scoreboard file has had two row shapes: one row per query (the client
// type) and one row per scenario (scenario, total, pass_pct). Both are read.
type Row = EvalScenarioRow & { scenario?: string | null; total?: number | null; pass_pct?: number | null };
type View = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; data: EvalResponse; rows: Row[] };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const pct = (v: number) => v.toLocaleString('ko-KR', { maximumFractionDigits: 1 });

export default function EvalPanel() {
  const [view, setView] = useState<View>({ state: 'loading' });

  useEffect(() => {
    let alive = true;
    opsEval()
      .then((data) => {
        if (!alive) return;
        const scenarios: Row[] = Array.isArray(data?.scenarios) ? data.scenarios : [];
        const rows: Row[] = scenarios.length > 0 ? scenarios : Array.isArray(data?.rows) ? data.rows : [];
        setView({ state: 'ready', data: data ?? {}, rows });
      })
      .catch(() => { if (alive) setView({ state: 'failed' }); });
    return () => { alive = false; };
  }, []);

  // Without rows the API still sends `overall_pass_pct: 0`. That is "not
  // evaluated", not a 0% pass rate.
  const passPct = view.state !== 'ready' || view.rows.length === 0
    ? null
    : isNum(view.data.overall_pass_pct) ? view.data.overall_pass_pct
    : isNum(view.data.pass_rate) ? view.data.pass_rate * 100
    : null;

  return (
    <section className="card flex flex-col overflow-hidden" aria-labelledby="ops-panel-eval">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-ink-700 px-4">
        <h2 id="ops-panel-eval" className="text-sm font-medium text-ink-100">평가 결과</h2>
        {passPct !== null && (
          <span className={passPct >= PASS_THRESHOLD_PCT ? 'badge badge-ok' : 'badge badge-bad'}>
            {pct(passPct)}% 통과
          </span>
        )}
        <Link
          href="/ops/eval"
          aria-label="평가 결과 자세히 보기"
          className="ml-auto text-xs text-ink-400 transition-colors hover:text-ink-100"
        >
          자세히
        </Link>
      </div>

      {view.state === 'loading' && (
        <p className="flex items-center gap-2 px-4 py-3 text-xs text-ink-400" role="status">
          <span className="live-dot" />
          평가 결과를 불러오는 중
        </p>
      )}
      {view.state === 'failed' && (
        <p className="notice notice-bad m-4" role="alert">평가 결과를 불러오지 못했습니다</p>
      )}
      {view.state === 'ready' && view.rows.length === 0 && (
        <div className="px-4 py-3">
          <p className="text-xs text-ink-400">
            {view.data.error ? 'API가 스코어보드 파일을 읽지 못했습니다' : '저장된 평가 결과가 없습니다'}
          </p>
          {(view.data.error ?? view.data.note) && (
            <p className="mt-1 break-words font-mono text-xs leading-5 text-ink-500">
              {view.data.error ?? view.data.note}
            </p>
          )}
        </div>
      )}
      {view.state === 'ready' && view.rows.length > 0 && (
        <div className="max-h-72 overflow-y-auto">
          <table className="table-plain">
            <thead>
              <tr>
                <th className="sticky top-0 bg-ink-900">항목</th>
                <th className="sticky top-0 bg-ink-900 text-right">케이스 수</th>
                <th className="sticky top-0 bg-ink-900">결과</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r, i) => (
                <tr key={`${r.id ?? r.scenario ?? ''}-${i}`}>
                  <td className="w-full max-w-0 truncate" title={r.q ?? undefined}>
                    {r.scenario ?? r.q ?? r.id ?? '—'}
                  </td>
                  <td className="text-right font-mono text-xs">
                    {isNum(r.total) ? r.total.toLocaleString('ko-KR') : '—'}
                  </td>
                  <td><Result row={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Result({ row }: { row: Row }) {
  if (row.error) return <span className="badge badge-warn" title={row.error}>오류</span>;
  if (typeof row.passed === 'boolean') {
    return row.passed
      ? <span className="badge badge-ok">통과</span>
      : <span className="badge badge-bad">실패</span>;
  }
  if (isNum(row.pass_pct)) {
    return (
      <span className={row.pass_pct >= PASS_THRESHOLD_PCT ? 'badge badge-ok' : 'badge badge-bad'}>
        {pct(row.pass_pct)}% 통과
      </span>
    );
  }
  return <span className="text-ink-500">—</span>;
}
