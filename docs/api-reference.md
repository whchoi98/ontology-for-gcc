# API Reference — Ontology GCC

> FastAPI 백엔드 (`api/main.py`)가 노출하는 모든 REST / SSE 엔드포인트.
> Base URL — 로컬: `http://localhost:8000` · 데모: `https://gcc.whchoi.net` (legacy alias `gcc-ontology.whchoi.net` 도 동일 ECS 라우팅, ADR-0009)

모든 엔드포인트는 다음 미들웨어를 통과합니다:
- **Origin Auth** (`REQUIRE_ORIGIN_AUTH=true`): CloudFront → ALB 사이의 `X-Origin-Auth-Token` 헤더 검증.
- **Cognito JWT** (`DEMO_PUBLIC_MODE=false`): `Authorization: Bearer ...` 또는 쿠키.
- **Bedrock Guardrails**: 챗 입력 scrub + 인사이트 답변 output filter.

SSE 응답 공통 이벤트 스키마: `{"type": "phase|delta|log|final|result", "data": {...}}`. 스트림은 항상 `final` 하나로 끝난다. 실패하면 `final {ok: false, error, error_type}`이고, `error`는 고정 문장이다(예외 원문은 서버 로그에만 남는다).

## 0. 운영 (`api/routers/ops.py`)

| Method | Path | 설명 |
|--------|------|------|
| GET | `/healthz` | ALB 헬스체크. 의존성 lazy check. `200 {"ok": true}`. |
| GET | `/api/ops/resources` | Neptune·OpenSearch·Bedrock endpoint 마스킹된 상태. |
| GET | `/api/ops/{area}` | 데모 콘텐츠. `area ∈ {ingest, guardrail, memory, eval, trace}` (GCC 도메인). |
| GET | `/api/ops/live/{area}` | Neptune + 버퍼 backed 라이브 메트릭. `area ∈ {ingest, memory, eval, trace, guardrail}`. `ingest`는 객체 레지스트리의 25개 클래스를 `{class, slug, count}`로 돌려준다(`class`는 Neptune 라벨, 조회 실패는 `-1`, 60초 캐시). `trace`는 `?limit=`(1–200, 기본 100)만큼의 최근 도구 호출 `{tool, input, output, ms, ts}`(오래된 것부터, `ts`는 epoch 초)와 버퍼 전체 건수 `total`을 돌려준다. |

## 1. 시나리오 A — 검색 (`search.py`)

| Method | Path | 설명 |
|--------|------|------|
| POST | `/api/search` | 하이브리드 검색: OpenSearch BM25 + Cohere KNN + RRF fusion. rerank는 `BEDROCK_RERANKER_INFERENCE_PROFILE_ARN`이 설정된 환경에서만 적용되고, 없으면 RRF 순서를 그대로 쓴다. |
| POST | `/api/search/stream` | 같은 검색을 SSE로. `phase`(`embedding`, `reranked`, `subgraph`) 뒤에 `result`. |

Body (`query` 1–500자, `size` 1–50, 범위를 벗어나면 422):
```json
{ "query": "VIP Black 룩어라이크", "persona_id": "marketing", "size": 10 }
```

## 2. 시나리오 B — 챗봇 (`chat.py`, SSE)

| Method | Path | 설명 |
|--------|------|------|
| POST | `/api/chat` | 부서 페르소나로 Claude Sonnet 5.5가 도구 10개를 호출해 답한다. SSE 스트림. |

Body:
```json
{
  "message": "디젤 헤비유저와 휘발유 충성 고객 차이?",
  "persona_id": "strategy",
  "session_id": "sess-...",
  "history": [{"role":"user","content":[{"text":"..."}]}]
}
```

제약: `message` 1–4,000자(공백만이면 422), `session_id` 128자 이하, `cust_id` 64자 이하. `history`는 최근 40개 메시지까지 쓰고, 글만 남긴 뒤 user와 assistant가 번갈아 오도록 정리한다.

도구 (`api/services/agent.py:TOOL_SPECS`): `memory_recall`, `neptune_subgraph`, `semantic_search`, `kb_lookup`, `customer_lookup`, `cluster_predict`, `nearest_stations`, `campaign_simulator`, `lookalike_expand`, `behavior_change_detect`. 도구 결과는 40,000바이트를 넘으면 잘라서 모델에 전달한다.

이벤트 (한 턴):

