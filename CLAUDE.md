# CLAUDE.md

Project memory for Claude Code. This file is auto-loaded into every session and should describe what this codebase is, how it is organized, and what conventions matter when changing it. Keep it under ~300 lines and update it when architectural decisions change.

## Project

`ontology-gcc` is a 30–60 minute proof-of-concept demo for a GS Caltex (GSC) M&M본부 customer ontology that powers **14 wow scenarios (A–N)** on AWS Bedrock + AgentCore + Neptune. It is a multi-runtime monorepo: Python FastAPI backend, Next.js 16 frontend, AWS CDK infrastructure, and a synthetic-data loader that doubles as a one-shot ECS task.

Custom domain (manual post-deploy): `https://gcc.whchoi.net` (CloudFront + Lambda@Edge cookie auth → Cognito). Legacy alias `gcc-ontology.whchoi.net` 도 CORS 에서 허용 (ADR-0009). Demo users: `admin@whchoi.net` / `demo@whchoi.net` (비밀번호는 저장소에 적지 않는다).

The five-department spine (마케팅 / 고객전략 / 데이터·AI / CRM·회원사업 / 리테일영업) drives every demo path. **14 시나리오 A-N** plus the knowledge-graph object explorer (**25 classes**) must remain coherent for the same persona context.

Network: VPC is **imported** from the existing `ontology-for-retail` deployment (`Vpc.fromVpcAttributes` 또는 `fromLookup`, ADR-0001). All other resources (Neptune, OpenSearch, ECS, ALB, CloudFront, Cognito, S3) are GCC-exclusive.

### Scenarios A–N

A search · B chat (Cally) · C insights · D persona-match · E cluster · F lookalike · G campaign-roi · H network-map · I compliance · J external-signal · K outlier · L payment · M journey · N weather×fuel.

### Personas (5 부서)

- **마케팅** — 캠페인 ROI, 타겟팅, SMS 발송 효율 (시나리오 G·B·F 우선)
- **고객전략** — 클러스터링, 페르소나 매칭, 행동 변화 (시나리오 D·E·K 우선)
- **데이터·AI** — 인사이트 생성, 외부 신호 결합, 이상 탐지 (시나리오 C·J·K 우선)
- **CRM·회원사업** — 결제·멤버십, 컴플라이언스, 페르소나 차별화 (시나리오 L·I·D 우선)
- **리테일영업** — 권역 경쟁 주유소 지도, 룩어라이크, 검색 (시나리오 H·F·A 우선)

페르소나 전환 효과: 사이드바 정렬, 홈 카드 하이라이트, 챗 system prompt 어조·KPI 우선순위, Object Explorer 기본 펼침 클래스.

## Tech Stack

| Layer | Choice |
|-------|--------|
| Backend runtime | Python 3.12 on Fargate ARM64 |
| Backend framework | FastAPI + Pydantic v2 + uvicorn |
| Frontend runtime | Node.js 20 on Fargate ARM64 |
| Frontend framework | Next.js 16 App Router (standalone output) + React 19 + Tailwind |
| Graph DB | Amazon Neptune (openCypher endpoint) |
| Search | OpenSearch Serverless (Nori BM25 + Cohere KNN, RRF fusion) |
| Foundation models | Bedrock Claude Sonnet 5.6 for chat/insights (effort `low`, ADR-0023), Cohere embed-v4 for vectors, Cohere rerank-v3 |
| Memory | AgentCore Memory (short-term session + long-term user namespaces) — wired in code, off until a memory is provisioned (AiStack exports a placeholder id) |
| Sandbox | Not connected in this deployment — charts (matplotlib + NanumGothic) and clustering run in the API container; `services/code_interpreter.py` is the one file to connect an AgentCore Code Interpreter |
| Maps | react-simple-maps + d3-geo + Korean sido GeoJSON (KOSTAT 행정구역코드) |
| Auth | Cognito user pool + Lambda@Edge cookie auth at CloudFront — synth-time `USER_POOL_ID` baked, empty pool 시 DEMO bypass (ADR-0017) |
| Edge | CloudFront distribution → ALB (HTTP origin, SG-locked to CF prefix list) |
| Compute | ECS Fargate ARM64, two-replica services (api + web) |
| IaC | AWS CDK v2 (TypeScript) — six stacks: network, data, compute, ai, edge, observability |

