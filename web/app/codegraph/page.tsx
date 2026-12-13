'use client';

// Code knowledge graph: the graphify output for this repository, embedded as
// an iframe next to a searchable list of its communities. No API calls. The
// static files under /codegraph (web/public/codegraph) are read directly:
// graph.html is the viewer, graph.json gives the counts and the build commit,
// community_meta.json (community_labels.json as fallback) gives the list and
// manifest.json the number of source files.
// Rebuild with scripts/refresh_codegraph.sh.

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Braces, ChevronDown, ChevronRight, ExternalLink, FileText, Maximize2, Minimize2, PanelRight,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';

const STATIC_BASE = '/codegraph';
const FILTER_MAX = 100;

// The parts of graphify's graph.json this page reads.
interface GraphFile {
  nodes?: { community?: string | number | null }[];
  links?: unknown[];
  built_at_commit?: string;
}

// community_meta.json: written by scripts/label_codegraph_communities.py.
interface CommunityMeta {
  label?: string;
  description?: string;
  key_concepts?: string[];
  top_files?: string[];
  node_count?: number;
}

interface Community {
  cid: string;
  label: string;
  description: string;
  concepts: string[];
  files: string[];
  /** Nodes in the community; null until graph.json says (labels-only fallback). */
  size: number | null;
}

type Graph =
  | { state: 'loading' | 'failed' }
  | { state: 'ready'; nodes: number | null; edges: number | null; commit: string | null; sizes: Map<string, number> };

type Communities =
  | { state: 'loading' | 'failed' }
  | { state: 'ready'; items: Community[] };

const num = (v: number) => v.toLocaleString('ko-KR');

