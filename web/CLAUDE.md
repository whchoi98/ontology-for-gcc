# web/ — Next.js 16 프론트엔드

> Next.js 16 App Router + React 19 + Tailwind CSS 3. Node 20, Fargate ARM64, standalone output.
> GS칼텍스 M&M본부 5개 부서가 25 클래스 고객 온톨로지를 14개 시나리오(A–N)로 보는 데모 콘솔.

## 모듈 역할

- **시나리오 페이지 14개** + 객체 탐색(25 클래스) + 온톨로지 메타 + 운영 콘솔 + 코드 지식 그래프 + Cally 챗봇.
- **부서 컨텍스트**: 헤더의 부서 전환이 사이드바 우선 표시, 홈의 시나리오 순서, 요약과 챗봇의 관점에 반영된다.
- **API 클라이언트**: `lib/api-client.ts`가 REST와 SSE 호출을 맡는다. 페이지는 여기 있는 헬퍼만 쓴다.

## 디렉토리 지도

```
web/
├── app/
│   ├── layout.tsx            Root layout — 글꼴(IBM Plex Sans KR / Mono), PersonaProvider, LayoutShell
│   ├── globals.css           기본 규칙 + 컴포넌트 클래스(.btn .field .card .tag .id-tag .badge .chip .notice .table-plain) + .chat-markdown
│   ├── page.tsx              홈 — 부서 우선순위 순 시나리오 목록 + 도메인별 클래스 목록(노드 수는 API에서 읽음)
│   ├── <scenario>/page.tsx   시나리오 A–N (search, chat, insights, persona-match, cluster, lookalike, campaign-roi,
│   │                         network-map, compliance, external-signal, outlier, payment, journey, weather)
│   ├── objects/[type]/       객체 탐색 — 목록 / 1-hop 그래프 / 속성 3-pane
│   ├── meta/                 스키마와 표준 코드 — 탭 다섯 개: 스키마 그래프, 클래스와 속성, 관계, 표준 코드, 노드 수 검증
│   ├── ops/                  운영 콘솔 — 개요, architecture(배포 구성과 동작 방식), resources(자원 상태), stores(저장소 내용), [area](적재, 가드레일, 메모리, 평가, 도구 호출)
│   ├── codegraph/            graphify 코드 지식 그래프
│   └── cally/                챗봇 전용 화면 (FloatingChat이 popup 또는 iframe으로 띄움, chrome 없음)
├── components/
│   ├── LayoutShell.tsx       chrome 분기 — /cally는 children만 렌더
│   ├── PageHeader.tsx        모든 페이지의 56px 헤더 한 줄 (코드 태그 · 제목 · 메타 줄 · 오른쪽 슬롯)
│   ├── ScenarioHeader.tsx    PageHeader 래퍼 (시나리오 문자 + 제목 + 파이프라인 한 줄)
│   ├── Sidebar.tsx           시나리오 / 온톨로지 / 객체 탐색 / 파이프라인
│   ├── PersonaSwitch.tsx     부서 전환 메뉴 — 헤더 줄 오른쪽 끝에 떠 있음
│   ├── PersonaSwitchGcc.tsx  부서 버튼 5개 한 줄 — 전역 전환이 없는 /cally 전용
│   ├── GuidedTour.tsx        가이드 투어 (lib/scenarios.ts에서 제목과 설명을 읽음)
│   ├── RunButton.tsx         폼의 실행 버튼. 실행 중에는 「중단」으로 바뀜
│   ├── PipelineChips.tsx     스트림이 지나온 단계 칩
│   ├── InsightReport.tsx     실행 결과 요약(markdown) + MD / PDF 내보내기
│   ├── KpiStrip.tsx          숫자 한 줄 (숫자당 한 칸)
│   ├── ChartImage.tsx        API가 그린 차트 PNG
│   ├── DomainGlyph.tsx       도메인의 그래프 표식(모양 + 색) 12px
│   ├── CytoscapeView.tsx     그래프 뷰어 — 도메인 색과 모양, 앵커 중심 배치, 범례와 확대 버튼은 캔버스 아래 줄
│   ├── SubgraphView.tsx      검색 결과용 그래프 (CytoscapeView 래퍼)
│   ├── SchemaGraph.tsx       클래스 25개와 관계 31개의 스키마 그래프 — /meta
│   ├── SchemaViews.tsx       클래스별 속성 표와 관계 유형 표 — /meta의 「클래스와 속성」, 「관계」 탭
│   ├── ArchitectureFlow.tsx  아키텍처 지도(SVG)와 흐름 재생, 단계 설명, 구성 요소 표 — /ops/architecture
│   ├── OpsParts.tsx          운영 화면 공용 — useLoad(), Lead, Toolbar, Section, StateBadge, ReasonNotice, 숫자와 시각 포맷
│   ├── SidebarAuth.tsx       사이드바 아래의 세션 표시 — 데모 모드, 로그인 설정 없음, 로그인, 로그아웃
│   ├── MarkdownView.tsx      react-markdown v10 + remark-gfm
│   ├── ChatThread.tsx        대화 목록 — 가드레일 결과, 진행 메모, 도구, 답변, 종료 사유
│   ├── ChatComposer.tsx      후속 질문 + 입력창 + 보내기/중단 (Enter 전송, 한글 조합 중에는 전송 안 함)
│   ├── ToolCallPanel.tsx     한 턴의 도구 호출 (입력, 결과 앞부분) — /chat 오른쪽 pane
│   ├── StationChatPanel.tsx  권역 경쟁 지도의 주유소 도우미
│   └── FloatingChat.tsx      Cally 런처 — 화면 오른쪽 아래 고정, /cally를 popup 또는 iframe modal로 연다
├── __tests__/                vitest — architecture-flow.test.ts(지도의 배치, 문구, 상태 규칙), ops-architecture.test.tsx(jsdom 화면 동작)
├── vitest.config.mts         테스트 설정 (기본 환경 node, DOM 테스트는 파일 첫 줄에 `// @vitest-environment jsdom`)
└── lib/
    ├── api-client.ts         apiUrl(), streamSSE(), apiGet/apiPost, 객체 탐색과 ops 헬퍼
    ├── use-sse-run.ts        useSseRun() — 시나리오 스트림 한 번의 실행(시작, 단계, 중단, 오류)
    ├── use-chat.ts           useChat() — Cally 대화 한 건(턴, 중단, 이력, 도구와 가드레일 문구)
    ├── chat-samples.ts       챗 예시 질문 (부서별, 주유소 도우미)
    ├── cally-bridge.ts       /cally iframe → 호스트 페이지 닫기 메시지
    ├── use-latest-request.ts useLatestRequest() — JSON 요청의 "최신 요청 우선" 가드
    ├── phases.ts             phase 이벤트 이름 → 화면 문구 (스트림 고유 문구는 페이지가 useSseRun(labels)로 넘김)
    ├── scenarios.ts          시나리오 14개 (문자, 경로, 제목, 한 줄 설명, 아이콘)
    ├── personas.ts           부서 5개 (id, 이름, 아이콘, 시나리오 우선순위) — API의 PERSONA_REGISTRY 미러
    ├── persona-context.tsx   useActivePersona() — active, setActive, ownSwitches
    ├── ontology-meta.ts      클래스 25개, 도메인 5개(색 + 모양), 관계 31개 — 레지스트리 미러
    ├── ontology-schema.ts    /api/ontology/schema 응답 타입과 요청
    ├── architecture-flow.ts  아키텍처 지도의 데이터 — 노드, 연결, 영역, 흐름 6개와 상태 계산
    ├── probe-reason.ts       운영 읽기 실패 이유 다섯 가지의 화면 문구 — API의 ProbeError 미러
    ├── standards.ts          시도 17개, 유종, 주유소 상표 — ontology/standards/opinet_codes.yaml 미러
    ├── input-limits.ts       자유 입력의 maxLength — API의 Field(max_length) 미러
    ├── graph-layout.ts       인스턴스 그래프 배치 계산 (앵커 가운데, 들어오는 쪽 왼쪽, 나가는 쪽 오른쪽)
    ├── pdf-export.ts         A4 PDF 내보내기 (jsPDF + html2canvas)
    └── types.ts              Persona, CytoscapeGraph
