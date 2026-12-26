# infra-cdk/ — AWS CDK v2 인프라

> TypeScript. 6 스택. VPC는 `ontology-for-retail` 에서 임포트.

## 모듈 역할

- **인프라 IaC**: ECS (api+web), ALB, CloudFront + Lambda@Edge, Neptune, OpenSearch, Cognito, S3, Bedrock Guardrail.
- **이미지 빌드는 별도**: 이미지 자체는 `docker build` 가 만들고, CDK는 ECR repo + Task Def + Service만 관리.
- **6 스택 분리**: blast radius 격리 + 변경 빈도가 다른 자원군을 분리.

## 디렉토리 지도

```
infra-cdk/
├── bin/                  CDK 앱 엔트리 (모든 스택 인스턴스)
├── lib/
│   ├── network-stack.ts     VPC 임포트 (retail) + SG 3개
│   ├── data-stack.ts        Neptune cluster, OpenSearch collection, S3 버킷
│   ├── compute-stack.ts     ECS cluster, Task Def (api+web), ALB, ECR, task role 권한, `RESOURCE_PREFIX`
│   ├── ai-stack.ts          Bedrock Guardrail, KB, AgentCore Memory ARN
│   ├── edge-stack.ts        CloudFront, Lambda@Edge, ACM us-east-1, Cognito, 배포 ID parameter
│   └── observability-stack.ts  Log groups, alarms, dashboards
└── test/
    ├── stacks.test.ts          Jest snapshot (스택당 1 케이스)
    └── __snapshots__/          Template.fromStack 출력 스냅샷
```

## 핵심 컨벤션

- **VPC 임포트**: `Vpc.fromVpcAttributes` (CFN export 존재 시) 또는 `Vpc.fromLookup` (태그 fallback). GCC 전용 VPC 생성 금지.
- **SG 분리**: `gcc-alb-sg` (CloudFront prefix list ingress) / `gcc-app-sg` (ECS, from albSg) / `gcc-neptune-sg` / `gcc-os-sg`. 각 SG에 source SG 또는 prefix list 만 허용.
- **이미지 태그**: `:latest` + SHA pin 둘 다 푸시. Task Def는 SHA pin을 사용 (deterministic rollout).
- **CloudFront origin 검증**: CloudFront 가 Secrets Manager 값을 `X-Origin-Verify` 헤더로 보내고 ALB listener rule 이 그 헤더가 있는 요청만 forward 한다 (default action 403). ALB SG ingress = `com.amazonaws.global.cloudfront.origin-facing` (pl-22a6434b, ap-northeast-2) **port 80 만** — prefix list entry 60+ 라 80+443 추가 시 SG rule service quota 초과 (ADR-0019).
- **ECR repo import**: `Repository.fromRepositoryName` 으로 import — `removalPolicy: RETAIN` 으로 옛 destroy 시 살아남은 repo 와 충돌 회피 (`AlreadyExists`). CDK 가 lifecycle 관리 안 함 → RETAIN 자연 유지.
- **Lambda@Edge — synth-time string replace**: `process.env.COGNITO_USER_POOL_ID` 를 *synth time* 에 `lambda-edge-auth/index.js` 에 string replace 후 임시 디렉토리에 write → `fromAsset` 으로 deploy. 빈 값이면 *DEMO bypass* (모든 request pass-through). 운영 시 `.env` 채우고 edge redeploy (ADR-0017).
- **ACM cert — fromCertificateArn**: 와일드카드 `*.whchoi.net` cert (us-east-1 ARN `arn:aws:acm:us-east-1:${this.account}:certificate/7d53182a-...`) 를 import. `domainName` prop 있을 때만 cert 첨부 + alias 설정. DNS validation 우회 (ADR-0018).
- **AOSS network policy**: CDK 는 `AllowFromPublic: true` 를 emit; 운영 hardening 은 **수동 적용** (collection → `AllowFromPublic: false` + `SourceVPCEs: [vpce-0d638a0ed56410be0]` retail VPCE 재사용, dashboard 만 public 유지). AOSS 의 *VPC 당 VPCE 1개* 제한 때문 (ADR-0016). `cdk destroy` 가 이 수동 변경을 되돌리지 않음.
- **IAM scope-down**: task role 은 `neptune-db:*` actions on cluster ARN, `bedrock:*` on inference-profile + foundation-model ARN 패턴, `aoss:APIAccessAll` on collection ARN. NeptuneFullAccess / `*` 사용 금지 (ADR-0014).
- **운영 상태 읽기 권한** (ADR-0025): `/api/ops/resources` 가 읽는 describe 권한은 이 배포의 자원에만 준다. ComputeStack 이 ECS 서비스 두 개, Neptune 클러스터와 인스턴스, AOSS 컬렉션(조건 `aoss:collection`), `cloudwatch:GetMetricData` 를 주고, EdgeStack 이 자기 배포, 사용자 풀, 배포 ID parameter(`/<prefix>/edge/distribution-id`)를 준다. `List*` action 은 주지 않는다. `tests/infra/test_status_read_grants.py` 가 API 의 호출과 대조한다.
- **자원 이름 prefix**: `compute-stack.ts` 의 `RESOURCE_PREFIX` 가 API 의 `GCC_RESOURCE_PREFIX` 다. API 가 이 값에서 클러스터, 서비스, Neptune, 컬렉션 이름을 만든다.
- **Deployment circuit breaker**: 두 서비스 모두 L1 override 로 켠다 (`Enable`, `Rollback`). L2 의 `circuitBreaker` prop 은 DeploymentController 도 함께 설정해 이름이 고정된 서비스를 교체하게 한다.
- **수동 변경이 있는 스택의 배포**: live 를 손으로 바꾼 스택은 `--revert-drift` 로 drift-aware 변경 세트를 만들어 읽은 뒤 실행한다 (Runbook 01 5b). 실패하면 이전 템플릿이 아니라 배포 전 실제 상태로 돌아간다. `AWS::CDK::Metadata` 가 변경 세트 생성을 막으므로 `--no-version-reporting` 을 함께 쓴다. 2026-12-16 배포로 compute 와 edge 의 템플릿이 live 와 같아졌다.
- **Cognito 설정의 전달**: `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN` 은 synth 시점의 환경에 있을 때만 API 태스크에 설정한다. 앱 클라이언트의 콜백 주소는 `/api/auth/callback`, 로그아웃 주소는 `/` 로 끝난다 (API 가 보내는 값과 글자 그대로 같아야 한다).
- **DEMO_PUBLIC_MODE prod guard**: `-c stage=prod` 시 환경변수 자체 생성 안 함 → fail-closed (ADR-0015).
- **ARM64 강제**: Task Def 의 `cpuArchitecture: 'ARM64'`. CDK 가 검증해 줌.

