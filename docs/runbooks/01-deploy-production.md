# Runbook 01 — Production 배포 (API + Web)

## When to run

- 새 commit 을 production (ECS 서비스) 에 반영해야 할 때
- API 또는 Web 의 코드/설정 변경 후

대상: dev 환경 (`ontology-gcc-dev-{api,web}`). prod 환경은 별도 cluster 가 추가되면 동일 절차 + cluster 이름 교체.

## Pre-flight

- [ ] `pytest tests -q` 그린
- [ ] `cd web && npx tsc --noEmit` exit 0, `npx vitest run` 그린
- [ ] CDK 를 고쳤으면 `cd infra-cdk && npx jest --ci` 그린
- [ ] `python -m compileall -q api data scripts` exit 0
- [ ] `bash tests/run-all.sh` 62/62 assertions
- [ ] 배포 대상 AWS account (`aws sts get-caller-identity`) 의 ECR push 권한 (whchoi98 IAM user 또는 SSO)
- [ ] Docker daemon reachable (`docker info`)
- [ ] `git status` clean (또는 의도된 uncommitted only)

## Steps

### 1. 버전 태그 결정

```bash
# 시맨틱 버전 (web/components/Sidebar.tsx 의 default 도 같이 갱신)
TAG=v1.0.XX
```

### 2. API 이미지 빌드 + 푸시 (변경 있을 때만)

```bash
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
ECR_API=$ACCOUNT.dkr.ecr.ap-northeast-2.amazonaws.com/ontology-gcc-dev-api

docker build --platform linux/arm64 -f api/Dockerfile \
  -t $ECR_API:$TAG -t $ECR_API:latest .

aws ecr get-login-password --region ap-northeast-2 \
  | docker login --username AWS \
                 --password-stdin $ACCOUNT.dkr.ecr.ap-northeast-2.amazonaws.com

docker push $ECR_API:$TAG
docker push $ECR_API:latest
```

### 3. Web 이미지 빌드 + 푸시 (변경 있을 때만)

```bash
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
ECR_WEB=$ACCOUNT.dkr.ecr.ap-northeast-2.amazonaws.com/ontology-gcc-dev-web

docker build --platform linux/arm64 -f web/Dockerfile \
  --build-arg NEXT_PUBLIC_APP_VERSION=$TAG \
  -t $ECR_WEB:$TAG -t $ECR_WEB:latest .

docker push $ECR_WEB:$TAG
docker push $ECR_WEB:latest
```

> **ARM64 강제**: `--platform linux/arm64` 누락 시 x86 이미지가 ECS Fargate ARM64
> task 에 거부됨. Apple Silicon Mac 도 native, EC2 (Graviton) 빌드는 자연 ARM64.

### 4. ECS 서비스 강제 롤아웃 (병렬)

```bash
CLUSTER=ontology-gcc-dev-cluster

# api + web 둘 다 갱신했으면 둘 다 force-new-deployment
aws ecs update-service --cluster $CLUSTER --service ontology-gcc-dev-api \
  --force-new-deployment --region ap-northeast-2 \
  --query 'service.deployments[?status==`PRIMARY`].rolloutState' --output text

aws ecs update-service --cluster $CLUSTER --service ontology-gcc-dev-web \
  --force-new-deployment --region ap-northeast-2 \
  --query 'service.deployments[?status==`PRIMARY`].rolloutState' --output text
```

응답: `IN_PROGRESS` 가 정상.

### 5. 롤아웃 완료 대기

```bash
for SVC in ontology-gcc-dev-api ontology-gcc-dev-web; do
  echo "waiting for $SVC..."
  until aws ecs describe-services --cluster $CLUSTER --services $SVC \
    --region ap-northeast-2 \
    --query 'services[0].deployments[?status==`PRIMARY`].rolloutState' \
    --output text | grep -q COMPLETED; do
    sleep 15
  done
  echo "$SVC: COMPLETED"
done
```

전형 소요: api ~3분, web ~3-4분 (ARM64 task 시작 + ALB healthy 확정).

CDK 로 circuit breaker 를 배포한 뒤에는 health check 를 통과하지 못한 배포가 `FAILED` 로 끝나고
서비스가 이전 태스크 정의로 돌아간다. 위 루프는 `COMPLETED` 만 기다리므로 `FAILED` 가 보이면
중단하고 6b 의 로그를 확인한다.

### 5b. 상태 읽기 권한과 엣지 함수 (CDK, 스택이 바뀌었을 때)

`/ops/resources` 가 읽는 AWS API 의 권한과 배포 ID parameter 는 compute 와 edge 스택에 있다
(ADR-0025). 스택을 배포하기 전에는 그 화면의 컴퓨트, 그래프, 검색, 엣지, 스토리지 그룹이
「권한 없음」이나 「찾을 수 없음」으로 표시된다. 화면의 나머지와 시나리오는 영향이 없다.

