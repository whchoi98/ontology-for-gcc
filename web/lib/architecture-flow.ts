// The architecture map of /ops/architecture: what is deployed (nodes, the lines
// between them) and how a request moves through it (flows, one step at a time).
//
// Everything the page draws comes from here, so the map is checked like data:
// every line is horizontal or vertical, ends on the node it names and crosses no
// other node; every step names nodes and lines that exist
// (__tests__/architecture-flow.test.ts). Facts in the copy are the ones the code
// states: when a route, a limit or a setting changes, change the step that says
// it. Model ids are not written here; the map shows the ones the API is
// configured with (`liveValues`).
import type { InfraStatus, ProbeError } from '@/lib/api-client';
import { REASON } from '@/lib/probe-reason';

export type NodeId =
  | 'browser' | 'edge' | 'cloudfront' | 'cognito' | 'alb' | 'web' | 'api'
  | 'neptune' | 'aoss' | 's3' | 'loader' | 'kma'
  | 'guardrail' | 'chat' | 'kb' | 'memory' | 'embed';

export type MapNode = {
  id: NodeId;
  title: string;
  /** One line under the title: what it is here. */
  sub: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** What it does in this system: the component table and the detail card. */
  does: string;
  /** Where it is defined, repo-relative. */
  source: string[];
  /** Drawn with a dashed outline: part of the design, not of every deployment. */
  optional?: boolean;
};

export type MapZone = { id: string; title: string; x: number; y: number; w: number; h: number };

export type EdgeId =
  | 'browser-cloudfront' | 'cloudfront-edge' | 'cloudfront-alb' | 'alb-web' | 'alb-api'
  | 'browser-cognito' | 'api-cognito'
  | 'api-neptune' | 'api-aoss'
  | 'api-guardrail' | 'api-chat' | 'api-kb' | 'api-memory' | 'api-embed'
  | 'loader-s3' | 'loader-neptune' | 'loader-aoss' | 'loader-kma' | 'loader-embed';

export type Point = [number, number];

export type MapEdge = {
  id: EdgeId;
  from: NodeId;
  to: NodeId;
  /** Corner points from `from` to `to`; each segment is horizontal or vertical. */
  points: Point[];
  /** A side path (sign-in, the edge function), not the request path itself. */
  aux?: boolean;
};

export const MAP_W = 1072;
export const MAP_H = 480;

/** How long a step stays on screen while a flow is playing. */
export const STEP_MS = 3200;

const H = 64;
const ROW = { r1: 44, r2: 144, r3: 244, bedrock: 388 } as const;

