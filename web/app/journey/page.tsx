'use client';

// M — 고객 통합 여정. One customer's app events, fuel transactions, term
// agreements and coupon uses on one timeline, with the transactions where the
// fuel grade changed picked out, and a summary for the active department.
// Calls POST /journey/stream.

import { useEffect, useState } from 'react';
import JourneyTimeline, {
  gradeName, type FuelTransition, type JourneyEvent,
} from '@/components/JourneyTimeline';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import { KpiStrip } from '@/components/KpiStrip';
import InsightReport from '@/components/InsightReport';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import { CUST_ID_MAX } from '@/lib/input-limits';
import { useActivePersona } from '@/lib/persona-context';
import { personaLabel } from '@/lib/personas';
import type { Persona } from '@/lib/types';
import { useSseRun } from '@/lib/use-sse-run';

type Props = Record<string, unknown>;

type StreamData = {
  text?: string;
  /** The Customer node as Neptune returns it: properties under `~properties`. */
  profile?: Props & { '~properties'?: Props };
  events?: JourneyEvent[];
  fuel_grade_transitions?: FuelTransition[];
  summary?: string;
};

type Journey = {
  profile: Props;
  events: JourneyEvent[];
  transitions: FuelTransition[];
};

type Sample = { cid: string; label: string };

// Every id is a Customer in the graph; the label is that customer's own
// attributes.
const SAMPLES: (Sample & { persona: Persona })[] = [
  { persona: 'marketing',  cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'marketing',  cid: '5',   label: '20대, 서울, Gold 등급' },
  { persona: 'marketing',  cid: '12',  label: '20대, 서울, Black 등급' },
  { persona: 'strategy',   cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'strategy',   cid: '15',  label: '50대, 부산, Gold 등급' },
  { persona: 'strategy',   cid: '460', label: '40대, 경기, Gold 등급' },
  { persona: 'data-ai',    cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'data-ai',    cid: '12',  label: '20대, 서울, Black 등급' },
  { persona: 'data-ai',    cid: '19',  label: '20대, 부산, Silver 등급' },
  { persona: 'crm',        cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'crm',        cid: '5',   label: '20대, 서울, Gold 등급' },
  { persona: 'crm',        cid: '460', label: '40대, 경기, Gold 등급' },
  { persona: 'retail-ops', cid: '1',   label: '30대, 서울, Silver 등급' },
  { persona: 'retail-ops', cid: '12',  label: '20대, 서울, Black 등급' },
  { persona: 'retail-ops', cid: '19',  label: '20대, 부산, Silver 등급' },
];

// Offered to every department: a customer whose transactions carry a fuel
// grade and change it more than once, so the marked rows have something to
// show.
const GRADE_CHANGE_SAMPLE: Sample = { cid: 'la-000250', label: '유종을 바꾼 이력이 있는 고객' };

/** Grade changes listed beside the profile; the timeline marks all of them. */
const TRANSITIONS_LISTED = 12;

// This stream uses a generic phase name for its own step.
const PHASE_LABEL: Record<string, string> = {
  compute_done: '유종 전환 탐지 완료',
};

const int = (v: number) => v.toLocaleString('ko-KR');

const yesNo = (v: unknown) => (v === 'Y' ? '예' : v === 'N' ? '아니요' : String(v));

