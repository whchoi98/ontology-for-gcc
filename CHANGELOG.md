# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] — 2026-12-26

### Changed
- **Chat and summaries run on Claude Sonnet 5.6**, and the Haiku default moves from 4.5 to 5.5 (`api/config.py`, CDK, `.env.example`). The request rules of ADR-0023 still hold. The codegraph labeller and the synthetic-data helper no longer send `temperature` or a forced tool, which these models reject.
- **챗과 요약 모델을 Claude Sonnet 5.6으로 전환**하고 Haiku 기본값을 4.5에서 5.5로 바꿨다(`api/config.py`, CDK, `.env.example`). ADR-0023의 요청 규칙은 그대로다. codegraph 라벨러와 합성 데이터 헬퍼는 두 모델이 거부하는 `temperature`와 강제 도구 호출을 보내지 않는다.
- **Next.js 14 → 16.5.3, React 18 → 19.3.1**: route `params` are read with `use()`, `npm run lint` runs ESLint directly, and the web workspace installs with plain `npm ci`.
- **Next.js 14 → 16.5.3, React 18 → 19.3.1**: route `params`를 `use()`로 읽고, `npm run lint`가 ESLint를 직접 실행하며, web 워크스페이스를 옵션 없는 `npm ci`로 설치한다.

### Fixed
- **The API image dropped the model's reasoning blocks**: boto3 1.36.0 does not know `reasoningContent`, so the chat tool loop sent the assistant message back without them. boto3 and botocore are pinned to 1.44.23, and a test checks the installed version.
- **API 이미지가 모델의 reasoning 블록을 버리던 문제**: boto3 1.36.0이 `reasoningContent`를 몰라서 챗 도구 루프가 이 블록 없이 assistant 메시지를 돌려보냈다. boto3와 botocore를 1.44.23으로 고정했고, 설치된 버전을 테스트로 확인한다.

## [Unreleased] — 2026-12-15

Applies to this repo what the sister demo `ontology-for-mfg` received on 2026-12-14 and 12-15: an architecture page, a data-store page, a status page that shows only what it read, and the fixes found while comparing the two. Deployed on 2026-12-16: the API and web images as `ui-unslop-0360ebf`, then the compute and edge stacks through drift-aware change sets (Runbook 01, step 5b).

### Added
- **`/ops/architecture` — the deployment and how a request is handled**: 17 components, 19 connections and six flows (request path, login, conversational agent, hybrid search, scenario stream, data load) drawn from `web/lib/architecture-flow.ts`. A flow plays step by step or is stepped with the arrow keys; a component opens its role, where it is defined and the flows that pass through it. Node values (task counts, cluster state, document count, model ids) are read from `/api/ops/resources`.
- **`/ops/architecture` — 배포 구성과 요청 처리 순서**: 구성 요소 17개, 연결 19개, 흐름 6개(요청 경로, 로그인, 대화형 에이전트, 하이브리드 검색, 시나리오 스트림, 데이터 적재)를 `web/lib/architecture-flow.ts`에서 읽어 표시한다. 흐름은 단계별로 재생하거나 화살표 키로 넘기고, 구성 요소를 누르면 하는 일, 정의한 파일, 지나가는 흐름이 열린다. 노드의 값(태스크 수, 클러스터 상태, 문서 수, 모델 ID)은 `/api/ops/resources`에서 읽는다.
- **`/ops/stores` and `GET /api/ops/stores` — what the stores hold**: node count and one sample id per class, relationship counts by type with the types the load rules do not declare, and for the search index the document count by kind, the vector field's dimension and method, and sample documents.
- **`/ops/stores`와 `GET /api/ops/stores` — 저장소에 들어 있는 내용**: 클래스별 노드 수와 예시 id 하나, 관계 유형별 수와 적재 규칙에 없는 유형, 검색 인덱스의 종류별 문서 수, 벡터 필드의 차원과 색인 방식, 예시 문서를 표시한다.
- **`/meta` gains 「클래스와 속성」 and 「관계」 tabs**: `GET /api/ontology/schema` now carries, per property, its type, allowed values, whether it is required, its default and whether the loader writes it to the node, and per class whether it is in the loader's list; relationship types list the class pairs they join.
- **`/meta`에 「클래스와 속성」, 「관계」 탭 추가**: `GET /api/ontology/schema`가 속성마다 타입, 허용 값, 필수 여부, 기본값, 로더가 노드에 쓰는지를 반환하고, 클래스마다 로더 적재 목록에 있는지를 반환한다. 관계 유형은 잇는 클래스 쌍을 나열한다.
- **Web unit tests** (`web/__tests__/`, vitest): geometry, copy and state rules of the architecture map, and the page's interactions in jsdom. CI runs them in the `tsc-check` job.
- **웹 단위 테스트** (`web/__tests__/`, vitest): 아키텍처 지도의 배치, 문구, 상태 규칙과 화면 동작(jsdom)을 확인한다. CI의 `tsc-check` 잡이 실행한다.
- **`tests/infra/test_status_read_grants.py`**: every AWS call of the status page has a grant in the CDK source and no grant outlives its read; the resource prefix, the distribution-id parameter and the Cognito callback path are the same on both sides. `tests/api/test_web_contract.py` now also covers the ops response types, the failure reasons and the values written on the architecture map.
- **`tests/infra/test_status_read_grants.py`**: 상태 화면의 AWS 호출마다 CDK에 권한이 있고 쓰지 않는 권한이 남지 않았는지, 자원 prefix와 배포 ID parameter와 Cognito 콜백 경로가 양쪽에서 같은지 확인한다. `tests/api/test_web_contract.py`는 운영 응답 타입, 실패 이유, 아키텍처 지도에 적힌 값도 대조한다.

