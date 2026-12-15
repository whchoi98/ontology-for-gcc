'use client';

// /ops/resources: the AWS resources the demo runs on. One GET
// /api/ops/resources per load; the API reads each resource once and keeps the
// answer for `cache_ttl_s`. Every group answers on its own: a group the API
// could not read shows why (permission, setting, timeout) in place of its
// figures, never a zero. The Bedrock group is the API's configuration, not a
// read. No ARN, endpoint or account id is in the response.

import Link from 'next/link';
import {
  Cloud, Cpu, Database, HardDrive, KeyRound, Search, Server, type LucideIcon,
} from 'lucide-react';

import { KpiStrip } from '@/components/KpiStrip';
import {
  Lead, LoadingLine, REASON, ReasonNotice, StateBadge, Toolbar,
  fmtLocal, isNum, num, useLoad,
} from '@/components/OpsParts';
import { PageHeader } from '@/components/PageHeader';
import { opsResources, type InfraStatus, type ProbeError } from '@/lib/api-client';

// What each bucket is for. The API names a bucket by this role: the bucket
// name carries the account id and stays in the API.
const BUCKET_ROLE: Record<string, string> = {
  'raw-docs': '원본 문서',
  'uploads': '업로드',
  'synthetic-data': '적재용 NDJSON과 기상청 응답',
};

function Missing() {
  return <span className="text-ink-500">—</span>;
}

/** A name or a setting as the API sent it. */
function Mono({ value }: { value?: string | null }) {
  return value ? <span className="font-mono text-xs">{value}</span> : <Missing />;
}

function OnOff({ value }: { value?: boolean | null }) {
  if (typeof value !== 'boolean') return <Missing />;
  return <>{value ? '켜짐' : '꺼짐'}</>;
}

/** A figure with a reason of its own: the group answered, this read did not. */
function Figure({ value, unit, reason }: { value?: number | null; unit: string; reason?: ProbeError | null }) {
  if (isNum(value)) return <span className="font-mono text-xs">{num(value)}{unit}</span>;
  if (reason) return <span className="text-xs text-warn">{REASON[reason].short}</span>;
  return <Missing />;
}

/** A setting that is either there or not. */
function Configured({ on, yes = '설정됨', no = REASON.not_configured.short }: { on: boolean; yes?: string; no?: string }) {
  return on ? <>{yes}</> : <span className="text-ink-400">{no}</span>;
}

function GroupHead({ icon: Icon, title, note }: { icon: LucideIcon; title: string; note?: string | null }) {
  return (
    <div className="flex h-12 items-center gap-2 border-b border-ink-700 px-4">
      <Icon className="h-4 w-4 shrink-0 text-ink-400" strokeWidth={1.5} />
      <h2 className="min-w-0 truncate text-sm font-medium text-ink-100">{title}</h2>
      {note && <span className="ml-auto min-w-0 truncate font-mono text-2xs text-ink-500">{note}</span>}
    </div>
  );
}

/** One resource as a card. A group that was not read shows the reason alone. */
function Group({
  icon, title, note, reason, children,
}: {
  icon: LucideIcon;
  title: string;
  note?: string | null;
  reason?: ProbeError | null;
  children: React.ReactNode;
}) {
  return (
    <section className="card overflow-hidden">
      <GroupHead icon={icon} title={title} note={note} />
      {reason ? (
        <div className="p-4"><ReasonNotice reason={reason} /></div>
      ) : (
        <dl className="divide-y divide-ink-800 px-4 py-1">{children}</dl>
      )}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-2">
      <dt className="w-28 shrink-0 text-xs leading-5 text-ink-500">{label}</dt>
      <dd className="min-w-0 flex-1 break-words text-sm leading-5 text-ink-100">{children}</dd>
    </div>
  );
}

/** Running and desired tasks of every service, only when each one answered. */
function taskTotals(status: InfraStatus): string {
  const { services, error } = status.compute;
  if (error) return REASON[error].short;
  if (services.length === 0 || !services.every((s) => isNum(s.running) && isNum(s.desired))) return '—';
  const running = services.reduce((sum, s) => sum + (s.running ?? 0), 0);
  const desired = services.reduce((sum, s) => sum + (s.desired ?? 0), 0);
  return `${num(running)} / ${num(desired)}`;
}

function docCount(status: InfraStatus): string {
  const { doc_count, doc_count_error, error } = status.search;
  if (isNum(doc_count)) return `${num(doc_count)}건`;
  const reason = error ?? doc_count_error;
  return reason ? REASON[reason].short : '—';
}

