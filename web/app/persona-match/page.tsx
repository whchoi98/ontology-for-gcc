'use client';

// D — 페르소나 매칭. /persona-match/stream reads each customer's transaction
// count, total amount and VIP flag from Neptune, scores them against the
// five departments' KPI rules and writes a summary for the active department.
//
// The scores are not on one scale: each department reads a different figure
// and has its own maximum, and 데이터·AI gets the same score for everyone.
// The note under the table says so, and the bars are drawn against the
// highest score in the result rather than against 1.
//
// A department change clears the result: the summary on screen was written
// for the previous department.

import { useCallback, useEffect, useState } from 'react';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { useActivePersona } from '@/lib/persona-context';
import { PERSONAS, personaLabel } from '@/lib/personas';
import type { Persona } from '@/lib/types';
import { useSseRun } from '@/lib/use-sse-run';

type Match = {
  cust_id?: string | number | null;
  best_persona?: string | null;
  all_scores?: Record<string, number | null> | null;
};

type StreamData = {
  text?: string;
  matches?: Match[];
  avg_scores?: Record<string, number | null>;
  best_counts?: Record<string, number | null>;
  summary?: string;
};

type Sample = { ids: string; label: string };

// The labels state attributes these customers have in the graph (cohort, age,
// grade, 시도, PLCC and VIP flags, read through /objects/customer/<id>).
const SAMPLES: Record<Persona, Sample[]> = {
  marketing: [
    { ids: '1,2,3,4,5', label: '20대부터 50대까지 5명' },
    { ids: '1,5,12,15,19', label: '20대 3명과 30대, 50대 각 1명' },
    { ids: '1,2,3,4,5,460,401,288,471,342', label: 'deep-history와 coupon-only 코호트 10명' },
  ],
  strategy: [
    { ids: '460,401,288,471,342', label: 'coupon-only 코호트 5명' },
    { ids: '1,2,3', label: 'deep-history 코호트 3명' },
    { ids: '12,15,19', label: 'Black, Gold, Silver 등급 각 1명' },
  ],
  'data-ai': [
    { ids: '1,2,3,4,5,6,7,8,9,10', label: '고객 번호 1번부터 10번까지' },
    { ids: '460,401,288,471,342', label: 'coupon-only 코호트 5명의 점수 분포' },
    { ids: '1,12,15', label: 'Silver, Black, Gold 등급 각 1명' },
  ],
  crm: [
    { ids: '1,2,3,4,5', label: 'Silver 2명과 Gold 3명' },
    { ids: '460,401,288', label: 'PLCC 보유 1명과 미보유 2명' },
    { ids: '12,15,19', label: '등급이 다른 3명, VIP 1명 포함' },
  ],
  'retail-ops': [
    { ids: '1,2,3', label: '서울 2명과 경남 1명' },
    { ids: '460,401,288,471,342', label: '경기, 경남, 서울에 사는 5명' },
    { ids: '1,2,3,4,5', label: '서울, 경남, 강원에 사는 5명' },
  ],
};

/** Ids as typed: commas, spaces or line breaks between them, duplicates dropped. */
function parseIds(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter(Boolean))];
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const score = (v: number | null | undefined) => (isNum(v) ? v.toFixed(3) : '—');

/** Department name for a score key; the key itself when the API adds one the
 *  web does not know. */
const deptName = (id: string | null | undefined) =>
  PERSONAS.find((p) => p.id === id)?.label ?? id ?? '—';

/** The department with the highest figure in a `{department: number}` map. */
function topEntry(map: Record<string, number | null> | undefined): [string, number] | undefined {
  return Object.entries(map ?? {})
    .filter((e): e is [string, number] => isNum(e[1]))
    .sort((a, b) => b[1] - a[1])[0];
}

/** Gap between a customer's highest and second-highest score. */
function margin(m: Match): number | null {
  const sorted = Object.values(m.all_scores ?? {}).filter(isNum).sort((a, b) => b - a);
  return sorted.length >= 2 ? sorted[0] - sorted[1] : null;
}

