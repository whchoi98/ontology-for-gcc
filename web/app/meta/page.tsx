'use client';

// Ontology meta, five tabs on one page:
//   스키마         the classes and their relationships as a graph, the class
//                  register by domain, and the fields of the class in view
//   클래스와 속성  every class with its property table
//   관계           every relationship type with the class pairs it joins
//   표준 코드      the Opinet code tables the loaders map raw values through
//   검증           node counts in Neptune against the range each class should hold
//
// Names, descriptions, domains and relationships of the 스키마 tab come from
// lib/ontology-meta.ts, so it renders without the API. Fields, code tables
// and counts are what /api/ontology/{schema,standards,validation} return;
// the schema is requested once for the three tabs that read it.

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, RefreshCw, Search as SearchIcon } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { DomainGlyph } from '@/components/DomainGlyph';
import { KpiStrip } from '@/components/KpiStrip';
import { SchemaGraph } from '@/components/SchemaGraph';
import { ClassTables, RelationTable } from '@/components/SchemaViews';
import { apiGet } from '@/lib/api-client';
import {
  CLASSES, DOMAINS, classBySlug, classMeta, classesIn, domainById, domainOf, relationsOf,
} from '@/lib/ontology-meta';
import { ontologySchema, type OntologySchema } from '@/lib/ontology-schema';
import { useLatestRequest } from '@/lib/use-latest-request';

// ── API shapes ──────────────────────────────────────────────────────────
// The schema document is typed in lib/ontology-schema.ts.

/** opinet_codes.yaml as JSON: scalars (`version`, `updated`) and one mapping
 *  per code group. `note` / `error` when the file could not be read. */
type StandardsResponse = Record<string, unknown>;

interface ValidationCheck {
  class: string;
  /** Negative when Neptune did not answer. */
  count?: number | null;
  expected_min?: number | null;
  expected_max?: number | null;
  ok?: boolean;
}
interface ValidationResponse { checks?: ValidationCheck[] }

// Module-level, so each loader is one function for the life of the page:
// useResource requests again when its loader changes.
const loadStandards = () => apiGet<StandardsResponse>('/ontology/standards');
const loadValidation = () => apiGet<ValidationResponse>('/ontology/validation');

// ── One GET, with its loading and failed states ─────────────────────────

interface Resource<T> {
  state: 'loading' | 'ready' | 'failed';
  /** Kept while a reload is in flight, so the tab does not blank. */
  data: T | null;
  error: string | null;
  reload: () => void;
}

function useResource<T>(load: () => Promise<T>): Resource<T> {
  const [res, setRes] = useState<Omit<Resource<T>, 'reload'>>({ state: 'loading', data: null, error: null });
  const begin = useLatestRequest();
  const reload = useCallback(() => {
    const isLatest = begin();
    setRes((cur) => ({ state: 'loading', data: cur.data, error: null }));
    load()
      .then((data) => { if (isLatest()) setRes({ state: 'ready', data, error: null }); })
      .catch((e) => {
        if (isLatest()) setRes({ state: 'failed', data: null, error: e instanceof Error ? e.message : String(e) });
      });
  }, [load, begin]);
  useEffect(() => { reload(); }, [reload]);
  return { ...res, reload };
}

function Loading({ what }: { what: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-ink-400">
      <span className="live-dot" aria-hidden />
      {what} 불러오는 중
    </p>
  );
}

function Failed({ what, error, onRetry }: { what: string; error: string | null; onRetry: () => void }) {
  return (
    <div role="alert" className="notice notice-bad flex items-center gap-3">
      <span className="min-w-0 flex-1">{what} 불러오지 못했습니다. {error}</span>
      <button type="button" onClick={onRetry} className="btn btn-secondary btn-sm shrink-0">다시 시도</button>
    </div>
  );
}

const count = (n: number) => n.toLocaleString('ko-KR');
const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

// ── 스키마 ──────────────────────────────────────────────────────────────

/** `str(annotation)` of a Pydantic field, without the Python wrapping:
 *  `<class 'str'>` is `str`, `typing.Optional[int]` is `int` (the row says
 *  whether the field is required). */
function fieldType(raw: string): string {
  return raw
    .replace(/<class '([^']+)'>/g, '$1')
    .replace(/\btyping\./g, '')
    .replace(/^Optional\[(.+)\]$/, '$1');
}