| type | data | 설명 |
|------|------|------|
| `log` | `{guardrail: 'INPUT'\|'OUTPUT', violations: [...], blocked: bool}` | 가드레일이 찾은 것. `blocked: false`는 민감 정보를 가린 것이다. |
| `log` | `{guardrail_error: 'INPUT'\|'OUTPUT'}` | 가드레일 검사를 실행하지 못했다. 턴은 계속된다. |
| `phase` | `{name: 'turn_start', persona}` | 모델 호출 시작. 입력이 차단되면 나오지 않는다. |
| `delta` | `{text}` | 답변 글. 도구 호출 전에 모델이 쓴 글도 여기로 온다. |
| `log` | `{tool_call: name, input}` / `{tool_result: name, output_summary}` | 도구 호출과 결과 앞부분 200자. |
| `log` | `{bedrock_error: <예외 타입>}` | 모델 호출 실패. 예외 원문은 보내지 않는다. |
| `result` | `{final_text, stop_reason, stop_note, iterations, trace, suggested_followups}` | 턴의 결과. `trace`는 이 턴의 도구 호출 `[{tool, input, ms}]`. |
| `final` | `{ok}` | 스트림 종료. |

`stop_reason`이 `end_turn`이면 완결된 답변이다. 그 밖의 값(`max_tokens`, `refusal`, `guardrail_blocked`, `max_iterations`, `bedrock_error` 등)은 `stop_note`에 화면에 보일 문장이 함께 오고, 클라이언트는 그 턴을 다음 요청의 `history`로 보내지 않는다. `suggested_followups`는 `end_turn`일 때만 채워진다. 입력이 차단되면 모델과 Memory를 호출하지 않고 가드레일 문구를 `delta`와 `final_text`로 보낸다.

## 3–14. 시나리오 C–N

시나리오 C–N의 엔드포인트는 모두 `POST`이고 JSON body를 받는다. body마다 `persona_id`(선택)가 있고, 요약을 그 부서 관점으로 쓴다. 요약은 Claude Sonnet 5.5가 쓴다.

스트림 엔드포인트는 SSE로 `phase {name, …}`, `delta {channel, text}`(요약 글), `result`, `final`을 보낸다. 웹은 스트림 엔드포인트만 호출한다. JSON 엔드포인트는 같은 계산을 응답 하나로 돌려주며 스크립트와 이전 클라이언트용이다.

| 시나리오 | 스트림 | JSON | Body (`persona_id` 제외) |
|----------|--------|------|--------------------------|
| C 인사이트 (`insights.py`) | `/api/insights/stream` | 없음 | `topic`(기본 `fuel_grade_trend`). 월별 유종별 거래 집계, 차트 PNG, 요약. |
| D 페르소나 매칭 (`persona_match.py`) | `/api/persona-match/stream` | `/api/persona-match` | `cust_ids: string[]`. 고객별 5개 부서 점수와 최고 점수 부서. |
| E 클러스터링 (`cluster.py`) | `/api/cluster/stream` | 없음 | `write_back: bool`(기본 `false`). KMeans 6개 군집, 군집 라벨, 요약. `true`면 라벨을 Cluster 노드에 기록한다. |
| F 룩어라이크 (`lookalike.py`) | `/api/lookalike/stream` | `/api/lookalike` | `seed_cust_ids: string[]`, `top_pct`(기본 `0.2`). |
| G 캠페인 ROI (`campaign_roi.py`) | `/api/campaign-roi/stream` | `/api/campaign-roi` | `coupon_amt`(기본 `1000`), `target_segment_id`(기본 `seg-001`), `duration_days`(기본 `30`). 캠페인 집계 평균 전환율 × 쿠폰 금액 배수로 추정하고, 세그먼트와 기간은 계산에 반영하지 않는다. |
| H 권역 경쟁 지도 (`network_map.py`) | `/api/network-map/stream` | `/api/network-map/map`, `/api/network-map/stations` | `fuel_grade`(선택). `stations`는 GasStation 노드를 1,000개까지 돌려준다. |
| I 컴플라이언스 (`compliance.py`) | `/api/compliance/stream` | `/api/compliance/check` | `target_cust_ids: string[]`, `marketing_action`(500자 이하). 마케팅 동의 여부와 문구의 가드레일 검사. |
| J 외부 신호 (`external_signal.py`) | `/api/external-signal/fuse-stream` | `/api/external-signal/fuse` | `cust_id`(선택, 64자 이하). 없으면 전체 평균. `delta`의 `channel`이 `narrative`와 `summary` 두 가지다. |
| K 이상 행동 (`outlier.py`) | `/api/outlier/detect-stream` | `/api/outlier/detect` | `pattern`(`pm_m_mixing` \| `fuel_grade_transition` \| `app_signup_after_install`), `cohort_filter: string[]`(선택). |
| L 결제·멤버십 (`payment.py`) | `/api/payment/stream` | `/api/payment/analyze` | `fuel_grade`, `sido_nm`(둘 다 선택). |
| M 고객 여정 (`journey.py`) | `/api/journey/stream` | `/api/journey` | `cust_id`(64자 이하). |
| N 날씨 × 연료 (`weather.py`) | `/api/weather/stream` | `/api/weather/correlate` | `sido_nm`(선택), `nl_query`(선택, 500자 이하). JSON 엔드포인트는 `nl_query`를 쓰지 않는다. |