/** `20210318` reads `2021-03-18`; an ISO timestamp is cut to its date. */
function day(v: unknown): string {
  if (typeof v !== 'string' || !v) return '—';
  if (/^\d{8}$/.test(v)) return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}`;
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : v;
}

/** The Customer properties that are set, under their Korean names. */
function profileRows(p: Props): { label: string; value: React.ReactNode }[] {
  const rows: { label: string; value: React.ReactNode }[] = [];
  const add = (key: string, label: string, show: (v: unknown) => React.ReactNode = String) => {
    const v = p[key];
    if (v !== null && v !== undefined && v !== '') rows.push({ label, value: show(v) });
  };
  if (typeof p.age_val === 'number') add('age_val', '나이', (v) => `${v}세`);
  else add('age_section_cd', '연령대', (v) => (String(v).endsWith('+') ? `${String(v).slice(0, -1)}대 이상` : `${v}대`));
  add('gender_cd', '성별', (v) => (v === 'M' ? '남성' : v === 'F' ? '여성' : String(v)));
  add('sido_nm', '거주 시도');
  add('sgg_nm', '거주 시군구');
  add('work_sgg', '직장 시군구');
  add('occupation_cd', '직업 코드', (v) => <span className="font-mono text-xs">{String(v)}</span>);
  add('member_grade', '회원 등급');
  add('vip_yn', 'VIP', yesNo);
  add('plcc_yn', 'PLCC 카드', yesNo);
  add('mail_recv_yn', '메일 수신', yesNo);
  add('primary_site_cd', '주 이용 주유소', (v) => <span className="id-tag">{String(v)}</span>);
  add('kixx_join_dt', 'KIXX 가입일', (v) => <span className="font-mono text-xs">{day(v)}</span>);
  add('bns_card_join_dt', '보너스카드 가입일', (v) => <span className="font-mono text-xs">{day(v)}</span>);
  add('data_depth', '데이터 범위', (v) => <span className="font-mono text-xs">{String(v)}</span>);
  return rows;
}

export default function JourneyPage() {
  const { active } = useActivePersona();
  const run = useSseRun(PHASE_LABEL);
  const { reset } = run;
  const [cid, setCid] = useState('1');
  const [journey, setJourney] = useState<Journey | null>(null);
  const [summary, setSummary] = useState('');
  // The id the shown result was asked for.
  const [target, setTarget] = useState('');

  // The summary is written for one department: drop the result when it changes.
  useEffect(() => {
    reset();
    setJourney(null);
    setSummary('');
  }, [active, reset]);

  function look(id = cid) {
    const custId = id.trim();
    if (!custId) return;
    setJourney(null);
    setSummary('');
    setTarget(custId);
    void run.start<StreamData>(
      '/journey/stream',
      { cust_id: custId, persona_id: active },
      (ev) => {
        if (ev.type === 'delta' && typeof ev.data.text === 'string') {
          const chunk = ev.data.text;
          setSummary((s) => s + chunk);
        } else if (ev.type === 'result') {
          const node = ev.data.profile ?? {};
          setJourney({
            profile: node['~properties'] ?? node,
            events: Array.isArray(ev.data.events) ? ev.data.events : [],
            transitions: Array.isArray(ev.data.fuel_grade_transitions) ? ev.data.fuel_grade_transitions : [],
          });
          if (typeof ev.data.summary === 'string') setSummary(ev.data.summary);
        }
      },
    );
  }

  const samples: Sample[] = [...SAMPLES.filter((s) => s.persona === active), GRADE_CHANGE_SAMPLE];
  const done = run.started && !run.running;

  const profile = journey ? profileRows(journey.profile) : [];
  const events = journey?.events ?? [];
  const transitions = journey?.transitions ?? [];
  const found = journey !== null && (profile.length > 0 || events.length > 0);
  const count = (source: string) => events.filter((e) => e.source === source).length;
  const transactions = events.filter((e) => e.source === 'transaction');
  // The API tells a change only between transactions that carry a grade.
  const graded = transactions.some((e) => e.event && e.event !== 'unknown');
  const listed = transitions.slice(-TRANSITIONS_LISTED);

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="M"
        title="고객 통합 여정"
        tech="Neptune 앱 이벤트 × 주유 거래 × 약관 동의 × 쿠폰 사용 병합 · 유종 전환 탐지 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          고객 한 명의 앱 이벤트, 주유 거래, 약관 동의, 쿠폰 사용을 시간순으로 한 줄에 놓고 유종이 바뀐 거래를 표시합니다.
          조회한 여정은 부서 관점으로 요약합니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); look(); }}
        >
          <label className="block w-64">
            <span className="label mb-1 block">고객 번호</span>
            <input
              className="field font-mono"
              maxLength={CUST_ID_MAX}
              value={cid}
              onChange={(e) => setCid(e.target.value)}
              placeholder="비식별고객번호"
            />
          </label>
          <RunButton running={run.running} onStop={run.stop} label="조회" disabled={!cid.trim()} />
        </form>

        <div className="mt-6">
          <div className="label mb-2">예시</div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {samples.map((s) => (
              <button
                key={s.cid}
                type="button"
                className="chip"
                disabled={run.running}
                onClick={() => { setCid(s.cid); look(s.cid); }}
              >
                <span className="id-tag">{s.cid}</span>
                <span className="min-w-0 truncate">{s.label}</span>
              </button>
            ))}
          </div>
        </div>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {done && !run.error && !run.stopped && journey !== null && !found && (
          <p className="notice mt-4">
            이 번호로 조회된 고객과 이벤트가 없습니다. 번호를 확인해 주세요. 아래 요약은 데이터 없이 작성된 것입니다
          </p>
        )}
        {done && !run.error && !run.stopped && journey === null && (
          <p className="notice mt-4">여정을 받지 못했습니다. 다시 실행해 주세요</p>
        )}

        {found && (
          <>
            <div className="mt-6">
              <KpiStrip
                kpis={[
                  { label: '이벤트', value: `${int(events.length)}건` },
                  { label: '주유 거래', value: `${int(transactions.length)}건` },
                  { label: '앱 이벤트', value: `${int(count('app'))}건` },
                  { label: '유종 전환', value: `${int(transitions.length)}건` },
                ]}
              />
            </div>

            <div className="mt-4 grid gap-4 xl:grid-cols-3">
              <div className="min-w-0 space-y-4">
                <section className="card p-4" aria-label="프로필">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-medium text-ink-100">프로필</h2>
                    <span className="id-tag">{target}</span>
                  </div>
                  {profile.length === 0 ? (
                    <p className="mt-3 text-sm text-ink-500">이 번호의 고객 프로필이 없습니다</p>
                  ) : (
                    <dl className="mt-3 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm leading-5">
                      {profile.map((r) => (
                        <div key={r.label} className="contents">
                          <dt className="text-xs leading-5 text-ink-500">{r.label}</dt>
                          <dd className="min-w-0 break-words text-ink-100">{r.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </section>

                <section className="card overflow-x-auto" aria-label="유종 전환">
                  <div className="flex items-baseline gap-2 px-4 pt-4">
                    <h2 className="text-sm font-medium text-ink-100">유종 전환</h2>
                    <span className="font-mono text-xs text-ink-400">{int(transitions.length)}건</span>
                  </div>
                  {transitions.length === 0 ? (
                    <p className="px-4 pb-4 pt-2 text-sm text-ink-500">
                      {transactions.length > 0 && !graded
                        ? '이 고객의 거래에는 유종 기록이 없어 전환을 판별하지 못했습니다'
                        : '유종이 바뀐 거래가 없습니다'}
                    </p>
                  ) : (
                    <table className="table-plain mt-2">
                      <thead>
                        <tr>
                          <th>날짜</th>
                          <th>이전 유종</th>
                          <th>바뀐 유종</th>
                        </tr>
                      </thead>
                      <tbody>
                        {listed.map((t, i) => (
                          <tr key={`${t.ts}-${i}`}>
                            <td className="font-mono text-xs">{day(t.ts)}</td>
                            <td className="text-ink-400">{gradeName(t.from)}</td>
                            <td className="text-accent-300">{gradeName(t.to)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {transitions.length > listed.length && (
                    <p className="px-4 py-2 text-xs text-ink-500">
                      최근 {int(listed.length)}건입니다. 나머지는 타임라인에 표시되어 있습니다
                    </p>
                  )}
                </section>
              </div>

              <section className="card min-w-0 p-4 xl:col-span-2" aria-label="타임라인">
                <h2 className="mb-3 text-sm font-medium text-ink-100">타임라인</h2>
                <JourneyTimeline events={events} transitions={transitions} />
              </section>
            </div>
          </>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="고객 통합 여정"
              scenarioCode="M"
              personaLabel={personaLabel(active)}
              sources={['real:Customer', 'real:FuelTransaction', 'real:AppEvent', 'real:CouponUse', 'real:TermAgreement']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`journey-${target}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