### Changed
- **`GET /api/ops/resources` shows only what it read** (ADR-0025): one read per resource, in parallel under a 12s deadline, kept 30s per task. Each group (compute, graph, search, edge, auth, storage) answers on its own; a failed read carries one of `access_denied`, `not_configured`, `not_found`, `unreachable`, `error` and empty fields, never a zero. The response holds names and states only: no ARN, endpoint, account id or pool id, and buckets are named by role.
- **`GET /api/ops/resources`는 읽은 값만 표시** (ADR-0025): 자원 하나에 읽기 한 번, 병렬 실행에 전체 12초 제한, 태스크마다 30초 보관. 그룹(컴퓨트, 그래프, 검색, 엣지, 인증, 스토리지)이 각자 응답하고, 실패한 읽기는 `access_denied`, `not_configured`, `not_found`, `unreachable`, `error` 중 하나와 빈 필드를 반환하며 0으로 바꾸지 않는다. 응답에는 이름과 상태만 있다. ARN, endpoint, 계정 ID, 사용자 풀 ID가 없고 버킷은 역할 이름으로 표시한다.
- **`/healthz` answers 503 when a router failed to import**, with the names in `failed_routers`. A task with missing routes no longer passes the load balancer's health check.
- **router import가 실패하면 `/healthz`가 503을 반환**하고 `failed_routers`에 이름을 적는다. route가 빠진 태스크는 로드 밸런서 health check를 통과하지 못한다.
- **The 13 scenario streams run on the threadpool**: their generators are synchronous and `stream_phases` iterates them off the event loop, as chat already did. Neptune queries reuse one HTTP session per worker thread, and boto3 clients are created under a lock.
- **시나리오 스트림 13개를 threadpool에서 실행**: generator가 동기 함수이고 `stream_phases`가 챗과 같은 방식으로 이벤트 루프 밖에서 실행한다. Neptune 질의는 worker thread마다 HTTP 세션 하나를 재사용하고, boto3 클라이언트는 lock을 잡고 만든다.
- **Authentication has no default user pool**: outside demo mode, without `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` the middleware answers 503 and the login routes answer 503. `/api/auth/login` issues an OAuth `state` that `/api/auth/callback` verifies; `/api/auth/whoami` adds `mode` and `login`, and the sidebar offers a login button only when a login page exists.
- **인증에 기본 사용자 풀이 없음**: 데모 모드가 아니고 `COGNITO_USER_POOL_ID`와 `COGNITO_CLIENT_ID`가 없으면 미들웨어와 로그인 route가 503을 반환한다. `/api/auth/login`이 OAuth `state`를 발급하고 `/api/auth/callback`이 확인한다. `/api/auth/whoami`에 `mode`와 `login`이 추가되었고, 사이드바는 로그인 페이지가 있을 때만 로그인 버튼을 표시한다.
- **AgentCore Memory and the sandbox say what state they are in**: a placeholder memory id counts as unset, and a configured memory that fails is logged once and turned off for the process. The Code Interpreter is not connected in this deployment, so charts and clusters are computed in the API container and the ops pages say so.
- **AgentCore Memory와 샌드박스가 자기 상태를 표시**: placeholder 메모리 ID는 설정하지 않은 것으로 처리하고, 설정된 메모리가 실패하면 한 번 기록한 뒤 그 프로세스에서 끈다. Code Interpreter는 이 배포에 연결되어 있지 않아 차트와 클러스터링을 API 컨테이너에서 계산하고, 운영 화면이 이를 표시한다.
- `rerank()` returns the input order without a call when no reranker is configured.
- reranker 설정이 없으면 `rerank()`가 호출 없이 입력 순서를 반환한다.

### Removed
- **`GET /api/ops/{area}`**: it returned numbers written in the source (row counts, guardrail blocks, memory sessions, eval results) as if they were records. The ops pages read `/api/ops/live/*` only.
- **`GET /api/ops/{area}`**: 소스에 적힌 숫자(적재 건수, 가드레일 차단 수, 메모리 세션, 평가 결과)를 기록처럼 반환했다. 운영 화면은 `/api/ops/live/*`만 읽는다.

### Fixed
- **Lambda@Edge sent signed-out requests to `/auth/login`**, a path the ALB routes to the web service. It now redirects to `/api/auth/login` and lets `/api/auth/*` and `/healthz` through. The Cognito app client's callback URL is `/api/auth/callback` and its logout URLs end with `/`, as the API sends them; the function reads the JWKS region from the pool id.
- **Lambda@Edge가 로그인하지 않은 요청을 `/auth/login`으로 보내던 문제**: ALB가 web 서비스로 보내는 경로였다. `/api/auth/login`으로 보내고 `/api/auth/*`와 `/healthz`를 통과시킨다. Cognito 앱 클라이언트의 콜백 주소는 `/api/auth/callback`이고 로그아웃 주소는 API가 보내는 대로 `/`로 끝난다. 함수는 JWKS의 region을 사용자 풀 ID에서 읽는다.
- A failed embedding or search call put the exception message (endpoint, ARN) in the response note; only the exception type is kept.
- 임베딩이나 검색 호출이 실패하면 예외 메시지(endpoint, ARN)가 응답 note에 들어가던 문제. 예외 타입만 남긴다.

### Security
- **Containers run as an unprivileged user**: the API image as uid 10001 with its bytecode compiled at build time, the web image as `node`.
- **컨테이너를 권한 없는 사용자로 실행**: API 이미지는 uid 10001이고 bytecode를 빌드 시점에 컴파일한다. web 이미지는 `node` 사용자다.
- **The status page no longer lists distributions or user pools**: `ListDistributions` returns every distribution of the account with its origin headers. The API reads its own distribution by id (`GetDistribution`) and its own pool by id.
- **상태 화면이 배포와 사용자 풀을 목록으로 조회하지 않음**: `ListDistributions`는 계정의 모든 배포를 origin header와 함께 반환한다. API는 자기 배포와 자기 사용자 풀을 ID로만 읽는다.
- A rejected token answers `invalid token` without the reason; the reason stays in the log.
- 거부된 토큰의 응답은 이유 없이 `invalid token`이다. 이유는 로그에만 남긴다.

