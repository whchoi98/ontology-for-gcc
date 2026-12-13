'use client';

// E — 고객 클러스터링. /cluster/stream reads customer features from Neptune,
// runs KMeans with six clusters, asks the model for a name per cluster, draws
// a scatter plot and writes a summary for the active department. With
// `write_back` it also stores the names on the Cluster nodes and merges a
// BELONGS_TO edge per customer — the only scenario form that writes to the
// graph, so the checkbox says what it will change.
//
// Cluster i of the response is the node `cl-<i+1>`: names, centroids and the
// chart's colour bar are all indexed from 0.
//
// A department change clears the result: the summary on screen was written
// for the previous department.

import { useCallback, useEffect, useState } from 'react';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import ChartImage from '@/components/ChartImage';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel } from '@/lib/personas';
import { useSseRun } from '@/lib/use-sse-run';

type StreamData = {
  text?: string;
  wrote_back?: boolean;
  chart_png_b64?: string | null;
  labels?: (string | null)[];
  centroids?: (number | null)[][];
  assignments?: { cust_id?: string | null; cluster?: number | null }[];
  summary?: string;
};

type Cluster = { id: string; name: string; size: number; centroid: (number | null)[] };

type Result = { clusters: Cluster[]; customers: number; chart: string };

const EMPTY: Result = { clusters: [], customers: 0, chart: '' };

/** The API clusters at most this many customers, in cust_id order
 *  (`LIMIT 5000` in api/services/cluster_pipeline.py). */
const CUSTOMER_LIMIT = 5000;

// What a centroid's columns are. The API clusters on six standardised
// features; its sandbox path uses the first three, unscaled.
const FEATURES = ['거래 수', '총 매출', '고급휘발유 비중', 'VIP', '멤버십 등급', '시도 규모'];

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const int = (v: number) => v.toLocaleString('ko-KR');

/** Folds the per-customer assignments into one row per cluster. */
function toResult(d: StreamData): Result {
  const sizes = new Map<number, number>();
  for (const a of d.assignments ?? []) {
    if (isNum(a?.cluster)) sizes.set(a.cluster, (sizes.get(a.cluster) ?? 0) + 1);
  }
  const count = Math.max(d.centroids?.length ?? 0, ...[...sizes.keys()].map((k) => k + 1));
  const clusters = Array.from({ length: count }, (_, i) => ({
    id: `cl-${i + 1}`,
    name: (d.labels?.[i] ?? '').trim(),
    size: sizes.get(i) ?? 0,
    centroid: d.centroids?.[i] ?? [],
  }));
  return {
    clusters,
    customers: d.assignments?.length ?? 0,
    chart: typeof d.chart_png_b64 === 'string' ? d.chart_png_b64 : '',
  };
}

