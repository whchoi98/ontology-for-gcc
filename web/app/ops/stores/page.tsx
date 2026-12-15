'use client';

// /ops/stores: what the two data stores hold right now. One GET /api/ops/stores
// per load; the API keeps the answer for `cache_ttl_s` (the counts change only
// on a data reload). Each store answers on its own, and inside a store each
// read does: a row whose count did not come back shows why, never a zero, and a
// total is shown only when every row answered.

import Link from 'next/link';

import { DomainGlyph } from '@/components/DomainGlyph';
import { KpiStrip } from '@/components/KpiStrip';
import {
  Lead, LoadingLine, REASON, ReasonNotice, Section, Toolbar,
  fmtLocal, isNum, num, useLoad,
} from '@/components/OpsParts';
import { PageHeader } from '@/components/PageHeader';
import {
  opsStores,
  type ClassCount, type GraphContents, type LabelCount, type ProbeError, type SearchContents,
} from '@/lib/api-client';
import { classMeta, domainOf } from '@/lib/ontology-meta';

const LINK = 'text-accent-300 transition-colors hover:text-accent-200';

function Missing() {
  return <span className="text-ink-500">—</span>;
}

function Reason({ reason }: { reason: ProbeError }) {
  return <span className="font-sans text-xs text-warn">{REASON[reason].short}</span>;
}

/** A row's share of the largest row, as a thin bar. Neutral: the figure next to
 *  it is what is read. A row with nothing has an empty track; a row with
 *  something always has a visible sliver. */
function ShareBar({ value, max }: { value?: number | null; max: number }) {
  if (!isNum(value) || max <= 0) return null;
  const width = value > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-1 w-24 rounded-sm bg-ink-800" aria-hidden>
      <div className="h-1 rounded-sm bg-ink-500" style={{ width: `${width}%` }} />
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <dt className="w-28 shrink-0 text-xs leading-5 text-ink-500">{label}</dt>
      <dd className="min-w-0 flex-1 break-words text-sm leading-5 text-ink-100">{children}</dd>
    </div>
  );
}

/** A total, the reason the store was not read, or — when a row is missing. */
function total(value: number | null | undefined, reason: ProbeError | null | undefined, unit = ''): string {
  if (reason) return REASON[reason].short;
  return isNum(value) ? `${num(value)}${unit}` : '—';
}

export default function StoresPage() {
  const { data, error, loading, loadedAt, reload } = useLoad(opsStores, '저장소 내용을');

  const classes = data?.graph.classes ?? [];
  const unanswered = classes.filter((c) => c.error).length;
  const loaded = classes.filter((c) => isNum(c.count) && c.count > 0).length;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader title="데이터 저장소" meta="Neptune 지식 그래프, OpenSearch Serverless 검색 인덱스" />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <Lead>
          두 저장소에 지금 들어 있는 내용을 API가 조회한 값입니다. Neptune에는 온톨로지 클래스의 노드와
          관계가, OpenSearch Serverless에는 검색 문서가 있습니다. 조회하지 못한 행은 숫자 대신 사유를
          표시하고 합계는 모든 행이 응답했을 때만 표시합니다. 데이터를 적재하는 순서는{' '}
          <Link href="/ops/architecture" className={LINK}>아키텍처와 동작 방식</Link>의 「데이터 적재」 흐름에서
          봅니다.
        </Lead>

        <Toolbar loading={loading} loadedAt={loadedAt} onReload={() => void reload()}>
          {data && (
            <span className="text-xs text-ink-500">
              저장소 조회 시각 <span className="font-mono text-2xs">{fmtLocal(data.checked_at)}</span>, 같은 결과를{' '}
              {num(data.cache_ttl_s)}초 동안 돌려줍니다
            </span>
          )}
        </Toolbar>

        {error && <p className="notice notice-bad mt-4" role="alert">{error}</p>}
        {!data && loading && <LoadingLine text="두 저장소에 내용을 조회하는 중" />}

        {data && (
          <div className="mt-6 space-y-8">
            <KpiStrip
              kpis={[
                {
                  label: '그래프 노드',
                  value: total(data.graph.nodes, data.graph.error),
                  delta: data.graph.error ? undefined
                    : isNum(data.graph.nodes) ? '클래스별 노드 수의 합계'
                    : '응답하지 않은 클래스가 있어 합계 없음',
                },
                {
                  label: '그래프 관계',
                  value: total(data.graph.edges, data.graph.error ?? data.graph.relationships_error),
                  delta: isNum(data.graph.edges) ? `관계 유형 ${num(data.graph.relationships.length)}개` : undefined,
                },
                {
                  label: '노드가 있는 클래스',
                  value: data.graph.error ? REASON[data.graph.error].short : `${num(loaded)} / ${num(classes.length)}`,
                  delta: unanswered > 0 ? `응답하지 않은 클래스 ${num(unanswered)}개` : undefined,
                },
                {
                  label: '검색 문서',
                  value: total(data.search.documents, data.search.error, '건'),
                  delta: data.search.index ?? undefined,
                },
              ]}
            />

            <GraphStore graph={data.graph} />
            <SearchStore search={data.search} />
          </div>
        )}
      </div>
    </div>
  );
}