### Infrastructure
- **Status-read grants on the API task role** (ADR-0025): ComputeStack grants `ecs:DescribeServices` on the two services, `rds:DescribeDBClusters` / `rds:DescribeDBInstances` on the Neptune cluster and its instances, `aoss:BatchGetCollection` conditioned on the collection name, and `cloudwatch:GetMetricData`. EdgeStack grants `cloudfront:GetDistribution`, `cognito-idp:DescribeUserPool` and `ssm:GetParameter` on its own resources and writes the distribution id to `/ontology-gcc-dev/edge/distribution-id`.
- **API 태스크 role의 상태 읽기 권한** (ADR-0025): ComputeStack이 서비스 두 개의 `ecs:DescribeServices`, Neptune 클러스터와 인스턴스의 `rds:DescribeDBClusters` / `rds:DescribeDBInstances`, 컬렉션 이름을 조건으로 한 `aoss:BatchGetCollection`, `cloudwatch:GetMetricData`를 준다. EdgeStack이 자기 자원의 `cloudfront:GetDistribution`, `cognito-idp:DescribeUserPool`, `ssm:GetParameter`를 주고 배포 ID를 `/ontology-gcc-dev/edge/distribution-id`에 기록한다.
- **ECS deployment circuit breaker with rollback** on both services; the API task gets `GCC_RESOURCE_PREFIX`, and `COGNITO_USER_POOL_ID` / `COGNITO_CLIENT_ID` / `COGNITO_DOMAIN` when they are set at synth time.
- 두 서비스에 **rollback하는 ECS deployment circuit breaker**를 설정했다. API 태스크에 `GCC_RESOURCE_PREFIX`를 설정하고, `COGNITO_USER_POOL_ID` / `COGNITO_CLIENT_ID` / `COGNITO_DOMAIN`은 synth 시점의 환경에 있을 때 설정한다.
- **The compute and edge stacks are deployed with drift-aware change sets** (`cdk deploy --revert-drift --no-version-reporting --method prepare-change-set`, read, then execute). CloudFormation's templates did not hold the hand-set ALB default action and header condition or the CloudFront alias, certificate and origin header, so a failed ordinary update would have rolled back to a state without them. The deploy on 2026-12-16 brought both templates in line with the live resources; the web rule is now priority 100 and the hand-made priority 50000 rule is a duplicate.
- **compute와 edge 스택을 drift-aware 변경 세트로 배포** (`cdk deploy --revert-drift --no-version-reporting --method prepare-change-set`으로 만들어 읽은 뒤 실행). CloudFormation의 템플릿에는 손으로 설정한 ALB 기본 동작과 헤더 조건, CloudFront의 alias, 인증서, origin header가 없어서, 일반 업데이트가 실패하면 그 값이 없는 상태로 롤백될 수 있었다. 2026-12-16 배포로 두 템플릿이 live 자원과 같아졌다. web rule은 priority 100이고 손으로 만든 priority 50000 rule은 중복이다.
- CI installs the web workspace with `npm ci --legacy-peer-deps` (the lock file has an eslint peer conflict that plain `npm ci` rejects) and runs vitest. The network and data stack snapshots were stale against the committed source and are updated with the compute and edge ones.
- CI가 web 워크스페이스를 `npm ci --legacy-peer-deps`로 설치하고(lock 파일의 eslint peer 충돌을 `npm ci`가 거부한다) vitest를 실행한다. network와 data 스택 스냅샷이 커밋된 소스와 달라져 있어 compute, edge와 함께 갱신했다.

### Documentation
- ADR-0025 (ops read rules and the architecture map); `SECURITY.md`, `docs/api-reference.md`, README env tables, `.env.example`, Runbooks 01 and 02, and the root, `api/`, `web/`, `infra-cdk/` and `tests/` CLAUDE.md follow the changes above.
- ADR-0025(운영 화면의 읽기 규칙과 아키텍처 지도). `SECURITY.md`, `docs/api-reference.md`, README env 표, `.env.example`, Runbook 01과 02, 루트와 `api/`, `web/`, `infra-cdk/`, `tests/`의 CLAUDE.md를 위 변경에 맞췄다.

## [Unreleased] — 2026-12-13

Applies to this repo what the sister demo `ontology-for-mfg` received on the same day: the Claude Sonnet 5.5 migration, a web UI rebuilt on one token system, and usability fixes found on the way. The API and web images were deployed as `ui-unslop-177474a`; the compute stack was not deployed.

