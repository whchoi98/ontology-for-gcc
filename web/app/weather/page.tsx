'use client';

// N — 날씨 × 주유 상관. Joins WeatherObservation to FuelTransaction by 시도
// and date, computes the correlation of rain and transaction count, draws a
// chart and writes a summary for the active department. A typed question is
// handed to the summary, which answers it first. Calls POST /weather/stream.

import { useEffect, useState } from 'react';
import ChartImage from '@/components/ChartImage';
import WeatherOverlay, { type WeatherRow } from '@/components/WeatherOverlay';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { WEATHER_QUESTION_MAX } from '@/lib/input-limits';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel } from '@/lib/personas';
import { SIDO } from '@/lib/standards';
import type { Persona } from '@/lib/types';
import { useSseRun } from '@/lib/use-sse-run';

type StreamData = {
  text?: string;
  /** One row per weather row, with the transactions of its 시도 and date. */
  rows?: WeatherRow[];
  total_rows?: number | null;
  weather_count?: number | null;
  tx_keys_count?: number | null;
  /** `null` under five rows, or when rain or the count does not vary. */
  correlation_rain_tx?: number | null;
  /** Empty when the chart could not be drawn. */
  chart_png_b64?: string;
  summary?: string;
};

type Sample = { persona: Persona; sido: string; label: string; nl: string };

// Three per department. `sido` fills the select ('' = 전국) and `nl` the
// question, which goes to the summary as written. The summary is given the
// correlation of rainfall and transaction count and, per 시도, the averages
// of transaction count, revenue, temperature and rainfall, so a question only
// asks about those. Seasons, forecasts, membership grades or self-service
// share are not in what the API reads.
const SAMPLES: Sample[] = [
  { persona: 'marketing', sido: '',     label: '강수량과 거래 수의 상관',
    nl: '강수량과 거래 수의 상관이 캠페인 발송 시점을 정하는 근거로 쓸 만큼 뚜렷한가요' },
  { persona: 'marketing', sido: '서울', label: '비 오는 날의 발송 전략',
    nl: '서울의 강수량과 거래 수 관계를 보고 비 예보가 있는 날의 발송 전략을 제안해 주세요' },
  { persona: 'marketing', sido: '부산', label: '기온, 강수량, 거래 수 요약',
    nl: '부산의 평균 기온, 강수량, 거래 수를 요약하고 캠페인에 참고할 점을 알려 주세요' },

  { persona: 'strategy', sido: '',     label: '날씨 영향이 커 보이는 시도',
    nl: '시도별 평균 거래 수와 평균 강수량을 비교해 날씨 영향이 커 보이는 시도를 알려 주세요' },
  { persona: 'strategy', sido: '강원', label: '고객 유지 관점의 해석',
    nl: '강원의 강수량과 거래 수 관계를 고객 유지 관점에서 해석해 주세요' },
  { persona: 'strategy', sido: '제주', label: '강수량과 거래 수 관계',
    nl: '제주의 강수량과 거래 수 관계를 요약해 주세요' },

  { persona: 'data-ai', sido: '',     label: '상관계수 해석의 주의점',
    nl: '이 상관계수를 해석할 때 표본 크기와 결합 방식에서 주의할 점은 무엇인가요' },
  { persona: 'data-ai', sido: '서울', label: '상관계수의 의미',
    nl: '서울의 상관계수가 의미 있는 관계를 보여 준다고 할 수 있나요' },
  { persona: 'data-ai', sido: '대구', label: '결합한 데이터의 한계',
    nl: '대구의 결합 데이터가 몇 행인지와 이 분석의 한계를 설명해 주세요' },

  { persona: 'crm', sido: '',     label: '회원 안내 시점에 활용',
    nl: '날씨와 거래 수의 관계를 멤버십 혜택 안내 시점에 어떻게 활용할 수 있나요' },
  { persona: 'crm', sido: '인천', label: '회원 안내 관점의 요약',
    nl: '인천의 강수량과 거래 수 관계를 회원 안내 관점에서 요약해 주세요' },
  { persona: 'crm', sido: '경기', label: '거래 수와 매출 요약',
    nl: '경기의 평균 거래 수와 매출을 요약하고 회원 안내에 참고할 점을 알려 주세요' },

  { persona: 'retail-ops', sido: '',     label: '거래가 많은 시도와 비가 많은 시도',
    nl: '평균 거래 수가 많은 시도와 평균 강수량이 많은 시도를 나란히 보여 주세요' },
  { persona: 'retail-ops', sido: '광주', label: '비 오는 날의 주유소 운영',
    nl: '광주의 강수량과 거래 수 관계를 보고 비 오는 날 주유소 운영에 참고할 점을 알려 주세요' },
  { persona: 'retail-ops', sido: '울산', label: '기온, 강수량, 거래 수 요약',
    nl: '울산의 평균 기온, 강수량, 거래 수를 요약해 주세요' },
];

