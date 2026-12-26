# api/ — FastAPI 백엔드

> Python 3.12 + FastAPI + Pydantic v2. Fargate ARM64. 14 시나리오 (A–N) + 객체·온톨로지·ops·auth 라우터 (20 모듈).

## 모듈 역할

- **HTTP/SSE 어댑터**: 14 시나리오 (A-N) + 객체 탐색 + 온톨로지 메타 + ops + auth.
- **AWS 통합 단일 표면**: Bedrock / Neptune / OpenSearch / Cognito. AgentCore Memory는 코드에 연결되어 있고 메모리를 프로비저닝하기 전까지 꺼져 있다. Code Interpreter는 이 배포에 연결되어 있지 않다.
- **에이전트 오케스트레이션**: `services/agent.py` 가 10 도구 TOOL_SPECS + `_dispatch_tool` agentic loop.

## 디렉토리 지도

```
api/
├── main.py            FastAPI app + router 등록(`ROUTERS` 20 모듈) + middleware. import에 실패한 router가 있으면 `/healthz`가 503
├── config.py          Pydantic Settings (env-driven, fail-closed 기본값)
├── aws_clients.py     boto3 세션과 클라이언트 팩토리 (lock을 잡고 생성, 운영 상태 읽기용 클라이언트 포함)
├── middleware_auth.py Cognito JWT 검증 (데모 모드는 통과, 사용자 풀 설정이 없으면 503)
├── routers/           시나리오·도메인별 엔드포인트 (각 파일 = 한 도메인)
└── services/          Bedrock·Neptune·OpenSearch·AgentCore 래퍼 + agent loop
```

## 핵심 컨벤션 (CLAUDE.md 루트와 함께 읽을 것)

- **상대 임포트**: `from api.services import neptune`. 순환 의존성 발생 시 함수 본문 안에서 lazy import (`from api.routers import network_map as _nm`).
- **Cypher 파라미터**: 무조건 keyword `parameters={...}` 전달. 사용자 입력 f-string interpolation 절대 금지.
- **boto3 세션**: `from api.aws_clients import session as boto_session` 후 `boto_session().client(...)`. 직접 `boto3.client` 호출 금지. 여러 thread가 쓰는 클라이언트는 `aws_clients`의 팩토리(`ecs()`, `rds()`, `cloudwatch()` 등)로 만든다. 클라이언트 생성은 thread-safe가 아니다.
- **SSE 이벤트 형식**: `{"type": "phase|delta|log|final|result", "data": {...}}`. 새 라우터도 동일 형식 유지.
- **스트림 generator는 동기 함수**: 라우터의 `gen()`은 `def`로 쓰고 `stream_phases`(`services/sse.py`)가 threadpool에서 실행한다. `async def` 안에서 boto3나 Neptune을 호출하면 스트림 하나가 이벤트 루프를 막는다.
- **f-string 따옴표**: `f"...{d[\"k\"]}..."` 같은 escaped 따옴표 금지 (SyntaxError). 로컬 변수로 추출.
- **TOOL_SPECS 단일 등록**: 신규 도구는 `services/agent.py:TOOL_SPECS` + `_dispatch_tool` branch + chaining hint. 다른 위치에 도구 등록 금지.

## 주요 설계 결정