export default function ClusterPage() {
  const { active } = useActivePersona();
  const run = useSseRun();
  const { reset } = run;
  const [writeBack, setWriteBack] = useState(false);
  const [result, setResult] = useState<Result>(EMPTY);
  const [wroteBack, setWroteBack] = useState(false);
  const [summary, setSummary] = useState('');

  const clear = useCallback(() => {
    setResult(EMPTY);
    setWroteBack(false);
    setSummary('');
  }, []);

  useEffect(() => {
    clear();
    reset();
  }, [active, clear, reset]);

  function cluster() {
    clear();
    void run.start<StreamData>(
      '/cluster/stream',
      { persona_id: active, write_back: writeBack },
      (ev) => {
        if (ev.type === 'delta' && typeof ev.data.text === 'string') {
          const text = ev.data.text;
          setSummary((s) => s + text);
        } else if (ev.type === 'log' && ev.data.wrote_back === true) {
          setWroteBack(true);
        } else if (ev.type === 'result') {
          setResult(toResult(ev.data));
          if (typeof ev.data.summary === 'string') setSummary(ev.data.summary);
        }
      },
    );
  }

  const { clusters, customers, chart } = result;
  const filled = clusters.filter((c) => c.size > 0);
  const bySize = [...filled].sort((a, b) => b.size - a.size);
  const largest = bySize[0];
  const smallest = bySize[bySize.length - 1];
  const dims = clusters[0]?.centroid.length ?? 0;
  // Six columns are z-scores, three are raw means; anything else is not
  // something this page can name.
  const features = dims === FEATURES.length ? FEATURES : dims === 3 ? FEATURES.slice(0, 3) : [];
  const standardised = dims === FEATURES.length;
  const share = (size: number) => (customers > 0 ? `${((size / customers) * 100).toFixed(1)}%` : '—');
  const done = run.started && !run.running;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="E"
        title="고객 클러스터링"
        tech="Neptune Customer × FuelTransaction 특징 · KMeans 군집 6개 · Bedrock 군집 이름과 요약 · matplotlib 산점도"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          고객의 거래 수, 총 매출, 고급휘발유 비중, VIP 여부, 멤버십 등급, 거주 시도로 고객을 여섯 군집으로
          나누고 군집마다 이름을 붙입니다. 군집별 고객 수와 중심 값을 표로, 거래 수와 총 매출의 분포를
          차트로 보여 줍니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3"
          onSubmit={(e) => { e.preventDefault(); cluster(); }}
        >
          <label className="flex min-h-9 items-center gap-2 text-sm text-ink-100">
            <input
              type="checkbox"
              className="h-4 w-4 accent-accent-500"
              checked={writeBack}
              onChange={(e) => setWriteBack(e.target.checked)}
            />
            결과를 그래프에 저장
          </label>
          <RunButton running={run.running} onStop={run.stop} label="군집 생성" />
        </form>
        <p className="mt-2 text-xs text-ink-500">
          저장을 켜면 Cluster 노드의 이름을 새 이름으로 바꾸고, 고객마다 군집으로 가는 BELONGS_TO 관계를 만듭니다
        </p>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {wroteBack && <p className="notice mt-4">군집 이름과 고객의 소속 군집을 그래프에 기록했습니다</p>}
        {done && !run.error && !run.stopped && filled.length === 0 && (
          <p className="notice mt-4">
            군집을 만들지 못했습니다. 고객 특징을 읽지 못했거나 고객이 여섯 명보다 적습니다
          </p>
        )}

        {filled.length > 0 && (
          <>
            <div className="mt-6">
              <KpiStrip
                kpis={[
                  { label: '고객 수', value: `${int(customers)}명`, delta: '군집에 배정된 고객' },
                  { label: '군집 수', value: `${filled.length}개`, delta: '고객이 한 명 이상인 군집' },
                  {
                    label: '가장 큰 군집',
                    value: largest ? largest.id : '—',
                    delta: largest ? `${int(largest.size)}명, 전체의 ${share(largest.size)}` : undefined,
                  },
                  {
                    label: '가장 작은 군집',
                    value: smallest ? smallest.id : '—',
                    delta: smallest ? `${int(smallest.size)}명, 전체의 ${share(smallest.size)}` : undefined,
                  },
                ]}
              />
            </div>

            <div className="card mt-4 overflow-x-auto">
              <table className="table-plain">
                <thead>
                  <tr>
                    <th>군집</th>
                    <th>이름</th>
                    <th className="text-right">고객 수</th>
                    <th className="text-right">비중</th>
                    {features.map((f) => <th key={f} className="text-right">{f}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {clusters.map((c) => (
                    <tr key={c.id}>
                      <td><span className="id-tag">{c.id}</span></td>
                      <td>{c.name || '—'}</td>
                      <td className="text-right font-mono text-xs">{int(c.size)}</td>
                      <td>
                        <div className="flex items-center justify-end gap-2">
                          <span className="h-1 w-16 shrink-0 overflow-hidden rounded-sm bg-ink-700" aria-hidden>
                            <span
                              className={`block h-full ${c === largest ? 'bg-accent-400' : 'bg-ink-500'}`}
                              style={{ width: `${largest ? (c.size / largest.size) * 100 : 0}%` }}
                            />
                          </span>
                          <span className="w-12 text-right font-mono text-xs">{share(c.size)}</span>
                        </div>
                      </td>
                      {features.map((f, j) => {
                        const v = c.centroid[j];
                        if (!isNum(v)) return <td key={f} className="text-right font-mono text-xs">—</td>;
                        if (!standardised) {
                          return (
                            <td key={f} className="text-right font-mono text-xs">
                              {v.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}
                            </td>
                          );
                        }
                        // A z-score: a cluster stands out on a feature from about one
                        // standard deviation, so those are the bright ones.
                        const far = Math.abs(v) >= 1;
                        return (
                          <td key={f} className={`text-right font-mono text-xs ${far ? 'text-ink-100' : 'text-ink-500'}`}>
                            {v >= 0.005 ? '+' : ''}{Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {features.length > 0 && (
              <p className="mt-2 max-w-3xl text-xs leading-5 text-ink-500">
                {standardised
                  ? '특징 값은 표준화한 군집 중심입니다. 0이 군집화한 고객의 평균이고 1은 표준편차만큼 높다는 뜻입니다. 평균에서 표준편차 이상 벗어난 값을 밝게 표시했습니다'
                  : '특징 값은 군집에 든 고객의 평균입니다'}
              </p>
            )}
            {customers >= CUSTOMER_LIMIT && (
              <p className="mt-2 text-xs text-ink-500">
                고객 번호 순으로 {int(CUSTOMER_LIMIT)}명까지 읽어 군집화합니다. 그래프의 고객 전체가 아닐 수 있습니다
              </p>
            )}
          </>
        )}

        {(run.running || chart) && (
          <section className="mt-4" aria-labelledby="cluster-chart">
            <h2 id="cluster-chart" className="label h-6">거래 수와 총 매출 산점도</h2>
            <ChartImage base64Png={chart || undefined} alt="군집별 거래 수와 총 매출 산점도" loading={run.running} />
            {chart && (
              <p className="mt-2 text-xs text-ink-500">
                점 하나가 고객 한 명이고 색이 군집입니다. 색 막대의 0번이 cl-1입니다
              </p>
            )}
          </section>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="고객 클러스터링"
              scenarioCode="E"
              personaLabel={personaLabel(active)}
              sources={['real:Customer', 'real:FuelTransaction']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`cluster-${active}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