## Project Structure

```
ontology-gcc/
├── api/                  Python 3.12 FastAPI backend
│   ├── routers/          Per-scenario endpoints (one file per scenario)
│   │   ├── search.py            # A 하이브리드 검색
│   │   ├── chat.py              # B 페르소나 챗봇 (SSE)
│   │   ├── insights.py          # C 인사이트 카드
│   │   ├── persona_match.py     # D 페르소나 매칭
│   │   ├── cluster.py           # E 고객 클러스터링
│   │   ├── lookalike.py         # F 룩어라이크 확장
│   │   ├── campaign_roi.py      # G 캠페인 ROI · SMS
│   │   ├── network_map.py       # H 권역 경쟁 주유소 지도
│   │   ├── compliance.py        # I 컴플라이언스 체크
│   │   ├── external_signal.py   # J 외부 신호 (기상·여론)
│   │   ├── outlier.py           # K 이상 행동 탐지
│   │   ├── payment.py           # L 결제·멤버십 분석
│   │   ├── journey.py           # M 고객 여정
│   │   ├── weather.py           # N 날씨×연료
│   │   ├── objects.py           # 객체 탐색 (25 클래스)
│   │   ├── ontology.py          # 온톨로지 메타 (schema/standards/validation)
│   │   ├── personas.py          # 5 부서 페르소나 (GET /api/personas)
│   │   ├── auth.py              # /auth/* Cognito OAuth
│   │   ├── ops.py               # /api/ops/live/* (ingest, memory, eval, trace, guardrail)
│   │   └── ops_resources.py     # /api/ops/resources · /api/ops/stores (ADR-0025)
│   ├── services/         Bedrock / Neptune / OpenSearch / AgentCore wrappers
│   ├── middleware_auth.py Cognito JWT verification
│   ├── aws_clients.py    boto3 client factories (cached)
│   └── Dockerfile        Single image used as both API server and one-shot loader
├── web/                  Next.js 16 App Router frontend
│   ├── app/              Routes for scenarios A-N + objects + ops (architecture, resources, stores, live areas) + meta + cally + codegraph
│   ├── components/       PersonaSwitch, GuidedTour, CytoscapeView, Sidebar, ArchitectureFlow, OpsParts, SchemaViews
│   ├── __tests__/        vitest — architecture map rules + page interactions (jsdom)
│   └── lib/              api-client.ts (REST + SSE), use-sse-run.ts / use-chat.ts (run model), mirrors of API registries (personas, ontology-meta, standards, input-limits)
├── infra-cdk/            AWS CDK v2 infrastructure (TypeScript)
│   ├── bin/              Entry point — instantiates all stacks
│   ├── lib/              network, data, compute, ai, edge, observability
│   └── test/             Jest snapshot tests for all 6 stacks (Template.fromStack)
├── data/                 Synthetic data generator + Neptune/OpenSearch loader
│   ├── load.py           CLI: --neptune --opensearch --weather --edges --raw-dir
│   ├── schemas.py        25-class Pydantic SSoT (ALL_CLASSES + ALL_RELATIONS)
│   ├── real/             Live adapters: opinet_price/opinet_station/transaction/coupon_fact/…
│   ├── synthetic/        Synthetic generators (customer/persona/cluster/segment/…)
│   ├── external/         KMA weather ETL
│   ├── loader/           Live Neptune/OpenSearch loaders (cypher_bulk/bulk_neptune/opensearch_index)
│   └── output/           JSON/NDJSON outputs (also synced to S3)
├── ontology/             classes/*.yaml (25), relations/edges.yaml (31), standards/opinet_codes.yaml,
│                         mappings/raw_to_ontology.csv, schema.ttl (generated from data/schemas.py)
├── tests/                Pytest suite — smoke (router imports) + tests/api/ (httpx integration, web contract) + tests/infra/ (CDK source vs API)
├── docs/                 Architecture (KR/EN bilingual), api-reference, onboarding, data-pipeline, ADRs (decisions/0001-0025), runbooks (01 deploy / 02 domain / 03 incident / 04 secret / 05 data-reload / 06 object-explorer-edge-reload)
├── prompts/              Reusable LLM prompt 가이드 (sse-agent-design, cross-browser-popup-pattern)
├── scripts/              eval harness, codegraph labeling, scenario scaffolding, git hooks, KMA secret setup, object-edge probe
├── .claude/              Project harness — agents, skills, hooks, commands, settings
│   ├── agents/           code-reviewer.md, security-auditor.md (model: sonnet, structured output)
│   ├── skills/           wow-query-eval.md, cypher-conventions.md
│   ├── hooks/            scrub-secrets.sh (PreToolUse + PostToolUse), changelog-reminder.sh (Stop)
│   ├── commands/         deploy.md, review.md, test-all.md
│   └── settings.json     Project-shared hooks + 60-entry deny list
├── .github/workflows/    CI pipeline — python-ast, tsc-check, cdk-synth+jest, pytest
└── .harness-eval/        Score history + latest report (latest.json drives README badge)
```

