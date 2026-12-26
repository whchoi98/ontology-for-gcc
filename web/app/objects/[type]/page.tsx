'use client';

// Object explorer: the objects of one class (left), the 1-hop neighbourhood
// of the object in view (centre) and its properties (right). A tap on a
// neighbour brings that object into view, whatever its class. Class names,
// descriptions and domains come from lib/ontology-meta.ts; every count on
// this page is one the API returned.

import { use, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { PanelRightClose, PanelRightOpen, Search as SearchIcon } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { DomainGlyph } from '@/components/DomainGlyph';
import {
  getObjectDetail, listObjects,
  type ObjectDetailResponse, type ObjectListResponse,
} from '@/lib/api-client';
import {
  RELATIONS, UNKNOWN_DOMAIN, classBySlug, classMeta, domainById, domainOf,
  type ClassMeta,
} from '@/lib/ontology-meta';
import type { CytoscapeGraph } from '@/lib/types';
import { useLatestRequest } from '@/lib/use-latest-request';

const CytoscapeView = dynamic(
  () => import('@/components/CytoscapeView').then((m) => m.CytoscapeView),
  { ssr: false },
);

/** How many objects the list asks for; the API orders them per class
 *  (most transactions, most members, newest first, …). */
const LIST_LIMIT = 100;
/** The API returns at most this many relationships of one object. */
const NEIGHBOR_LIMIT = 80;

const NO_GRAPH: { graph: CytoscapeGraph; anchorKey: string } = {
  graph: { nodes: [], edges: [] },
  anchorKey: '',
};

// The box the graph (or what stands in for it) fills: a fixed height while
// the panes are stacked, the rest of the pane once they sit side by side.
const CANVAS_BOX = 'h-[480px] min-h-0 xl:h-auto xl:flex-1';

const count = (n: number) => n.toLocaleString('ko-KR');

function formatValue(v: unknown): string {
  if (v == null || v === '') return '—';
  if (Array.isArray(v)) return v.length ? v.map(String).join(', ') : '—';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

type NodeData = ObjectDetailResponse['subgraph']['nodes'][number]['data'];

interface GraphNode {
  /** Id of the node in the graph: the object's id, made unique if taken. */
  key: string;
  data: NodeData;
  /** Class of the node; unknown when its label is not a class (see below). */
  cls: ClassMeta | undefined;
  anchor: boolean;
}

/** Sets the counter apart from the id in a key made for a node whose id is
 *  taken. Not U+0000: the viewer joins its anchor ids with that one. */
const KEY_MARK = '\u0001';

/** The subgraph as the viewer wants it: one node per object, every edge
 *  between the two objects it joins. The API's subgraph needs three repairs.
 *
 *  - A node's id is its domain key, which is unique within a class only
 *    (a customer, its Member and its ConsumptionIndex share one number; a
 *    campaign and its CampaignAggregation share one code). Drawn as is, those
 *    neighbours would collapse into the object in view and their edges into
 *    loops. A node whose id is taken gets a key of its own and keeps the id
 *    as `_id`; an edge finds its ends by class, through the registry rule for
 *    its type.
 *  - A node's properties are spread over its `label`, and Cluster and Segment
 *    have a property of that name (their name). The class is then read off
 *    the rule of the edge that reaches the node, and the name stays the name.
 *  - A neighbour is listed once per relationship.
 *
 *  The object in view also gets the display name the API composed for it. */
function toGraph(detail: ObjectDetailResponse): { graph: CytoscapeGraph; anchorKey: string } {
  const byId = new Map<string, GraphNode[]>();
  const nodes: GraphNode[] = [];
  const anchorAt = detail.subgraph.nodes.findIndex((n) => n.data.id === detail.id);
  detail.subgraph.nodes.forEach(({ data }, i) => {
    const anchor = i === anchorAt;
    const cls = classMeta(anchor ? detail.label : data.label);
    const sameId = byId.get(data.id) ?? [];
    if (sameId.some((n) => n.cls === cls && (cls || n.data.label === data.label))) return;
    const node = { key: sameId.length ? `${data.id}${KEY_MARK}${sameId.length}` : data.id, data, cls, anchor };
    byId.set(data.id, [...sameId, node]);
    nodes.push(node);
  });

  const end = (id: string, schema: string) => {
    const sameId = byId.get(id) ?? [];
    return sameId.find((n) => n.cls?.schema === schema) ?? sameId.find((n) => !n.cls);
  };
  const edges = detail.subgraph.edges.map(({ data: e }) => {
    for (const [from, type, to] of RELATIONS) {
      if (type !== e.type) continue;
      const source = end(e.source, from);
      const target = end(e.target, to);
      if (!source || !target || source === target) continue;
      source.cls ??= classMeta(from);
      target.cls ??= classMeta(to);
      return { data: { ...e, source: source.key, target: target.key } };
    }
    // A relationship the registry does not list: joined by id, as it came.
    return {
      data: {
        ...e,
        source: byId.get(e.source)?.[0].key ?? e.source,
        target: byId.get(e.target)?.[0].key ?? e.target,
      },
    };
  });

  return {
    anchorKey: nodes.find((n) => n.anchor)?.key ?? detail.id,
    graph: {
      nodes: nodes.map(({ key, data, cls, anchor }) => {
        const out: NodeData = { ...data, id: key, _id: data.id };
        if (cls) out.label = cls.label;
        // The label that is not a class is the node's name (Cluster, Segment).
        if (cls && data.label && !classMeta(data.label)) out.name_ko = data.label;
        if (anchor && detail.name) out.name_ko = detail.name;
        return { data: out };
      }),
      edges,
    },
  };
}

// Next 15+ passes route params as a Promise; a client page unwraps it with `use()`.
export default function ObjectTypePage({ params }: { params: Promise<{ type: string }> }) {
  const { type } = use(params);
  const meta = classBySlug(type);
  const typeName = meta?.ko ?? type;
  const domain = meta ? domainById(meta.domain) : UNKNOWN_DOMAIN;

  const [list, setList] = useState<ObjectListResponse | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailSlug, setDetailSlug] = useState<string>(type);
  const [detail, setDetail] = useState<ObjectDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);

  // Latest request wins: a slower, older response never lands over a newer one.
  const beginList = useLatestRequest();
  const beginDetail = useLatestRequest();

  // List load — refresh when the class changes. Whatever is still in flight
  // for the previous class (its list, a detail) is dropped.
  useEffect(() => {
    const isLatest = beginList();
    beginDetail();
    setList(null);
    setListError(null);
    setFilter('');
    setSelectedId(null);
    setDetailSlug(type);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
    listObjects(type, LIST_LIMIT)
      .then((d) => { if (isLatest()) setList(d); })
      .catch((e) => {
        if (isLatest()) setListError(e instanceof Error ? e.message : String(e));
      });
  }, [type, beginList, beginDetail]);

  // Auto-select the first item once the list arrives.
  useEffect(() => {
    if (list && list.items.length && !selectedId) setSelectedId(list.items[0].id);
  }, [list, selectedId]);

  // Detail load — the object in view and its neighbourhood. A superseded
  // request (two quick picks) can neither show the first object under the
  // second one's highlight nor clear the second one's loading state early.
  useEffect(() => {
    if (!selectedId) return;
    const isLatest = beginDetail();
    setDetailLoading(true);
    setDetailError(null);
    setDetail(null);
    getObjectDetail(detailSlug, selectedId)
      .then((d) => { if (isLatest()) setDetail(d); })
      .catch((e) => {
        if (isLatest()) setDetailError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => { if (isLatest()) setDetailLoading(false); });
  }, [selectedId, detailSlug, beginDetail]);

  const filteredItems = useMemo(() => {
    if (!list) return [];
    const f = filter.trim().toLowerCase();
    if (!f) return list.items;
    return list.items.filter(
      (it) => it.name.toLowerCase().includes(f) || it.id.toLowerCase().includes(f),
    );
  }, [list, filter]);

  const { graph, anchorKey } = useMemo(() => (detail ? toGraph(detail) : NO_GRAPH), [detail]);

  // A tap on a neighbour loads that object, in its own class. The viewer
  // hands back the object's id (`_id`), not the key it has in the graph.
  function handleNodeTap(nodeId: string, nodeLabel: string) {
    if (!nodeId) return;
    setDetailSlug(classMeta(nodeLabel)?.slug ?? type);
    setSelectedId(nodeId);
    if (!inspectorOpen) setInspectorOpen(true);
  }

  // How much of the class the list holds. The filter only looks through what
  // was loaded, so its line says so.
  let listCount = '';
  if (list) {
    const loaded = list.items.length;
    const total = Math.max(list.total, loaded);
    if (filter.trim()) listCount = `불러온 ${count(loaded)}개 중 ${count(filteredItems.length)}개 일치`;
    else if (total > loaded) listCount = `전체 ${count(total)}개 중 ${count(loaded)}개`;
    else listCount = `전체 ${count(total)}개`;
  }

  // Neighbour classes of the object in view, in the order the API returns them.
  const neighbors = detail
    ? Object.entries(detail.neighbor_summary).map(([label, n]) => ({
        label, n, ko: classMeta(label)?.ko ?? label, domain: domainOf(label),
      }))
    : [];
  const detailDomain = detail ? domainOf(detail.label) : domain;
  const detailTypeName = detail ? classMeta(detail.label)?.ko ?? detail.label : typeName;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={typeName}
        meta={meta ? `객체 탐색 · ${meta.label} 목록과 1-hop 이웃 그래프` : '객체 탐색'}
      />

      {/* Three panes side by side from xl up, each scrolling on its own.
          Narrower than that they stack, and this box scrolls instead. */}
      <div className="min-h-0 flex-1 overflow-y-auto xl:overflow-hidden">
        <div
          className={[
            'grid grid-cols-1 xl:h-full xl:grid-rows-[minmax(0,1fr)]',
            inspectorOpen
              ? 'xl:grid-cols-[280px_minmax(0,1fr)_320px]'
              : 'xl:grid-cols-[280px_minmax(0,1fr)]',
          ].join(' ')}
        >
          {/* List pane */}
          <aside className="flex max-h-80 min-h-0 flex-col border-b border-ink-700 bg-ink-900 xl:max-h-none xl:border-b-0 xl:border-r">
            <div className="px-4 pb-3 pt-4">
              <div className="flex items-center gap-2 text-xs text-ink-400">
                <DomainGlyph domain={domain} />
                <span>{domain.ko}</span>
                {meta && <span className="tag ml-auto">{meta.label}</span>}
              </div>
              {meta?.desc && <p className="mt-2 text-xs leading-5 text-ink-500">{meta.desc}</p>}
            </div>
            <div className="border-b border-ink-700 px-4 pb-3">
              <div className="relative">
                <SearchIcon
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-500"
                  strokeWidth={1.5}
                />
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="이름 또는 id"
                  aria-label={`${typeName} 목록 필터`}
                  className="field pl-9"
                />
              </div>
              {listCount && <p className="mt-2 font-mono text-2xs text-ink-500">{listCount}</p>}
            </div>
            <ul className="flex-1 overflow-y-auto py-1">
              {listError && <li className="notice notice-bad m-3">{listError}</li>}
              {!list && !listError && (
                <li className="px-4 py-3 text-xs text-ink-500">목록을 불러오는 중</li>
              )}
              {list && filteredItems.length === 0 && (
                <li className="px-4 py-3 text-xs text-ink-500">
                  {list.items.length === 0 ? '이 클래스에 불러올 객체가 없습니다' : '일치하는 객체가 없습니다'}
                </li>
              )}
              {filteredItems.map((it) => {
                const active = it.id === selectedId && detailSlug === type;
                return (
                  <li key={it.id} className="px-2">
                    <button
                      type="button"
                      onClick={() => { setDetailSlug(type); setSelectedId(it.id); }}
                      aria-current={active ? 'true' : undefined}
                      className={[
                        'flex h-12 w-full flex-col justify-center gap-0.5 rounded-md px-2 text-left transition-colors',
                        active
                          ? 'bg-ink-800 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]'
                          : 'hover:bg-ink-800/60',
                      ].join(' ')}
                    >
                      {/* A class without a name is listed by its id alone. */}
                      {it.name && it.name !== it.id && (
                        <span className={`block w-full truncate text-sm text-ink-100 ${active ? 'font-medium' : ''}`}>
                          {it.name}
                        </span>
                      )}
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="id-tag">{it.id}</span>
                        {(it.rank_score ?? 0) > 0 && (
                          <span className="shrink-0 font-mono text-2xs text-ink-500" title="목록을 정렬한 값">
                            {count(it.rank_score)}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Graph pane (1-hop neighbourhood). With the inspector folded it
              holds the bottom-right corner, which belongs to the chat launcher. */}
          <section
            className={[
              'flex min-h-0 flex-col gap-3 overflow-y-auto p-4',
              inspectorOpen ? '' : 'pb-20 xl:pb-4 xl:pr-20',
            ].join(' ')}
          >
            <div className="flex h-8 min-w-0 shrink-0 items-center gap-3">
              {detail ? (
                <>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-ink-400">
                    <DomainGlyph domain={detailDomain} />
                    {detailTypeName}
                  </span>
                  {detail.name && detail.name !== detail.id && (
                    <span className="truncate text-sm font-medium text-ink-100">{detail.name}</span>
                  )}
                  <span className="id-tag">{detail.id}</span>
                </>
              ) : (
                <span className="text-sm text-ink-500">
                  {detailLoading ? '객체를 불러오는 중' : '객체를 선택하세요'}
                </span>
              )}
              <button
                type="button"
                onClick={() => setInspectorOpen((v) => !v)}
                aria-expanded={inspectorOpen}
                className="btn btn-secondary btn-sm ml-auto shrink-0"
              >
                {inspectorOpen ? <PanelRightClose strokeWidth={1.5} /> : <PanelRightOpen strokeWidth={1.5} />}
                {inspectorOpen ? '속성 접기' : '속성 펴기'}
              </button>
            </div>

            {detailLoading && (
              <div className={`${CANVAS_BOX} flex items-center justify-center gap-2 text-sm text-ink-400`}>
                <span className="live-dot" aria-hidden />
                관계 그래프를 불러오는 중
              </div>
            )}
            {detailError && !detailLoading && (
              <p className="notice notice-bad">객체를 불러오지 못했습니다. {detailError}</p>
            )}
            {!detailLoading && detail && (
              <div className={CANVAS_BOX}>
                <CytoscapeView
                  graph={graph}
                  anchorIds={[anchorKey]}
                  onNodeTap={handleNodeTap}
                  height="100%"
                  detail={false}
                  hint="노드를 누르면 그 객체를 중심으로 다시 표시합니다"
                />
              </div>
            )}
            {!detailLoading && !detail && !detailError && (
              <div className={`${CANVAS_BOX} flex items-center justify-center px-6 text-center text-sm text-ink-500`}>
                왼쪽 목록에서 객체를 고르면 1-hop 관계 그래프를 표시합니다
              </div>
            )}
          </section>

          {/* Inspector pane */}
          {inspectorOpen && (
            <aside className="flex min-h-0 flex-col border-t border-ink-700 bg-ink-900 xl:border-l xl:border-t-0">
              {detail ? (
                <div className="flex-1 overflow-y-auto pb-20">
                  <div className="border-b border-ink-700 p-4">
                    <div className="flex items-center gap-2 text-xs text-ink-400">
                      <DomainGlyph domain={detailDomain} />
                      {detailTypeName}
                    </div>
                    <h2 className="mt-1 break-words text-base font-medium leading-6 text-ink-100">
                      {detail.name || detail.id}
                    </h2>
                    <div className="mt-2"><span className="id-tag">{detail.id}</span></div>
                  </div>

                  {neighbors.length > 0 && (
                    <div className="border-b border-ink-700 p-4">
                      <div className="label mb-2">연결된 객체</div>
                      <ul>
                        {neighbors.map((nb) => (
                          <li key={nb.label} className="flex h-7 items-center gap-2 text-xs">
                            <DomainGlyph domain={nb.domain} />
                            <span className="flex-1 truncate text-ink-100">{nb.ko}</span>
                            <span className="font-mono text-2xs text-ink-400">{count(nb.n)}</span>
                          </li>
                        ))}
                      </ul>
                      {detail.subgraph.edges.length >= NEIGHBOR_LIMIT && (
                        <p className="mt-2 text-2xs leading-4 text-ink-500">
                          관계를 {NEIGHBOR_LIMIT}개까지 불러옵니다. 수는 불러온 이웃을 센 값입니다
                        </p>
                      )}
                    </div>
                  )}

                  <div className="p-4">
                    <div className="label mb-2">속성</div>
                    <dl className="space-y-3">
                      {Object.entries(detail.properties).map(([k, v]) => (
                        <div key={k}>
                          <dt className="font-mono text-2xs text-ink-500">{k}</dt>
                          <dd className="break-words text-xs leading-5 text-ink-100">{formatValue(v)}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center px-6 py-10 text-center text-sm text-ink-500">
                  {detailLoading ? '속성을 불러오는 중' : '선택한 객체의 속성과 연결된 객체 수를 표시합니다'}
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