export default function PersonaMatchPage() {
  const { active } = useActivePersona();
  const run = useSseRun();
  const { reset } = run;
  const [ids, setIds] = useState('1,2,3,4,5,460,401,288,471,342');
  /** The ids of the last run, to order the rows and to name the ones the
   *  graph does not have. */
  const [requested, setRequested] = useState<string[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [avgScores, setAvgScores] = useState<Record<string, number | null>>({});
  const [bestCounts, setBestCounts] = useState<Record<string, number | null>>({});
  const [summary, setSummary] = useState('');

  const clear = useCallback(() => {
    setMatches([]);
    setAvgScores({});
    setBestCounts({});
    setSummary('');
  }, []);

  useEffect(() => {
    clear();
    reset();
  }, [active, clear, reset]);

  function match(text: string) {
    const custIds = parseIds(text);
    if (custIds.length === 0) return;
    clear();
    setRequested(custIds);
    void run.start<StreamData>(
      '/persona-match/stream',
      { cust_ids: custIds, persona_id: active },
      (ev) => {
        if (ev.type === 'delta' && typeof ev.data.text === 'string') {
          const chunk = ev.data.text;
          setSummary((s) => s + chunk);
        } else if (ev.type === 'result') {
          if (Array.isArray(ev.data.matches)) setMatches(ev.data.matches);
          if (ev.data.avg_scores) setAvgScores(ev.data.avg_scores);
          if (ev.data.best_counts) setBestCounts(ev.data.best_counts);
          if (typeof ev.data.summary === 'string') setSummary(ev.data.summary);
        }
      },
    );
  }

  // Rows in the order the ids were entered; the API returns them unordered.
  const position = new Map(requested.map((id, i) => [id, i]));
  const rows = [...matches].sort(
    (a, b) => (position.get(String(a.cust_id)) ?? requested.length) - (position.get(String(b.cust_id)) ?? requested.length),
  );
  const found = new Set(matches.map((m) => String(m.cust_id)));
  const missing = requested.filter((id) => !found.has(id));

  // Score columns: the five departments in their usual order, then any key
  // the web does not know.
  const keys = new Set(matches.flatMap((m) => Object.keys(m.all_scores ?? {})));
  const columns = [
    ...PERSONAS.map((p) => p.id as string).filter((id) => keys.has(id)),
    ...[...keys].filter((k) => !PERSONAS.some((p) => p.id === k)),
  ];
  const maxScore = Math.max(0, ...matches.flatMap((m) => Object.values(m.all_scores ?? {}).filter(isNum)));

  const margins = matches.map(margin).filter(isNum);
  const avgMargin = margins.length > 0 ? margins.reduce((a, b) => a + b, 0) / margins.length : null;
  const mostBest = topEntry(bestCounts);
  const highestAvg = topEntry(avgScores);
  const done = run.started && !run.running;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="D"
        title="페르소나 매칭"
        tech="Neptune Customer × FuelTransaction 집계 · 부서별 KPI 규칙 점수 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          고객 번호를 입력하면 고객마다 거래 수, 누적 결제 금액, VIP 여부를 읽어 다섯 부서의 KPI 규칙으로
          부서별 점수를 계산합니다. 점수가 가장 높은 부서와 1, 2위 점수 차이를 함께 보여 줍니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); match(ids); }}
        >
          <label className="block min-w-0 flex-1 basis-80">
            <span className="label mb-1 block">고객 번호</span>
            <textarea
              className="field font-mono"
              rows={2}
              value={ids}
              onChange={(e) => setIds(e.target.value)}
              placeholder="쉼표로 구분 (예: 1,2,3,4,5)"
            />
          </label>
          <RunButton
            running={run.running}
            onStop={run.stop}
            label="매칭"
            disabled={parseIds(ids).length === 0}
          />
        </form>
        <p className="mt-2 text-xs text-ink-500">
          비식별 고객 번호입니다. 실 코호트는 숫자이고 합성 룩어라이크는 la-로 시작합니다
        </p>

        <div className="mt-4">
          <h2 className="label mb-2">예시</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SAMPLES[active].map((s) => (
              <button
                key={s.ids}
                type="button"
                className="chip"
                onClick={() => { setIds(s.ids); match(s.ids); }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block">{s.label}</span>
                  <span className="block truncate font-mono text-2xs text-ink-500">{s.ids}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {done && !run.error && !run.stopped && matches.length === 0 && (
          <p className="notice mt-4">입력한 고객 번호가 그래프에 없습니다. 번호를 확인해 주세요</p>
        )}
        {matches.length > 0 && missing.length > 0 && (
          <p className="notice mt-4 flex flex-wrap items-center gap-2">
            그래프에 없어 점수를 내지 못한 번호
            {missing.map((id) => <span key={id} className="id-tag">{id}</span>)}
          </p>
        )}

        {matches.length > 0 && (
          <>
            <div className="mt-6">
              <KpiStrip
                kpis={[
                  {
                    label: '점수를 낸 고객',
                    value: `${matches.length.toLocaleString('ko-KR')}명`,
                    delta: `입력한 ${requested.length.toLocaleString('ko-KR')}명 중`,
                  },
                  {
                    label: '최고 점수가 가장 많은 부서',
                    value: mostBest ? deptName(mostBest[0]) : '—',
                    delta: mostBest ? `${mostBest[1].toLocaleString('ko-KR')}명` : undefined,
                  },
                  {
                    label: '평균 점수가 가장 높은 부서',
                    value: highestAvg ? deptName(highestAvg[0]) : '—',
                    delta: highestAvg ? `평균 ${score(highestAvg[1])}` : undefined,
                  },
                  { label: '1, 2위 점수 차이', value: score(avgMargin), delta: '고객 평균' },
                ]}
              />
            </div>

            <div className="card mt-4 overflow-x-auto">
              <table className="table-plain">
                <thead>
                  <tr>
                    <th>고객 번호</th>
                    <th>최고 점수 부서</th>
                    {columns.map((k) => <th key={k} className="text-right">{deptName(k)}</th>)}
                    <th className="text-right">1, 2위 차이</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((m, i) => (
                    <tr key={`${m.cust_id}-${i}`}>
                      <td><span className="id-tag">{m.cust_id ?? '—'}</span></td>
                      <td>{deptName(m.best_persona)}</td>
                      {columns.map((k) => {
                        const v = m.all_scores?.[k];
                        const best = k === m.best_persona;
                        const width = isNum(v) && maxScore > 0 ? Math.max(0, Math.min(100, (v / maxScore) * 100)) : 0;
                        return (
                          <td key={k}>
                            <div className="flex items-center justify-end gap-2">
                              <span className="h-1 w-12 shrink-0 overflow-hidden rounded-sm bg-ink-700" aria-hidden>
                                <span
                                  className={`block h-full ${best ? 'bg-accent-400' : 'bg-ink-500'}`}
                                  style={{ width: `${width}%` }}
                                />
                              </span>
                              <span className={`w-10 text-right font-mono text-xs ${best ? 'text-ink-100' : 'text-ink-400'}`}>
                                {score(v)}
                              </span>
                            </div>
                          </td>
                        );
                      })}
                      <td className="text-right font-mono text-xs">{score(margin(m))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 max-w-3xl text-xs leading-5 text-ink-500">
              부서마다 보는 지표와 최고점이 다릅니다. 마케팅은 누적 결제 금액, 고객전략과 리테일영업은 거래 수,
              CRM·회원사업은 VIP 여부로 점수를 매기고, 데이터·AI는 모든 고객에게 같은 점수를 줍니다.
              막대 길이는 이 결과에서 가장 높은 점수를 기준으로 그렸습니다
            </p>
          </>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="페르소나 매칭"
              scenarioCode="D"
              personaLabel={personaLabel(active)}
              sources={['real:Customer', 'real:FuelTransaction']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`persona-match-${active}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