길이 제한을 넘는 body는 422다. 웹은 같은 값을 `web/lib/input-limits.ts`에 두고 입력의 `maxLength`로 건다. 두 쪽이 같은지는 `tests/api/test_web_contract.py`가 확인한다.

## 15. 객체 탐색 (`objects.py`)

| Method | Path | 설명 |
|--------|------|------|
| GET | `/api/objects/types` | 타입 슬러그 25개. |
| GET | `/api/objects/{type}` | 클래스별 인스턴스 목록. `?limit=`(1–200, 기본 30). |
| GET | `/api/objects/{type}/search` | 속성 문자열 포함 검색. `?q=`(필수), `?size=`(기본 20). |
| GET | `/api/objects/{type}/{id}` | 단일 노드 + 1-hop 이웃 (2-query split: anchor + neighbors). 이웃은 80개까지. |
| GET | `/api/objects/{type}/{id}/subgraph` | 위 응답의 `subgraph`만 돌려준다(이전 클라이언트용). |

지원 `type` (snake_case 슬러그, `_TYPE_REGISTRY`): `customer`, `persona`, `cluster`, `segment`, `member`, `fuel_transaction`, `app_event`, `survey_response`, `coupon_use`, `payment_method`, `campaign`, `coupon`, `offer`, `channel`, `campaign_sms`, `campaign_aggregation`, `fuel_product`, `gas_station`, `fuel_price`, `region`, `term`, `term_agreement`, `consumption_index`, `weather_observation`, `time_slot` (25 클래스). 노드 pk = `id_prop` (offer→`offer_cd`, coupon→`coupon_no`, gas_station→`opinet_no`; ADR-0022).

## 16. 온톨로지 메타 (`ontology.py`, `personas.py`)

| Method | Path | 설명 |
|--------|------|------|
| GET | `/api/ontology/schema` | 25 클래스 / 31 관계 / 146 datatype props 요약 (`data/schemas.py` SSoT — `generate_schema_ttl.py` 와 동일 소스, ADR-0020). |
| GET | `/api/ontology/standards` | opinet 표준 코드 매핑 (`ontology/standards/opinet_codes.yaml`). |
| GET | `/api/ontology/validation` | Neptune 적재 vs spec 검증 리포트. |
| GET | `/api/personas` | 5 부서 페르소나 정의 (시나리오 우선순위 + 어조 메타). |

## 17. 인증 (`auth.py`, prefix `/auth`)

| Method | Path | 설명 |
|--------|------|------|
| GET | `/auth/login` | Cognito Hosted UI OAuth redirect 시작. |
| GET | `/auth/callback` | OAuth code → 쿠키 교환. |
| GET | `/auth/whoami` | 현재 세션 사용자 (Cognito 토큰 디코드). |
| GET | `/auth/logout` | 쿠키 invalidate. |

## 오류 응답

| 상태 | Body | 언제 |
|------|------|------|
| 401 | `{"error": "authentication required"}` 등 | Cognito 토큰이 없거나 유효하지 않다(`api/middleware_auth.py`). |
| 404 | `{"detail": "..."}` | 없는 타입 슬러그나 노드 id. |
| 422 | `{"detail": [{loc, msg, type}, …]}` | body나 쿼리가 모델 제약(길이, 범위, 필수 값)을 벗어났다. |

SSE 엔드포인트는 시작한 뒤의 실패를 HTTP 상태가 아니라 `final {ok: false, error, error_type}`로 알린다. 웹의 `httpErrorMessage()`(`web/lib/api-client.ts`)는 401, 422, 429, 5xx에 고정 문장을 쓰고, 그 밖의 상태는 `detail`이 문자열일 때만 그 문장을 덧붙인다. JSON이나 HTML 원문은 화면에 표시하지 않는다.