```

`lib/personas.ts`, `lib/scenarios.ts`, `lib/ontology-meta.ts`, `lib/standards.ts`, `lib/input-limits.ts`, `lib/use-chat.ts`(도구와 가드레일 문구), `lib/chat-samples.ts`, `lib/api-client.ts`(운영 응답 타입), `lib/probe-reason.ts`, `lib/architecture-flow.ts`(지도에 적힌 값과 파일 경로)는 `tests/api/test_web_contract.py`가 API와 맞는지 확인한다. 이 파일들을 고치면 그 테스트를 실행한다(`pytest tests/api/test_web_contract.py`).

## 디자인 규칙

이 화면은 unslop(Damir Sokolovsky, [@heydamir](https://x.com/heydamir), CC BY 4.0) 방식으로 다듬었다. 사본이나 2차 저작물에도 이 출처 표기를 유지한다.

- **방향**: 정유사 영업과 마케팅 실무자가 온종일 보는 콘솔. chrome은 graphite 한 가지와 accent 한 가지로 조용하게 두고, 색과 밀도는 그래프, 지도, 차트에 쓴다. 자매 데모 `ontology-for-mfg`와 같은 토큰 체계를 쓰고 accent만 GS칼텍스 남색 계열이다.
- **표면**: `bg-ink-975`(사이드바, 그래프 캔버스) · `bg-ink-950`(페이지) · `bg-ink-900`(카드) · `bg-ink-800`(올라온 면, hover, 선택된 행). 경계선은 `border-ink-700`.
- **글자 역할 세 가지**: `text-ink-100` 본문, `text-ink-400` 보조, `text-ink-500` 약한 글자.
- **accent**(`accent-300`–`accent-700`)는 선택, 링크, focus ring 표시에만 쓴다. 면이나 버튼 배경으로 쓰지 않는다. 주 버튼은 off-white다(`btn btn-primary`).
- **상태색** `ok` / `warn` / `bad`는 색이 곧 상태일 때만 쓴다(`badge badge-ok`, `notice notice-bad`).
- **쓰지 않는 것**: Tailwind 팔레트 색(`text-emerald-400`, `bg-violet-500/20` 등), gradient, glow, 색 그림자, emoji, `uppercase` + tracking 레이블, `italic`, `font-medium`보다 굵은 글자(600은 워드마크와 markdown 제목만), `transition-all`, hover 확대, 살아 있지 않은 것의 `animate-pulse`.
- **컴포넌트 클래스로 조립한다**: `btn btn-primary|secondary|ghost|danger`(+ `btn-sm`), `field`, `card`, `label`, `tag`, `id-tag`, `badge`, `chip`, `notice`, `table-plain`, `live-dot`, `pop-in`. 같은 모양을 utility로 다시 만들지 않는다.
- **크기**: 간격과 고정 높이는 4px 격자. 가장 작은 글자는 `text-2xs`(11px). radius는 역할로 정한다 — `rounded-sm` 태그, `rounded-md` 컨트롤, `rounded-lg` 카드, `rounded-xl` 패널.
- **글꼴**: IBM Plex Sans KR(`font-sans`)과 IBM Plex Mono(`font-mono`). id, 건수, 금액, 파이프라인 줄은 mono.
- **아이콘**: lucide-react만. `w-4 h-4`(작은 버튼 안은 `btn`이 크기를 정함), `strokeWidth={1.5}`, 색은 글자 역할을 따른다.
- **모션**: `transition-colors` / `transition-opacity`만. `live-dot`은 지금 실행 중인 것에만 붙인다. 예외는 아키텍처 지도의 선 하나다: 지금 단계의 호출을 나타내는 선만 `flow-fwd` / `flow-back`으로 점선이 흐르고, `prefers-reduced-motion`에서는 멈춘다. 방향은 화살촉이 나타내므로 모션이 없어도 읽힌다.
- **id 태그** — `id-tag`(mono 칩 + 왼쪽 accent 띠)는 엔터티 id와 표준 코드만 입는다: 비식별고객번호, 주유소 코드, 캠페인 코드, 쿠폰 번호, Opinet과 KOSTAT 코드. 이 화면의 유일한 고유 장식이므로 다른 곳에 쓰지 않는다. AWS 자원 id나 평가 케이스 id는 `font-mono` 글자로만 적는다.
- **숫자**: `toLocaleString('ko-KR')`, 단위는 숫자 뒤에 붙인다(`1.2억 원`, `34건`). API 필드는 `null`일 수 있으므로 가드를 거쳐 `—`로 표시한다. 0으로 바꾸지 않는다.

## 핵심 컨벤션

- **헤더 한 줄** — 모든 페이지는 `PageHeader`(또는 `ScenarioHeader`)로 시작한다. 페이지 안에 제목을 `<h1>`으로 다시 쓰지 않는다. `LayoutShell`이 가이드 버튼과 부서 전환을 그 줄 오른쪽 끝에 띄우므로(`PageHeader`가 `pr-80`을 비워 둔다) 전역 top bar가 따로 없다. 페이지 안에 부서 버튼 줄을 두지 않는다.
- **스크롤 영역** — `LayoutShell`의 `<main>` 안쪽이 스크롤한다. 페이지 루트는 `flex min-h-full flex-col`이다(`min-h-screen` 아님). 화면 높이를 채우는 3-pane 페이지는 루트를 `flex h-full flex-col`로 두고 pane마다 `overflow-y-auto`를 준다.
- **폭** — 폼 중심 페이지는 `mx-auto w-full max-w-4xl flex-1 px-6 pt-6 pb-20`, 표와 그리드 페이지(운영 콘솔 포함)는 `max-w-7xl`. 지도, 객체 탐색, 코드 그래프는 전체 폭.
- **오른쪽 아래 모서리는 챗봇 런처 자리** — `FloatingChat`이 모든 페이지에서 `fixed bottom-6 right-6`이다. 넓은 페이지는 `pb-20`으로 끝내고, 화면 높이 페이지는 그 모서리를 가진 pane에 여백을 준다.
- **시나리오 페이지** — `app/payment/page.tsx`가 기준이다. 순서: `ScenarioHeader` → 이 화면이 답하는 것 한두 문장(`max-w-3xl text-sm leading-6 text-ink-400`) → 폼(필드 위에 `label`, `RunButton`) → 예시(`chip`) → `PipelineChips` → 오류 `notice notice-bad` → 숫자(`KpiStrip`) → 표나 차트(`card`) → `InsightReport`. "이 시나리오는 무엇을 하나요" 같은 설명 상자를 따로 두지 않는다.
- **스트림 실행은 `useSseRun()`** — 페이지가 `streamSSE`를 직접 돌리지 않는다. 훅이 단계, 실행 중 여부, 오류, 중단을 갖고, 새 실행이 시작되면 이전 실행의 이벤트는 버린다. 페이지는 `run.start(path, body, onEvent)`의 콜백에서 `delta`와 `result`만 자기 상태로 접는다. `final`이 실패면 `run.error`에 사용자용 문장이 들어 있다.
- **중단 버튼** — 스트림을 시작하는 폼은 `RunButton`을 쓴다. 실행 중에는 「중단」으로 바뀌고, 중단하면 그때까지 온 내용을 유지한다(`run.stopped`). 두 버튼의 `key`가 다른 것은 의도한 것이다. 없으면 React가 `<button>` 하나를 재사용해 중단 클릭이 폼 제출이 된다.
- **JSON 요청은 `apiGet` / `apiPost`** — 페이지와 컴포넌트에서 `fetch`를 직접 쓰지 않는다. URL은 `apiUrl()`이 만든다(`/api`를 하드코딩하지 않는다). 응답이 겹칠 수 있는 폼은 `useLatestRequest()`로 최신 요청만 반영한다.
- **입력 길이** — 자유 입력은 `lib/input-limits.ts`의 값을 `maxLength`로 건다(챗 4,000자, 검색 500자). API의 422가 화면에 그대로 나오지 않게 한다.
- **선택지는 표준 코드에서** — 시도, 유종, 상표처럼 값이 정해진 입력은 `lib/standards.ts`의 목록으로 `<select>`를 만든다. 자유 입력으로 받으면 오타가 "결과 없음"으로 보인다.
- **운영 화면은 읽은 값만 표시한다** (ADR-0025) — `/ops/resources`와 `/ops/stores`는 `useLoad()`로 한 번 읽고, 읽지 못한 그룹은 `ReasonNotice`로 이유를 표시한다. 값이 `null`이면 `—`이고 0으로 바꾸지 않는다. AWS 자원의 이름은 `font-mono` 글자로 적고 `id-tag`를 쓰지 않는다. 응답 타입은 `lib/api-client.ts`에 있고 API의 Pydantic 모델과 필드가 같아야 한다.
- **아키텍처 지도는 데이터다** — 노드, 연결, 흐름, 단계 문구는 `lib/architecture-flow.ts`에 적고 `ArchitectureFlow.tsx`는 표시만 한다. 문구에 모델 이름을 적지 않는다(모델 ID는 `/api/ops/resources`가 반환한 값을 표시한다). 코드를 가리키는 값(입력 길이, 도구 수, 쿠키 이름, 경로)을 적으면 contract 테스트에 대조 항목을 추가한다. 선이 노드나 영역 제목을 지나가지 않는지는 `__tests__/architecture-flow.test.ts`가 확인한다.
- **온톨로지 메타는 한 곳** — 클래스 이름, 설명, 아이콘, 도메인, 관계는 `lib/ontology-meta.ts`에서 읽는다. 페이지마다 사본을 두지 않는다. 노드 수는 코드에 적지 않고 `opsIngest()`(`/api/ops/live/ingest`)로 읽는다.
- **시나리오와 부서도 한 곳** — 제목과 설명은 `lib/scenarios.ts`, 부서 이름과 우선순위는 `lib/personas.ts`. 페이지에 `PERSONA_LABEL` 같은 사본을 두지 않는다(`personaLabel(active)`).
- **문구는 API가 하는 일만 말한다** — 건수("139K 거래"), 모델 이름("Sonnet 4.6"), 쓰지 않는 기술(rerank)을 화면 문구에 적지 않는다. 건수는 응답에서 읽고, 모델은 하는 일("요약 작성")로 적는다. 느낌표, 인사말, 과장어를 쓰지 않고, 제목과 레이블과 버튼은 마침표 없이 끝낸다.
- **예시 id는 그래프에 있어야 한다** — 예시 칩과 placeholder의 고객 번호, 주유소 코드는 실제 노드와 일치해야 한다. 없는 id는 빈 결과를 데모하게 된다.
- **부서 컨텍스트** — `useActivePersona()`가 `active`, `setActive`, `ownSwitches`를 준다. `active`는 다른 탭이나 Cally에서 바꾼 것도 따라간다(`storage` 이벤트). `ownSwitches`는 이 문서에서 바꾼 횟수만 센다. 대화를 초기화하는 effect는 `ownSwitches`에 건다. `active`에 걸면 다른 곳에서 부서를 바꿀 때 진행 중인 답변이 끊긴다.
- **챗 대화** — `/chat`, `/cally`, `StationChatPanel`은 `lib/use-chat.ts`의 `useChat()` 하나로 대화하고 `ChatThread`와 `ChatComposer`로 그린다. 이전 대화는 `historyFrom(messages)`로 보내고, `end_turn`으로 끝난 답만 맥락으로 다시 보낸다. 차단, 실패, 중단된 턴은 다시 보내지 않는다. 도구 호출 전에 모델이 쓴 글은 답변이 아니라 진행 메모(`notes`)다. `FloatingChat`은 대화하지 않고 `/cally`를 popup(Firefox, Safari)이나 iframe modal(Chromium)로 여는 런처다.
- **챗 예시 질문** — `lib/chat-samples.ts` 한 곳. 도구 10개로 답할 수 있는 질문만 두고, 질문 속 id는 그래프에 있는 것만 쓴다. 도구 이름의 화면 문구는 `toolLabel()`, 가드레일 결과의 문구는 `guardrailLabel()`(`lib/use-chat.ts`).
- **그래프 인코딩** — 노드의 색과 모양은 도메인이다(`lib/ontology-meta.ts`의 5개 도메인). 색만으로 클래스를 구분하지 않는다. 범례에 그래프 안 클래스와 수를 적고, 레이블을 항상 켜 둔다. 캔버스 위에는 상세 카드만 두고 범례와 확대 버튼은 캔버스 아래 줄에 둔다.
- **Markdown** — 챗과 요약 답변은 `<MarkdownView />`로만 렌더한다.
- **chrome 분기** — 사이드바, 전역 컨트롤, FloatingChat을 그릴지는 `LayoutShell`만 정한다. `/cally`는 chrome이 없어야 한다(iframe 안에 사이드바가 중첩된다).
- **클라이언트 컴포넌트** — 훅이나 이벤트가 필요한 파일만 `'use client'`.
- **route `params`는 Promise다** (Next.js 15부터) — 클라이언트 페이지는 `const { type } = use(params)`로 읽는다(`app/objects/[type]/page.tsx`, `app/ops/[area]/page.tsx`).
- **`tsconfig.json`의 `jsx`와 `next-env.d.ts`는 Next.js가 고친다** — 손으로 고치지 않고 `next build` 뒤의 상태를 커밋한다(`next dev`는 다른 경로를 적는다). 번들러는 Turbopack이다. `next.config.js`에 `webpack()`을 추가하면 빌드가 실패한다.

## Tailwind 3 주의

- 토큰은 `tailwind.config.ts`에 있다(`ink`, `accent`, `ok`/`warn`/`bad`, radius, `text-2xs`, 기본 easing). `content`에 `app/`, `components/`, `lib/`가 들어 있다.
- 클래스 이름은 완성된 정적 문자열이어야 한다. 전체 문자열의 맵은 되고 `` `bg-${tone}` ``은 안 된다.
- mfg(Tailwind 4)에서 클래스를 옮길 때 v4 전용 이름을 v3 이름으로 바꾼다: `outline-hidden` → `outline-none`, `rounded-xs` / `shadow-xs` → `rounded-sm` / `shadow-sm`, `bg-linear-to-*` → 쓰지 않음, `ring-3` → `ring`, `z-100` → `z-[100]`, `bg-(--x)` → `bg-[var(--x)]`. `not-*`, `in-*`, `starting:` variant는 v3에 없다. `size-*`, `has-[]`, `*:`, `min-h-8` 같은 spacing 기반 min/max는 3.4에서 된다.
- Cytoscape는 컨테이너에 `position: relative`를 직접 건다. 캔버스 `div`는 `h-full w-full`로 두고 위치는 바깥 wrapper에 준다(높이 0 캔버스가 증상).

## 빌드와 확인

```bash
cd web && npx tsc --noEmit        # 타입 검사 — 깨끗해야 함
cd web && npx vitest run          # 단위 테스트 (지도 규칙 + jsdom 화면 동작)
cd web && npm run lint            # eslint . (flat config — Next.js 16에는 `next lint`가 없다)
cd web && npm run build           # next build
cd web && npm run dev             # http://localhost:3000 (API 없이는 빈 상태와 오류 상태만 확인 가능)

ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
docker build --platform linux/arm64 -f web/Dockerfile \
  --build-arg NEXT_PUBLIC_APP_VERSION=$TAG \
  -t $ACCOUNT.dkr.ecr.ap-northeast-2.amazonaws.com/ontology-gcc-dev-web:$TAG .
