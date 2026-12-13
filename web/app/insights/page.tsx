'use client';

// C — 인사이트 카드. /insights/stream counts FuelTransaction by month and fuel
// grade, draws the trend as a PNG and writes a summary for the active
// department.
//
// The API has one topic, `fuel_grade_trend`; it is sent because the request
// model carries it. The summary is not streamed: it arrives with the chart
// and the rows in the `result` event.
//
// A department change clears the result: the summary on screen was written
// for the previous department.

import { useEffect, useState } from 'react';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import ChartImage from '@/components/ChartImage';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel } from '@/lib/personas';
import { fuelGradeLabel } from '@/lib/standards';
import { useSseRun } from '@/lib/use-sse-run';

type Row = { month?: string | null; grade?: string | null; n?: number | null };

type StreamData = { chart_png_b64?: string | null; summary?: string | null; rows?: Row[] };

/** The summary is written from the first rows of the aggregate only
 *  (`rows[:30]` in api/routers/insights.py), earliest month first. */
const SUMMARY_ROWS = 30;

const int = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—';

export default function InsightsPage() {
  const { active } = useActivePersona();
  const run = useSseRun();
  const { reset } = run;
  const [chart, setChart] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState('');

  useEffect(() => {
    setChart('');
    setRows([]);
    setSummary('');
    reset();
  }, [active, reset]);

  function generate() {
    setChart('');
    setRows([]);
    setSummary('');
    void run.start<StreamData>(
      '/insights/stream',
      { persona_id: active, topic: 'fuel_grade_trend' },
      (ev) => {
        if (ev.type !== 'result') return;
        setChart(typeof ev.data.chart_png_b64 === 'string' ? ev.data.chart_png_b64 : '');
        setRows(Array.isArray(ev.data.rows) ? ev.data.rows : []);
        setSummary(typeof ev.data.summary === 'string' ? ev.data.summary : '');
      },
    );
  }

  const months = [...new Set(rows.map((r) => r.month).filter((m): m is string => !!m))].sort();
  const total = rows.reduce((a, r) => a + (r.n ?? 0), 0);
  const byGrade = new Map<string, number>();
  for (const r of rows) {
    if (r.grade) byGrade.set(r.grade, (byGrade.get(r.grade) ?? 0) + (r.n ?? 0));
  }
  const grades = [...byGrade.entries()].sort((a, b) => b[1] - a[1]);
  const top = grades[0];
  const done = run.started && !run.running;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="C"
        title="인사이트 카드"
        tech="Neptune FuelTransaction 월별 유종별 집계 · matplotlib 차트 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-4xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          주유 거래를 월과 유종으로 집계해 추이 차트를 그리고, 그 집계를 {personaLabel(active)} 부서의
          KPI 관점으로 요약합니다. 부서를 바꾼 뒤 다시 생성하면 같은 집계에 그 부서의 요약이 붙습니다.
        </p>

        <div className="mt-6 flex flex-wrap items-end gap-3">
          <RunButton running={run.running} onStop={run.stop} onRun={generate} label="생성" />
        </div>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {done && !run.error && !run.stopped && rows.length === 0 && (
          <p className="notice mt-4">집계할 주유 거래가 없습니다</p>
        )}

        {rows.length > 0 && (
          <div className="mt-6">
            <KpiStrip
              kpis={[
                {
                  label: '집계 기간',
                  value: `${months.length.toLocaleString('ko-KR')}개월`,
                  delta: months.length > 0 ? `${months[0]}부터 ${months[months.length - 1]}까지` : undefined,
                },
                { label: '거래 수', value: int(total), delta: '월별 유종별 집계의 합계' },
                {
                  label: '유종',
                  value: `${grades.length}종`,
                  delta: grades.map(([g]) => fuelGradeLabel(g)).join(', ') || undefined,
                },
                {
                  label: '거래가 가장 많은 유종',
                  value: top ? fuelGradeLabel(top[0]) : '—',
                  delta: top ? `${int(top[1])}건` : undefined,
                },
              ]}
            />
          </div>
        )}

        {(run.running || chart) && (
          <section className="mt-4" aria-labelledby="insights-chart">
            <h2 id="insights-chart" className="label h-6">월별 유종별 거래 수</h2>
            <ChartImage base64Png={chart || undefined} alt="월별 유종별 거래 수 추이" loading={run.running} />
          </section>
        )}
        {done && !run.error && !run.stopped && rows.length > 0 && !chart && (
          <p className="notice mt-4">차트를 그리지 못했습니다. 집계와 요약은 그대로 볼 수 있습니다</p>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="인사이트 카드"
              scenarioCode="C"
              personaLabel={personaLabel(active)}
              sources={['real:FuelTransaction']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`insights-${active}`}
            />
            {summary && rows.length > SUMMARY_ROWS && (
              <p className="mt-2 text-xs text-ink-500">
                요약은 집계의 처음 {SUMMARY_ROWS}행, 가장 이른 달부터 읽고 작성합니다. 차트는 전체 기간을 그립니다
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
