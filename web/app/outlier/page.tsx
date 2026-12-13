'use client';

// K — 이상 행동 탐지. Runs one fuel-buying pattern over the customers
// (POST /outlier/detect-stream), lists the customers that match and ends with
// the summary for the active department.

import { useEffect, useState } from 'react';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel } from '@/lib/personas';
import { fuelGradeLabel } from '@/lib/standards';
import { useSseRun } from '@/lib/use-sse-run';

type Match = Record<string, unknown>;

/** The fields differ by pattern: `count` (혼유) or `matches_count`,
 *  `cohort_size` and `coverage` (전환). `matches` holds the first 50. */
type Result = {
  pattern?: string | null;
  count?: number | null;
  matches_count?: number | null;
  matches?: Match[] | null;
  cohort_size?: number | null;
  coverage?: string | null;
  error?: string | null;
};

type StreamData = Result & { text?: string; summary?: string };

// `what` says what the API's query for the pattern checks. `byDepartment`:
// the query runs over the customer group the API picks for the department
// (api/services/cohort.py); the others scan every transaction.
const PATTERNS = [
  {
    id: 'pm_m_mixing',
    label: '고급·보통 휘발유 혼유',
    what: '고급휘발유와 보통휘발유를 모두 주유한 적이 있는 고객을 찾습니다',
    byDepartment: false,
  },
  {
    id: 'fuel_grade_transition',
    label: '경유에서 휘발유로 전환',
    what: '거래가 다섯 번 이상이고, 가장 최근 거래는 휘발유인데 그보다 네 번 앞선 거래는 경유인 고객을 찾습니다. 검사하는 고객군은 부서에 따라 다릅니다',
    byDepartment: true,
  },
  {
    id: 'app_signup_after_install',
    label: '앱 설치 후 가입',
    what: '이 패턴은 API에 탐지 쿼리가 아직 없어 일치 고객을 돌려주지 않습니다',
    byDepartment: false,
  },
] as const;

/** The 혼유 query stops counting here. */
const COUNT_CAP = 5000;

const COLUMN_LABEL: Record<string, string> = {
  cust_id: '고객 번호',
  grades: '주유한 유종',
  prev: '이전 유종',
  now: '최근 유종',
};
const GRADE_COLUMNS: ReadonlySet<string> = new Set(['grades', 'prev', 'now']);

// This stream uses two generic phase names for its own steps.
const PHASE_LABEL: Record<string, string> = {
  querying: '대상 고객군 선정',
  compute_done: '탐지 완료',
};

const int = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—';

function cell(key: string, value: unknown): React.ReactNode {
  if (value === null || value === undefined || value === '') return '—';
  if (key === 'cust_id') return <span className="id-tag">{String(value)}</span>;
  const text = (v: unknown) => (GRADE_COLUMNS.has(key) && typeof v === 'string' ? fuelGradeLabel(v) : String(v));
  return Array.isArray(value) ? value.map(text).join(', ') : text(value);
}

