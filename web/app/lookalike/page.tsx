'use client';

// F — 룩어라이크 확장. /lookalike/stream embeds the seed ids, runs a KNN
// search over the customer documents in OpenSearch, drops the seeds, reads
// the profiles of the closest customers from Neptune and writes a summary for
// the active department.
//
// What the response holds, and the copy follows it:
// - `count` is every customer found; `expanded` is their ids in similarity
//   order, cut off by the API; `expanded_profiles` covers only the first of
//   those and comes back in no particular order, so the table re-ranks them.
// - `top_pct` only sets the size the API asks OpenSearch for. The KNN search
//   has its own cap, so a larger ratio does not always return more.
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
import { personaLabel } from '@/lib/personas';
import type { Persona } from '@/lib/types';
import { useSseRun } from '@/lib/use-sse-run';

type Profile = {
  cust_id?: string | null;
  age?: number | null;
  gender?: string | null;
  sido?: string | null;
  grade?: string | null;
  vip?: string | null;
  /** `data_depth` of the customer: which cohort it belongs to. */
  depth?: string | null;
};

type StreamData = {
  text?: string;
  count?: number | null;
  expanded?: (string | number)[];
  expanded_profiles?: Profile[];
  /** Set when the embedding or the search failed; the lists are then empty. */
  error?: string;
  summary?: string;
};

type Result = {
  count: number | null;
  /** Ids in similarity order. */
  expanded: string[];
  /** Profiles in similarity order, each with its rank. */
  profiles: (Profile & { rank: number | null })[];
  error: string;
};

const EMPTY: Result = { count: null, expanded: [], profiles: [], error: '' };

/** `top_pct` choices, in percent. */
const PERCENTS = Array.from({ length: 20 }, (_, i) => (i + 1) * 5);

/** How many of the ids without a profile the page lists. */
const REST_SHOWN = 150;

type Sample = { seeds: string; percent: number; label: string };

// The labels state attributes these customers have in the graph (cohort, age,
// grade, 시도 and PLCC flag, read through /objects/customer/<id>).
const SAMPLES: Record<Persona, Sample[]> = {
  marketing: [
    { seeds: '1,2,3', percent: 20, label: 'deep-history 코호트 3명' },
    { seeds: '1,5,12', percent: 10, label: '20대 2명과 30대 1명' },
    { seeds: '460,401,288', percent: 30, label: 'coupon-only 코호트 3명' },
  ],
  strategy: [
    { seeds: '1,2,3,4,5', percent: 20, label: '20대부터 50대까지 5명' },
    { seeds: '12,15,19', percent: 15, label: 'Black, Gold, Silver 등급 각 1명' },
    { seeds: '460,471,342', percent: 25, label: '수도권에 사는 coupon-only 코호트 3명' },
  ],
  'data-ai': [
    { seeds: '1,2,3', percent: 20, label: 'deep-history 코호트 3명' },
    { seeds: '460,401,288', percent: 50, label: 'coupon-only 코호트 3명, 요청 크기 50%' },
    { seeds: '1,12,460', percent: 10, label: '두 코호트를 섞은 3명' },
  ],
  crm: [
    { seeds: '1,2,3', percent: 20, label: 'PLCC 보유 1명과 미보유 2명' },
    { seeds: '5,12,19', percent: 15, label: 'Gold, Black, Silver 등급 각 1명' },
    { seeds: '460,401,288', percent: 25, label: 'coupon-only 코호트 3명' },
  ],
  'retail-ops': [
    { seeds: '1,2,3', percent: 20, label: '서울 2명과 경남 1명' },
    { seeds: '460,401', percent: 30, label: '경기 1명과 경남 1명' },
    { seeds: '1,15,19', percent: 20, label: '서울 1명과 부산 2명' },
  ],
};

/** Ids as typed: commas, spaces or line breaks between them, duplicates dropped. */
function parseIds(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter(Boolean))];
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const int = (v: number | null | undefined) => (isNum(v) ? Math.round(v).toLocaleString('ko-KR') : '—');

const GENDER: Record<string, string> = { M: '남', F: '여' };
const YES_NO: Record<string, string> = { Y: '예', N: '아니오' };

function toResult(d: StreamData): Result {
  const expanded = Array.isArray(d.expanded) ? d.expanded.map(String) : [];
  const position = new Map(expanded.map((id, i) => [id, i]));
  const profiles = (d.expanded_profiles ?? [])
    .map((p) => {
      const at = p.cust_id ? position.get(String(p.cust_id)) : undefined;
      return { ...p, rank: at === undefined ? null : at + 1 };
    })
    .sort((a, b) => (a.rank ?? expanded.length + 1) - (b.rank ?? expanded.length + 1));
  return {
    count: isNum(d.count) ? d.count : null,
    expanded,
    profiles,
    error: typeof d.error === 'string' ? d.error : '',
  };
}