export const NODES: MapNode[] = [
  {
    id: 'browser', title: '브라우저', sub: '사용자 화면', x: 8, y: ROW.r2, w: 124, h: H,
    does: '화면을 표시하고 `/api/*`를 호출합니다. 대화의 이전 내용은 브라우저가 보관해 요청마다 함께 보냅니다.',
    source: ['web/app/', 'web/lib/api-client.ts'],
  },
  {
    id: 'edge', title: 'Lambda@Edge', sub: 'viewer request', x: 168, y: ROW.r1, w: 140, h: H,
    does: '사용자 풀 ID를 설정해 배포한 환경에서 `gcc_id_token` 쿠키의 ID 토큰을 검증합니다. 검증에 실패한 요청은 `/api/auth/login`으로 보냅니다(302). 사용자 풀 ID 없이 배포한 환경에서는 모든 요청을 통과시킵니다.',
    source: ['infra-cdk/lambda-edge-auth/index.js', 'infra-cdk/lib/edge-stack.ts'],
  },
  {
    id: 'cloudfront', title: 'CloudFront', sub: '유일한 외부 진입점', x: 168, y: ROW.r2, w: 140, h: H,
    does: '사용자 도메인의 요청을 모두 받아 ALB로 보냅니다. 캐시를 쓰지 않고 origin 요청에 `X-Origin-Verify` 헤더를 붙입니다.',
    source: ['infra-cdk/lib/edge-stack.ts'],
  },
  {
    id: 'cognito', title: 'Cognito', sub: '사용자 풀, Hosted UI', x: 168, y: ROW.r3, w: 140, h: H,
    does: '로그인 화면(Hosted UI)을 제공하고 ID 토큰을 발급합니다. api와 Lambda@Edge가 토큰 검증 키(JWKS)를 여기서 받습니다. 공개 데모 모드(`DEMO_PUBLIC_MODE`)로 실행하는 환경에서는 쓰지 않습니다.',
    source: ['infra-cdk/lib/edge-stack.ts', 'api/routers/auth.py', 'api/middleware_auth.py'],
    optional: true,
  },
  {
    id: 'alb', title: 'ALB', sub: '경로 규칙 2개', x: 344, y: ROW.r2, w: 124, h: H,
    does: '`X-Origin-Verify` 값이 맞는 요청만 전달하고 나머지는 403으로 답합니다. `/api/*`와 `/healthz`는 api로, 그 밖의 경로는 web으로 보냅니다.',
    source: ['infra-cdk/lib/compute-stack.ts'],
  },
  {
    id: 'web', title: 'web', sub: 'Next.js 14', x: 510, y: ROW.r1, w: 156, h: H,
    does: '화면(HTML, JS)을 제공하는 ECS 서비스입니다. 데이터는 브라우저가 api에서 직접 받습니다.',
    source: ['web/', 'infra-cdk/lib/compute-stack.ts'],
  },
  {
    id: 'api', title: 'api', sub: 'FastAPI', x: 510, y: ROW.r2, w: 156, h: H,
    does: '시나리오 14개, 객체 탐색, 운영 화면의 API를 제공하는 ECS 서비스입니다. 그래프와 검색 인덱스를 읽고 Bedrock을 호출합니다. 그래프에 쓰는 요청은 고객 클러스터링(E)의 결과 저장 하나입니다.',
    source: ['api/main.py', 'api/routers/', 'api/services/'],
  },
  {
    id: 'neptune', title: 'Neptune', sub: '지식 그래프', x: 712, y: ROW.r1, w: 164, h: H,
    does: '온톨로지 클래스의 노드와 관계를 저장합니다(openCypher). api는 요청마다 IAM 서명(SigV4)을 붙여 질의합니다.',
    source: ['infra-cdk/lib/data-stack.ts', 'api/services/neptune.py', 'data/loader/cypher_bulk.py'],
  },
  {
    id: 'aoss', title: 'OpenSearch', sub: 'Serverless, 검색 인덱스', x: 712, y: ROW.r2, w: 164, h: H,
    does: '클래스, 시나리오, 부서의 설명 문서와 고객 문서를 한 인덱스에 둡니다. 키워드(BM25, Nori 분석기)와 벡터(k-NN) 검색을 함께 씁니다.',
    source: ['infra-cdk/lib/data-stack.ts', 'api/services/opensearch.py', 'data/loader/opensearch_index.py'],
  },
  {
    id: 's3', title: 'S3', sub: '적재용 NDJSON', x: 912, y: ROW.r1, w: 144, h: H,
    does: '적재 작업이 만든 클래스별 NDJSON과 기상청 응답 원문을 보관합니다. api는 이 버킷을 읽지 않습니다.',
    source: ['infra-cdk/lib/data-stack.ts', 'data/load.py', 'data/external/run_etl.py'],
  },
  {
    id: 'loader', title: '적재 태스크', sub: '일회성 ECS 태스크', x: 912, y: ROW.r2, w: 144, h: H,
    does: '데이터를 적재하는 일회성 작업입니다. 그래프와 검색 인덱스에 쓰는 단계는 api 이미지를 명령만 바꿔 VPC 안의 ECS 태스크로 실행합니다. 단계마다 명령이 다릅니다.',
    source: [
      'data/load.py', 'data/loader/cypher_bulk.py', 'data/loader/opensearch_seed.py',
      'data/loader/opensearch_customer_index.py', 'docs/runbooks/05-data-reload.md',
    ],
  },
  {
    id: 'kma', title: '기상청 API', sub: '단기예보', x: 912, y: ROW.r3, w: 104, h: H,
    does: '시도 17곳의 단기예보를 제공하는 외부 API입니다. 적재 작업만 호출합니다. api는 그래프에 적재된 날씨 관측 노드를 읽습니다.',
    source: ['data/external/kma_weather.py', 'data/external/run_etl.py'],
  },
  {
    id: 'guardrail', title: 'Guardrails', sub: '질문과 답 검사', x: 192, y: ROW.bedrock, w: 160, h: H,
    does: '대화의 질문(INPUT)과 답(OUTPUT)을 검사합니다. 질문이 차단되면 모델을 호출하지 않습니다. 대화 밖의 시나리오에서는 호출하지 않습니다.',
    source: ['infra-cdk/lib/ai-stack.ts', 'api/services/guardrails.py', 'api/routers/chat.py'],
  },
  {
    id: 'chat', title: '채팅 모델', sub: '대화, 요약, 후속 질문', x: 368, y: ROW.bedrock, w: 160, h: H,
    does: '대화형 에이전트의 모델입니다. 대화에서는 도구 가운데 무엇을 호출할지 정하고 답을 씁니다. 시나리오의 요약과 대화의 후속 질문도 같은 모델이 씁니다.',
    source: ['api/services/bedrock.py', 'api/services/agent.py', 'api/services/followups.py'],
  },
  {
    id: 'kb', title: 'Knowledge Base', sub: '문서 검색 도구', x: 544, y: ROW.bedrock, w: 160, h: H,
    does: '대화의 `kb_lookup` 도구가 문서를 찾는 곳입니다. ID가 설정되지 않은 환경에서는 이 도구를 모델에 제공하지 않습니다.',
    source: ['api/services/tools/kb_lookup.py', 'api/services/agent.py'],
    optional: true,
  },
  {
    id: 'memory', title: 'AgentCore Memory', sub: '대화 기록', x: 720, y: ROW.bedrock, w: 160, h: H,
    does: '대화의 질문과 답을 세션별 이벤트로 기록합니다. `memory_recall` 도구가 이전 기록을 찾습니다. ID가 설정되지 않은 환경에서는 기록하지 않고 이 도구도 모델에 제공하지 않습니다.',
    source: ['api/services/agentcore.py', 'api/services/tools/memory_recall.py'],
    optional: true,
  },
  {
    id: 'embed', title: '임베딩 모델', sub: '검색어와 문서의 벡터', x: 896, y: ROW.bedrock, w: 160, h: H,
    does: '글을 벡터로 바꿉니다. 적재할 때는 문서의 글을, 검색할 때는 검색어를 바꿉니다.',
    source: ['api/services/bedrock.py', 'data/loader/opensearch_seed.py'],
  },
];