/** The API reads the transactions of at most this many customers. */
const CUSTOMER_LIMIT = 5000;

// This stream uses three generic phase names for its own steps.
const PHASE_LABEL: Record<string, string> = {
  merging: '시도와 날짜로 결합',
  compute_done: '결합 완료',
  computing: '상관계수 계산',
};

const int = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—';

export default function WeatherPage() {
  const { active } = useActivePersona();
  const run = useSseRun(PHASE_LABEL);
  const { reset } = run;
  const [sido, setSido] = useState('');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<StreamData | null>(null);
  const [summary, setSummary] = useState('');
  // The 시도 the shown result was asked for ('' = 전국).
  const [target, setTarget] = useState('');

  // The summary and the sample questions belong to one department: drop the
  // result and the question when it changes.
  useEffect(() => {
    reset();
    setResult(null);
    setSummary('');
    setQuestion('');
  }, [active, reset]);

  function analyze(sidoNm = sido, nl = question) {
    setResult(null);
    setSummary('');
    setTarget(sidoNm);
    void run.start<StreamData>(
      '/weather/stream',
      { persona_id: active, sido_nm: sidoNm || null, nl_query: nl.trim() || null },
      (ev) => {
        if (ev.type === 'delta' && typeof ev.data.text === 'string') {
          const chunk = ev.data.text;
          setSummary((s) => s + chunk);
        } else if (ev.type === 'result') {
          setResult(ev.data);
          if (typeof ev.data.summary === 'string') setSummary(ev.data.summary);
        }
      },
    );
  }

  const samples = SAMPLES.filter((s) => s.persona === active);
  const done = run.started && !run.running;

  const rows = Array.isArray(result?.rows) ? result.rows : [];
  const chart = result?.chart_png_b64 ?? '';
  const withTx = rows.filter((row) => typeof row.tx_count === 'number' && row.tx_count > 0).length;
  const corr = result?.correlation_rain_tx;
  const hasCorr = typeof corr === 'number' && Number.isFinite(corr);

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="N"
        title="날씨 × 주유 상관"
        tech="Neptune WeatherObservation × FuelTransaction 결합 · Pearson 상관 · matplotlib 차트 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          시도별 시간 단위 날씨 데이터에 같은 시도, 같은 날짜의 주유 거래를 붙여 강수량과 거래 수의 상관계수를 계산하고
          차트와 요약을 만듭니다. 질문을 적으면 요약이 그 질문에 먼저 답합니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); analyze(); }}
        >
          <label className="block w-44">
            <span className="label mb-1 block">시도</span>
            <select className="field" value={sido} onChange={(e) => setSido(e.target.value)}>
              <option value="">전국</option>
              {SIDO.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="block min-w-0 flex-1 basis-80">
            <span className="label mb-1 block">질문</span>
            <input
              className="field"
              maxLength={WEATHER_QUESTION_MAX}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="비워 두면 기본 요약을 작성합니다"
            />
          </label>
          <RunButton running={run.running} onStop={run.stop} label="분석" />
        </form>

        <div className="mt-6">
          <div className="label mb-2">예시</div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {samples.map((s) => (
              <button
                key={`${s.sido}-${s.label}`}
                type="button"
                className="chip"
                disabled={run.running}
                title={s.nl}
                onClick={() => { setSido(s.sido); setQuestion(s.nl); analyze(s.sido, s.nl); }}
              >
                <span className="tag">{s.sido || '전국'}</span>
                <span className="min-w-0 truncate">{s.label}</span>
              </button>
            ))}
          </div>
        </div>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {done && !run.error && !run.stopped && result === null && (
          <p className="notice mt-4">분석 결과를 받지 못했습니다. 다시 실행해 주세요</p>
        )}
        {done && !run.error && !run.stopped && result !== null && rows.length === 0 && (
          <p className="notice mt-4">날씨 데이터를 받지 못했습니다. 다시 실행해 주세요</p>
        )}
        {rows.length > 0 && withTx === 0 && (
          <p className="notice mt-4">
            날씨 데이터가 있는 날짜에 주유 거래가 없어 상관계수를 계산하지 못했습니다
          </p>
        )}

        {result !== null && rows.length > 0 && (
          <div className="mt-6">
            <KpiStrip
              kpis={[
                { label: '날씨 데이터', value: `${int(result.weather_count)}건`, delta: '시도, 날짜, 시간 단위' },
                { label: '거래 집계', value: `${int(result.tx_keys_count)}개`, delta: '거래가 있는 시도와 날짜 조합' },
                {
                  label: '거래가 붙은 행',
                  value: `${int(withTx)}행`,
                  delta: `결합한 ${int(result.total_rows)}행 가운데`,
                },
                {
                  label: '강수량과 거래 수의 상관계수',
                  value: hasCorr ? corr.toFixed(3) : '—',
                  delta: hasCorr ? 'Pearson r, 결합한 행 기준' : '행이 적거나 값이 변하지 않아 계산하지 않음',
                },
              ]}
            />
          </div>
        )}

        {(run.running || chart) && (
          <section className="mt-4" aria-labelledby="weather-chart">
            <h2 id="weather-chart" className="label h-6">강수량과 거래 수, 시도별 평균 거래 수</h2>
            <ChartImage
              base64Png={chart || undefined}
              alt="강수량과 거래 수 산점도, 시도별 평균 거래 수 막대"
              loading={run.running}
            />
            {chart && (
              <p className="mt-2 text-xs leading-5 text-ink-500">
                왼쪽은 날씨 데이터 한 건이 점 하나이고 색은 기온입니다. 같은 시도의 같은 날 점은 거래 수가 같습니다
              </p>
            )}
          </section>
        )}
        {done && !run.error && !run.stopped && rows.length > 0 && !chart && (
          <p className="notice mt-4">차트를 그리지 못했습니다. 수치와 요약은 그대로 볼 수 있습니다</p>
        )}

        {rows.length > 0 && (
          <section className="mt-4" aria-labelledby="weather-table">
            <h2 id="weather-table" className="label h-6">날씨와 거래 집계</h2>
            <div className="card overflow-x-auto">
              <WeatherOverlay rows={rows} />
            </div>
            <p className="mt-2 text-xs leading-5 text-ink-500">
              거래 수와 매출은 고객 {int(CUSTOMER_LIMIT)}명까지의 거래를 고객 거주 시도와 날짜로 집계한 값입니다.
              강수량은 시간별 값을 더했고 기온은 평균입니다
            </p>
          </section>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="날씨 × 주유 상관"
              scenarioCode="N"
              personaLabel={personaLabel(active)}
              sources={['external:WeatherObservation', 'real:FuelTransaction', 'real:Customer']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`weather-${target || 'all'}-${active}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
