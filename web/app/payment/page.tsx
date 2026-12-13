'use client';

// L — 결제·멤버십. Aggregates FuelTransaction by payment type × fuel grade ×
// 시도 and writes a summary for the active department.
//
// This page is the reference for the scenario pages: one header row, a short
// lead, a form with labelled fields and a run / stop button, the phases, the
// figures, the table, the summary. See web/CLAUDE.md "Scenario page".

import { useEffect, useState } from 'react';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel } from '@/lib/personas';
import { FUEL_GRADES, SIDO, fuelGradeLabel } from '@/lib/standards';
import { useSseRun } from '@/lib/use-sse-run';

type Row = {
  payment?: string | null;
  grade?: string | null;
  sido?: string | null;
  tx?: number | null;
  revenue?: number | null;
  avg_price?: number | null;
};

type StreamData = { text?: string; matrix?: Row[]; summary?: string };

/** The API returns at most this many combinations, by revenue. */
const ROW_LIMIT = 100;

const int = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—';

export default function PaymentPage() {
  const { active } = useActivePersona();
  const run = useSseRun();
  const [grade, setGrade] = useState('');
  const [sido, setSido] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState('');

  function analyze() {
    setRows([]);
    setSummary('');
    void run.start<StreamData>(
      '/payment/stream',
      { persona_id: active, fuel_grade: grade || null, sido_nm: sido || null },
      (ev) => {
        if (ev.type === 'delta' && typeof ev.data.text === 'string') {
          const text = ev.data.text;
          setSummary((s) => s + text);
        } else if (ev.type === 'result') {
          if (Array.isArray(ev.data.matrix)) setRows(ev.data.matrix);
          if (typeof ev.data.summary === 'string') setSummary(ev.data.summary);
        }
      },
    );
  }

  // Runs on open and again when the department changes: the same matrix is
  // summarised from that department's point of view.
  useEffect(() => {
    analyze();
    // `analyze` reads the current filters; only a department change re-runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const totalTx = rows.reduce((a, r) => a + (r.tx ?? 0), 0);
  const totalRevenue = rows.reduce((a, r) => a + (r.revenue ?? 0), 0);
  const byPayment = new Map<string, number>();
  for (const r of rows) {
    if (r.payment) byPayment.set(r.payment, (byPayment.get(r.payment) ?? 0) + (r.tx ?? 0));
  }
  const top = [...byPayment.entries()].sort((a, b) => b[1] - a[1])[0];
  const done = run.started && !run.running;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="L"
        title="결제·멤버십"
        tech="Neptune FuelTransaction × GasStation 집계 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          주유 거래를 결제 수단, 유종, 시도 조합으로 집계해 거래 수, 매출, 평균 단가를 보여 줍니다.
          부서를 바꾸면 같은 집계를 그 부서의 KPI 관점으로 다시 요약합니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); analyze(); }}
        >
          <label className="block w-44">
            <span className="label mb-1 block">유종</span>
            <select className="field" value={grade} onChange={(e) => setGrade(e.target.value)}>
              <option value="">전체</option>
              {FUEL_GRADES.map((g) => (
                <option key={g.value} value={g.value}>{g.label}</option>
              ))}
            </select>
          </label>
          <label className="block w-44">
            <span className="label mb-1 block">시도</span>
            <select className="field" value={sido} onChange={(e) => setSido(e.target.value)}>
              <option value="">전국</option>
              {SIDO.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <RunButton running={run.running} onStop={run.stop} label="분석" />
        </form>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {done && !run.error && !run.stopped && rows.length === 0 && (
          <p className="notice mt-4">조건에 맞는 거래가 없습니다. 유종이나 시도를 바꿔 보세요</p>
        )}

        {rows.length > 0 && (
          <>
            <div className="mt-6">
              <KpiStrip
                kpis={[
                  { label: '거래 수', value: int(totalTx), delta: '표에 나온 조합의 합계' },
                  { label: '매출', value: `${(totalRevenue / 1e8).toFixed(1)}억 원`, delta: '표에 나온 조합의 합계' },
                  { label: '조합 수', value: int(rows.length), delta: '결제 수단 × 유종 × 시도' },
                  {
                    label: '거래가 가장 많은 결제 수단',
                    value: top ? top[0] : '—',
                    delta: top ? `${int(top[1])}건` : undefined,
                  },
                ]}
              />
            </div>

            <div className="card mt-4 overflow-x-auto">
              <table className="table-plain">
                <thead>
                  <tr>
                    <th>결제 수단</th>
                    <th>유종</th>
                    <th>시도</th>
                    <th className="text-right">거래 수</th>
                    <th className="text-right">매출 (원)</th>
                    <th className="text-right">평균 단가 (원/L)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.payment}-${r.grade}-${r.sido}-${i}`}>
                      <td className="font-mono text-xs">{r.payment ?? '—'}</td>
                      <td>{fuelGradeLabel(r.grade)}</td>
                      <td>{r.sido ?? '—'}</td>
                      <td className="text-right font-mono text-xs">{int(r.tx)}</td>
                      <td className="text-right font-mono text-xs">{int(r.revenue)}</td>
                      <td className="text-right font-mono text-xs">{int(r.avg_price)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length >= ROW_LIMIT && (
              <p className="mt-2 text-xs text-ink-500">
                매출이 큰 순서로 {ROW_LIMIT}개 조합까지 보여 줍니다. 조건을 좁히면 나머지를 볼 수 있습니다
              </p>
            )}
          </>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="결제·멤버십"
              scenarioCode="L"
              personaLabel={personaLabel(active)}
              sources={['real:FuelTransaction', 'real:PaymentMethod', 'real:GasStation']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`payment-${active}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