## 빌드 / 테스트 / 배포

```bash
# synth 전에 .env 를 셸 환경으로 읽는다 (bin/gcc.ts 가 RETAIL_VPC_ID 를 요구한다)
set -a; . ../.env; set +a

# 합성만 (배포 X)
npx cdk synth

# live 를 손으로 바꾼 스택: 변경 세트를 만들어 읽은 뒤 실행 (Runbook 01 5b)
npx cdk deploy ontology-gcc-dev-compute -e -c domain=gcc.whchoi.net \
  --revert-drift --no-version-reporting --method prepare-change-set

# 의존성 순서대로 배포 (cdk.json 의 requireApproval: "never" 가 자동 승인)
npx cdk deploy --all -c domain=gcc.whchoi.net

# Production (DEMO_PUBLIC_MODE 미생성)
npx cdk deploy --all -c domain=gcc.whchoi.net -c stage=prod

# 의도적 변경 후 snapshot 업데이트
npx jest -u
```

## 도메인 추가 (수동, 1회 — *외부 active zone 에 stale CNAME 충돌 없는 경우*)

```bash
npx cdk deploy ontology-gcc-dev-edge -c domain=gcc.whchoi.net
# Cognito callback URL 전체 re-PUT (update-user-pool-client 가 config clobber) — Runbook 02 참조
aws cognito-idp update-user-pool-client --user-pool-id <POOL_ID> --client-id <CLIENT_ID> \
  --callback-urls https://gcc.whchoi.net/api/auth/callback https://gcc-ontology.whchoi.net/api/auth/callback ...
```

**외부 zone (다른 account) 의 gcc.whchoi.net CNAME 이 옛 CloudFront 를 가리키는 경우**: CloudFront 가 *hijacking 방지 검사* 로 alias 등록 거부. 해결 — `-c domain=` 생략하고 default URL 만 deploy 후 사용자가 외부 zone CNAME 을 새 CF 로 변경, 그 다음 `-c domain=` 으로 재배포 (ADR-0018).

CDK가 도메인을 첫 deploy에 자동으로 wire하지 않음 (CFN dependency 충돌 회피). `-c domain=` 컨텍스트로 별도 deploy.

## 새 스택 추가 시

1. `lib/<scope>-stack.ts` 작성 (Construct + Props 인터페이스).
2. `bin/` 진입점에 인스턴스화 + cross-stack ref 명시.
3. `test/stacks.test.ts` 에 snapshot 케이스 추가.
4. `npx jest -u` 로 snapshot 생성.
5. `docs/decisions/` 에 ADR (이유 + 트레이드오프).