```

ARM64 빌드가 필수다. ECS 서비스 `ontology-gcc-dev-web`은 `:latest`와 SHA 태그를 쓴다. 사이드바의 버전은 `NEXT_PUBLIC_APP_VERSION`이 있을 때만 표시한다.

의존성은 `npm ci`로 설치한다(Dockerfile과 CI도 같다). `react-simple-maps` 3.0.0은 peer 범위가 React 18까지라서 `package.json`의 `overrides`가 이 앱의 React 19로 맞춘다. 쓰는 것은 `forwardRef`와 `propTypes`뿐이라 React 19에서 동작한다. 이미지는 `node` 사용자로 실행한다.

빌드 컨텍스트는 저장소 루트다. 무엇을 컨텍스트에서 뺄지는 `web/Dockerfile.dockerignore`가 정한다(`web/.dockerignore`는 루트 컨텍스트에서 읽히지 않아 삭제했다). 호스트의 `node_modules`와 `.next`는 이미지에 들어가지 않고, 이미지 안에서 `npm ci`와 `next build`를 실행한다.

## 새 시나리오 추가 (Auto-Sync Rules 발췌)

1. `lib/scenarios.ts`에 한 줄 추가 — 사이드바, 홈, 가이드 투어가 여기서 읽는다.
2. `app/<slug>/page.tsx` 작성 — `app/payment/page.tsx`의 구조를 따른다.
3. `lib/phases.ts`에 새 phase 이름의 문구 추가.
4. `components/GuidedTour.tsx`의 `TRY_IT`에 해볼 것 한 줄.
5. 부서 우선순위에 넣으려면 API의 `PERSONA_REGISTRY`와 `lib/personas.ts`를 함께 고친다.
