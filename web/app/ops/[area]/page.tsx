'use client';

// Ops console, one area per route: /ops/ingest, /ops/guardrail, /ops/memory,
// /ops/eval, /ops/trace. Each view reads its live endpoint,
// GET /api/ops/live/<area>, through lib/api-client and shows only what that
// endpoint returns. The hard-coded demo endpoint GET /api/ops/<area> is not
// read here.

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';

import { DomainGlyph } from '@/components/DomainGlyph';
import { KpiStrip } from '@/components/KpiStrip';
import { PageHeader } from '@/components/PageHeader';
import {
  opsEval, opsGuardrail, opsIngest, opsMemory, opsTrace,
  type EvalScenarioRow, type GuardrailEvent, type TraceEvent,
} from '@/lib/api-client';
import { CLASSES, classMeta, domainById } from '@/lib/ontology-meta';
import { useLatestRequest } from '@/lib/use-latest-request';

// Titles match the sidebar. `meta` is the quiet line after the title.
const AREAS = {
  ingest:    { title: '데이터 적재',        meta: 'Neptune 클래스별 노드 수' },
  guardrail: { title: '가드레일',           meta: 'Bedrock Guardrails 개입 기록, API 태스크 메모리' },
  memory:    { title: '메모리 히스토리',    meta: 'AgentCore Memory 스냅샷' },
  eval:      { title: '평가 결과',          meta: '저장된 평가 스코어보드' },
  trace:     { title: '도구 호출 트레이스', meta: '챗 에이전트의 도구 호출 기록, API 태스크 메모리' },
} as const;

type AreaId = keyof typeof AREAS;

function isArea(area: string): area is AreaId {
  return Object.prototype.hasOwnProperty.call(AREAS, area);
}

// Next 14: `params` is a plain object.
export default function OpsAreaPage({ params }: { params: { area: string } }) {
  const area = isArea(params.area) ? params.area : null;
  return (
    <div className="flex min-h-full flex-col">
      <PageHeader title={area ? AREAS[area].title : '운영 콘솔'} meta={area ? AREAS[area].meta : undefined} />
      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        {area === 'ingest' && <IngestView />}
        {area === 'guardrail' && <GuardrailView />}
        {area === 'memory' && <MemoryView />}
        {area === 'eval' && <EvalView />}
        {area === 'trace' && <TraceView />}
        {!area && <UnknownArea name={params.area} />}
      </div>
    </div>
  );
}

function UnknownArea({ name }: { name: string }) {
  return (
    <>
      <p className="notice">
        <span className="font-mono">{name}</span> 영역은 없습니다. 아래에서 고르세요
      </p>
      <ul className="mt-4 flex flex-wrap gap-2">
        {(Object.keys(AREAS) as AreaId[]).map((id) => (
          <li key={id}>
            <Link href={`/ops/${id}`} className="btn btn-secondary btn-sm">{AREAS[id].title}</Link>
          </li>
        ))}
      </ul>
    </>
  );
}

// ── Ingest ──────────────────────────────────────────────────────────────