## Key Commands

```bash
# Build API image (ARM64) and push
docker build --platform linux/arm64 -f api/Dockerfile -t <ecr>/ontology-gcc-dev-api:<tag> .
docker push <ecr>/ontology-gcc-dev-api:<tag>

# Build web image
docker build --platform linux/arm64 -f web/Dockerfile -t <ecr>/ontology-gcc-dev-web:<tag> .

# Deploy infrastructure. cdk.json 의 `requireApproval: "never"` 가 자동 승인.
# Production: add `-c stage=prod` to omit DEMO_PUBLIC_MODE env var (ADR-0015).
# 외부 active zone (다른 account) 의 gcc.whchoi.net CNAME 충돌 시 `-c domain=`
# 옵션 *생략* — CloudFront default URL 만 만들고 사용자 수동 CNAME 처리 (ADR-0018).
cd infra-cdk && npx cdk deploy --all -c domain=gcc.whchoi.net
# A stack whose live resources were changed by hand: build a drift-aware change set, read it, then execute (Runbook 01, step 5b).

# Force ECS rollout (after image push)
aws ecs update-service --cluster ontology-gcc-dev-cluster --service ontology-gcc-dev-api --force-new-deployment

# Reload synthetic data via one-shot ECS task (uses the API image with overridden command).
# With `--edges`, data.load loads edges only and exits; run once without it to reload nodes, index and weather.
aws ecs run-task --cluster ontology-gcc-dev-cluster --task-definition ontology-gcc-dev-api \
  --overrides '{"containerOverrides":[{"name":"api","command":["python","-m","data.load","--neptune","--opensearch","--weather","--edges"]}]}'

# Frontend type check and unit tests
cd web && npx tsc --noEmit && npx vitest run

# Wow-query evaluation (live deployed CloudFront — needs DEMO_PUBLIC_MODE or session cookie)
python3 scripts/eval_wow_queries.py

# Offline test surface (run before commit / pushed by CI)
pip install -r api/requirements.txt -r requirements-dev.txt
pytest tests -q                      # smoke + models + health + integration
cd infra-cdk && npx jest --ci        # 6 CDK stack snapshot tests
python -m compileall -q api data scripts   # AST validation (also a CI job)
```

## Conventions

### Code

