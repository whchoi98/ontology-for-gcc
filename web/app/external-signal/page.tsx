'use client';

// J — 외부 시그널 융합. Counts one customer's card consumption index, app
// events and survey responses (or the totals over all customers when no id is
// given) and has two texts written from them: a short explanation and the
// five-section summary. Calls POST /external-signal/fuse-stream, which sends
// the two texts on separate delta channels (`narrative`, `summary`).

import { useEffect, useState } from 'react';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import { MarkdownView } from '@/components/MarkdownView';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { CUST_ID_MAX } from '@/lib/input-limits';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel } from '@/lib/personas';
import type { Persona } from '@/lib/types';
import { useSseRun } from '@/lib/use-sse-run';

/** One row of `fused_rows`: the per-customer shape, the all-customers shape,
 *  or `{ error }` when the graph query failed. */
type FusedRow = {
  cust_id?: string | null;
  vip?: string | null;
  index_count?: number | null;
  app_events?: number | null;
  survey_responses?: number | null;
  cust_n?: number | null;
  app_events_total?: number | null;
  avg_car_idx?: number | null;
  has_idx_count?: number | null;
  error?: string | null;
};

type StreamData = {
  text?: string;
  channel?: string;
  fused_rows?: FusedRow[];
  narrative?: string;
  summary?: string;
};

type Sample = { persona: Persona; cid: string; label: string };

// Every id is a Customer in the graph; the label is that customer's own
// attributes. An empty id asks for the totals over all customers.
const SAMPLES: Sample[] = [
  { persona: 'marketing',  cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'marketing',  cid: '5',   label: '20대, 서울, Gold 등급' },
  { persona: 'marketing',  cid: '12',  label: '20대, 서울, Black 등급' },
  { persona: 'strategy',   cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'strategy',   cid: '15',  label: '50대, 부산, Gold 등급' },
  { persona: 'strategy',   cid: '460', label: '40대, 경기, Gold 등급' },
  { persona: 'data-ai',    cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'data-ai',    cid: '12',  label: '20대, 서울, Black 등급' },
  { persona: 'data-ai',    cid: '',    label: '전체 고객 집계' },
  { persona: 'crm',        cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'crm',        cid: '5',   label: '20대, 서울, Gold 등급' },
  { persona: 'crm',        cid: '460', label: '40대, 경기, Gold 등급' },
  { persona: 'retail-ops', cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'retail-ops', cid: '12',  label: '20대, 서울, Black 등급' },
  { persona: 'retail-ops', cid: '',    label: '전체 고객 집계' },
];

const int = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—';

const fixed = (v: number | null | undefined, digits: number) =>
  typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—';

const yesNo = (v: string | null | undefined) => (v === 'Y' ? '예' : v === 'N' ? '아니요' : '—');

