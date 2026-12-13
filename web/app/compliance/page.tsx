'use client';

// I — 약관·가드레일. For a list of customers and a marketing action: who has
// an agreement to a marketing-eligible term (발송 가능) and who has none
// (차단), and whether the action text trips the Bedrock guardrail. Calls
// POST /compliance/stream and ends with the summary for the active department.

import { useEffect, useState } from 'react';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { COMPLIANCE_ACTION_MAX } from '@/lib/input-limits';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel } from '@/lib/personas';
import type { Persona } from '@/lib/types';
import { useSseRun } from '@/lib/use-sse-run';

type Result = {
  action_cleaned?: string | null;
  guardrail_violations?: string[] | null;
  eligible_count?: number | null;
  blocked_count?: number | null;
  /** The API returns at most ten ids of each group. */
  eligible_sample?: string[] | null;
  blocked_sample?: string[] | null;
  recommendation?: string | null;
};

type StreamData = Result & { text?: string; summary?: string };

type Sample = { persona: Persona; ids: string; action: string };

const SAMPLES: Sample[] = [
  { persona: 'marketing',  ids: '1,2,3,4,5',             action: '고급휘발유 충성 고객 SMS 캠페인' },
  { persona: 'marketing',  ids: '460,401,288,471,342',   action: '쿠폰 발급과 SMS 알림' },
  { persona: 'marketing',  ids: '1,2,3,4,5,460,401,288', action: 'PUSH 마케팅 알림' },
  { persona: 'strategy',   ids: '1,2,3,4,5',             action: '신규 멤버십 등급 오퍼' },
  { persona: 'strategy',   ids: '12,15,19',              action: '20대 충성 캠페인' },
  { persona: 'strategy',   ids: '460,401,288',           action: '이탈 위험 고객 유지 캠페인' },
  { persona: 'data-ai',    ids: '1,2,3,4,5',             action: 'A/B 실험 그룹 분류' },
  { persona: 'data-ai',    ids: '460,401,288,471,342',   action: '모델 학습 데이터 수집 동의' },
  { persona: 'data-ai',    ids: '1,2,3',                 action: 'AI 추천 알림' },
  { persona: 'crm',        ids: '1,2,3,4,5',             action: 'PLCC 카드 안내' },
  { persona: 'crm',        ids: '460,401,288',           action: '멤버십 등급 변경 통지' },
  { persona: 'crm',        ids: '1,5,12',                action: '포인트 만료 알림' },
  { persona: 'retail-ops', ids: '1,2,3,4,5',             action: '인근 주유소 프로모션' },
  { persona: 'retail-ops', ids: '460,401,288,471,342',   action: '셀프 주유소 안내' },
  { persona: 'retail-ops', ids: '1,15,19',               action: '서울 권역 이벤트' },
];

// The API sets no limit on the id list; the cap keeps a pasted file out of
// the request.
const IDS_MAX_CHARS = 4000;

// This stream uses two generic phase names for the guardrail check.
const PHASE_LABEL: Record<string, string> = {
  detecting: '가드레일 검사',
  compute_done: '가드레일 검사 완료',
};

const int = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '—';

/** Customer ids from free text: commas, spaces or line breaks; each id once. */
function parseIds(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter(Boolean))];
}

function IdList({ ids, total }: { ids: string[]; total: number | null }) {
  if (ids.length === 0) return <p className="mt-3 text-sm text-ink-500">해당하는 고객이 없습니다</p>;
  const more = total !== null ? total - ids.length : 0;
  return (
    <>
      <ul className="mt-3 flex flex-wrap gap-2">
        {ids.map((id) => (
          <li key={id} className="id-tag">{id}</li>
        ))}
      </ul>
      {more > 0 && <p className="mt-2 text-xs text-ink-500">외 {int(more)}명</p>}
    </>
  );
}

