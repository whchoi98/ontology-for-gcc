'use client';

// G — 캠페인 ROI. /campaign-roi/stream reads the average conversion rate and
// the average ROI over all CampaignAggregation nodes, scales the conversion
// rate by the coupon amount, draws a distribution around that estimate and
// writes a summary for the active department.
//
// The estimate depends on the coupon amount only. The segment and the
// duration are echoed back and handed to the summary as conditions; the lead
// says so, because the form would otherwise suggest they change the figure.
// The response's `note` is not shown: it names a method the API does not run.
// CampaignAggregation is labelled synthetic: data/synthetic/campaign_aggr.py
// rebuilds it from coupon and SMS facts with an estimated revenue and cost.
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
import type { Persona } from '@/lib/types';
import { useSseRun } from '@/lib/use-sse-run';

type StreamData = {
  text?: string;
  projected_conversion?: number | null;
  baseline_roi_pct?: number | null;
  segment_id?: string | null;
  coupon_amt?: number | null;
  duration_days?: number | null;
  chart_png_b64?: string | null;
  summary?: string;
};

type Sample = { amount: number; segment: string; days: number; label: string };

// Segment ids and names as the graph has them (seg-001 … seg-020, read
// through /objects/segment).
const SAMPLES: Record<Persona, Sample[]> = {
  marketing: [
    { amount: 1000, segment: 'seg-001', days: 30, label: '고급휘발유 충성 세그먼트에 1,000원, 30일' },
    { amount: 3000, segment: 'seg-014', days: 14, label: 'VIP 세그먼트에 3,000원, 14일' },
    { amount: 500, segment: 'seg-002', days: 60, label: '주말 장거리 세그먼트에 500원, 60일' },
  ],
  strategy: [
    { amount: 2000, segment: 'seg-001', days: 30, label: '고급휘발유 충성 세그먼트에 2,000원, 30일' },
    { amount: 1500, segment: 'seg-012', days: 21, label: '앱 비활성 세그먼트에 1,500원, 21일' },
    { amount: 1000, segment: 'seg-004', days: 45, label: '신규 가입 세그먼트에 1,000원, 45일' },
  ],
  'data-ai': [
    { amount: 1000, segment: 'seg-001', days: 30, label: '기준 조건 1,000원, 30일' },
    { amount: 5000, segment: 'seg-001', days: 30, label: '고액 쿠폰 5,000원, 30일' },
    { amount: 1000, segment: 'seg-001', days: 7, label: '단기 1,000원, 7일' },
  ],
  crm: [
    { amount: 1000, segment: 'seg-003', days: 30, label: 'PLCC 미보유 세그먼트에 1,000원, 30일' },
    { amount: 2000, segment: 'seg-013', days: 30, label: 'KIXX 멤버 세그먼트에 2,000원, 30일' },
    { amount: 800, segment: 'seg-010', days: 30, label: '쿠폰 사용 활발 세그먼트에 800원, 30일' },
  ],
  'retail-ops': [
    { amount: 1000, segment: 'seg-008', days: 30, label: '도시 출퇴근 세그먼트에 1,000원, 30일' },
    { amount: 1500, segment: 'seg-018', days: 21, label: '셀프 선호 세그먼트에 1,500원, 21일' },
    { amount: 1000, segment: 'seg-019', days: 30, label: '풀서비스 선호 세그먼트에 1,000원, 30일' },
  ],
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const int = (v: number | null | undefined) => (isNum(v) ? Math.round(v).toLocaleString('ko-KR') : '—');

const percent = (v: number | null | undefined) => (isNum(v) ? `${v.toFixed(2)}%` : '—');

/** A whole number typed into a field, or null when it is not one. An empty
 *  number field must not reach the API as `null`. */
function wholeNumber(text: string): number | null {
  const t = text.trim();
  return /^\d+$/.test(t) ? Number(t) : null;
}

export default function CampaignRoiPage() {
  const { active } = useActivePersona();
  const run = useSseRun();
  const { reset } = run;
  const [amount, setAmount] = useState('1000');
  const [segment, setSegment] = useState('seg-001');
  const [days, setDays] = useState('30');
  const [result, setResult] = useState<StreamData | null>(null);
  const [summary, setSummary] = useState('');

  const clear = useCallback(() => {
    setResult(null);
    setSummary('');
  }, []);

  useEffect(() => {
    clear();
    reset();
  }, [active, clear, reset]);

  const amountValue = wholeNumber(amount);
  const daysValue = wholeNumber(days);
  const valid = amountValue !== null && daysValue !== null && daysValue >= 1 && segment.trim() !== '';

  function simulate(couponAmt: number, segmentId: string, durationDays: number) {
    clear();
    void run.start<StreamData>(
      '/campaign-roi/stream',
      {
        coupon_amt: couponAmt,
        target_segment_id: segmentId,
        duration_days: durationDays,
        persona_id: active,
      },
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

  const conversion = result?.projected_conversion;
  const chart = typeof result?.chart_png_b64 === 'string' ? result.chart_png_b64 : '';
  const done = run.started && !run.running;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="G"
        title="캠페인 ROI"
        tech="Neptune CampaignAggregation 평균 · 쿠폰 금액 배수 · matplotlib 분포 차트 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-4xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          과거 캠페인 집계의 평균 전환율에 쿠폰 금액에 따른 배수를 곱해 예상 전환율을 계산하고,
          과거 캠페인의 평균 ROI와 함께 보여 줍니다. 세그먼트와 기간은 계산에 쓰이지 않고 요약의
          조건으로 전달됩니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && amountValue !== null && daysValue !== null) {
              simulate(amountValue, segment.trim(), daysValue);
            }
          }}
        >
          <label className="block w-36">
            <span className="label mb-1 block">쿠폰 금액 (원)</span>
            <input
              className="field font-mono"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="block w-36">
            <span className="label mb-1 block">세그먼트</span>
            <input
              className="field font-mono"
              value={segment}
              onChange={(e) => setSegment(e.target.value)}
              placeholder="seg-001"
            />
          </label>
          <label className="block w-28">
            <span className="label mb-1 block">기간 (일)</span>
            <input
              className="field font-mono"
              inputMode="numeric"
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </label>
          <RunButton running={run.running} onStop={run.stop} label="시뮬레이션" disabled={!valid} />
        </form>
        {!valid && (
          <p className="mt-2 text-xs text-ink-500">
            쿠폰 금액은 0 이상, 기간은 1 이상의 정수로 입력하고 세그먼트를 비우지 않습니다
          </p>
        )}

        <div className="mt-4">
          <h2 className="label mb-2">예시</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SAMPLES[active].map((s) => (
              <button
                key={`${s.amount}-${s.segment}-${s.days}`}
                type="button"
                className="chip"
                onClick={() => {
                  setAmount(String(s.amount));
                  setSegment(s.segment);
                  setDays(String(s.days));
                  simulate(s.amount, s.segment, s.days);
                }}
              >
                <span className="min-w-0 flex-1">{s.label}</span>
                <span className="id-tag shrink-0">{s.segment}</span>
              </button>
            ))}
          </div>
        </div>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {done && !run.error && !run.stopped && !result && (
          <p className="notice mt-4">시뮬레이션 결과를 받지 못했습니다. 다시 실행해 주세요</p>
        )}

        {result && (
          <>
            <div className="mt-6">
              <KpiStrip
                kpis={[
                  {
                    label: '예상 전환율',
                    value: isNum(conversion) ? percent(conversion * 100) : '—',
                    delta: '과거 평균 전환율 × 쿠폰 금액 배수',
                  },
                  {
                    label: '과거 캠페인 평균 ROI',
                    value: percent(result.baseline_roi_pct),
                    delta: '캠페인 집계 전체의 평균',
                  },
                  {
                    label: '쿠폰 금액',
                    value: isNum(result.coupon_amt) ? `${int(result.coupon_amt)}원` : '—',
                    delta: isNum(result.duration_days) ? `기간 ${int(result.duration_days)}일` : undefined,
                  },
                ]}
              />
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-500">
              대상 세그먼트
              {result.segment_id ? <span className="id-tag">{result.segment_id}</span> : '—'}
            </p>
          </>
        )}

        {(run.running || chart) && (
          <section className="mt-4" aria-labelledby="roi-chart">
            <h2 id="roi-chart" className="label h-6">전환율 분포</h2>
            <ChartImage base64Png={chart || undefined} alt="예상 전환율 주변의 분포" loading={run.running} />
            {chart && (
              <p className="mt-2 text-xs leading-5 text-ink-500">
                예상 전환율을 중심으로 정규분포에서 뽑은 표본의 히스토그램입니다. 실제 캠페인 결과의 분포가 아닙니다
              </p>
            )}
          </section>
        )}
        {done && !run.error && !run.stopped && result && !chart && (
          <p className="notice mt-4">차트를 그리지 못했습니다. 수치와 요약은 그대로 볼 수 있습니다</p>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="캠페인 ROI"
              scenarioCode="G"
              personaLabel={personaLabel(active)}
              sources={['synthetic:CampaignAggregation']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`campaign-roi-${active}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
