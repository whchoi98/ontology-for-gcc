# ADR 0024 — 웹 화면을 토큰 체계 하나와 공용 실행 모델로 통일

- Status: Accepted
- Date: 2026-12-13
- Deciders: 개발팀
- Tags: web, design-system, sse, usability
- Related: [ADR-0023](0023-claude-sonnet-5-5-effort.md), `web/CLAUDE.md`

## Context

웹 화면은 시나리오 14개를 한 페이지씩 따로 만들면서 페이지마다 색, 간격, 문구, SSE 처리 코드를 갖게 되었다. 점검에서 다음을 확인했다.

- Tailwind 팔레트 색(`emerald`, `violet`, `rose` 등), gradient, glow, emoji 레이블, 자간을 벌린 대문자 레이블, `animate-pulse`가 페이지마다 다르게 쓰였다.
- 화면 문구에 코드에 고정된 건수("50K 고객 · 139K 거래"), 모델 이름, API가 쓰지 않는 기술이 적혀 있었다. 챗 화면은 존재하지 않는 도구 이름을 나열했다.
- 스트림을 시작하면 중단할 방법이 없었다. 폼을 다시 제출하면 이전 스트림의 이벤트가 새 결과에 섞였다.
- 부서를 다른 탭에서 바꾸면 진행 중인 대화가 지워졌다.
- 부서 이름, 클래스 메타, 추천 질문이 파일마다 사본으로 있었고 API 레지스트리와 값이 달랐다(`ingest_counts`가 없는 라벨 `SurveyResponse`, `CampaignSms`를 세고 있었다).

자매 데모 `ontology-for-mfg`가 같은 문제를 0.8.0에서 unslop 방식으로 정리했다.

## Decision

웹 화면을 `tailwind.config.ts`의 토큰 체계 하나(graphite `ink` ramp, GS칼텍스 남색 계열 accent 하나, 상태색 `ok`/`warn`/`bad`)와 `globals.css`의 컴포넌트 클래스로 다시 조립하고, 실행 흐름을 공용 훅으로 모은다. 시나리오 스트림은 `useSseRun()`이, 챗 대화는 `useChat()`이 시작, 진행, 중단, 오류를 맡는다. 부서, 시나리오, 클래스, 표준 코드, 입력 길이는 `web/lib/`의 파일 하나씩에 두고 `tests/api/test_web_contract.py`가 API 값과 대조한다. Next.js 14와 Tailwind 3은 올리지 않는다.

이 화면은 unslop(Damir Sokolovsky, [@heydamir](https://x.com/heydamir), CC BY 4.0) 방식으로 다듬었다. 사본이나 2차 저작물에도 이 출처 표기를 유지한다.

## Alternatives Considered

- **mfg와 같은 스택으로 올리기(Next 16, React 19, Tailwind 4)** — 클래스를 그대로 옮길 수 있다. 프레임워크 메이저 업그레이드가 디자인 변경과 섞여 문제의 원인을 가리기 어렵다. 토큰 이름만 맞추고 v4 전용 클래스는 v3 이름으로 옮겼다.
- **페이지별로 슬롭 표식만 제거** — 변경량이 적다. 색과 간격의 기준이 없어 다음 페이지에서 같은 문제가 다시 생긴다.
- **현 상태 유지** — 중단 버튼 부재와 응답 섞임은 사용성 문제로 남는다.

## Consequences

### Positive

- 색, radius, 글자 크기를 정하는 곳이 한 곳이다. 새 페이지는 `app/payment/page.tsx`의 구조를 따르면 된다.
- 모든 스트림에 중단 버튼이 있고, 새 실행이 시작되면 이전 실행의 이벤트를 버린다.
- 화면의 건수는 API 응답에서 읽는다.
- 웹의 미러 값이 API와 달라지면 pytest가 실패한다.

### Negative

- 부서별 색 구분이 없어졌다. 부서는 이름과 아이콘으로 구분한다.
- 웹 파일 대부분이 한 번에 바뀌어 이전 브랜치와 병합할 때 충돌이 많다.

### Neutral

- 챗 런처는 `/cally`를 여는 버튼 하나로 줄었다. 쓰이지 않던 드로어 코드를 제거했다.
- 그래프의 노드 색과 모양은 도메인 5개를 나타낸다. 색은 chrome이 아니라 그래프, 지도, 차트에만 쓴다.

## Implementation Notes

- Files touched: `web/tailwind.config.ts`, `web/app/globals.css`, `web/app/**/page.tsx`, `web/components/*`, `web/lib/*`, `api/services/ops_metrics.py`, `api/routers/{chat,search}.py`(입력 길이), `tests/api/test_web_contract.py`.
- 규칙과 관례: `web/CLAUDE.md`.
- Rollback plan: `web/` 변경을 되돌린다. API 변경(입력 길이 제한, `ingest_counts`)은 이전 화면과도 호환된다.

## References

- 자매 저장소 `ontology-for-mfg`의 0.8.0 변경 (2026-12-13)
- unslop: https://x.com/heydamir (CC BY 4.0)