export const ZONES: MapZone[] = [
  { id: 'ecs', title: 'ECS Fargate', x: 500, y: 16, w: 176, h: 204 },
  { id: 'bedrock', title: 'Amazon Bedrock', x: 180, y: 356, w: 888, h: 108 },
];

// Lanes the corners sit on, so two lines never share a segment:
//   x 488  ALB to web        x 694  api to Neptune        x 894  loader to Neptune
//   x 1036 loader to the embedding model, right of the weather API
//   y 332  the bus from api down to the five Bedrock nodes
const BUS_Y = 332;
const bedrock = (x: number): Point[] => [[588, 208], [588, BUS_Y], [x, BUS_Y], [x, ROW.bedrock]];

export const EDGES: MapEdge[] = [
  { id: 'browser-cloudfront', from: 'browser', to: 'cloudfront', points: [[132, 176], [168, 176]] },
  { id: 'cloudfront-edge', from: 'cloudfront', to: 'edge', points: [[238, 144], [238, 108]], aux: true },
  { id: 'cloudfront-alb', from: 'cloudfront', to: 'alb', points: [[308, 176], [344, 176]] },
  { id: 'alb-web', from: 'alb', to: 'web', points: [[468, 160], [488, 160], [488, 76], [510, 76]] },
  { id: 'alb-api', from: 'alb', to: 'api', points: [[468, 176], [510, 176]] },
  { id: 'browser-cognito', from: 'browser', to: 'cognito', points: [[70, 208], [70, 276], [168, 276]], aux: true },
  { id: 'api-cognito', from: 'api', to: 'cognito', points: [[540, 208], [540, 276], [308, 276]], aux: true },
  { id: 'api-neptune', from: 'api', to: 'neptune', points: [[666, 162], [694, 162], [694, 76], [712, 76]] },
  { id: 'api-aoss', from: 'api', to: 'aoss', points: [[666, 176], [712, 176]] },
  { id: 'api-guardrail', from: 'api', to: 'guardrail', points: bedrock(310) },
  { id: 'api-chat', from: 'api', to: 'chat', points: bedrock(448) },
  { id: 'api-kb', from: 'api', to: 'kb', points: bedrock(624) },
  { id: 'api-memory', from: 'api', to: 'memory', points: bedrock(800) },
  { id: 'api-embed', from: 'api', to: 'embed', points: bedrock(952) },
  { id: 'loader-s3', from: 'loader', to: 's3', points: [[984, 144], [984, 108]] },
  { id: 'loader-neptune', from: 'loader', to: 'neptune', points: [[912, 162], [894, 162], [894, 76], [876, 76]] },
  { id: 'loader-aoss', from: 'loader', to: 'aoss', points: [[912, 176], [876, 176]] },
  { id: 'loader-kma', from: 'loader', to: 'kma', points: [[964, 208], [964, 244]] },
  { id: 'loader-embed', from: 'loader', to: 'embed', points: [[1036, 208], [1036, ROW.bedrock]] },
];

export type FlowId = 'request' | 'login' | 'chat' | 'search' | 'scenario' | 'load';

/** `fwd` runs from the edge's `from` to its `to`; `back` is the answer coming back. */
export type StepEdge = { id: EdgeId; dir: 'fwd' | 'back' };

export type FlowStep = {
  title: string;
  text: string;
  nodes: NodeId[];
  edges: StepEdge[];
  /** Short label / value rows under the text: limits, routes, settings. */
  facts?: { label: string; value: string }[];
};

export type Flow = {
  id: FlowId;
  title: string;
  /** One sentence: what this flow is. */
  summary: string;
  /** The page where this flow can be tried. */
  href?: string;
  hrefLabel?: string;
  steps: FlowStep[];
};