- **Imports**: prefer relative imports inside `api/` (`from api.services import neptune`) — never circular. Use lazy imports (`from api.routers import network_map as _nm` inside a function body) when one router needs another's helpers, to avoid circular imports and keep cold-start small.
- **Cypher**: parameters always passed as keyword `parameters={...}` to `neptune.open_cypher`. Never f-string interpolate user input into Cypher.
- **boto3 sessions**: `from api.aws_clients import session as boto_session` — `session` is `@lru_cache`-wrapped factory. Call `boto_session()` first, then `.client(...)` on the returned `Session`.
- **SSE event vocabulary**: every streaming endpoint uses the same shape — `{"type": "phase|delta|log|final|result", "data": {...}}`. The web client `streamSSE<T>` helper consumes them generically.
- **F-strings**: never escape quotes inside f-string expressions (`f"...{d[\"k\"]}..."` is a SyntaxError). Extract to a local variable first.
- **Markdown rendering**: chat and insights answers go through `react-markdown` v10 + `remark-gfm` under `.chat-markdown` styles.
- **Web design system**: one token system (`ink` ramp, one accent, `ok`/`warn`/`bad`) and component classes; scenario streams run through `useSseRun()`, chat through `useChat()`. Rules and the page template are in `web/CLAUDE.md` (ADR-0024). `tests/api/test_web_contract.py` ties the web's mirror files to the API registries.
- **Agent tools**: TOOL_SPECS in `api/services/agent.py` is the single registration point. New tools (e.g. `nearest_stations`, `fuel_grade_lookup`, `weather_join`) get a JSON Schema entry and a `_dispatch_tool` branch. Tool calls auto-stream as `log` SSE events and persist into the `_TRACE_BUF` ring buffer.

### Models