export default function ExternalSignalPage() {
  const { active } = useActivePersona();
  const run = useSseRun();
  const { reset } = run;
  const [cid, setCid] = useState('1');
  const [rows, setRows] = useState<FusedRow[] | null>(null);
  const [narrative, setNarrative] = useState('');
  const [summary, setSummary] = useState('');
  // The id the shown result was asked for ('' = all customers).
  const [target, setTarget] = useState('');

  // Both texts are written for one department: drop them when it changes.
  useEffect(() => {
    reset();
    setRows(null);
    setNarrative('');
    setSummary('');
  }, [active, reset]);

  function fuse(id = cid) {
    const custId = id.trim();
    setRows(null);
    setNarrative('');
    setSummary('');
    setTarget(custId);
    void run.start<StreamData>(
      '/external-signal/fuse-stream',
      { persona_id: active, cust_id: custId || null },
      (ev) => {
        if (ev.type === 'delta' && typeof ev.data.text === 'string') {
          const chunk = ev.data.text;
          if (ev.data.channel === 'summary') setSummary((s) => s + chunk);
          else setNarrative((n) => n + chunk);
        } else if (ev.type === 'result') {
          if (Array.isArray(ev.data.fused_rows)) setRows(ev.data.fused_rows);
          if (typeof ev.data.narrative === 'string') setNarrative(ev.data.narrative);
          if (typeof ev.data.summary === 'string') setSummary(ev.data.summary);
        }
      },
    );
  }

  const samples = SAMPLES.filter((s) => s.persona === active);
  const done = run.started && !run.running;
  const row = rows?.[0];
  const queryFailed = typeof row?.error === 'string';
  const figures = row && !queryFailed
    ? target
      ? [
          { label: '소비 지수 레코드', value: int(row.index_count) },
          { label: '앱 이벤트', value: int(row.app_events) },
          { label: '설문 응답', value: int(row.survey_responses) },
          { label: 'VIP', value: yesNo(row.vip) },
        ]
      : [
          { label: '앱 이벤트', value: int(row.app_events_total), delta: '전체 고객' },
          { label: '소비 지수 레코드', value: int(row.has_idx_count), delta: '전체 고객' },
          // Both are taken over the joined rows (customer × app event ×
          // index), so `cust_n` is not a count of distinct customers.
          { label: '자동차 필요 지수 평균', value: fixed(row.avg_car_idx, 2), delta: '집계 행 기준' },
          { label: '집계 행', value: int(row.cust_n), delta: '고객과 앱 이벤트, 지수의 조합' },
        ]
    : null;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="J"
        title="외부 시그널 융합"
        tech="Neptune 소비 지수 × 앱 이벤트 × 설문 집계 · Bedrock 설명 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-4xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          고객 한 명의 카드 소비 지수, 앱 이벤트, 설문 응답 건수를 모아 짧은 설명과 부서 관점의 요약을 차례로 작성합니다.
          고객 번호를 비우면 전체 고객의 합계로 작성합니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); fuse(); }}
        >
          <label className="block w-64">
            <span className="label mb-1 block">고객 번호</span>
            <input
              className="field font-mono"
              maxLength={CUST_ID_MAX}
              value={cid}
              onChange={(e) => setCid(e.target.value)}
              placeholder="비우면 전체 고객"
            />
          </label>
          <RunButton running={run.running} onStop={run.stop} label="분석" />
        </form>

        <div className="mt-6">
          <div className="label mb-2">예시</div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {samples.map((s) => (
              <button
                key={`${s.cid}-${s.label}`}
                type="button"
                className="chip"
                disabled={run.running}
                onClick={() => { setCid(s.cid); fuse(s.cid); }}
              >
                {s.cid && <span className="id-tag">{s.cid}</span>}
                <span className="min-w-0 truncate">{s.label}</span>
              </button>
            ))}
          </div>
        </div>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {queryFailed && (
          <p className="notice notice-bad mt-4">
            그래프 조회가 실패해 집계 없이 작성된 글입니다. 다시 실행해 주세요
          </p>
        )}
        {done && !run.error && !run.stopped && rows !== null && rows.length === 0 && (
          <p className="notice mt-4">
            {target
              ? '이 번호의 고객을 찾지 못했습니다. 아래 글은 집계 없이 작성된 것입니다'
              : '집계 결과가 비어 있습니다'}
          </p>
        )}

        {figures && (
          <div className="mt-6">
            <div className="mb-2 flex items-center gap-2 text-xs text-ink-400">
              대상
              {target ? <span className="id-tag">{target}</span> : <span className="text-ink-100">전체 고객</span>}
            </div>
            <KpiStrip kpis={figures} />
          </div>
        )}

        {run.started && (
          <>
            <section className="card mt-4 p-5" aria-label="설명">
              <div className="mb-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
                <h2 className="text-sm font-medium text-ink-100">설명</h2>
                <span className="text-xs text-ink-400">{personaLabel(active)} 관점</span>
              </div>
              {narrative ? (
                <MarkdownView text={narrative} />
              ) : run.running ? (
                <p className="flex items-center gap-2 text-sm text-ink-400">
                  <span className="live-dot" />
                  설명을 작성하고 있습니다
                </p>
              ) : (
                <p className="text-sm text-ink-500">
                  {run.stopped ? '설명이 작성되기 전에 중단했습니다' : '설명을 받지 못했습니다'}
                </p>
              )}
            </section>

            <div className="mt-4">
              <InsightReport
                title="외부 시그널 융합"
                scenarioCode="J"
                personaLabel={personaLabel(active)}
                sources={
                  target
                    ? ['external:ConsumptionIndex', 'real:AppEvent', 'real:SurveyResponse', 'real:Customer']
                    : ['external:ConsumptionIndex', 'real:AppEvent', 'real:Customer']
                }
                summary={summary}
                loading={run.running}
                stopped={run.stopped}
                filenameBase={`external-signal-${target || 'all'}-${active}`}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