- 모든 챗·인사이트 Converse 콜은 **Claude Sonnet 5.6** (`BEDROCK_CHAT_MODEL_ID=global.anthropic.claude-sonnet-5-6`, ADR-0023). Haiku로 silent downgrade 금지.
- **Sonnet 5.6 호출 규칙은 `services/bedrock.py` 한 곳**: `temperature` 등 sampling 파라미터와 강제 `toolChoice`를 보내지 않는다(거부됨). boto3는 `reasoningContent`를 아는 버전이어야 한다(1.36은 이 블록을 버린다). 생각 토큰이 `maxTokens`에 포함되므로 예산을 크게 잡는다. 깊이는 `GCC_SONNET_EFFORT`(기본 `low`). 응답 글은 `text_of()` / `stream_text()`로 읽고 `content[0]['text']`로 읽지 않는다. 도구 루프는 `StreamedMessage.content()`를 그대로 다음 라운드에 보낸다(reasoning 블록 포함). `end_turn`이 아닌 종료는 `stop_reason` / `stop_note()`로 전달한다.
- **입력 길이**: 자유 입력 필드는 `Field(max_length=…)`를 갖는다(`MESSAGE_MAX_CHARS`, `QUERY_MAX_CHARS`). 값을 바꾸면 `web/lib/input-limits.ts`도 함께 고친다(`tests/api/test_web_contract.py`).
- **SSE 오류**: `stream_phases`의 실패 `final`은 고정 문장과 `error_type`만 보낸다. 예외 원문은 로그에만 남긴다.
- 리랭커는 **Cohere rerank-v3** cross-region inference profile. `BEDROCK_RERANKER_INFERENCE_PROFILE_ARN`이 없으면 호출하지 않고 RRF 순서를 그대로 쓴다(이 배포는 설정이 없다). 실패 시 RRF 순서로 graceful degrade.
- **운영 화면의 읽기 규칙** (ADR-0025): `services/infra_status.py`와 `services/store_contents.py`는 자원 하나에 읽기 한 번을 병렬로 실행하고(전체 12초 제한), 그룹마다 따로 응답한다. 읽지 못한 값은 `error`(`access_denied`, `not_configured`, `not_found`, `unreachable`, `error`)와 빈 필드로 반환하고 0으로 바꾸지 않는다. 응답에는 이름과 상태만 넣는다(ARN, endpoint, 계정 ID 없음). 새 읽기를 추가하면 CDK 권한과 `tests/infra/test_status_read_grants.py`의 `ACTION_OF`를 함께 고친다. `List*` 호출은 쓰지 않는다.
- **고정 응답을 두지 않는다**: 운영 엔드포인트는 실제로 읽은 값이나 프로세스의 버퍼만 반환한다. 코드에 적은 숫자를 기록처럼 반환하지 않는다.
- **인증에 기본 사용자 풀이 없다**: 인증 route는 `/api/auth/` 아래에 있고, 설정(`COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`)이 없으면 503을 반환한다. 로그인은 `state`를 발급하고 콜백이 확인한다.
- **AgentCore**: `settings.AGENTCORE_MEMORY_ID`는 AiStack의 placeholder를 설정하지 않은 값으로 읽는다. `agentcore.unavailable_reason()`과 `code_interpreter.unavailable_reason()`이 쓰지 않는 이유를 반환하고 운영 화면이 이를 표시한다.
- Neptune은 private subnet — 로컬에서 직접 못 닿음. 통합 테스트는 `tests/conftest.py` 의 boto3/Neptune 클라이언트 mocking (import-site patch) 으로 처리.
- **Task role IAM** (ADR-0014): NeptuneFullAccess / `bedrock:*` / `aoss:*` 없음 — `neptune-db:*` actions on cluster ARN, `bedrock:*` on inference-profile + foundation-model ARN 패턴, `aoss:APIAccessAll` on collection ARN. 새 model/cluster 추가 시 `infra-cdk/lib/compute-stack.ts` 의 IAM policy 도 갱신 필요.

## 테스트

- `tests/test_smoke.py` — 라우터 import smoke (시나리오당 1 케이스).
- `tests/api/` — Pydantic 모델, `/healthz`, `httpx.AsyncClient` 통합, 웹 미러 대조(`test_web_contract.py`).
- `tests/services/test_infra_status.py`, `test_store_contents.py` — 읽기 실패의 이유, 그룹별 응답, 응답에 ARN과 endpoint가 없는지.
- `tests/infra/test_status_read_grants.py` — 상태 읽기의 boto3 호출과 CDK 권한 대조.
- 새 라우터 추가 시 `tests/test_smoke.py` 파라미터에 한 줄 + `tests/api/test_<scenario>.py` 통합 케이스 1+ 추가.

## 새 시나리오 추가 (Auto-Sync Rules 발췌)

1. `api/routers/<slug>.py` 작성.
2. `api/main.py` 의 `ROUTERS` 에 한 줄 추가.
3. `api/services/` 에 도메인 헬퍼 추가 (필요 시).
4. `tests/test_smoke.py` 파라미터 한 줄 + `tests/api/test_<slug>.py`.
5. 프론트 페이지·사이드바·api-client 동기화 (루트 CLAUDE.md Auto-Sync Rules 참조).
6. `docs/api-reference.md` 에 엔드포인트 1+ 추가.
7. CHANGELOG.md EN+KR 한 줄.