/** One relationship of the class in view: `TYPE` and the class at the other end. */
function RelationRow({ type, other, onPick }: { type: string; other: string; onPick: (slug: string) => void }) {
  const meta = classMeta(other);
  return (
    <li>
      <button
        type="button"
        onClick={() => { if (meta) onPick(meta.slug); }}
        className="-mx-2 flex h-8 w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 text-left transition-colors hover:bg-ink-800"
      >
        <span className="truncate font-mono text-2xs text-ink-400">{type}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-xs text-ink-100">
          <DomainGlyph domain={domainOf(other)} />
          {meta?.ko ?? other}
        </span>
      </button>
    </li>
  );
}

function SchemaTab({ schema }: { schema: Resource<OntologySchema> }) {
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);

  // A pick from the list below brings the panel (and the graph) back into view.
  const pickFromList = (slug: string) => {
    setSelected(slug);
    panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const f = filter.trim().toLowerCase();
  const visible = CLASSES.filter(
    (c) => !f || [c.ko, c.label, c.schema, c.desc].some((s) => s.toLowerCase().includes(f)),
  );

  const meta = classBySlug(selected);
  const relations = meta ? relationsOf(meta.schema) : null;
  const fields = meta ? schema.data?.classes?.find((c) => c.name === meta.schema)?.fields : undefined;

  return (
    <>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <SchemaGraph selected={selected} onSelect={setSelected} height={600} />

        {/* The class in view: what it is, what it connects to, what it holds. */}
        <aside ref={panelRef} className="card scroll-mt-20 overflow-y-auto p-4 xl:h-[600px]" aria-live="polite">
          {meta && relations ? (
            <>
              <div className="flex items-center gap-2 text-xs text-ink-400">
                <DomainGlyph domain={domainById(meta.domain)} />
                {domainById(meta.domain).ko}
              </div>
              <h2 className="mt-1 text-base font-medium text-ink-100">{meta.ko}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="tag">{meta.label}</span>
                {meta.schema !== meta.label && (
                  <span className="font-mono text-2xs text-ink-500">스키마 이름 {meta.schema}</span>
                )}
              </div>
              <p className="mt-3 text-xs leading-5 text-ink-400">{meta.desc}</p>

              {relations.out.length > 0 && (
                <div className="mt-4">
                  <div className="label mb-1">나가는 관계</div>
                  <ul>
                    {relations.out.map(([, type, target]) => (
                      <RelationRow key={`${type}-${target}`} type={type} other={target} onPick={setSelected} />
                    ))}
                  </ul>
                </div>
              )}
              {relations.in.length > 0 && (
                <div className="mt-4">
                  <div className="label mb-1">들어오는 관계</div>
                  <ul>
                    {relations.in.map(([source, type]) => (
                      <RelationRow key={`${source}-${type}`} type={type} other={source} onPick={setSelected} />
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-4">
                <div className="label mb-1">속성</div>
                {fields && fields.length > 0 && (
                  <ul>
                    {fields.map((fd) => (
                      <li key={fd.name} className="flex h-7 items-center gap-2 text-xs">
                        <span className="shrink-0 font-mono text-ink-100">{fd.name}</span>
                        {fd.required && <span className="shrink-0 text-2xs text-ink-400">필수</span>}
                        <span className="ml-auto min-w-0 truncate font-mono text-2xs text-ink-500" title={fieldType(fd.type)}>
                          {fieldType(fd.type)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {!fields && schema.state === 'loading' && <p className="text-xs text-ink-500">속성을 불러오는 중</p>}
                {!fields && schema.state === 'ready' && (
                  <p className="text-xs text-ink-500">API 스키마에 이 클래스의 속성이 없습니다</p>
                )}
                {schema.state === 'failed' && (
                  <Failed what="속성을" error={schema.error} onRetry={schema.reload} />
                )}
              </div>

              <Link href={`/objects/${meta.slug}`} className="btn btn-secondary btn-sm mt-4 w-full">
                {meta.ko} 객체 탐색
                <ArrowRight strokeWidth={1.5} />
              </Link>
            </>
          ) : (
            <>
              <h2 className="text-sm font-medium text-ink-100">클래스를 선택하세요</h2>
              <p className="mt-2 text-xs leading-5 text-ink-400">
                그래프나 아래 목록에서 클래스를 누르면 설명, 관계, 속성을 표시합니다.
                색과 모양은 도메인을 나타내고, 화살표는 관계의 방향입니다.
              </p>
              <div className="mt-4">
                {schema.state === 'loading' && !schema.data && <p className="text-xs text-ink-500">스키마를 불러오는 중</p>}
                {schema.state === 'failed' && (
                  <Failed what="스키마를" error={schema.error} onRetry={schema.reload} />
                )}
                {schema.data && (
                  <dl className="space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <dt className="text-ink-400">클래스</dt>
                      <dd className="font-mono text-ink-100">
                        {isCount(schema.data.class_count) ? count(schema.data.class_count) : '—'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between">
                      <dt className="text-ink-400">클래스 간 관계</dt>
                      <dd className="font-mono text-ink-100">
                        {isCount(schema.data.relation_count) ? count(schema.data.relation_count) : '—'}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            </>
          )}
        </aside>
      </div>

      <div className="mt-8 flex items-center gap-4">
        <h2 className="label">클래스 목록</h2>
        <div className="relative ml-auto w-full max-w-xs">
          <SearchIcon
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-500"
            strokeWidth={1.5}
          />
          <input
            className="field pl-9"
            placeholder="클래스 이름 또는 설명"
            aria-label="클래스 필터"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>

      {visible.length === 0 && <p className="mt-4 text-sm text-ink-500">일치하는 클래스가 없습니다</p>}

      {DOMAINS.map((d) => {
        const items = classesIn(d.id).filter((c) => visible.includes(c));
        if (items.length === 0) return null;
        return (
          <section key={d.id} className="mt-4">
            <div className="flex h-8 items-center gap-2 text-xs text-ink-400">
              <DomainGlyph domain={d} />
              {d.ko}
            </div>
            <ul className="card divide-y divide-ink-700 overflow-hidden">
              {items.map((c) => {
                const on = selected === c.slug;
                return (
                  <li key={c.slug}>
                    <button
                      type="button"
                      onClick={() => pickFromList(c.slug)}
                      aria-pressed={on}
                      className={[
                        'flex h-10 w-full items-center gap-4 px-4 text-left transition-colors',
                        on ? 'bg-ink-800' : 'hover:bg-ink-800/60',
                      ].join(' ')}
                    >
                      <span className="w-28 shrink-0 truncate text-sm text-ink-100">{c.ko}</span>
                      <span className="w-40 shrink-0 truncate font-mono text-2xs text-ink-400">{c.label}</span>
                      <span className="min-w-0 flex-1 truncate text-xs text-ink-400" title={c.desc}>{c.desc}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}

// ── 표준 코드 ───────────────────────────────────────────────────────────

/** Korean names for the code groups and columns of opinet_codes.yaml. A
 *  group or column that is not listed keeps its key. */
const GROUP_TITLE: Record<string, string> = {
  gass_trdm: '주유소 상표',
  chgs_trdm: 'LPG 충전소 상표',
  sale_sts: '영업 상태',
  sido: '시도',
  fuel_grade: '유종',
  self: '셀프 주유소 여부',
  yn_facility: '부대시설 여부',
};
const COLUMN_TITLE: Record<string, string> = {
  brand: '상표 코드',
  label_kr: '이름',
  kr_alias: '다른 이름',
  sido_nm: '시도',
  sido_kostat: 'KOSTAT 코드',
  grade: '그래프의 유종 값',
  octane_ron: '옥탄가',
};
/** Columns whose value is itself a standard code. */
const CODE_COLUMNS = new Set(['brand', 'sido_kostat']);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function CodeValue({ column, value }: { column?: string; value: unknown }) {
  if (value == null || value === '') return <>—</>;
  if (typeof value === 'boolean') return <>{value ? '예' : '아니오'}</>;
  if (Array.isArray(value)) return <>{value.length ? value.map(String).join(', ') : '—'}</>;
  if (typeof value === 'object') return <span className="font-mono text-xs">{JSON.stringify(value)}</span>;
  if (column && CODE_COLUMNS.has(column)) return <span className="id-tag">{String(value)}</span>;
  return <>{String(value)}</>;
}

function CodeTable({ group, rows }: { group: string; rows: Record<string, unknown> }) {
  const entries = Object.entries(rows);
  // A JSON object hands back its integer-like keys first ("10" and "99"
  // ahead of "01"), not in the order of the file. Numeric codes go back into
  // ascending order; any other group keeps the order it came in.
  if (entries.every(([code]) => /^\d+$/.test(code))) entries.sort(([a], [b]) => a.localeCompare(b));
  // Columns: the keys the rows carry, in first-seen order; none when a code
  // maps straight to a value.
  const columns: string[] = [];
  for (const [, row] of entries) {
    if (!isRecord(row)) continue;
    for (const key of Object.keys(row)) if (!columns.includes(key)) columns.push(key);
  }
  return (
    <section className="card overflow-hidden">
      <div className="flex h-10 items-center gap-2 border-b border-ink-700 px-3">
        <h2 className="text-sm font-medium text-ink-100">{GROUP_TITLE[group] ?? group}</h2>
        <span className="font-mono text-2xs text-ink-500">{group}</span>
        <span className="tag ml-auto">{count(entries.length)}개</span>
      </div>
      <div className="overflow-x-auto">
        <table className="table-plain">
          <thead>
            <tr>
              <th>코드</th>
              {columns.length > 0
                ? columns.map((c) => <th key={c}>{COLUMN_TITLE[c] ?? c}</th>)
                : <th>값</th>}
            </tr>
          </thead>
          <tbody>
            {entries.map(([code, row]) => (
              <tr key={code}>
                <td><span className="id-tag">{code}</span></td>
                {columns.length > 0
                  ? columns.map((c) => (
                      <td key={c}><CodeValue column={c} value={isRecord(row) ? row[c] : undefined} /></td>
                    ))
                  : <td className="font-mono text-xs"><CodeValue value={row} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StandardsTab({ standards }: { standards: Resource<StandardsResponse> }) {
  if (standards.state === 'failed') {
    return <Failed what="표준 코드를" error={standards.error} onRetry={standards.reload} />;
  }
  if (!standards.data) return <Loading what="표준 코드를" />;

  const data = standards.data;
  const groups = Object.entries(data).filter((entry): entry is [string, Record<string, unknown>] => isRecord(entry[1]));
  // The API answers 200 with `error` or `note` when it could not read the file.
  const problem = typeof data.error === 'string' ? data.error : typeof data.note === 'string' ? data.note : null;
  const stamp = [
    data.version != null ? `버전 ${String(data.version)}` : '',
    data.updated != null ? `갱신 ${String(data.updated)}` : '',
  ].filter(Boolean).join(', ');

  return (
    <>
      <p className="max-w-3xl text-sm leading-6 text-ink-400">
        적재할 때 원천 데이터의 코드를 그래프의 값으로 바꾸는 Opinet 코드 표입니다.
        시도는 KOSTAT 행정구역 코드와 함께 적혀 있습니다.
      </p>
      {stamp && <p className="mt-2 font-mono text-2xs text-ink-500">{stamp}</p>}
      {problem && <p className="notice notice-warn mt-4">표준 코드 파일을 읽지 못했습니다. {problem}</p>}
      {groups.length === 0 && !problem && <p className="notice mt-4">표준 코드 표가 없습니다</p>}
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-2">
        {groups.map(([group, rows]) => <CodeTable key={group} group={group} rows={rows} />)}
      </div>
    </>
  );
}

// ── 검증 ────────────────────────────────────────────────────────────────

/** Where a class stands against its expected range. The colour is the state. */
function verdict(c: ValidationCheck): { badge: string; text: string; kind: 'ok' | 'bad' | 'unknown' } {
  if (!isCount(c.count)) return { badge: 'badge badge-warn', text: '확인 못 함', kind: 'unknown' };
  if (c.ok) return { badge: 'badge badge-ok', text: '범위 안', kind: 'ok' };
  if (isCount(c.expected_min) && c.count < c.expected_min) return { badge: 'badge badge-bad', text: '기대보다 적음', kind: 'bad' };
  if (isCount(c.expected_max) && c.count > c.expected_max) return { badge: 'badge badge-bad', text: '기대보다 많음', kind: 'bad' };
  return { badge: 'badge badge-bad', text: '범위 밖', kind: 'bad' };
}

const cell = (n: unknown) => (isCount(n) ? count(n) : '—');

function ValidationTab({ validation }: { validation: Resource<ValidationResponse> }) {
  if (validation.state === 'failed') {
    return <Failed what="검증 결과를" error={validation.error} onRetry={validation.reload} />;
  }
  if (!validation.data) return <Loading what="검증 결과를" />;

  const rows = (validation.data.checks ?? []).map((c) => ({ check: c, ...verdict(c) }));
  const tally = (kind: 'ok' | 'bad' | 'unknown') => rows.filter((r) => r.kind === kind).length;
  const unknown = tally('unknown');
  const checking = validation.state === 'loading';

  return (
    <>
      <div className="flex flex-wrap items-start gap-4">
        <p className="min-w-0 max-w-3xl flex-1 text-sm leading-6 text-ink-400">
          Neptune에 적재된 노드 수를 클래스별 기대 범위와 비교합니다.
          범위는 최소와 최대를 포함합니다.
        </p>
        <button type="button" onClick={validation.reload} disabled={checking} className="btn btn-secondary btn-sm shrink-0">
          <RefreshCw strokeWidth={1.5} />
          {checking ? '확인하는 중' : '다시 확인'}
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="notice mt-4">검증 항목이 없습니다</p>
      ) : (
        <>
          <div className="mt-4">
            <KpiStrip
              kpis={[
                { label: '검사한 클래스', value: `${count(rows.length)}개` },
                { label: '범위 안', value: `${count(tally('ok'))}개` },
                { label: '범위 밖', value: `${count(tally('bad'))}개` },
                { label: '확인 못 함', value: `${count(unknown)}개` },
              ]}
            />
          </div>
          {unknown > 0 && (
            <p className="notice notice-warn mt-4">
              Neptune이 응답하지 않아 {count(unknown)}개 클래스의 노드 수를 확인하지 못했습니다
            </p>
          )}
          <div className="card mt-4 overflow-x-auto">
            <table className="table-plain">
              <thead>
                <tr>
                  <th>클래스</th>
                  <th className="text-right">실제 노드 수</th>
                  <th className="text-right">기대 최소</th>
                  <th className="text-right">기대 최대</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ check: c, badge, text }) => (
                  <tr key={c.class}>
                    <td>
                      <span className="flex items-center gap-2">
                        <DomainGlyph domain={domainOf(c.class)} />
                        {classMeta(c.class)?.ko ?? c.class}
                        <span className="font-mono text-2xs text-ink-500">{c.class}</span>
                      </span>
                    </td>
                    <td className="text-right font-mono text-xs">{cell(c.count)}</td>
                    <td className="text-right font-mono text-xs text-ink-400">{cell(c.expected_min)}</td>
                    <td className="text-right font-mono text-xs text-ink-400">{cell(c.expected_max)}</td>
                    <td><span className={badge}>{text}</span></td>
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

// ── Page ────────────────────────────────────────────────────────────────

type Tab = 'schema' | 'classes' | 'relations' | 'standards' | 'validation';

const TABS: { id: Tab; label: string }[] = [
  { id: 'schema', label: '스키마' },
  { id: 'classes', label: '클래스와 속성' },
  { id: 'relations', label: '관계' },
  { id: 'standards', label: '표준 코드' },
  { id: 'validation', label: '검증' },
];

export default function MetaPage() {
  const [tab, setTab] = useState<Tab>('schema');
  const schema = useResource(ontologySchema);
  const standards = useResource(loadStandards);
  const validation = useResource(loadValidation);
  // 클래스와 속성, 관계: all of their content is the schema document.
  const fromSchema = tab === 'classes' || tab === 'relations';

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader title="스키마와 표준 코드" meta="Pydantic 스키마 · Opinet 표준 코드 · Neptune 노드 수 검증" />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="온톨로지 메타">
          {TABS.map((t) => {
            const on = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`meta-tab-${t.id}`}
                aria-selected={on}
                aria-controls={`meta-panel-${t.id}`}
                onClick={() => setTab(t.id)}
                className={[
                  'flex h-8 items-center rounded-md border px-3 text-sm transition-colors',
                  on
                    ? 'border-ink-600 bg-ink-800 text-ink-100 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]'
                    : 'border-transparent text-ink-400 hover:bg-ink-800 hover:text-ink-100',
                ].join(' ')}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div role="tabpanel" id={`meta-panel-${tab}`} aria-labelledby={`meta-tab-${tab}`} className="mt-6">
          {tab === 'schema' && <SchemaTab schema={schema} />}
          {fromSchema && schema.state === 'failed' && (
            <Failed what="스키마를" error={schema.error} onRetry={schema.reload} />
          )}
          {fromSchema && !schema.data && schema.state === 'loading' && <Loading what="스키마를" />}
          {tab === 'classes' && schema.data && <ClassTables schema={schema.data} />}
          {tab === 'relations' && schema.data && <RelationTable schema={schema.data} />}
          {tab === 'standards' && <StandardsTab standards={standards} />}
          {tab === 'validation' && <ValidationTab validation={validation} />}
        </div>
      </div>
    </div>
  );
}