export default function CompliancePage() {
  const { active } = useActivePersona();
  const run = useSseRun(PHASE_LABEL);
  const { reset } = run;
  const [ids, setIds] = useState('1,2,3,4,5');
  const [action, setAction] = useState('고급휘발유 충성 고객 대상 SMS 캠페인');
  const [result, setResult] = useState<Result | null>(null);
  const [summary, setSummary] = useState('');
  // What the shown result was asked for.
  const [sent, setSent] = useState<{ targets: string[]; action: string } | null>(null);

  // A result is judged and summarised for one department: drop it when the
  // department changes. The form keeps its values.
  useEffect(() => {
    reset();
    setResult(null);
    setSummary('');
    setSent(null);
  }, [active, reset]);

  function check(idsText = ids, actionText = action) {
    const targets = parseIds(idsText);
    const text = actionText.trim();
    if (targets.length === 0 || !text) return;
    setResult(null);
    setSummary('');
    setSent({ targets, action: text });
    void run.start<StreamData>(
      '/compliance/stream',
      { target_cust_ids: targets, marketing_action: text, persona_id: active },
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
  const canRun = parseIds(ids).length > 0 && action.trim().length > 0;
  const done = run.started && !run.running;

  const eligible = typeof result?.eligible_count === 'number' ? result.eligible_count : null;
  const blocked = typeof result?.blocked_count === 'number' ? result.blocked_count : null;
  const eligibleIds = result?.eligible_sample ?? [];
  const blockedIds = result?.blocked_sample ?? [];
  const violations = result?.guardrail_violations ?? [];
  // The API judges only the ids it finds as Customer nodes; the rest are in
  // neither group.
  const judged = (eligible ?? 0) + (blocked ?? 0);
  const missing = result && sent && eligible !== null && blocked !== null
    ? Math.max(0, sent.targets.length - judged) : 0;
  // Which ones, when both lists are complete (ten ids or fewer each).
  const listsComplete = eligibleIds.length === eligible && blockedIds.length === blocked;
  const judgedIds = new Set([...eligibleIds, ...blockedIds]);
  const missingIds = missing > 0 && listsComplete && sent
    ? sent.targets.filter((id) => !judgedIds.has(id)) : [];
  const clear = violations.length === 0 && blocked === 0 && (eligible ?? 0) > 0;
  const cleaned = result?.action_cleaned;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="I"
        title="약관·가드레일"
        tech="Neptune TermAgreement × Term 조회 · Bedrock Guardrails 문구 검사 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-4xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          발송 대상 고객을 마케팅 활용 약관에 동의 기록이 있는 고객(발송 가능)과 없는 고객(차단)으로 나누고,
          마케팅 액션 문구가 가드레일 정책에 걸리는지 검사합니다.
        </p>

        <form
          className="mt-6 grid gap-3"
          onSubmit={(e) => { e.preventDefault(); check(); }}
        >
          <label className="block">
            <span className="label mb-1 block">고객 번호</span>
            <textarea
              className="field font-mono"
              rows={2}
              maxLength={IDS_MAX_CHARS}
              value={ids}
              onChange={(e) => setIds(e.target.value)}
              placeholder="쉼표나 줄바꿈으로 구분"
            />
          </label>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block min-w-0 flex-1">
              <span className="label mb-1 block">마케팅 액션</span>
              <input
                className="field"
                maxLength={COMPLIANCE_ACTION_MAX}
                value={action}
                onChange={(e) => setAction(e.target.value)}
                placeholder="발송하려는 내용을 한 문장으로"
              />
            </label>
            <RunButton running={run.running} onStop={run.stop} label="검사" disabled={!canRun} />
          </div>
        </form>

        <div className="mt-6">
          <div className="label mb-2">예시</div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {samples.map((s) => (
              <button
                key={`${s.ids}-${s.action}`}
                type="button"
                className="chip"
                disabled={run.running}
                onClick={() => { setIds(s.ids); setAction(s.action); check(s.ids, s.action); }}
              >
                <span className="min-w-0 flex-1 truncate">{s.action}</span>
                <span className="tag">{parseIds(s.ids).length}명</span>
              </button>
            ))}
          </div>
        </div>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {done && !run.error && !run.stopped && !result && (
          <p className="notice mt-4">판정 결과를 받지 못했습니다. 다시 실행해 주세요</p>
        )}

        {result && sent && (
          <>
            <div className="mt-6">
              <KpiStrip
                kpis={[
                  { label: '대상 고객', value: int(sent.targets.length), delta: '입력한 번호' },
                  { label: '발송 가능', value: int(eligible), delta: '마케팅 활용 약관 동의 기록 있음' },
                  { label: '차단', value: int(blocked), delta: '동의 기록 없음' },
                  { label: '가드레일 위반', value: int(violations.length), delta: '액션 문구 검사' },
                ]}
              />
            </div>

            {missing > 0 && (
              <div className="notice mt-4">
                입력한 번호 가운데 {int(missing)}개는 그래프에 없는 고객이라 판정에서 빠졌습니다
                {missingIds.length > 0 && (
                  <span className="mt-2 flex flex-wrap gap-2">
                    {missingIds.map((id) => (
                      <span key={id} className="id-tag">{id}</span>
                    ))}
                  </span>
                )}
              </div>
            )}

            <section className="card mt-4 p-5" aria-label="판정">
              <dl className="grid grid-cols-[6rem_1fr] gap-x-4 gap-y-4 text-sm">
                <dt className="label pt-0.5">판정</dt>
                <dd className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className={clear ? 'badge badge-ok' : 'badge badge-warn'}>
                    {clear ? '진행 가능' : '조치 필요'}
                  </span>
                  {result.recommendation && result.recommendation !== '진행 가능' && (
                    <span className="text-ink-100">{result.recommendation}</span>
                  )}
                  {!clear && judged === 0 && (
                    <span className="text-ink-400">판정할 수 있는 고객이 없습니다</span>
                  )}
                </dd>

                <dt className="label pt-0.5">가드레일</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  {violations.length === 0 ? (
                    <span className="text-ink-400">위반 없음</span>
                  ) : (
                    violations.map((v, i) => (
                      <span key={`${v}-${i}`} className="badge badge-bad">{v}</span>
                    ))
                  )}
                </dd>

                {cleaned && cleaned !== sent.action && (
                  <>
                    <dt className="label pt-0.5">바뀐 문구</dt>
                    <dd className="min-w-0">
                      <p className="break-words text-ink-100">{cleaned}</p>
                      <p className="mt-1 text-xs text-ink-500">가드레일이 입력한 문구 대신 돌려준 문구입니다</p>
                    </dd>
                  </>
                )}
              </dl>
            </section>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <section className="card p-5" aria-label="발송 가능 고객">
                <div className="flex items-center gap-3">
                  <span className="badge badge-ok">발송 가능</span>
                  <span className="font-mono text-sm text-ink-100">{int(eligible)}명</span>
                </div>
                <IdList ids={eligibleIds} total={eligible} />
              </section>
              <section className="card p-5" aria-label="차단 고객">
                <div className="flex items-center gap-3">
                  <span className="badge badge-bad">차단</span>
                  <span className="font-mono text-sm text-ink-100">{int(blocked)}명</span>
                </div>
                <IdList ids={blockedIds} total={blocked} />
              </section>
            </div>
          </>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="약관·가드레일"
              scenarioCode="I"
              personaLabel={personaLabel(active)}
              sources={['real:Customer', 'real:TermAgreement', 'real:Term']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`compliance-${active}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