const fwd = (...ids: EdgeId[]): StepEdge[] => ids.map((id) => ({ id, dir: 'fwd' }));
const back = (...ids: EdgeId[]): StepEdge[] => ids.map((id) => ({ id, dir: 'back' }));

const IN_NODES: NodeId[] = ['browser', 'cloudfront', 'alb', 'api'];
const IN_EDGES = fwd('browser-cloudfront', 'cloudfront-alb', 'alb-api');
const OUT_EDGES = back('alb-api', 'cloudfront-alb', 'browser-cloudfront');

export const FLOWS: Flow[] = [
  {
    id: 'request',
    title: '요청 경로',
    summary: '화면과 API 요청이 브라우저에서 컨테이너까지 전달되는 순서입니다.',
    steps: [
      {
        title: 'CloudFront가 요청을 받습니다',
        text: '브라우저는 CloudFront 주소로만 요청합니다. CloudFront는 응답을 캐시하지 않고 요청의 헤더, 쿠키, 쿼리 문자열을 모두 origin으로 전달합니다.',
        nodes: ['browser', 'cloudfront'],
        edges: fwd('browser-cloudfront'),
        facts: [
          { label: '캐시', value: '사용 안 함' },
          { label: 'HTTP 요청', value: 'HTTPS로 다시 보냄' },
        ],
      },
      {
        title: 'Lambda@Edge가 로그인 쿠키를 확인합니다',
        text: 'viewer request 단계의 함수입니다. 사용자 풀 ID 없이 배포한 환경에서는 모든 요청을 통과시킵니다. 사용자 풀 ID가 있으면 `gcc_id_token` 쿠키의 서명(RS256)과 만료 시각을 확인합니다. 확인에 실패한 요청에는 `/api/auth/login`으로 가는 302 응답을 보냅니다.',
        nodes: ['cloudfront', 'edge'],
        edges: fwd('cloudfront-edge'),
        facts: [
          { label: '확인하지 않는 경로', value: '/api/auth/*, /healthz' },
          { label: '검증 키 보관', value: '10분' },
        ],
      },
      {
        title: 'ALB가 CloudFront에서 온 요청만 전달합니다',
        text: 'CloudFront는 origin 요청에 `X-Origin-Verify` 헤더를 붙입니다. ALB 리스너의 규칙 두 개는 이 값이 맞는 요청만 전달합니다. 맞지 않는 요청에는 리스너의 기본 동작인 403으로 답합니다.',
        nodes: ['cloudfront', 'alb'],
        edges: fwd('cloudfront-alb'),
        facts: [{ label: '보안 그룹', value: 'CloudFront origin-facing prefix list, 80번 포트' }],
      },
      {
        title: '경로에 따라 web 또는 api로 보냅니다',
        text: '`/api/*`와 `/healthz`는 api 서비스로, 그 밖의 경로는 web 서비스로 전달합니다. 두 서비스는 ECS Fargate(ARM64)에서 실행합니다. api의 `/healthz`는 등록에 실패한 라우터가 있으면 503으로 답하므로 그런 태스크는 요청을 받지 않습니다.',
        nodes: ['alb', 'web', 'api'],
        edges: fwd('alb-web', 'alb-api'),
        facts: [
          { label: 'api 규칙', value: '우선순위 10, 상태 확인 /healthz' },
          { label: 'web 규칙', value: '우선순위 100, 상태 확인 /' },
        ],
      },
      {
        title: 'api가 요청을 인증합니다',
        text: 'api의 미들웨어는 세 가지로 동작합니다. 공개 데모 모드(`DEMO_PUBLIC_MODE`)이면 토큰을 확인하지 않습니다. 사용자 풀과 앱 클라이언트가 설정돼 있으면 ID 토큰의 서명(RS256), 만료 시각, 대상 앱 클라이언트를 확인합니다. 둘 다 아니면 503으로 답합니다.',
        nodes: ['api', 'cognito'],
        edges: fwd('api-cognito'),
        facts: [
          { label: '검증하지 않는 경로', value: '/healthz, /docs, /openapi.json, /api/auth/*' },
          { label: '검증 키 보관', value: '1시간' },
        ],
      },
    ],
  },
  {
    id: 'login',
    title: '로그인',
    summary: '사용자 풀을 설정한 환경에서 로그인하지 않은 사용자가 화면을 열 때의 순서입니다. 공개 데모 모드에서는 이 순서를 거치지 않습니다.',
    steps: [
      {
        title: '쿠키가 없으면 로그인 주소로 보냅니다',
        text: 'Lambda@Edge가 `gcc_id_token` 쿠키가 없거나 검증에 실패한 요청에 `/api/auth/login`으로 가는 302 응답을 보냅니다.',
        nodes: ['browser', 'cloudfront', 'edge'],
        edges: fwd('browser-cloudfront', 'cloudfront-edge'),
      },
      {
        title: 'api가 state를 발급합니다',
        text: '`/api/auth/login`이 임의의 `state` 값을 만들어 `gcc_oauth_state` 쿠키에 저장하고 Cognito Hosted UI로 가는 302 응답을 보냅니다. Hosted UI 주소나 앱 클라이언트가 설정되지 않은 환경에서는 503으로 답합니다.',
        nodes: ['cloudfront', 'alb', 'api'],
        edges: fwd('cloudfront-alb', 'alb-api'),
        facts: [{ label: '쿠키 속성', value: 'HttpOnly, Secure, SameSite=Lax, 10분' }],
      },
      {
        title: 'Cognito Hosted UI에서 로그인합니다',
        text: '사용자가 Hosted UI에서 로그인하면 Cognito가 인증 코드와 `state`를 붙여 `/api/auth/callback`으로 돌려보냅니다.',
        nodes: ['browser', 'cognito'],
        edges: fwd('browser-cognito'),
      },
      {
        title: '코드를 토큰으로 바꿉니다',
        text: '`/api/auth/callback`이 `state`를 쿠키의 값과 비교한 뒤 Cognito의 `/oauth2/token`에서 코드를 ID 토큰으로 바꿉니다. `state`가 다르면 코드를 보내지 않고 400으로 답합니다.',
        nodes: ['api', 'cognito'],
        edges: fwd('api-cognito'),
      },
      {
        title: 'ID 토큰을 쿠키로 저장합니다',
        text: 'api가 ID 토큰을 `gcc_id_token` 쿠키에 저장하고 화면으로 돌려보냅니다. 이후 요청은 「요청 경로」의 순서로 처리됩니다.',
        nodes: IN_NODES,
        edges: OUT_EDGES,
        facts: [{ label: '쿠키 속성', value: 'HttpOnly, Secure, SameSite=Lax, 1시간' }],
      },
    ],
  },
  {
    id: 'chat',
    title: '대화형 에이전트',
    summary: '질문 하나에 답하는 동안 api가 호출하는 순서입니다. 진행 상황은 SSE로 전달됩니다.',
    href: '/chat',
    hrefLabel: '페르소나 챗봇 열기',
    steps: [
      {
        title: '질문과 이전 대화를 받습니다',
        text: '화면이 질문과 함께 이전 대화를 보냅니다. api는 이전 대화에서 글만 다시 사용하고 질문과 답이 번갈아 오도록 정리합니다.',
        nodes: IN_NODES,
        edges: IN_EDGES,
        facts: [
          { label: '질문 길이', value: '4,000자' },
          { label: '이전 대화', value: '최근 메시지 40개' },
        ],
      },
      {
        title: 'Guardrails가 질문을 검사합니다',
        text: '질문을 `ApplyGuardrail`(INPUT)로 검사합니다. 차단되면 모델을 호출하지 않고 Guardrails의 안내문을 답으로 보냅니다. 이때 종료 사유는 `guardrail_blocked`입니다. 검사를 실행하지 못하면 `guardrail_error`를 기록하고 계속 진행합니다.',
        nodes: ['api', 'guardrail'],
        edges: fwd('api-guardrail'),
      },
      {
        title: '채팅 모델이 호출할 도구를 정합니다',
        text: 'Converse 스트림으로 채팅 모델을 호출합니다. 모델이 도구를 요청하면 api가 실행해 결과를 돌려주고 다시 호출합니다.',
        nodes: ['api', 'chat'],
        edges: fwd('api-chat'),
        facts: [
          { label: '도구 호출 반복', value: '최대 6회' },
          { label: 'effort', value: 'GCC_SONNET_EFFORT, 기본 low' },
        ],
      },
      {
        title: '도구가 저장소를 읽습니다',
        text: '도구는 그래프, 검색 인덱스, Knowledge Base, AgentCore Memory를 읽습니다. 저장소가 설정되지 않은 `kb_lookup`과 `memory_recall`은 모델에 제공하지 않습니다.',
        nodes: ['api', 'neptune', 'aoss', 'embed', 'kb', 'memory'],
        edges: fwd('api-neptune', 'api-aoss', 'api-embed', 'api-kb', 'api-memory'),
        facts: [
          {
            label: '도구 10개',
            value: 'memory_recall, neptune_subgraph, semantic_search, kb_lookup, customer_lookup, cluster_predict, nearest_stations, campaign_simulator, lookalike_expand, behavior_change_detect',
          },
        ],
      },
      {
        title: 'Guardrails가 답을 검사합니다',
        text: '스트리밍이 끝난 답을 `ApplyGuardrail`(OUTPUT)로 검사합니다. 차단되면 답을 Guardrails의 안내문으로 바꾸고 종료 사유를 `guardrail_blocked`로 보냅니다.',
        nodes: ['api', 'guardrail'],
        edges: fwd('api-guardrail'),
      },
      {
        title: '후속 질문을 만들고 대화를 기록합니다',
        text: '`end_turn`으로 끝난 답에만 채팅 모델이 후속 질문 3개를 만듭니다. AgentCore Memory가 설정된 환경에서는 질문과 답을 세션 이벤트로 기록합니다.',
        nodes: ['api', 'chat', 'memory'],
        edges: fwd('api-chat', 'api-memory'),
      },
      {
        title: 'SSE로 화면에 전달합니다',
        text: '2번부터 6번까지의 단계, 도구 호출, 답의 조각은 생기는 대로 이벤트로 전달됩니다. 답 전체와 종료 사유, 후속 질문은 `result` 이벤트에 있고 스트림은 `final` 이벤트 하나로 끝납니다.',
        nodes: IN_NODES,
        edges: OUT_EDGES,
      },
    ],
  },
  {
    id: 'search',
    title: '하이브리드 검색',
    summary: '검색어로 문서를 찾고 관련 클래스의 주변 그래프를 함께 보여 주는 순서입니다.',
    href: '/search',
    hrefLabel: '하이브리드 검색 열기',
    steps: [
      {
        title: '검색어를 받습니다',
        text: '화면이 `POST /api/search/stream`으로 검색어를 보냅니다.',
        nodes: IN_NODES,
        edges: IN_EDGES,
        facts: [{ label: '검색어 길이', value: '500자' }],
      },
      {
        title: '검색어를 벡터로 바꿉니다',
        text: '임베딩 모델로 검색어를 벡터로 바꿉니다.',
        nodes: ['api', 'embed'],
        edges: fwd('api-embed'),
      },
      {
        title: '키워드와 벡터로 함께 찾습니다',
        text: '검색 인덱스에서 BM25 검색(`text` 필드)과 k-NN 검색(`embedding` 필드)을 각각 요청 건수의 두 배만큼 실행합니다. 두 순위는 api가 RRF로 합칩니다.',
        nodes: ['api', 'aoss'],
        edges: fwd('api-aoss'),
        facts: [
          { label: 'RRF 상수', value: 'K = 60' },
          { label: '재순위', value: '모델이 설정된 환경에서만 호출, 없으면 RRF 순위 그대로' },
        ],
      },
      {
        title: '관련 클래스의 주변 그래프를 읽습니다',
        text: '결과 상위 5건의 클래스에서 예시 노드 하나를 골라 그 1홉 이웃을 Neptune에서 읽습니다. 그래프를 읽지 못하면 그래프 없이 다음 단계로 갑니다.',
        nodes: ['api', 'neptune'],
        edges: fwd('api-neptune'),
        facts: [{ label: '읽는 행', value: '200행까지' }],
      },
      {
        title: '결과와 그래프를 돌려줍니다',
        text: '결과와 그래프를 `result` 이벤트 하나로 보냅니다. 검색 인덱스를 읽지 못하면 빈 결과에 `note`를 붙여 답합니다.',
        nodes: IN_NODES,
        edges: OUT_EDGES,
      },
    ],
  },
  {
    id: 'scenario',
    title: '시나리오 스트림',
    summary: '인사이트 카드(C)와 고객 클러스터링(E)처럼 집계, 계산, 요약으로 이어지는 시나리오가 처리되는 순서입니다.',
    href: '/insights',
    hrefLabel: '인사이트 카드 열기',
    steps: [
      {
        title: '요청을 받고 스트림을 엽니다',
        text: '시나리오 화면이 `POST /api/<시나리오>/stream`을 호출합니다. api는 시나리오의 단계를 작업 스레드에서 실행하므로 한 요청이 오래 걸려도 다른 요청과 상태 확인이 멈추지 않습니다.',
        nodes: IN_NODES,
        edges: IN_EDGES,
      },
      {
        title: 'Neptune에서 집계합니다',
        text: '시나리오마다 정해진 openCypher 질의로 그래프를 집계합니다. 사용자 입력은 질의 문자열에 이어 붙이지 않고 매개변수로 전달합니다.',
        nodes: ['api', 'neptune'],
        edges: fwd('api-neptune'),
      },
      {
        title: 'api 컨테이너에서 차트와 군집을 계산합니다',
        text: '차트는 matplotlib로, 군집은 scikit-learn KMeans로 api 컨테이너 안에서 계산합니다. AgentCore Code Interpreter는 연결돼 있지 않습니다.',
        nodes: ['api'],
        edges: [],
      },
      {
        title: '채팅 모델이 요약을 씁니다',
        text: '집계 결과를 채팅 모델에 보내 부서 관점의 요약을 받습니다. 요약을 스트리밍하는 시나리오는 조각이 생기는 대로 `delta` 이벤트로 보냅니다.',
        nodes: ['api', 'chat'],
        edges: fwd('api-chat'),
      },
      {
        title: '클러스터링 결과를 그래프에 씁니다',
        text: '고객 클러스터링(E)은 요청에 `write_back`이 있을 때만 고객과 클러스터를 잇는 `BELONGS_TO` 관계를 `MERGE`로 씁니다. 다른 시나리오는 그래프에 쓰지 않습니다.',
        nodes: ['api', 'neptune'],
        edges: fwd('api-neptune'),
        facts: [{ label: '배치', value: '500행' }],
      },
      {
        title: '결과를 화면에 전달합니다',
        text: '결과는 `result` 이벤트로 보내고 스트림은 `final` 이벤트 하나로 끝납니다. 실패하면 고정 문장과 오류 유형만 보내고 예외 원문은 로그에만 남깁니다.',
        nodes: IN_NODES,
        edges: OUT_EDGES,
      },
    ],
  },
  {
    id: 'load',
    title: '데이터 적재',
    summary: '원본과 합성 데이터를 그래프와 검색 인덱스에 적재하는 순서입니다. api 서비스는 이 경로에 없습니다.',
    href: '/ops/stores',
    hrefLabel: '데이터 저장소 열기',
    steps: [
      {
        title: 'NDJSON을 만들어 S3에 올립니다',
        text: '`python -m data.load`가 원본 CSV 9개와 합성 생성기의 결과를 클래스별 NDJSON으로 만들어 S3의 `nodes/<클래스>/`에 올립니다.',
        nodes: ['loader', 's3'],
        edges: fwd('loader-s3'),
      },
      {
        title: '기상청 단기예보를 받아 보관합니다',
        text: '`data/external/run_etl.py`가 시도 17곳의 단기예보를 날짜별로 받습니다. 응답 원문은 S3의 `weather/`에 보관하고 날씨 관측 NDJSON은 `nodes/weather/`에 씁니다. 이미 받은 날짜와 시도는 다시 호출하지 않습니다.',
        nodes: ['loader', 'kma', 's3'],
        edges: fwd('loader-kma', 'loader-s3'),
      },
      {
        title: '노드를 적재합니다',
        text: '`python -m data.loader.cypher_bulk`가 S3의 NDJSON을 읽어 openCypher `UNWIND`와 `MERGE`로 노드를 씁니다. 키가 같은 노드는 덮어쓰므로 다시 실행해도 노드가 늘지 않습니다.',
        nodes: ['loader', 's3', 'neptune'],
        edges: [...back('loader-s3'), ...fwd('loader-neptune')],
        facts: [
          { label: '대상', value: '레이블 22개' },
          { label: '배치', value: '500행' },
        ],
      },
      {
        title: '관계를 적재합니다',
        text: '같은 명령에 `--edges`를 붙이면 관계 규칙 31개를 차례로 적재합니다. 건수가 많은 유형에는 상한을 둡니다.',
        nodes: ['loader', 'neptune'],
        edges: fwd('loader-neptune'),
        facts: [
          { label: '배치', value: '200행' },
          { label: '상한', value: 'REFUELED, AT, AT_TIME 150,000건, PRICED_AT 100,000건, USED_APP, SENT_SMS, TO 50,000건' },
        ],
      },
      {
        title: '검색 문서의 글을 벡터로 바꿉니다',
        text: '`opensearch_seed`는 클래스, 시나리오, 부서의 설명을 벡터로 바꿉니다. `opensearch_customer_index`는 Neptune에서 고객을 읽어 96건씩 벡터로 바꿉니다.',
        nodes: ['loader', 'neptune', 'embed'],
        edges: fwd('loader-neptune', 'loader-embed'),
      },
      {
        title: '검색 인덱스에 씁니다',
        text: '인덱스가 없으면 만든 뒤 문서를 묶어서 씁니다. `text` 필드는 Nori 분석기로 색인하고 `embedding` 필드는 `knn_vector`입니다.',
        nodes: ['loader', 'aoss'],
        edges: fwd('loader-aoss'),
      },
    ],
  },
];

