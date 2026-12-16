# ADR 0025 — 운영 화면은 읽은 것만 표시하고 배포 구성을 지도로 보여 준다

- Status: Accepted
- Date: 2026-12-15
- Deciders: 개발팀
- Tags: ops, api, web, iam, infra
- Related: [ADR-0014](0014-iam-scope-down-task-role.md), [ADR-0015](0015-demo-public-mode-prod-guard.md), [ADR-0017](0017-lambda-edge-synth-time-replace-demo-bypass.md), [ADR-0024](0024-web-token-system-and-shared-run-model.md)

## Context

운영 화면(`/ops`)을 점검해 다음을 확인했다.

- `GET /api/ops/{area}`는 코드에 고정된 값을 실제 기록처럼 반환했다. 적재 건수, 가드레일 차단 수, 메모리 세션, 평가 결과가 모두 `api/routers/ops.py`에 적힌 숫자이거나 난수였다.
- `GET /api/ops/resources`는 읽기에 실패하면 기본값을 반환해 화면이 0이나 빈 값을 실제 상태처럼 표시했다. CloudFront 배포를 `ListDistributions`로 찾았는데, 이 호출은 계정의 모든 배포를 origin header와 함께 반환하므로 다른 프로젝트의 `X-Origin-Verify` 값이 API 프로세스에 들어온다. 응답에는 Neptune endpoint와 버킷 이름(계정 ID 포함)이 들어 있었다.
- API 태스크 role에는 이 읽기에 필요한 describe 권한이 없었다(ADR-0014에서 범위를 줄였다). 화면은 대부분의 항목을 읽지 못했다.
- 배포 구성과 요청이 처리되는 순서를 설명하는 화면이 없었다. 문서의 그림은 코드와 따로 유지되어 값이 달라져 있었다.
- 시나리오 스트림 13개가 `async def` 안에서 동기 boto3 호출을 실행해 스트림 하나가 이벤트 루프 전체를 막았다. router import가 실패해도 `/healthz`는 200을 반환해 route가 빠진 태스크가 서비스에 들어갔다. 컨테이너는 root로 실행되었다.
- 인증 미들웨어와 로그인 route는 환경 변수가 없을 때 같은 계정의 다른 프로젝트 사용자 풀을 기본값으로 썼다. Lambda@Edge는 로그인하지 않은 요청을 `/auth/login`으로 보냈는데 ALB는 `/api/*`만 api 서비스로 보내므로 그 경로는 web 서비스가 받는다.

자매 데모 `ontology-for-mfg`가 2026-12-14와 12-15에 같은 문제를 정리하면서 운영 화면의 읽기 규칙을 정했다.

## Decision

운영 화면은 API가 실제로 읽은 값만 표시한다. 읽지 못한 값은 이유와 함께 빈 채로 두고 0이나 기본값으로 바꾸지 않는다.

**읽기 규칙** (`api/services/infra_status.py`, `api/services/store_contents.py`)

- 자원 하나에 읽기 한 번이다. 읽기는 병렬로 실행하고 전체에 12초 제한을 둔다. 결과는 태스크마다 보관한다(자원 상태 30초, 저장소 내용 60초).
- 그룹(컴퓨트, 그래프, 검색, 엣지, 인증, 스토리지)은 각자 응답한다. 실패한 읽기는 `error`에 이유 다섯 가지 중 하나를 적고 필드를 비운다: `access_denied`, `not_configured`, `not_found`, `unreachable`, `error`.
- 응답에는 이름과 상태만 넣는다. ARN, endpoint, 계정 ID, 사용자 풀 ID, 가드레일 ID, 배포의 origin 설정은 넣지 않는다. 버킷은 역할 이름(`raw-docs`, `uploads`, `synthetic-data`)으로 표시한다.
- CloudFront 배포는 자기 ID로 `GetDistribution`만 호출한다. ID는 EdgeStack이 SSM parameter `/<prefix>/edge/distribution-id`에 기록한다.
- `GET /api/ops/{area}`의 고정 응답을 삭제했다. 화면은 `/api/ops/live/*`만 읽는다.