export default function OutlierPage() {
  const { active } = useActivePersona();
  const run = useSseRun(PHASE_LABEL);
  const { reset } = run;
  const [pattern, setPattern] = useState<string>(PATTERNS[0].id);
  const [result, setResult] = useState<Result | null>(null);
  const [summary, setSummary] = useState('');
  // The pattern the shown result was run for.
  const [ranPattern, setRanPattern] = useState<string>(PATTERNS[0].id);

  // The customers checked and the summary both depend on the department: drop
  // the result when it changes.
  useEffect(() => {
    reset();
    setResult(null);
    setSummary('');
  }, [active, reset]);

  function detect() {
    setResult(null);
    setSummary('');
    setRanPattern(pattern);
    void run.start<StreamData>('/outlier/detect-stream', { pattern, persona_id: active }, (ev) => {
      if (ev.type === 'delta' && typeof ev.data.text === 'string') {
        const chunk = ev.data.text;
        setSummary((s) => s + chunk);
      } else if (ev.type === 'result') {
        setResult(ev.data);
        if (typeof ev.data.summary === 'string') setSummary(ev.data.summary);
      }
    });
  }

  const chosen = PATTERNS.find((p) => p.id === pattern) ?? PATTERNS[0];
  const ran = PATTERNS.find((p) => p.id === ranPattern) ?? PATTERNS[0];
  const done = run.started && !run.running;

  const matches = Array.isArray(result?.matches) ? result.matches : null;
  const matched = typeof result?.count === 'number' ? result.count
    : typeof result?.matches_count === 'number' ? result.matches_count
      : matches ? matches.length : null;
  const capped = matched !== null && matched >= COUNT_CAP;
  const columns = matches && matches.length > 0 ? Object.keys(matches[0]) : [];
  const failed = typeof result?.error === 'string' && result.error !== '';

  const kpis = result && matched !== null
    ? [
        {
          label: '일치 고객',
          value: int(matched),
          delta: capped ? `상한 ${int(COUNT_CAP)}명에 닿아 더 많을 수 있음` : ran.label,
        },
        ...(typeof result.cohort_size === 'number'
          ? [{
              label: '검사한 고객',
              value: int(result.cohort_size),
              delta: result.coverage ? `검사 범위 ${result.coverage}` : undefined,
            }]
          : []),
        { label: '표에 나온 고객', value: int(matches?.length ?? 0), delta: '일치 고객 가운데 앞에서부터' },
      ]
    : null;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="K"
        title="이상 행동 탐지"
        tech="Neptune FuelTransaction 유종 패턴 조회 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-4xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          주유 거래의 유종 기록에서 정해 둔 패턴에 맞는 고객을 찾아 목록으로 보여 주고,
          결과를 부서 관점으로 요약합니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); detect(); }}
        >
          <label className="block w-72">
            <span className="label mb-1 block">패턴</span>
            <select className="field" value={pattern} onChange={(e) => setPattern(e.target.value)}>
              {PATTERNS.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </label>
          <RunButton running={run.running} onStop={run.stop} label="탐지" />
        </form>
        <p className="mt-2 max-w-3xl text-xs leading-5 text-ink-500">{chosen.what}</p>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {failed && (
          <p className="notice notice-bad mt-4">
            탐지 쿼리가 실패했습니다. 아래 일치 고객 수는 결과가 아닙니다
          </p>
        )}
        {done && !run.error && !run.stopped && result && matched === null && (
          <p className="notice mt-4">
            「{ran.label}」 패턴은 API가 일치 고객을 돌려주지 않았습니다. 아래 요약은 탐지 결과 없이 작성된 것입니다
          </p>
        )}
        {done && !run.error && !run.stopped && !failed && matched === 0 && (
          <p className="notice mt-4">
            이 패턴에 맞는 고객이 없습니다
            {ran.byDepartment && '. 부서를 바꾸면 검사하는 고객군이 달라집니다'}
          </p>
        )}
        {done && !run.error && !run.stopped && !result && (
          <p className="notice mt-4">탐지 결과를 받지 못했습니다. 다시 실행해 주세요</p>
        )}

        {kpis && (
          <div className="mt-6">
            <KpiStrip kpis={kpis} />
          </div>
        )}

        {matches && matches.length > 0 && (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <h2 className="text-sm font-medium text-ink-100">일치 고객</h2>
              <span className="badge badge-warn">{ran.label}</span>
              {matched !== null && matched > matches.length && (
                <span className="text-xs text-ink-500">
                  {int(matched)}명 가운데 {int(matches.length)}명을 표시합니다
                </span>
              )}
            </div>
            <div className="card mt-2 overflow-x-auto">
              <table className="table-plain">
                <thead>
                  <tr>
                    {columns.map((key) => (
                      <th key={key} className={COLUMN_LABEL[key] ? undefined : 'font-mono'}>
                        {COLUMN_LABEL[key] ?? key}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matches.map((m, i) => (
                    <tr key={typeof m.cust_id === 'string' ? m.cust_id : i}>
                      {columns.map((key) => (
                        <td key={key}>{cell(key, m[key])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="이상 행동 탐지"
              scenarioCode="K"
              personaLabel={personaLabel(active)}
              sources={['real:Customer', 'real:FuelTransaction']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`outlier-${ranPattern}-${active}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