/** How one element is drawn. `fwd` / `back` are a line with the request or the
 *  answer moving along it; `on` is lit without motion; `dim` is out of the picture. */
export type NodeState = 'on' | 'dim';
export type EdgeState = 'fwd' | 'back' | 'on' | 'dim';
export type MapState = { nodes: Record<NodeId, NodeState>; edges: Record<EdgeId, EdgeState> };

function blank(): MapState {
  const nodes = {} as Record<NodeId, NodeState>;
  const edges = {} as Record<EdgeId, EdgeState>;
  for (const n of NODES) nodes[n.id] = 'dim';
  for (const e of EDGES) edges[e.id] = 'dim';
  return { nodes, edges };
}

/** A flow as a whole: everything it uses is lit, nothing moves. */
export function flowState(flow: Flow): MapState {
  const state = blank();
  for (const step of flow.steps) {
    for (const id of step.nodes) state.nodes[id] = 'on';
    for (const e of step.edges) state.edges[e.id] = 'on';
  }
  return state;
}

/** One step of a flow: its nodes lit, its lines moving, the rest dimmed. An index
 *  outside the flow is the flow as a whole. */
export function stepState(flow: Flow, index: number): MapState {
  const step = flow.steps[index];
  if (!step) return flowState(flow);
  const state = blank();
  for (const id of step.nodes) state.nodes[id] = 'on';
  for (const e of step.edges) state.edges[e.id] = e.dir;
  return state;
}