**권한** (`infra-cdk/lib/compute-stack.ts`, `infra-cdk/lib/edge-stack.ts`)

- API 태스크 role에 이 배포의 자원만 읽는 권한을 준다. ComputeStack이 `ecs:DescribeServices`(서비스 두 개의 ARN), `rds:DescribeDBClusters`와 `rds:DescribeDBInstances`(Neptune 클러스터와 그 인스턴스), `aoss:BatchGetCollection`(조건 `aoss:collection`), `cloudwatch:GetMetricData`를 준다. EdgeStack이 `cloudfront:GetDistribution`(이 배포), `cognito-idp:DescribeUserPool`(이 사용자 풀), `ssm:GetParameter`(배포 ID parameter)를 준다.
- `cloudwatch:GetMetricData`는 resource-level permission이 없어 `Resource: "*"`다.
- `tests/infra/test_status_read_grants.py`가 상태 읽기의 boto3 호출과 CDK의 action 목록이 같은지 확인한다.

**아키텍처 지도** (`web/lib/architecture-flow.ts`, `/ops/architecture`)

- 구성 요소 17개, 연결 19개, 흐름 6개(요청 경로, 로그인, 대화형 에이전트, 하이브리드 검색, 시나리오 스트림, 데이터 적재)를 데이터로 적고 SVG로 표시한다. 노드의 현재 값은 `/api/ops/resources`에서 읽는다.
- 지도에 적힌 값(입력 길이, 도구 수, 적재 클래스 수, 쿠키 이름, 인증 경로, 파일 경로)은 `tests/api/test_web_contract.py`가 코드와 대조한다. 모델 이름은 문구에 적지 않고 API가 반환한 모델 ID를 데이터로 표시한다.

**함께 정리한 동작**

- 시나리오 스트림은 threadpool에서 실행한다(`api/services/sse.py`). Neptune HTTP 연결은 worker thread마다 재사용한다.
- router import가 하나라도 실패하면 `/healthz`가 503을 반환한다. ECS 서비스에는 deployment circuit breaker를 켜 health check를 통과하지 못한 배포를 이전 배포로 되돌린다.
- 인증에는 기본 사용자 풀이 없다. 데모 모드가 아니고 사용자 풀 설정이 없으면 미들웨어가 503을 반환한다. 로그인 route는 설정이 없으면 503을 반환하고, 로그인 시작 시 `state`를 발급해 콜백에서 확인한다.
- Lambda@Edge는 `/api/auth/login`으로 보내고 `/api/auth/*`와 `/healthz`를 통과시킨다. Cognito 앱 클라이언트의 콜백 주소는 `/api/auth/callback`이다.
- AgentCore Memory는 설정된 ID가 AiStack의 placeholder면 설정하지 않은 것으로 처리한다. ID가 있을 때는 첫 호출 실패의 이유를 한 번 기록하고 그 프로세스에서 끈다. Code Interpreter는 이 배포에 연결되어 있지 않아 AWS를 호출하지 않고, 차트와 클러스터링은 API 컨테이너에서 계산한다. 운영 화면은 두 항목의 이 상태를 그대로 표시한다.
- API와 web 이미지는 root가 아닌 사용자로 실행한다(API uid 10001, web `node`).

## Alternatives Considered

- **읽기 실패를 0이나 기본값으로 표시** — 화면이 단순하다. 읽지 못한 것과 실제로 0인 것을 구분할 수 없어 운영자가 잘못된 상태를 믿는다.
- **`cloudfront:ListDistributions`와 `cognito-idp:ListUserPools`로 자원 찾기** — parameter가 필요 없다. 계정의 다른 프로젝트 자원과 origin header 값이 API 프로세스에 들어온다.
- **CloudFront와 Cognito 권한을 ComputeStack에서 ARN 패턴으로 주기** — 스택 하나에 권한이 모인다. ComputeStack은 EdgeStack보다 먼저 만들어져 배포 ID를 알 수 없으므로 `distribution/*`로 줘야 하고, 그러면 계정의 모든 배포를 읽는 권한이 된다.
- **아키텍처를 그림 파일로 유지** — 만들기 쉽다. 코드가 바뀌어도 그림은 그대로이고 테스트할 수 없다.
- **현 상태 유지** — 고정 값이 실제 기록처럼 보이는 문제와 다른 프로젝트의 비밀 값이 읽히는 문제가 남는다.