2026-12-16 에 두 스택을 배포했다. 그 전까지 CloudFormation 의 템플릿에는 손으로 설정한 값이
없었다: ALB 의 403 기본 동작과 `X-Origin-Verify` 조건, CloudFront 의 alias, 인증서, origin header.
이런 스택을 일반 변경 세트로 배포하다 실패하면 롤백이 이전 템플릿으로 돌아가 그 값들을 제거한다.
그래서 실패하면 배포 전 실제 상태로 돌아가는 drift-aware 변경 세트(`--revert-drift`)를 쓴다.

스택은 compute, edge 순서로 하나씩 배포한다. 변경 세트를 만들어 읽은 뒤에 실행한다.

```bash
set -a; . ./.env; set +a     # bin/gcc.ts 가 RETAIL_VPC_* 를 읽는다
cd infra-cdk
npx cdk diff ontology-gcc-dev-compute ontology-gcc-dev-edge -c domain=gcc.whchoi.net --no-change-set

STACK=compute; REGION=ap-northeast-2      # 끝난 뒤 STACK=edge; REGION=us-east-1 로 반복
CS=gcc-$STACK-$(date +%Y%m%d)

# 1) 변경 세트만 만든다 (실행하지 않는다)
npx cdk deploy ontology-gcc-dev-$STACK -e -c domain=gcc.whchoi.net \
  --revert-drift --no-version-reporting \
  --method prepare-change-set --change-set-name $CS

# 2) 읽는다. --query 없이 출력하면 ALB rule 의 X-Origin-Verify 값이 함께 출력된다
aws cloudformation describe-change-set --stack-name ontology-gcc-dev-$STACK \
  --change-set-name $CS --region $REGION --output table \
  --query 'Changes[].ResourceChange.{action:Action,type:ResourceType,id:LogicalResourceId,replace:Replacement,drift:ResourceDriftStatus}'

# 3) 예상과 같으면 실행하고 끝날 때까지 기다린다
aws cloudformation execute-change-set --stack-name ontology-gcc-dev-$STACK \
  --change-set-name $CS --region $REGION
aws cloudformation wait stack-update-complete --stack-name ontology-gcc-dev-$STACK --region $REGION
```

읽을 때 확인할 것:

- `.env` 의 `COGNITO_USER_POOL_ID` 가 비어 있어야 Lambda@Edge 가 요청을 그대로 통과시킨다 (ADR-0017).
  값이 있으면 edge 가 로그인을 요구하는데 로그인은 아직 끝까지 연결되어 있지 않다.
- drift-aware 변경 세트는 템플릿에 없는 수동 변경을 템플릿 값으로 되돌린다. ECS 서비스의 태스크
  정의가 CDK 의 것(`:latest` 이미지)으로 바뀌므로 `:latest` 와 배포한 SHA 태그의 digest 가 같은지
  먼저 확인한다 (`aws ecr describe-images --image-ids imageTag=latest imageTag=<TAG>`).
- `--no-version-reporting` 을 빼면 변경 세트 생성이 `requires replacement of drifted resources` 로
  실패한다. drift-aware 변경 세트가 `AWS::CDK::Metadata` 를 교체 대상으로 판단하기 때문이다.
- edge 의 변경 세트는 compute 가 끝난 뒤에 만든다. compute 가 태스크 role 이름을 us-east-1 로
  내보내고 edge 가 그 값으로 `ApiInfraStatusPolicy` 를 role 에 붙인다.
- 그 정책은 compute 스택의 role 에 edge 스택이 붙인 것이다. AWS 문서에 따르면 drift-aware 변경
  세트는 다른 스택이 붙인 정책을 drift 로 보고 제거할 수 있다. compute 의 변경 세트에 태스크 role
  변경이 보이면 실행한 뒤 edge 를 다시 배포한다.

edge 스택은 CloudFront 전파 때문에 8 분쯤 걸리고 `One or more resources could not be deleted` 로
끝난다. 이전 Lambda@Edge 버전은 replica 가 남아 있는 동안 삭제되지 않으며 스택 상태는
`UPDATE_COMPLETE` 다. live 의 ALB 에는 손으로 만든 priority 50000 rule 이 남아 있다. CDK 의
priority 100 rule 과 조건, 대상이 같다.

## Verification

### 6a. ECS 상태

```bash
aws ecs describe-services --cluster $CLUSTER \
  --services ontology-gcc-dev-api ontology-gcc-dev-web \
  --region ap-northeast-2 \
  --query 'services[].{name:serviceName,running:runningCount,desired:desiredCount,state:deployments[?status==`PRIMARY`].rolloutState|[0]}' \
  --output table
```

기대: `running=2 desired=2 state=COMPLETED` 양쪽 서비스.

### 6b. 신규 task 의 startup + 에러 확인

