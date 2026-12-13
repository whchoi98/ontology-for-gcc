'use client';

// A — 하이브리드 검색. Posts the query to /search/stream: BM25 and KNN over one
// OpenSearch index, fused by RRF, then a 1-hop subgraph from Neptune.
//
// Two things the copy has to be exact about:
// - The index holds descriptions of classes, scenarios and departments plus
//   one profile document per customer. It has no station or campaign records.
// - The subgraph is not the neighbourhood of the hits. The API takes the
//   classes of the top five hits and returns one sample node with its
//   neighbours.
//
// Results do not depend on the department, so a department change keeps them
// and only swaps the examples.

import { useState } from 'react';
import { ScenarioHeader } from '@/components/ScenarioHeader';
import { DomainGlyph } from '@/components/DomainGlyph';
import PipelineChips from '@/components/PipelineChips';
import { RunButton } from '@/components/RunButton';
import SubgraphView from '@/components/SubgraphView';
import { SEARCH_QUERY_MAX } from '@/lib/input-limits';
import { classMeta, domainOf } from '@/lib/ontology-meta';
import { useActivePersona } from '@/lib/persona-context';
import { PERSONAS } from '@/lib/personas';
import type { Persona } from '@/lib/types';
import { useSseRun } from '@/lib/use-sse-run';

type Hit = {
  id?: string | null;
  text?: string | null;
  class_name?: string | null;
  metadata?: {
    kind?: string;
    name?: string;
    code?: string;
    title?: string;
    id?: string;
    cust_id?: string | number;
  } | null;
};

type GraphNode = { id: string; label?: string; props?: Record<string, unknown> };
type GraphEdge = { id?: string; source: string; target: string; type?: string };
type Graph = { nodes: GraphNode[]; edges: GraphEdge[] };

type StreamData = {
  results?: Hit[];
  subgraph?: { nodes?: GraphNode[]; edges?: GraphEdge[] } | null;
  /** Set when a stage was skipped (OpenSearch down, empty embedding). */
  note?: string;
};

const EMPTY_GRAPH: Graph = { nodes: [], edges: [] };

/** How many hits the page asks for. */
const SIZE = 10;

const SAMPLES: Record<Persona, string[]> = {
  marketing: [
    '고급휘발유에 충성도가 높은 30대 직장인',
    '캠페인 ROI가 높은 SMS 발송 세그먼트',
    'VIP Black 등급 룩어라이크 후보',
  ],
  strategy: [
    '디젤 헤비유저 클러스터',
    '충성 고객과 가격민감 고객 세그먼트의 차이',
    '디젤에서 고급휘발유로 전환한 고객',
  ],
  'data-ai': [
    'PM+M 92 RON DIY 블렌딩 패턴',
    '현대카드 소비지수와 결합한 인사이트',
    '주유 패턴의 시간대별 이상 탐지',
  ],
  crm: [
    'Black 등급 PLCC 보유 결제 매트릭스',
    '마케팅 동의 약관 보유 고객',
    '멤버십 등급별 페르소나 차이',
  ],
  'retail-ops': [
    '서울 권역 경쟁 주유소 매트릭스',
    '셀프 주유소 고매출 룩어라이크',
    '디젤 비즈니스 고객 거주지 검색',
  ],
};

/** Cytoscape throws on an edge whose end is not in the node list. */
function toGraph(raw: StreamData['subgraph']): Graph {
  const nodes = (raw?.nodes ?? []).filter((n) => typeof n?.id === 'string' && n.id !== '');
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (raw?.edges ?? []).filter((e) => ids.has(e?.source) && ids.has(e?.target));
  return { nodes, edges };
}

type Row = {
  /** What kind of document the hit is, for the tag on the right. */
  kind: string;
  title: string;
  /** Neptune label of a class hit (shown in mono after the Korean name). */
  schema?: string;
  /** 비식별고객번호 of a customer hit. */
  custId?: string;
  body: string;
};

/** A hit as a list row. The four document kinds carry their name in
 *  different places: classes, scenarios and departments as `Name: text`,
 *  customers as `고객 cust_id=12, 21세, …`. */
function toRow(hit: Hit): Row {
  const text = hit.text ?? '';
  const meta = hit.metadata ?? {};
  const colon = text.indexOf(': ');
  const head = colon > 0 ? text.slice(0, colon) : '';
  const rest = colon > 0 ? text.slice(colon + 2) : text;

  if (meta.kind === 'customer') {
    const comma = text.indexOf(', ');
    return {
      kind: '고객',
      title: '',
      custId: meta.cust_id !== undefined ? String(meta.cust_id) : undefined,
      body: text.startsWith('고객 cust_id=') && comma > 0 ? text.slice(comma + 2) : text,
    };
  }
  if (meta.kind === 'class') {
    const cls = classMeta(meta.name ?? hit.class_name);
    return { kind: '클래스', title: cls?.ko ?? meta.name ?? head, schema: cls?.label ?? meta.name, body: rest };
  }
  if (meta.kind === 'scenario') {
    return { kind: meta.code ? `시나리오 ${meta.code}` : '시나리오', title: meta.title ?? head, body: rest };
  }
  if (meta.kind === 'persona') {
    return { kind: '부서', title: PERSONAS.find((p) => p.id === meta.id)?.label ?? head, body: rest };
  }
  return { kind: hit.class_name ?? '', title: head, body: rest };
}