### Changed
- **Chat and summaries run on Claude Sonnet 5.5** (ADR-0023): `BEDROCK_CHAT_MODEL_ID` default is `global.anthropic.claude-sonnet-5-5`; new `GCC_SONNET_EFFORT` (default `low`) sets thinking depth. `api/services/bedrock.py` sends no sampling parameters, reads text with `text_of()` / `stream_text()`, and `StreamedMessage` replays reasoning blocks unchanged in the tool loop. Six call sites moved to the wrapper.
- **챗과 요약 모델을 Claude Sonnet 5.5로 전환** (ADR-0023): `BEDROCK_CHAT_MODEL_ID` 기본값이 `global.anthropic.claude-sonnet-5-5`이고, 새 환경 변수 `GCC_SONNET_EFFORT`(기본 `low`)가 생각 깊이를 정한다. `api/services/bedrock.py`는 sampling 파라미터를 보내지 않고, 글을 `text_of()` / `stream_text()`로 읽고, `StreamedMessage`가 도구 루프에서 reasoning 블록을 그대로 다시 보낸다. 호출 지점 여섯 곳을 래퍼로 옮겼다.
- **`/api/chat` turn contract**: `result` carries `stop_reason` and `stop_note`; the per-turn `trace` replaces the global last-10 buffer; a blocked input reaches neither the model nor AgentCore Memory; tools run only on `stop_reason == 'tool_use'`; a Bedrock failure ends the turn with `bedrock_error` instead of failing the stream. `message` is 1–4,000 characters, `history` is sanitised server-side.
- **`/api/chat` 턴 계약**: `result`에 `stop_reason`과 `stop_note`가 들어가고, 턴별 `trace`가 전역 최근 10건 버퍼를 대신한다. 차단된 입력은 모델과 AgentCore Memory를 호출하지 않는다. 도구는 `stop_reason == 'tool_use'`일 때만 실행한다. Bedrock 호출 실패는 스트림 실패가 아니라 `bedrock_error`로 턴을 끝낸다. `message`는 1–4,000자이고 `history`는 서버에서 정리한다.
- **Web UI rebuilt on one token system** (ADR-0024): graphite `ink` ramp, one GS Caltex navy accent, `ok`/`warn`/`bad` status colours, IBM Plex Sans KR / Mono, component classes in `globals.css`. Every page starts with one 56px header row; the 14 scenario pages follow the `app/payment/page.tsx` template. Palette hues, gradients, glows, emoji labels, tracked uppercase labels and decorative pulses are gone; copy states what the API does and reads counts from responses. Method: unslop by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), CC BY 4.0.
- **웹 화면을 토큰 체계 하나로 다시 조립** (ADR-0024): graphite `ink` ramp, GS칼텍스 남색 계열 accent 하나, 상태색 `ok`/`warn`/`bad`, IBM Plex Sans KR / Mono, `globals.css`의 컴포넌트 클래스. 모든 페이지가 56px 헤더 한 줄로 시작하고 시나리오 14개가 `app/payment/page.tsx` 구조를 따른다. Tailwind 팔레트 색, gradient, glow, emoji 레이블, 자간을 벌린 대문자 레이블, 장식용 pulse를 제거했고, 문구는 API가 하는 일만 말하며 건수는 응답에서 읽는다. 방식은 Damir Sokolovsky([@heydamir](https://x.com/heydamir))의 unslop(CC BY 4.0)이다.

### Added
- **Stop button and newest-run-wins on every stream**: `useSseRun()` (scenario streams) and `useChat()` (Cally) own start, progress, stop and failure. A stopped run keeps what arrived; a late event of an older run is dropped.
- **모든 스트림에 중단 버튼과 최신 실행 우선**: `useSseRun()`(시나리오 스트림)과 `useChat()`(Cally)이 시작, 진행, 중단, 실패를 맡는다. 중단하면 그때까지 온 내용을 유지하고, 이전 실행의 늦은 이벤트는 버린다.
- **One chat implementation for `/chat`, `/cally` and the station helper**: shared thread, composer (Enter sends, IME-safe, 4,000-character limit) and tool panel; only turns that ended with `end_turn` are replayed as context; switching department in another tab no longer clears a conversation.
- **`/chat`, `/cally`, 주유소 도우미가 챗 구현 하나를 사용**: 스레드, 입력창(Enter 전송, 한글 조합 중 전송 방지, 4,000자 제한), 도구 패널을 공유한다. `end_turn`으로 끝난 턴만 맥락으로 다시 보내고, 다른 탭에서 부서를 바꿔도 대화가 지워지지 않는다.
- **`tests/api/test_web_contract.py`**: ties `web/lib/{personas,scenarios,ontology-meta,standards,input-limits,use-chat,chat-samples}.ts` to `PERSONA_REGISTRY`, `_TYPE_REGISTRY`, `data/schemas.py`, `opinet_codes.yaml`, the API's `Field(max_length)` values and `TOOL_SPECS`.
- **`tests/api/test_web_contract.py`**: `web/lib/`의 미러 파일을 `PERSONA_REGISTRY`, `_TYPE_REGISTRY`, `data/schemas.py`, `opinet_codes.yaml`, API의 `Field(max_length)` 값, `TOOL_SPECS`와 대조한다.
- Tests for the Sonnet 5.5 request shape, reasoning replay, stop reasons, guardrail verdicts, tool-result bounding, ingest counts and the SSE failure event.
- Sonnet 5.5 요청 형식, reasoning 재전송, stop reason, 가드레일 판정, 도구 결과 크기 제한, 적재 건수, SSE 실패 이벤트 테스트.
- **Graph views laid out around the anchor**: `lib/graph-layout.ts` puts the selected node in the middle, incoming neighbours on the left and outgoing on the right; node colour and shape encode the domain, labels stay on, and the legend lists the classes in view with counts. `/meta` gains a schema graph of the 25 classes and 31 relations.
- **앵커 중심 그래프 배치**: `lib/graph-layout.ts`가 선택한 노드를 가운데, 들어오는 이웃을 왼쪽, 나가는 이웃을 오른쪽에 둔다. 노드의 색과 모양이 도메인을 나타내고 레이블을 항상 표시하며, 범례에 화면 안 클래스와 수를 적는다. `/meta`에 클래스 25개와 관계 31개의 스키마 그래프를 추가했다.
- `useSseRun(phaseLabels)` takes a page's own phase wording, so pages no longer rewrite the chip list themselves.
- `useSseRun(phaseLabels)`가 페이지 고유의 단계 문구를 받는다. 페이지가 칩 목록을 직접 다시 만들지 않는다.

### Fixed
- **Guardrail findings were always `unknown`**: the code read `topic` where the API returns `name`. `guardrails.check()` now reports topic, content-filter and PII findings, tells a block from masking, and says when the check itself failed.
- **가드레일 결과가 항상 `unknown`이던 문제**: API는 `name`을 주는데 코드가 `topic`을 읽었다. `guardrails.check()`가 토픽, 콘텐츠 필터, PII 결과를 보고하고, 차단과 마스킹을 구분하고, 검사 자체가 실패한 경우를 알린다.
- **Home and ops node counts**: `ingest_counts()` counted labels that do not exist (`SurveyResponse`, `CampaignSms`) and only part of the registry. It now counts all 25 classes by their Neptune label, in parallel, with a 60s cache.
- **홈과 운영 콘솔의 노드 수**: `ingest_counts()`가 없는 라벨(`SurveyResponse`, `CampaignSms`)과 레지스트리 일부만 세고 있었다. 25개 클래스를 Neptune 라벨로 병렬 조회하고 60초 캐시한다.
- **Stream failures leaked exception text** (endpoints, ARNs) to the browser: `final {ok: false}` now carries a fixed sentence and `error_type`.
- **스트림 실패 시 예외 원문(엔드포인트, ARN)이 브라우저로 전달되던 문제**: `final {ok: false}`가 고정 문장과 `error_type`만 보낸다.
- **A long chat answer held the event loop**: the chat generator is synchronous and `stream_phases` now iterates it in a worker thread.
- **긴 챗 답변이 이벤트 루프를 점유하던 문제**: 챗 generator가 동기 함수이고 `stream_phases`가 이를 worker thread에서 실행한다.
- Free-text inputs are bounded (`/api/chat` message 4,000, `/api/search` query 500, `size` 1–50) and the web sets the same `maxLength`, so a 422 no longer reaches the screen.
- 자유 입력에 길이 제한을 두었다(`/api/chat` message 4,000자, `/api/search` query 500자, `size` 1–50). 웹이 같은 값을 `maxLength`로 걸어 422가 화면에 나오지 않는다.
- Chat copy listed tools that do not exist and guardrail topics that are not configured; sample questions named ids missing from the graph.
- 챗 화면 문구가 없는 도구와 설정되지 않은 가드레일 토픽을 나열하고, 예시 질문이 그래프에 없는 id를 쓰던 문제.
- **Ops tool-call log showed `?` for the time**: the page read `ts`, `session_id` and `actor_id`, none of which the buffer held. Each call now records `ts`; `/api/ops/live/trace` takes `?limit=` (1–200) and returns `total`, so the overview panel that polls every 3s reads 20 calls, not 100 full results.
- **운영 콘솔의 도구 호출 기록이 시각을 `?`로 표시하던 문제**: 화면이 버퍼에 없는 `ts`, `session_id`, `actor_id`를 읽었다. 호출마다 `ts`를 기록하고, `/api/ops/live/trace`가 `?limit=`(1–200)을 받아 `total`을 함께 돌려준다. 3초마다 읽는 개요 패널은 결과 전체 100건이 아니라 20건만 읽는다.
- Ops pages: `/ops/constructor` passed as a known area, CloudFront `InProgress` was shown in the error colour, an empty eval result read as "0% pass", and the memory panel showed values the API does not return.
- 운영 화면: `/ops/constructor`가 알려진 영역으로 통과하던 것, CloudFront `InProgress`가 오류색으로 보이던 것, 평가 결과가 없을 때 "0% 통과"로 표시되던 것, 메모리 패널이 API가 주지 않는 값을 보여 주던 것을 고쳤다.
- **Cluster labels shifted by one when the model wrote a preamble**: labels were read by line position, so an opening sentence became cluster 1 and the last label was dropped. `parse_cluster_labels()` reads each `N. label` line by its number; a cluster the answer does not name is `예비 N`. These labels are what write-back stores on Cluster nodes.
- **모델이 머리말을 쓰면 클러스터 라벨이 한 칸씩 밀리던 문제**: 라벨을 줄 순서로 읽어서 첫 문장이 1번 군집의 라벨이 되고 마지막 라벨이 빠졌다. `parse_cluster_labels()`가 `N. 라벨` 줄을 번호로 읽고, 답에 없는 군집은 `예비 N`으로 둔다. write-back이 Cluster 노드에 기록하는 값이 이 라벨이다.
- **Campaign ROI called its estimate "Bayesian"**: the calculation is the campaign aggregates' mean conversion rate times a coupon-amount multiplier, with a normal distribution assumed for the chart; segment and duration are not used. Chart titles, the tool note, the summary instruction and README now say so.
- **캠페인 ROI가 추정을 "Bayesian"이라고 부르던 문제**: 실제 계산은 캠페인 집계 평균 전환율에 쿠폰 금액 배수를 곱한 것이고, 차트 분포는 정규분포를 가정한다. 세그먼트와 기간은 계산에 쓰지 않는다. 차트 제목, 도구 note, 요약 지시문, README를 이에 맞게 고쳤다.
- More bounded inputs: `/api/weather` `nl_query` 500, `/api/compliance` `marketing_action` 500, `/api/journey` and `/api/external-signal` `cust_id` 64 characters. `web/lib/input-limits.ts` mirrors them and the contract test checks both sides and the 422.
- 길이 제한 추가: `/api/weather`의 `nl_query` 500자, `/api/compliance`의 `marketing_action` 500자, `/api/journey`와 `/api/external-signal`의 `cust_id` 64자. `web/lib/input-limits.ts`가 같은 값을 갖고, contract 테스트가 양쪽 값과 422를 확인한다.
- A failed request showed the raw response body (`요청 실패 (405) {"detail": …}`): `httpErrorMessage()` shows a fixed sentence per status and only a string `detail`.
- 요청 실패 시 응답 원문(`요청 실패 (405) {"detail": …}`)이 화면에 나오던 문제: `httpErrorMessage()`가 상태별 고정 문장을 쓰고 `detail`은 문자열일 때만 붙인다.
- Every page preloaded about 189 Korean font subset files: `preload: false` on IBM Plex Sans KR leaves 2 preload links, and the browser fetches only the subsets the page's text needs.
- 페이지마다 한글 글꼴 subset 파일을 189개가량 preload하던 문제: IBM Plex Sans KR에 `preload: false`를 설정해 preload 링크가 2개가 되었고, 브라우저는 화면 글자에 필요한 subset만 받는다.
- Object explorer lists 100 rows per class (was 30); weather sample questions ask only what the API computes; guided-tour and scenario descriptions match what each page does.
- 객체 탐색 목록을 클래스당 100행으로 늘렸다(기존 30행). 날씨 예시 질문은 API가 계산하는 것만 묻고, 가이드 투어와 시나리오 설명을 각 페이지가 실제로 하는 일에 맞췄다.
- **The web image shipped the host's `node_modules` and `.next`**: the build context is the repo root, so `web/.dockerignore` was never read and `COPY web/ .` overwrote the `npm ci` result. `web/Dockerfile.dockerignore` now limits the context to `web/` without the host install and build output (context 900MB+ to 14MB). The Dockerfile also takes `NEXT_PUBLIC_APP_VERSION` as a build argument, which the docs already told you to pass.
- **웹 이미지에 호스트의 `node_modules`와 `.next`가 들어가던 문제**: 빌드 컨텍스트가 저장소 루트여서 `web/.dockerignore`가 읽히지 않았고, `COPY web/ .`이 `npm ci` 결과를 덮어썼다. `web/Dockerfile.dockerignore`가 컨텍스트를 호스트 설치물과 빌드 출력을 뺀 `web/`로 제한한다(컨텍스트 900MB 이상에서 14MB). 문서가 이미 넘기라고 적어 둔 `NEXT_PUBLIC_APP_VERSION` build argument도 Dockerfile이 받는다.

### Documentation
- ADR-0023 (Claude Sonnet 5.5 + effort), ADR-0024 (web token system and shared run model).
- `web/CLAUDE.md` rewritten (design rules, page template, run model); root and `api/CLAUDE.md`, README env tables, `docs/api-reference.md` (chat events, search body), `.env.example`, onboarding and Runbook 03 updated.
- `docs/api-reference.md`: the scenario C–N tables listed routes that do not exist (`GET /api/journey/{cust_id}`, `GET /api/cluster/summary` and others). Rewritten from the routers: stream and JSON path per scenario, body fields and bounds; the object-explorer table lists all five routes; the error section describes the responses the API returns (401 `error`, 404/422 `detail`).
- `docs/api-reference.md`: 시나리오 C–N 표가 없는 경로(`GET /api/journey/{cust_id}`, `GET /api/cluster/summary` 등)를 적고 있었다. 라우터 코드 기준으로 시나리오별 스트림과 JSON 경로, body 필드와 제한 값을 다시 적었다. 객체 탐색 표에 경로 다섯 개를 모두 적고, 오류 구역은 API가 실제로 돌려주는 응답(401 `error`, 404와 422 `detail`)을 설명한다.

## [Unreleased] — 2026-06-09

### Changed
- **schema.ttl SSoT 생성 전환** (ADR-0020): retail/mfg 제조 22클래스 → GCC 25클래스 + 31관계 + 146 datatype property. `ontology/schema.ttl` 은 이제 `data/schemas.py`(SSoT)에서 `ontology/generate_schema_ttl.py` 로 결정적 생성 — 손편집 금지, `--check` 게이트 + `test_schema_is_fresh` 로 드리프트 차단. `tests/ontology/test_schema_ttl.py` SSoT-pinned 강화, `api/routers/ops.py` 데모 stub GCC 도메인 재작성, CI `compileall` 이 `ontology/` 포함.
- **schema.ttl pivot** (ADR-0020): `ontology/schema.ttl` is now generated from `data/schemas.py` (25 classes / 31 relations / 146 datatype props) rather than hand-authored; drift is blocked by a freshness test and the generator's `--check` gate.

### Removed
- **pre-pivot 제조 잔재 18 파일** (ADR-0021): `data/public/`(mfg 표준 로더, 깨진 import) · `data/synthetic/{telemetry,maintenance,customers}.py` · `ontology/adapters/` · `data/load_graph.py` 및 전용 테스트 제거. 라이브 경로 미사용·import 깨짐 확인 후 삭제.
- **pre-pivot manufacturing leftovers** (ADR-0021): removed 18 dead/broken files (mfg standard loaders, mfg synthetic generators, legacy graph loader) plus their tests.

### Fixed
- **Object Explorer 관계도 복구** (ADR-0022): offer/coupon 노드가 잘못된 합성 pk(=campaign_cd)로 MERGE되어 엣지가 orphan에 붙던 문제 — NODE_MAP pk를 자연키(offer_cd/coupon_no)로 정렬, `_TYPE_REGISTRY` id_prop 동기화, PRICED_AT를 합성 price_id 매칭 transform으로. 엣지 적재기는 MERGE-MERGE 유지(orphan 박멸은 키 정렬이 담당; MATCH-MATCH는 t4g.medium OOM으로 기각). 추가로 gas_station 리스트에 `WHERE opinet_no IS NOT NULL` 필터로 합성 store_cd AT-orphan 스텁을 비파괴 차단. 정렬 불변식 테스트 9종 + 검증 스크립트 `scripts/probe_object_edges.py` + 재적재 Runbook 06 추가.
- **Object Explorer empty relationship graph** (ADR-0022): aligned node MERGE pk with edge match-fields (offer_cd/coupon_no/price_id) so MERGE attaches edges to the full node instead of orphan stubs; kept MERGE-MERGE endpoints (MATCH-MATCH OOMs Neptune t4g.medium for two-large-label edges); filtered gas_station list on `opinet_no IS NOT NULL` to hide synthetic-store_cd AT-orphan stubs. Requires a Neptune edge reload (Runbook 06) to take effect on live data.

### Security
- **IAM task role scope-down** (ADR-0014): NeptuneFullAccess + `bedrock:*` + `aoss:*` 제거 → 명시 ARN (cluster ARN / inference-profile + foundation-model ARN 패턴 / collection ARN).
- **DEMO_PUBLIC_MODE prod guard** (ADR-0015): `-c stage=prod` 시 환경변수 미생성 → fail-closed.
- **Lambda@Edge DEMO bypass** (ADR-0017): `USER_POOL_ID` 빈 값 시 모든 request pass-through. 운영 모드는 `.env` 채우고 redeploy.
- **CloudFront Prefix List SG ingress** (ADR-0019): `com.amazonaws.global.cloudfront.origin-facing` (pl-22a6434b) port 80 만 — 옛 구성에 누락된 prefix list 보강.

### Infrastructure
- **AOSS VPCE hardening — retail VPCE 재사용** (ADR-0016): AOSS 의 *VPC 당 1 VPCE 제한* 발견. retail PoC 의 `vpce-0d638a0ed56410be0` 에 gcc-os-sg 추가 + GCC network policy 의 collection 만 `AllowFromPublic: false` + `SourceVPCEs`. Dashboard 는 운영 디버깅용 `AllowFromPublic: true` 유지.
- **Wildcard cert import** (ADR-0018): `*.whchoi.net` cert 를 `fromCertificateArn` 으로 import — DNS validation 우회. 도메인 alias 는 외부 active zone 의 stale CNAME 충돌 시 *분리 deploy* 패턴.
- **Lambda@Edge synth-time string replace** (ADR-0017): `process.env.COGNITO_USER_POOL_ID` 를 source 에 string replace 후 fromAsset 으로 deploy (runtime env var 미지원 우회).
- **ECR repo import**: `Repository.fromRepositoryName` 으로 import — RETAIN 으로 살아남은 repo 와 충돌 회피.
- **cdk.json `requireApproval: "never"`**: `yes |` pipe 대체 — 표준 CDK 자동 승인 방식.
- **새 인프라 식별자**: CloudFront `drgcjkihqi37f.cloudfront.net` (E2KI5SBELKE0PU), Cognito user pool `us-east-1_7QQGUrp3C`, AlbSg `sg-0aeeefd52ce6cedb0`, AppSg `sg-0954678996ae100d9`.

### Documentation
- 6 신규 ADR (0014-0019) — IAM scope-down / DEMO guard / AOSS Deferred / Lambda@Edge / Wildcard cert / Public ALB Prefix List.
- 2 신규 ADR (0020-0021) — schema.ttl SSoT 생성 / 제조 잔재 제거.
- `ontology/CLAUDE.md` 전면 재작성 (실제 레이아웃·persona SSoT·schema.ttl 생성기), root/`data/CLAUDE.md` 드리프트 정정.
- Root CLAUDE.md, infra-cdk/CLAUDE.md, docs/architecture.md (KR/EN), docs/runbooks/02-add-custom-domain.md, README.md 갱신.

## [1.0.0] — 2026-05-09

### Added — first PoC release

**Infrastructure**
- 6-stack CDK (network imports retail VPC; data/ai/compute/edge/observability are GCC-only) deployed in account 123456789012.
- ECR images (api + web ARM64) on ECS Fargate Graviton, 2/2 each.
- Lambda@Edge Cognito JWT verification (RS256 + 10-min JWKS TTL cache, Plan 5 Task 5.5.1).
- Custom domain runbook `docs/runbooks/02-add-custom-domain.md` with safe Cognito callback merge + rollback procedure.

**Data** (~1.4M nodes / partial edge load, see Plan 4 hybrid traversal note)
- Real cohort: coupon-only 500 + sales-only 17 + deep-history 16 + 약관 500 + 소비지수 287 + 앱 352 + 설문 25,961.
- Synthetic: lookalike-syn ~50,000 + PM+M 92 RON 250 seeds + 디젤→premium 250 seeds.
- External: 기상청 단기예보 17-시도 daily ETL (ADR 0005 — 6h TTL cache) + opinet 1년치 ETL stub (Plan 5 Task 5.6.1).
- 25 classes + 31 relations + `ontology/standards/opinet_codes.yaml`.
- Customer 15 핵심 속성 (DW_CU_CUST_MAST 청사진).
- ADR 0004 — `Customer.data_depth` 4단계 cohort tagging.

**Scenarios** (14 — A–N)
- A 의미 검색 (BM25 Nori + Cohere KNN, RRF, rerank-v3, 1-hop Cytoscape subgraph)
- B 마케터 챗 (Bedrock Converse 다회차 + AgentCore Memory + 10 도구, Tool dispatcher = `api/services/agent.py`)
- C MD 인사이트 (Code Interpreter matplotlib NanumGothic + Sonnet 한국어 요약)
- D 페르소나 매칭 (PERSONA_REGISTRY × KPI weights — ADR 0007)
- E 클러스터링 KMeans 6 + LLM 라벨링
- F 룩어라이크 (lookalike_expand)
- G 캠페인 ROI 시뮬 + Bayesian 분포 차트
- H 주유소 지도 (시도 choropleth)
- I 약관·가드레일 (TermAgreement + Bedrock Guardrails)
- J 외부 시그널 융합 (현대카드·앱·설문·날씨)
- K Outlier (PM+M 92 RON DIY · 디젤→premium 전환) — PDF 3페이지 시그니처
- L 결제·가격·채널 매트릭스
- M 고객 통합 여정 timeline (App+Tx+Term+Coupon + 유종 전환) — PDF 3페이지 시그니처
- N 날씨 × 주유 (기상청 join + 산점도)
- 70+ wow 평가 케이스 (시나리오 × 페르소나 매트릭스).

**Operations / Meta / UI** (Plan 5)
- 25 클래스 객체 탐색기 (검색·페이지네이션·디테일·1-hop subgraph) — `web/app/objects/[type]/`, `web/app/objects/[type]/[id]/`.
- 메타 페이지 3 탭 (ER · Standards · Validation 검증 리포트) — `/api/ontology/{schema,standards,validation}`.
- 운영 콘솔 5 패널 (적재·가드레일·메모리·평가·트레이스) — `/api/ops/live/*` + 5 panel components.
- GuidedTourGcc (5 페르소나 × 14 시나리오 추천 카드 — ADR 0008).
- DataSourceBadge (real/synthetic/external 출처 명시).
- harness-eval nightly README badge automation (`scripts/run_harness_eval.sh` + `.github/workflows/harness.yml`).

**ADRs** 0001 (retail VPC import) · 0002 (domain deferred) · 0003 (bulk loader IAM) · 0004 (cohort data_depth) · 0005 (KMA API cache) · 0006 (tool specs design) · 0007 (persona registry SSOT) · 0008 (guided tour design).

**Tests** CI 4-job 그린 (~50+ tests) + harness baseline 7.5/B (target ≥7.5/B reached).
**Docs** README 한·영 + CLAUDE.md + SECURITY.md (Plan 1–5 통합) + 8 ADR + 2 runbook.

## [Unreleased]

### Added
- Initial fork from `ontology-for-mfg` with `ontology-for-retail` overlay (CI 4-job, eval template, ADR template, harness-eval baseline).
- Design spec: `docs/superpowers/specs/2026-05-08-ontology-gcc-design.md` (14 scenarios A-N, 25 classes, 5 부서 페르소나).
- 5 implementation plans: `docs/superpowers/plans/2026-05-08-plan{1..5}-*.md`.
- Phase 0 Bootstrap (Plan 1 Tasks 0.1~0.8): mfg directory copy, mfg→gcc identifier rename, CI workflow, harness-eval baseline, .claude harness, CLAUDE.md (~280 line), bilingual README, SECURITY/.env/.editorconfig/.mcp.json/requirements-dev.
- Phase 1 Infrastructure deploy complete: 6-stack CDK live in account 123456789012 (network imports retail VPC).
- ECR images pushed (api + web ARM64); ECS services running 2/2 each.
- Cognito users provisioned (admin@whchoi.net, demo@whchoi.net / `<DEMO_PASSWORD>`).
- CloudFront `https://d2vtgoziwcvh15.cloudfront.net/` returns 200/307 (Phase 1 acceptance: empty home reachable).

### Notes
- raw_data/ (PII inputs) is gitignored. Stored separately in KMS-encrypted S3.
- Phase 1 (Infrastructure) — 6-stack CDK with retail VPC import — complete.

### Phase 2 Data Pipeline ✅ (2026-05-09)
- raw_data 11 files uploaded to s3://ontology-gcc-dev-raw-docs-123456789012/raw_data/.
- api Docker image rebuilt + pushed (Plan 2 code: data/external, data/loader, data/load, api/services/cohort, /api/objects 25-class).
- Bulk Loader fallback (data/loader/cypher_bulk.py) — openCypher UNWIND MERGE batches via SigV4 — used when CSV format doesn't fit.
- ECS one-shot task ran loader: **869,648 nodes merged** to Neptune.
- Cohort verified: Customer 50,517 (500 real + 17 sales-only + 50K lookalike-syn), FuelTransaction 556,712, GasStation 31,109, Campaign 137, Coupon 997, CouponUse 5,278, Term 0/12, TermAgreement 17,615, AppEvent 121,700, ConsumptionIndex 287, Persona 5, Cluster 6, Segment 20, Member 50,517, CampaignSMS 34,250, CampaignAggregation 137.
- Some classes show 0 — to be addressed in Plan 5 polish: Term (no separate generator output), FuelPrice (real 6일/synthetic 1년 generator output mismatch), TimeSlot (5 fixed not in pipeline), Survey anonymous 25,946 (load filter).
- KMA ETL deferred — no API key registered yet.
- PM+M 92 RON detection + cohort breakdown verification deferred to Plan 3 (requires functional api/services/neptune.py).

### Phase 3 Vertical Slice ✅ (2026-05-09)
- Common services: bedrock (Converse+embed+rerank), opensearch (RRF K=60), persona (5 부서 SSOT + ADR 0007), sse, guardrails, neptune (botocore SigV4 openCypher).
- 시나리오 A search: search_pipeline (embed → BM25+KNN+RRF → rerank → 1-hop subgraph) + /api/search + /api/search/stream (SSE) + web/app/search/ + 5 wow cases.
- AgentCore Memory + Code Interpreter (NanumGothic) wrappers.
- 시나리오 B chat agent: TOOL_SPECS 10 tools + ADR 0006 + 10 tool modules + /api/chat (Converse 다회차 + Guardrail + Memory + tool dispatch trace) + 4 chat UI components (ChatThread, ToolCallPanel, PersonaSwitchGcc, page.tsx) + 5 wow cases.
- behavior_change_detect tool: PDF 3페이지 시그니처 (PM+M 92 RON DIY + 디젤→premium 전환). Property-based cust_id/store_cd join — Plan 2 loaded nodes only, no edges.
- PM+M detection verified: **28,798 customers** with both premium and regular fuel transactions (well above ≥250 threshold).
- ECR images rebuilt + pushed (api edd49a0 / web f6aa01d), ECS rolled, /healthz 200, /api/personas 401 (Cognito-protected as designed).

### Phase 4 12 시나리오 (C~N) ✅ (2026-05-09)
- C 인사이트 (Code Interpreter matplotlib NanumGothic + Sonnet 요약)
- D 페르소나 매칭 (PERSONA_REGISTRY × KPI weights)
- E 클러스터링 KMeans 6 + LLM 라벨링 (PDF Scenario 2)
- F 룩어라이크 (lookalike_expand tool)
- G 캠페인 ROI 시뮬 + Bayesian 분포 차트
- H 주유소 네트워크 지도 (시도 choropleth) — KOSTAT GeoJSON placeholder; load real shapes in Plan 5 polish
- I 약관·가드레일 (TermAgreement + Bedrock Guardrails) — uses graph traversal (AGREED_TO + FOR edges loaded)
- J 외부 시그널 융합 (현대카드·앱·설문·날씨) — uses graph traversal (HAS_INDEX + USED_APP + ANSWERED edges loaded)
- K Outlier (PM+M 92 RON DIY · 디젤→premium 전환) — PDF 3 시그니처
- L 결제·가격·채널 매트릭스
- M 고객 통합 여정 timeline (App+Tx+Term+Coupon + 유종 전환) — PDF 3 시그니처
- N 날씨 × 주유 (기상청 join + 산점도)
- 60 신규 wow cases (12 시나리오 × 5 페르소나)
- KoreaChoropleth, JourneyTimeline, ChartImage, WeatherOverlay 컴포넌트
- 12 라우터 + 12 페이지 + 4 전용 서비스 (insights/cluster/journey/weather pipelines)
- Hybrid graph traversal: where edges loaded (REFUELED, AGREED_TO, FOR, USED_APP, ANSWERED, IS_MEMBER, HAS_INDEX) prefer graph; otherwise property-join fallback. Plan 5 polish: load remaining 24 edge types.
- ECR images rebuilt + pushed (api f1fc29a / web f1fc29a), ECS rolled to ontologygccdevcomputeApiTask02010DB0 / ontologygccdevcomputeWebTask08E5C83F (latest revision).
