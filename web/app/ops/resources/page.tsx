'use client';

// AWS resources behind the demo: ECS, Neptune, OpenSearch Serverless,
// CloudFront, S3, Cognito, Bedrock. One GET /api/ops/resources per load; the
// API asks AWS on every call. A probe that failed comes back as null and is
// shown as —. The Bedrock group is the API's configuration (model ids,
// guardrail id), shown as data.

import { useCallback, useEffect, useState } from 'react';
import {
  Cloud, Cpu, Database, HardDrive, Lock, RefreshCw, Search, Server, type LucideIcon,
} from 'lucide-react';

import { KpiStrip } from '@/components/KpiStrip';
import { PageHeader } from '@/components/PageHeader';
import { apiGet } from '@/lib/api-client';
import { useLatestRequest } from '@/lib/use-latest-request';

type Nullable<T> = T | null | undefined;

type EcsService = {
  name?: Nullable<string>;
  desired?: Nullable<number>;
  running?: Nullable<number>;
  rollout_state?: Nullable<string>;
  task_definition?: Nullable<string>;
  updated_at?: Nullable<string>;
};

type Bucket = {
  role?: Nullable<string>;
  name?: Nullable<string>;
  size_gb?: Nullable<number>;
  objects?: Nullable<number>;
};

// GET /api/ops/resources (api/routers/ops_resources.py).
type Resources = {
  compute?: { service?: Nullable<string>; kind?: Nullable<string>; cluster?: Nullable<string>; services?: Nullable<EcsService[]> };
  database?: {
    service?: Nullable<string>; kind?: Nullable<string>; status?: Nullable<string>;
    engine?: Nullable<string>; engine_version?: Nullable<string>; endpoint?: Nullable<string>;
    instance_class?: Nullable<string>; free_memory_gb?: Nullable<number>; iam_auth?: Nullable<boolean>;
  };
  search?: {
    service?: Nullable<string>; kind?: Nullable<string>; status?: Nullable<string>;
    collection?: Nullable<string>; collection_id?: Nullable<string>; collection_type?: Nullable<string>;
    index?: Nullable<string>; doc_count?: Nullable<number>;
  };
  edge?: {
    service?: Nullable<string>; kind?: Nullable<string>; status?: Nullable<string>;
    domain_name?: Nullable<string>; aliases?: Nullable<string[]>; enabled?: Nullable<boolean>;
    price_class?: Nullable<string>;
  };
  storage?: { service?: Nullable<string>; kind?: Nullable<string>; buckets?: Nullable<Bucket[]> };
  auth?: {
    service?: Nullable<string>; kind?: Nullable<string>;
    pool_id?: Nullable<string>; pool_name?: Nullable<string>; user_count?: Nullable<number>;
  };
  ai?: {
    service?: Nullable<string>; kind?: Nullable<string>;
    chat_model?: Nullable<string>; chat_effort?: Nullable<string>;
    embed_model?: Nullable<string>; guardrail_id?: Nullable<string>;
  };
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const num = (v: unknown) => (isNum(v) ? v.toLocaleString('ko-KR') : '—');

/** HH:MM:SS, local time. Written out so every browser shows the same form. */
function clock(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

// AWS status words, lower-cased with separators removed.
const STATUS_OK = new Set(['available', 'active', 'completed', 'deployed']);
const STATUS_CHANGING = new Set([
  'inprogress', 'creating', 'modifying', 'updating', 'upgrading', 'backingup',
  'maintenance', 'storageoptimization', 'starting', 'stopping', 'rebooting', 'deleting',
]);

/** The status as AWS words it. Colour only for states this page can name;
 *  an unfamiliar word stays neutral. */
function Status({ value }: { value: Nullable<string> }) {
  if (!value) return <Missing />;
  const key = value.toLowerCase().replace(/[^a-z]/g, '');
  const tone = STATUS_OK.has(key) ? 'badge badge-ok'
    : key.includes('fail') || key === 'stopped' ? 'badge badge-bad'
    : STATUS_CHANGING.has(key) ? 'badge badge-warn'
    : 'badge';
  return <span className={tone}>{value}</span>;
}

function Missing() {
  return <span className="text-ink-500">—</span>;
}

/** A name, an id or an endpoint as the API sent it. */
function Mono({ value }: { value: Nullable<string> }) {
  return value ? <span className="font-mono text-xs">{value}</span> : <Missing />;
}

function OnOff({ value }: { value: Nullable<boolean> }) {
  if (typeof value !== 'boolean') return <Missing />;
  return <>{value ? '켜짐' : '꺼짐'}</>;
}

function Group({
  icon: Icon, service, kind, children,
}: {
  icon: LucideIcon;
  service: string;
  kind: Nullable<string>;
  children: React.ReactNode;
}) {
  return (
    <section className="card overflow-hidden">
      <div className="flex h-12 items-center gap-2 border-b border-ink-700 px-4">
        <Icon className="h-4 w-4 shrink-0 text-ink-400" strokeWidth={1.5} />
        <h2 className="min-w-0 truncate text-sm font-medium text-ink-100">{service}</h2>
        {kind && <span className="tag ml-auto">{kind}</span>}
      </div>
      {children}
    </section>
  );
}

/** Heading of a group shown as a table (one row per service or bucket). */
function TableHead({ icon: Icon, service, note }: { icon: LucideIcon; service: string; note?: Nullable<string> }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <Icon className="h-4 w-4 shrink-0 text-ink-400" strokeWidth={1.5} />
      <h2 className="text-sm font-medium text-ink-100">{service}</h2>
      {note && <span className="tag">{note}</span>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <dt className="w-28 shrink-0 text-xs leading-5 text-ink-500">{label}</dt>
      <dd className="min-w-0 flex-1 break-all text-sm leading-5 text-ink-100">{children}</dd>
    </div>
  );
}

export default function ResourcesPage() {
  const begin = useLatestRequest();
  const [data, setData] = useState<Resources | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const isLatest = begin();
    setLoading(true);
    setError(null);
    try {
      const res = await apiGet<Resources>('/ops/resources');
      if (!isLatest()) return;
      setData(res ?? {});
      setLoadedAt(clock(new Date()));
    } catch (e) {
      if (!isLatest()) return;
      // api-client puts the HTTP status in the message it throws.
      const status = e instanceof Error ? /\((\d{3})\)/.exec(e.message)?.[1] : undefined;
      setError(`자원 상태를 불러오지 못했습니다${status ? ` (HTTP ${status})` : ''}`);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [begin]);

  useEffect(() => { void load(); }, [load]);

  const services = Array.isArray(data?.compute?.services) ? data?.compute?.services ?? [] : [];
  const buckets = Array.isArray(data?.storage?.buckets) ? data?.storage?.buckets ?? [] : [];
  const running = services.reduce((sum, s) => sum + (isNum(s.running) ? s.running : 0), 0);
  const desired = services.reduce((sum, s) => sum + (isNum(s.desired) ? s.desired : 0), 0);
  const aliases = Array.isArray(data?.edge?.aliases) ? data?.edge?.aliases ?? [] : [];

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="인프라 자원 상태"
        meta="ECS, Neptune, OpenSearch Serverless, CloudFront, S3, Cognito, Bedrock"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <p className="max-w-3xl text-sm leading-6 text-ink-400">
          이 데모가 쓰는 AWS 자원의 상태를 API가 조회해 온 값입니다. 조회하지 못한 항목은 —로 표시합니다.
          Bedrock 항목은 API에 설정된 값입니다.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw strokeWidth={1.5} />
            새로고침
          </button>
          {/* A reload keeps the last result on screen, so it says it is running here. */}
          {loading && loadedAt ? (
            <span className="ml-auto flex items-center gap-2 text-xs text-ink-400" role="status">
              <span className="live-dot" />
              다시 조회하는 중
            </span>
          ) : (
            loadedAt && <span className="ml-auto font-mono text-2xs text-ink-500">조회 {loadedAt}</span>
          )}
        </div>

        {error && <p className="notice notice-bad mt-4" role="alert">{error}</p>}
        {!data && loading && (
          <p className="mt-4 flex items-center gap-2 text-xs text-ink-400" role="status">
            <span className="live-dot" />
            AWS에 자원 상태를 조회하는 중
          </p>
        )}

        {data && (
          <>
            <div className="mt-6">
              <KpiStrip
                kpis={[
                  {
                    label: '실행 중인 ECS 태스크',
                    value: services.length > 0 ? `${num(running)} / ${num(desired)}` : '—',
                    delta: services.length > 0 ? `서비스 ${num(services.length)}개의 실행 수와 목표 수` : undefined,
                  },
                  {
                    label: 'Neptune 여유 메모리',
                    value: isNum(data.database?.free_memory_gb) ? `${num(data.database?.free_memory_gb)} GB` : '—',
                    delta: data.database?.instance_class ?? undefined,
                  },
                  {
                    label: '검색 색인 문서',
                    value: isNum(data.search?.doc_count) ? `${num(data.search?.doc_count)}건` : '—',
                    delta: data.search?.index ?? undefined,
                  },
                  {
                    label: 'Cognito 사용자',
                    value: isNum(data.auth?.user_count) ? `${num(data.auth?.user_count)}명` : '—',
                    delta: data.auth?.pool_name ?? undefined,
                  },
                ]}
              />
            </div>

            {/* Compute: one row per ECS service. */}
            <section className="mt-6">
              <TableHead icon={Server} service={data.compute?.service ?? 'ECS'} note={data.compute?.cluster} />
              {services.length === 0 ? (
                <p className="notice">ECS 서비스 상태를 조회하지 못했습니다</p>
              ) : (
                <div className="card overflow-x-auto">
                  <table className="table-plain">
                    <thead>
                      <tr>
                        <th>서비스</th>
                        <th className="text-right">실행 태스크</th>
                        <th className="text-right">목표 태스크</th>
                        <th>배포 상태</th>
                        <th className="text-right">태스크 정의 리비전</th>
                        <th>마지막 배포</th>
                      </tr>
                    </thead>
                    <tbody>
                      {services.map((s, i) => (
                        <tr key={s.name ?? i}>
                          <td><Mono value={s.name} /></td>
                          <td className="text-right font-mono text-xs">{num(s.running)}</td>
                          <td className="text-right font-mono text-xs">{num(s.desired)}</td>
                          <td><Status value={s.rollout_state} /></td>
                          <td className="text-right font-mono text-xs">{s.task_definition || '—'}</td>
                          <td className="whitespace-nowrap font-mono text-xs text-ink-400">{s.updated_at || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Group icon={Database} service={data.database?.service ?? 'Neptune'} kind={data.database?.kind}>
                <dl className="px-4 py-2">
                  <Field label="상태"><Status value={data.database?.status} /></Field>
                  <Field label="엔진">
                    <Mono value={[data.database?.engine, data.database?.engine_version].filter(Boolean).join(' ')} />
                  </Field>
                  <Field label="인스턴스"><Mono value={data.database?.instance_class} /></Field>
                  <Field label="여유 메모리">
                    {isNum(data.database?.free_memory_gb) ? `${num(data.database?.free_memory_gb)} GB` : <Missing />}
                  </Field>
                  <Field label="IAM 인증"><OnOff value={data.database?.iam_auth} /></Field>
                  <Field label="엔드포인트"><Mono value={data.database?.endpoint} /></Field>
                </dl>
              </Group>

              <Group icon={Search} service={data.search?.service ?? 'OpenSearch Serverless'} kind={data.search?.kind}>
                <dl className="px-4 py-2">
                  <Field label="상태"><Status value={data.search?.status} /></Field>
                  <Field label="컬렉션"><Mono value={data.search?.collection} /></Field>
                  <Field label="컬렉션 ID">
                    <Mono value={data.search?.collection_id} />
                  </Field>
                  <Field label="유형">
                    {data.search?.collection_type ? <span className="tag">{data.search.collection_type}</span> : <Missing />}
                  </Field>
                  <Field label="인덱스"><Mono value={data.search?.index} /></Field>
                  <Field label="문서 수">
                    {isNum(data.search?.doc_count) ? `${num(data.search?.doc_count)}건` : <Missing />}
                  </Field>
                </dl>
              </Group>

              <Group icon={Cloud} service={data.edge?.service ?? 'CloudFront'} kind={data.edge?.kind}>
                <dl className="px-4 py-2">
                  <Field label="상태"><Status value={data.edge?.status} /></Field>
                  <Field label="배포 도메인"><Mono value={data.edge?.domain_name} /></Field>
                  <Field label="연결된 도메인">
                    {aliases.length > 0 ? (
                      <span className="flex flex-col gap-1">
                        {aliases.map((a) => <Mono key={a} value={a} />)}
                      </span>
                    ) : <Missing />}
                  </Field>
                  <Field label="사용 여부"><OnOff value={data.edge?.enabled} /></Field>
                  <Field label="가격 등급"><Mono value={data.edge?.price_class} /></Field>
                </dl>
              </Group>

              <Group icon={Lock} service={data.auth?.service ?? 'Cognito'} kind={data.auth?.kind}>
                <dl className="px-4 py-2">
                  <Field label="사용자 풀"><Mono value={data.auth?.pool_name} /></Field>
                  <Field label="풀 ID">
                    <Mono value={data.auth?.pool_id} />
                  </Field>
                  <Field label="사용자 수">
                    {isNum(data.auth?.user_count) ? `${num(data.auth?.user_count)}명` : <Missing />}
                  </Field>
                </dl>
              </Group>

              <Group icon={Cpu} service={data.ai?.service ?? 'Bedrock'} kind={data.ai?.kind}>
                <dl className="px-4 py-2">
                  <Field label="챗 모델 ID"><Mono value={data.ai?.chat_model} /></Field>
                  {data.ai?.chat_effort != null && (
                    <Field label="추론 강도"><Mono value={data.ai.chat_effort} /></Field>
                  )}
                  <Field label="임베딩 모델 ID"><Mono value={data.ai?.embed_model} /></Field>
                  <Field label="가드레일 ID">
                    <Mono value={data.ai?.guardrail_id} />
                  </Field>
                </dl>
              </Group>
            </div>

            {/* Storage: one row per bucket. */}
            <section className="mt-6">
              <TableHead icon={HardDrive} service={data.storage?.service ?? 'S3'} />
              {buckets.length === 0 ? (
                <p className="notice">S3 버킷 상태를 조회하지 못했습니다</p>
              ) : (
                <div className="card overflow-x-auto">
                  <table className="table-plain">
                    <thead>
                      <tr>
                        <th>용도</th>
                        <th>버킷</th>
                        <th className="text-right">크기 (GB)</th>
                        <th className="text-right">객체 수</th>
                      </tr>
                    </thead>
                    <tbody>
                      {buckets.map((b, i) => (
                        <tr key={b.name ?? i}>
                          <td>{b.role ? <span className="tag">{b.role}</span> : <Missing />}</td>
                          <td><Mono value={b.name} /></td>
                          <td className="text-right font-mono text-xs">{num(b.size_gb)}</td>
                          <td className="text-right font-mono text-xs">{num(b.objects)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