export default function ResourcesPage() {
  const { data, error, loading, loadedAt, reload } = useLoad(opsResources, '자원 상태를');

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="인프라 자원 상태"
        meta="ECS, Neptune, OpenSearch Serverless, CloudFront, Cognito, S3, Bedrock 설정"
      />

      <div className="mx-auto w-full max-w-7xl flex-1 px-6 pt-6 pb-20">
        <Lead>
          이 데모가 쓰는 AWS 자원의 상태를 API가 자원마다 한 번씩 조회한 값입니다. 조회하지 못한 묶음은
          숫자 대신 사유(권한 없음, 설정 없음, 응답 없음)를 표시합니다. Bedrock 항목은 API에 설정된 값입니다.
          구성과 요청의 흐름은{' '}
          <Link href="/ops/architecture" className="text-accent-300 transition-colors hover:text-accent-200">
            아키텍처와 동작 방식
          </Link>
          에서 봅니다.
        </Lead>

        <Toolbar loading={loading} loadedAt={loadedAt} onReload={() => void reload()}>
          {data && (
            <span className="text-xs text-ink-500">
              AWS 조회 시각 <span className="font-mono text-2xs">{fmtLocal(data.checked_at)}</span>, 같은 결과를{' '}
              {num(data.cache_ttl_s)}초 동안 돌려줍니다
            </span>
          )}
        </Toolbar>

        {error && <p className="notice notice-bad mt-4" role="alert">{error}</p>}
        {!data && loading && <LoadingLine text="AWS에 자원 상태를 조회하는 중" />}

        {data && (
          <>
            <div className="mt-6">
              <KpiStrip
                kpis={[
                  {
                    label: '실행 중인 ECS 태스크',
                    value: taskTotals(data),
                    delta: data.compute.error ? undefined : `서비스 ${num(data.compute.services.length)}개의 실행 수와 목표 수`,
                  },
                  {
                    label: 'Neptune 상태',
                    value: data.graph.error ? REASON[data.graph.error].short : data.graph.status ?? '—',
                    delta: data.graph.instance_class ?? undefined,
                  },
                  {
                    label: '검색 인덱스 문서',
                    value: docCount(data),
                    delta: data.search.index ?? undefined,
                  },
                  {
                    label: '인증 방식',
                    value: data.auth.mode === 'demo_public' ? '공개 데모 모드' : 'Cognito',
                    delta: data.auth.mode === 'demo_public' ? 'API가 토큰을 확인하지 않음' : data.auth.pool_name ?? undefined,
                  },
                ]}
              />
            </div>

            {/* Compute: one row per ECS service. */}
            <section className="card mt-6 overflow-hidden">
              <GroupHead icon={Server} title="ECS Fargate" note={data.compute.cluster} />
              {data.compute.error ? (
                <div className="p-4"><ReasonNotice reason={data.compute.error} /></div>
              ) : data.compute.services.length === 0 ? (
                <p className="p-4 text-sm text-ink-400">API가 돌려준 서비스가 없습니다</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table-plain">
                    <thead>
                      <tr>
                        <th>서비스</th>
                        <th>상태</th>
                        <th className="text-right">실행</th>
                        <th className="text-right">목표</th>
                        <th className="text-right">대기</th>
                        <th>배포 상태</th>
                        <th>태스크 정의</th>
                        <th>마지막 배포</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.compute.services.map((s) => (
                        <tr key={s.name}>
                          <td><Mono value={s.name} /></td>
                          <td><StateBadge state={s.status} steady={['ACTIVE']} /></td>
                          <td className="text-right font-mono text-xs">{num(s.running)}</td>
                          <td className="text-right font-mono text-xs">{num(s.desired)}</td>
                          <td className="text-right font-mono text-xs">{num(s.pending)}</td>
                          <td><StateBadge state={s.rollout_state} steady={['COMPLETED']} /></td>
                          <td><Mono value={s.task_definition} /></td>
                          <td className="whitespace-nowrap font-mono text-xs text-ink-400">
                            {s.deployed_at ? fmtLocal(s.deployed_at) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Group icon={Database} title="Neptune" note={data.graph.identifier} reason={data.graph.error}>
                <Field label="상태"><StateBadge state={data.graph.status} steady={['available']} /></Field>
                <Field label="엔진">
                  <Mono value={[data.graph.engine, data.graph.engine_version].filter(Boolean).join(' ')} />
                </Field>
                <Field label="IAM 인증"><OnOff value={data.graph.iam_auth} /></Field>
                <Field label="저장소 암호화"><OnOff value={data.graph.encrypted} /></Field>
                <Field label="인스턴스">
                  {data.graph.instance_error ? (
                    <span className="text-xs text-warn">{REASON[data.graph.instance_error].short}</span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-2">
                      <Mono value={data.graph.instance_class} />
                      <StateBadge state={data.graph.instance_status} steady={['available']} />
                    </span>
                  )}
                </Field>
                <Field label="여유 메모리">
                  <Figure value={data.graph.free_memory_gb} unit=" GB" reason={data.graph.metrics_error} />
                </Field>
                <Field label="CPU 사용률">
                  <Figure value={data.graph.cpu_pct} unit="%" reason={data.graph.metrics_error} />
                </Field>
              </Group>

              <Group icon={Search} title="OpenSearch Serverless" note={data.search.collection} reason={data.search.error}>
                <Field label="상태"><StateBadge state={data.search.status} steady={['ACTIVE']} /></Field>
                <Field label="유형">{data.search.type ? <span className="tag">{data.search.type}</span> : <Missing />}</Field>
                <Field label="대기 복제본"><Mono value={data.search.standby_replicas} /></Field>
                <Field label="인덱스"><Mono value={data.search.index} /></Field>
                <Field label="문서 수">
                  <Figure value={data.search.doc_count} unit="건" reason={data.search.doc_count_error} />
                </Field>
              </Group>

              <Group icon={Cloud} title="CloudFront" reason={data.edge.error}>
                <Field label="상태"><StateBadge state={data.edge.status} steady={['Deployed']} /></Field>
                <Field label="사용 여부"><OnOff value={data.edge.enabled} /></Field>
                <Field label="연결된 도메인">
                  {data.edge.aliases.length > 0 ? (
                    <span className="flex flex-col gap-1">
                      {data.edge.aliases.map((a) => <Mono key={a} value={a} />)}
                    </span>
                  ) : <Missing />}
                </Field>
                <Field label="가격 등급"><Mono value={data.edge.price_class} /></Field>
                <Field label="HTTP 버전"><Mono value={data.edge.http_version} /></Field>
              </Group>

              {/* The mode is the API's own setting and is shown even when the pool was not read. */}
              <section className="card overflow-hidden">
                <GroupHead icon={KeyRound} title="인증" note={data.auth.pool_name} />
                <dl className="divide-y divide-ink-800 px-4 py-1">
                  <Field label="인증 방식">
                    {data.auth.mode === 'demo_public' ? '공개 데모 모드, API가 토큰을 확인하지 않음' : 'Cognito ID 토큰 검증'}
                  </Field>
                  <Field label="사용자 풀">
                    {/* Without a pool the demo mode is as configured, not a fault. */}
                    {data.auth.error ? (
                      <span className={data.auth.mode === 'demo_public' && data.auth.error === 'not_configured' ? 'text-xs text-ink-400' : 'text-xs text-warn'}>
                        {REASON[data.auth.error].short}
                      </span>
                    ) : <Mono value={data.auth.pool_name} />}
                  </Field>
                  {!data.auth.error && (
                    <>
                      <Field label="사용자 수"><Figure value={data.auth.estimated_users} unit="명" /></Field>
                      <Field label="MFA"><Mono value={data.auth.mfa} /></Field>
                    </>
                  )}
                </dl>
              </section>

              <Group icon={Cpu} title="Bedrock 설정" note="API에 설정된 값">
                <Field label="채팅 모델"><Mono value={data.ai.chat_model} /></Field>
                <Field label="effort"><Mono value={data.ai.chat_effort} /></Field>
                <Field label="임베딩 모델"><Mono value={data.ai.embed_model} /></Field>
                <Field label="재순위 모델">
                  <Configured on={data.ai.rerank} no="설정 없음, 검색은 RRF 순위 그대로" />
                </Field>
                <Field label="Guardrails">
                  <Configured on={data.ai.guardrail} yes={`버전 ${data.ai.guardrail_version ?? '—'}`} />
                </Field>
                <Field label="Knowledge Base"><Configured on={data.ai.knowledge_base} /></Field>
                <Field label="AgentCore Memory"><Configured on={data.ai.memory} /></Field>
                <Field label="차트와 군집 계산">
                  {data.ai.compute === 'sandbox' ? 'AgentCore Code Interpreter' : 'API 컨테이너'}
                </Field>
              </Group>

              <section className="card overflow-hidden">
                <GroupHead icon={HardDrive} title="S3" />
                {data.storage.error ? (
                  <div className="p-4"><ReasonNotice reason={data.storage.error} /></div>
                ) : (
                  <table className="table-plain">
                    <thead>
                      <tr>
                        <th>용도</th>
                        <th className="text-right">크기 (GB)</th>
                        <th className="text-right">객체 수</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.storage.buckets.map((b) => (
                        <tr key={b.role}>
                          <td>
                            <div>{BUCKET_ROLE[b.role] ?? b.role}</div>
                            <div className="font-mono text-2xs text-ink-500">{b.role}</div>
                          </td>
                          <td className="text-right font-mono text-xs">{num(b.size_gb)}</td>
                          <td className="text-right font-mono text-xs">{num(b.objects)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