export default function SearchPage() {
  const { active } = useActivePersona();
  const run = useSseRun();
  const [query, setQuery] = useState(SAMPLES.marketing[0]);
  const [results, setResults] = useState<Hit[]>([]);
  const [graph, setGraph] = useState<Graph>(EMPTY_GRAPH);
  const [degraded, setDegraded] = useState(false);

  function search(text: string) {
    const q = text.trim();
    if (!q) return;
    setResults([]);
    setGraph(EMPTY_GRAPH);
    setDegraded(false);
    void run.start<StreamData>(
      '/search/stream',
      { query: q, persona_id: active, size: SIZE },
      (ev) => {
        if (ev.type !== 'result') return;
        setResults(Array.isArray(ev.data.results) ? ev.data.results : []);
        setGraph(toGraph(ev.data.subgraph));
        setDegraded(typeof ev.data.note === 'string' && ev.data.note !== '');
      },
    );
  }

  const done = run.started && !run.running;

  return (
    <div className="flex min-h-full flex-col">
      <ScenarioHeader
        scenario="A"
        title="하이브리드 검색"
        tech="Bedrock 임베딩 · OpenSearch BM25 + KNN · RRF 순위 결합 · Neptune 1-hop 조회"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          문장으로 물으면 온톨로지 클래스, 시나리오, 부서의 설명과 고객 프로필 가운데 가까운 것을 찾습니다.
          키워드 검색과 임베딩 검색의 순위를 합쳐 보여 주고, 상위 결과가 속한 클래스의 그래프 노드 하나와
          그 이웃을 함께 가져옵니다.
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(e) => { e.preventDefault(); search(query); }}
        >
          <label className="block min-w-0 flex-1 basis-80">
            <span className="label mb-1 block">검색어</span>
            <input
              className="field"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={SEARCH_QUERY_MAX}
              placeholder="찾을 내용을 문장으로 입력"
            />
          </label>
          <RunButton running={run.running} onStop={run.stop} label="검색" disabled={!query.trim()} />
        </form>

        <div className="mt-4">
          <h2 className="label mb-2">예시</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SAMPLES[active].map((s) => (
              <button
                key={s}
                type="button"
                className="chip"
                onClick={() => { setQuery(s); search(s); }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <PipelineChips phases={run.phases} loading={run.running} className="mt-4" />

        {run.error && <p className="notice notice-bad mt-4">{run.error}</p>}
        {done && !run.error && !run.stopped && results.length === 0 && (
          degraded ? (
            <p className="notice notice-bad mt-4">
              검색 인덱스가 응답하지 않아 결과를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요
            </p>
          ) : (
            <p className="notice mt-4">맞는 결과가 없습니다. 다른 표현으로 검색해 보세요</p>
          )
        )}

        {results.length > 0 && (
          <div className="mt-6 grid gap-6 xl:grid-cols-2">
            <section aria-labelledby="search-results">
              <div className="flex h-6 items-start justify-between">
                <h2 id="search-results" className="label">검색 결과</h2>
                <span className="font-mono text-2xs text-ink-500">{results.length.toLocaleString('ko-KR')}건</span>
              </div>
              <ol className="card divide-y divide-ink-700 overflow-hidden">
                {results.map((hit, i) => {
                  const row = toRow(hit);
                  return (
                    <li key={hit.id ?? i} className="flex gap-3 px-4 py-3">
                      <span className="w-5 shrink-0 pt-0.5 text-right font-mono text-2xs text-ink-500">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-2">
                          {row.schema && <DomainGlyph domain={domainOf(row.schema)} />}
                          {row.custId
                            ? <span className="id-tag">{row.custId}</span>
                            : <span className="truncate text-sm font-medium text-ink-100">{row.title || '—'}</span>}
                          {row.schema && (
                            <span className="shrink-0 font-mono text-2xs text-ink-500">{row.schema}</span>
                          )}
                          {row.kind && <span className="tag ml-auto shrink-0">{row.kind}</span>}
                        </div>
                        {row.body && <p className="mt-1 text-xs leading-5 text-ink-400">{row.body}</p>}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-2 text-xs text-ink-500">
                키워드 검색과 임베딩 검색의 순위를 합친 순서입니다
              </p>
            </section>

            <section aria-labelledby="search-graph">
              <div className="flex h-6 items-start justify-between">
                <h2 id="search-graph" className="label">1-hop 관계</h2>
                <span className="font-mono text-2xs text-ink-500">
                  노드 {graph.nodes.length.toLocaleString('ko-KR')}개, 관계 {graph.edges.length.toLocaleString('ko-KR')}개
                </span>
              </div>
              {graph.nodes.length > 0 ? (
                <>
                  <SubgraphView nodes={graph.nodes} edges={graph.edges} />
                  <p className="mt-2 text-xs leading-5 text-ink-500">
                    상위 5건이 속한 클래스에서 그래프 노드 하나를 골라 그 이웃을 그렸습니다.
                    검색된 문서 자체의 관계가 아니라 그 클래스의 예입니다
                  </p>
                </>
              ) : (
                <p className="notice">상위 결과의 클래스에서 그래프 노드를 가져오지 못했습니다</p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