## Consequences

### Positive

- 화면의 값은 모두 그 시점에 읽은 것이다. 읽지 못한 항목은 이유가 화면에 있다.
- API 프로세스가 다른 프로젝트의 CloudFront origin header를 읽지 않는다.
- 지도의 값이 코드와 달라지면 pytest가 실패한다.
- route가 빠진 이미지는 서비스에 들어가지 않고 배포가 이전 태스크로 돌아간다.

### Negative

- CDK를 배포하기 전에는 태스크 role에 새 권한이 없어 `/ops/resources`의 컴퓨트, 그래프(클러스터 상태), 검색(컬렉션 상태), 엣지, 스토리지 그룹이 「권한 없음」으로 표시된다. 화면은 이 상태를 오류가 아닌 이유로 보여 준다. 2026-12-16에 compute와 edge 스택을 배포한 뒤로 이 그룹들은 값을 읽는다. 인증 그룹은 데모 모드에서 「설정 없음」이다.
- `cloudwatch:GetMetricData`는 계정의 모든 metric을 읽는 권한이다.
- 고정 응답을 삭제해 가드레일 차단 수처럼 실제 기록이 없는 항목은 화면에서 사라졌다.

### Neutral

- EdgeStack이 ComputeStack의 role 이름을 cross-region export로 받는다. ComputeStack의 export 목록에 항목이 하나 늘어난다.
- 사용자 풀 ID가 없는 배포는 이전과 같이 인증 없이 통과한다(ADR-0017). 로그인을 실제로 켜려면 Hosted UI 도메인과 앱 클라이언트 secret 처리가 더 필요하다.

## Implementation Notes

- Files touched: `api/services/{infra_status,store_contents,ontology_schema,sse,agentcore,code_interpreter,neptune}.py`, `api/routers/{ops,ops_resources,auth}.py`, `api/{main,middleware_auth,aws_clients,config}.py`, `web/lib/{architecture-flow,probe-reason,ontology-schema}.ts`, `web/components/{ArchitectureFlow,OpsParts,SchemaViews,SidebarAuth}.tsx`, `web/app/ops/{architecture,stores,resources}/page.tsx`, `infra-cdk/lib/{compute-stack,edge-stack}.ts`, `infra-cdk/lambda-edge-auth/index.js`, `api/Dockerfile`, `web/Dockerfile`.
- 배포 순서: 이미지를 교체한 뒤 `cdk deploy`로 compute와 edge 스택을 배포해야 권한과 parameter가 생긴다. 순서가 바뀌어도 화면은 동작하고 읽지 못한 그룹만 이유를 표시한다.
- 환경 변수: `GCC_RESOURCE_PREFIX`(기본 `ontology-gcc-dev`), `GCC_CLOUDFRONT_DISTRIBUTION_ID`(비우면 parameter에서 읽음), `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`(synth 시점의 환경에 있을 때만 태스크에 설정).
- Rollback plan: 이미지를 이전 태그로 되돌린다. 추가한 IAM 권한과 parameter는 이전 이미지에 영향이 없다.

## References

- 자매 저장소 `ontology-for-mfg`의 운영 화면 변경 (2026-12-14, 2026-12-15)
- [Configuring permissions for collections](https://docs.aws.amazon.com/opensearch-service/latest/developerguide/serverless-collection-permissions.html) — `aoss:BatchGetCollection`을 `aoss:collection` 조건으로 제한하는 방법