function IngestView() {
  const { data, error, loading, loadedAt, reload } = useLoad(opsIngest, '노드 수를');

  const rows = useMemo(() => {
    return asArray(data?.counts)
      .map((c) => {
        const name = String(c.class);
        const meta = classMeta(name);
        return { name, meta, domain: meta ? domainById(meta.domain) : null, count: countOrNull(c.count) };
      })
      .sort((a, b) => (b.count ?? -1) - (a.count ?? -1));
  }, [data]);

  const answered = rows.filter((r) => r.count !== null);
  const unanswered = rows.length - answered.length;
  const total = answered.reduce((sum, r) => sum + (r.count ?? 0), 0);
  const largest = answered[0];
  // Classes of the ontology this endpoint does not count at all.
  const notCounted = CLASSES.filter((c) => !rows.some((r) => r.name === c.label || r.name === c.schema));

  return (
    <>
      <Lead>
        Neptune에 클래스별 노드 수를 물어 온 결과입니다. Neptune이 답하지 않은 클래스는 —로 표시합니다.
      </Lead>
      <Toolbar loading={loading} loadedAt={loadedAt} onReload={reload} />
      {error && <p className="notice notice-bad mt-4" role="alert">{error}</p>}
      {!data && loading && <LoadingLine text="Neptune에 노드 수를 묻는 중" />}

      {data && rows.length === 0 && <p className="notice mt-4">API가 돌려준 클래스가 없습니다</p>}

      {rows.length > 0 && (
        <>
          <div className="mt-6">
            <KpiStrip
              kpis={[
                { label: '센 클래스', value: `${num(rows.length)}개`, delta: `온톨로지 클래스 ${num(CLASSES.length)}개 가운데` },
                { label: '노드 합계', value: answered.length > 0 ? num(total) : '—', delta: '응답한 클래스의 합계' },
                {
                  label: '노드가 가장 많은 클래스',
                  value: largest ? largest.meta?.ko ?? largest.name : '—',
                  delta: largest ? `${num(largest.count)}개` : undefined,
                },
                { label: '응답 없는 클래스', value: `${num(unanswered)}개` },
              ]}
            />
          </div>

          {unanswered > 0 && (
            <p className="notice notice-warn mt-4">
              {answered.length === 0
                ? 'Neptune이 답하지 않아 노드 수를 읽지 못했습니다'
                : `클래스 ${num(unanswered)}개는 Neptune이 답하지 않아 수를 알 수 없습니다`}
            </p>
          )}

          <div className="card mt-4 overflow-x-auto">
            <table className="table-plain">
              <thead>
                <tr>
                  <th>클래스</th>
                  <th>API가 센 레이블</th>
                  <th>도메인</th>
                  <th className="text-right">노드 수</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name}>
                    <td>
                      {r.meta ? (
                        <Link href={`/objects/${r.meta.slug}`} className="transition-colors hover:text-accent-300">
                          {r.meta.ko}
                        </Link>
                      ) : '—'}
                    </td>
                    <td className="font-mono text-xs text-ink-400">{r.name}</td>
                    <td>
                      {r.domain ? (
                        <span className="flex items-center gap-2 text-ink-400">
                          <DomainGlyph domain={r.domain} />
                          {r.domain.ko}
                        </span>
                      ) : '—'}
                    </td>
                    <td className="text-right font-mono text-xs">{num(r.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {notCounted.length > 0 && (
            <section className="mt-6">
              <h2 className="label">이 API가 세지 않는 클래스 {num(notCounted.length)}개</h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {notCounted.map((c) => (
                  <li key={c.slug} className="tag">{c.schema}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}

// ── Guardrail ───────────────────────────────────────────────────────────

// `blocked` is not in the buffer today; shown only if the API sends it.
type GuardrailRow = Partial<GuardrailEvent> & { blocked?: boolean | null };

function GuardrailView() {
  const { data, error, loading, loadedAt, reload } = useLoad(opsGuardrail, '가드레일 기록을');

  // The buffer is oldest first; the log reads newest first.
  const rows = useMemo(() => {
    return asArray<GuardrailRow>(data?.guardrail)
      .map((e, i) => ({
        seq: i + 1,
        source: typeof e.source === 'string' && e.source ? e.source : '—',
        violations: Array.isArray(e.violations) ? e.violations.map(String) : [],
        snippet: typeof e.snippet === 'string' ? e.snippet : '',
        blocked: e.blocked === true,
      }))
      .reverse();
  }, [data]);

  const inputs = rows.filter((r) => r.source === 'INPUT').length;
  const outputs = rows.filter((r) => r.source === 'OUTPUT').length;

  return (
    <>
      <Lead>
        챗의 질문이나 답변에 가드레일이 개입하면 감지한 항목을 기록합니다. API 태스크마다 메모리에 따로
        보관하므로 태스크가 다시 시작하면 비워지고, 요청을 받은 태스크에 따라 내용이 다를 수 있습니다.
      </Lead>
      <Toolbar loading={loading} loadedAt={loadedAt} onReload={reload} />
      {error && <p className="notice notice-bad mt-4" role="alert">{error}</p>}
      {!data && loading && <LoadingLine text="가드레일 기록을 불러오는 중" />}

      {data && (
        <div className="mt-6">
          <KpiStrip
            kpis={[
              { label: '기록된 개입', value: `${num(rows.length)}건` },
              { label: '질문에서', value: `${num(inputs)}건`, delta: 'INPUT' },
              { label: '답변에서', value: `${num(outputs)}건`, delta: 'OUTPUT' },
            ]}
          />
        </div>
      )}

      {data && rows.length === 0 && <p className="notice mt-4">이 태스크에 기록된 개입이 없습니다</p>}

      {rows.length > 0 && (
        <div className="card mt-4 overflow-x-auto">
          <table className="table-plain">
            <thead>
              <tr>
                <th className="text-right">순서</th>
                <th>단계</th>
                <th>감지한 항목</th>
                <th>기록된 내용</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.seq}>
                  <td className="text-right font-mono text-xs text-ink-500">{r.seq}</td>
                  <td>
                    <span className="flex items-center gap-2">
                      <span className="tag">{r.source}</span>
                      {r.blocked && <span className="badge badge-bad">차단</span>}
                    </span>
                  </td>
                  <td>
                    <span className="flex flex-wrap gap-1">
                      {r.violations.length > 0
                        ? r.violations.map((v) => <span key={v} className="tag">{v}</span>)
                        : '—'}
                    </span>
                  </td>
                  <td className="whitespace-pre-wrap break-all font-mono text-xs">{r.snippet || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ── Memory ──────────────────────────────────────────────────────────────

function MemoryView() {
  const { data, error, loading, loadedAt, reload } = useLoad(opsMemory, '메모리 스냅샷을');
  const events = asArray(data?.events);

  return (
    <>
      <Lead>
        API가 돌려주는 AgentCore Memory 스냅샷입니다. 응답에 이벤트 목록이 있으면 받은 순서대로 보여 줍니다.
      </Lead>
      <Toolbar loading={loading} loadedAt={loadedAt} onReload={reload} />
      {error && <p className="notice notice-bad mt-4" role="alert">{error}</p>}
      {!data && loading && <LoadingLine text="메모리 스냅샷을 불러오는 중" />}

      {data && (
        <>
          {(data.persona_id != null || data.limit != null) && (
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <span className="label">조회 조건</span>
              {data.persona_id != null && <span className="tag">persona_id {data.persona_id}</span>}
              {data.limit != null && <span className="tag">limit {num(data.limit)}</span>}
            </div>
          )}

          {events.length === 0 && (
            <p className="notice mt-4">API가 이벤트 목록을 돌려주지 않았습니다</p>
          )}
          {data.note && <p className="mt-2 font-mono text-xs leading-5 text-ink-500">{data.note}</p>}

          {events.length > 0 && (
            <div className="card mt-4 overflow-x-auto">
              <table className="table-plain">
                <thead>
                  <tr>
                    <th>시각</th>
                    <th>역할</th>
                    <th>작성자</th>
                    <th>내용</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e, i) => (
                    <tr key={`${e.event_timestamp ?? ''}-${i}`}>
                      <td className="whitespace-nowrap font-mono text-xs text-ink-500">{e.event_timestamp ?? '—'}</td>
                      <td>{e.role ? <span className="tag">{e.role}</span> : '—'}</td>
                      <td className="font-mono text-xs text-ink-400">{e.actor_id ?? '—'}</td>
                      <td className="whitespace-pre-wrap break-words font-mono text-xs">{e.text ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

// ── Eval ────────────────────────────────────────────────────────────────

// scripts/eval_wow_queries.py fails a run below this pass rate.
const PASS_THRESHOLD_PCT = 85;

// The scoreboard file has had two row shapes: one row per query (the client
// type) and one row per scenario (scenario, total, pass_pct). Both are read.
type EvalRow = EvalScenarioRow & {
  scenario?: string | null;
  total?: number | null;
  pass_pct?: number | null;
};

function EvalView() {
  const { data, error, loading, loadedAt, reload } = useLoad(opsEval, '평가 결과를');

  const scenarios = asArray<EvalRow>(data?.scenarios);
  const rows = scenarios.length > 0 ? scenarios : asArray<EvalRow>(data?.rows);
  // Without rows the API still sends `overall_pass_pct: 0`. That is "not
  // evaluated", not a 0% pass rate.
  const passPct = rows.length === 0 || !data
    ? null
    : isNum(data.overall_pass_pct) ? data.overall_pass_pct
    : isNum(data.pass_rate) ? data.pass_rate * 100
    : null;
  // Figures the scoreboard may or may not carry are left out when absent.
  const kpis: { label: string; value: string; delta?: string }[] = [
    { label: '통과율', value: passPct === null ? '—' : `${pct(passPct)}%`, delta: `기준 ${PASS_THRESHOLD_PCT}%` },
    { label: '평가 항목', value: `${num(rows.length)}개` },
  ];
  if (data && isNum(data.passes) && isNum(data.total)) {
    kpis.push({ label: '통과한 케이스', value: `${num(data.passes)} / ${num(data.total)}` });
  }
  if (data && isNum(data.avg_latency_ms)) {
    kpis.push({ label: '평균 지연 시간', value: `${num(data.avg_latency_ms)}ms` });
  }
  if (data && isNum(data.cached_at_unix)) {
    const at = new Date(data.cached_at_unix * 1000);
    kpis.push({ label: '평가한 시각', value: clock(at), delta: at.toLocaleDateString('ko-KR') });
  }

  const has = (key: keyof EvalRow) => rows.some((r) => r[key] != null);
  const showTotal = has('total');
  const showHits = has('hit_count');
  const showLatency = has('latency_ms');

  return (
    <>
      <Lead>
        API 서버에 저장된 평가 스코어보드 파일을 읽어 통과율과 항목별 결과를 보여 줍니다.
      </Lead>
      <Toolbar loading={loading} loadedAt={loadedAt} onReload={reload} />
      {error && <p className="notice notice-bad mt-4" role="alert">{error}</p>}
      {!data && loading && <LoadingLine text="평가 결과를 불러오는 중" />}

      {data?.error && (
        <p className="notice notice-bad mt-4" role="alert">
          API가 스코어보드 파일을 읽지 못했습니다 <span className="font-mono">{data.error}</span>
        </p>
      )}
      {data && rows.length === 0 && !data.error && <p className="notice mt-4">저장된 평가 결과가 없습니다</p>}
      {data?.note && <p className="mt-2 font-mono text-xs leading-5 text-ink-500">{data.note}</p>}

      {data && rows.length > 0 && (
        <>
          <div className="mt-6">
            <KpiStrip kpis={kpis} />
          </div>

          <div className="card mt-4 overflow-x-auto">
            <table className="table-plain">
              <thead>
                <tr>
                  <th>항목</th>
                  <th>결과</th>
                  {showTotal && <th className="text-right">케이스 수</th>}
                  {showHits && <th className="text-right">검색 결과 수</th>}
                  {showLatency && <th className="text-right">지연 시간 (ms)</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.id ?? r.scenario ?? ''}-${i}`}>
                    <td>
                      <span className="flex items-center gap-2">
                        {r.scenario && <span className="tag">{r.scenario}</span>}
                        {r.id && <span className="font-mono text-xs text-ink-400">{r.id}</span>}
                        {r.q && <span className="min-w-0">{r.q}</span>}
                        {!r.scenario && !r.id && !r.q && '—'}
                      </span>
                    </td>
                    <td><EvalResult row={r} /></td>
                    {showTotal && <td className="text-right font-mono text-xs">{num(r.total)}</td>}
                    {showHits && <td className="text-right font-mono text-xs">{num(r.hit_count)}</td>}
                    {showLatency && <td className="text-right font-mono text-xs">{num(r.latency_ms)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function EvalResult({ row }: { row: EvalRow }) {
  if (row.error) return <span className="badge badge-warn" title={row.error}>오류</span>;
  if (typeof row.passed === 'boolean') {
    return row.passed
      ? <span className="badge badge-ok">통과</span>
      : <span className="badge badge-bad">실패</span>;
  }
  if (isNum(row.pass_pct)) {
    return (
      <span className={row.pass_pct >= PASS_THRESHOLD_PCT ? 'badge badge-ok' : 'badge badge-bad'}>
        {pct(row.pass_pct)}% 통과
      </span>
    );
  }
  return <span className="text-ink-500">—</span>;
}

// ── Trace ───────────────────────────────────────────────────────────────

// Every field is read as optional: an older API task sends no ts.
type TraceRow = Partial<TraceEvent>;

const FILTER_MAX = 100;
/** The whole ring buffer (api/services/agent.py keeps 200 calls). */
const TRACE_LIMIT = 200;
const loadTrace = () => opsTrace(TRACE_LIMIT);

function TraceView() {
  const { data, error, loading, loadedAt, reload } = useLoad(loadTrace, '도구 호출 기록을');
  const [filter, setFilter] = useState('');
  const [openSeq, setOpenSeq] = useState<number | null>(null);

  // The buffer is oldest first; the log reads newest first.
  const rows = useMemo(() => {
    const entries = asArray<TraceRow>(data?.trace);
    // Number a call by its place in the buffer, as the overview panel does.
    const first = (isNum(data?.total) ? data.total : entries.length) - entries.length;
    return entries
      .map((e, i) => {
        const tool = typeof e.tool === 'string' && e.tool ? e.tool : '—';
        const inputLine = oneLine(e.input);
        return {
          seq: first + i + 1,
          tool,
          ts: isNum(e.ts) ? e.ts : null,
          ms: isNum(e.ms) ? e.ms : null,
          input: e.input,
          output: e.output,
          inputLine,
          // A tool that raised comes back as {error: "..."}.
          failed: isRecord(e.output) && typeof e.output.error === 'string',
          haystack: `${tool} ${inputLine}`.toLowerCase(),
        };
      })
      .reverse();
  }, [data]);

  const query = filter.trim().toLowerCase();
  const shown = query ? rows.filter((r) => r.haystack.includes(query)) : rows;
  const hasTs = rows.some((r) => r.ts !== null);
  const tools = new Set(rows.map((r) => r.tool)).size;
  const failures = rows.filter((r) => r.failed).length;
  const slowest = rows.reduce<(typeof rows)[number] | null>(
    (max, r) => (r.ms !== null && (max === null || r.ms > (max.ms ?? -1)) ? r : max),
    null,
  );
  const columns = (hasTs ? 1 : 0) + 5;

  return (
    <>
      <Lead>
        챗 에이전트가 답하면서 부른 도구를 호출마다 기록합니다. API 태스크마다 메모리에 따로 보관하므로 태스크가
        다시 시작하면 비워지고, 요청을 받은 태스크에 따라 내용이 다를 수 있습니다.
      </Lead>
      <Toolbar loading={loading} loadedAt={loadedAt} onReload={() => { setOpenSeq(null); void reload(); }}>
        <input
          className="field w-64"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          maxLength={FILTER_MAX}
          placeholder="도구 이름이나 입력 값으로 찾기"
          aria-label="도구 호출 찾기"
        />
        {data && query && (
          <span className="font-mono text-2xs text-ink-500">{num(shown.length)} / {num(rows.length)}건</span>
        )}
      </Toolbar>
      {error && <p className="notice notice-bad mt-4" role="alert">{error}</p>}
      {!data && loading && <LoadingLine text="도구 호출 기록을 불러오는 중" />}

      {data?.error && (
        <p className="notice notice-bad mt-4" role="alert">
          API가 호출 기록을 읽지 못했습니다 <span className="font-mono">{data.error}</span>
        </p>
      )}

      {data && (
        <div className="mt-6">
          <KpiStrip
            kpis={[
              { label: '기록된 호출', value: `${num(rows.length)}건` },
              { label: '쓰인 도구', value: `${num(tools)}개` },
              { label: '오류로 끝난 호출', value: `${num(failures)}건` },
              {
                label: '가장 오래 걸린 호출',
                value: slowest ? `${num(slowest.ms)}ms` : '—',
                delta: slowest?.tool,
              },
            ]}
          />
        </div>
      )}

      {data && rows.length === 0 && !data.error && (
        <p className="notice mt-4">이 태스크에 기록된 도구 호출이 없습니다. 챗에서 질문하면 여기에 남습니다</p>
      )}
      {rows.length > 0 && shown.length === 0 && <p className="notice mt-4">찾는 값과 맞는 호출이 없습니다</p>}

      {shown.length > 0 && (
        <div className="card mt-4 overflow-x-auto">
          <table className="table-plain">
            <thead>
              <tr>
                {hasTs && <th>시각</th>}
                <th className="text-right">순서</th>
                <th>도구</th>
                <th>입력</th>
                <th className="text-right">걸린 시간 (ms)</th>
                <th><span className="sr-only">펼치기</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const open = openSeq === r.seq;
                return (
                  <Fragment key={r.seq}>
                    <tr>
                      {hasTs && (
                        <td className="whitespace-nowrap font-mono text-xs text-ink-500">
                          {r.ts !== null ? clock(new Date(r.ts * 1000)) : '—'}
                        </td>
                      )}
                      <td className="text-right font-mono text-xs text-ink-500">{r.seq}</td>
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="tag">{r.tool}</span>
                          {r.failed && <span className="badge badge-bad">오류</span>}
                        </span>
                      </td>
                      <td className="w-full max-w-0 truncate font-mono text-xs text-ink-400" title={r.inputLine}>
                        {r.inputLine || '—'}
                      </td>
                      <td className="text-right font-mono text-xs">{num(r.ms)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          aria-expanded={open}
                          aria-label={`${r.tool} 호출의 입력과 결과 ${open ? '접기' : '펼치기'}`}
                          onClick={() => setOpenSeq(open ? null : r.seq)}
                        >
                          {open ? <ChevronDown strokeWidth={1.5} /> : <ChevronRight strokeWidth={1.5} />}
                        </button>
                      </td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={columns} className="bg-ink-975">
                          <div className="grid gap-4 py-2 md:grid-cols-2">
                            <JsonBlock label="입력" value={r.input} />
                            <JsonBlock label="결과" value={r.output} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Longest JSON text rendered for one value; a tool result can be tens of KB. */
const JSON_CAP = 4000;

const JSON_BOX = 'mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md border border-ink-700 '
  + 'bg-ink-950 p-3 font-mono text-xs leading-5 text-ink-400';

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  const text = pretty(value);
  const cut = text.length > JSON_CAP;
  return (
    <div className="min-w-0">
      <div className="label">{label}</div>
      <pre className={JSON_BOX}>{cut ? text.slice(0, JSON_CAP) : text}</pre>
      {cut && <p className="mt-1 text-xs text-ink-500">앞 {num(JSON_CAP)}자까지 보여 줍니다</p>}
    </div>
  );
}

// ── Shared ──────────────────────────────────────────────────────────────

/** One GET with a manual reload. A slower, older response never overwrites a
 *  newer one, and nothing is set after unmount (useLatestRequest). */
function useLoad<T>(fetcher: () => Promise<T>, what: string) {
  const begin = useLatestRequest();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState('');

  const reload = useCallback(async () => {
    const isLatest = begin();
    setLoading(true);
    setError(null);
    try {
      const res = await fetcher();
      if (!isLatest()) return;
      setData(res);
      setLoadedAt(clock(new Date()));
    } catch (e) {
      if (!isLatest()) return;
      setError(failText(what, e));
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [begin, fetcher, what]);

  useEffect(() => { void reload(); }, [reload]);

  return { data, error, loading, loadedAt, reload };
}

/** One sentence for a failed request. api-client puts the HTTP status in the
 *  message it throws; a network failure carries none. */
function failText(what: string, e: unknown): string {
  const status = e instanceof Error ? /\((\d{3})\)/.exec(e.message)?.[1] : undefined;
  return `${what} 불러오지 못했습니다${status ? ` (HTTP ${status})` : ''}`;
}

function Lead({ children }: { children: React.ReactNode }) {
  return <p className="max-w-3xl text-sm leading-6 text-ink-400">{children}</p>;
}

function LoadingLine({ text }: { text: string }) {
  return (
    <p className="mt-4 flex items-center gap-2 text-xs text-ink-400" role="status">
      <span className="live-dot" />
      {text}
    </p>
  );
}

function Toolbar({
  loading, loadedAt, onReload, children,
}: {
  loading: boolean;
  loadedAt: string;
  onReload: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3">
      <button type="button" className="btn btn-secondary btn-sm" onClick={onReload} disabled={loading}>
        <RefreshCw strokeWidth={1.5} />
        새로고침
      </button>
      {children}
      {/* A reload keeps the last result on screen, so it says it is running here. */}
      {loading && loadedAt ? (
        <span className="ml-auto flex items-center gap-2 text-xs text-ink-400" role="status">
          <span className="live-dot" />
          다시 불러오는 중
        </span>
      ) : (
        loadedAt && <span className="ml-auto font-mono text-2xs text-ink-500">조회 {loadedAt}</span>
      )}
    </div>
  );
}

/** The array the API sent, or an empty one when the field is missing. */
function asArray<T>(v: readonly T[] | null | undefined): T[] {
  return Array.isArray(v) ? [...v] : [];
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A number for display; — when the API sent none. */
function num(v: unknown): string {
  return isNum(v) ? v.toLocaleString('ko-KR') : '—';
}

/** A percentage with at most one decimal. */
function pct(v: number): string {
  return v.toLocaleString('ko-KR', { maximumFractionDigits: 1 });
}

/** A node count, or null: the API sends -1 for a class Neptune did not answer for. */
function countOrNull(v: unknown): number | null {
  return isNum(v) && v >= 0 ? v : null;
}

/** HH:MM:SS, local time. Written out so every browser shows the same form. */
function clock(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

function oneLine(v: unknown): string {
  if (v === undefined || v === null) return '';
  try {
    return JSON.stringify(v) ?? '';
  } catch {
    return String(v);
  }
}

function pretty(v: unknown): string {
  if (v === undefined) return '—';
  try {
    return JSON.stringify(v, null, 2) ?? '—';
  } catch {
    return String(v);
  }
}