- All chat and insights Bedrock Converse calls use Claude Sonnet 5.6 (env var `BEDROCK_CHAT_MODEL_ID=global.anthropic.claude-sonnet-5-6`). Do not silently downgrade to Haiku.
- Sonnet 5.6 rules, all encoded in `api/services/bedrock.py` (ADR-0023): no sampling parameters (`temperature` is rejected) and no forced `toolChoice`; thinking counts toward `maxTokens`, so budgets are large; depth is `GCC_SONNET_EFFORT` (default `low`, keeps the first token inside CloudFront's 30s origin read timeout); read text with `text_of()` / `stream_text()`, never `content[0]['text']`; in a tool loop append `StreamedMessage.content()` unchanged (reasoning blocks included); a turn can end with `refusal` or `max_tokens` — pass `stop_reason` on.
- Reranker is Cohere `rerank-v3` via cross-region inference profile, called only when `BEDROCK_RERANKER_INFERENCE_PROFILE_ARN` is set (this deployment has none and keeps the RRF order). Falls back to RRF order on any error.

### Infrastructure

- All Fargate tasks are ARM64. Building on Intel without `--platform linux/arm64` ships an x86 image that ECS rejects.
- ECS services use `:latest` plus a SHA-pinned tag. For deterministic rollouts, register a new task definition revision pinning the SHA-tagged image rather than relying on `:latest` cache invalidation.
- Neptune is in private subnets — `dev` EC2 cannot reach it directly. Run loaders as one-shot ECS tasks in the same SG.
- VPC is imported from `ontology-for-retail`'s network stack via `Vpc.fromVpcAttributes` (preferred when CFN export exists) or `Vpc.fromLookup` (tag-based fallback). GCC's network stack only creates SGs (gcc-app-sg, gcc-neptune-sg, gcc-os-sg). Retail teardown will break GCC connectivity; coordinate destroys.
- Custom domain `gcc.whchoi.net` is **not** wired by CDK — first deploy uses CloudFront default URL. Add domain via `npx cdk deploy ontology-gcc-dev-edge -c domain=gcc.whchoi.net` then update Cognito callback URLs with a full `aws cognito-idp update-user-pool-client` re-PUT per **Runbook 02** (`update-user-pool-client` clobbers config; legacy alias `gcc-ontology.whchoi.net` 도 등록, ADR-0009).

### Security

- Origin verification: CloudFront adds a Secrets-Manager-backed `X-Origin-Verify` header and the ALB listener forwards only requests that carry it (default action 403). The API does not check it. ALB security group restricts ingress to the AWS-managed `com.amazonaws.global.cloudfront.origin-facing` prefix list — *port 80 only* (SG rule service quota 로 443 추가 보류, ADR-0019).
- Cognito: RS256 JWTs, JWKS cached with TTL. No default user pool: outside demo mode without `COGNITO_USER_POOL_ID` / `COGNITO_CLIENT_ID` the middleware answers 503. Auth routes live under `/api/auth/` (the ALB sends only `/api/*` to the API); login issues an OAuth `state` the callback verifies. Login is not wired end to end yet (no Hosted UI domain; the app client has a secret the API does not send).
- IAM scope: task role 은 NeptuneFullAccess / `bedrock:*` / `aoss:*` 없음 — Neptune-db actions on cluster ARN, Bedrock inference-profile + foundation-model ARN 패턴, AOSS collection ARN 만 (ADR-0014). 운영 상태 화면의 describe 권한은 이 배포의 자원에만 준다: ECS, Neptune, AOSS, CloudWatch 는 ComputeStack, CloudFront, Cognito, SSM 은 EdgeStack. `List*` action 은 주지 않는다 (ADR-0025).
- AOSS network policy: collection 은 `AllowFromPublic: false` + `SourceVPCEs: [vpce-0d638a0ed56410be0]` (retail VPCE 재사용 — VPC 당 1 VPCE 제한, ADR-0016). Dashboard 만 `AllowFromPublic: true` (운영 디버깅).
- Bedrock Guardrails check the chat question and the chat answer (content filters + PII; no denied topics configured).
- Ops read rules (ADR-0025): the ops pages show only what the API read. A failed read carries its reason (`access_denied`, `not_configured`, `not_found`, `unreachable`, `error`) and empty fields, never a zero; responses carry names and states only (no ARN, endpoint or account id).
- Containers run unprivileged: API image uid 10001, web image `node`.
- See [SECURITY.md](SECURITY.md) for explicit demo trade-offs and production migration plan.

### Testing & CI

- **Test layout**: `tests/test_smoke.py` (router import tests, one per scenario) + `tests/api/` (Pydantic models, /healthz, /api/search integration with `httpx.AsyncClient` + boto3 mocked at import-site, `test_web_contract.py` for the web mirrors) + `tests/infra/` (CDK source against the API: status-read grants, resource names, callback path) + `infra-cdk/test/stacks.test.ts` (Jest snapshot per stack) + `web/__tests__/` (vitest).
- **Env defaults**: `tests/conftest.py` sets dummy values for every `api.config.Settings` field at collection time + `DEMO_PUBLIC_MODE=true` + `REQUIRE_ORIGIN_AUTH=false`. Production deployments leave these unset (fail-closed defaults).
- **Mocking**: patch at the import-site (`patch("api.routers.search.search.hybrid_search", ...)`), not at the source module. Keeps tests isolated from real AWS.
- **CI gates** (`.github/workflows/ci.yml`): four jobs run on push/PR to `main` with concurrency cancel-in-progress — `python-ast` (compileall), `tsc-check` (matrix [web, infra-cdk]; the web leg installs with `npm ci --legacy-peer-deps` and also runs `npx vitest run`), `cdk-synth` (dummy account + jest snapshots), `pytest`. Wall time <13s for the test jobs.
- **Snapshot updates**: after intentional CDK changes run `cd infra-cdk && npx jest -u` and review the diff. Snapshot lives at `infra-cdk/test/__snapshots__/stacks.test.ts.snap`.
- **Wow-query eval enforcement**: `scripts/eval_wow_queries.py` exits 1 at <85% pass rate (matches threshold in `.claude/commands/test-all.md`). Eval script needs a deployed CloudFront — for offline CI use the pytest suite.

### Harness (.claude/)

- `.claude/settings.json` is project-shared (hooks + 60-entry deny). `.claude/settings.local.json` is personal allow-list (gitignored).
- `scrub-secrets.sh` PreToolUse + PostToolUse hook blocks AKIA/ASIA/JWT/private-key/Slack/GitHub-PAT in tool input/output.
- Both agents pin `model: sonnet` and define explicit `## Output format` (severity taxonomy + finding shape + termination phrase).
- Skills (`wow-query-eval`, `cypher-conventions`) provide project-specific guidance — see their `description` triggers.
- Run `harness-eval:full` (5–10 min) or `harness-eval:standard` (30s) to score the harness against the 12-dimension rubric.

## Auto-Sync Rules

When a session-level decision changes any of the following, update the corresponding doc immediately rather than letting it drift:

- Adding a new scenario (A-N (14개) badge): update sidebar in `web/components/Sidebar.tsx`, add page under `web/app/<slug>/`, add API router under `api/routers/<slug>.py`, register in `api/main.py`, add a typed function + response types in `web/lib/api-client.ts`, add a card to the home page grid in `web/app/page.tsx` (with a unique color from the `CARD_COLOR` map), document the route in [docs/api-reference.md](docs/api-reference.md), add a CHANGELOG entry (EN + KR), append a smoke-test parametrize entry in `tests/test_smoke.py`, and add a step to `web/components/GuidedTour.tsx`.
- Adding a new Knowledge Graph node type: update `_TYPE_REGISTRY` in `api/routers/objects.py`, `TYPE_META` in `web/app/objects/[type]/page.tsx`, sidebar 객체 탐색 section in `web/components/Sidebar.tsx`, `_CLASSES`/`_RELATIONS` in `api/routers/ontology.py`, the home page chip group in `web/app/page.tsx`, and (if persistent in synthetic data) `data/schemas.py` + a generator in `data/synthetic/`.
- Adding a new agent tool: register in `api/services/agent.py:TOOL_SPECS` (JSON Schema), add a branch to `_dispatch_tool`, and update the system prompt with chaining hints if the tool depends on another (e.g., `semantic_search` → `fuel_grade_lookup`).
- Adding a new domain or alias: update CloudFront alias, ACM cert (us-east-1), Cognito callback URLs (`/api/auth/callback`, full re-PUT — `update-user-pool-client` clobbers config), API task-def `APP_BASE_URL` env, and Route53. Lambda@Edge derives `redirect_uri` from the request `Host` header so it adapts automatically.
- Changing an environment variable: update [.env.example](.env.example), CDK task-definition env block in `infra-cdk/lib/compute-stack.ts`, the env section in [README.md](README.md), and the deployment runbook in `docs/runbooks/`.
- Changing IAM scope: update [SECURITY.md](SECURITY.md) and the relevant ADR in `docs/decisions/`.
- Adding an architectural decision: create `docs/decisions/NNNN-<slug>.md` from `.template.md`, link it from the relevant module-level CLAUDE.md "Key Design Decisions" section, and reference it from inline code with `@see ADR-NNNN`.
- Adding a new agent / skill / hook: register in `.claude/settings.json` (hooks only), document the trigger condition in the agent/skill `description` frontmatter, and update this CLAUDE.md "Harness" subsection if the count or pattern changes.
- Adding an AWS read to the ops status page (`api/services/infra_status.py`): grant the action on that one resource in `infra-cdk/lib/compute-stack.ts` or `edge-stack.ts`, add it to `ACTION_OF` in `tests/infra/test_status_read_grants.py`, mirror the response type in `web/lib/api-client.ts`, and update SECURITY.md. Never a `List*` call.
- Changing a component, route, limit or flow the architecture page describes: update `web/lib/architecture-flow.ts` — `tests/api/test_web_contract.py` and `web/__tests__/architecture-flow.test.ts` fail until it matches the code.
- Adding a new test surface: add the file under `tests/` (smoke) or `tests/api/` (FastAPI integration); env defaults belong in `tests/conftest.py`; wire into `.github/workflows/ci.yml` if it needs a new job.

## Memory References

User-specific memory lives at `~/.claude/projects/-home-ec2-user-my-project-ontology-for-gcc/memory/` (see `MEMORY.md` index). Project-specific knowledge belongs in `docs/decisions/` (ADRs) and module-level `CLAUDE.md` files.
