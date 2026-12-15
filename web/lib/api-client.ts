const BASE = process.env.NEXT_PUBLIC_API_BASE ?? "/api";

/** Full URL of an API path — the single source of the `/api` prefix.
 *  `apiUrl('/search')` → `/api/search`. A path that already starts with
 *  `/api/` (older callers) is accepted and not prefixed twice. */
export function apiUrl(path: string): string {
  if (path.startsWith("http")) return path;
  if (path === "/api" || path.startsWith("/api/")) return `${BASE}${path.slice(4)}`;
  return `${BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Redirect to Cognito login when the API returns 401. */
function handleUnauthorized(): never {
  if (typeof window !== "undefined") {
    window.location.href = apiUrl("/auth/login");
  }
  throw new Error("authentication required");
}

/** The sentence of an error body. FastAPI sends `{"detail": "…"}`; a proxy or
 *  CloudFront may send an HTML page, which is not shown. */
function readableDetail(body: string): string {
  const text = body.trim();
  if (!text || text.startsWith("<")) return "";
  if (!text.startsWith("{") && !text.startsWith("[")) return text;
  try {
    const detail = (JSON.parse(text) as { detail?: unknown }).detail;
    return typeof detail === "string" ? detail : "";
  } catch {
    return "";
  }
}

/** What a page shows when a request fails, by HTTP status. `body` is the
 *  response text; only its `detail` sentence is shown, never raw JSON. */
export function httpErrorMessage(status: number, body = ""): string {
  if (status === 401) return "로그인 세션이 만료되었습니다. 새로고침하면 다시 로그인합니다";
  if (status === 422) return "입력 형식이 맞지 않습니다. 값을 확인해 주세요";
  if (status === 429) return "요청이 많습니다. 잠시 후 다시 시도해 주세요";
  if (status >= 500) return `서버 오류 (${status}). 잠시 후 다시 시도해 주세요`;
  const detail = readableDetail(body).slice(0, 160);
  return `요청 실패 (${status})${detail ? ` ${detail}` : ""}`;
}

/** Generic SSE async iterator, consumed by the scenario pages.
 *
 *  Every stream ends with one `final` event: the server's own, or — when the
 *  request fails, the body closes early or the caller aborts — one made here
 *  with `ok: false` (`aborted: true` on a cancel). A page therefore never
 *  waits on a stream that has already ended.
 *
 *  Pass an `AbortSignal` to cancel (stop button, unmount, a newer request). */
export async function* streamSSE<T = unknown>(
  url: string,
  body: unknown,
  signal?: AbortSignal,
): AsyncGenerator<{ type: string; data: T }> {
  const fail = (error: string, extra: Record<string, unknown> = {}) =>
    ({ type: "final", data: { ok: false, error, ...extra } as unknown as T });

  let r: Response;
  try {
    r = await fetch(apiUrl(url), {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      signal,
    });
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") {
      yield fail("중단했습니다", { aborted: true });
      return;
    }
    yield fail("서버에 연결하지 못했습니다. 네트워크를 확인해 주세요");
    return;
  }
  if (r.status === 401) handleUnauthorized();
  if (!r.ok || !r.body) {
    const detail = await r.text().catch(() => "");
    yield fail(httpErrorMessage(r.status, detail), { status: r.status });
    return;
  }

  const reader = r.body.getReader();
  const dec = new TextDecoder();
  const eventSep = /\r?\n\r?\n/;
  let buf = "";
  let sawFinal = false;
  const parse = (chunk: string): { type: string; data: T } | null => {
    const line = chunk.split(/\r?\n/).find((l) => l.startsWith("data:"));
    if (!line) return null;
    const payload = line.slice(5).trimStart();
    if (!payload) return null;
    try {
      return JSON.parse(payload) as { type: string; data: T };
    } catch {
      return null; // skip malformed
    }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const chunks = buf.split(eventSep);
      buf = chunks.pop() || "";
      for (const chunk of chunks) {
        const ev = parse(chunk);
        if (!ev) continue;
        if (ev.type === "final") sawFinal = true;
        yield ev;
      }
    }
    const tail = buf.trim() ? parse(buf) : null;
    if (tail) {
      if (tail.type === "final") sawFinal = true;
      yield tail;
    }
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") {
      yield fail("중단했습니다", { aborted: true });
      return;
    }
    yield fail("응답을 받는 중 연결이 끊겼습니다");
    return;
  }
  if (!sawFinal) yield fail("응답이 끝나기 전에 연결이 닫혔습니다");
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "include",
  });
  if (r.status === 401) handleUnauthorized();
  if (!r.ok) throw new Error(httpErrorMessage(r.status));
  return r.json();
}

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { credentials: "include" });
  if (r.status === 401) handleUnauthorized();
  if (!r.ok) throw new Error(httpErrorMessage(r.status));
  return r.json();
}

/** Typed GET for pages and panels: `apiGet<T>('/ops/live/ingest')`. */
export function apiGet<T>(path: string): Promise<T> {
  return getJson<T>(path);
}

/** Typed POST for pages and panels. */
export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return postJson<T>(path, body);
}

// ── Object Explorer types (retail-compatible) ──────────────────────────
export interface ObjectListItem {
  id: string;
  name: string;
  rank_score: number;
  properties: Record<string, unknown>;
}

export interface ObjectListResponse {
  type: string;
  label: string;
  total: number;
  items: ObjectListItem[];
}

export interface ObjectSubgraphNode { data: { id: string; label?: string; [k: string]: unknown } }
export interface ObjectSubgraphEdge { data: { id: string; source: string; target: string; type?: string; [k: string]: unknown } }

export interface ObjectDetailResponse {
  type: string;
  label: string;
  id: string;
  name: string;
  properties: Record<string, unknown>;
  subgraph: { nodes: ObjectSubgraphNode[]; edges: ObjectSubgraphEdge[] };
  neighbor_summary: Record<string, number>;
}

// listObjects — GET /api/objects/<slug>?limit=N
export function listObjects(slug: string, limit = 30) {
  return getJson<ObjectListResponse>(`/objects/${encodeURIComponent(slug)}?limit=${limit}`);
}

// getObjectDetail — GET /api/objects/<slug>/<id>
export function getObjectDetail(slug: string, id: string) {
  return getJson<ObjectDetailResponse>(
    `/objects/${encodeURIComponent(slug)}/${encodeURIComponent(id)}`,
  );
}

// ── Ops console types — backed by /api/ops/live/{area} ──────────────────
/** `class` is the Neptune label, `slug` the object-explorer route; `count` is -1 when the count failed. */
export interface IngestCount { class: string; slug?: string; count: number; }
export interface IngestStatus { counts: IngestCount[]; }

export interface GuardrailEvent { source: string; violations: string[]; snippet: string; }
export interface GuardrailResponse { guardrail: GuardrailEvent[]; }

export interface MemorySnapshot {
  note?: string;
  persona_id?: string;
  limit?: number;
  events?: { role?: string; actor_id?: string; event_timestamp?: string; text?: string }[];
}

export interface EvalScenarioRow { id?: string; q?: string; passed?: boolean; hit_count?: number; latency_ms?: number; error?: string; }
export interface EvalResponse {
  scenarios?: EvalScenarioRow[];
  overall_pass_pct?: number;
  pass_rate?: number;
  total?: number;
  passes?: number;
  avg_latency_ms?: number;
  cached_at_unix?: number;
  rows?: EvalScenarioRow[];
  note?: string;
  error?: string;
}

/** One tool call of the chat agent (api/services/agent.py trace_log). `ts` is epoch seconds. */
export interface TraceEvent { tool: string; input?: unknown; output?: unknown; ms?: number | null; ts?: number; }
/** `trace` is oldest first; `total` is how many calls the task's buffer holds. */
export interface TraceResponse { trace: TraceEvent[]; total?: number; error?: string; }

export const opsIngest    = () => getJson<IngestStatus>('/ops/live/ingest');
export const opsGuardrail = () => getJson<GuardrailResponse>('/ops/live/guardrail');
export const opsMemory    = () => getJson<MemorySnapshot>('/ops/live/memory');
export const opsEval      = () => getJson<EvalResponse>('/ops/live/eval');
export const opsTrace     = (limit?: number) =>
  getJson<TraceResponse>(limit ? `/ops/live/trace?limit=${limit}` : '/ops/live/trace');

// ── Ops reads of AWS — GET /api/ops/resources, GET /api/ops/stores ──────
// Mirrors of api/services/infra_status.py and api/services/store_contents.py.
// A group the API could not read carries `error` and no figures: the pages
// show the reason, never a zero (lib/probe-reason.ts).

/** Why a read has no answer. */
export type ProbeError = 'access_denied' | 'not_configured' | 'not_found' | 'unreachable' | 'error';

export interface EcsServiceStatus {
  name: string;
  status?: string | null;
  desired?: number | null;
  running?: number | null;
  pending?: number | null;
  /** Of the deployment the service is moving to. */
  rollout_state?: string | null;
  /** `family:revision`. */
  task_definition?: string | null;
  /** ISO 8601, UTC. */
  deployed_at?: string | null;
}

export interface ComputeStatus { cluster?: string | null; services: EcsServiceStatus[]; error?: ProbeError | null; }

export interface GraphStatus {
  identifier?: string | null;
  engine?: string | null;
  engine_version?: string | null;
  status?: string | null;
  iam_auth?: boolean | null;
  encrypted?: boolean | null;
  instance_class?: string | null;
  instance_status?: string | null;
  instance_error?: ProbeError | null;
  free_memory_gb?: number | null;
  cpu_pct?: number | null;
  metrics_error?: ProbeError | null;
  error?: ProbeError | null;
}

export interface SearchStatus {
  collection?: string | null;
  status?: string | null;
  type?: string | null;
  standby_replicas?: string | null;
  index?: string | null;
  doc_count?: number | null;
  doc_count_error?: ProbeError | null;
  error?: ProbeError | null;
}

export interface EdgeStatus {
  status?: string | null;
  enabled?: boolean | null;
  aliases: string[];
  price_class?: string | null;
  http_version?: string | null;
  error?: ProbeError | null;
}

export interface AuthStatus {
  /** How the API treats a request: a setting, not a read. */
  mode: 'demo_public' | 'cognito';
  pool_name?: string | null;
  estimated_users?: number | null;
  mfa?: string | null;
  error?: ProbeError | null;
}

export interface BucketStatus { role: string; size_gb?: number | null; objects?: number | null; }
export interface StorageStatus { buckets: BucketStatus[]; error?: ProbeError | null; }

/** What the API is configured to call. Nothing here was asked of Bedrock. */
export interface AiStatus {
  chat_model: string;
  chat_effort: string;
  embed_model: string;
  rerank: boolean;
  guardrail: boolean;
  guardrail_version?: string | null;
  knowledge_base: boolean;
  memory: boolean;
  /** Where charts and clustering are computed. */
  compute: 'sandbox' | 'local';
}

export interface InfraStatus {
  /** ISO 8601, UTC: when the reads ran, not when this copy was served. */
  checked_at: string;
  cache_ttl_s: number;
  compute: ComputeStatus;
  graph: GraphStatus;
  search: SearchStatus;
  edge: EdgeStatus;
  auth: AuthStatus;
  storage: StorageStatus;
  ai: AiStatus;
}

export interface ClassCount {
  /** The label nodes are loaded under (`Survey`, not `SurveyResponse`). */
  label: string;
  slug: string;
  count?: number | null;
  sample_id?: string | null;
  error?: ProbeError | null;
}

export interface RelationshipCount { rel: string; sources: string[]; targets: string[]; count?: number | null; }

export interface GraphContents {
  /** Totals only when every row answered. */
  nodes?: number | null;
  edges?: number | null;
  classes: ClassCount[];
  relationships: RelationshipCount[];
  relationships_error?: ProbeError | null;
  error?: ProbeError | null;
}

export interface LabelCount { label: string; count: number; }

export interface VectorField {
  field: string;
  dimension?: number | null;
  method?: string | null;
  space_type?: string | null;
  engine?: string | null;
}

export interface SearchSample { id?: string | null; class_name?: string | null; text?: string | null; }

export interface SearchContents {
  index?: string | null;
  documents?: number | null;
  classes: LabelCount[];
  classes_error?: ProbeError | null;
  vector?: VectorField | null;
  vector_error?: ProbeError | null;
  samples: SearchSample[];
  samples_error?: ProbeError | null;
  error?: ProbeError | null;
}

export interface StoreContents {
  checked_at: string;
  cache_ttl_s: number;
  graph: GraphContents;
  search: SearchContents;
}

export const opsResources = () => getJson<InfraStatus>('/ops/resources');
export const opsStores    = () => getJson<StoreContents>('/ops/stores');