/** One component: the node, what it is connected to and the lines between them. */
export function nodeState(id: NodeId): MapState {
  const state = blank();
  state.nodes[id] = 'on';
  for (const e of EDGES) {
    if (e.from !== id && e.to !== id) continue;
    state.edges[e.id] = 'on';
    state.nodes[e.from] = 'on';
    state.nodes[e.to] = 'on';
  }
  return state;
}

/** The flows a component takes part in, in the order they are listed. */
export function flowsOf(id: NodeId): Flow[] {
  return FLOWS.filter((f) => f.steps.some((s) => s.nodes.includes(id)));
}

export type LiveTone = 'ok' | 'warn' | 'bad' | 'muted';
export type LiveValue = { text: string; tone: LiveTone };

const unread = (reason: ProbeError): LiveValue => ({ text: REASON[reason].short, tone: 'warn' });

function stateTone(state: string, steady: string[]): LiveTone {
  if (steady.includes(state)) return 'ok';
  return /fail|inaccessible|incompatible|inactive/i.test(state) ? 'bad' : 'warn';
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A model id without its routing prefix: `global.anthropic.claude-x` → `claude-x`. */
const shortModel = (id: string): string => id.slice(id.lastIndexOf('.') + 1) || id;

/** What `/api/ops/resources` says about each node, as the one line drawn on it.
 *  A group the API could not read shows the reason, never a zero. A node the
 *  status says nothing about has no entry. */
export function liveValues(status: InfraStatus | null | undefined): Partial<Record<NodeId, LiveValue>> {
  if (!status) return {};
  const out: Partial<Record<NodeId, LiveValue>> = {};

  if (status.compute.error) {
    out.web = unread(status.compute.error);
    out.api = unread(status.compute.error);
  } else {
    for (const id of ['web', 'api'] as const) {
      const svc = status.compute.services.find((s) => s.name.endsWith(`-${id}`));
      if (!svc || !num(svc.running) || !num(svc.desired)) continue;
      out[id] = {
        text: `태스크 ${svc.running} / ${svc.desired}`,
        tone: svc.desired > 0 && svc.running === svc.desired ? 'ok' : 'warn',
      };
    }
  }

  if (status.graph.error) {
    out.neptune = unread(status.graph.error);
  } else if (status.graph.status) {
    out.neptune = { text: status.graph.status, tone: stateTone(status.graph.status, ['available']) };
  }

  if (status.search.error) {
    out.aoss = unread(status.search.error);
  } else if (status.search.status) {
    const count = num(status.search.doc_count)
      ? `, 문서 ${status.search.doc_count.toLocaleString('ko-KR')}건`
      : '';
    out.aoss = { text: `${status.search.status}${count}`, tone: stateTone(status.search.status, ['ACTIVE']) };
  }

  if (status.edge.error) {
    out.cloudfront = unread(status.edge.error);
  } else if (status.edge.status) {
    out.cloudfront = { text: status.edge.status, tone: stateTone(status.edge.status, ['Deployed']) };
  }

  // The API's own setting comes first: in demo mode no pool is read at all.
  if (status.auth.mode === 'demo_public') {
    out.cognito = { text: '공개 데모 모드', tone: 'muted' };
  } else if (status.auth.error) {
    out.cognito = unread(status.auth.error);
  } else if (num(status.auth.estimated_users)) {
    out.cognito = { text: `사용자 ${status.auth.estimated_users.toLocaleString('ko-KR')}명`, tone: 'muted' };
  }

  if (status.storage.error) {
    out.s3 = unread(status.storage.error);
  } else {
    const bucket = status.storage.buckets.find((b) => b.role === 'synthetic-data');
    if (bucket && num(bucket.objects)) {
      out.s3 = { text: `객체 ${bucket.objects.toLocaleString('ko-KR')}개`, tone: 'muted' };
    }
  }

  // Settings, not a live read: what the API is configured to call.
  out.chat = { text: shortModel(status.ai.chat_model), tone: 'muted' };
  out.embed = { text: shortModel(status.ai.embed_model), tone: 'muted' };
  out.guardrail = status.ai.guardrail
    ? { text: `버전 ${status.ai.guardrail_version ?? '—'}`, tone: 'muted' }
    : { text: REASON.not_configured.short, tone: 'warn' };
  out.kb = { text: status.ai.knowledge_base ? '설정됨' : REASON.not_configured.short, tone: 'muted' };
  out.memory = { text: status.ai.memory ? '설정됨' : REASON.not_configured.short, tone: 'muted' };

  return out;
}