```bash
LG="ontology-gcc-dev-compute-ApiTaskapiLogGroupB3F8CE89-T44t67fFJkEv"
STREAM=$(aws logs describe-log-streams --log-group-name "$LG" \
  --region ap-northeast-2 --order-by LastEventTime --descending --max-items 1 \
  --query 'logStreams[0].logStreamName' --output text)

# startup 메시지
aws logs get-log-events --log-group-name "$LG" --log-stream-name "$STREAM" \
  --region ap-northeast-2 --limit 50 --start-from-head \
  --query 'events[].message' --output text | tr '\t' '\n' \
  | grep -iE "uvicorn|startup|error|traceback" | head -10

# 403 / 401 / JWT / AuthorizationException 재발 검사 (없어야 정상)
aws logs get-log-events --log-group-name "$LG" --log-stream-name "$STREAM" \
  --region ap-northeast-2 --limit 200 --query 'events[].message' \
  --output text | tr '\t' '\n' \
  | grep -iE "403|401|Authorization|Forbidden|JWTError|Traceback" | head -10
```

기대: `Application startup complete` + `Uvicorn running` 메시지, 에러 0건.

### 6c. ALB target health

```bash
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
aws elbv2 describe-target-health \
  --target-group-arn arn:aws:elasticloadbalancing:ap-northeast-2:$ACCOUNT:targetgroup/ontolo-AlbHt-UIA5ED7AZXG8/8eaf3e2654d37aeb \
  --region ap-northeast-2 \
  --query 'TargetHealthDescriptions[].{target:Target.Id,state:TargetHealth.State}' \
  --output table
```

기대: 두 task 모두 `state=healthy`.

### 6d. CloudFront 도메인 smoke

브라우저에서 https://gcc.whchoi.net 접속 → 로그인 ([demo@whchoi.net](mailto:demo@whchoi.net) / `<DEMO_PASSWORD>`) → 홈 화면 + 사이드바 버전 표시 → Cally 챗봇 동작 확인.

### 6e. wow-query eval (선택, 5분)

```bash
python3 scripts/eval_wow_queries.py
# Exit 0 + ≥85% pass rate 가 정상. <85% 면 회귀 의심.
```

## Rollback

이전 SHA 태그로 ECS service 강제 갱신:

```bash
# 이전 버전 tag 찾기
aws ecr describe-images --repository-name ontology-gcc-dev-api --region ap-northeast-2 \
  --query 'sort_by(imageDetails,& imagePushedAt)[-3:].{tag:imageTags[0],pushed:imagePushedAt}' \
  --output text

# 예: v1.0.60 으로 롤백
PREV=v1.0.60
ECR_API=$(aws sts get-caller-identity --query Account --output text).dkr.ecr.ap-northeast-2.amazonaws.com/ontology-gcc-dev-api
docker pull $ECR_API:$PREV
docker tag $ECR_API:$PREV $ECR_API:latest
docker push $ECR_API:latest

aws ecs update-service --cluster ontology-gcc-dev-cluster \
  --service ontology-gcc-dev-api --force-new-deployment \
  --region ap-northeast-2
```

또는 *SHA-pinned task definition* 등록 (deploy.md step 5 참고 — `cli-input-json` + jq image swap).

## Common Failures

| 증상 | 원인 | 해결 |
|------|------|------|
| `exec format error` (ECS task 즉시 crash) | x86 이미지 push (ARM64 missing) | `--platform linux/arm64` 재빌드 |
| `403 ECR push denied` | IAM 계정 잘못 (whchoi98 vs assumed-role) | `aws sts get-caller-identity` 확인, ECR 권한 있는 profile 로 |
| ALB health check 실패 (state=unhealthy) | 컨테이너가 8000 포트 안 띄움 | CloudWatch 로그에서 `bind` 또는 `Address already in use` |
| 모든 `/api/*` 가 `503 authentication is not configured` | 데모 모드가 아닌데 Cognito 환경변수 누락 | task def env `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` 확인. synth 시점의 환경에 값이 있어야 CDK 가 태스크에 설정한다 |
| `/healthz` 가 `503 {"status": "degraded", "failed_routers": [...]}` | router import 실패 (문법 오류, 빠진 의존성) | `failed_routers` 의 이름으로 CloudWatch 로그에서 `router <name> not registered` 의 traceback 확인 |
| 배포가 `FAILED` 로 끝나고 이전 태스크 정의로 복귀 | circuit breaker 가 health check 실패를 감지 | 실패한 태스크의 로그 확인 후 이미지를 고쳐 다시 배포 |
| `/ops/resources` 의 그룹이 「권한 없음」 | 태스크 role 에 상태 읽기 권한 없음 | 5b 의 CDK 배포 |
| 변경 세트 생성이 `requires replacement of drifted resources` 로 실패 | drift-aware 변경 세트가 `AWS::CDK::Metadata` 를 교체 대상으로 판단 | `--no-version-reporting` 을 붙여 다시 만든다 (5b) |
| `AuthorizationException 403` (OpenSearch) | task uptime 6h+ + `AWS4Auth(frozen)` (legacy) | `AWSV4SignerAuth` 적용 확인 (ADR-0012) |

## Related

- ADR-0001 (retail VPC 임포트), 0003 (bulk loader IAM), 0009 (도메인 정정), 0012 (AWSV4SignerAuth)
- Runbook 02 (도메인 추가), 03 (incident response), 05 (데이터 재적재)
- `.claude/commands/deploy.md` (slash 명령 — SHA-pinned task def 패턴)

---
*Last updated: 2026-12-15*