export default function CodeGraphPage() {
  const [graph, setGraph] = useState<Graph>({ state: 'loading' });
  const [communities, setCommunities] = useState<Communities>({ state: 'loading' });
  const [fileCount, setFileCount] = useState<number | null>(null);
  const [viewerMissing, setViewerMissing] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [showList, setShowList] = useState(true);

  useEffect(() => {
    const ctrl = new AbortController();
    const live = () => !ctrl.signal.aborted;
    const getJson = async <T,>(file: string): Promise<T> => {
      const r = await fetch(`${STATIC_BASE}/${file}`, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`${file}: ${r.status}`);
      return (await r.json()) as T;
    };

    getJson<GraphFile>('graph.json')
      .then((g) => {
        if (!live()) return;
        const sizes = new Map<string, number>();
        for (const n of Array.isArray(g.nodes) ? g.nodes : []) {
          if (n?.community === null || n?.community === undefined) continue;
          const cid = String(n.community);
          sizes.set(cid, (sizes.get(cid) ?? 0) + 1);
        }
        setGraph({
          state: 'ready',
          nodes: Array.isArray(g.nodes) ? g.nodes.length : null,
          edges: Array.isArray(g.links) ? g.links.length : null,
          commit: typeof g.built_at_commit === 'string' && g.built_at_commit ? g.built_at_commit : null,
          sizes,
        });
      })
      .catch(() => { if (live()) setGraph({ state: 'failed' }); });

    // Full metadata first; the plain {id: label} map if that file is missing.
    getJson<Record<string, CommunityMeta>>('community_meta.json')
      .then((meta) => Object.entries(meta).map(([cid, m]): Community => ({
        cid,
        label: typeof m?.label === 'string' && m.label ? m.label : cid,
        description: typeof m?.description === 'string' ? m.description : '',
        concepts: Array.isArray(m?.key_concepts) ? m.key_concepts.map(String) : [],
        files: Array.isArray(m?.top_files) ? m.top_files.map(String) : [],
        size: typeof m?.node_count === 'number' ? m.node_count : null,
      })))
      .catch(() => getJson<Record<string, string>>('community_labels.json')
        .then((labels) => Object.entries(labels).map(([cid, label]): Community => ({
          cid, label: String(label), description: '', concepts: [], files: [], size: null,
        }))))
      .then((items) => { if (live()) setCommunities({ state: 'ready', items }); })
      .catch(() => { if (live()) setCommunities({ state: 'failed' }); });

    // graphify's manifest is one {mtime, hash} entry per source file. Optional.
    getJson<Record<string, unknown>>('manifest.json')
      .then((m) => {
        if (!live()) return;
        const files = Object.values(m).filter((v) => typeof v === 'object' && v !== null && 'hash' in v).length;
        if (files > 0) setFileCount(files);
      })
      .catch(() => { /* the count is left out */ });

    // The viewer itself. A missing file would otherwise load the app's 404
    // page, sidebar included, inside the frame.
    fetch(`${STATIC_BASE}/graph.html`, { method: 'HEAD', signal: ctrl.signal })
      .then((r) => { if (live() && r.status === 404) setViewerMissing(true); })
      .catch(() => { /* leave the frame to load on its own */ });

    return () => ctrl.abort();
  }, []);

  // Esc leaves fullscreen. Keys pressed while the graph has focus go to the
  // frame's own window, so the same handler is attached there on load.
  const onKey = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') setFullscreen(false);
  }, []);
  useEffect(() => {
    if (!fullscreen) return;
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, onKey]);

  const items = useMemo(() => {
    if (communities.state !== 'ready') return [];
    const sizes = graph.state === 'ready' ? graph.sizes : null;
    return communities.items
      .map((c) => ({ ...c, size: c.size ?? sizes?.get(c.cid) ?? null }))
      .sort((a, b) => (b.size ?? -1) - (a.size ?? -1));
  }, [communities, graph]);

  const stats: [string, string][] = [];
  if (graph.state === 'ready') {
    if (graph.nodes !== null) stats.push(['노드', num(graph.nodes)]);
    if (graph.edges !== null) stats.push(['엣지', num(graph.edges)]);
  }
  if (communities.state === 'ready') stats.push(['커뮤니티', num(communities.items.length)]);
  if (fileCount !== null) stats.push(['파일', num(fileCount)]);
  if (graph.state === 'ready' && graph.commit) stats.push(['커밋', graph.commit.slice(0, 8)]);

  const statTags = stats.length > 0 && (
    <ul className="flex flex-wrap items-center gap-2">
      {stats.map(([label, value]) => (
        <li key={label} className="tag">
          {label} <span className="text-ink-100">{value}</span>
        </li>
      ))}
    </ul>
  );

  const listToggle = (
    <button
      type="button"
      className={showList ? 'btn btn-secondary btn-sm' : 'btn btn-ghost btn-sm'}
      aria-pressed={showList}
      onClick={() => setShowList((v) => !v)}
    >
      <PanelRight strokeWidth={1.5} />
      커뮤니티 목록
    </button>
  );

  // Both modes render the same tree and differ only in class names and in
  // the bars around the frame, so the iframe is never remounted: toggling
  // fullscreen keeps the graph's zoom and selection.
  return (
    <div className={fullscreen ? 'fixed inset-0 z-50 flex flex-col bg-ink-950' : 'flex h-full flex-col'}>
      {fullscreen ? (
        <div className="flex h-12 shrink-0 items-center gap-3 border-b border-ink-700 px-4">
          <span className="text-sm font-medium text-ink-100">코드 지식 그래프</span>
          {statTags}
          <div className="ml-auto flex items-center gap-2">
            {listToggle}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFullscreen(false)}>
              <Minimize2 strokeWidth={1.5} />
              전체 화면 닫기
              <kbd className="tag">Esc</kbd>
            </button>
          </div>
        </div>
      ) : (
        <PageHeader title="코드 지식 그래프" meta="graphify가 이 저장소에서 추출한 파일, 클래스, 함수의 관계" />
      )}

      <div className={fullscreen ? 'flex min-h-0 flex-1 flex-col' : 'flex min-h-0 flex-1 flex-col gap-3 px-6 pt-4 pb-6'}>
        {!fullscreen && (
          <div className="flex flex-wrap items-center gap-3">
            {statTags}
            <div className="ml-auto flex items-center gap-2">
              {listToggle}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFullscreen(true)}>
                <Maximize2 strokeWidth={1.5} />
                전체 화면
              </button>
              <a href={`${STATIC_BASE}/graph.html`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                <ExternalLink strokeWidth={1.5} />
                새 탭
              </a>
              <a href={`${STATIC_BASE}/GRAPH_REPORT.md`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                <FileText strokeWidth={1.5} />
                리포트
              </a>
              <a href={`${STATIC_BASE}/graph.json`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                <Braces strokeWidth={1.5} />
                JSON
              </a>
            </div>
          </div>
        )}

        {!fullscreen && graph.state === 'failed' && (
          <p className="notice notice-bad" role="alert">
            graph.json을 불러오지 못해 노드 수와 엣지 수를 표시하지 않습니다
          </p>
        )}

        <div className={fullscreen ? 'flex min-h-0 flex-1' : 'flex min-h-0 flex-1 gap-3'}>
          <div
            className={fullscreen
              ? 'min-w-0 flex-1 bg-ink-975'
              : 'min-w-0 flex-1 overflow-hidden rounded-lg border border-ink-700 bg-ink-975'}
          >
            {viewerMissing ? (
              <div className="p-4">
                <p className="notice notice-bad" role="alert">
                  그래프 뷰어 파일 graph.html이 없습니다
                </p>
              </div>
            ) : (
              <iframe
                title="코드 지식 그래프"
                src={`${STATIC_BASE}/graph.html`}
                className="block h-full w-full border-0"
                onLoad={(e) => {
                  try {
                    e.currentTarget.contentWindow?.addEventListener('keydown', onKey);
                  } catch {
                    // Not reachable: Esc still works once focus is back on the page.
                  }
                }}
              />
            )}
          </div>

          {showList && (
            <CommunityList
              state={communities.state}
              items={items}
              className={fullscreen
                ? 'flex w-80 shrink-0 flex-col overflow-hidden border-l border-ink-700 bg-ink-900'
                : 'card flex w-80 shrink-0 flex-col overflow-hidden'}
            />
          )}
        </div>

        {/* The caption sits in the band the chat launcher floats over
            (fixed bottom-6 right-6, 56px); its right end stays clear. */}
        {!fullscreen && (
          <div className="flex min-h-14 shrink-0 items-center pr-20">
            <p className="max-w-4xl text-xs leading-5 text-ink-500">
              이 저장소의 코드와 문서를 graphify로 분석해 미리 만들어 둔 그래프입니다. 점은 파일, 클래스, 함수,
              문서 항목이고 선은 포함, 호출, import 관계이며 색은 커뮤니티입니다. 다시 만들기 전의 코드 변경은
              반영되지 않습니다.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function CommunityList({
  state, items, className,
}: {
  state: Communities['state'];
  items: Community[];
  className: string;
}) {
  const [filter, setFilter] = useState('');
  const [openCid, setOpenCid] = useState<string | null>(null);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return items;
    return items.filter((c) =>
      c.label.toLowerCase().includes(q)
      || c.cid === q
      || c.description.toLowerCase().includes(q)
      || c.concepts.some((k) => k.toLowerCase().includes(q))
      || c.files.some((f) => f.toLowerCase().includes(q)));
  }, [items, filter]);

  const described = items.some((c) => c.description);

  return (
    <aside className={className} aria-label="코드 커뮤니티">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-ink-700 px-4">
        <h2 className="text-sm font-medium text-ink-100">커뮤니티</h2>
        {state === 'ready' && (
          <span className="tag ml-auto">
            {filter.trim() ? `${num(shown.length)} / ${num(items.length)}` : num(items.length)}
          </span>
        )}
      </div>

      {state === 'loading' && (
        <p className="flex items-center gap-2 px-4 py-3 text-xs text-ink-400" role="status">
          <span className="live-dot" />
          커뮤니티 목록을 불러오는 중
        </p>
      )}
      {state === 'failed' && (
        <p className="notice notice-bad m-4" role="alert">커뮤니티 목록을 불러오지 못했습니다</p>
      )}

      {state === 'ready' && (
        <>
          <div className="shrink-0 border-b border-ink-700 p-3">
            <input
              type="search"
              className="field"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              maxLength={FILTER_MAX}
              placeholder="이름, 설명, 개념, 파일로 찾기"
              aria-label="커뮤니티 찾기"
            />
            <p className="mt-2 text-xs leading-5 text-ink-500">
              {described
                ? '이름, 설명, 핵심 개념은 언어 모델이 요약해 붙였습니다. 항목을 누르면 대표 파일이 보입니다'
                : '이름은 언어 모델이 요약해 붙였습니다'}
            </p>
          </div>

          <ul className="min-h-0 flex-1 divide-y divide-ink-800 overflow-y-auto">
            {shown.map((c) => {
              const open = openCid === c.cid;
              const expandable = c.files.length > 0 || c.description.length > 0;
              return (
                <li key={c.cid}>
                  <button
                    type="button"
                    className="block w-full px-4 py-3 text-left transition-colors hover:bg-ink-800 disabled:hover:bg-transparent"
                    aria-expanded={expandable ? open : undefined}
                    disabled={!expandable}
                    onClick={() => setOpenCid(open ? null : c.cid)}
                  >
                    <span className="flex items-center gap-2">
                      <span className="w-6 shrink-0 font-mono text-2xs text-ink-500">{c.cid}</span>
                      <span className="min-w-0 flex-1 truncate text-sm text-ink-100">{c.label}</span>
                      {c.size !== null && <span className="tag shrink-0">노드 {num(c.size)}</span>}
                      {expandable && (open
                        ? <ChevronDown className="h-4 w-4 shrink-0 text-ink-500" strokeWidth={1.5} />
                        : <ChevronRight className="h-4 w-4 shrink-0 text-ink-500" strokeWidth={1.5} />)}
                    </span>
                    {c.description && (
                      <span
                        className={open
                          ? 'mt-1 block pl-8 text-xs leading-5 text-ink-400'
                          : 'mt-1 line-clamp-2 pl-8 text-xs leading-5 text-ink-400'}
                      >
                        {c.description}
                      </span>
                    )}
                    {c.concepts.length > 0 && (
                      <span className="mt-2 flex flex-wrap gap-1 pl-8">
                        {(open ? c.concepts : c.concepts.slice(0, 3)).map((k) => (
                          <span key={k} className="tag">{k}</span>
                        ))}
                      </span>
                    )}
                  </button>
                  {open && c.files.length > 0 && (
                    <div className="bg-ink-975 px-4 py-3 pl-12">
                      <div className="label">대표 파일 {num(c.files.length)}개</div>
                      <ul className="mt-1 font-mono text-2xs leading-5 text-ink-400">
                        {c.files.map((f) => (
                          <li key={f} className="truncate" title={f}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
            {shown.length === 0 && (
              <li className="px-4 py-3 text-xs text-ink-400">
                {items.length === 0 ? '커뮤니티가 없습니다' : '찾는 말과 맞는 커뮤니티가 없습니다'}
              </li>
            )}
          </ul>
        </>
      )}
    </aside>
  );
}