/** Counts of one attribute over the profiles, largest first. */
function tally(profiles: Profile[], pick: (p: Profile) => string | null): [string, number][] {
  const counts = new Map<string, number>();
  for (const p of profiles) {
    const key = pick(p);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/** One attribute as horizontal bars. The largest group carries the accent. */
function Bars({ title, rows }: { title: string; rows: [string, number][] }) {
  const max = Math.max(0, ...rows.map((r) => r[1]));
  return (
    <div className="card p-4">
      <h3 className="label">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-3 text-xs text-ink-500">값이 없습니다</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map(([name, n]) => (
            <li key={name} className="flex items-center gap-2">
              <span className="w-14 shrink-0 truncate font-mono text-2xs text-ink-500">{name}</span>
              <span className="h-1 min-w-0 flex-1 overflow-hidden rounded-sm bg-ink-700" aria-hidden>
                <span
                  className={`block h-full ${n === max ? 'bg-accent-400' : 'bg-ink-500'}`}
                  style={{ width: `${max > 0 ? (n / max) * 100 : 0}%` }}
                />
              </span>
              <span className="w-10 shrink-0 text-right font-mono text-xs text-ink-100">{int(n)}명</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function LookalikePage() {
  const { active } = useActivePersona();
  const run = useSseRun();
  const { reset } = run;
  const [seeds, setSeeds] = useState('1,2,3');
  const [percent, setPercent] = useState(20);
  /** How many seeds the last run sent. */
  const [seedCount, setSeedCount] = useState(0);
  const [result, setResult] = useState<Result>(EMPTY);
  const [summary, setSummary] = useState('');

  const clear = useCallback(() => {
    setResult(EMPTY);
    setSummary('');
  }, []);

  useEffect(() => {
    clear();
    reset();
  }, [active, clear, reset]);

  function expand(text: string, pct: number) {
    const seedIds = parseIds(text);
    if (seedIds.length === 0) return;
    clear();
    setSeedCount(seedIds.length);
    void run.start<StreamData>(
      '/lookalike/stream',
      { seed_cust_ids: seedIds, top_pct: pct / 100, persona_id: active },
      (ev) => {
        if (ev.type === 'delta' && typeof ev.data.text === 'string') {
          const chunk = ev.data.text;
          setSummary((s) => s + chunk);
        } else if (ev.type === 'result') {
          setResult(toResult(ev.data));
          if (typeof ev.data.summary === 'string') setSummary(ev.data.summary);
        }
      },
    );
  }

  const { count, expanded, profiles, error } = result;
  const profiled = new Set(profiles.map((p) => String(p.cust_id)));
  const rest = expanded.filter((id) => !profiled.has(id));
  const ages = tally(profiles, (p) => (isNum(p.age) && p.age > 0 ? `${Math.floor(p.age / 10) * 10}대` : null))
    .sort((a, b) => a[0].localeCompare(b[0], 'ko-KR', { numeric: true }));
  const grades = tally(profiles, (p) => p.grade ?? null);
  const sidos = tally(profiles, (p) => p.sido ?? null).slice(0, 5);
  const done = run.started && !run.running;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="F"
        title="룩어라이크 확장"
        tech="Bedrock 임베딩 · OpenSearch KNN (고객 문서) · Neptune 프로필 조회 · Bedrock 요약"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          시드 고객 번호를 임베딩해 고객 프로필 문서 가운데 가까운 것을 유사도 순으로 찾습니다.
          유사도 상위 고객은 그래프에서 연령, 성별, 시도, 등급을 읽어 표와 분포로 보여 주고,
          나머지는 고객 번호만 보여 줍니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); expand(seeds, percent); }}
        >
          <label className="block min-w-0 flex-1 basis-80">
            <span className="label mb-1 block">시드 고객 번호</span>
            <textarea
              className="field font-mono"
              rows={2}
              value={seeds}
              onChange={(e) => setSeeds(e.target.value)}
              placeholder="쉼표로 구분 (예: 1,2,3)"
            />
          </label>
          <label className="block w-28">
            <span className="label mb-1 block">상위 비율</span>
            <select className="field" value={percent} onChange={(e) => setPercent(Number(e.target.value))}>
              {PERCENTS.map((p) => (
                <option key={p} value={p}>{p}%</option>
              ))}
            </select>
          </label>
          <RunButton
            running={run.running}
            onStop={run.stop}
            label="확장"
            disabled={parseIds(seeds).length === 0}
          />
        </form>
        <p className="mt-2 text-xs text-ink-500">
          상위 비율은 검색에 요청하는 크기를 정합니다. 검색이 돌려주는 이웃 수가 그보다 적으면 비율을 높여도 결과가 같습니다
        </p>

        <div className="mt-4">
          <h2 className="label mb-2">예시</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SAMPLES[active].map((s) => (
              <button
                key={`${s.seeds}-${s.percent}`}
                type="button"
                className="chip"
                onClick={() => { setSeeds(s.seeds); setPercent(s.percent); expand(s.seeds, s.percent); }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block">{s.label}</span>
                  <span className="block truncate font-mono text-2xs text-ink-500">
                    {s.seeds} · {s.percent}%
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {error && (
          <p className="notice notice-bad mt-4">
            유사도 검색을 끝내지 못했습니다{' '}
            <span className="font-mono">{error.slice(0, 200)}</span>
          </p>
        )}
        {done && !run.error && !run.stopped && !error && expanded.length === 0 && (
          <p className="notice mt-4">가까운 고객을 찾지 못했습니다. 시드 고객 번호를 확인해 주세요</p>
        )}

        {expanded.length > 0 && (
          <>
            <div className="mt-6">
              <KpiStrip
                kpis={[
                  {
                    label: '찾은 고객',
                    value: isNum(count) ? `${int(count)}명` : '—',
                    delta: `시드 ${int(seedCount)}명을 뺀 수`,
                  },
                  {
                    label: '번호를 받은 고객',
                    value: `${int(expanded.length)}명`,
                    delta: '유사도 순',
                  },
                  {
                    label: '프로필을 읽은 고객',
                    value: `${int(profiles.length)}명`,
                    delta: '유사도 상위',
                  },
                ]}
              />
            </div>

            {profiles.length > 0 && (
              <>
                <section className="mt-4" aria-labelledby="lookalike-dist">
                  <h2 id="lookalike-dist" className="label h-6">
                    프로필을 읽은 {int(profiles.length)}명의 분포
                  </h2>
                  <div className="grid gap-4 md:grid-cols-3">
                    <Bars title="연령대" rows={ages} />
                    <Bars title="멤버십 등급" rows={grades} />
                    <Bars title="시도 (많은 순 5곳)" rows={sidos} />
                  </div>
                </section>

                <div className="card mt-4 max-h-96 overflow-x-auto overflow-y-auto">
                  <table className="table-plain">
                    <thead>
                      <tr>
                        <th className="sticky top-0 bg-ink-900 text-right">순위</th>
                        <th className="sticky top-0 bg-ink-900">고객 번호</th>
                        <th className="sticky top-0 bg-ink-900 text-right">연령</th>
                        <th className="sticky top-0 bg-ink-900">성별</th>
                        <th className="sticky top-0 bg-ink-900">시도</th>
                        <th className="sticky top-0 bg-ink-900">멤버십 등급</th>
                        <th className="sticky top-0 bg-ink-900">VIP</th>
                        <th className="sticky top-0 bg-ink-900">코호트</th>
                      </tr>
                    </thead>
                    <tbody>
                      {profiles.map((p, i) => (
                        <tr key={`${p.cust_id}-${i}`}>
                          <td className="text-right font-mono text-xs">{int(p.rank)}</td>
                          <td><span className="id-tag">{p.cust_id ?? '—'}</span></td>
                          <td className="text-right font-mono text-xs">{isNum(p.age) ? `${p.age}세` : '—'}</td>
                          <td>{p.gender ? GENDER[p.gender] ?? p.gender : '—'}</td>
                          <td>{p.sido ?? '—'}</td>
                          <td>{p.grade ?? '—'}</td>
                          <td>{p.vip ? YES_NO[p.vip] ?? p.vip : '—'}</td>
                          <td className="font-mono text-xs">{p.depth ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {rest.length > 0 && (
              <section className="mt-4" aria-labelledby="lookalike-rest">
                <div className="flex h-6 items-start justify-between">
                  <h2 id="lookalike-rest" className="label">번호만 받은 고객</h2>
                  <span className="font-mono text-2xs text-ink-500">{int(rest.length)}명</span>
                </div>
                <div className="card flex max-h-32 flex-wrap gap-1 overflow-y-auto p-3">
                  {rest.slice(0, REST_SHOWN).map((id) => (
                    <span key={id} className="id-tag">{id}</span>
                  ))}
                </div>
                {rest.length > REST_SHOWN && (
                  <p className="mt-2 text-xs text-ink-500">
                    유사도 순으로 {int(REST_SHOWN)}명까지 보여 줍니다. 나머지 {int(rest.length - REST_SHOWN)}명은 생략했습니다
                  </p>
                )}
              </section>
            )}
            {isNum(count) && count > expanded.length && (
              <p className="mt-2 text-xs text-ink-500">
                찾은 고객 {int(count)}명 가운데 유사도 순으로 {int(expanded.length)}명까지 번호를 받습니다
              </p>
            )}
          </>
        )}

        {run.started && (
          <div className="mt-4">
            <InsightReport
              title="룩어라이크 확장"
              scenarioCode="F"
              personaLabel={personaLabel(active)}
              sources={['real:Customer', 'synthetic:Customer']}
              summary={summary}
              loading={run.running}
              stopped={run.stopped}
              filenameBase={`lookalike-${active}`}
            />
          </div>
        )}
      </div>
    </div>
  );
}