// ── Neptune ─────────────────────────────────────────────────────────────

function GraphStore({ graph }: { graph: GraphContents }) {
  if (graph.error) {
    return (
      <Section title="Neptune 지식 그래프">
        <ReasonNotice reason={graph.error} />
      </Section>
    );
  }
  const maxNodes = Math.max(0, ...graph.classes.map((c) => (isNum(c.count) ? c.count : 0)));
  const maxEdges = Math.max(0, ...graph.relationships.map((r) => (isNum(r.count) ? r.count : 0)));

  return (
    <>
      <Section
        title="Neptune 지식 그래프, 클래스"
        note="객체 레지스트리의 클래스마다 노드 수와 id 하나를 읽습니다. 0은 Neptune이 0개라고 답한 클래스입니다."
      >
        <div className="card overflow-x-auto">
          <table className="table-plain">
            <thead>
              <tr>
                <th>클래스</th>
                <th>도메인</th>
                <th className="text-right">노드 수</th>
                <th aria-label="가장 큰 클래스 대비" />
                <th>예시 id</th>
                <th aria-label="객체 탐색" />
              </tr>
            </thead>
            <tbody>
              {graph.classes.map((c) => <ClassRow key={c.slug} row={c} max={maxNodes} />)}
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="Neptune 지식 그래프, 관계"
        note="관계 유형별 건수는 질의 하나로 읽습니다. 출발과 도착 클래스는 적재 규칙에 적힌 값입니다."
      >
        {graph.relationships_error && <ReasonNotice reason={graph.relationships_error} className="mb-2" />}
        {graph.relationships.length === 0 ? (
          <p className="notice">API가 돌려준 관계 유형이 없습니다</p>
        ) : (
          <div className="card overflow-x-auto">
            <table className="table-plain">
              <thead>
                <tr>
                  <th>관계 유형</th>
                  <th>출발 클래스</th>
                  <th>도착 클래스</th>
                  <th className="text-right">건수</th>
                  <th aria-label="가장 큰 유형 대비" />
                </tr>
              </thead>
              <tbody>
                {graph.relationships.map((r) => (
                  <tr key={r.rel}>
                    <td><span className="font-mono text-xs">{r.rel}</span></td>
                    {r.sources.length === 0 && r.targets.length === 0 ? (
                      <td colSpan={2} className="text-xs text-ink-500">적재 규칙에 없는 유형</td>
                    ) : (
                      <>
                        <td className="font-mono text-xs text-ink-400">{r.sources.join(', ') || '—'}</td>
                        <td className="font-mono text-xs text-ink-400">{r.targets.join(', ') || '—'}</td>
                      </>
                    )}
                    <td className={isNum(r.count) && r.count === 0 ? 'text-right font-mono text-xs text-ink-500' : 'text-right font-mono text-xs'}>
                      {num(r.count)}
                    </td>
                    <td><ShareBar value={r.count} max={maxEdges} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}

function ClassRow({ row, max }: { row: ClassCount; max: number }) {
  const meta = classMeta(row.label);
  const domain = domainOf(row.label);
  const empty = isNum(row.count) && row.count === 0;
  return (
    <tr>
      <td>
        <span className="flex items-center gap-2">
          <DomainGlyph domain={domain} />
          <span>{meta?.ko ?? row.label}</span>
          <span className="font-mono text-2xs text-ink-500">{row.label}</span>
        </span>
      </td>
      <td className="text-xs text-ink-400">{domain.ko}</td>
      <td className={empty ? 'text-right font-mono text-xs text-ink-500' : 'text-right font-mono text-xs'}>
        {row.error ? <Reason reason={row.error} /> : num(row.count)}
      </td>
      <td><ShareBar value={row.count} max={max} /></td>
      <td>{row.sample_id ? <span className="id-tag">{row.sample_id}</span> : <Missing />}</td>
      <td className="text-right">
        <Link href={`/objects/${row.slug}`} className={`text-xs ${LINK}`}>객체 탐색</Link>
      </td>
    </tr>
  );
}

// ── OpenSearch Serverless ───────────────────────────────────────────────

function SearchStore({ search }: { search: SearchContents }) {
  if (search.error) {
    return (
      <Section title="OpenSearch Serverless 검색 인덱스">
        <ReasonNotice reason={search.error} />
      </Section>
    );
  }
  const maxDocs = Math.max(0, ...search.classes.map((c: LabelCount) => c.count));

  return (
    <>
      <Section title="OpenSearch Serverless 검색 인덱스">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="card">
            <dl className="divide-y divide-ink-800 px-4 py-1">
              <Fact label="인덱스">
                {search.index ? <span className="font-mono text-xs">{search.index}</span> : <Missing />}
              </Fact>
              <Fact label="문서 수">
                {isNum(search.documents) ? <span className="font-mono text-xs">{num(search.documents)}건</span> : <Missing />}
              </Fact>
              <Fact label="벡터 필드">
                {search.vector_error ? <Reason reason={search.vector_error} />
                  : search.vector ? <span className="font-mono text-xs">{search.vector.field}</span>
                  : <Missing />}
              </Fact>
              {search.vector && (
                <>
                  <Fact label="차원">
                    {isNum(search.vector.dimension) ? <span className="font-mono text-xs">{num(search.vector.dimension)}</span> : <Missing />}
                  </Fact>
                  <Fact label="색인 방식">
                    <span className="font-mono text-xs">
                      {[search.vector.method, search.vector.engine, search.vector.space_type].filter(Boolean).join(', ') || '—'}
                    </span>
                  </Fact>
                </>
              )}
            </dl>
          </div>

          <div className="card overflow-x-auto">
            {search.classes_error ? (
              <div className="p-4"><ReasonNotice reason={search.classes_error} /></div>
            ) : search.classes.length === 0 ? (
              <p className="p-4 text-sm text-ink-400">인덱스에 문서가 없습니다</p>
            ) : (
              <table className="table-plain">
                <thead>
                  <tr>
                    <th>문서 종류</th>
                    <th className="text-right">문서 수</th>
                    <th aria-label="가장 큰 종류 대비" />
                  </tr>
                </thead>
                <tbody>
                  {search.classes.map((c) => (
                    <tr key={c.label}>
                      <td>
                        <span className="flex items-center gap-2">
                          {classMeta(c.label) && <span>{classMeta(c.label)?.ko}</span>}
                          <span className="font-mono text-xs text-ink-400">{c.label}</span>
                        </span>
                      </td>
                      <td className="text-right font-mono text-xs">{num(c.count)}</td>
                      <td><ShareBar value={c.count} max={maxDocs} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </Section>

      <Section
        title="검색 문서 예시"
        note="문서가 많은 종류부터 한 건씩 읽습니다. 문서의 id, 종류, 글 앞부분만 보여 주고 벡터는 읽지 않습니다."
      >
        {search.samples_error ? (
          <ReasonNotice reason={search.samples_error} />
        ) : search.samples.length === 0 ? (
          <p className="notice">읽은 문서가 없습니다</p>
        ) : (
          <div className="card overflow-x-auto">
            <table className="table-plain">
              <thead>
                <tr>
                  <th>문서 id</th>
                  <th>종류</th>
                  <th>글 앞부분</th>
                </tr>
              </thead>
              <tbody>
                {search.samples.map((s, i) => (
                  <tr key={s.id ?? i} className="align-top">
                    <td className="whitespace-nowrap font-mono text-xs">{s.id ?? '—'}</td>
                    <td className="whitespace-nowrap font-mono text-xs text-ink-400">{s.class_name ?? '—'}</td>
                    <td className="text-xs leading-5 text-ink-300">{s.text ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}
